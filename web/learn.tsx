import { useState } from 'react';
import { api, useData, Note, Form, Field, Table } from './ui';
import { BatchSelect, when } from './live';

export function Home({ user }: any) {
  const { data, error } = useData('/overview'), batches = useData('/batches'), classes = useData('/classes');
  const list = (title: string, items: any[] | undefined, row: (x: any) => any) => <div className="card"><h2>{title}</h2>
    {items?.length ? <ul className="mt-2">{items.map((x, i) => <li key={i} className="border-t border-line py-2">{row(x)}</li>)}</ul> : <p className="mt-2 text-muted">Nothing yet.</p>}</div>;
  return <div className="grid gap-4"><h1>Welcome, {user.name}</h1><Note error={error} />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{data && Object.entries(data.cards).map(([k, v]: any) =>
      <div key={k} className="card"><p className="text-sm text-muted">{k}</p><p className="text-2xl font-bold">{v}</p></div>)}</div>
    {data?.courses?.length > 0 && <div className="card grid gap-3"><h2>My progress</h2>{data.courses.map((c: any) => <label key={c.batch_id} className="grid gap-1 text-sm">
      {c.title}: {c.done} of {c.total} completed<progress className="h-2 w-full accent-coral" value={c.done} max={c.total || 1} /></label>)}</div>}
    <h2>My batches</h2>
    <div className="grid gap-4 sm:grid-cols-2">{batches.data?.map((b: any) =>
      <a key={b.id} href={`#/batch/${b.id}`} className="card hover:bg-peach"><p className="text-sm text-coral-dark">{b.board} · Class {b.class_level}</p><h3 className="font-bold">{b.title}</h3><p className="text-muted">{b.name}</p></a>)}</div>
    {batches.data && !batches.data.length && <p className="text-muted">No batches yet. <a className="underline" href="#/">Browse courses</a></p>}
    <div className="grid gap-4 lg:grid-cols-2">
      {list('Upcoming classes', classes.data?.classes.filter((c: any) => ['live', 'scheduled'].includes(c.status)).slice(0, 5),
        (c) => <a className="underline" href="#/classes">{c.title} · {c.status === 'live' ? 'Live now' : when(c.starts_at)}</a>)}
      {user.role === 'student' && list('Recently added', data?.recent, (m) => <a className="underline" href={`#/batch/${m.batch_id}`}>{m.title} ({m.subject})</a>)}
      {user.role === 'admin' && <>{list('Recent payments', data?.payments, (p) => `${p.name} · ₹${p.amount} · ${when(p.created_at)}`)}
        {list('New registrations', data?.registrations, (r) => `${r.name} · ${r.email}`)}</>}
    </div></div>;
}

export function Assignments({ user }: any) {
  const { data, error, load } = useData('/assignments'), batches = useData('/batches');
  const [open, setOpen] = useState<any>(null), [msg, setMsg] = useState('');
  const staff = user.role !== 'student';
  const act = (p: Promise<any>) => p.then(() => { setMsg(''); load(); }, (e) => setMsg(e.message));
  return <div className="grid gap-4"><h1>Assignments</h1><Note error={error || msg} />
    {staff && <div className="card"><h2 className="mb-2">New assignment</h2><Form submit="Create" onSubmit={async (v) => {
      await api('/assignments', 'POST', { ...v, due_at: new Date(v.due_at).toISOString(), max_marks: +v.max_marks }); load(); }}>
      <div className="grid gap-3 sm:grid-cols-2"><BatchSelect list={batches.data} /><Field label="Title" name="title" />
        <Field label="Due" name="due_at" type="datetime-local" /><Field label="Total marks" name="max_marks" type="number" min={1} defaultValue={10} /></div>
      <label className="grid gap-1 text-sm font-medium">Instructions<textarea name="instructions" rows={3} /></label></Form></div>}
    {data?.map((a: any) => <div key={a.id} className="card grid gap-2">
      <h2>{a.title}</h2><p className="text-sm text-muted">{a.course} · due {when(a.due_at)} · {a.max_marks} marks</p>
      <p className="whitespace-pre-wrap">{a.instructions}</p>
      {staff ? <div className="flex gap-2"><button className="btn2" onClick={() => setOpen(open === a.id ? null : a.id)}>Submissions ({a.submissions})</button>
        <button className="btn2 text-bad" onClick={() => confirm('Delete this assignment and all submitted work?') && act(api(`/assignments/${a.id}`, 'DELETE'))}>Delete</button></div>
        : <>
          {a.submission_id && <p>Submitted: <a className="underline" href={`/api/submissions/${a.submission_id}/file`}>{a.filename}</a></p>}
          {a.marks != null ? <p className="font-semibold text-good">Marks: {a.marks} of {a.max_marks}. {a.feedback}</p>
            : new Date(a.due_at) < new Date() ? <p className="text-muted">The due date has passed.</p>
            : <label className="grid gap-1 text-sm font-medium">{a.submission_id ? 'Replace your file' : 'Upload your work'} (PDF, Office or photo, up to 20 MB)
              <input type="file" onChange={(e) => { const f = e.target.files?.[0]; if (f) act(api(`/assignments/${a.id}/submission?filename=${encodeURIComponent(f.name)}`, 'PUT', f)); }} /></label>}
        </>}
      {staff && open === a.id && <Marking assignment={a} />}
    </div>)}
    {data && !data.length && <p className="text-muted">No assignments yet.</p>}
  </div>;
}
function Marking({ assignment }: any) {
  const { data, load } = useData(`/assignments/${assignment.id}/submissions`);
  return <div className="grid gap-2">{data?.map((s: any) => <div key={s.id} className="rounded-xl border border-line p-3">
    <p><b>{s.name}</b> · <a className="underline" href={`/api/submissions/${s.id}/file`}>{s.filename}</a> · {when(s.submitted_at)}</p>
    <Form className="mt-2 flex flex-wrap items-center gap-2" submit="Save" onSubmit={async (v) => { await api(`/submissions/${s.id}`, 'PATCH', { marks: +v.marks, feedback: v.feedback }); load(); }}>
      <input className="!w-24" name="marks" aria-label="Marks" type="number" step="0.5" min={0} max={assignment.max_marks} defaultValue={s.marks ?? ''} required />
      <input className="!w-64" name="feedback" aria-label="Feedback" placeholder="Feedback" defaultValue={s.feedback} /></Form>
  </div>)}{data && !data.length && <p className="text-muted">Nothing submitted yet.</p>}</div>;
}

