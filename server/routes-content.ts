import express, { Router } from 'express';
import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdirSync, statSync, existsSync, renameSync, unlinkSync, openSync, readSync, closeSync, writeFileSync, appendFileSync, readFileSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { many, one } from './db';
import { auth, audit, fail, requireBatch } from './auth';
import { notifyBatch } from './notify';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

export const content = Router();
export const DIR = () => { const d = resolve(process.env.STORAGE_DIR || 'storage'); mkdirSync(d, { recursive: true }); return d; };
const MAX = () => Number(process.env.MAX_UPLOAD_MB || 2048) * 1024 * 1024;
const staff = auth('admin', 'teacher');

// extension -> [mime, leading-bytes check]
const zip = (b: Buffer) => b.subarray(0, 2).toString() === 'PK';
const ole = (b: Buffer) => b.subarray(0, 4).toString('hex') === 'd0cf11e0';
const ftyp = (b: Buffer) => b.subarray(4, 8).toString() === 'ftyp';
const markup = (b: Buffer) => /^(\uFEFF)?\s*(<|$)/.test(b.toString('utf8'));
const MAX_HTML = 10 * 1024 * 1024; // HTML lessons are read into memory when opened

// HTML lessons are uploaded code. "sandbox" without allow-same-origin gives the page its own empty origin, so it cannot
// read the session, call this site's API or touch the surrounding page, even if its file address is opened directly.
const CDN = 'https://cdn.jsdelivr.net https://cdnjs.cloudflare.com https://unpkg.com';
const LESSON_CSP = "sandbox allow-scripts allow-modals; default-src 'none'; " +
  `script-src 'unsafe-inline' ${CDN}; style-src 'unsafe-inline' https://fonts.googleapis.com ${CDN}; ` +
  `font-src data: https://fonts.gstatic.com ${CDN}; img-src data: blob: https:; media-src data: blob: https:; ` +
  "connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'";
// A sandboxed page has no browser storage. This stand-in hands saved answers to the viewer, which keeps them for the student.
const LESSON_BRIDGE = `<script>(function(){var s={},t;try{var n=JSON.parse(window.name);s=n.store||{};t=n.theme}catch(e){}
if(t)document.documentElement.dataset.theme=t;
function send(){parent.postMessage({lessonStore:s},'*')}
var api={getItem:function(k){return Object.prototype.hasOwnProperty.call(s,k)?s[k]:null},setItem:function(k,v){s[k]=String(v);send()},
removeItem:function(k){delete s[k];send()},clear:function(){s={};send()},key:function(i){return Object.keys(s)[i]||null},get length(){return Object.keys(s).length}};
Object.defineProperty(window,'localStorage',{value:api,configurable:true})})()</script>`;
/** Placed at the start of <head> so it runs before the lesson's own scripts, without disturbing the doctype. */
const withBridge = (html: string) => {
  const at = /<head(\s[^>]*)?>/i.exec(html) || /<!doctype[^>]*>/i.exec(html);
  const i = at ? at.index + at[0].length : 0;
  return html.slice(0, i) + LESSON_BRIDGE + html.slice(i);
};
const OOXML = 'application/vnd.openxmlformats-officedocument.';
export const TYPES: Record<string, [string, (b: Buffer) => boolean]> = {
  '.pdf': ['application/pdf', (b) => b.subarray(0, 5).toString() === '%PDF-'],
  '.doc': ['application/msword', ole], '.ppt': ['application/vnd.ms-powerpoint', ole], '.xls': ['application/vnd.ms-excel', ole],
  '.docx': [OOXML + 'wordprocessingml.document', zip], '.pptx': [OOXML + 'presentationml.presentation', zip],
  '.xlsx': [OOXML + 'spreadsheetml.sheet', zip],
  '.mp4': ['video/mp4', ftyp], '.mov': ['video/quicktime', ftyp],
  '.webm': ['video/webm', (b) => b.subarray(0, 4).toString('hex') === '1a45dfa3'],
  '.png': ['image/png', (b) => b.subarray(0, 4).toString('hex') === '89504e47'],
  '.jpg': ['image/jpeg', (b) => b.subarray(0, 2).toString('hex') === 'ffd8'],
  '.jpeg': ['image/jpeg', (b) => b.subarray(0, 2).toString('hex') === 'ffd8'],
  '.webp': ['image/webp', (b) => b.subarray(8, 12).toString() === 'WEBP'],
  '.html': ['text/html; charset=utf-8', markup], '.htm': ['text/html; charset=utf-8', markup],
};

