// Local trial only: creates the file-signing secret once, seeds on first run, then starts the app.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const secretFile = process.env.SECRET_FILE || '/data/file-secret';
if (!existsSync(secretFile)) writeFileSync(secretFile, randomBytes(32).toString('hex'), { mode: 0o600 });
process.env.FILE_SECRET = readFileSync(secretFile, 'utf8');
if (spawnSync('npm', ['run', 'seed'], { stdio: 'inherit' }).status !== 0) process.exit(1);
require('./index');