export function MyResults() {
  const { data, error } = useData('/results/mine'), [open, setOpen] = useState<number | null>(null);
  return <div className="grid gap-4"><h1>My results</h1><Note error={error} />
    {open && <Review key={open} id={open} close={() => setOpen(null)} />}
    <Table head={['Test', 'Attempt', 'Score', 'Date', '']} rows={(data || []).map((a: any) => [a.title, a.number, `${a.score}${a.pending ? ' (marking pending)' : ''}`, when(a.submitted_at),
      <button className="btn2" onClick={() => setOpen(a.id)}>Review</button>])} /></div>;
}
function Review({ id, close }: any) {
  const { data, error } = useData(`/attempts/${id}/review`);
  const names = (q: any, v: any) => v == null ? 'Not answered' : typeof v === 'string' ? v : v.map((n: number) => q.options[n]).join(', ');
  return <div className="card grid gap-3"><div className="flex justify-between gap-2"><h2>{data?.title}</h2><button className="btn2" onClick={close}>Close</button></div>
    <Note error={error} />
    {data && <><p><b>{data.score}</b> out of {data.total}</p>
      {!data.reveal && <p className="text-muted">Correct answers appear after your last attempt or when the test closes.</p>}
      {data.questions.map((q: any, i: number) => <div key={i} className="border-t border-line pt-2"><p className="font-semibold">{i + 1}. {q.prompt}</p>
        <p>Your answer: {names(q, q.given)}</p>
        {q.answer && <p className={q.got > 0 ? 'text-good' : 'text-bad'}>Correct: {names(q, q.answer)} · marks {q.got}</p>}
        {q.type === 'descriptive' && <p className="text-muted">Marks: {q.awarded ?? 'not marked yet'} of {q.marks}</p>}</div>)}</>}
  </div>;
}

export function Chapters() {
  const { data, error, load } = useData('/chapters'), site = useData('/settings').data;
  return <div className="grid gap-4"><h1>Subjects and chapters</h1><Note error={error} />
    <p className="text-muted">Chapters listed here are suggested when teachers upload. Edit the subject list under Website settings.</p>
    <div className="card max-w-md"><Form submit="Add chapter" onSubmit={async (v) => { await api('/admin/chapters', 'POST', v); load(); }}>
      <label className="grid gap-1 text-sm font-medium">Subject<select name="subject">{site?.subjects.split(',').map((s: string) => <option key={s}>{s.trim()}</option>)}</select></label>
      <Field label="Chapter name" name="name" /></Form></div>
    <Table head={['Subject', 'Chapter', '']} rows={(data || []).map((c: any) => [c.subject, c.name,
      <button className="btn2 text-bad" onClick={() => api(`/admin/chapters/${c.id}`, 'DELETE').then(load)}>Delete</button>])} />
  </div>;
}
