// Creates the admin, or resets the password if that email already exists.
import { many, pool } from './db';
import { hashPassword } from './auth';

async function main() {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  if (!email) throw new Error('ADMIN_EMAIL is missing');
  const [u] = await many(`INSERT INTO users(role,name,email,password_hash) VALUES('admin','Super Admin',$1,$2)
    ON CONFLICT(email) DO UPDATE SET role='admin', active=true, password_hash=excluded.password_hash RETURNING id`,
    [email, hashPassword(process.env.ADMIN_PASSWORD as string)]);
  await many('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  console.log('Admin ready: ' + email);
}
main().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
