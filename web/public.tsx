import { useState } from 'react';
import { api, useData, Note, Form, Field } from './ui';
import { when } from './live';

const price = (c: any) => <div><p className="text-lg font-bold">₹{c.final_price}
  {c.final_price < c.price && <><span className="ml-2 text-sm font-normal text-muted line-through">₹{c.price}</span><span className="ml-2 text-sm font-semibold text-good">{c.discount}% off</span></>}</p>
  {c.offer_name && <p className="text-sm text-good">{c.offer_name}{c.offer_ends && ` · until ${when(c.offer_ends)}`}</p>}</div>;

/** Loads Cashfree's official Web Checkout SDK once per browser session. */
async function loadCashfreeSdk() {
  const w = window as any;
  if (w.Cashfree) return;
  await new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-cashfree-sdk]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Could not load Cashfree checkout.')), { once: true });
      if (w.Cashfree) resolve();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    script.async = true;
    script.dataset.cashfreeSdk = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Could not load Cashfree checkout. Please try again.'));
    document.head.appendChild(script);
  });
  if (!w.Cashfree) throw new Error('Cashfree checkout SDK did not initialise.');
}

/** Creates a server-side Cashfree order, then opens Cashfree Hosted Checkout. */
async function buyNow(path: string, coupon: string) {
  const o = await api(path, 'POST', { coupon });
  if (o.free) { location.hash = '#/dashboard'; return; }
  if (!o.paymentSessionId) throw new Error('Cashfree did not return a payment session. Please try again.');
  await loadCashfreeSdk();
  const cashfree = (window as any).Cashfree({ mode: o.environment === 'production' ? 'production' : 'sandbox' });
  await cashfree.checkout({ paymentSessionId: o.paymentSessionId, redirectTarget: '_self' });
}

