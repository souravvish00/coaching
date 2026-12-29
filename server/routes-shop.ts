import express, { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { join, extname } from 'node:path';
import { many, one, tx } from './db';
import { auth, audit, fail } from './auth';
import { enrol } from './routes-admin';
import { notifyUser } from './notify';
import { DIR, TYPES } from './routes-content';
import { courses } from './pricing';

export const shop = Router();
const guard = auth('admin'), student = auth('student');
const num = (v: unknown) => Number(v) || 0;
const text = (v: unknown, name: string) => { const s = String(v ?? '').trim(); if (!s) fail(400, `${name} is required`); return s; };
const when = (v: unknown) => { if (!v) return null; const d = new Date(String(v)); if (isNaN(+d)) fail(400, 'Invalid date'); return d; };

// ---- The signed-in person ----
shop.patch('/me', auth(), async (req: any, res) => {
  const phone = String(req.body.phone || '').trim();
  if (phone && !/^\+?\d[\d -]{8,14}$/.test(phone)) fail(400, 'Enter a valid mobile number');
  await many('UPDATE users SET name=$1, phone=$2 WHERE id=$3', [text(req.body.name, 'Name'), phone || null, req.user.id]);
  res.json({ ok: true });
});
shop.put('/me/theme', auth(), async (req: any, res) => {
  if (!['light', 'dark'].includes(req.body.theme)) fail(400, 'Unknown theme');
  await many('UPDATE users SET theme=$1 WHERE id=$2', [req.body.theme, req.user.id]);
  res.json({ ok: true });
});

// ---- Course banner (thumbnails live in routes-learn) ----
shop.put('/admin/courses/:id/banner', guard, express.raw({ type: 'application/octet-stream', limit: '4mb' }), async (req: any, res) => {
  const c = await one('SELECT banner FROM courses WHERE id=$1', [num(req.params.id)]);
  if (!c) fail(404, 'Course not found');
  const ext = extname(String(req.query.filename || '')).toLowerCase();
  if (!/^\.(png|jpe?g|webp)$/.test(ext) || !Buffer.isBuffer(req.body) || !TYPES[ext][1](req.body.subarray(0, 12))) fail(400, 'Upload a PNG, JPG or WebP image');
  const name = randomBytes(16).toString('hex') + ext;
  writeFileSync(join(DIR(), name), req.body);
  await many('UPDATE courses SET banner=$1 WHERE id=$2', [name, num(req.params.id)]);
  if (c.banner && existsSync(join(DIR(), c.banner))) unlinkSync(join(DIR(), c.banner));
  res.json({ ok: true });
});
shop.get('/courses/:id/banner', async (req, res) => {
  const c = await one('SELECT banner FROM courses WHERE id=$1 AND published AND NOT archived', [num(req.params.id)]);
  if (!c?.banner) fail(404, 'No image');
  res.sendFile(join(DIR(), c.banner));
});

// ---- Offers ----
function offerFields(d: any) {
  const percent = Number(d.percent), from = when(d.starts_at), to = when(d.ends_at);
  if (!Number.isInteger(percent) || percent < 1 || percent > 99) fail(400, 'Discount must be 1 to 99 percent');
  if (from && to && to <= from) fail(400, 'End must be after start');
  return [text(d.name, 'Offer name'), percent, num(d.course_id) || null, from, to];
}
shop.get('/admin/offers', guard, async (_q, res) => res.json(await many(`SELECT o.*, c.title AS course,
  CASE WHEN NOT o.active THEN 'off' WHEN o.ends_at<=now() THEN 'expired' WHEN o.starts_at>now() THEN 'scheduled' ELSE 'active' END AS state
  FROM offers o LEFT JOIN courses c ON c.id=o.course_id ORDER BY o.id DESC`)));
shop.post('/admin/offers', guard, async (req: any, res) => {
  const o = await one('INSERT INTO offers(name,percent,course_id,starts_at,ends_at) VALUES($1,$2,$3,$4,$5) RETURNING id', offerFields(req.body));
  await audit(req.user.id, 'offer.create', o.id);
  res.status(201).json(o);
});
shop.put('/admin/offers/:id', guard, async (req: any, res) => {
  await many('UPDATE offers SET name=$1,percent=$2,course_id=$3,starts_at=$4,ends_at=$5 WHERE id=$6', [...offerFields(req.body), num(req.params.id)]);
  await audit(req.user.id, 'offer.edit', req.params.id);
  res.json({ ok: true });
});
shop.patch('/admin/offers/:id', guard, async (req: any, res) => {
  await many('UPDATE offers SET active=$1 WHERE id=$2', [!!req.body.active, num(req.params.id)]);
  res.json({ ok: true });
});
shop.delete('/admin/offers/:id', guard, async (req: any, res) => {
  await many('DELETE FROM offers WHERE id=$1', [num(req.params.id)]);
  res.json({ ok: true });
});

// ---- Bundles ----
const bundleList = async (where: string) => {
  const list = await many(`SELECT * FROM bundles WHERE ${where} ORDER BY id`);
  const all = await courses('c.id IN (SELECT course_id FROM bundle_courses)');
  const links = await many('SELECT * FROM bundle_courses');
  return list.map((b) => {
    const mine = all.filter((c) => links.some((l) => l.bundle_id === b.id && l.course_id === c.id));
    return { ...b, courses: mine.map((c) => ({ id: c.id, title: c.title })), worth: mine.reduce((s, c) => s + c.final_price, 0), closed: mine.find((c) => c.closed)?.closed || '' };
  });
};
shop.get('/bundles', async (_q, res) => res.json((await bundleList('published AND (ends_at IS NULL OR ends_at>now())')).filter((b) => b.courses.length && !b.closed)));
shop.get('/admin/bundles', guard, async (_q, res) => res.json(await bundleList('true')));
async function saveBundle(req: any, id?: number) {
  const d = req.body, price = Number(d.price);
  const ids: number[] = [...new Set<number>((d.course_ids || []).map(Number))].filter((n) => n > 0);
  if (!Number.isInteger(price) || price < 1) fail(400, 'Price must be at least ₹1');
  if (ids.length < 2) fail(400, 'Choose at least two courses');
  const p = [text(d.title, 'Title'), String(d.description || ''), price, when(d.ends_at)];
  return tx(async (q) => {
    const b = id ? await q.one('UPDATE bundles SET title=$1,description=$2,price=$3,ends_at=$4 WHERE id=$5 RETURNING id', [...p, id])
      : await q.one('INSERT INTO bundles(title,description,price,ends_at) VALUES($1,$2,$3,$4) RETURNING id', p);
    if (!b) fail(404, 'Bundle not found');
    await q.many('DELETE FROM bundle_courses WHERE bundle_id=$1', [b.id]);
    for (const c of ids) await q.many('INSERT INTO bundle_courses VALUES($1,$2)', [b.id, c]);
    return b;
  });
}
shop.post('/admin/bundles', guard, async (req: any, res) => res.status(201).json(await saveBundle(req)));
shop.put('/admin/bundles/:id', guard, async (req: any, res) => res.json(await saveBundle(req, num(req.params.id))));
shop.patch('/admin/bundles/:id', guard, async (req: any, res) => {
  await many('UPDATE bundles SET published=$1 WHERE id=$2', [!!req.body.published, num(req.params.id)]);
  res.json({ ok: true });
});
shop.delete('/admin/bundles/:id', guard, async (req: any, res) => {
  await many('DELETE FROM bundles WHERE id=$1', [num(req.params.id)]);
  res.json({ ok: true });
});

// ---- Enrolment requests (for cash or bank payments) ----
shop.post('/requests', student, async (req: any, res) => {
  const [c] = await courses('c.id=$1', [num(req.body.course_id)]);
  if (!c || c.closed) fail(409, c?.closed || 'Course not available');
  if (await one('SELECT 1 FROM enrolments WHERE user_id=$1 AND course_id=$2 AND expires_at>now()', [req.user.id, c.id])) fail(409, 'You are already enrolled');
  if (await one(`SELECT 1 FROM enrolment_requests WHERE user_id=$1 AND course_id=$2 AND status='pending'`, [req.user.id, c.id])) fail(409, 'Your request is already waiting');
  await many('INSERT INTO enrolment_requests(user_id,course_id,note) VALUES($1,$2,$3)', [req.user.id, c.id, String(req.body.note || '').slice(0, 500)]);
  res.status(201).json({ ok: true });
});
shop.get('/admin/requests', guard, async (_q, res) => res.json(await many(`SELECT r.id,r.note,r.status,r.created_at,u.name,u.email,u.phone,c.title AS course
  FROM enrolment_requests r JOIN users u ON u.id=r.user_id JOIN courses c ON c.id=r.course_id ORDER BY (r.status='pending') DESC, r.id DESC LIMIT 500`)));
shop.patch('/admin/requests/:id', guard, async (req: any, res) => {
  const status = req.body.status;
  if (!['approved', 'rejected'].includes(status)) fail(400, 'Unknown status');
  const r = await tx(async (q) => {
    const x = await q.one(`UPDATE enrolment_requests SET status=$1, decided_at=now() WHERE id=$2 AND status='pending' RETURNING *`, [status, num(req.params.id)]);
    if (!x) fail(409, 'This request is already decided');
    if (status === 'approved') {
      const b = await q.one('SELECT min(id) AS id FROM batches WHERE course_id=$1', [x.course_id]);
      if (!b.id) fail(409, 'Create a batch for this course first');
      await enrol(x.user_id, b.id, null, q);
    }
    return x;
  });
  await notifyUser(r.user_id, `Your enrolment request was ${status}.`);
  await audit(req.user.id, 'request.' + status, r.id);
  res.json({ ok: true });
});

// ---- Student profile with activity and completion ----
export const completion = (userId: number) => many(`SELECT c.title, b.id AS batch_id, e.created_at, e.expires_at,
  (SELECT count(*)::int FROM materials m WHERE m.batch_id=b.id AND m.published) AS total,
  (SELECT count(*)::int FROM materials m JOIN progress p ON p.material_id=m.id AND p.user_id=e.user_id AND p.completed
    WHERE m.batch_id=b.id AND m.published) AS done
  FROM enrolments e JOIN courses c ON c.id=e.course_id JOIN batches b ON b.id=e.batch_id WHERE e.user_id=$1 ORDER BY e.created_at`, [userId]);
shop.get('/admin/users/:id/profile', guard, async (req, res) => {
  const u = await one(`SELECT id,name,email,phone,active,role,created_at,last_login_at FROM users WHERE id=$1 AND role<>'admin'`, [num(req.params.id)]);
  if (!u) fail(404, 'User not found');
  res.json({ user: u, courses: await completion(u.id),
    payments: await many('SELECT id,title,amount,status,order_ref,created_at FROM orders WHERE user_id=$1 ORDER BY id DESC', [u.id]),
    tests: await many(`SELECT t.title,a.score,a.submitted_at FROM attempts a JOIN tests t ON t.id=a.test_id WHERE a.user_id=$1 AND a.submitted_at IS NOT NULL ORDER BY a.id DESC LIMIT 20`, [u.id]),
    attendance: await one('SELECT count(*)::int AS classes, count(*) FILTER (WHERE present)::int AS present FROM attendance WHERE user_id=$1', [u.id]) });
});

// ---- Analytics and CSV reports. Dates are days in India time. ----
function range(req: any) {
  const day = (v: unknown, fallback: string) => { const s = String(v || fallback); if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || isNaN(+new Date(s))) fail(400, 'Invalid date'); return s; };
  return [day(req.query.from, '2000-01-01'), day(req.query.to, '2999-12-31')];
}
const between = (col: string) => `(${col} AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $1::date AND $2::date`;
const revenueByCourse = (p: string[]) => many(`SELECT c.title, count(*)::int AS sales, coalesce(sum(i.amount),0)::int AS revenue
  FROM order_items i JOIN orders o ON o.id=i.order_id JOIN courses c ON c.id=i.course_id
  WHERE o.status='paid' AND ${between('o.paid_at')} GROUP BY c.id ORDER BY revenue DESC`, p);
