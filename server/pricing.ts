/** All prices are decided here, on the server. Amounts are whole rupees. */
import { many, one, type Q } from './db';

const live = `o.active AND (o.starts_at IS NULL OR o.starts_at<=now()) AND (o.ends_at IS NULL OR o.ends_at>now())
  AND (o.course_id IS NULL OR o.course_id=c.id)`;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());

/** where is a fixed SQL fragment written in this code, never user input. */
export async function courses(where: string, p: any[] = [], q: Q = { many, one }) {
  const rows = await q.many(`SELECT c.*, to_char(c.start_date,'YYYY-MM-DD') AS start_date, to_char(c.end_date,'YYYY-MM-DD') AS end_date,
    (SELECT min(id) FROM batches b WHERE b.course_id=c.id) AS batch_id,
    (SELECT count(*)::int FROM enrolments e WHERE e.course_id=c.id AND e.expires_at>now()) AS enrolled,
    (SELECT o.percent FROM offers o WHERE ${live} ORDER BY o.percent DESC LIMIT 1) AS offer_percent,
    (SELECT o.name FROM offers o WHERE ${live} ORDER BY o.percent DESC LIMIT 1) AS offer_name,
    (SELECT o.ends_at FROM offers o WHERE ${live} ORDER BY o.percent DESC LIMIT 1) AS offer_ends
    FROM courses c WHERE ${where} ORDER BY c.id`, p);
  return rows.map((c) => {
    // The lower of the course's selling price and the best running offer. They do not stack.
    const selling = c.offer_price ?? c.price;
    const promo = c.offer_percent ? Math.round(c.price * (100 - c.offer_percent) / 100) : selling;
    const final_price = Math.min(selling, promo);
    if (promo >= selling) { c.offer_name = null; c.offer_ends = null; }
    const closed = !c.published || c.archived ? 'Not available'
      : !c.batch_id ? 'Batch opening soon'
      : !c.enrol_open ? 'Enrolment is closed'
      : c.end_date && c.end_date < today() ? 'This course has ended'
      : c.enrol_limit && c.enrolled >= c.enrol_limit ? 'All seats are taken' : '';
    return { ...c, final_price, discount: c.price > final_price ? Math.round(100 * (c.price - final_price) / c.price) : 0, closed };
  });
}

export async function coupon(code: string, courseId: number | null, q: Q) {
  // FOR UPDATE makes two buyers of the last use wait for each other. Unfinished payments hold a use.
  const c = await q.one(`SELECT * FROM coupons WHERE code=$1 AND active AND (starts_at IS NULL OR starts_at<=now())
    AND (expires_at IS NULL OR expires_at>now()) FOR UPDATE`, [code]);
  if (!c || (c.course_id && c.course_id !== courseId)) return null;
  const { n } = await q.one(`SELECT count(*)::int AS n FROM orders WHERE coupon=$1 AND status='created' AND expires_at>now()`, [code]);
  return c.used + n < c.max_uses ? c : null;
}
