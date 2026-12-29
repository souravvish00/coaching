CREATE TABLE IF NOT EXISTS users(
  id serial PRIMARY KEY, role text NOT NULL CHECK(role IN('admin','teacher','student')),
  name text NOT NULL, email text NOT NULL UNIQUE, phone text UNIQUE,
  password_hash text NOT NULL, active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(
  token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS courses(
  id serial PRIMARY KEY, title text NOT NULL, board text NOT NULL, class_level text NOT NULL,
  description text NOT NULL DEFAULT '', price int NOT NULL CHECK(price>=0),
  offer_price int CHECK(offer_price>=0), validity_days int NOT NULL DEFAULT 365,
  published boolean NOT NULL DEFAULT false);
CREATE TABLE IF NOT EXISTS batches(
  id serial PRIMARY KEY, course_id int NOT NULL REFERENCES courses, name text NOT NULL);
CREATE TABLE IF NOT EXISTS batch_teachers(
  batch_id int REFERENCES batches ON DELETE CASCADE, user_id int REFERENCES users ON DELETE CASCADE,
  PRIMARY KEY(batch_id,user_id));
CREATE TABLE IF NOT EXISTS enrolments(
  user_id int REFERENCES users, course_id int REFERENCES courses, batch_id int NOT NULL REFERENCES batches,
  expires_at timestamptz NOT NULL, PRIMARY KEY(user_id,course_id));
CREATE TABLE IF NOT EXISTS materials(
  id serial PRIMARY KEY, batch_id int NOT NULL REFERENCES batches, subject text NOT NULL,
  chapter text NOT NULL, title text NOT NULL, filename text NOT NULL, stored text NOT NULL,
  mime text NOT NULL, size bigint NOT NULL, uploader_id int NOT NULL REFERENCES users,
  published boolean NOT NULL DEFAULT false, downloadable boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS uploads(
  id text PRIMARY KEY, user_id int NOT NULL REFERENCES users, batch_id int NOT NULL REFERENCES batches,
  meta jsonb NOT NULL, size bigint NOT NULL);
CREATE TABLE IF NOT EXISTS progress(
  user_id int REFERENCES users, material_id int REFERENCES materials ON DELETE CASCADE,
  seconds int NOT NULL, completed boolean NOT NULL DEFAULT false, PRIMARY KEY(user_id,material_id));
CREATE TABLE IF NOT EXISTS announcements(
  id serial PRIMARY KEY, batch_id int NOT NULL REFERENCES batches, author_id int NOT NULL REFERENCES users,
  body text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tests(
  id serial PRIMARY KEY, batch_id int NOT NULL REFERENCES batches, title text NOT NULL,
  duration_min int NOT NULL CHECK(duration_min>0), negative real NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 1, questions jsonb NOT NULL,
  created_by int NOT NULL REFERENCES users);
CREATE TABLE IF NOT EXISTS attempts(
  id serial PRIMARY KEY, test_id int NOT NULL REFERENCES tests, user_id int NOT NULL REFERENCES users,
  number int NOT NULL, deadline timestamptz NOT NULL, submitted_at timestamptz,
  answers jsonb NOT NULL DEFAULT '{}', awarded jsonb NOT NULL DEFAULT '{}',
  score real, pending boolean NOT NULL DEFAULT false, UNIQUE(test_id,user_id,number));
CREATE TABLE IF NOT EXISTS orders(
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users, batch_id int NOT NULL REFERENCES batches,
  amount int NOT NULL, rzp_order_id text NOT NULL UNIQUE, rzp_payment_id text UNIQUE,
  status text NOT NULL DEFAULT 'created', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS audit_logs(
  id serial PRIMARY KEY, user_id int, action text NOT NULL, detail text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
-- v0.2
ALTER TABLE courses ADD COLUMN IF NOT EXISTS archived boolean NOT NULL DEFAULT false;
ALTER TABLE courses ADD COLUMN IF NOT EXISTS syllabus text NOT NULL DEFAULT '';
ALTER TABLE tests ADD COLUMN IF NOT EXISTS series text NOT NULL DEFAULT '';
ALTER TABLE tests ADD COLUMN IF NOT EXISTS published boolean NOT NULL DEFAULT true;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS starts_at timestamptz;
ALTER TABLE tests ADD COLUMN IF NOT EXISTS ends_at timestamptz;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS coupon text;
CREATE TABLE IF NOT EXISTS live_classes(
  id serial PRIMARY KEY, batch_id int NOT NULL REFERENCES batches, title text NOT NULL, subject text NOT NULL,
  description text NOT NULL DEFAULT '', starts_at timestamptz NOT NULL, meeting_url text,
  students_can_speak boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'scheduled' CHECK(status IN('scheduled','live','ended','cancelled')),
  created_by int NOT NULL REFERENCES users);
CREATE TABLE IF NOT EXISTS attendance(
  class_id int REFERENCES live_classes ON DELETE CASCADE, user_id int REFERENCES users,
  present boolean NOT NULL, PRIMARY KEY(class_id,user_id));
CREATE TABLE IF NOT EXISTS notifications(
  id serial PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, body text NOT NULL,
  read boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS coupons(
  code text PRIMARY KEY, percent int NOT NULL CHECK(percent BETWEEN 1 AND 100), max_uses int NOT NULL,
  used int NOT NULL DEFAULT 0, expires_at timestamptz, active boolean NOT NULL DEFAULT true);
-- v1.0
ALTER TABLE courses ADD COLUMN IF NOT EXISTS thumbnail text;
CREATE TABLE IF NOT EXISTS assignments(
  id serial PRIMARY KEY, batch_id int NOT NULL REFERENCES batches, title text NOT NULL, instructions text NOT NULL DEFAULT '',
  due_at timestamptz NOT NULL, max_marks int NOT NULL CHECK(max_marks>0), created_by int NOT NULL REFERENCES users);
CREATE TABLE IF NOT EXISTS submissions(
  id serial PRIMARY KEY, assignment_id int NOT NULL REFERENCES assignments ON DELETE CASCADE, user_id int NOT NULL REFERENCES users,
  filename text NOT NULL, stored text NOT NULL, marks real, feedback text NOT NULL DEFAULT '',
  submitted_at timestamptz NOT NULL DEFAULT now(), UNIQUE(assignment_id,user_id));
CREATE TABLE IF NOT EXISTS chapters(id serial PRIMARY KEY, subject text NOT NULL, name text NOT NULL, UNIQUE(subject,name));
CREATE TABLE IF NOT EXISTS class_blocks(
  class_id int REFERENCES live_classes ON DELETE CASCADE, user_id int REFERENCES users, kind text NOT NULL,
  PRIMARY KEY(class_id,user_id));
CREATE TABLE IF NOT EXISTS reset_tokens(
  token_hash text PRIMARY KEY, user_id int NOT NULL REFERENCES users ON DELETE CASCADE, expires_at timestamptz NOT NULL);
