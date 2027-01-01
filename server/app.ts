import express from 'express';
import { join } from 'node:path';
import { many, one } from './db';
import { courses } from './pricing';
import { shop } from './routes-shop';
import { auth, currentUser, startSession, endSession, checkPassword, hashPassword, fail, requireBatch } from './auth';
import { admin, createUser } from './routes-admin';
import { content } from './routes-content';
import { exams } from './routes-tests';
import { pay } from './routes-pay';
import { live } from './routes-live';
import { manage } from './routes-manage';
import { notifyBatch } from './notify';
import { learn, resetRouter } from './routes-learn';

export const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  if (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  const lk = process.env.LIVEKIT_URL ? new URL(process.env.LIVEKIT_URL).host : '';
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://cdn.jsdelivr.net https://sdk.cashfree.com; " +
    "style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; media-src 'self' blob:; frame-src 'self'; " +
    `connect-src 'self' https://sandbox.cashfree.com https://api.cashfree.com ${lk ? `wss://${lk} https://${lk}` : ''}; frame-ancestors 'self'`);
  // CSRF defence in depth (cookie is already SameSite=Strict)
  const origin = req.headers.origin;
  if (origin && !['GET', 'HEAD'].includes(req.method) && new URL(origin).host !== req.headers.host) fail(403, 'Cross-site request blocked');
  next();
});
app.use(express.json({ limit: '1mb', verify: (req: any, _res, buf) => {
  if (req.originalUrl === '/api/payments/cashfree/webhook') req.rawBody = buf.toString('utf8');
} }));
app.use((req, _res, next) => { req.body ??= {}; next(); });

const api = express.Router();
const hits = new Map<string, { n: number; until: number }>();
const limit = (req: any, _res: any, next: any) => {
  const key = req.ip + req.path, now = Date.now();
  let h = hits.get(key);
  if (!h || h.until < now) hits.set(key, (h = { n: 0, until: now + 15 * 60_000 }));
  if (++h.n > Number(process.env.AUTH_LIMIT || 30)) fail(429, 'Too many attempts. Try again later.');
  next();
};
api.post('/register', limit, async (req, res) => {
  const u = await createUser(req.body, 'student');
  await startSession(res, u.id);
  res.status(201).json(u);
});
api.post('/login', limit, async (req, res) => {
  const u = await one('SELECT * FROM users WHERE email=$1 AND active', [String(req.body.email || '').trim().toLowerCase()]);
  if (!u || !checkPassword(req.body.password, u.password_hash)) fail(401, 'Wrong email or password');
  await startSession(res, u.id);
  await many('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
  res.json({ ok: true });
});
api.post('/logout', async (req, res) => { await endSession(req, res); res.json({ ok: true }); });
api.get('/me', async (req, res) => res.json((await currentUser(req)) || null));
api.post('/password', auth(), async (req: any, res) => {
  const u = await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id]);
  if (!checkPassword(req.body.current, u.password_hash)) fail(400, 'Current password is wrong');
  await many('UPDATE users SET password_hash=$1 WHERE id=$2', [hashPassword(req.body.next), req.user.id]);
  await many('DELETE FROM sessions WHERE user_id=$1', [req.user.id]);
  await startSession(res, req.user.id);
  res.json({ ok: true });
});

api.get('/courses', async (_req, res) => res.json(await courses('c.published AND NOT c.archived')));

// Batches visible to the signed-in user
api.get('/batches', auth(), async (req: any, res) => {
  const where = req.user.role === 'admin' ? '$1::int IS NOT NULL'
    : req.user.role === 'teacher' ? 'b.id IN (SELECT batch_id FROM batch_teachers WHERE user_id=$1)'
    : 'b.id IN (SELECT batch_id FROM enrolments WHERE user_id=$1 AND expires_at>now())';
  res.json(await many(`SELECT b.id,b.name,c.title,c.board,c.class_level FROM batches b JOIN courses c ON c.id=b.course_id
    WHERE ${where} ORDER BY b.id`, [req.user.id]));
});
api.get('/batches/:id', auth(), async (req: any, res) => {
  const id = await requireBatch(req.user, req.params.id), isStudent = req.user.role === 'student';
  res.json({
    batch: await one('SELECT b.id,b.name,c.title FROM batches b JOIN courses c ON c.id=b.course_id WHERE b.id=$1', [id]),
    materials: await many(`SELECT m.id,m.title,m.subject,m.chapter,m.mime,m.size::float8 AS size,m.published,m.downloadable,m.uploader_id,
      coalesce(p.completed,false) AS completed FROM materials m
      LEFT JOIN progress p ON p.material_id=m.id AND p.user_id=$2
      WHERE m.batch_id=$1 AND ($3::boolean OR m.published) ORDER BY m.subject,m.chapter,m.id`, [id, req.user.id, !isStudent]),
    tests: await many(`SELECT t.id,t.title,t.duration_min,t.max_attempts,t.published,
      (SELECT count(*)::int FROM attempts a WHERE a.test_id=t.id AND a.user_id=$2) AS used,
      (SELECT max(score) FROM attempts a WHERE a.test_id=t.id AND a.user_id=$2) AS best,
      EXISTS(SELECT 1 FROM attempts a WHERE a.test_id=t.id AND a.user_id=$2 AND pending) AS pending
      FROM tests t WHERE batch_id=$1 AND ($3::boolean OR published) ORDER BY t.id`, [id, req.user.id, !isStudent]),
    announcements: await many(`SELECT a.id,a.body,a.created_at,u.name FROM announcements a JOIN users u ON u.id=a.author_id
      WHERE batch_id=$1 ORDER BY a.id DESC LIMIT 20`, [id]),
    teachers: isStudent ? [] : await many(`SELECT u.id,u.name,u.role FROM batch_teachers t JOIN users u ON u.id=t.user_id WHERE t.batch_id=$1 ORDER BY u.name`, [id]),
    students: isStudent ? [] : await many(`SELECT u.id,u.name,u.email,u.role FROM enrolments e JOIN users u ON u.id=e.user_id
      WHERE e.batch_id=$1 ORDER BY u.name`, [id]),
  });
});
api.post('/batches/:id/announcements', auth('admin', 'teacher'), async (req: any, res) => {
  const id = await requireBatch(req.user, req.params.id), body = String(req.body.body || '').trim();
  if (!body) fail(400, 'Write a message first');
  await many('INSERT INTO announcements(batch_id,author_id,body) VALUES($1,$2,$3)', [id, req.user.id, body]);
  await notifyBatch(id, `Announcement: ${body.slice(0, 200)}`);
  res.status(201).json({ ok: true });
});
api.use(admin, content, exams, pay, live, manage, learn, shop, resetRouter(limit));
api.use((_req, res) => { res.status(404).json({ error: 'Not found' }); });
app.use('/api', api);
// PhonePe sends the student back here. The result is then checked on the server.
app.get('/payment-return', (req, res) => res.redirect(303, `/#/payment/${String(req.query.order || req.query.order_id || '').replace(/[^\w-]/g, '')}`));
app.use(express.static(join(__dirname, '..', 'dist')));
app.use((err: any, _req: any, res: any, _next: any) => {
  const status = err.status || (err.code === '23505' ? 409 : err.code === '23503' ? 400 : 500);
  if (status === 500) console.error(err);
  res.status(status).json({ error: err.code === '23505' ? 'That email, phone or record already exists'
    : err.code === '23503' ? 'Not possible: other records depend on this' : status === 500 ? 'Something went wrong' : err.message });
});
