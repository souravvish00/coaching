import { useState } from 'react';
import { api, useData, Note, Form, Field, Table, toast } from './ui';
import { Viewer, TestMaker, Results } from './batch';
import { BatchSelect, when } from './live';
import { StudentProfile } from './shop';

const useAct = (load: () => void) => {
  const [msg, setMsg] = useState('');
  return { msg, act: (p: Promise<any>) => p.then(() => { setMsg(''); toast('Done'); load(); }, (e) => setMsg(e.message)) };
};
const Danger = ({ q, onYes, children }: any) => <button className="btn2 text-bad" onClick={() => confirm(q) && onYes()}>{children}</button>;

export function People({ role }: { role: 'teacher' | 'student' }) {
  const { data, error, load } = useData('/admin/users'), { msg, act } = useAct(load);
  const [edit, setEdit] = useState<any>(null), [report, setReport] = useState<string[]>([]), [q, setQ] = useState(''), [view, setView] = useState(0), [state, setState] = useState('');
  const list = (data || []).filter((u: any) => u.role === role && (!state || String(u.active) === state) && `${u.name} ${u.email} ${u.phone}`.toLowerCase().includes(q.toLowerCase()));
  const title = role === 'teacher' ? 'Teachers' : 'Students';
  return <div className="grid gap-4"><h1>{title}</h1><Note error={error || msg} />
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card"><h2 className="mb-2">{edit ? `Edit ${edit.name}` : `Add ${role}`}</h2>
        <Form key={edit?.id || 'new'} submit={edit ? 'Save' : 'Create'} onSubmit={async (v) => {
          await api(edit ? `/admin/users/${edit.id}` : '/admin/users', edit ? 'PUT' : 'POST', { ...v, role }); setEdit(null); load(); }}>
          <Field label="Name" name="name" defaultValue={edit?.name} /><Field label="Email" name="email" type="email" defaultValue={edit?.email} />
          <Field label="Mobile" name="phone" required={false} defaultValue={edit?.phone || ''} />
          {!edit && <Field label="Temporary password" name="password" minLength={8} />}
        </Form>{edit && <button className="btn2 mt-2" onClick={() => setEdit(null)}>Cancel editing</button>}</div>
      {role === 'student' && <div className="card grid content-start gap-3"><h2>Import and export</h2><Form submit="Import" onSubmit={async (v) => {
        const r = await api('/admin/users/import', 'POST', v); setReport([`${r.created} created`, ...r.errors]); load(); }}>
        <textarea name="csv" aria-label="CSV rows" rows={6} placeholder="name,email,phone,password" required /></Form>
        {report.map((m) => <p key={m} className="text-sm">{m}</p>)}
        <a className="btn2 text-center" href="/api/admin/export/students.csv">Download student list (CSV)</a></div>}
    </div>
    <input aria-label={`Search ${title}`} placeholder="Search by name, email or mobile" value={q} onChange={(e) => setQ(e.target.value)} />
    <select aria-label="Account status" value={state} onChange={(e) => setState(e.target.value)}><option value="">All accounts</option><option value="true">Active</option><option value="false">Deactivated</option></select>
    {view > 0 && <StudentProfile key={view} id={view} close={() => setView(0)} />}
    <Table head={['Reg. no.', 'Name', 'Email', 'Mobile', 'Status', 'Actions']} rows={data && list.map((u: any) => [u.id, u.name, u.email, u.phone || '—', u.active ? 'Active' : 'Deactivated',
      <div className="flex flex-wrap gap-2">{role === 'student' && <button className="btn2" onClick={() => { setView(u.id); scrollTo(0, 0); }}>View</button>}<button className="btn2" onClick={() => setEdit(u)}>Edit</button>
        <button className="btn2" onClick={() => act(api(`/admin/users/${u.id}`, 'PATCH', { active: !u.active }))}>{u.active ? 'Deactivate' : 'Activate'}</button>
        <button className="btn2" onClick={() => { const p = prompt(`New password for ${u.name} (8+ characters)`); if (p) act(api(`/admin/users/${u.id}`, 'PATCH', { password: p })); }}>Reset password</button></div>])} />
  </div>;
}

