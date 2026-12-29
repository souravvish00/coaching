import { Router } from 'express';
import { many, one, type Q } from './db';
import { courses } from './pricing';
import { auth, audit, fail, hashPassword } from './auth';

export const admin = Router();
const guard = auth('admin');
const int = (v: any, name: string) => { const n = Number(v); if (!Number.isInteger(n) || n < 0) fail(400, `Invalid ${name}`); return n; };
const text = (v: any, name: string) => { const s = String(v ?? '').trim(); if (!s) fail(400, `${name} is required`); return s; };

export async function createUser(d: any, role: string) {
  if (!['teacher', 'student'].includes(role)) fail(400, 'Role must be teacher or student');
  const email = text(d.email, 'Email').toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) fail(400, 'Invalid email');
  return one('INSERT INTO users(role,name,email,phone,password_hash) VALUES($1,$2,$3,$4,$5) RETURNING id',
    [role, text(d.name, 'Name'), email, String(d.phone || '').trim() || null, hashPassword(d.password)]);
}

admin.get('/admin/stats', guard, async (_q, res) => {
  res.json(await one(`SELECT
    (SELECT count(*)::int FROM users WHERE role='student') AS students,
    (SELECT count(*)::int FROM users WHERE role='teacher') AS teachers,
    (SELECT count(*)::int FROM courses WHERE published) AS courses,
    (SELECT count(*)::int FROM batches) AS batches,
    (SELECT coalesce(sum(amount),0)::int FROM orders WHERE status='paid') AS revenue`));
});
admin.get('/admin/users', guard, async (_q, res) => {
  res.json(await many(`SELECT id,role,name,email,phone,active,created_at,last_login_at FROM users WHERE role<>'admin' ORDER BY role DESC,id`));
});
admin.post('/admin/users', guard, async (req: any, res) => {
  const u = await createUser(req.body, req.body.role);
  await audit(req.user.id, 'user.create', u.id);
  res.status(201).json(u);
});
// CSV rows: name,email,phone,password (no commas inside values)
admin.post('/admin/users/import', guard, async (req: any, res) => {
  const errors: string[] = []; let created = 0;
  const lines = String(req.body.csv || '').split(/\r?\n/).filter((l) => l.trim());
  if (lines.length > 500) fail(400, 'Import at most 500 rows at a time');
  for (const [i, line] of lines.entries()) {
    const [name, email, phone, password] = line.split(',').map((s) => s.trim());
    if (i === 0 && name.toLowerCase() === 'name') continue;
    try { await createUser({ name, email, phone, password }, 'student'); created++; }
    catch (e: any) { errors.push(`Row ${i + 1}: ${e.code === '23505' ? 'duplicate email or phone' : e.message}`); }
  }
  await audit(req.user.id, 'user.import', created);
  res.json({ created, errors });
});
admin.patch('/admin/users/:id', guard, async (req: any, res) => {
  const id = int(req.params.id, 'user'), { active, password } = req.body;
  if (!(await one(`SELECT 1 FROM users WHERE id=$1 AND role<>'admin'`, [id]))) fail(404, 'User not found');
  if (typeof active === 'boolean') await many('UPDATE users SET active=$1 WHERE id=$2', [active, id]);
  if (password) await many('UPDATE users SET password_hash=$1 WHERE id=$2', [hashPassword(password), id]);
  if (password || active === false) await many('DELETE FROM sessions WHERE user_id=$1', [id]);
  await audit(req.user.id, 'user.update', id);
  res.json({ ok: true });
});

admin.get('/admin/courses', guard, async (_q, res) => res.json(await courses('true')));
admin.post('/admin/courses', guard, async (req: any, res) => {
  const d = req.body;
  const c = await one(`INSERT INTO courses(title,board,class_level,description,price,offer_price,validity_days,published)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [text(d.title, 'Title'), text(d.board, 'Board'), text(d.class_level, 'Class'), String(d.description || ''),
     int(d.price, 'price'), d.offer_price === '' || d.offer_price == null ? null : int(d.offer_price, 'offer price'),
     int(d.validity_days || 365, 'validity'), !!d.published]);
  await many(`INSERT INTO batches(course_id,name) VALUES($1,'Batch A')`, [c.id]);
  await audit(req.user.id, 'course.create', c.id);
  res.status(201).json(c);
});
admin.patch('/admin/courses/:id', guard, async (req: any, res) => {
  await many('UPDATE courses SET published=$1 WHERE id=$2', [!!req.body.published, int(req.params.id, 'course')]);
  await audit(req.user.id, 'course.publish', `${req.params.id}=${!!req.body.published}`);
  res.json({ ok: true });
});
admin.post('/admin/batches', guard, async (req: any, res) => {
  const b = await one('INSERT INTO batches(course_id,name) VALUES($1,$2) RETURNING id',
    [int(req.body.course_id, 'course'), text(req.body.name, 'Batch name')]);
  await audit(req.user.id, 'batch.create', b.id);
  res.status(201).json(b);
});
// Assign a teacher or manually enrol a student.
admin.post('/admin/batches/:id/members', guard, async (req: any, res) => {
  const batch = int(req.params.id, 'batch');
  const u = await one('SELECT id,role FROM users WHERE email=$1', [String(req.body.email || '').trim().toLowerCase()]);
  if (!u || u.role === 'admin') fail(404, 'No teacher or student with that email');
  if (u.role === 'teacher') await many('INSERT INTO batch_teachers VALUES($1,$2) ON CONFLICT DO NOTHING', [batch, u.id]);
  else await enrol(u.id, batch);
  await audit(req.user.id, 'batch.assign', `${u.id}->${batch}`);
  res.json({ ok: true });
});
export async function enrol(userId: number, batchId: number, orderId: number | null = null, q: Q = { many, one }) {
  const r = await q.one(`INSERT INTO enrolments(user_id,course_id,batch_id,expires_at,order_id)
    SELECT $1::int, c.id, b.id, now() + make_interval(days => c.validity_days), $3::int
    FROM batches b JOIN courses c ON c.id=b.course_id WHERE b.id=$2
    ON CONFLICT(user_id,course_id) DO UPDATE SET batch_id=excluded.batch_id, expires_at=excluded.expires_at, order_id=coalesce(excluded.order_id, enrolments.order_id)
    RETURNING batch_id`, [userId, batchId, orderId]);
  if (!r) fail(404, 'Batch not found');
}
admin.get('/admin/audit', guard, async (_q, res) => res.json(await many(
  `SELECT a.id,u.name,a.action,a.detail,a.created_at FROM audit_logs a LEFT JOIN users u ON u.id=a.user_id
   ORDER BY a.id DESC LIMIT 100`)));
