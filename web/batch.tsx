import { useEffect, useRef, useState } from 'react';
import { api, useData, Note, Form, Field, Table, toast } from './ui';
import { local } from './live';

const CHUNK = 5 * 1024 * 1024;
const seen = (f: File, batch: number) => `up:${batch}:${f.name}:${f.size}:${f.lastModified}`;

/** Chunked upload. Choosing the same file again after a failure continues where it stopped. */
export async function upload(file: File, batch: number, meta: any, onProgress: (n: number) => void) {
  const key = seen(file, batch);
  let id = localStorage.getItem(key), offset = 0;
  if (id) await api(`/uploads/${id}`).then((r) => { offset = r.offset; }, () => { id = null; });
  if (!id) {
    id = (await api('/uploads', 'POST', { ...meta, batch_id: batch, filename: file.name, size: file.size })).id;
    localStorage.setItem(key, id!);
  }
  while (offset < file.size) {
    offset = (await api(`/uploads/${id}?offset=${offset}`, 'PUT', file.slice(offset, offset + CHUNK))).offset;
    onProgress(Math.round((offset / file.size) * 100));
  }
  localStorage.removeItem(key);
}
function Uploader({ batch, done }: { batch: number; done: () => void }) {
  const [pct, setPct] = useState<string>(''), chapters = useData('/chapters').data || [];
  const [subject, setSubject] = useState('');
  return <div className="card"><h2 className="mb-3">Upload notes, slides, HTML lessons or a recorded lesson</h2>
    <Form submit="Upload" onSubmit={async (v) => {
      const files = [...(document.getElementById('files') as HTMLInputElement).files!];
      for (const [i, f] of files.entries()) {
        await upload(f, batch, { title: files.length > 1 ? `${v.title} (${i + 1})` : v.title, subject: v.subject, chapter: v.chapter },
          (n) => setPct(`${f.name}: ${n}% of ${(f.size / 1048576).toFixed(1)} MB`));
      }
      setPct(''); done();
    }}>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="Title" name="title" /><Field label="Subject" name="subject" list="subjects" onChange={(e: any) => setSubject(e.target.value)} /><Field label="Chapter" name="chapter" list="chapters" /></div>
      <datalist id="subjects">{[...new Set<string>(chapters.map((c: any) => c.subject))].map((s) => <option key={s} value={s} />)}</datalist>
      <datalist id="chapters">{chapters.filter((c: any) => !subject || c.subject === subject).map((c: any) => <option key={c.id} value={c.name} />)}</datalist>
      <label className="rounded-xl border-2 border-dashed border-coral p-5 text-sm font-medium">Drop files here or choose
        <input id="files" type="file" multiple required accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.mp4,.webm,.mov,.jpg,.jpeg,.png,.webp,.html,.htm" /></label>
      {pct && <p role="status">{pct}</p>}
    </Form></div>;
}
/** An uploaded HTML lesson, sandboxed. Its saved answers are kept in this browser, separately for each student. */
function Lesson({ m, url }: { m: any; url: string }) {
  const frame = useRef<HTMLIFrameElement>(null), me = useData('/me').data;
  const key = me && `lesson:${me.id}:${m.id}`;
  useEffect(() => {
    if (!key) return;
    const keep = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || !e.data?.lessonStore) return;
      const text = JSON.stringify(e.data.lessonStore);
      if (text.length < 200_000) try { localStorage.setItem(key, text); } catch { /* storage full or blocked */ }
    };
    addEventListener('message', keep);
    return () => removeEventListener('message', keep);
  }, [key]);
  if (!key) return <p className="text-muted">Loading lesson…</p>;
  let store = {};
  try { store = JSON.parse(localStorage.getItem(key) || '{}'); } catch { /* start fresh */ }
  return <>
    <button className="btn2 justify-self-start" onClick={() => frame.current?.requestFullscreen?.()}>Full screen</button>
    <iframe ref={frame} title={m.title} src={url} name={JSON.stringify({ theme: document.documentElement.dataset.theme, store })}
      sandbox="allow-scripts allow-modals" allow="fullscreen" className="h-[80vh] w-full rounded-xl border border-line bg-white" />
  </>;
}
export function Viewer({ m, student, close }: { m: any; student: boolean; close: () => void }) {
  const { data, error } = useData(`/materials/${m.id}/link`);
  const video = useRef<HTMLVideoElement>(null), last = useRef(0);
  const save = (completed = false) => student && video.current &&
    api(`/materials/${m.id}/progress`, 'POST', { seconds: video.current.currentTime, completed }).catch(() => {});
  return <div className="card grid gap-3">
    <div className="flex justify-between gap-3"><h2>{m.title}</h2><button className="btn2" onClick={() => { save(); close(); }}>Close</button></div>
    <Note error={error} />
    {data && (data.mime.startsWith('video/') ? <>
      <video ref={video} src={data.url} controls playsInline className="w-full rounded-xl" controlsList={data.downloadable ? '' : 'nodownload'}
        onLoadedMetadata={(e) => { e.currentTarget.currentTime = data.resume < e.currentTarget.duration - 5 ? data.resume : 0; }}
        onTimeUpdate={(e) => { if (Math.abs(e.currentTarget.currentTime - last.current) > 10) { last.current = e.currentTarget.currentTime; save(); } }}
        onPause={() => save()} onEnded={() => save(true)} />
      <label className="flex items-center gap-2 text-sm">Speed
        <select className="!w-24" defaultValue="1" onChange={(e) => { video.current!.playbackRate = +e.target.value; }}>
          {['0.75', '1', '1.25', '1.5', '2'].map((s) => <option key={s} value={s}>{s}×</option>)}</select></label>
    </> : data.mime.startsWith('text/html') ? <Lesson m={m} url={data.url} />
      : data.mime.startsWith('image/') ? <img src={data.url} alt={m.title} />
      : data.mime === 'application/pdf' ? <><iframe title={m.title} src={data.url} className="h-[70vh] w-full" /><a className="underline" href={data.url} target="_blank">Open PDF in a new tab</a></>
      : <p>This file type opens in an app on your device.</p>)}
    {student && data && !data.mime.startsWith('video/') && <button className="btn justify-self-start"
      onClick={() => api(`/materials/${m.id}/progress`, 'POST', { seconds: 0, completed: true }).then(() => toast('Marked as completed'))}>Mark as completed</button>}
    {data && (data.downloadable || !/^(video|image|text\/html)|pdf/.test(data.mime)) && <a className="btn2 justify-self-start" href={`${data.url}&download=1`} download>Download</a>}
  </div>;
}

