import { Router } from 'express';
import { randomBytes } from 'node:crypto';
import { many, one, tx, type Q } from './db';
import { auth, audit, fail } from './auth';
import { enrol } from './routes-admin';
import { notifyUser } from './notify';
import { courses, coupon } from './pricing';
import * as phonepe from './phonepe'; // retained for historical PhonePe orders
import * as cashfree from './cashfree';

export const pay = Router();
const PAY_SECONDS = 900;
const num = (v: unknown) => Number(v) || 0;

/**
 * The only place an order becomes paid. Payment status is always fetched server-to-server;
 * browser redirects and webhook payloads are never trusted as proof of payment.
 */
export async function settle(ref: string) {
  const o = await one('SELECT * FROM orders WHERE order_ref=$1', [ref]);
  if (!o || !['created', 'failed'].includes(o.status)) return o;

  let paymentRef = '', paymentMode: string | null = null, paid = false, failed = false, amountMatches = false;
  if (o.gateway === 'phonepe') {
    const s = await phonepe.orderStatus(ref);
    const attempt = s.paymentDetails?.find((d: any) => d.state === 'COMPLETED') || s.paymentDetails?.at(-1);
    paid = s.state === 'COMPLETED';
    failed = s.state === 'FAILED';
    amountMatches = s.amount === o.amount * 100;
    paymentRef = String(attempt?.transactionId || s.orderId || '');
    paymentMode = attempt?.paymentMode || null;
    if (failed) await many(`UPDATE orders SET status='failed', note=$1 WHERE id=$2 AND status IN('created','failed')`, [String(attempt?.errorCode || ''), o.id]);
  } else if (o.gateway === 'cashfree') {
    const s = await cashfree.orderStatus(ref);
    const attempts = await cashfree.paymentAttempts(ref);
    const attempt = attempts.find((d) => d.payment_status === 'SUCCESS') || attempts.at(-1);
    paid = s.order_status === 'PAID' && attempt?.payment_status === 'SUCCESS';
    failed = !!attempt && ['FAILED', 'USER_DROPPED'].includes(attempt.payment_status) && s.order_status !== 'PAID';
    amountMatches = Number(s.order_amount) === Number(o.amount) && s.order_currency === 'INR'
      && (!attempt || (Number(attempt.payment_amount) === Number(o.amount) && attempt.payment_currency === 'INR'));
    paymentRef = String(attempt?.cf_payment_id || '');
    paymentMode = attempt?.payment_group || null;
    if (failed) await many(`UPDATE orders SET status='failed', note=$1 WHERE id=$2 AND status IN('created','failed')`, [String(attempt?.payment_message || attempt?.payment_status || 'Payment failed'), o.id]);
  } else {
    return o;
  }

  if (paid) {
    await tx(async (q) => {
      const now = await q.one('SELECT * FROM orders WHERE id=$1 FOR UPDATE', [o.id]);
      if (!['created', 'failed'].includes(now.status)) return;
      if (!amountMatches) {
        await q.many(`UPDATE orders SET status='review', note=$1 WHERE id=$2`, [`${o.gateway} reports an amount/currency mismatch. Expected ₹${now.amount} INR.`, o.id]);
        return;
      }
      const items = await q.many('SELECT * FROM order_items WHERE order_id=$1', [o.id]);
      const had = await q.one(`SELECT 1 FROM enrolments e JOIN order_items i ON i.course_id=e.course_id
        WHERE i.order_id=$1 AND e.user_id=$2 AND e.expires_at>now()`, [o.id, now.user_id]);
      await q.many(`UPDATE orders SET status='paid', paid_at=now(), payment_ref=$1, payment_mode=$2, note=$3 WHERE id=$4`,
        [paymentRef, paymentMode, had ? 'Student already had access. Check for a double payment.' : '', o.id]);
      for (const i of items) await enrol(now.user_id, i.batch_id, o.id, q);
      if (now.coupon) await q.many('UPDATE coupons SET used=used+1 WHERE code=$1', [now.coupon]);
      await q.many('INSERT INTO notifications(user_id,body) VALUES($1,$2)', [now.user_id, `Payment of ₹${now.amount} received for ${now.title}. Your course is open.`]);
      await q.many('INSERT INTO audit_logs(user_id,action,detail) VALUES($1,$2,$3)', [now.user_id, 'payment.paid', String(o.id)]);
    });
  }
  return one('SELECT * FROM orders WHERE id=$1', [o.id]);
}

