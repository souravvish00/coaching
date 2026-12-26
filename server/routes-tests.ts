import { Router } from 'express';
import { many, one } from './db';
import { auth, audit, fail, requireBatch } from './auth';
import { notifyBatch, notifyUser } from './notify';

export const exams = Router();
const staff = auth('admin', 'teacher'), student = auth('student');
const TYPES = ['single', 'multiple', 'boolean', 'descriptive'];

function parse(body: any) {
  const { title, duration_min, negative = 0, max_attempts = 1, questions, series = '', starts_at, ends_at } = body;
  if (!title?.trim() || !(duration_min > 0) || !(negative >= 0) || !(max_attempts >= 1)) fail(400, 'Check title, duration, negative marks and attempts');
  if (!Array.isArray(questions) || !questions.length) fail(400, 'Add at least one question');
  for (const q of questions) {
    if (!TYPES.includes(q.type) || !q.prompt?.trim() || !(q.marks > 0)) fail(400, 'Every question needs a type, text and marks');
    if (q.type === 'descriptive') continue;
    if (q.type === 'boolean') q.options = ['True', 'False'];
    const valid = Array.isArray(q.options) && q.options.length > 1 && Array.isArray(q.answer) && q.answer.length > 0
      && q.answer.every((a: any) => Number.isInteger(a) && a >= 0 && a < q.options.length)
      && (q.type === 'multiple' || q.answer.length === 1);
    if (!valid) fail(400, `Check options and correct answer: ${q.prompt}`);
  }
  const from = starts_at ? new Date(starts_at) : null, to = ends_at ? new Date(ends_at) : null;
  if ((from && isNaN(+from)) || (to && isNaN(+to)) || (from && to && to <= from)) fail(400, 'End time must be after start time');
  return [title.trim(), duration_min, negative, max_attempts, JSON.stringify(questions), String(series).trim(), from, to];
}
exams.post('/batches/:id/tests', staff, async (req: any, res) => {
  const batch = await requireBatch(req.user, req.params.id), f = parse(req.body);
  const t = await one(`INSERT INTO tests(title,duration_min,negative,max_attempts,questions,series,starts_at,ends_at,batch_id,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [...f, batch, req.user.id]);
  await notifyBatch(batch, `New test: ${f[0]}`);
  await audit(req.user.id, 'test.create', t.id);
  res.status(201).json(t);
});
async function staffTest(req: any) {
  const t = await one('SELECT * FROM tests WHERE id=$1', [Number(req.params.id) || 0]);
  if (!t) fail(404, 'Test not found');
  await requireBatch(req.user, t.batch_id);
  return t;
}
const attempted = async (testId: number) => !!(await one('SELECT 1 FROM attempts WHERE test_id=$1', [testId]));
exams.get('/tests/:id', staff, async (req: any, res) => res.json(await staffTest(req)));
exams.put('/tests/:id', staff, async (req: any, res) => {
  const t = await staffTest(req);
  if (await attempted(t.id)) fail(409, 'Students have already attempted this test, so it cannot be edited');
  await many(`UPDATE tests SET title=$1,duration_min=$2,negative=$3,max_attempts=$4,questions=$5,series=$6,starts_at=$7,ends_at=$8 WHERE id=$9`, [...parse(req.body), t.id]);
  res.json({ ok: true });
});
exams.patch('/tests/:id', staff, async (req: any, res) => {
  const t = await staffTest(req);
  await many('UPDATE tests SET published=$1 WHERE id=$2', [!!req.body.published, t.id]);
  res.json({ ok: true });
});
exams.delete('/tests/:id', staff, async (req: any, res) => {
  const t = await staffTest(req);
  if (await attempted(t.id)) fail(409, 'This test has attempts. Unpublish it instead.');
  await many('DELETE FROM tests WHERE id=$1', [t.id]);
  await audit(req.user.id, 'test.delete', t.id);
  res.json({ ok: true });
});

export function grade(questions: any[], answers: any, negative: number, manual: any = {}) {
  let score = 0, pending = false;
  questions.forEach((q, i) => {
    const a = answers[i];
    if (q.type === 'descriptive') {
      if (manual[i] != null) score += manual[i];
      else if (typeof a === 'string' && a.trim()) pending = true;
      return;
    }
    if (!Array.isArray(a) || !a.length) return;
    const right = a.length === q.answer.length && q.answer.every((x: number) => a.includes(x));
    score += right ? q.marks : -negative;
  });
  return { score, pending };
}
const publicQuestions = (qs: any[]) => qs.map(({ answer, ...q }) => q);

async function finish(a: any, t: any) {
  const r = grade(t.questions, a.answers, t.negative);
  await many('UPDATE attempts SET submitted_at=least(now(),deadline), score=$1, pending=$2 WHERE id=$3 AND submitted_at IS NULL',
    [r.score, r.pending, a.id]);
  return r;
}
exams.post('/tests/:id/start', student, async (req: any, res) => {
  const t = await one('SELECT * FROM tests WHERE id=$1', [Number(req.params.id) || 0]);
  if (!t || !t.published) fail(404, 'Test not found');
  await requireBatch(req.user, t.batch_id);
  if (t.starts_at && new Date() < t.starts_at) fail(409, 'This test has not opened yet');
  const mine = await many('SELECT * FROM attempts WHERE test_id=$1 AND user_id=$2 ORDER BY number', [t.id, req.user.id]);
  let a = mine.find((x) => !x.submitted_at);
  if (a && new Date(a.deadline) <= new Date()) { await finish(a, t); a = undefined; }
  if (!a) {
    if (t.ends_at && new Date() >= t.ends_at) fail(409, 'This test has closed');
    if (mine.length >= t.max_attempts) fail(409, 'No attempts left');
    a = await one(`INSERT INTO attempts(test_id,user_id,number,deadline)
      VALUES($1,$2,$3, least(now() + make_interval(mins => $4), $5::timestamptz)) RETURNING *`, [t.id, req.user.id, mine.length + 1, t.duration_min, t.ends_at]);
  }
  res.json({ attempt_id: a.id, title: t.title, seconds_left: Math.max(0, Math.round((+new Date(a.deadline) - Date.now()) / 1000)),
    answers: a.answers, questions: publicQuestions(t.questions) });
});
async function myAttempt(req: any) {
  const a = await one('SELECT * FROM attempts WHERE id=$1 AND user_id=$2', [Number(req.params.id) || 0, req.user.id]);
  if (!a) fail(404, 'Attempt not found');
  const t = await one('SELECT * FROM tests WHERE id=$1', [a.test_id]);
  await requireBatch(req.user, t.batch_id);
  if (a.submitted_at) fail(409, 'Already submitted');
  return { a, t };
}
// 10s grace for network delay; after that only the answers saved in time are graded.
const onTime = (a: any) => Date.now() <= +new Date(a.deadline) + 10_000;
exams.put('/attempts/:id', student, async (req: any, res) => {
  const { a } = await myAttempt(req);
  if (!onTime(a)) fail(409, 'Time is over');
  await many('UPDATE attempts SET answers=$1 WHERE id=$2', [JSON.stringify(req.body.answers || {}), a.id]);
  res.json({ ok: true });
});
exams.post('/attempts/:id/submit', student, async (req: any, res) => {
  const { a, t } = await myAttempt(req);
  if (onTime(a) && req.body.answers) {
    a.answers = req.body.answers;
    await many('UPDATE attempts SET answers=$1 WHERE id=$2', [JSON.stringify(a.answers), a.id]);
  }
  res.json(await finish(a, t));
});

exams.get('/tests/:id/results', staff, async (req: any, res) => {
  const t = await one('SELECT * FROM tests WHERE id=$1', [Number(req.params.id) || 0]);
  if (!t) fail(404, 'Test not found');
  await requireBatch(req.user, t.batch_id);
  for (const a of await many('SELECT * FROM attempts WHERE test_id=$1 AND submitted_at IS NULL AND deadline<now()', [t.id])) await finish(a, t);
  res.json({ questions: t.questions, attempts: await many(`SELECT a.id,u.name,a.number,a.score,a.pending,a.answers,a.awarded
    FROM attempts a JOIN users u ON u.id=a.user_id WHERE a.test_id=$1 AND a.submitted_at IS NOT NULL ORDER BY a.id`, [t.id]) });
});
exams.post('/attempts/:id/grade', staff, async (req: any, res) => {
  const a = await one('SELECT * FROM attempts WHERE id=$1 AND submitted_at IS NOT NULL', [Number(req.params.id) || 0]);
  if (!a) fail(404, 'Attempt not found');
  const t = await one('SELECT * FROM tests WHERE id=$1', [a.test_id]);
  await requireBatch(req.user, t.batch_id);
  const awarded = { ...a.awarded, ...req.body.awarded };
  for (const [i, m] of Object.entries(awarded)) {
    const q = t.questions[Number(i)];
    if (q?.type !== 'descriptive' || !(Number(m) >= 0 && Number(m) <= q.marks) || typeof m !== 'number') fail(400, 'Marks are out of range');
  }
  const r = grade(t.questions, a.answers, t.negative, awarded);
  await many('UPDATE attempts SET awarded=$1, score=$2, pending=$3 WHERE id=$4', [JSON.stringify(awarded), r.score, r.pending, a.id]);
  if (!r.pending) await notifyUser(a.user_id, `Your result is ready: ${t.title}`);
  await audit(req.user.id, 'test.grade', a.id);
  res.json(r);
});
