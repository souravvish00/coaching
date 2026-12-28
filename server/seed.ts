import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { many, one, migrate, pool } from './db';
import { hashPassword } from './auth';
import { createUser, enrol } from './routes-admin';

async function main() {
  await migrate();
  if (await one(`SELECT 1 FROM users WHERE role='admin'`)) return console.log('Already seeded');
  // AUTO_ADMIN=1 (local trial) creates a random admin password instead of requiring one.
  const auto = process.env.AUTO_ADMIN === '1';
  const email = (process.env.ADMIN_EMAIL || (auto ? 'admin@demo.example' : '')).toLowerCase();
  const password = process.env.ADMIN_PASSWORD || (auto ? randomBytes(12).toString('base64url') : '');
  if (!email || password.length < 10) throw new Error('Set ADMIN_EMAIL and an ADMIN_PASSWORD of 10+ characters');
  await many(`INSERT INTO users(role,name,email,password_hash) VALUES('admin','Super Admin',$1,$2)`, [email, hashPassword(password)]);
  if (process.env.ADMIN_FILE) writeFileSync(process.env.ADMIN_FILE,
    `Admin login\nEmail:    ${email}\nPassword: ${password}\nChange it under Profile after the first login.\n`, { mode: 0o600 });
  if (!auto && process.env.SEED_DEMO !== '1') return console.log('Admin created');
  const rows = ['role,name,email,password'];
  const ids: Record<string, number[]> = { teacher: [], student: [] };
  for (const [role, count] of [['teacher', 5], ['student', 100]] as const) {
    for (let i = 1; i <= count; i++) {
      const pw = randomBytes(9).toString('base64url'), mail = `${role}${i}@demo.example`;
      const name = `${role === 'teacher' ? 'Teacher' : 'Student'} ${i}`;
      ids[role].push((await createUser({ name, email: mail, password: pw }, role)).id);
      rows.push(`${role},${name},${mail},${pw}`);
    }
  }
  const demo = [['Class 10 Mathematics', 'CBSE', '10', 2999, 1999], ['Class 9 Science', 'JAC', '9', 2499, null], ['Class 8 English', 'CBSE', '8', 1499, 999]] as const;
  for (const [i, [title, board, cls, price, offer]] of demo.entries()) {
    const c = await one(`INSERT INTO courses(title,board,class_level,description,price,offer_price,published)
      VALUES($1,$2,$3,$4,$5,$6,true) RETURNING id`, [title, board, cls, 'Chapter-wise notes, recorded lessons and practice tests.', price, offer]);
    const b = await one(`INSERT INTO batches(course_id,name) VALUES($1,'2026-27 Batch A') RETURNING id`, [c.id]);
    await many('INSERT INTO batch_teachers VALUES($1,$2)', [b.id, ids.teacher[i]]);
    for (const s of ids.student.slice(i * 33, i * 33 + 33)) await enrol(s, b.id);
  }
  writeFileSync(process.env.CREDENTIALS_FILE || 'credentials.csv', rows.join('\n') + '\n', { mode: 0o600 });
  console.log('Seeded. Demo logins are in the credentials file. Hand them out, then delete the file.');
}
main().then(() => pool.end()).catch((e) => { console.error(e.message); process.exit(1); });