export function TestMaker({ batch, test, done }: { batch: number; test?: any; done: () => void }) {
  const blank = () => ({ type: 'single', prompt: '', marks: 1, options: '', answer: '' });
  const [qs, setQs] = useState<any[]>(test ? test.questions.map((q: any) => ({ type: q.type, prompt: q.prompt, marks: q.marks,
    options: (q.options || []).join('\n'), answer: (q.answer || []).map((n: number) => n + 1).join(',') })) : [blank()]);
  const set = (i: number, k: string, v: any) => setQs(qs.map((q, j) => (j === i ? { ...q, [k]: v } : q)));
  return <div className="card"><h2 className="mb-3">{test ? `Edit ${test.title}` : 'Create a test'}</h2>
    <Form submit={test ? 'Save test' : 'Create test'} onSubmit={async (v) => {
      await api(test ? `/tests/${test.id}` : `/batches/${batch}/tests`, test ? 'PUT' : 'POST', {
        series: v.series, starts_at: v.starts_at ? new Date(v.starts_at).toISOString() : null, ends_at: v.ends_at ? new Date(v.ends_at).toISOString() : null,
        title: v.title, duration_min: +v.duration, negative: +v.negative, max_attempts: +v.attempts,
        questions: qs.map((q) => ({ type: q.type, prompt: q.prompt, marks: +q.marks,
          options: q.options.split('\n').map((s) => s.trim()).filter(Boolean),
          answer: q.answer.split(',').filter((s) => s.trim()).map((s) => Number(s) - 1) })),
      });
      setQs([blank()]); done();
    }}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Test title" name="title" defaultValue={test?.title} />
        <Field label="Test series (optional)" name="series" required={false} defaultValue={test?.series} />
        <Field label="Opens (optional)" name="starts_at" type="datetime-local" required={false} defaultValue={local(test?.starts_at)} />
        <Field label="Closes (optional)" name="ends_at" type="datetime-local" required={false} defaultValue={local(test?.ends_at)} /></div>
      <div className="grid gap-3 sm:grid-cols-3"><Field label="Minutes" name="duration" type="number" min={1} defaultValue={test?.duration_min ?? 30} />
        <Field label="Negative marks per wrong answer" name="negative" type="number" step="0.25" min={0} defaultValue={test?.negative ?? 0} />
        <Field label="Attempts allowed" name="attempts" type="number" min={1} defaultValue={test?.max_attempts ?? 1} /></div>
      {qs.map((q, i) => <fieldset key={i} className="grid gap-2 rounded-xl border border-line p-3">
        <legend className="px-1 font-semibold">Question {i + 1}</legend>
        <select aria-label="Type" value={q.type} onChange={(e) => set(i, 'type', e.target.value)}>
          <option value="single">Multiple choice</option><option value="multiple">Multiple select</option>
          <option value="boolean">True / False</option><option value="descriptive">Descriptive</option></select>
        <textarea aria-label="Question" placeholder="Question" required value={q.prompt} onChange={(e) => set(i, 'prompt', e.target.value)} />
        {['single', 'multiple'].includes(q.type) && <textarea aria-label="Options" placeholder="Options, one per line" rows={4} value={q.options} onChange={(e) => set(i, 'options', e.target.value)} />}
        {q.type !== 'descriptive' && <input aria-label="Correct answer" placeholder={q.type === 'boolean' ? 'Correct: 1 for True, 2 for False' : q.type === 'multiple' ? 'Correct option numbers, e.g. 1,3' : 'Correct option number, e.g. 2'} value={q.answer} onChange={(e) => set(i, 'answer', e.target.value)} />}
        <input aria-label="Marks" type="number" min={0.5} step="0.5" value={q.marks} onChange={(e) => set(i, 'marks', e.target.value)} />
      </fieldset>)}
      <button type="button" className="btn2" onClick={() => setQs([...qs, blank()])}>Add question</button>
    </Form></div>;
}

