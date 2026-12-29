import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { one, many } from './db';

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }
export const fail = (status: number, message: string): never => { throw new HttpError(status, message); };
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export function hashPassword(pw: string) {
  if (typeof pw !== 'string' || pw.length < 8) fail(400, 'Password needs at least 8 characters');
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(pw, salt, 64).toString('hex')}`;
}
export function checkPassword(pw: string, stored: string) {
  const [salt, hash] = stored.split(':');
  return timingSafeEqual(scryptSync(String(pw), Buffer.from(salt, 'hex'), 64), Buffer.from(hash, 'hex'));
}

const cookie = (req: any) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
const secure = () => (process.env.NODE_ENV === 'production' && process.env.COOKIE_SECURE !== '0' ? '; Secure' : '');

export async function startSession(res: any, userId: number) {
  const token = randomBytes(32).toString('hex');
  await many(`INSERT INTO sessions VALUES($1,$2, now() + interval '7 days')`, [sha(token), userId]);
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure()}`);
}
export async function endSession(req: any, res: any) {
  const t = cookie(req);
  if (t) await many('DELETE FROM sessions WHERE token_hash=$1', [sha(t)]);
  res.setHeader('Set-Cookie', `sid=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure()}`);
}
export async function currentUser(req: any) {
  const t = cookie(req);
  return t ? one(`SELECT u.id,u.role,u.name,u.email,u.phone,u.theme FROM sessions s JOIN users u ON u.id=s.user_id
    WHERE s.token_hash=$1 AND s.expires_at>now() AND u.active`, [sha(t)]) : undefined;
}
/** Route guard: auth() = any signed-in user, auth('admin','teacher') = those roles only. */
export const auth = (...roles: string[]) => async (req: any, _res: any, next: any) => {
  req.user = await currentUser(req);
  if (!req.user) fail(401, 'Please log in');
  if (roles.length && !roles.includes(req.user.role)) fail(403, 'Not allowed');
  next();
};
export const audit = (userId: number, action: string, detail: unknown) =>
  many('INSERT INTO audit_logs(user_id,action,detail) VALUES($1,$2,$3)', [userId, action, String(detail)]);

/** Admin: every batch. Teacher: assigned batches. Student: unexpired enrolment. */
export async function requireBatch(user: any, batchId: unknown) {
  const id = Number(batchId);
  if (!Number.isInteger(id)) fail(400, 'Invalid batch');
  const ok = user.role === 'admin' ? await one('SELECT 1 FROM batches WHERE id=$1', [id])
    : user.role === 'teacher' ? await one('SELECT 1 FROM batch_teachers WHERE batch_id=$1 AND user_id=$2', [id, user.id])
    : await one('SELECT 1 FROM enrolments WHERE batch_id=$1 AND user_id=$2 AND expires_at>now()', [id, user.id]);
  if (!ok) fail(403, 'You do not have access to this batch');
  return id;
}