export async function settleRefund(refundRef: string) {
  const o = await one(`SELECT * FROM orders WHERE refund_ref=$1 AND status='refund_pending'`, [refundRef]);
  if (!o) return;
  if (o.gateway === 'phonepe') {
    const s = await phonepe.refundStatus(refundRef);
    if (s.state === 'COMPLETED') await completeRefund(o.id);
    else if (s.state === 'FAILED') await many(`UPDATE orders SET status='paid', refund_ref=NULL, note=$1 WHERE id=$2 AND status='refund_pending'`, [`Refund failed ${s.errorCode || ''}`, o.id]);
  } else if (o.gateway === 'cashfree') {
    const s = await cashfree.refundStatus(refundRef, o.order_ref);
    if (['SUCCESS', 'SUCCESSFUL'].includes(String(s.refund_status || '').toUpperCase())) await completeRefund(o.id);
    else if (String(s.refund_status || '').toUpperCase() === 'FAILED') {
      await many(`UPDATE orders SET status='paid', refund_ref=NULL, note=$1 WHERE id=$2 AND status='refund_pending'`, [`Cashfree refund failed: ${s.refund_status || ''}`, o.id]);
    }
  }
}

async function completeRefund(orderId: number) {
  const o = await one(`UPDATE orders SET status='refunded', note='' WHERE id=$1 AND status IN('paid','review','refund_pending') RETURNING *`, [orderId]);
  if (!o) return false;
  await many(`DELETE FROM enrolments e USING order_items i WHERE i.order_id=$1 AND e.user_id=$2 AND e.course_id=i.course_id
    AND (e.order_id=$1 OR $3='legacy')`, [o.id, o.user_id, o.gateway]);
  await notifyUser(o.user_id, `Your payment of ₹${o.amount} for ${o.title} has been refunded.`);
  return true;
}

/** Checks unfinished payments and refunds so access opens even if a webhook never arrives. */
export async function reconcile() {
  const due = await many(`SELECT order_ref,refund_ref,status,gateway FROM orders
    WHERE gateway IN('cashfree','phonepe')
      AND (status='refund_pending' OR (status='created' AND created_at>now()-interval '2 days'))
    ORDER BY id LIMIT 50`);
  for (const o of due) {
    try {
      if (o.gateway === 'cashfree' && !cashfree.ready()) continue;
      if (o.gateway === 'phonepe' && !phonepe.ready()) continue;
      await (o.status === 'created' ? settle(o.order_ref) : settleRefund(o.refund_ref));
    } catch (e: any) { console.error(`Could not check ${o.order_ref}: ${e.message}`); }
  }
}

async function ownsAny(q: Q, userId: number, courseIds: number[]) {
  for (const id of courseIds) if (await q.one('SELECT 1 FROM enrolments WHERE user_id=$1 AND course_id=$2 AND expires_at>now()', [userId, id])) return true;
  return false;
}

/** Works out what is being bought and its price, inside the caller's transaction. */
async function quote(q: Q, userId: number, what: { course?: number; bundle?: number }, code: string | null) {
  let title: string, amount: number, bundleId: number | null = null, list;
  if (what.bundle) {
    const b = await q.one('SELECT * FROM bundles WHERE id=$1 AND published AND (ends_at IS NULL OR ends_at>now())', [what.bundle]);
    if (!b) fail(404, 'This bundle is not available');
    list = await courses('c.id IN (SELECT course_id FROM bundle_courses WHERE bundle_id=$1)', [b.id], q);
    [title, amount, bundleId] = [b.title, b.price, b.id];
  } else {
    list = await courses('c.id=(SELECT course_id FROM batches WHERE id=$1)', [what.course], q);
    if (!list.length) fail(404, 'Course not available');
    [title, amount] = [list[0].title, list[0].final_price];
  }
  if (!list.length) fail(404, 'This bundle has no courses');
  await q.many('SELECT id FROM courses WHERE id IN (SELECT course_id FROM batches WHERE id=ANY($1::int[])) FOR UPDATE', [`{${list.map((c) => Number(c.batch_id) || 0).join(',')}}`]);
  if (await ownsAny(q, userId, list.map((c) => c.id))) fail(409, what.bundle ? 'You already have one of the courses in this bundle' : 'You are already enrolled');
  for (const c of list) if (c.closed) fail(409, `${c.title}: ${c.closed}`);
  // Seats being paid for right now are held, so a limited course is not oversold.
  for (const c of list.filter((x) => x.enrol_limit)) {
    const { n } = await q.one(`SELECT count(*)::int AS n FROM order_items i JOIN orders o ON o.id=i.order_id
      WHERE i.course_id=$1 AND o.status='created' AND o.expires_at>now() AND o.user_id<>$2`, [c.id, userId]);
    if (c.enrolled + n >= c.enrol_limit) fail(409, `${c.title}: All seats are taken`);
  }
  if (code) {
    const cp = await coupon(code, what.bundle ? null : list[0].id, q);
    if (!cp) fail(400, 'This coupon is not valid');
    amount = Math.round(amount * (100 - cp.percent) / 100);
  }
  return { title, amount, bundleId, list };
}

