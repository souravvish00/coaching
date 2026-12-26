import { Router } from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { many, one } from './db';
import { auth, audit, fail } from './auth';
import { enrol } from './routes-admin';
import { notifyUser } from './notify';

export const pay = Router();
const hmac = (secret: string, s: string | Buffer) => createHmac('sha256', secret).update(s).digest('hex');
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));
const keys = () => {
  const { RAZORPAY_KEY_ID: id, RAZORPAY_KEY_SECRET: secret } = process.env;
  if (!id || !secret) fail(503, 'Online payment is not set up yet. Please contact the institute.');
  return { id: id!, secret: secret! };
};
/** Idempotent: verify callback and webhook may both arrive. */
async function markPaid(orderId: string, paymentId: string) {
  const o = await one(`SELECT * FROM orders WHERE rzp_order_id=$1`, [orderId]);
  if (!o) return;
  await enrolOnce(o, paymentId);
}
async function enrolOnce(o: any, paymentId: string) {
  if (o.status !== 'created') return;
  await enrol(o.user_id, o.batch_id); // upsert, so safe to repeat
  if (!(await one(`UPDATE orders SET status='paid', rzp_payment_id=$1 WHERE id=$2 AND status='created' RETURNING id`, [paymentId, o.id]))) return;
  if (o.coupon) await many('UPDATE coupons SET used=used+1 WHERE code=$1', [o.coupon]);
  await notifyUser(o.user_id, `Payment of ₹${o.amount} received. Your course is now open.`);
  await audit(o.user_id, 'payment.paid', o.id);
}
pay.post('/checkout/:batchId', auth('student'), async (req: any, res) => {
  const b = await one(`SELECT b.id, c.id AS course_id, c.title, coalesce(c.offer_price,c.price) AS amount
    FROM batches b JOIN courses c ON c.id=b.course_id WHERE b.id=$1 AND c.published AND NOT c.archived`, [Number(req.params.batchId) || 0]);
  if (!b) fail(404, 'Course not available');
  if (await one('SELECT 1 FROM enrolments WHERE user_id=$1 AND course_id=$2 AND expires_at>now()', [req.user.id, b.course_id])) fail(409, 'You are already enrolled');
  const code = String(req.body?.coupon || '').trim().toUpperCase() || null;
  if (code) {
    const cp = await one('SELECT percent FROM coupons WHERE code=$1 AND active AND used<max_uses AND (expires_at IS NULL OR expires_at>now())', [code]);
    if (!cp) fail(400, 'This coupon is not valid');
    b.amount = Math.round(b.amount * (100 - cp.percent) / 100);
  }
  if (b.amount === 0) {
    if (code && !(await one('UPDATE coupons SET used=used+1 WHERE code=$1 AND used<max_uses RETURNING code', [code]))) fail(400, 'This coupon is used up');
    await enrol(req.user.id, b.id); return res.json({ free: true });
  }
  const k = keys();
  const r = await fetch('https://api.razorpay.com/v1/orders', {
    method: 'POST', signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', Authorization: 'Basic ' + Buffer.from(`${k.id}:${k.secret}`).toString('base64') },
    body: JSON.stringify({ amount: b.amount * 100, currency: 'INR' }),
  });
  if (!r.ok) fail(502, 'Payment provider error');
  const order: any = await r.json();
  await many('INSERT INTO orders(user_id,batch_id,amount,rzp_order_id,coupon) VALUES($1,$2,$3,$4,$5)', [req.user.id, b.id, b.amount, order.id, code]);
  res.json({ key: k.id, order_id: order.id, amount: order.amount, name: b.title });
});
pay.post('/payments/verify', auth('student'), async (req: any, res) => {
  const { razorpay_order_id: oid, razorpay_payment_id: pid, razorpay_signature: sig } = req.body;
  const o = await one('SELECT * FROM orders WHERE rzp_order_id=$1 AND user_id=$2', [String(oid), req.user.id]);
  if (!o || !same(hmac(keys().secret, `${oid}|${pid}`), String(sig))) fail(400, 'Payment could not be verified');
  await enrolOnce(o, String(pid));
  res.json({ ok: true });
});
pay.post('/payments/webhook', async (req: any, res) => {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret || !req.rawBody || !same(hmac(secret, req.rawBody), String(req.headers['x-razorpay-signature']))) fail(400, 'Bad signature');
  const p = req.body.payload?.payment?.entity;
  if (req.body.event === 'payment.captured' && p?.order_id) await markPaid(p.order_id, p.id);
  res.json({ ok: true });
});
pay.get('/payments', auth('admin', 'student'), async (req: any, res) => res.json(await many(
  `SELECT o.id,u.name AS student,c.title AS course,o.amount,o.status,o.created_at FROM orders o
   JOIN users u ON u.id=o.user_id JOIN batches b ON b.id=o.batch_id JOIN courses c ON c.id=b.course_id
   WHERE $1::boolean OR o.user_id=$2 ORDER BY o.id DESC`, [req.user.role === 'admin', req.user.id])));
