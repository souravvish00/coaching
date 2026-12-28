// Run against an EMPTY, disposable database: DATABASE_URL=... npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const port = 3999, base = `http://localhost:${port}/api`, storage = mkdtempSync(join(tmpdir(), 'store-'));
const env = { ...process.env, PORT: String(port), STORAGE_DIR: storage, FILE_SECRET: 'x'.repeat(40), AUTH_LIMIT: '100',
  SEED_DEMO: '1', ADMIN_EMAIL: 'admin@demo.example', ADMIN_PASSWORD: 'test-only-password', RAZORPAY_WEBHOOK_SECRET: 'whsec',
  RAZORPAY_KEY_ID: 'rzp_test_x', RAZORPAY_KEY_SECRET: 'keysecret',
  LIVEKIT_URL: 'ws://localhost:3997', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 's'.repeat(40),
  RESEND_URL: 'http://localhost:3997/emails', RESEND_API_KEY: 're_x', MAIL_FROM: 'a@demo.example', APP_URL: 'http://localhost:3999' };
const TSX = process.env.TSX || resolve('node_modules/.bin/tsx');
let server;
const outbound = [];
const fake = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => { outbound.push({ url: req.url, body: JSON.parse(b) }); res.end('{}'); }); });

async function call(cookie, method, path, body, headers = {}) {
  const raw = Buffer.isBuffer(body);
  const r = await fetch(base + path, { method, headers: { cookie: cookie || '', ...(body ? { 'content-type': raw ? 'application/octet-stream' : 'application/json' } : {}), ...headers },
    body: raw || typeof body === 'string' ? body : body && JSON.stringify(body) });
  const isJson = r.headers.get('content-type')?.includes('json');
  return { status: r.status, headers: r.headers, data: isJson ? await r.json() : Buffer.from(await r.arrayBuffer()) };
}
async function login(email, password) {
  const r = await call('', 'POST', '/login', { email, password });
  assert.equal(r.status, 200, `login ${email}`);
  return r.headers.get('set-cookie').split(';')[0];
}