async function checkout(req: any, res: any, what: { course?: number; bundle?: number }) {
  const user = req.user.id, code = String(req.body.coupon || '').trim().toUpperCase() || null;

  // Reconcile unfinished payments from either gateway before starting another purchase.
  for (const p of await many(`SELECT order_ref FROM orders WHERE user_id=$1 AND gateway IN('phonepe','cashfree') AND status='created'`, [user])) {
    await settle(p.order_ref).catch(() => undefined);
  }
  const ref = `OHM_${Date.now().toString(36)}_${randomBytes(6).toString('hex')}`;
  const out = await tx(async (q) => {
    await q.many('SELECT id FROM users WHERE id=$1 FOR UPDATE', [user]); // one checkout at a time per student
    const d = await quote(q, user, what, code);
    const open = await q.one(`SELECT o.* FROM orders o JOIN order_items i ON i.order_id=o.id WHERE o.user_id=$1 AND o.status='created'
      AND o.gateway='cashfree' AND o.expires_at>now() AND i.course_id=ANY($2::int[]) LIMIT 1`, [user, `{${d.list.map((c) => c.id).join(',')}}`]);
    if (open) {
      if (open.redirect_url && open.amount === d.amount && open.bundle_id === d.bundleId) return { paymentSessionId: open.redirect_url, environment: cashfree.environment() };
      fail(409, 'A payment is already in progress. Finish it, or try again in 15 minutes.');
    }
    if (d.amount === 0) {
      for (const c of d.list) await enrol(user, c.batch_id, null, q);
      if (code) await q.many('UPDATE coupons SET used=used+1 WHERE code=$1', [code]);
      return { free: true };
    }
    if (!cashfree.ready()) fail(503, 'Cashfree online payment is not configured yet. Please contact the institute.');
    const student = await q.one('SELECT id,name,email,phone FROM users WHERE id=$1', [user]);
    if (!student?.phone || String(student.phone).replace(/\D/g, '').length < 10) fail(400, 'Please add a valid mobile number to your profile before paying online.');
    const o = await q.one(`INSERT INTO orders(user_id,batch_id,amount,order_ref,coupon,gateway,title,bundle_id,expires_at)
      VALUES($1,$2,$3,$4,$5,'cashfree',$6,$7,now()+make_interval(secs=>$8)) RETURNING id`,
      [user, what.bundle ? null : d.list[0].batch_id, d.amount, ref, code, d.title, d.bundleId, PAY_SECONDS]);
    // Split the amount across courses in a bundle, for course-wise revenue.
    const total = d.list.reduce((s, c) => s + c.price, 0);
    let left = d.amount;
    for (const [i, c] of d.list.entries()) {
      const share = i === d.list.length - 1 ? left : Math.round(total ? d.amount * c.price / total : d.amount / d.list.length);
      left -= share;
      await q.many('INSERT INTO order_items VALUES($1,$2,$3,$4)', [o.id, c.id, c.batch_id, share]);
    }
    return { orderId: o.id, amount: d.amount, customer: { customerId: String(student.id), customerName: student.name, customerEmail: student.email, customerPhone: student.phone } };
  });
  if (!('orderId' in out)) return res.json(out);
  try {
    const p = await cashfree.createPayment(ref, out.amount!, PAY_SECONDS, out.customer!);
    // Reuse redirect_url to store the private payment_session_id; it is returned only to this authenticated student.
    await many('UPDATE orders SET redirect_url=$1 WHERE id=$2', [p.paymentSessionId, out.orderId]);
    res.json({ paymentSessionId: p.paymentSessionId, environment: cashfree.environment() });
  } catch (e: any) {
    // A timeout/5xx can happen after Cashfree has created the order. Keep it reconcilable
    // instead of marking it failed and risking a second charge on a retry.
    if (e instanceof cashfree.GatewayError && e.http >= 400 && e.http < 500) {
      await many(`UPDATE orders SET status='failed', note='Cashfree rejected order creation' WHERE id=$1`, [out.orderId]);
    }
    console.error(e.message);
    fail(502, 'Cashfree could not start checkout. Please wait a moment and check your payment status before trying again.');
  }
}
pay.post('/checkout/bundle/:id', auth('student'), (req, res) => checkout(req, res, { bundle: num(req.params.id) }));
pay.post('/checkout/:batchId', auth('student'), (req, res) => checkout(req, res, { course: num(req.params.batchId) }));