function Exam({ test, done }: { test: any; done: () => void }) {
  const [s, setS] = useState<any>(null), [answers, setAnswers] = useState<any>({}), [review, setReview] = useState<number[]>([]);
  const [i, setI] = useState(0), [left, setLeft] = useState(0), [error, setError] = useState(''), [result, setResult] = useState<any>(null);
  const latest = useRef<any>({}), sending = useRef(false);
  useEffect(() => { api(`/tests/${test.id}/start`, 'POST', {}).then((d) => {
    setS(d); setAnswers(d.answers); latest.current = d.answers; setLeft(d.seconds_left);
  }, (e) => setError(e.message)); }, [test.id]);
  async function submit() {
    if (sending.current) return;
    sending.current = true;
    try { setResult(await api(`/attempts/${s.attempt_id}/submit`, 'POST', { answers: latest.current })); }
    catch (e: any) { setError(e.message); sending.current = false; }
  }
  useEffect(() => {
    if (!s || result) return;
    const end = Date.now() + s.seconds_left * 1000;
    const t = setInterval(() => { const n = Math.max(0, Math.round((end - Date.now()) / 1000)); setLeft(n); if (!n) submit(); }, 1000);
    return () => clearInterval(t);
  }, [s, result]);
  function answer(v: any) {
    const next = { ...answers, [i]: v };
    setAnswers(next); latest.current = next;
    api(`/attempts/${s.attempt_id}`, 'PUT', { answers: next }).then(() => setError(''), (e) => setError('Not saved: ' + e.message));
  }
  if (result) return <div className="card"><h2>Submitted</h2><p>Score: <b>{result.score}</b>{result.pending && ' (written answers still to be marked)'}</p><button className="btn mt-3" onClick={done}>Back</button></div>;
  if (!s) return <div className="card"><Note error={error} /><button className="btn2 mt-2" onClick={done}>Back</button></div>;
  const q = s.questions[i], a = answers[i];
  return <div className="card grid gap-4">
    <div className="flex justify-between"><h2>{s.title}</h2><b aria-label="Time left" className="text-coral-dark">{Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}</b></div>
    <div className="flex flex-wrap gap-2">{s.questions.map((_: any, n: number) => <button key={n} onClick={() => setI(n)}
      className={`h-9 w-9 rounded-lg border ${n === i ? 'border-ink border-2' : 'border-line'} ${review.includes(n) ? 'bg-peach' : answers[n]?.length ? 'bg-coral' : 'bg-white'}`}>{n + 1}</button>)}</div>
    <p className="font-semibold">{q.prompt} <span className="text-muted">({q.marks} marks)</span></p>
    {q.type === 'descriptive' ? <textarea rows={6} aria-label="Your answer" key={i} value={a || ''} onChange={(e) => answer(e.target.value)} />
      : q.options.map((o: string, n: number) => <label key={n} className="flex gap-2 rounded-lg border border-line p-3">
        <input type={q.type === 'multiple' ? 'checkbox' : 'radio'} name={`q${i}`} checked={!!a?.includes(n)}
          onChange={(e) => answer(q.type !== 'multiple' ? [n] : e.target.checked ? [...(a || []), n] : a.filter((x: number) => x !== n))} />{o}</label>)}
    <div className="flex flex-wrap gap-2">
      <button className="btn2" disabled={!i} onClick={() => setI(i - 1)}>Previous</button>
      <button className="btn2" disabled={i === s.questions.length - 1} onClick={() => setI(i + 1)}>Next</button>
      <button className="btn2" onClick={() => setReview(review.includes(i) ? review.filter((x) => x !== i) : [...review, i])}>{review.includes(i) ? 'Unmark' : 'Mark for review'}</button>
      <button className="btn" onClick={() => confirm('Submit the test?') && submit()}>Submit</button>
    </div><Note error={error} /></div>;
}
export function Results({ test, close }: { test: any; close: () => void }) {
  const { data, error, load } = useData(`/tests/${test.id}/results`);
  return <div className="card grid gap-4"><div className="flex justify-between"><h2>Results: {test.title}</h2><button className="btn2" onClick={close}>Close</button></div>
    <Note error={error} />
    {data && !data.attempts.length && <p className="text-muted">No submissions yet.</p>}
    {data?.attempts.map((a: any) => <div key={a.id} className="rounded-xl border border-line p-3">
      <p><b>{a.name}</b> · attempt {a.number} · score {a.score}{a.pending && ' (needs marking)'}</p>
      {data.questions.map((q: any, i: number) => q.type === 'descriptive' && a.answers[i] && <div key={i} className="mt-2">
        <p className="text-sm font-semibold">{q.prompt}</p><p className="whitespace-pre-wrap">{a.answers[i]}</p>
        <Form className="mt-2 flex flex-wrap items-center gap-2" submit="Save marks" onSubmit={async (v) => {
          await api(`/attempts/${a.id}/grade`, 'POST', { awarded: { [i]: +v.marks } }); load();
        }}><input aria-label="Marks" className="!w-28" name="marks" type="number" step="0.5" min={0} max={q.marks} defaultValue={a.awarded[i]} required /><span>of {q.marks}</span></Form>
      </div>)}
    </div>)}
  </div>;
}

