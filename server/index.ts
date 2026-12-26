import { app } from './app';
import { migrate } from './db';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
if ((process.env.FILE_SECRET || '').length < 32) throw new Error('FILE_SECRET must be at least 32 characters');
migrate().then(() => app.listen(Number(process.env.PORT || 3000), () => console.log('Listening')));
