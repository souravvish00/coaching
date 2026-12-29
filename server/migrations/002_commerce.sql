ALTER TABLE users ADD COLUMN theme text CHECK(theme IN('light','dark'));
ALTER TABLE users ADD COLUMN last_login_at timestamptz;

ALTER TABLE courses ADD COLUMN category text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN subjects text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN duration text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN start_date date;
ALTER TABLE courses ADD COLUMN end_date date;
ALTER TABLE courses ADD COLUMN eligibility text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN prerequisites text NOT NULL DEFAULT '';
ALTER TABLE courses ADD COLUMN enrol_limit int CHECK(enrol_limit > 0);
ALTER TABLE courses ADD COLUMN enrol_open boolean NOT NULL DEFAULT true;
ALTER TABLE courses ADD COLUMN banner text;

CREATE TABLE offers(
  id serial PRIMARY KEY, name text NOT NULL, percent int NOT NULL CHECK(percent BETWEEN 1 AND 99),
  course_id int REFERENCES courses ON DELETE CASCADE, starts_at timestamptz, ends_at timestamptz,
  active boolean NOT NULL DEFAULT true);
CREATE TABLE bundles(
  id serial PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '', price int NOT NULL CHECK(price >= 1),
  ends_at timestamptz, published boolean NOT NULL DEFAULT false);
CREATE TABLE bundle_courses(
  bundle_id int NOT NULL REFERENCES bundles ON DELETE CASCADE, course_id int NOT NULL REFERENCES courses ON DELETE CASCADE,
  PRIMARY KEY(bundle_id, course_id));
ALTER TABLE coupons ADD COLUMN course_id int REFERENCES courses ON DELETE CASCADE;
ALTER TABLE coupons ADD COLUMN starts_at timestamptz;

-- Orders become gateway neutral. Earlier Razorpay orders are kept and marked 'legacy'.
ALTER TABLE orders RENAME COLUMN rzp_order_id TO order_ref;
ALTER TABLE orders RENAME COLUMN rzp_payment_id TO payment_ref;
ALTER TABLE orders ALTER COLUMN batch_id DROP NOT NULL;
ALTER TABLE orders ADD COLUMN gateway text NOT NULL DEFAULT 'legacy';
ALTER TABLE orders ADD COLUMN title text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN bundle_id int REFERENCES bundles ON DELETE SET NULL;
ALTER TABLE orders ADD COLUMN redirect_url text;
ALTER TABLE orders ADD COLUMN expires_at timestamptz;
ALTER TABLE orders ADD COLUMN paid_at timestamptz;
ALTER TABLE orders ADD COLUMN payment_mode text;
ALTER TABLE orders ADD COLUMN note text NOT NULL DEFAULT '';
ALTER TABLE orders ADD COLUMN refund_ref text UNIQUE;
UPDATE orders o SET title = c.title FROM batches b JOIN courses c ON c.id = b.course_id WHERE b.id = o.batch_id;
UPDATE orders SET paid_at = created_at WHERE status IN ('paid','refunded');

CREATE TABLE order_items(
  order_id int NOT NULL REFERENCES orders ON DELETE CASCADE, course_id int NOT NULL REFERENCES courses,
  batch_id int NOT NULL REFERENCES batches, amount int NOT NULL, PRIMARY KEY(order_id, course_id));
INSERT INTO order_items SELECT o.id, b.course_id, o.batch_id, o.amount FROM orders o JOIN batches b ON b.id = o.batch_id;

ALTER TABLE enrolments ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE enrolments ADD COLUMN order_id int REFERENCES orders ON DELETE SET NULL;

CREATE TABLE enrolment_requests(
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  course_id int NOT NULL REFERENCES courses ON DELETE CASCADE, note text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK(status IN('pending','approved','rejected')),
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE UNIQUE INDEX one_pending_request ON enrolment_requests(user_id, course_id) WHERE status = 'pending';

CREATE INDEX orders_user ON orders(user_id);
CREATE INDEX orders_status ON orders(status, created_at);
CREATE INDEX enrolments_batch ON enrolments(batch_id);
CREATE INDEX materials_batch ON materials(batch_id);
CREATE INDEX notifications_user ON notifications(user_id, id DESC);
CREATE INDEX sessions_user ON sessions(user_id);