export function Batch({ id, user }: { id: number; user: any }) {
  const { data, error, load } = useData(`/batches/${id}`);
  const [tab, setTab] = useState('Materials'), [open, setOpen] = useState<any>(null), [exam, setExam] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const staff = user.role !== 'student';
  if (!data) return <Note error={error} />;
  const act = (p: Promise<any>) => p.then(() => { setMsg(''); load(); }, (e) => setMsg(e.message));
  if (exam && !staff) return <Exam test={exam} done={() => { setExam(null); load(); }} />;
  return <div className="grid gap-4">
    <h1>{data.batch.title} <span className="text-base font-normal text-muted">{data.batch.name}</span></h1>
    <div className="flex flex-wrap gap-2">{['Materials', 'Tests', 'Announcements', ...(staff ? ['Students'] : [])].map((t) =>
      <button key={t} className={tab === t ? 'btn' : 'btn2'} onClick={() => { setTab(t); setOpen(null); setExam(null); }}>{t}</button>)}</div>
    <Note error={msg} />
    {tab === 'Materials' && <>
      {staff && <Uploader batch={id} done={load} />}
      {open && <Viewer key={open.id} m={open} student={!staff} close={() => { setOpen(null); load(); }} />}
      <Table head={['Subject', 'Chapter', 'Title', 'Actions']} rows={data.materials.map((m: any) => [m.subject, m.chapter,
        <>{m.title}{m.completed && <span className="ml-2 text-good">✓ Completed</span>}</>,
        <div className="flex flex-wrap gap-2">
          <button className="btn2" onClick={() => setOpen(m)}>Open</button>
          {(user.role === 'admin' || m.uploader_id === user.id) && <>
            <button className="btn2" onClick={() => act(api(`/materials/${m.id}`, 'PATCH', { published: !m.published }))}>{m.published ? 'Unpublish' : 'Publish'}</button>
            <button className="btn2" onClick={() => act(api(`/materials/${m.id}`, 'PATCH', { downloadable: !m.downloadable }))}>{m.downloadable ? 'Block download' : 'Allow download'}</button>
            <button className="btn2 text-bad" onClick={() => confirm('Delete this file?') && act(api(`/materials/${m.id}`, 'DELETE'))}>Delete</button></>}
        </div>])} />
    </>}
    {tab === 'Tests' && <>
      {staff && <TestMaker batch={id} done={load} />}
      {exam && staff && <Results test={exam} close={() => setExam(null)} />}
      <Table head={['Test', 'Minutes', staff ? '' : 'Best score', '']} rows={data.tests.map((t: any) => [t.title, t.duration_min,
        staff ? '' : t.best == null ? '—' : `${t.best}${t.pending ? ' (marking pending)' : ''}`,
        <button className="btn2" onClick={() => setExam(t)}>{staff ? 'View results' : t.used >= t.max_attempts ? 'No attempts left' : 'Start / resume'}</button>])} />
    </>}
    {tab === 'Announcements' && <>
      {staff && <div className="card"><Form submit="Post" onSubmit={async (v) => { await api(`/batches/${id}/announcements`, 'POST', v); load(); }}>
        <textarea name="body" aria-label="Announcement" required /></Form></div>}
      {data.announcements.map((a: any) => <div key={a.id} className="card"><p>{a.body}</p><p className="text-sm text-muted">{a.name} · {new Date(a.created_at).toLocaleString('en-IN')}</p></div>)}
      {!data.announcements.length && <p className="text-muted">No announcements yet.</p>}
    </>}
    {tab === 'Students' && <Table head={['Name', 'Email']} rows={data.students.map((s: any) => [s.name, s.email])} />}
  </div>;
}