// ---- Resumable upload: create, PUT chunks at an offset, finalised when complete ----
content.post('/uploads', staff, async (req: any, res) => {
  const { batch_id, title, subject, chapter, filename, size } = req.body;
  const batch = await requireBatch(req.user, batch_id);
  if (![title, subject, chapter, filename].every((v) => typeof v === 'string' && v.trim())) fail(400, 'Title, subject, chapter and file are required');
  if (!TYPES[extname(filename).toLowerCase()]) fail(400, 'This file type is not supported');
  if (!Number.isInteger(size) || size <= 0 || size > MAX()) fail(400, 'File is empty or too large');
  if (/\.html?$/i.test(filename) && size > MAX_HTML) fail(400, 'HTML lessons can be up to 10 MB');
  const id = randomBytes(16).toString('hex');
  await many('INSERT INTO uploads VALUES($1,$2,$3,$4,$5)',
    [id, req.user.id, batch, JSON.stringify({ title, subject, chapter, filename }), size]);
  writeFileSync(join(DIR(), id + '.part'), '');
  res.status(201).json({ id, offset: 0 });
});
async function ownUpload(req: any) {
  const u = await one('SELECT * FROM uploads WHERE id=$1 AND user_id=$2', [req.params.id, req.user.id]);
  if (!u) fail(404, 'Upload not found');
  await requireBatch(req.user, u.batch_id);
  return u;
}
content.get('/uploads/:id', staff, async (req: any, res) => {
  const u = await ownUpload(req);
  res.json({ offset: statSync(join(DIR(), u.id + '.part')).size });
});
const busy = new Set<string>();
content.put('/uploads/:id', staff, express.raw({ type: 'application/octet-stream', limit: '9mb' }), async (req: any, res) => {
  const u = await ownUpload(req);
  if (busy.has(u.id)) fail(409, 'A chunk is already being written');
  busy.add(u.id);
  try {
    const part = join(DIR(), u.id + '.part'), have = statSync(part).size, total = Number(u.size);
    if (Number(req.query.offset) !== have) return res.status(409).json({ error: 'Wrong offset', offset: have });
    if (!Buffer.isBuffer(req.body) || !req.body.length || have + req.body.length > total) fail(400, 'Bad chunk');
    appendFileSync(part, req.body);
    const offset = have + req.body.length;
    if (offset < total) return res.json({ offset });

    const ext = extname(u.meta.filename).toLowerCase(), [mime, valid] = TYPES[ext];
    const head = Buffer.alloc(12), fd = openSync(part, 'r'); readSync(fd, head, 0, 12, 0); closeSync(fd);
    if (!valid(head)) {
      unlinkSync(part); await many('DELETE FROM uploads WHERE id=$1', [u.id]);
      fail(400, 'File contents do not match its type');
    }
    const final = join(DIR(), u.id + ext);
    renameSync(part, final);
    // Browser recordings have no duration or seek index; a stream copy through FFmpeg adds them.
    let stored = total;
    if (ext === '.webm') {
      const fixed = join(DIR(), u.id + '.fixed.webm');
      try {
        await promisify(execFile)('ffmpeg', ['-v', 'error', '-y', '-i', final, '-c', 'copy', fixed], { timeout: 600_000 });
        renameSync(fixed, final); stored = statSync(final).size;
      } catch { if (existsSync(fixed)) unlinkSync(fixed); } // FFmpeg missing or failed: keep the original
    }
    const m = await one(`INSERT INTO materials(batch_id,subject,chapter,title,filename,stored,mime,size,uploader_id)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [u.batch_id, u.meta.subject, u.meta.chapter, u.meta.title, u.meta.filename, u.id + ext, mime, stored, req.user.id]);
    await many('DELETE FROM uploads WHERE id=$1', [u.id]);
    await audit(req.user.id, 'material.upload', m.id);
    res.json({ offset, material_id: m.id });
  } finally { busy.delete(u.id); }
});

async function material(req: any, manage = false) {
  const m = await one('SELECT * FROM materials WHERE id=$1', [Number(req.params.id) || 0]);
  if (!m) fail(404, 'File not found');
  await requireBatch(req.user, m.batch_id);
  if (req.user.role === 'student' && !m.published) fail(404, 'File not found');
  if (manage && req.user.role === 'teacher' && m.uploader_id !== req.user.id) fail(403, 'Only the uploader or admin can change this');
  return m;
}
content.patch('/materials/:id', staff, async (req: any, res) => {
  const m = await material(req, true);
  await many('UPDATE materials SET published=$1, downloadable=$2 WHERE id=$3',
    [req.body.published ?? m.published, req.body.downloadable ?? m.downloadable, m.id]);
  if (req.body.published === true && !m.published) await notifyBatch(m.batch_id, `New ${m.mime.startsWith('video/') ? 'recorded lecture' : 'study material'}: ${m.title}`);
  res.json({ ok: true });
});
content.delete('/materials/:id', staff, async (req: any, res) => {
  const m = await material(req, true);
  await many('DELETE FROM materials WHERE id=$1', [m.id]);
  const f = join(DIR(), m.stored); if (existsSync(f)) unlinkSync(f);
  await audit(req.user.id, 'material.delete', m.id);
  res.json({ ok: true });
});

// ---- Signed, short-lived file links. Access is re-checked on every request. ----
const sign = (s: string) => createHmac('sha256', process.env.FILE_SECRET!).update(s).digest('hex');
content.get('/materials/:id/link', auth(), async (req: any, res) => {
  const m = await material(req);
  const exp = Date.now() + 3 * 3600_000;
  const saved = await one('SELECT seconds FROM progress WHERE user_id=$1 AND material_id=$2', [req.user.id, m.id]);
  res.json({
    url: `/api/materials/${m.id}/file?exp=${exp}&sig=${sign(`${m.id}.${req.user.id}.${exp}`)}`,
    mime: m.mime, downloadable: m.downloadable || req.user.role !== 'student', resume: saved?.seconds || 0,
  });
});
content.get('/materials/:id/file', auth(), async (req: any, res) => {
  const m = await material(req);
  const exp = Number(req.query.exp), got = Buffer.from(String(req.query.sig)), want = Buffer.from(sign(`${m.id}.${req.user.id}.${exp}`));
  if (!(exp > Date.now()) || got.length !== want.length || !timingSafeEqual(got, want)) fail(403, 'Link expired or invalid');
  const lesson = m.mime.startsWith('text/html') && !req.query.download;
  const inline = lesson || /^(video|image)\/|pdf$/.test(m.mime);
  res.setHeader('Content-Type', m.mime);
  res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(m.filename)}`);
  res.setHeader('Cache-Control', 'private, no-store');
  if (lesson) {
    res.setHeader('Content-Security-Policy', LESSON_CSP);
    return res.send(withBridge(readFileSync(join(DIR(), m.stored), 'utf8')));
  }
  res.sendFile(join(DIR(), m.stored), { cacheControl: false });
});
content.post('/materials/:id/progress', auth('student'), async (req: any, res) => {
  const m = await material(req);
  await many(`INSERT INTO progress VALUES($1,$2,$3,$4) ON CONFLICT(user_id,material_id)
    DO UPDATE SET seconds=excluded.seconds, completed=progress.completed OR excluded.completed`,
    [req.user.id, m.id, Math.max(0, Math.floor(Number(req.body.seconds) || 0)), !!req.body.completed]);
  res.json({ ok: true });
});
