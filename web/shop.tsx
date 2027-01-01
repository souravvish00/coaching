import { useEffect, useState } from 'react';
import { api, useData, Note, Form, Field, Table, toast } from './ui';
import { when, local } from './live';

const useAct = (load: () => void) => {
  const [msg, setMsg] = useState('');
  return { msg, act: (p: Promise<any>) => p.then(() => { setMsg(''); toast('Done'); load(); }, (e) => setMsg(e.message)) };
};
const iso = (v: string) => (v ? new Date(v).toISOString() : null);
export const statusText = (p: any) => p.status === 'created' ? 'pending' : p.status === 'failed' && /cancel/i.test(p.note || '') ? 'cancelled'
  : p.status === 'review' ? 'needs review' : p.status === 'refund_pending' ? 'refund pending' : p.status;

export function Offers() {
  const { data, error, load } = useData('/admin/offers'), { msg, act } = useAct(load), courses = useData('/admin/courses');
  const [edit, setEdit] = useState<any>(null);
  return <div className="grid gap-4"><h1>Offers</h1><Note error={error || msg} />
    <p className="text-muted">A running offer lowers the price on the website at once. If a course also has a selling price, the student pays the lower of the two.</p>
    <div className="card"><h2 className="mb-2">{edit ? `Edit ${edit.name}` : 'New offer'}</h2>
      <Form key={edit?.id || 'new'} submit={edit ? 'Save offer' : 'Create offer'} onSubmit={async (v) => {
        await api(edit ? `/admin/offers/${edit.id}` : '/admin/offers', edit ? 'PUT' : 'POST', { ...v, percent: +v.percent, starts_at: iso(v.starts_at), ends_at: iso(v.ends_at) });
        setEdit(null); load(); }}>
        <div className="grid gap-3 sm:grid-cols-2"><Field label="Offer name" name="name" defaultValue={edit?.name} />
          <Field label="Discount %" name="percent" type="number" min={1} max={99} defaultValue={edit?.percent} />
          <label className="grid gap-1 text-sm font-medium">Applies to<select name="course_id" key={courses.data?.length} defaultValue={edit?.course_id || ''}>
            <option value="">All courses</option>{courses.data?.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
          <span /><Field label="Starts (optional)" name="starts_at" type="datetime-local" required={false} defaultValue={local(edit?.starts_at)} />
          <Field label="Ends (optional)" name="ends_at" type="datetime-local" required={false} defaultValue={local(edit?.ends_at)} /></div>
      </Form>{edit && <button className="btn2 mt-2" onClick={() => setEdit(null)}>Cancel editing</button>}</div>
    <Table head={['Offer', 'Discount', 'Course', 'Runs', 'State', 'Actions']} rows={data?.map((o: any) => [o.name, `${o.percent}%`, o.course || 'All courses',
      `${o.starts_at ? when(o.starts_at) : 'now'} – ${o.ends_at ? when(o.ends_at) : 'no end'}`, o.state,
      <div className="flex flex-wrap gap-2"><button className="btn2" onClick={() => setEdit(o)}>Edit</button>
        <button className="btn2" onClick={() => act(api(`/admin/offers/${o.id}`, 'PATCH', { active: !o.active }))}>{o.active ? 'Turn off' : 'Turn on'}</button>
        <button className="btn2 text-bad" onClick={() => confirm('Delete this offer?') && act(api(`/admin/offers/${o.id}`, 'DELETE'))}>Delete</button></div>])} />
  </div>;
}

export function Bundles() {
  const { data, error, load } = useData('/admin/bundles'), { msg, act } = useAct(load), courses = useData('/admin/courses');
  const [edit, setEdit] = useState<any>(null), [picked, setPicked] = useState<number[]>([]);
  const start = (b: any) => { setEdit(b); setPicked(b ? b.courses.map((c: any) => c.id) : []); };
  return <div className="grid gap-4"><h1>Course bundles</h1><Note error={error || msg} />
    <div className="card"><h2 className="mb-2">{edit ? `Edit ${edit.title}` : 'New bundle'}</h2>
      <Form key={edit?.id || 'new'} submit={edit ? 'Save bundle' : 'Create bundle'} onSubmit={async (v) => {
        await api(edit ? `/admin/bundles/${edit.id}` : '/admin/bundles', edit ? 'PUT' : 'POST', { ...v, price: +v.price, ends_at: iso(v.ends_at), course_ids: picked });
        start(null); load(); }}>
        <div className="grid gap-3 sm:grid-cols-3"><Field label="Title" name="title" defaultValue={edit?.title} />
          <Field label="Bundle price (₹)" name="price" type="number" min={1} defaultValue={edit?.price} />
          <Field label="Ends (optional)" name="ends_at" type="datetime-local" required={false} defaultValue={local(edit?.ends_at)} /></div>
        <Field label="Description" name="description" required={false} defaultValue={edit?.description} />
        <fieldset className="grid gap-1 sm:grid-cols-2"><legend className="text-sm font-medium">Courses (two or more)</legend>
          {courses.data?.filter((c: any) => !c.archived).map((c: any) => <label key={c.id} className="flex gap-2"><input type="checkbox" checked={picked.includes(c.id)}
            onChange={(e) => setPicked(e.target.checked ? [...picked, c.id] : picked.filter((x) => x !== c.id))} />{c.title} (₹{c.final_price})</label>)}</fieldset>
      </Form>{edit && <button className="btn2 mt-2" onClick={() => start(null)}>Cancel editing</button>}</div>
    <Table head={['Bundle', 'Courses', 'Price', 'Status', 'Actions']} rows={data?.map((b: any) => [b.title, b.courses.map((c: any) => c.title).join(', '), `₹${b.price} (separately ₹${b.worth})`,
      b.published ? 'Published' : 'Draft',
      <div className="flex flex-wrap gap-2"><button className="btn2" onClick={() => start(b)}>Edit</button>
        <button className="btn2" onClick={() => act(api(`/admin/bundles/${b.id}`, 'PATCH', { published: !b.published }))}>{b.published ? 'Unpublish' : 'Publish'}</button>
        <button className="btn2 text-bad" onClick={() => confirm('Delete this bundle?') && act(api(`/admin/bundles/${b.id}`, 'DELETE'))}>Delete</button></div>])} />
  </div>;
}

export function Coupons() {
  const { data, error, load } = useData('/admin/coupons'), { msg, act } = useAct(load), courses = useData('/admin/courses');
  return <div className="grid gap-4"><h1>Coupons</h1><Note error={error || msg} />
    <div className="card max-w-md"><Form submit="Create coupon" onSubmit={async (v) => { await api('/admin/coupons', 'POST', v); load(); }}>
      <Field label="Code" name="code" /><Field label="Discount %" name="percent" type="number" min={1} max={100} />
      <Field label="Maximum uses" name="max_uses" type="number" min={1} />
      <label className="grid gap-1 text-sm font-medium">Only for<select name="course_id"><option value="">All courses and bundles</option>
        {courses.data?.map((c: any) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></label>
      <Field label="First day (optional)" name="starts_at" type="date" required={false} /><Field label="Last day (optional)" name="expires_at" type="date" required={false} /></Form></div>
    <Table head={['Code', 'Discount', 'Course', 'Used', 'Ends', 'Status']} rows={data?.map((c: any) => [c.code, `${c.percent}%`,
      courses.data?.find((x: any) => x.id === c.course_id)?.title || 'All', `${c.used} / ${c.max_uses}`, c.expires_at ? when(c.expires_at) : '—',
      <button className="btn2" onClick={() => act(api(`/admin/coupons/${c.code}`, 'PATCH', { active: !c.active }))}>
        {!c.active ? 'Off · turn on' : c.expires_at && new Date(c.expires_at) < new Date() ? 'Expired · turn off' : 'Active · turn off'}</button>])} />
  </div>;
}

export function Payments({ user }: any) {
  const { data, error, load } = useData('/payments'), { msg, act } = useAct(load);
  const [receipt, setReceipt] = useState<any>(null), [q, setQ] = useState(''), [status, setStatus] = useState('');
  const admin = user.role === 'admin';
  const list = data?.filter((p: any) => (!status || statusText(p) === status) && `${p.student} ${p.email} ${p.course} ${p.order_ref} ${p.payment_ref || ''}`.toLowerCase().includes(q.toLowerCase()));
  return <div className="grid gap-4"><h1>{admin ? 'Payments' : 'My payments'}</h1><Note error={error || msg} />
    {receipt && <div className="card"><h2>Payment receipt #{receipt.id}</h2><p>{receipt.student} · {receipt.email}</p><p>{receipt.course}</p>
      <p>₹{receipt.amount} paid on {when(receipt.paid_at || receipt.created_at)}{receipt.payment_mode ? ` by ${receipt.payment_mode}` : ''}</p>
      <p className="text-sm text-muted">Order ID {receipt.order_ref}{receipt.payment_ref ? ` · Transaction ID ${receipt.payment_ref}` : ''}</p>
      <div className="mt-2 flex gap-2 print:hidden"><button className="btn" onClick={() => print()}>Print or save as PDF</button><button className="btn2" onClick={() => setReceipt(null)}>Close</button></div></div>}
    <div className="grid gap-2 sm:grid-cols-[1fr_200px] print:hidden"><input aria-label="Search payments" placeholder="Search student, course or ID" value={q} onChange={(e) => setQ(e.target.value)} />
      <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>
        {['paid', 'pending', 'failed', 'cancelled', 'needs review', 'refund pending', 'refunded'].map((s) => <option key={s}>{s}</option>)}</select></div>
    <Table head={['Date', 'Student', 'Course', 'Amount', 'Status', 'Order / transaction', 'Actions']} rows={list?.map((p: any) => [when(p.created_at), p.student, p.course, `₹${p.amount}`,
      <>{statusText(p)}{admin && p.note && <p className="text-xs text-muted">{p.note}</p>}</>,
      <span className="text-xs">{p.order_ref}<br />{p.payment_ref}</span>,
      <div className="flex flex-wrap gap-2">
        {p.status === 'paid' && <button className="btn2" onClick={() => setReceipt(p)}>Receipt</button>}
        {['phonepe', 'cashfree'].includes(p.gateway) && ['created', 'failed', 'refund_pending'].includes(p.status) && <a className="btn2" href={`#/payment/${p.order_ref}`}>Check status</a>}
        {admin && ['paid', 'review'].includes(p.status) && <button className="btn2 text-bad" onClick={() => confirm(p.gateway === 'cashfree'
          ? `Refund ₹${p.amount} to ${p.student} through Cashfree? Course access is removed when Cashfree confirms the refund.`
          : p.gateway === 'phonepe'
            ? `Refund ₹${p.amount} to ${p.student} through PhonePe? Course access is removed when the refund completes.`
            : 'This is an older payment. Return the money yourself first. Mark it refunded and remove access?') && act(api(`/admin/payments/${p.id}/refund`, 'POST', {}))}>Refund</button>}</div>])} />
  </div>;
}

export function PaymentResult({ id }: { id: string }) {
  const [p, setP] = useState<any>(null), [error, setError] = useState(''), [tries, setTries] = useState(0);
  useEffect(() => {
    let timer: any;
    api(`/payments/status/${id}`).then((d) => {
      setP(d);
      if (['created', 'refund_pending'].includes(d.status) && tries < 40) timer = setTimeout(() => setTries(tries + 1), tries < 10 ? 3000 : 10000);
    }, (e) => setError(e.message));
    return () => clearTimeout(timer);
  }, [id, tries]);
  const view: any = { paid: ['✅', 'Payment successful', 'Your course is open.'], failed: ['❌', 'Payment not completed', 'No course access was given. If money left your account, contact the institute with the order ID.'],
    created: ['⏳', 'Payment pending', 'We are waiting for confirmation from the payment gateway. You can leave this page; access opens after verified payment.'],
    review: ['⚠️', 'Payment under review', 'The institute needs to check this payment.'], refunded: ['↩️', 'Payment refunded', ''], refund_pending: ['⏳', 'Refund in progress', ''] };
  const [icon, title, text] = view[p?.status] || ['⏳', 'Checking your payment…', ''];
  return <main className="mx-auto max-w-md px-4 py-12"><div className="card grid justify-items-center gap-3 text-center" role="status">
    <p className="text-5xl">{icon}</p><h1>{title}</h1><p>{text}</p><Note error={error || p?.problem} />
    {p && <p className="text-sm text-muted">{p.course} · ₹{p.amount}<br />Order ID {p.order_ref}</p>}
    <div className="flex flex-wrap justify-center gap-2">
      {p?.status === 'created' && <button className="btn2" onClick={() => setTries(tries + 1)}>Check again</button>}
      <a className="btn" href="#/dashboard">Go to dashboard</a>{p?.status === 'failed' && <a className="btn2" href="#/">Try again</a>}</div>
  </div></main>;
}

export function Requests() {
  const { data, error, load } = useData('/admin/requests'), { msg, act } = useAct(load);
  return <div className="grid gap-4"><h1>Enrolment requests</h1><Note error={error || msg} />
    <p className="text-muted">Students who ask to join without paying online, for example after paying at the institute. Approving gives access.</p>
    <Table head={['Date', 'Student', 'Course', 'Message', 'Status']} rows={data?.map((r: any) => [when(r.created_at), <>{r.name}<p className="text-xs text-muted">{r.email} {r.phone}</p></>, r.course, r.note || '—',
      r.status !== 'pending' ? r.status : <div className="flex gap-2"><button className="btn" onClick={() => confirm(`Give ${r.name} access to ${r.course}?`) && act(api(`/admin/requests/${r.id}`, 'PATCH', { status: 'approved' }))}>Approve</button>
        <button className="btn2 text-bad" onClick={() => confirm('Reject this request?') && act(api(`/admin/requests/${r.id}`, 'PATCH', { status: 'rejected' }))}>Reject</button></div>])} />
  </div>;
}

export function StudentProfile({ id, close }: { id: number; close: () => void }) {
  const { data: d, error } = useData(`/admin/users/${id}/profile`);
  return <div className="card grid gap-3"><div className="flex justify-between gap-2"><h2>{d?.user.name || 'Loading…'}</h2><button className="btn2" onClick={close}>Close</button></div>
    <Note error={error} />
    {d && <><p className="text-sm">{d.user.email} · {d.user.phone || 'no mobile'}<br />Registered {when(d.user.created_at)} · Last login {d.user.last_login_at ? when(d.user.last_login_at) : 'never'}
      <br />Attendance: {d.attendance.present} of {d.attendance.classes} classes</p>
      <h3 className="font-bold">Courses</h3><Table head={['Course', 'Joined', 'Access until', 'Completed']} rows={d.courses.map((c: any) => [c.title, when(c.created_at), when(c.expires_at), `${c.done} of ${c.total}`])} />
      <h3 className="font-bold">Payments</h3><Table head={['Date', 'Course', 'Amount', 'Status']} rows={d.payments.map((p: any) => [when(p.created_at), p.title, `₹${p.amount}`, statusText(p)])} />
      <h3 className="font-bold">Tests</h3><Table head={['Test', 'Score', 'Date']} rows={d.tests.map((t: any) => [t.title, t.score, when(t.submitted_at)])} /></>}
  </div>;
}

export function Reports() {
  const [range, setRange] = useState({ from: '', to: '' });
  const query = new URLSearchParams(Object.entries(range).filter(([, v]) => v)).toString();
  const { data, error } = useData(`/admin/analytics?${query}`), more = useData('/admin/reports');
  return <div className="grid gap-4"><h1>Reports and analytics</h1><Note error={error} />
    <div className="card flex flex-wrap items-end gap-3 print:hidden">
      {(['from', 'to'] as const).map((k) => <label key={k} className="grid gap-1 text-sm font-medium capitalize">{k}
        <input type="date" value={range[k]} onChange={(e) => setRange({ ...range, [k]: e.target.value })} /></label>)}
      <a className="btn2" href={`/api/admin/export/payments.csv?${query}`}>Download payments (CSV)</a>
      <a className="btn2" href={`/api/admin/export/revenue.csv?${query}`}>Download course revenue (CSV)</a></div>
    {!data ? <p>Loading…</p> : <>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Object.entries(data.totals).map(([k, v]: any) => <div key={k} className="card"><p className="text-sm text-muted">{k}</p><p className="text-2xl font-bold">{v}</p></div>)}</div>
      <h2>Course-wise revenue</h2><Table head={['Course', 'Sales', 'Revenue']} rows={data.revenue.map((c: any) => [c.title, c.sales, `₹${c.revenue}`])} />
      <h2>Most popular courses</h2><Table head={['Course', 'Enrolments']} rows={data.popular.map((c: any) => [c.title, c.students])} />
      <h2>Recent transactions</h2><Table head={['Date', 'Student', 'Course', 'Amount', 'Status']} rows={data.transactions.map((t: any) => [when(t.created_at), t.name, t.title, `₹${t.amount}`, statusText(t)])} />
      <h2>Recent registrations</h2><Table head={['Date', 'Name', 'Email']} rows={data.registrations.map((r: any) => [when(r.created_at), r.name, r.email])} />
    </>}
    {more.data && <><h2>Test results</h2><Table head={['Test', 'Submissions', 'Average score']} rows={more.data.tests.map((t: any) => [t.title, t.submissions, t.average ?? '—'])} />
      <h2>Attendance</h2><Table head={['Student', 'Present', 'Percentage']} rows={more.data.attendance.map((a: any) => [a.name, `${a.present} of ${a.classes}`, `${Math.round(100 * a.present / a.classes)}%`])} /></>}
  </div>;
}

export function Profile({ user, changed }: { user: any; changed: () => Promise<void> }) {
  return <div className="grid content-start gap-4 lg:grid-cols-2">
    <div className="card"><h1 className="mb-3">My profile</h1><p className="mb-3 text-sm text-muted">{user.email}</p>
      <Form key={user.name + user.phone} submit="Save profile" onSubmit={async (v) => { await api('/me', 'PATCH', v); await changed(); toast('Profile saved'); }}>
        <Field label="Name" name="name" defaultValue={user.name} /><Field label="Mobile" name="phone" type="tel" required={false} defaultValue={user.phone || ''} /></Form></div>
    <div className="card"><h2 className="mb-3">Change password</h2><Form submit="Change password" onSubmit={(v) => api('/password', 'POST', v)}>
      <Field label="Current password" name="current" type="password" /><Field label="New password" name="next" type="password" minLength={8} /></Form></div>
  </div>;
}