shop.get('/admin/analytics', guard, async (req, res) => {
  const p = range(req);
  res.json({
    totals: await one(`SELECT
      (SELECT count(*)::int FROM users WHERE role='student') AS "Registered students",
      (SELECT count(*)::int FROM courses WHERE published AND NOT archived) AS "Active courses",
      (SELECT count(*)::int FROM enrolments WHERE ${between('created_at')}) AS "Enrolments",
      (SELECT count(*)::int FROM orders WHERE status='paid' AND ${between('paid_at')}) AS "Successful payments",
      (SELECT coalesce(sum(amount),0)::int FROM orders WHERE status='paid' AND ${between('paid_at')}) AS "Revenue (₹)",
      (SELECT count(*)::int FROM orders WHERE status='created' AND ${between('created_at')}) AS "Pending payments",
      (SELECT count(*)::int FROM orders WHERE status='failed' AND ${between('created_at')}) AS "Failed transactions"`, p),
    popular: await many(`SELECT c.title, count(*)::int AS students FROM enrolments e JOIN courses c ON c.id=e.course_id
      WHERE ${between('e.created_at')} GROUP BY c.id ORDER BY students DESC LIMIT 10`, p),
    revenue: await revenueByCourse(p),
    registrations: await many(`SELECT name,email,created_at FROM users WHERE role='student' AND ${between('created_at')} ORDER BY id DESC LIMIT 10`, p),
    transactions: await many(`SELECT o.order_ref,u.name,o.title,o.amount,o.status,o.created_at FROM orders o JOIN users u ON u.id=o.user_id
      WHERE ${between('o.created_at')} ORDER BY o.id DESC LIMIT 10`, p),
  });
});
// Leading = + - @ would be run as a formula by spreadsheet apps.
const cell = (v: unknown) => `"${String(v instanceof Date ? v.toISOString() : v ?? '').replace(/^([=+\-@])/, "'$1").replace(/"/g, '""')}"`;
const csv = (res: any, name: string, head: string[], rows: any[][]) =>
  res.attachment(name).type('text/csv').send([head, ...rows].map((r) => r.map(cell).join(',')).join('\n'));
shop.get('/admin/export/payments.csv', guard, async (req, res) => {
  const rows = await many(`SELECT o.order_ref,o.payment_ref,u.name,u.email,o.title,o.amount,o.coupon,o.status,o.payment_mode,o.created_at,o.paid_at
    FROM orders o JOIN users u ON u.id=o.user_id WHERE ${between('o.created_at')} ORDER BY o.id`, range(req));
  csv(res, 'payments.csv', ['Order ID', 'Transaction ID', 'Student', 'Email', 'Course', 'Amount', 'Coupon', 'Status', 'Method', 'Created', 'Paid'], rows.map(Object.values));
});
shop.get('/admin/export/revenue.csv', guard, async (req, res) =>
  csv(res, 'revenue.csv', ['Course', 'Sales', 'Revenue'], (await revenueByCourse(range(req))).map((r) => [r.title, r.sales, r.revenue])));