function CourseCard({ c, user }: any) {
  const [error, setError] = useState(''), [ok, setOk] = useState(''), [coupon, setCoupon] = useState(''), [total, setTotal] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setError(''); setOk('');
    try { await f(); } catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  return <article className="card flex flex-col gap-2 transition hover:-translate-y-1 hover:shadow-md">
    {c.thumbnail ? <img src={`/api/courses/${c.id}/thumbnail?v=${c.thumbnail}`} alt="" className="aspect-video w-full rounded-xl object-cover" />
      : <div className="rounded-xl bg-gradient-to-br from-peach to-coral p-6 text-2xl font-bold">Class {c.class_level}</div>}
    <p className="text-sm font-semibold text-coral-dark">{c.board} Board{c.category && ` · ${c.category}`}</p>
    <h3 className="text-lg font-bold"><a className="hover:underline" href={`#/course/${c.id}`}>{c.title}</a></h3><p className="flex-1 text-muted">{c.description}</p>
    {price(c)}
    {c.closed ? <p className="text-muted">{c.closed}</p>
      : !user ? <a className="btn text-center" href="#/register">Register to enrol</a>
      : user.role === 'student' && <>
        <div className="flex gap-2"><input aria-label="Coupon code" placeholder="Coupon code (optional)" value={coupon} onChange={(e) => { setCoupon(e.target.value); setTotal(null); }} />
          {coupon && <button className="btn2" onClick={() => run(async () => setTotal((await api(`/quote/${c.batch_id}`, 'POST', { coupon })).amount))}>Apply</button>}</div>
        {total !== null && <p className="font-semibold text-good">You pay ₹{total}</p>}
        <button className="btn" disabled={busy} onClick={() => run(() => buyNow(`/checkout/${c.batch_id}`, coupon))}>{busy ? 'Please wait…' : 'Enrol now'}</button>
        <button className="cursor-pointer text-sm underline" onClick={() => { const note = prompt('Paid at the institute or want to pay offline? Add a note for the admin.');
          if (note !== null) run(async () => { await api('/requests', 'POST', { course_id: c.id, note }); setOk('Request sent to the institute.'); }); }}>Request enrolment without online payment</button></>}
    <Note error={error} ok={ok} />
  </article>;
}
function BundleList({ user }: any) {
  const { data } = useData('/bundles'), [error, setError] = useState('');
  if (!data?.length) return null;
  return <section className="mx-auto max-w-6xl px-4 py-6"><h2>Course bundles</h2><Note error={error} />
    <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{data.map((b: any) => <article key={b.id} className="card flex flex-col gap-2">
      <h3 className="text-lg font-bold">{b.title}</h3><p className="text-muted">{b.description}</p><ul className="flex-1 list-disc pl-5">{b.courses.map((c: any) => <li key={c.id}>{c.title}</li>)}</ul>
      <p className="text-lg font-bold">₹{b.price}{b.worth > b.price && <span className="ml-2 text-sm font-normal text-muted line-through">₹{b.worth}</span>}</p>
      {b.ends_at && <p className="text-sm text-good">Until {when(b.ends_at)}</p>}
      {!user ? <a className="btn text-center" href="#/register">Register to buy</a> : user.role === 'student' &&
        <button className="btn" onClick={() => buyNow(`/checkout/bundle/${b.id}`, '').catch((e) => setError(e.message))}>Buy bundle</button>}
    </article>)}</div></section>;
}
/** Settings lines written as "left | right". */
const pairs = (v: string) => v.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0] && p[1]);
export function CoursePage({ id, user }: { id: number; user: any }) {
  const { data } = useData('/courses'), c = data?.find((x: any) => x.id === id);
  if (!data) return <p className="p-6">Loading…</p>;
  if (!c) return <p className="p-6">This course is not available.</p>;
  return <main className="mx-auto grid max-w-5xl gap-5 px-4 py-8 md:grid-cols-[minmax(0,1fr)_320px]">
    <div className="grid content-start gap-4"><h1>{c.title}</h1><p className="text-muted">{c.board} Board · Class {c.class_level} · Access for {c.validity_days} days</p>
      <p>{c.description}</p>
      {c.banner && <img src={`/api/courses/${c.id}/banner?v=${c.banner}`} alt="" className="w-full rounded-2xl" />}
      <dl className="card grid gap-2 sm:grid-cols-2">{[['Duration', c.duration], ['Starts', c.start_date], ['Ends', c.end_date], ['Subjects', c.subjects],
        ['Eligibility', c.eligibility], ['Prerequisites', c.prerequisites], ['Seats left', c.enrol_limit ? String(Math.max(0, c.enrol_limit - c.enrolled)) : '']]
        .filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-sm text-muted">{k}</dt><dd>{v}</dd></div>)}</dl><div className="card"><h2>Syllabus</h2><p className="mt-2 whitespace-pre-wrap">{c.syllabus || 'Syllabus will be added soon.'}</p></div></div>
    <CourseCard c={c} user={user} /></main>;
}
export function Offers({ user }: any) {
  const { data } = useData('/courses'), list = (data || []).filter((c: any) => c.final_price < c.price);
  return <main className="mx-auto max-w-6xl px-4 py-8"><h1>Offers</h1>
    <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{list.map((c: any) => <CourseCard key={c.id} c={c} user={user} />)}</div>
    {data && !list.length && <p className="mt-3 text-muted">No offers right now.</p>}<BundleList user={user} /></main>;
}
const FAQ = [
  ['Which classes are covered?', 'Classes 8, 9 and 10 for the JAC and CBSE boards.'],
  ['How do I get access to a course?', 'Register, pick a course and pay securely online, or ask the institute to enrol you.'],
  ['Does it work on a phone?', 'Yes. Notes, videos and tests work in a mobile browser.'],
];
export const Info = ({ title, body }: { title: string; body: string }) => <main className="mx-auto max-w-2xl px-4 py-12"><div className="card grid gap-3">
  <h1>{title}</h1><p className="whitespace-pre-wrap">{body || 'Details coming soon.'}</p></div></main>;
export function Home({ user, site }: any) {
  const { data, error } = useData('/courses');
  const [f, setF] = useState({ q: '', board: '', class_level: '' });
  const list = (data || []).filter((c: any) => c.title.toLowerCase().includes(f.q.toLowerCase())
    && (!f.board || c.board === f.board) && (!f.class_level || c.class_level === f.class_level));
  const options = (k: string) => [...new Set<string>((data || []).map((c: any) => c.board && c[k]))];
  return <main>
    <section className="px-4 py-28 text-center">
      <h1 className="mx-auto max-w-2xl !text-4xl sm:!text-5xl">{site.headline}</h1>
      <p className="mx-auto mt-4 max-w-xl text-lg">{site.subtitle}</p>
      <a className="btn mt-6" href="#courses" onClick={(e) => { e.preventDefault(); document.getElementById('courses')?.scrollIntoView({ behavior: 'smooth' }); }}>Explore Courses</a>
    </section>
    <section id="courses" className="mx-auto max-w-6xl px-4 py-10">
      <h2>Courses</h2>
      <div className="my-4 grid gap-3 sm:grid-cols-3">
        <input aria-label="Search courses" placeholder="Search courses" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
        {[['board', 'All boards'], ['class_level', 'All classes']].map(([k, all]) =>
          <select key={k} aria-label={all} value={(f as any)[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
            <option value="">{all}</option>{options(k).map((o) => <option key={o}>{o}</option>)}</select>)}
      </div>
      <Note error={error} />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{list.map((c: any) => <CourseCard key={c.id} c={c} user={user} />)}</div>
      {!data && !error && <p className="text-muted">Loading courses…</p>}
      {data && !list.length && <p className="text-muted">{data.length ? 'No courses match your search.' : 'Courses will appear here soon.'}</p>}
    </section>
    <BundleList user={user} />
    <section className="mx-auto max-w-6xl px-4 py-6"><h2>Why study with us</h2>
      <div className="mt-4 grid gap-5 sm:grid-cols-3">{[['Organised by chapter', 'Find notes and lessons by subject and chapter.'],
        ['Pick up where you left off', 'Videos resume from your last position.'], ['Know where you stand', 'Timed tests with instant scores.']]
        .map(([t, d]) => <div key={t} className="card"><h3 className="font-bold">{t}</h3><p className="text-muted">{d}</p></div>)}</div>
    </section>
    {pairs(site.testimonials).length > 0 && <section className="mx-auto max-w-6xl px-4 py-6"><h2>What our students say</h2>
      <div className="mt-4 grid gap-5 sm:grid-cols-3">{pairs(site.testimonials).map(([name, quote]) => <figure key={name + quote} className="card"><blockquote>{quote}</blockquote><figcaption className="mt-2 font-semibold">{name}</figcaption></figure>)}</div></section>}
    <section className="mx-auto max-w-3xl px-4 py-10"><h2>Frequently asked questions</h2>
      {(pairs(site.faq).length ? pairs(site.faq) : FAQ).map(([q, a]) => <details key={q} className="card mt-3"><summary className="cursor-pointer font-semibold">{q}</summary><p className="mt-2 text-muted">{a}</p></details>)}
    </section>
    <footer className="border-t border-line bg-white p-6 text-center text-muted">{site.site_name} · {site.contact}</footer>
  </main>;
}
export function Forgot() {
  return <main className="mx-auto max-w-sm px-4 py-12"><div className="card grid gap-3"><h1>Forgot password</h1>
    <p className="text-sm text-muted">If the email has an account, a reset link is sent to it.</p>
    <Form submit="Send link" onSubmit={(v) => api('/forgot', 'POST', v)}><Field label="Email" name="email" type="email" /></Form></div></main>;
}
export function Reset({ token }: { token: string }) {
  return <main className="mx-auto max-w-sm px-4 py-12"><div className="card grid gap-3"><h1>New password</h1>
    <Form submit="Change password" onSubmit={async (v) => { await api('/reset', 'POST', { ...v, token }); location.hash = '#/login'; }}>
      <Field label="New password" name="password" type="password" minLength={8} /></Form></div></main>;
}
export function Login({ register, admin, onDone }: { register?: boolean; admin?: boolean; onDone: () => Promise<void> }) {
  return <main className="mx-auto max-w-sm px-4 py-12"><div className="card grid gap-4">
    <h1>{admin ? 'Admin login' : register ? 'Create account' : 'Log in'}</h1>
    <Form key={String(register)} submit={register ? 'Register' : 'Log in'} onSubmit={async (v) => {
      await api(register ? '/register' : '/login', 'POST', v); await onDone(); if (!admin) location.hash = '#/dashboard';
    }}>
      {register && <><Field label="Full name" name="name" /><Field label="Mobile number" name="phone" type="tel" /></>}
      <Field label="Email" name="email" type="email" /><Field label="Password" name="password" type="password" minLength={8} />
    </Form>
    {!register && <a className="text-sm underline" href="#/forgot">Forgot password?</a>}
    {!admin && <a className="text-coral-dark underline" href={register ? '#/login' : '#/register'}>{register ? 'I already have an account' : 'New student? Register'}</a>}
  </div></main>;
}
