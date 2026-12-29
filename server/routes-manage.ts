import { Router } from 'express';
import { many, one } from './db';
import { auth, audit, fail } from './auth';
import { notifyBatch, staffScope } from './notify';

export const manage = Router();
const guard = auth('admin'), staff = auth('admin', 'teacher');
const id = (v: unknown) => Number(v) || 0;
const text = (v: unknown, name: string) => { const s = String(v ?? '').trim(); if (!s) fail(400, `${name} is required`); return s; };

// ---- Courses and batches ----
manage.put('/admin/courses/:id', guard, async (req: any, res) => {
  const d = req.body, price = Number(d.price), offer = d.offer_price === '' || d.offer_price == null ? null : Number(d.offer_price);
  if (!Number.isInteger(price) || price < 0 || (offer !== null && !(Number.isInteger(offer) && offer >= 0))) fail(400, 'Invalid price');
  if (!(Number(d.validity_days) >= 1)) fail(400, 'Invalid validity');
  await many(`UPDATE courses SET title=$1,board=$2,class_level=$3,description=$4,syllabus=$5,price=$6,offer_price=$7,validity_days=$8,archived=$9,
    published=published AND NOT $9::boolean WHERE id=$10`,
    [text(d.title, 'Title'), text(d.board, 'Board'), text(d.class_level, 'Class'), String(d.description || ''), String(d.syllabus || ''),
     price, offer, Number(d.validity_days), d.archived === true || d.archived === 'on', id(req.params.id)]);
  await audit(req.user.id, 'course.edit', req.params.id);
  res.json({ ok: true });
});
// Details beyond title and price. Only the fields that are sent are changed.
manage.patch('/admin/courses/:id/details', guard, async (req: any, res) => {
  const d = req.body, cid = id(req.params.id);
  for (const k of ['category', 'subjects', 'duration', 'eligibility', 'prerequisites']) {
    if (typeof d[k] === 'string') await many(`UPDATE courses SET ${k}=$1 WHERE id=$2`, [d[k].slice(0, 4000), cid]);
  }
  for (const k of ['start_date', 'end_date']) {
    if (typeof d[k] !== 'string') continue;
    if (d[k] && !/^\d{4}-\d{2}-\d{2}$/.test(d[k])) fail(400, 'Invalid date');
    await many(`UPDATE courses SET ${k}=$1 WHERE id=$2`, [d[k] || null, cid]);
  }
  if (d.enrol_limit !== undefined) {
    const n = d.enrol_limit === '' || d.enrol_limit === null ? null : Number(d.enrol_limit);
    if (n !== null && !(Number.isInteger(n) && n > 0)) fail(400, 'Seat limit must be a positive number');
    await many('UPDATE courses SET enrol_limit=$1 WHERE id=$2', [n, cid]);
  }
  if (typeof d.enrol_open === 'boolean') await many('UPDATE courses SET enrol_open=$1 WHERE id=$2', [d.enrol_open, cid]);
  await audit(req.user.id, 'course.details', cid);
  res.json({ ok: true });
});
manage.delete('/admin/courses/:id', guard, async (req: any, res) => {
  // Removes the course's empty batches too; a batch with students or content still blocks the delete.
  await many('WITH b AS (DELETE FROM batches WHERE course_id=$1) DELETE FROM courses WHERE id=$1', [id(req.params.id)]);
  await audit(req.user.id, 'course.delete', req.params.id);
  res.json({ ok: true });
});
manage.get('/admin/batches', guard, async (_q, res) => res.json(await many(`SELECT b.id,b.name,c.title,
  (SELECT count(*)::int FROM enrolments e WHERE e.batch_id=b.id) AS students,
  (SELECT string_agg(u.name, ', ') FROM batch_teachers t JOIN users u ON u.id=t.user_id WHERE t.batch_id=b.id) AS teachers
  FROM batches b JOIN courses c ON c.id=b.course_id ORDER BY b.id`)));
manage.patch('/admin/batches/:id', guard, async (req: any, res) => {
  await many('UPDATE batches SET name=$1 WHERE id=$2', [text(req.body.name, 'Name'), id(req.params.id)]);
  res.json({ ok: true });
});
manage.delete('/admin/batches/:id', guard, async (req: any, res) => {
  await many('DELETE FROM batches WHERE id=$1', [id(req.params.id)]);
  await audit(req.user.id, 'batch.delete', req.params.id);
  res.json({ ok: true });
});
manage.delete('/admin/batches/:id/members/:user', guard, async (req: any, res) => {
  const p = [id(req.params.id), id(req.params.user)];
  await many('DELETE FROM batch_teachers WHERE batch_id=$1 AND user_id=$2', p);
  await many('DELETE FROM enrolments WHERE batch_id=$1 AND user_id=$2', p);
  await audit(req.user.id, 'batch.remove', p.join(':'));
  res.json({ ok: true });
});

