import { app } from './app';
import { migrate } from './db';
import { reconcile } from './routes-pay';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if ((process.env.FILE_SECRET || '').length < 32) throw new Error('FILE_SECRET must be at least 32 characters');

migrate().then(() => {
  app.listen(Number(process.env.PORT || 3000), (e?: Error) => { if (e) { console.error(e.message); process.exit(1); } console.log('Listening'); });
  let busy = false;
  setInterval(async () => {
    if (busy) return;
    busy = true;
    try { await reconcile(); } catch (e: any) { console.error(e.message); }
    busy = false;
  }, Number(process.env.RECONCILE_SECONDS || 60) * 1000);
}).catch((e) => { console.error(e); process.exit(1); });
