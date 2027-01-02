// Run against an EMPTY, disposable database: DATABASE_URL=... npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const port = 3999, base = `http://localhost:${port}/api`, storage = mkdtempSync(join(tmpdir(), 'store-'));
const env = { ...process.env, PORT: String(port), STORAGE_DIR: storage, FILE_SECRET: 'x'.repeat(40), AUTH_LIMIT: '100',
  SEED_DEMO: '1', ADMIN_EMAIL: 'admin@demo.example', ADMIN_PASSWORD: 'test-only-password', PHONEPE_ENV: 'sandbox', PHONEPE_TEST_URL: 'http://localhost:3997/pp', PHONEPE_SANDBOX_CLIENT_ID: 'id', PHONEPE_SANDBOX_CLIENT_SECRET: 'secret',
  PHONEPE_WEBHOOK_USERNAME: 'hook', PHONEPE_WEBHOOK_PASSWORD: 'hookpass',
  LIVEKIT_URL: 'ws://localhost:3997', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 's'.repeat(40),
  RESEND_URL: 'http://localhost:3997/emails', RESEND_API_KEY: 're_x', MAIL_FROM: 'a@demo.example', APP_URL: 'http://localhost:3999' };
const TSX = resolve('node_modules/tsx/dist/cli.mjs');
let server;
const outbound = [];
// Stands in for PhonePe (and LiveKit / Resend). states[ref] is what "PhonePe" says about an order or refund.
const states = {}, amounts = {};
let payDown = false;
const fake = createServer((req, res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
  const body = req.headers['content-type']?.includes('json') && b ? JSON.parse(b) : Object.fromEntries(new URLSearchParams(b));
  outbound.push({ url: req.url, body, auth: req.headers.authorization });
  const send = (d, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
  if (req.url === '/pp/token') return send({ access_token: 'tok', expires_at: Math.floor(Date.now() / 1000) + 3600 });
  if (req.url === '/pp/checkout/v2/pay') { if (payDown) return send({}, 500); amounts[body.merchantOrderId] = body.amount; return send({ state: 'PENDING', redirectUrl: 'https://pay.example/' + body.merchantOrderId }); }
  let m = req.url.match(/^\/pp\/checkout\/v2\/order\/([^/]+)\/status/);
  if (m) { const s = states[m[1]] || { state: 'PENDING' }; return send({ orderId: 'PP' + m[1], amount: amounts[m[1]], ...s, paymentDetails: [{ state: s.state, transactionId: 'TXN_' + m[1], paymentMode: 'UPI_QR' }] }); }
  if (req.url === '/pp/payments/v2/refund') return send({ state: 'PENDING' });
  m = req.url.match(/^\/pp\/payments\/v2\/refund\/([^/]+)\/status/);
  if (m) return send(states[m[1]] || { state: 'PENDING' });
  send({});
}); });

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
  execFileSync(
  process.execPath,
  [TSX, 'server/seed.ts'],
  { env, stdio: 'inherit' }
);