// Price preview, using the same rules as checkout.
pay.post('/quote/:batchId', auth('student'), async (req: any, res) => {
  const d = await tx((q) => quote(q, req.user.id, { course: num(req.params.batchId) }, String(req.body.coupon || '').trim().toUpperCase() || null));
  res.json({ amount: d.amount });
});

const SELECT = `SELECT o.id,o.order_ref,o.payment_ref,o.payment_mode,o.title AS course,o.amount,o.coupon,o.status,o.note,o.gateway,o.created_at,o.paid_at,
  u.name AS student,u.email FROM orders o JOIN users u ON u.id=o.user_id`;
pay.get('/payments', auth('admin', 'student'), async (req: any, res) => res.json(await many(
  `${SELECT} WHERE $1::boolean OR o.user_id=$2 ORDER BY o.id DESC LIMIT 1000`, [req.user.role === 'admin', req.user.id])));

// Status of one payment, re-checked directly with its payment gateway. Students see only their own.
pay.get('/payments/status/:ref', auth('admin', 'student'), async (req: any, res) => {
  const o = await one('SELECT user_id FROM orders WHERE order_ref=$1', [req.params.ref]);
  if (!o || (req.user.role === 'student' && o.user_id !== req.user.id)) fail(404, 'Payment not found');
  let problem = '';
  await settle(req.params.ref).catch((e) => { console.error(e.message); problem = 'The payment gateway could not be reached. We will keep checking.'; });
  res.json({ ...(await one(`${SELECT} WHERE o.order_ref=$1`, [req.params.ref])), problem });
});

pay.post('/admin/payments/:id/refund', auth('admin'), async (req: any, res) => {
  const o = await one('SELECT * FROM orders WHERE id=$1', [num(req.params.id)]);
  if (!o || !['paid', 'review'].includes(o.status)) fail(409, 'Only a received payment can be refunded');
  await audit(req.user.id, 'payment.refund', o.id);
  if (!['phonepe', 'cashfree'].includes(o.gateway)) { await completeRefund(o.id); return res.json({ status: 'refunded' }); }
  const refundRef = `RF_${o.order_ref}`;
  // Claim the order first so two clicks cannot send two refunds.
  if (!(await one(`UPDATE orders SET status='refund_pending', refund_ref=$1 WHERE id=$2 AND status=$3 RETURNING id`, [refundRef, o.id, o.status]))) fail(409, 'A refund is already in progress');
  try {
    if (o.gateway === 'phonepe') await phonepe.startRefund(refundRef, o.order_ref, o.amount);
    else await cashfree.startRefund(refundRef, o.order_ref, o.amount);
  }
  catch (e: any) {
    // A clear rejection is undone. After a timeout the outcome is unknown, so it stays pending and is checked.
    if (e instanceof phonepe.GatewayError || e instanceof cashfree.GatewayError) {
      await many('UPDATE orders SET status=$1, refund_ref=NULL WHERE id=$2', [o.status, o.id]);
      fail(502, e.message);
    }
  }
  await settleRefund(refundRef).catch(() => undefined);
  res.json({ status: (await one('SELECT status FROM orders WHERE id=$1', [o.id])).status });
});

// Cashfree sends a signed webhook. Express must preserve the exact raw body for verification.
pay.post('/payments/cashfree/webhook', async (req: any, res) => {
  if (!cashfree.validWebhook(req.headers['x-webhook-signature'], req.headers['x-webhook-timestamp'], req.rawBody)) {
    fail(401, 'Bad Cashfree webhook signature');
  }
  const body = req.body || {};
  const orderRef = String(body.data?.order?.order_id || body.order?.order_id || body.order_id || '');
  const refundRef = String(body.data?.refund?.refund_id || body.refund?.refund_id || '');
  if (orderRef) await settle(orderRef);
  if (refundRef) await settleRefund(refundRef);
  res.json({ ok: true });
});

// Historical PhonePe webhook endpoint remains available for transactions created before migration.
pay.post('/payments/phonepe/webhook', async (req: any, res) => {
  if (!phonepe.validWebhook(req.headers.authorization)) fail(401, 'Bad signature');
  const { event, payload = {} } = req.body;
  if (String(event).startsWith('checkout.order.') && payload.merchantOrderId) await settle(String(payload.merchantOrderId));
  if (String(event).startsWith('pg.refund.') && payload.merchantRefundId) await settleRefund(String(payload.merchantRefundId));
  res.json({ ok: true });
});
