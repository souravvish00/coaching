import { Router } from 'express';
import { createHmac } from 'node:crypto';
import { many, one } from './db';
import { auth, audit, fail, requireBatch } from './auth';
import { notifyBatch, staffScope } from './notify';

export const live = Router();
const staff = auth('admin', 'teacher');
export const liveKit = () => {
  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = process.env;
  return url && key && secret ? { url, key, secret } : null;
};
const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
function roomToken(k: { key: string; secret: string }, user: any, room: string, host: boolean, speak: boolean) {
  const now = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ iss: k.key, sub: String(user.id), name: user.name, nbf: now - 10, exp: now + 4 * 3600,
    video: { room, roomJoin: true, canSubscribe: true, canPublishData: true, canPublish: host || speak, roomAdmin: host } })}`;
  return `${body}.${createHmac('sha256', k.secret).update(body).digest('base64url')}`;
}

function fields(d: any) {
  const title = String(d.title || '').trim(), subject = String(d.subject || '').trim(), at = new Date(d.starts_at);
  if (!title || !subject || isNaN(+at)) fail(400, 'Title, subject, date and time are required');
  const link = String(d.meeting_url || '').trim();
  if (link && !/^https:\/\//i.test(link)) fail(400, 'Meeting link must start with https://');
  if (!link && !liveKit()) fail(400, 'The built-in classroom is not configured. Add a meeting link (Zoom, Google Meet).');
  return [title, subject, String(d.description || ''), at, link || null, !!d.students_can_speak];
}
async function find(req: any) {
  const c = await one('SELECT * FROM live_classes WHERE id=$1', [Number(req.params.id) || 0]);
  if (!c) fail(404, 'Class not found');
  await requireBatch(req.user, c.batch_id);
  return c;
}
live.get('/classes', auth(), async (req: any, res) => {
  const where = req.user.role === 'student'
    ? 'l.batch_id IN (SELECT batch_id FROM enrolments WHERE user_id=$1 AND expires_at>now())' : staffScope(req.user, 'l.batch_id');
  res.json({ builtIn: !!liveKit(), classes: await many(`SELECT l.*, c.title AS course, b.name AS batch FROM live_classes l
    JOIN batches b ON b.id=l.batch_id JOIN courses c ON c.id=b.course_id WHERE ${where}
    ORDER BY (l.status IN('ended','cancelled')), l.starts_at LIMIT 200`, [req.user.id])
    .then((rows) => rows.map((r) => (req.user.role === 'student' ? { ...r, meeting_url: undefined, external: !!r.meeting_url } : { ...r, external: !!r.meeting_url }))) });
});
live.post('/classes', staff, async (req: any, res) => {
  const batch = await requireBatch(req.user, req.body.batch_id), f = fields(req.body);
  const c = await one(`INSERT INTO live_classes(title,subject,description,starts_at,meeting_url,students_can_speak,batch_id,created_by)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [...f, batch, req.user.id]);
  await notifyBatch(batch, `New live class: ${f[0]} on ${(f[3] as Date).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}`);
  await audit(req.user.id, 'class.create', c.id);
  res.status(201).json(c);
});
live.patch('/classes/:id', staff, async (req: any, res) => {
  const c = await find(req), next = req.body.status;
  if (next) {
    const allowed: Record<string, string[]> = { scheduled: ['live', 'cancelled'], live: ['ended'] };
    if (!allowed[c.status]?.includes(next)) fail(409, `A ${c.status} class cannot become ${next}`);
    await many('UPDATE live_classes SET status=$1 WHERE id=$2', [next, c.id]);
    if (next === 'live') await notifyBatch(c.batch_id, `Class is live now: ${c.title}`);
    if (next === 'cancelled') await notifyBatch(c.batch_id, `Class cancelled: ${c.title}`);
    if (next === 'ended') await many(`INSERT INTO attendance SELECT $1::int,user_id,false FROM enrolments WHERE batch_id=$2
      ON CONFLICT DO NOTHING`, [c.id, c.batch_id]);
  } else {
    if (c.status !== 'scheduled') fail(409, 'Only scheduled classes can be edited');
    await many(`UPDATE live_classes SET title=$1,subject=$2,description=$3,starts_at=$4,meeting_url=$5,students_can_speak=$6 WHERE id=$7`,
      [...fields(req.body), c.id]);
  }
  await audit(req.user.id, 'class.update', `${c.id} ${next || 'edit'}`);
  res.json({ ok: true });
});
live.post('/classes/:id/join', auth(), async (req: any, res) => {
  const c = await find(req), host = req.user.role !== 'student';
  if (c.status !== 'live') fail(409, c.status === 'scheduled' ? 'The teacher has not started this class yet' : 'This class is over');
  if (!host) await many('INSERT INTO attendance VALUES($1,$2,true) ON CONFLICT(class_id,user_id) DO UPDATE SET present=true', [c.id, req.user.id]);
  if (c.meeting_url) return res.json({ external: c.meeting_url });
  const k = liveKit() || fail(503, 'The built-in classroom is not configured');
  const block = host ? null : await one('SELECT kind FROM class_blocks WHERE class_id=$1 AND user_id=$2', [c.id, req.user.id]);
  if (block?.kind === 'remove') fail(403, 'The teacher removed you from this class');
  const speak = c.students_can_speak && block?.kind !== 'mute';
  res.json({ url: k!.url, token: roomToken(k!, req.user, `class-${c.id}`, host, speak), canPublish: host || speak });
});
// Teacher controls: mute (stop a student publishing), allow again, or remove from the class.
live.post('/classes/:id/moderate', staff, async (req: any, res) => {
  const c = await find(req), user = Number(req.body.identity) || 0, action = String(req.body.action);
  if (c.status !== 'live') fail(409, 'The class is not live');
  if (!['mute', 'allow', 'remove'].includes(action)) fail(400, 'Unknown action');
  if (!(await one('SELECT 1 FROM enrolments WHERE batch_id=$1 AND user_id=$2', [c.batch_id, user]))) fail(404, 'Student is not in this batch');
  const k = liveKit() || fail(503, 'The built-in classroom is not configured');
  if (action === 'allow') await many('DELETE FROM class_blocks WHERE class_id=$1 AND user_id=$2', [c.id, user]);
  else await many('INSERT INTO class_blocks VALUES($1,$2,$3) ON CONFLICT(class_id,user_id) DO UPDATE SET kind=excluded.kind', [c.id, user, action]);
  const room = `class-${c.id}`, method = action === 'remove' ? 'RemoveParticipant' : 'UpdateParticipant';
  const r = await fetch(`${k!.url.replace(/^ws/, 'http').replace(/\/$/, '')}/twirp/livekit.RoomService/${method}`, {
    method: 'POST', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${roomToken(k!, req.user, room, true, true)}` },
    body: JSON.stringify({ room, identity: String(user), ...(action === 'remove' ? {} : { permission: { can_subscribe: true, can_publish_data: true, can_publish: action === 'allow' } }) }),
  }).catch(() => null);
  if (!r?.ok) fail(502, 'The video server did not accept the request');
  await audit(req.user.id, `class.${action}`, `${c.id}:${user}`);
  res.json({ ok: true });
});
live.get('/classes/:id/attendance', staff, async (req: any, res) => {
  const c = await find(req);
  res.json(await many(`SELECT u.id,u.name,a.present FROM enrolments e JOIN users u ON u.id=e.user_id
    LEFT JOIN attendance a ON a.user_id=u.id AND a.class_id=$1 WHERE e.batch_id=$2 ORDER BY u.name`, [c.id, c.batch_id]));
});
live.put('/classes/:id/attendance/:user', staff, async (req: any, res) => {
  const c = await find(req), user = Number(req.params.user) || 0;
  if (!(await one('SELECT 1 FROM enrolments WHERE batch_id=$1 AND user_id=$2', [c.batch_id, user]))) fail(404, 'Student is not in this batch');
  await many('INSERT INTO attendance VALUES($1,$2,$3) ON CONFLICT(class_id,user_id) DO UPDATE SET present=excluded.present', [c.id, user, !!req.body.present]);
  res.json({ ok: true });
});
live.get('/attendance/mine', auth('student'), async (req: any, res) => res.json(await many(
  `SELECT l.title,l.subject,l.starts_at,a.present FROM attendance a JOIN live_classes l ON l.id=a.class_id
   WHERE a.user_id=$1 ORDER BY l.starts_at DESC`, [req.user.id])));