server = spawn(
  process.execPath,
  [TSX, 'server/index.ts'],
  { env, stdio: ['ignore', 'pipe', 'inherit'] }
);
  server = spawn(TSX, ['server/index.ts'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok) => server.stdout.once('data', ok));
});
test.after(() => {
  fake.close();
  if (server) server.kill(); fake.close(); server.kill(); rmSync(storage, { recursive: true, force: true }); rmSync('credentials.csv', { force: true }); });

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
    assert.equal((await call(teacher, 'POST', '/uploads', { ...meta, filename: 'x.exe' })).status, 400);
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

    // HTML lessons are accepted, but must always be served sealed off from the site.
    const page = Buffer.from('<!DOCTYPE html><html><head></head><body><script>1</script></body></html>');
    const up = (await call(teacher, 'POST', '/uploads', { ...meta, filename: 'lab.html', size: page.length })).data;
    const lesson = (await call(teacher, 'PUT', `/uploads/${up.id}?offset=0`, page)).data.material_id;
    await call(teacher, 'PATCH', `/materials/${lesson}`, { published: true });
    const link = (await call(student, 'GET', `/materials/${lesson}/link`)).data.url;
    const served = await fetch(new URL(link, `http://localhost:${env.PORT}`), { headers: { cookie: student } });
    assert.equal(served.status, 200);
    assert.match(served.headers.get('content-security-policy'), /^sandbox allow-scripts allow-modals;.*connect-src 'none'/);
    assert.doesNotMatch(served.headers.get('content-security-policy'), /allow-same-origin/);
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
  const hook = createHash('sha256').update('hook:hookpass').digest('hex');
  const webhook = (ref, auth = hook, event = 'checkout.order.completed') => call('', 'POST', '/payments/phonepe/webhook',
    { event, payload: { merchantOrderId: ref, merchantRefundId: ref, state: 'COMPLETED' } }, { authorization: auth });
  const refOf = (url) => url.split('/').pop();
  const mine = async (who, ref) => (await call(who, 'GET', '/payments')).data.find((p) => p.order_ref === ref);

  await t.test('PhonePe: only a verified payment enrols, and only once', async () => {
    const buyer = await login('new@demo.example', 'password123');
    const courses = (await call('', 'GET', '/courses')).data, c2 = courses.find((c) => c.batch_id === 2);
    const first = await call(buyer, 'POST', `/checkout/${c2.batch_id}`, { amount: 1 });
    assert.equal(first.status, 200, JSON.stringify(first.data));
    const ref = refOf(first.data.redirect);
    assert.match(ref, /^OHM_\w+$/); assert.ok(ref.length <= 63);
    assert.equal(amounts[ref], c2.final_price * 100, 'amount comes from the server');
    assert.equal(outbound.find((o) => o.url === '/pp/checkout/v2/pay').auth, 'O-Bearer tok');
    assert.equal(refOf((await call(buyer, 'POST', `/checkout/${c2.batch_id}`, {})).data.redirect), ref, 'second click reuses the pending order');
    assert.equal((await webhook(ref, 'wrong')).status, 401);
    assert.equal((await webhook(ref)).status, 200);
    assert.equal((await mine(buyer, ref)).status, 'created', 'webhook body is not trusted; PhonePe still says pending');
    assert.equal((await call(buyer, 'GET', '/batches/2')).status, 403);
    assert.equal((await call(student, 'GET', `/payments/status/${ref}`)).status, 404, 'someone else cannot see it');
    states[ref] = { state: 'COMPLETED' };
    await Promise.all([webhook(ref), webhook(ref), call(buyer, 'GET', `/payments/status/${ref}`)]);
    assert.equal((await call(buyer, 'GET', '/batches/2')).status, 200);
    const paid = await mine(buyer, ref);
    assert.equal(paid.status, 'paid'); assert.equal(paid.payment_ref, 'TXN_' + ref);
    assert.equal((await call(buyer, 'GET', '/notifications')).data.filter((n) => n.body.startsWith('Payment of')).length, 1);
    assert.equal((await call(buyer, 'POST', `/checkout/${c2.batch_id}`, {})).status, 409);

    const redirect = await fetch(base.replace('/api', `/payment-return?order=${ref}`), { redirect: 'manual' });
    assert.equal(redirect.headers.get('location'), `/#/payment/${ref}`);

    assert.equal((await call(buyer, 'POST', `/admin/payments/${paid.id}/refund`, {})).status, 403);
    assert.equal((await call(admin, 'POST', `/admin/payments/${paid.id}/refund`, {})).data.status, 'refund_pending');
    assert.equal((await call(admin, 'POST', `/admin/payments/${paid.id}/refund`, {})).status, 409);
    assert.equal((await call(buyer, 'GET', '/batches/2')).status, 200, 'access stays until the refund completes');
    states['RF_' + ref] = { state: 'COMPLETED' };
    await webhook('RF_' + ref, hook, 'pg.refund.completed');
    assert.equal((await mine(buyer, ref)).status, 'refunded');
    assert.equal((await call(buyer, 'GET', '/batches/2')).status, 403);
  });
  await t.test('PhonePe: failed, wrong amount and unreachable gateway', async () => {
    const buyer = await login('new@demo.example', 'password123');
    let ref = refOf((await call(buyer, 'POST', '/checkout/2', {})).data.redirect);
    states[ref] = { state: 'FAILED' };
    assert.equal((await call(buyer, 'GET', `/payments/status/${ref}`)).data.status, 'failed');
    ref = refOf((await call(buyer, 'POST', '/checkout/2', {})).data.redirect);
    states[ref] = { state: 'COMPLETED', amount: 100 };
    assert.equal((await call(buyer, 'GET', `/payments/status/${ref}`)).data.status, 'review');
    assert.equal((await call(buyer, 'GET', '/batches/2')).status, 403);
    payDown = true;
    assert.equal((await call(buyer, 'POST', '/checkout/2', {})).status, 502);
    payDown = false;
    assert.equal((await call(buyer, 'GET', '/payments')).data[0].status, 'failed');
  });
  await t.test('offers, coupons, bundles, seat limits and requests', async () => {
    const make = async (title, price) => (await call(admin, 'POST', '/admin/courses', { title, board: 'CBSE', class_level: '9', price })).data.id;
    const a = await make('Offer A', 1000), b = await make('Offer B', 500);
    for (const id of [a, b]) await call(admin, 'PATCH', `/admin/courses/${id}`, { published: true });
    const get = async (id) => (await call('', 'GET', '/courses')).data.find((c) => c.id === id);
    const offer = (await call(admin, 'POST', '/admin/offers', { name: 'Sale', percent: 20, course_id: a })).data;
    assert.equal((await get(a)).final_price, 800); assert.equal((await get(b)).final_price, 500);
    const old = await call(admin, 'POST', '/admin/offers', { name: 'Old', percent: 90, ends_at: '2020-01-01T00:00:00Z' });
    assert.equal((await get(a)).final_price, 800, 'expired offer is ignored');
    assert.equal((await call(admin, 'GET', '/admin/offers')).data.find((o) => o.id === old.data.id).state, 'expired');
    await call(admin, 'PATCH', `/admin/offers/${offer.id}`, { active: false });
    assert.equal((await get(a)).final_price, 1000);
    await call(admin, 'PATCH', `/admin/offers/${offer.id}`, { active: true });
    assert.equal((await call(student, 'POST', '/admin/offers', { name: 'x', percent: 50 })).status, 403);

    const buyer = await who('student3'), second = await who('student4');
    await call(admin, 'POST', '/admin/coupons', { code: 'ONEB', percent: 10, max_uses: 5, course_id: b });
    const A = await get(a), B = await get(b);
    assert.equal((await call(buyer, 'POST', `/quote/${A.batch_id}`, { coupon: 'ONEB' })).status, 400);
    assert.equal((await call(buyer, 'POST', `/quote/${B.batch_id}`, { coupon: 'oneb' })).data.amount, 450);

    const bundle = (await call(admin, 'POST', '/admin/bundles', { title: 'Both', price: 900, course_ids: [a, b] })).data;
    assert.equal((await call(buyer, 'POST', `/checkout/bundle/${bundle.id}`, {})).status, 404, 'draft bundle');
    await call(admin, 'PATCH', `/admin/bundles/${bundle.id}`, { published: true });
    assert.equal((await call('', 'GET', '/bundles')).data[0].worth, 1300);
    const ref = refOf((await call(buyer, 'POST', `/checkout/bundle/${bundle.id}`, {})).data.redirect);
    states[ref] = { state: 'COMPLETED' };
    await call(buyer, 'GET', `/payments/status/${ref}`);
    assert.equal((await call(buyer, 'GET', `/batches/${A.batch_id}`)).status, 200);
    assert.equal((await call(buyer, 'GET', `/batches/${B.batch_id}`)).status, 200);
    const rev = (await call(admin, 'GET', '/admin/analytics')).data.revenue;
    assert.equal(rev.find((r) => r.title === 'Offer A').revenue + rev.find((r) => r.title === 'Offer B').revenue, 900);

    await call(admin, 'PATCH', `/admin/courses/${a}/details`, { enrol_limit: 1, category: 'School', duration: '3 months', start_date: '2027-01-01' });
    assert.equal((await get(a)).closed, 'All seats are taken'); assert.equal((await get(a)).start_date, '2027-01-01');
    assert.equal((await call(second, 'POST', `/checkout/${A.batch_id}`, {})).status, 409);

    assert.equal((await call(second, 'POST', '/requests', { course_id: b })).status, 201);
    assert.equal((await call(second, 'POST', '/requests', { course_id: b })).status, 409);
    const req = (await call(admin, 'GET', '/admin/requests')).data[0];
    assert.equal((await call(second, 'PATCH', `/admin/requests/${req.id}`, { status: 'approved' })).status, 403);
    assert.equal((await call(admin, 'PATCH', `/admin/requests/${req.id}`, { status: 'approved' })).status, 200);
    assert.equal((await call(second, 'GET', `/batches/${B.batch_id}`)).status, 200);
  });
  await t.test('profile, theme, student view and reports', async () => {
    const me = await who('student5');
    assert.equal((await call(me, 'PATCH', '/me', { name: 'New Name', phone: '9812345678' })).status, 200);
    assert.equal((await call(me, 'PUT', '/me/theme', { theme: 'light' })).status, 200);
    assert.equal((await call(me, 'PUT', '/me/theme', { theme: 'blue' })).status, 400);
    const again = await who('student5'), u = (await call(again, 'GET', '/me')).data;
    assert.equal(u.theme, 'light', 'kept after signing in again'); assert.equal(u.name, 'New Name');
    const view = (await call(admin, 'GET', `/admin/users/${u.id}/profile`)).data;
    assert.ok(view.user.last_login_at); assert.ok(Array.isArray(view.courses));
    assert.equal((await call(me, 'GET', `/admin/users/${u.id}/profile`)).status, 403);
    const stats = (await call(admin, 'GET', '/admin/analytics')).data.totals;
    assert.ok(stats['Revenue (₹)'] > 0); assert.ok(stats['Failed transactions'] >= 2);
    assert.equal((await call(admin, 'GET', '/admin/analytics?from=2000-01-01&to=2000-01-02')).data.totals['Revenue (₹)'], 0);
    assert.equal((await call(admin, 'GET', '/admin/analytics?from=x')).status, 400);
    for (const p of ['/admin/analytics', '/admin/export/payments.csv', '/admin/export/revenue.csv']) assert.equal((await call(me, 'GET', p)).status, 403, p);
    assert.match((await call(admin, 'GET', '/admin/export/payments.csv')).data.toString(), /OHM_/);
    assert.match((await call(admin, 'GET', '/admin/export/revenue.csv')).data.toString(), /Offer A/);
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

test('registration creates a student only', async () => {
  const r = await call('', 'POST', '/register', { name: 'Reg', email: 'reg@demo.example', phone: '9123456780', password: 'password123', role: 'admin' });
  assert.ok(r.status < 300, JSON.stringify(r.data));
  const c = await login('reg@demo.example', 'password123');
  assert.equal((await call(c, 'GET', '/me')).data.role, 'student');
  assert.equal((await call(c, 'GET', '/admin/analytics')).status, 403);
});