export function Courses() {
  const { data, error, load } = useData('/admin/courses'), { msg, act } = useAct(load), site = useData('/settings');
  const [edit, setEdit] = useState<any>(null);
  const choose = (name: string, label: string, list: string) => {
    const options = [...new Set([...(site.data?.[list] || '').split(',').map((s: string) => s.trim()).filter(Boolean), ...(edit ? [edit[name]] : [])])] as string[];
    return <label className="grid gap-1 text-sm font-medium">{label}<select name={name} defaultValue={edit?.[name]} key={options.join()}>{options.map((o) => <option key={o}>{o}</option>)}</select></label>;
  };
  return <div className="grid gap-4"><h1>Courses</h1><Note error={error || msg} />
    <div className="card"><h2 className="mb-2">{edit ? `Edit ${edit.title}` : 'New course'}</h2>
      <Form key={edit?.id || 'new'} submit={edit ? 'Save course' : 'Create course'} onSubmit={async (v) => {
        const saved = await api(edit ? `/admin/courses/${edit.id}` : '/admin/courses', edit ? 'PUT' : 'POST', { ...v, price: +v.price,
          offer_price: v.offer_price === '' ? '' : +v.offer_price, validity_days: +v.validity_days });
        await api(`/admin/courses/${edit?.id || saved.id}/details`, 'PATCH', { category: v.category, subjects: v.subjects, duration: v.duration, start_date: v.start_date,
          end_date: v.end_date, eligibility: v.eligibility, prerequisites: v.prerequisites, enrol_limit: v.enrol_limit, enrol_open: v.enrol_open === 'on' });
        setEdit(null); load(); }}>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Title" name="title" defaultValue={edit?.title} />{choose('board', 'Board', 'boards')}{choose('class_level', 'Class', 'classes')}
          <Field label="Original price (₹)" name="price" type="number" min={0} defaultValue={edit?.price} />
          <Field label="Selling price (₹, optional)" name="offer_price" type="number" min={0} required={false} defaultValue={edit?.offer_price ?? ''} />
          <label className="grid gap-1 text-sm font-medium">Or set discount %<input type="number" min={0} max={100} onChange={(e) => {
            const f = e.target.form!, price = +(f.elements.namedItem('price') as HTMLInputElement).value;
            (f.elements.namedItem('offer_price') as HTMLInputElement).value = e.target.value ? String(Math.round(price * (100 - +e.target.value) / 100)) : ''; }} /></label>
          {choose('category', 'Category', 'categories')}
          <Field label="Subjects" name="subjects" required={false} defaultValue={edit?.subjects} />
          <Field label="Duration (e.g. 6 months)" name="duration" required={false} defaultValue={edit?.duration} />
          <Field label="Start date" name="start_date" type="date" required={false} defaultValue={edit?.start_date || ''} />
          <Field label="End date (enrolment closes after it)" name="end_date" type="date" required={false} defaultValue={edit?.end_date || ''} />
          <Field label="Seat limit (optional)" name="enrol_limit" type="number" min={1} required={false} defaultValue={edit?.enrol_limit ?? ''} />
          <Field label="Eligibility" name="eligibility" required={false} defaultValue={edit?.eligibility} />
          <Field label="Prerequisites" name="prerequisites" required={false} defaultValue={edit?.prerequisites} />
          <Field label="Validity (days)" name="validity_days" type="number" min={1} defaultValue={edit?.validity_days ?? 365} /></div>
        <Field label="Description" name="description" required={false} defaultValue={edit?.description} />
        <label className="flex gap-2 text-sm"><input type="checkbox" name="enrol_open" defaultChecked={edit ? edit.enrol_open : true} /> Open for enrolment</label>
        {edit && <><label className="grid gap-1 text-sm font-medium">Syllabus<textarea name="syllabus" rows={4} defaultValue={edit.syllabus} /></label>
          <label className="flex gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={edit.archived} /> Archived (hidden from the website)</label></>}
      </Form>{edit && <><label className="mt-3 grid gap-1 text-sm font-medium">Course image (PNG, JPG or WebP, up to 2 MB)
        <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0];
          if (f) act(api(`/admin/courses/${edit.id}/thumbnail?filename=${encodeURIComponent(f.name)}`, 'PUT', f)); }} /></label>
        <label className="mt-3 grid gap-1 text-sm font-medium">Course banner, shown on the course page (up to 4 MB)
          <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const f = e.target.files?.[0];
            if (f) act(api(`/admin/courses/${edit.id}/banner?filename=${encodeURIComponent(f.name)}`, 'PUT', f)); }} /></label>
        <button className="btn2 mt-2" onClick={() => setEdit(null)}>Cancel editing</button></>}</div>
    <Table head={['Course', 'Board', 'Class', 'Price', 'Status', 'Actions']} rows={data?.map((c: any) => [c.title, c.board, c.class_level, `₹${c.final_price}${c.discount ? ` (${c.discount}% off)` : ''}`,
      c.archived ? 'Archived' : c.published ? 'Published' : 'Draft',
      <div className="flex flex-wrap gap-2"><button className="btn2" onClick={() => setEdit(c)}>Edit</button>
        {c.batch_id && <><a className="btn" href={`#/batch/${c.batch_id}`}>Upload video, PDF, PPT</a><a className="btn2" href="#/classes">Go live</a></>}
        {!c.archived && <button className="btn2" onClick={() => act(api(`/admin/courses/${c.id}`, 'PATCH', { published: !c.published }))}>{c.published ? 'Unpublish' : 'Publish'}</button>}
        <Danger q="Delete this course? A course with students, content or payments cannot be deleted; archive it instead." onYes={() => act(api(`/admin/courses/${c.id}`, 'DELETE'))}>Delete</Danger></div>])} />
  </div>;
}

