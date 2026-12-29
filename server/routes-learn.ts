import express, { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { many, one } from './db';
import { auth, audit, fail, requireBatch, hashPassword, sha } from './auth';
import { notifyBatch, notifyUser, staffScope } from './notify';
import { DIR, TYPES } from './routes-content';
import { grade } from './routes-tests';
import { completion } from './routes-shop';

export const learn = Router();
const guard = auth('admin'), staff = auth('admin', 'teacher'), student = auth('student');
const num = (v: unknown) => Number(v) || 0;
const raw = (mb: number) => express.raw({ type: 'application/octet-stream', limit: `${mb}mb` });
/** Saves a small uploaded file after checking that its contents match its extension. */
function store(body: any, filename: string, allowed: RegExp) {
  const ext = extname(filename).toLowerCase(), type = TYPES[ext];
  if (!type || !allowed.test(ext)) fail(400, 'This file type is not allowed here');
  if (!Buffer.isBuffer(body) || !body.length || !type[1](body.subarray(0, 12))) fail(400, 'File is empty or does not match its type');
  const name = randomBytes(16).toString('hex') + ext;
  writeFileSync(join(DIR(), name), body);
  return name;
}
const remove = (name?: string | null) => { if (name && existsSync(join(DIR(), name))) unlinkSync(join(DIR(), name)); };

// ---- Course thumbnails (public for published courses) ----
learn.put('/admin/courses/:id/thumbnail', guard, raw(2), async (req: any, res) => {
  const c = await one('SELECT thumbnail FROM courses WHERE id=$1', [num(req.params.id)]);
  if (!c) fail(404, 'Course not found');
  const name = store(req.body, String(req.query.filename || ''), /^\.(png|jpe?g|webp)$/);
  await many('UPDATE courses SET thumbnail=$1 WHERE id=$2', [name, num(req.params.id)]);
  remove(c.thumbnail);
  res.json({ ok: true });
});
learn.get('/courses/:id/thumbnail', async (req, res) => {
  const c = await one('SELECT thumbnail FROM courses WHERE id=$1 AND published AND NOT archived', [num(req.params.id)]);
  if (!c?.thumbnail) fail(404, 'No image');
  res.sendFile(join(DIR(), c.thumbnail));
});

// ---- Assignments ----
learn.get('/assignments', auth(), async (req: any, res) => {
  if (req.user.role === 'student') return res.json(await many(`SELECT a.id,a.title,a.instructions,a.due_at,a.max_marks,a.batch_id,c.title AS course,
    s.id AS submission_id,s.filename,s.marks,s.feedback FROM assignments a JOIN batches b ON b.id=a.batch_id JOIN courses c ON c.id=b.course_id
    JOIN enrolments e ON e.batch_id=a.batch_id AND e.user_id=$1 AND e.expires_at>now()
    LEFT JOIN submissions s ON s.assignment_id=a.id AND s.user_id=$1 ORDER BY a.due_at DESC`, [req.user.id]));
  res.json(await many(`SELECT a.id,a.title,a.instructions,a.due_at,a.max_marks,a.batch_id,c.title AS course,
    (SELECT count(*)::int FROM submissions s WHERE s.assignment_id=a.id) AS submissions FROM assignments a
    JOIN batches b ON b.id=a.batch_id JOIN courses c ON c.id=b.course_id WHERE ${staffScope(req.user, 'a.batch_id')} ORDER BY a.due_at DESC`, [req.user.id]));
});
learn.post('/assignments', staff, async (req: any, res) => {
  const batch = await requireBatch(req.user, req.body.batch_id), title = String(req.body.title || '').trim();
  const due = new Date(req.body.due_at), max = Number(req.body.max_marks);
  if (!title || isNaN(+due) || !Number.isInteger(max) || max < 1) fail(400, 'Title, due date and marks are required');
  const a = await one('INSERT INTO assignments(batch_id,title,instructions,due_at,max_marks,created_by) VALUES($1,$2,$3,$4,$5,$6) RETURNING id',
    [batch, title, String(req.body.instructions || ''), due, max, req.user.id]);
  await notifyBatch(batch, `New assignment: ${title}`);
  res.status(201).json(a);
});
async function assignment(req: any, id: unknown) {
  const a = await one('SELECT * FROM assignments WHERE id=$1', [num(id)]);
  if (!a) fail(404, 'Assignment not found');
  await requireBatch(req.user, a.batch_id);
  return a;
}
learn.delete('/assignments/:id', staff, async (req: any, res) => {
  const a = await assignment(req, req.params.id);
  const files = await many('SELECT stored FROM submissions WHERE assignment_id=$1', [a.id]);
  await many('DELETE FROM assignments WHERE id=$1', [a.id]);
  files.forEach((f) => remove(f.stored));
  await audit(req.user.id, 'assignment.delete', a.id);
  res.json({ ok: true });
});
learn.put('/assignments/:id/submission', student, raw(20), async (req: any, res) => {
  const a = await assignment(req, req.params.id), filename = String(req.query.filename || '').slice(0, 200);
  if (new Date() > a.due_at) fail(409, 'The due date has passed');
  const old = await one('SELECT stored,marks FROM submissions WHERE assignment_id=$1 AND user_id=$2', [a.id, req.user.id]);
  if (old?.marks != null) fail(409, 'This work has already been marked');
  const name = store(req.body, filename, /^\.(pdf|docx?|pptx?|xlsx?|png|jpe?g|webp)$/);
  await many(`INSERT INTO submissions(assignment_id,user_id,filename,stored) VALUES($1,$2,$3,$4)
    ON CONFLICT(assignment_id,user_id) DO UPDATE SET filename=excluded.filename,stored=excluded.stored,submitted_at=now()`, [a.id, req.user.id, filename, name]);
  remove(old?.stored);
  res.json({ ok: true });
});
learn.get('/assignments/:id/submissions', staff, async (req: any, res) => {
  const a = await assignment(req, req.params.id);
  res.json(await many(`SELECT s.id,u.name,s.filename,s.marks,s.feedback,s.submitted_at FROM submissions s JOIN users u ON u.id=s.user_id
    WHERE s.assignment_id=$1 ORDER BY u.name`, [a.id]));
});
async function submission(req: any) {
  const s = await one('SELECT * FROM submissions WHERE id=$1', [num(req.params.id)]);
  if (!s || (req.user.role === 'student' && s.user_id !== req.user.id)) fail(404, 'Submission not found');
  return { s, a: await assignment(req, s.assignment_id) };
}
learn.get('/submissions/:id/file', auth(), async (req: any, res) => {
  const { s } = await submission(req);
  res.attachment(s.filename).setHeader('Cache-Control', 'private, no-store');
  res.sendFile(join(DIR(), s.stored), { cacheControl: false });
});
learn.patch('/submissions/:id', staff, async (req: any, res) => {
  const { s, a } = await submission(req), marks = Number(req.body.marks);
  if (!(marks >= 0 && marks <= a.max_marks)) fail(400, 'Marks are out of range');
  await many('UPDATE submissions SET marks=$1, feedback=$2 WHERE id=$3', [marks, String(req.body.feedback || '').slice(0, 2000), s.id]);
  await notifyUser(s.user_id, `Your assignment is marked: ${a.title}`);
  res.json({ ok: true });
});

// ---- Subjects and chapters ----
learn.get('/chapters', auth(), async (_q, res) => res.json(await many('SELECT * FROM chapters ORDER BY subject,id')));
learn.post('/admin/chapters', guard, async (req: any, res) => {
  const subject = String(req.body.subject || '').trim(), name = String(req.body.name || '').trim();
  if (!subject || !name) fail(400, 'Subject and chapter are required');
  await many('INSERT INTO chapters(subject,name) VALUES($1,$2)', [subject, name]);
  res.status(201).json({ ok: true });
});
learn.delete('/admin/chapters/:id', guard, async (req, res) => {
  await many('DELETE FROM chapters WHERE id=$1', [num(req.params.id)]);
  res.json({ ok: true });
});

// ---- Student results and answer review ----
learn.get('/results/mine', student, async (req: any, res) => res.json(await many(
  `SELECT a.id,t.title,a.number,a.score,a.pending,a.submitted_at FROM attempts a JOIN tests t ON t.id=a.test_id
   WHERE a.user_id=$1 AND a.submitted_at IS NOT NULL ORDER BY a.submitted_at DESC`, [req.user.id])));
learn.get('/attempts/:id/review', student, async (req: any, res) => {
  const a = await one('SELECT * FROM attempts WHERE id=$1 AND user_id=$2 AND submitted_at IS NOT NULL', [num(req.params.id), req.user.id]);
  if (!a) fail(404, 'Result not found');
  const t = await one('SELECT * FROM tests WHERE id=$1', [a.test_id]);
  await requireBatch(req.user, t.batch_id);
  const { n } = await one('SELECT count(*)::int AS n FROM attempts WHERE test_id=$1 AND user_id=$2 AND submitted_at IS NOT NULL', [t.id, req.user.id]);
  // Answers stay hidden while the student can still attempt the test again.
  const reveal = n >= t.max_attempts || (!!t.ends_at && new Date() > t.ends_at);
  res.json({ title: t.title, reveal, score: a.score, total: t.questions.reduce((s: number, q: any) => s + q.marks, 0),
    questions: t.questions.map((q: any, i: number) => {
      const given = a.answers[i];
      return { prompt: q.prompt, type: q.type, options: q.options, marks: q.marks, given, awarded: a.awarded[i],
        ...(reveal && q.type !== 'descriptive' ? { answer: q.answer, got: grade([q], { 0: given }, t.negative).score } : {}) };
    }) });
});

// ---- Home dashboard ----
learn.get('/overview', auth(), async (req: any, res) => {
  const u = req.user;
  if (u.role === 'admin') return res.json({
    cards: await one(`SELECT (SELECT count(*)::int FROM users WHERE role='student') AS "Students",
      (SELECT count(*)::int FROM users WHERE role='teacher') AS "Teachers",
      (SELECT count(*)::int FROM courses WHERE published AND NOT archived) AS "Active courses",
      (SELECT count(*)::int FROM batches) AS "Batches",
      (SELECT count(*)::int FROM live_classes WHERE status<>'cancelled' AND (starts_at AT TIME ZONE 'Asia/Kolkata')::date=(now() AT TIME ZONE 'Asia/Kolkata')::date) AS "Classes today",
      (SELECT count(*)::int FROM materials WHERE mime LIKE 'video/%') AS "Recorded lectures",
      (SELECT coalesce(sum(amount),0)::int FROM orders WHERE status='paid') AS "Revenue (₹)"`),
    payments: await many(`SELECT u.name,o.amount,o.created_at FROM orders o JOIN users u ON u.id=o.user_id WHERE o.status='paid' ORDER BY o.id DESC LIMIT 5`),
    registrations: await many(`SELECT name,email,created_at FROM users WHERE role='student' ORDER BY id DESC LIMIT 5`) });
  if (u.role === 'teacher') return res.json({ cards: await one(`SELECT
    (SELECT count(*)::int FROM batch_teachers WHERE user_id=$1) AS "My batches",
    (SELECT count(*)::int FROM live_classes l JOIN batch_teachers t ON t.batch_id=l.batch_id AND t.user_id=$1 WHERE l.status='scheduled') AS "Scheduled classes",
    (SELECT count(*)::int FROM materials WHERE uploader_id=$1) AS "My uploads",
    (SELECT count(*)::int FROM submissions s JOIN assignments a ON a.id=s.assignment_id JOIN batch_teachers t ON t.batch_id=a.batch_id AND t.user_id=$1 WHERE s.marks IS NULL) AS "Work to mark"`, [u.id]) });
  const mine = `(SELECT batch_id FROM enrolments WHERE user_id=$1 AND expires_at>now())`;
  const cards = await one(`SELECT
    (SELECT count(*)::int FROM enrolments WHERE user_id=$1 AND expires_at>now()) AS "Enrolled courses",
    (SELECT count(*)::int FROM live_classes WHERE batch_id IN ${mine} AND status IN('scheduled','live')) AS "Upcoming classes",
    (SELECT count(*)::int FROM progress p JOIN materials m ON m.id=p.material_id WHERE p.user_id=$1 AND p.completed AND m.batch_id IN ${mine}) AS "Completed lectures",
    (SELECT count(*)::int FROM tests t WHERE t.published AND t.batch_id IN ${mine} AND (t.ends_at IS NULL OR t.ends_at>now())
      AND NOT EXISTS(SELECT 1 FROM attempts a WHERE a.test_id=t.id AND a.user_id=$1 AND a.submitted_at IS NOT NULL)) AS "Pending tests",
    (SELECT count(*)::int FROM materials WHERE published AND mime LIKE 'video/%' AND batch_id IN ${mine}) AS videos`, [u.id]);
  const { videos, ...shown } = cards;
  res.json({
    cards: { ...shown, 'Progress (%)': videos ? Math.round(100 * shown['Completed lectures'] / videos) : 0 },
    courses: await completion(u.id),
    recent: await many(`SELECT id,title,subject,batch_id,mime FROM materials WHERE published AND batch_id IN ${mine} ORDER BY id DESC LIMIT 6`, [u.id]),
  });
});

// ---- Password reset by email ----
const mail = () => {
  const { RESEND_API_KEY: key, MAIL_FROM: from, APP_URL: url } = process.env;
  return key && from && url ? { key, from, url: url.replace(/\/$/, '') } : null;
};
export const resetRouter = (limit: any) => {
  const r = Router();
  r.post('/forgot', limit, async (req, res) => {
    const m = mail() || fail(503, 'Email reset is not set up. Please ask your institute to reset your password.');
    const u = await one('SELECT id,email FROM users WHERE email=$1 AND active', [String(req.body.email || '').trim().toLowerCase()]);
    if (u) {
      const token = randomBytes(32).toString('hex');
      await many('DELETE FROM reset_tokens WHERE user_id=$1', [u.id]);
      await many(`INSERT INTO reset_tokens VALUES($1,$2,now() + interval '1 hour')`, [sha(token), u.id]);
      const sent = await fetch(process.env.RESEND_URL || 'https://api.resend.com/emails', {
        method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${m!.key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: m!.from, to: u.email, subject: 'Reset your password',
          text: `Open this link within one hour to choose a new password:\n${m!.url}/#/reset/${token}\n\nIgnore this email if you did not ask for it.` }),
      }).then((x) => x.ok, () => false);
      if (!sent) console.error('Password reset email could not be sent');
    }
    res.json({ ok: true }); // same answer whether or not the account exists
  });
  r.post('/reset', limit, async (req, res) => {
    const hash = hashPassword(req.body.password);
    const t = await one('DELETE FROM reset_tokens WHERE token_hash=$1 AND expires_at>now() RETURNING user_id', [sha(String(req.body.token))]);
    if (!t) fail(400, 'This link has expired. Ask for a new one.');
    await many('UPDATE users SET password_hash=$1 WHERE id=$2', [hash, t.user_id]);
    await many('DELETE FROM sessions WHERE user_id=$1', [t.user_id]);
    res.json({ ok: true });
  });
  return r;
};
