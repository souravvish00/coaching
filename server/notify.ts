import { many } from './db';
export const notifyBatch = (batchId: number, body: string) => many(
  `INSERT INTO notifications(user_id,body) SELECT user_id,$2 FROM enrolments WHERE batch_id=$1 AND expires_at>now()`, [batchId, body]);
export const notifyUser = (userId: number, body: string) => many('INSERT INTO notifications(user_id,body) VALUES($1,$2)', [userId, body]);
/** SQL condition: rows whose batch_id the staff member may see. $1 = user id. */
export const staffScope = (user: any, column = 'batch_id') => user.role === 'admin'
  ? '$1::int IS NOT NULL' : `${column} IN (SELECT batch_id FROM batch_teachers WHERE user_id=$1)`;