test.before(async () => {
  await new Promise((ok) => fake.listen(3997, ok));
  const had = existsSync('credentials.csv');
  assert.ok(!had, 'move credentials.csv away before testing');
  execFileSync(TSX, ['server/seed.ts'], { env, stdio: 'inherit' });
  server = spawn(TSX, ['server/index.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok) => server.stdout.once('data', ok));
});
test.after(() => { fake.close(); server.kill(); rmSync(storage, { recursive: true, force: true }); rmSync('credentials.csv', { force: true }); });

test('end to end', async (t) => {
  const creds = Object.fromEntries(readFileSync('credentials.csv', 'utf8').trim().split('\n').slice(1).map((l) => { const c = l.split(','); return [c[2], c[3]]; }));
  const who = (n) => login(`${n}@demo.example`, creds[`${n}@demo.example`]);
  const admin = await login(env.ADMIN_EMAIL, env.ADMIN_PASSWORD);
  const teacher = await who('teacher1'), other = await who('teacher2'), student = await who('student1'), outsider = await who('student40');
  let fileId;

  await t.test('seed and roles', async () => {
    const s = (await call(admin, 'GET', '/admin/stats')).data;
    assert.equal(s.students, 100); assert.equal(s.teachers, 5);
    assert.equal((await call(student, 'GET', '/admin/users')).status, 403);
    assert.equal((await call(teacher, 'GET', '/payments')).status, 403);
    assert.equal((await call('', 'GET', '/batches')).status, 401);
    assert.equal((await call(student, 'GET', '/batches/2')).status, 403);
    assert.equal((await call(other, 'GET', '/batches/1')).status, 403);
    assert.equal((await call(admin, 'POST', '/logout', {}, { origin: 'https://evil.example' })).status, 403);
  });
  await t.test('duplicates and CSV import', async () => {
    assert.equal((await call(admin, 'POST', '/admin/users', { role: 'student', name: 'D', email: 'STUDENT1@demo.example', password: 'password123' })).status, 409);
    const r = (await call(admin, 'POST', '/admin/users/import', { csv: 'name,email,phone,password\nNew,new@demo.example,9000000001,password123\nDup,new@demo.example,,password123' })).data;
    assert.equal(r.created, 1); assert.equal(r.errors.length, 1);
  });
  await t.test('resumable upload, validation and protected delivery', async () => {
    const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3000, 'a')]);
    const meta = { batch_id: 1, title: 'Notes', subject: 'Mathematics', chapter: 'Real Numbers', filename: 'n.pdf', size: pdf.length };
    assert.equal((await call(other, 'POST', '/uploads', meta)).status, 403);
    assert.equal((await call(teacher, 'POST', '/uploads', { ...meta, filename: 'x.html' })).status, 400);
    const { id } = (await call(teacher, 'POST', '/uploads', meta)).data;
    assert.equal((await call(teacher, 'PUT', `/uploads/${id}?offset=0`, pdf.subarray(0, 1000))).data.offset, 1000);
    assert.equal((await call(teacher, 'PUT', `/uploads/${id}?offset=0`, pdf.subarray(0, 1000))).status, 409);
    assert.equal((await call(teacher, 'GET', `/uploads/${id}`)).data.offset, 1000);
    fileId = (await call(teacher, 'PUT', `/uploads/${id}?offset=1000`, pdf.subarray(1000))).data.material_id;
    assert.equal((await call(student, 'GET', `/materials/${fileId}/link`)).status, 404, 'unpublished is hidden');
    await call(teacher, 'PATCH', `/materials/${fileId}`, { published: true });
    const { url } = (await call(student, 'GET', `/materials/${fileId}/link`)).data;
    const path = url.slice(4);
    assert.deepEqual((await call(student, 'GET', path)).data, pdf);
    const part = await call(student, 'GET', path, undefined, { range: 'bytes=0-7' });
    assert.equal(part.status, 206); assert.equal(part.data.toString(), '%PDF-1.4');
    assert.equal((await call('', 'GET', path)).status, 401);
    assert.equal((await call(outsider, 'GET', path)).status, 403);
    assert.equal((await call(student, 'GET', path.replace(/sig=../, 'sig=00'))).status, 403);
    const fake = (await call(teacher, 'POST', '/uploads', { ...meta, size: 20 })).data;
    assert.equal((await call(teacher, 'PUT', `/uploads/${fake.id}?offset=0`, Buffer.alloc(20, 'z'))).status, 400);
  });
  await t.test('tests: answers hidden, auto and manual marking, attempt limit', async () => {
    const made = await call(teacher, 'POST', '/batches/1/tests', { title: 'T', duration_min: 10, negative: 0.5, max_attempts: 1, questions: [
      { type: 'single', prompt: 'a', options: ['1', '2'], answer: [1], marks: 2 },
      { type: 'multiple', prompt: 'b', options: ['1', '2', '3'], answer: [0, 2], marks: 3 },
      { type: 'boolean', prompt: 'c', answer: [0], marks: 1 },
      { type: 'descriptive', prompt: 'd', marks: 5 }] });
    assert.equal(made.status, 201);
    const a = (await call(student, 'POST', `/tests/${made.data.id}/start`, {})).data;
    assert.ok(a.questions.every((q) => !('answer' in q)));
    const r = (await call(student, 'POST', `/attempts/${a.attempt_id}/submit`, { answers: { 0: [1], 1: [2, 0], 2: [1], 3: 'why' } })).data;
    assert.deepEqual(r, { score: 4.5, pending: true });
    assert.equal((await call(student, 'POST', `/tests/${made.data.id}/start`, {})).status, 409);
    assert.equal((await call(teacher, 'POST', `/attempts/${a.attempt_id}/grade`, { awarded: { 3: 9 } })).status, 400);
    assert.deepEqual((await call(teacher, 'POST', `/attempts/${a.attempt_id}/grade`, { awarded: { 3: 4 } })).data, { score: 8.5, pending: false });
  });
  await t.test('payments: signed webhook enrols once', async () => {
    assert.equal((await call(student, 'POST', '/payments/verify', { razorpay_order_id: 'nope', razorpay_payment_id: 'p', razorpay_signature: 'bad' })).status, 400);
    const body = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_1', order_id: 'order_1' } } } });
    assert.equal((await call('', 'POST', '/payments/webhook', body, { 'x-razorpay-signature': 'bad' })).status, 400);
    if (process.env.PSQL_URL) {
      execFileSync('psql', [process.env.PSQL_URL, '-qc', "INSERT INTO orders(user_id,batch_id,amount,rzp_order_id) SELECT id,2,2499,'order_1' FROM users WHERE email='student1@demo.example'"]);
      const sig = createHmac('sha256', 'whsec').update(body).digest('hex');
      for (let i = 0; i < 2; i++) assert.equal((await call('', 'POST', '/payments/webhook', body, { 'x-razorpay-signature': sig })).status, 200);
      assert.equal((await call(student, 'GET', '/batches/2')).status, 200);
      assert.equal((await call(student, 'GET', '/payments')).data.filter((p) => p.status === 'paid').length, 1);
    }
  });
  await t.test('live classes and attendance', async () => {
    const at = new Date(Date.now() + 3600000).toISOString(), body = { batch_id: 1, title: 'Algebra', subject: 'Mathematics', starts_at: at };
    
    assert.equal((await call(other, 'POST', '/classes', { ...body, meeting_url: 'https://meet.example/a' })).status, 403);
    const { id } = (await call(teacher, 'POST', '/classes', { ...body, meeting_url: 'https://meet.example/a' })).data;
    assert.equal((await call(student, 'GET', '/classes')).data.classes[0].meeting_url, undefined);
    assert.equal((await call(student, 'POST', `/classes/${id}/join`, {})).status, 409);
    assert.equal((await call(student, 'PATCH', `/classes/${id}`, { status: 'live' })).status, 403);
    await call(teacher, 'PATCH', `/classes/${id}`, { status: 'live' });
    assert.equal((await call(student, 'POST', `/classes/${id}/join`, {})).data.external, 'https://meet.example/a');
    assert.equal((await call(outsider, 'POST', `/classes/${id}/join`, {})).status, 403);
    await call(teacher, 'PATCH', `/classes/${id}`, { status: 'ended' });
    const roll = (await call(teacher, 'GET', `/classes/${id}/attendance`)).data;
    assert.equal(roll.filter((r) => r.present).length, 1); assert.ok(roll.length >= 33);
    assert.ok((await call(student, 'GET', '/notifications')).data.length > 0);
  });
  await t.test('admin management', async () => {
    const q = [{ type: 'boolean', prompt: 'x', answer: [0], marks: 1 }];
    const later = new Date(Date.now() + 86400000).toISOString();
    const test2 = (await call(admin, 'POST', '/batches/1/tests', { title: 'Later', duration_min: 5, series: 'Mock', starts_at: later, questions: q })).data;
    assert.equal((await call(student, 'POST', `/tests/${test2.id}/start`, {})).status, 409);
    assert.equal((await call(admin, 'PUT', `/tests/${test2.id}`, { title: 'Now', duration_min: 5, questions: q })).status, 200);
    await call(admin, 'PATCH', `/tests/${test2.id}`, { published: false });
    assert.equal((await call(student, 'POST', `/tests/${test2.id}/start`, {})).status, 404);
    assert.equal((await call(admin, 'DELETE', `/tests/${test2.id}`)).status, 200);
    assert.equal((await call(admin, 'DELETE', '/admin/courses/1')).status, 400, 'course with batches is kept');
    const c = (await call(admin, 'POST', '/admin/courses', { title: 'Temp', board: 'CBSE', class_level: '8', price: 100 })).data;
    assert.equal((await call(admin, 'PUT', `/admin/courses/${c.id}`, { title: 'Temp 2', board: 'CBSE', class_level: '8', price: 200, validity_days: 30 })).status, 200);
    assert.equal((await call(admin, 'DELETE', `/admin/courses/${c.id}`)).status, 200);
    await call(admin, 'PUT', '/admin/settings', { site_name: 'My Institute' });
    assert.equal((await call('', 'GET', '/settings')).data.site_name, 'My Institute');
    assert.equal((await call(teacher, 'PUT', '/admin/settings', { site_name: 'x' })).status, 403);
    assert.equal((await call(admin, 'POST', '/admin/coupons', { code: 'free', percent: 100, max_uses: 1 })).status, 201);
    assert.equal((await call(outsider, 'POST', '/checkout/2', {})).status, 409, 'already enrolled');
    const fresh = await login('new@demo.example', 'password123');
    assert.equal((await call(fresh, 'POST', '/checkout/1', { coupon: 'FREE' })).data.free, true);
    assert.equal((await call(fresh, 'POST', '/checkout/2', { coupon: 'FREE' })).status, 400, 'used up');
    assert.match((await call(admin, 'GET', '/admin/export/students.csv')).data.toString(), /student1@demo\.example/);
    for (const p of ['/admin/reports', '/admin/batches', '/library', '/tests']) assert.equal((await call(admin, 'GET', p)).status, 200, p);
  });
  await t.test('assignments', async () => {
    const due = new Date(Date.now() + 3600000).toISOString();
    const { id } = (await call(teacher, 'POST', '/assignments', { batch_id: 1, title: 'HW', due_at: due, max_marks: 10 })).data;
    const pdf = Buffer.from('%PDF-1.4 my work');
    assert.equal((await call(student, 'PUT', `/assignments/${id}/submission?filename=a.html`, pdf)).status, 400);
    assert.equal((await call(student, 'PUT', `/assignments/${id}/submission?filename=a.pdf`, Buffer.from('not a pdf'))).status, 400);
    assert.equal((await call(outsider, 'PUT', `/assignments/${id}/submission?filename=a.pdf`, pdf)).status, 403);
    assert.equal((await call(student, 'PUT', `/assignments/${id}/submission?filename=a.pdf`, pdf)).status, 200);
    const [sub] = (await call(teacher, 'GET', `/assignments/${id}/submissions`)).data;
    assert.deepEqual((await call(teacher, 'GET', `/submissions/${sub.id}/file`)).data, pdf);
    assert.equal((await call(outsider, 'GET', `/submissions/${sub.id}/file`)).status, 404);
    assert.equal((await call(other, 'GET', `/submissions/${sub.id}/file`)).status, 403);
    assert.equal((await call(teacher, 'PATCH', `/submissions/${sub.id}`, { marks: 11 })).status, 400);
    assert.equal((await call(teacher, 'PATCH', `/submissions/${sub.id}`, { marks: 8, feedback: 'Good' })).status, 200);
    assert.equal((await call(student, 'GET', '/assignments')).data[0].marks, 8);
    assert.equal((await call(student, 'PUT', `/assignments/${id}/submission?filename=a.pdf`, pdf)).status, 409);
  });
  await t.test('thumbnails, chapters, dashboards, results, batch members', async () => {
    const png = Buffer.from('89504e470d0a1a0a00000000', 'hex');
    assert.equal((await call(teacher, 'PUT', '/admin/courses/1/thumbnail?filename=a.png', png)).status, 403);
    assert.equal((await call(admin, 'PUT', '/admin/courses/1/thumbnail?filename=a.png', png)).status, 200);
    assert.deepEqual((await call('', 'GET', '/courses/1/thumbnail')).data, png);
    assert.equal((await call(admin, 'POST', '/admin/chapters', { subject: 'Science', name: 'Light' })).status, 201);
    assert.equal((await call(student, 'GET', '/chapters')).data.length, 1);
    for (const c of [admin, teacher, student]) assert.ok((await call(c, 'GET', '/overview')).data.cards);
    const [mine] = (await call(student, 'GET', '/results/mine')).data;
    const review = (await call(student, 'GET', `/attempts/${mine.id}/review`)).data;
    assert.equal(review.reveal, true); assert.deepEqual(review.questions[0].answer, [1]);
    assert.equal((await call(outsider, 'GET', `/attempts/${mine.id}/review`)).status, 404);
    assert.equal((await call(admin, 'GET', '/batches/1')).data.teachers.length, 1);
  });
  await t.test('live moderation blocks a student and calls the video server', async () => {
    const { id } = (await call(teacher, 'POST', '/classes', { batch_id: 1, title: 'Room', subject: 'Maths', starts_at: new Date().toISOString(), students_can_speak: true })).data;
    await call(teacher, 'PATCH', `/classes/${id}`, { status: 'live' });
    const me = (await call(student, 'GET', '/me')).data.id;
    assert.equal((await call(student, 'POST', `/classes/${id}/join`, {})).data.canPublish, true);
    assert.equal((await call(student, 'POST', `/classes/${id}/moderate`, { identity: me, action: 'allow' })).status, 403);
    assert.equal((await call(teacher, 'POST', `/classes/${id}/moderate`, { identity: me, action: 'mute' })).status, 200);
    assert.equal(outbound.at(-1).url, '/twirp/livekit.RoomService/UpdateParticipant');
    assert.equal(outbound.at(-1).body.permission.can_publish, false);
    assert.equal((await call(student, 'POST', `/classes/${id}/join`, {})).data.canPublish, false);
    await call(teacher, 'POST', `/classes/${id}/moderate`, { identity: me, action: 'remove' });
    assert.equal((await call(student, 'POST', `/classes/${id}/join`, {})).status, 403);
  });
  await t.test('password reset link works once', async () => {
    const before = outbound.length;
    assert.equal((await call('', 'POST', '/forgot', { email: 'nobody@demo.example' })).status, 200);
    assert.equal(outbound.length, before);
    await call('', 'POST', '/forgot', { email: 'student2@demo.example' });
    const token = outbound.at(-1).body.text.match(/reset\/([a-f0-9]{64})/)[1];
    assert.equal((await call('', 'POST', '/reset', { token, password: 'brand-new-pass' })).status, 200);
    assert.equal((await call('', 'POST', '/reset', { token, password: 'another-pass1' })).status, 400);
    await login('student2@demo.example', 'brand-new-pass');
  });
  await t.test('deactivation ends the session', async () => {
    const id = (await call(student, 'GET', '/me')).data.id;
    await call(admin, 'PATCH', `/admin/users/${id}`, { active: false });
    assert.equal((await call(student, 'GET', '/batches')).status, 401);
  });
});