// ---- People ----
manage.put('/admin/users/:id', guard, async (req: any, res) => {
  const email = text(req.body.email, 'Email').toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Invalid email');
  await many(`UPDATE users SET name=$1,email=$2,phone=$3 WHERE id=$4 AND role<>'admin'`,
    [text(req.body.name, 'Name'), email, String(req.body.phone || '').trim() || null, id(req.params.id)]);
  await audit(req.user.id, 'user.edit', req.params.id);
  res.json({ ok: true });
});
// Leading = + - @ would be run as a formula by spreadsheet apps.
const cell = (v: unknown) => `"${String(v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
manage.get('/admin/export/students.csv', guard, async (_q, res) => {
  const rows = await many(`SELECT u.id,u.name,u.email,u.phone,u.active,string_agg(c.title, '; ') AS courses FROM users u
    LEFT JOIN enrolments e ON e.user_id=u.id LEFT JOIN courses c ON c.id=e.course_id WHERE u.role='student' GROUP BY u.id ORDER BY u.id`);
  res.attachment('students.csv').type('text/csv').send(['Registration,Name,Email,Mobile,Active,Courses',
    ...rows.map((r) => [r.id, r.name, r.email, r.phone, r.active, r.courses].map(cell).join(','))].join('\n'));
});

// ---- Content library and test series ----
manage.get('/library', staff, async (req: any, res) => res.json(await many(`SELECT m.id,m.title,m.subject,m.chapter,m.mime,m.published,m.downloadable,
  m.uploader_id,m.batch_id,c.title AS course,u.name AS uploader,m.created_at FROM materials m JOIN batches b ON b.id=m.batch_id
  JOIN courses c ON c.id=b.course_id JOIN users u ON u.id=m.uploader_id WHERE ${staffScope(req.user, 'm.batch_id')} ORDER BY m.id DESC`, [req.user.id])));
manage.get('/tests', staff, async (req: any, res) => res.json(await many(`SELECT t.id,t.title,t.series,t.duration_min,t.published,t.starts_at,t.ends_at,
  t.batch_id,c.title AS course,b.name AS batch,
  (SELECT count(*)::int FROM attempts a WHERE a.test_id=t.id AND submitted_at IS NOT NULL) AS submissions
  FROM tests t JOIN batches b ON b.id=t.batch_id JOIN courses c ON c.id=b.course_id WHERE ${staffScope(req.user, 't.batch_id')}
  ORDER BY t.series,t.id`, [req.user.id])));

// ---- Coupons and refunds ----
manage.get('/admin/coupons', guard, async (_q, res) => res.json(await many('SELECT * FROM coupons ORDER BY code')));
manage.post('/admin/coupons', guard, async (req: any, res) => {
  const percent = Number(req.body.percent), max = Number(req.body.max_uses);
  if (!Number.isInteger(percent) || percent < 1 || percent > 100 || !Number.isInteger(max) || max < 1) fail(400, 'Percent must be 1 to 100 and uses at least 1');
  const day = (v: string, time: string) => (v ? new Date(`${v}T${time}+05:30`) : null);
  await many('INSERT INTO coupons(code,percent,max_uses,expires_at,starts_at,course_id) VALUES($1,$2,$3,$4,$5,$6)',
    [text(req.body.code, 'Code').toUpperCase(), percent, max, day(req.body.expires_at, '23:59:59'), day(req.body.starts_at, '00:00:00'), id(req.body.course_id) || null]);
  res.status(201).json({ ok: true });
});
manage.patch('/admin/coupons/:code', guard, async (req: any, res) => {
  await many('UPDATE coupons SET active=$1 WHERE code=$2', [!!req.body.active, req.params.code]);
  res.json({ ok: true });
});
// ---- Notifications ----
manage.get('/notifications', auth(), async (req: any, res) => res.json(await many(
  'SELECT id,body,read,created_at FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [req.user.id])));
manage.post('/notifications/read', auth(), async (req: any, res) => {
  await many('UPDATE notifications SET read=true WHERE user_id=$1', [req.user.id]);
  res.json({ ok: true });
});
manage.post('/admin/notify', guard, async (req: any, res) => {
  const body = text(req.body.body, 'Message');
  if (req.body.batch_id) await notifyBatch(id(req.body.batch_id), body);
  else await many(`INSERT INTO notifications(user_id,body) SELECT id,$1 FROM users WHERE active AND role<>'admin'`, [body]);
  await audit(req.user.id, 'notify.send', req.body.batch_id || 'all');
  res.json({ ok: true });
});

// ---- Website settings ----
export const DEFAULTS: Record<string, string> = {
  site_name: 'Ohm Classes', headline: 'Learn every chapter. Walk into the exam ready.',
  subtitle: 'Notes, recorded lessons and timed tests for Class 8–10, JAC and CBSE.',
  about: '', contact: '', faq: '', testimonials: '', boards: 'CBSE, JAC', categories: 'School, Board exam, Crash course', privacy: '', terms: '', refunds: '', classes: '8, 9, 10', subjects: 'Mathematics, Science, English, Hindi, Social Science',
};
manage.get('/settings', async (_q, res) => {
  const rows = await many('SELECT key,value FROM settings');
  res.json({ ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) });
});
manage.put('/admin/settings', guard, async (req: any, res) => {
  for (const key of Object.keys(DEFAULTS)) {
    if (typeof req.body[key] === 'string') await many('INSERT INTO settings VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=excluded.value', [key, req.body[key].slice(0, ['privacy', 'terms', 'refunds'].includes(key) ? 30000 : 4000)]);
  }
  await audit(req.user.id, 'settings.update', 'website');
  res.json({ ok: true });
});

// ---- Reports ----
manage.get('/admin/reports', guard, async (_q, res) => res.json({
  courses: await many(`SELECT c.title,
    (SELECT count(*)::int FROM enrolments e WHERE e.course_id=c.id) AS students,
    (SELECT coalesce(sum(i.amount),0)::int FROM order_items i JOIN orders o ON o.id=i.order_id WHERE i.course_id=c.id AND o.status='paid') AS revenue
    FROM courses c ORDER BY c.id`),
  tests: await many(`SELECT t.title, count(a.id)::int AS submissions, round(avg(a.score)::numeric,1)::float8 AS average
    FROM tests t LEFT JOIN attempts a ON a.test_id=t.id AND a.submitted_at IS NOT NULL GROUP BY t.id ORDER BY t.id`),
  attendance: await many(`SELECT u.name, count(*)::int AS classes, count(*) FILTER (WHERE a.present)::int AS present
    FROM attendance a JOIN users u ON u.id=a.user_id GROUP BY u.id ORDER BY u.name`),
}));