export function BatchesAdmin() {
  const { data, error, load } = useData('/admin/batches'), { msg, act } = useAct(load), courses = useData('/admin/courses');
  const [open, setOpen] = useState<any>(null);
  return <div className="grid gap-4"><h1>Batches</h1><Note error={error || msg} />
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card"><h2 className="mb-2">New batch</h2><Form submit="Create batch" onSubmit={async (v) => { await api('/admin/batches', 'POST', v); load(); }}>
        <label className="grid gap-1 text-sm font-medium">Course<select name="course_id" required>{courses.data?.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
        <Field label="Batch name" name="name" /></Form></div>
      <div className="card"><h2 className="mb-2">Assign teacher or enrol student</h2><Form submit="Assign" onSubmit={async (v) => { await api(`/admin/batches/${v.batch_id}/members`, 'POST', v); load(); setOpen(null); }}>
        <BatchSelect list={data} /><Field label="Their email" name="email" type="email" /></Form></div>
    </div>
    <Table head={['Course', 'Batch', 'Teachers', 'Students', 'Actions']} rows={data?.map((b: any) => [b.title, b.name, b.teachers || '—', b.students,
      <div className="flex flex-wrap gap-2"><a className="btn2" href={`#/batch/${b.id}`}>Open</a>
        <button className="btn2" onClick={() => setOpen(b)}>Members</button>
        <button className="btn2" onClick={() => { const name = prompt('Batch name', b.name); if (name) act(api(`/admin/batches/${b.id}`, 'PATCH', { name })); }}>Rename</button>
        <Danger q="Delete this batch? Only empty batches can be deleted." onYes={() => act(api(`/admin/batches/${b.id}`, 'DELETE'))}>Delete</Danger></div>])} />
    {open && <Members key={open.id} batch={open} changed={load} close={() => setOpen(null)} />}
  </div>;
}
function Members({ batch, changed, close }: any) {
  const { data, load } = useData(`/batches/${batch.id}`);
  const list = [...(data?.teachers || []), ...(data?.students || [])];
  return <div className="card grid gap-2"><div className="flex justify-between"><h2>Members of {batch.name}</h2><button className="btn2" onClick={close}>Close</button></div>
    {list.map((u: any) => <div key={u.id} className="flex items-center justify-between gap-2 border-t border-line pt-2"><span>{u.name} <span className="text-muted">{u.role === 'teacher' ? '(teacher)' : ''}</span></span>
      <Danger q={`Remove ${u.name} from this batch?`} onYes={() => api(`/admin/batches/${batch.id}/members/${u.id}`, 'DELETE').then(() => { load(); changed(); close(); })}>Remove</Danger></div>)}
  </div>;
}

/** Content library; with videos=true it is the recording library. */
export function Library({ user, videos }: { user: any; videos?: boolean }) {
  const { data, error, load } = useData('/library'), { msg, act } = useAct(load), [open, setOpen] = useState<any>(null), [q, setQ] = useState('');
  const list = (data || []).filter((m: any) => (!videos || m.mime.startsWith('video/')) && `${m.title} ${m.course} ${m.subject} ${m.chapter}`.toLowerCase().includes(q.toLowerCase()));
  return <div className="grid gap-4"><h1>{videos ? 'Recordings' : 'Content library'}</h1><Note error={error || msg} />
    <p className="text-muted">To upload, open a batch from the overview and use the Materials tab.</p>
    <input aria-label="Search" placeholder="Search title, course, subject or chapter" value={q} onChange={(e) => setQ(e.target.value)} />
    {open && <Viewer key={open.id} m={open} student={false} close={() => setOpen(null)} />}
    <Table head={['Title', 'Course', 'Subject / chapter', 'Uploaded by', 'Actions']} rows={list.map((m: any) => [m.title, m.course, `${m.subject} / ${m.chapter}`, `${m.uploader}, ${when(m.created_at)}`,
      <div className="flex flex-wrap gap-2"><button className="btn2" onClick={() => setOpen(m)}>Preview</button>
        {(user.role === 'admin' || m.uploader_id === user.id) && <>
          <button className="btn2" onClick={() => act(api(`/materials/${m.id}`, 'PATCH', { published: !m.published }))}>{m.published ? 'Unpublish' : 'Publish'}</button>
          <Danger q="Delete this file?" onYes={() => act(api(`/materials/${m.id}`, 'DELETE'))}>Delete</Danger></>}</div>])} />
  </div>;
}

export function TestSeries() {
  const { data, error, load } = useData('/tests'), { msg, act } = useAct(load), batches = useData('/batches');
  const [batch, setBatch] = useState(0), [edit, setEdit] = useState<any>(null), [results, setResults] = useState<any>(null);
  const chosen = batch || batches.data?.[0]?.id;
  return <div className="grid gap-4"><h1>Test series and results</h1><Note error={error || msg} />
    {!edit && <label className="grid gap-1 text-sm font-medium">New test for batch<select value={chosen || ''} onChange={(e) => setBatch(+e.target.value)}>
      {batches.data?.map((b: any) => <option key={b.id} value={b.id}>{b.title} · {b.name}</option>)}</select></label>}
    {edit ? <><TestMaker key={edit.id} batch={edit.batch_id} test={edit} done={() => { setEdit(null); load(); }} /><button className="btn2" onClick={() => setEdit(null)}>Cancel editing</button></>
      : chosen && <TestMaker key={chosen} batch={chosen} done={load} />}
    {results && <Results key={results.id} test={results} close={() => setResults(null)} />}
    <Table head={['Series', 'Test', 'Batch', 'Window', 'Submissions', 'Actions']} rows={data?.map((t: any) => [t.series || '—', t.title, `${t.course} · ${t.batch}`,
      t.starts_at || t.ends_at ? `${t.starts_at ? when(t.starts_at) : 'now'} – ${t.ends_at ? when(t.ends_at) : 'open'}` : 'Always', t.submissions,
      <div className="flex flex-wrap gap-2"><button className="btn2" onClick={() => setResults(t)}>Results</button>
        <button className="btn2" onClick={() => api(`/tests/${t.id}`).then(setEdit)}>Edit</button>
        <button className="btn2" onClick={() => act(api(`/tests/${t.id}`, 'PATCH', { published: !t.published }))}>{t.published ? 'Unpublish' : 'Publish'}</button>
        <Danger q="Delete this test?" onYes={() => act(api(`/tests/${t.id}`, 'DELETE'))}>Delete</Danger></div>])} />
  </div>;
}

export function SendNotice() {
  const batches = useData('/batches');
  return <div className="card max-w-lg"><h1 className="mb-3">Send a notification</h1><Form submit="Send" onSubmit={(v) => api('/admin/notify', 'POST', v)}>
    <label className="grid gap-1 text-sm font-medium">To<select name="batch_id"><option value="">All teachers and students</option>
      {batches.data?.map((b: any) => <option key={b.id} value={b.id}>Students of {b.title} · {b.name}</option>)}</select></label>
    <textarea name="body" aria-label="Message" rows={4} maxLength={500} required /></Form></div>;
}
export function Settings() {
  const { data } = useData('/settings');
  const field = (k: string, label: string, long?: boolean) => <label className="grid gap-1 text-sm font-medium">{label}
    {long ? <textarea name={k} rows={3} defaultValue={data[k]} /> : <input name={k} defaultValue={data[k]} />}</label>;
  return <div className="card max-w-2xl"><h1 className="mb-3">Website settings</h1>{data &&
    <Form submit="Save settings" onSubmit={async (v) => { await api('/admin/settings', 'PUT', v); location.reload(); }}>
      {field('site_name', 'Institute name')}{field('headline', 'Home page headline')}{field('subtitle', 'Home page subtitle')}
      {field('about', 'About us', true)}{field('faq', 'FAQ, one per line: Question | Answer', true)}
      {field('testimonials', 'Testimonials from real students, one per line: Name | What they said', true)}{field('contact', 'Contact details', true)}
      {field('boards', 'Boards (comma separated)')}{field('categories', 'Course categories (comma separated)')}
      {(['privacy', 'terms', 'refunds'] as const).map((k) => <label key={k} className="grid gap-1 text-sm font-medium">{{ privacy: 'Privacy policy', terms: 'Terms and conditions', refunds: 'Refund and cancellation policy' }[k]}
          <textarea name={k} rows={5} defaultValue={data?.[k]} /></label>)}{field('classes', 'Classes (comma separated)')}{field('subjects', 'Subjects (comma separated)')}
    </Form>}</div>;
}
