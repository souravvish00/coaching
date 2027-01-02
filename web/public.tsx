import { useEffect, useState } from 'react';
import { api, useData, Note, Form, Field } from './ui';
import { when } from './live';
import { coursesLink, subjectsOf } from './nav';
import { Icon } from './site';

const price = (c: any) => <div><p className="text-xl font-bold">₹{c.final_price}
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

/** Picture, class and board, title. Shared by the full card and the popular list. */
const cardTop = (c: any) => <>
  <a href={`#/course/${c.id}`} tabIndex={-1} aria-hidden="true" className="relative block">
    {c.thumbnail ? <img src={`/api/courses/${c.id}/thumbnail?v=${c.thumbnail}`} alt="" className="aspect-video w-full rounded-xl object-cover" />
      : <span className="grid aspect-video w-full place-content-center justify-items-center gap-1 rounded-xl bg-peach text-coral-dark"><Icon name="book" className="h-8 w-8" /><span className="text-xl font-bold">Class {c.class_level}</span></span>}
    {c.discount > 0 && <span className="absolute left-2 top-2 rounded-full bg-coral px-2.5 py-0.5 text-xs font-bold text-black">{c.discount}% off</span>}</a>
  <p className="flex flex-wrap gap-2"><span className="chip">Class {c.class_level}</span><span className="chip">{c.board} Board</span>{c.category && <span className="chip">{c.category}</span>}</p>
  <h3 className="text-lg font-bold leading-snug"><a className="hover:underline" href={`#/course/${c.id}`}>{c.title}</a></h3>
</>;

function CourseCard({ c, user, detail }: any) {
  const [error, setError] = useState(''), [ok, setOk] = useState(''), [coupon, setCoupon] = useState(''), [total, setTotal] = useState<number | null>(null), [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true); setError(''); setOk('');
    try { await f(); } catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  return <article className="card lift flex flex-col gap-3">
    {cardTop(c)}
    <p className="flex-1 text-sm text-muted">{c.description}</p>
    {price(c)}
    {!detail && <a className="btn2 text-center" href={`#/course/${c.id}`}>View details</a>}
    {c.closed ? <p className="text-muted">{c.closed}</p>
      : !user ? <a className="btn text-center" href="#/register" title="Register to enrol">Enrol now</a>
      : user.role === 'student' && <>
        <details className="text-sm"><summary className="cursor-pointer font-medium">Have a coupon code?</summary><div className="mt-2 grid gap-2">
        <div className="flex gap-2"><input aria-label="Coupon code" placeholder="Coupon code (optional)" value={coupon} onChange={(e) => { setCoupon(e.target.value); setTotal(null); }} />
          {coupon && <button className="btn2" onClick={() => run(async () => setTotal((await api(`/quote/${c.batch_id}`, 'POST', { coupon })).amount))}>Apply</button>}</div>
        {total !== null && <p className="font-semibold text-good">You pay ₹{total}</p>}
        </div></details>
        <button className="btn" disabled={busy} onClick={() => run(() => buyNow(`/checkout/${c.batch_id}`, coupon))}>{busy ? 'Please wait…' : 'Enrol now'}</button>
        <button className="cursor-pointer text-sm underline" onClick={() => { const note = prompt('Paid at the institute or want to pay offline? Add a note for the admin.');
          if (note !== null) run(async () => { await api('/requests', 'POST', { course_id: c.id, note }); setOk('Request sent to the institute.'); }); }}>Request enrolment without online payment</button></>}
    <Note error={error} ok={ok} />
  </article>;
}
function BundleList({ user }: any) {
  const { data } = useData('/bundles'), [error, setError] = useState('');
  if (!data?.length) return null;
  return <section id="bundles" className="section"><Heading title="Course bundles" note="Take several courses together for one price." /><Note error={error} />
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{data.map((b: any) => <article key={b.id} className="card lift flex flex-col gap-3 !border-t-4 !border-t-coral">
      {b.worth > b.price && <p><span className="chip">Save ₹{b.worth - b.price}</span></p>}
      <h3 className="text-lg font-bold">{b.title}</h3><p className="text-sm text-muted">{b.description}</p>
      <ul className="grid flex-1 content-start gap-1 text-sm">{b.courses.map((c: any) => <li key={c.id} className="flex gap-2"><span aria-hidden="true" className="font-bold text-good">✓</span><a className="hover:underline" href={`#/course/${c.id}`}>{c.title}</a></li>)}</ul>
      <p className="text-xl font-bold">₹{b.price}{b.worth > b.price && <span className="ml-2 text-sm font-normal text-muted line-through">₹{b.worth}</span>}</p>
      {b.ends_at && <p className="text-sm text-good">Until {when(b.ends_at)}</p>}
      {!user ? <a className="btn text-center" href="#/register">Register to buy</a> : user.role === 'student' &&
        <button className="btn" onClick={() => buyNow(`/checkout/bundle/${b.id}`, '').catch((e) => setError(e.message))}>Buy bundle</button>}
    </article>)}</div></section>;
}
const Heading = ({ title, note }: { title: string; note?: string }) => <div className="mb-6"><h2 className="!text-2xl">{title}</h2>{note && <p className="mt-1 text-muted">{note}</p>}</div>;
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
    <div className="content-start"><CourseCard c={c} user={user} detail /></div></main>;
}
export function Offers({ user }: any) {
  const { data } = useData('/courses'), list = (data || []).filter((c: any) => c.final_price < c.price);
  return <main className="mx-auto max-w-6xl py-8"><div className="px-4"><h1>Offers</h1>
    <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{list.map((c: any) => <CourseCard key={c.id} c={c} user={user} />)}</div>
    {data && !list.length && <p className="mt-3 text-muted">No offers right now.</p>}</div><BundleList user={user} /></main>;
}
const FAQ = [
  ['Which classes are covered?', 'Classes 8, 9 and 10 for the JAC and CBSE boards.'],
  ['How do I get access to a course?', 'Register, pick a course and pay securely online, or ask the institute to enrol you.'],
  ['Does it work on a phone?', 'Yes. Notes, videos and tests work in a mobile browser.'],
];
export const Info = ({ title, body }: { title: string; body: string }) => <main className="mx-auto max-w-2xl px-4 py-12"><div className="card grid gap-3">
  <h1>{title}</h1><p className="whitespace-pre-wrap">{body || 'Details coming soon.'}</p></div></main>;
const FILTERS: [string, string][] = [['class_level', 'All classes'], ['board', 'All boards']];
/** Search and filters over the published courses. Menu links can preset any of them. */
function CourseBrowser({ data, error, user, preset = '' }: { data: any[] | null; error: string; user: any; preset?: string }) {
  const start = () => ({ q: '', board: '', class_level: '', category: '', subject: '', ...Object.fromEntries(new URLSearchParams(preset)) }) as Record<string, string>;
  const [f, setF] = useState(start);
  const list = (data || []).filter((c: any) => c.title.toLowerCase().includes(f.q.toLowerCase())
    && ['board', 'class_level', 'category'].every((k) => !f[k] || c[k] === f[k]) && (!f.subject || subjectsOf(c).includes(f.subject)));
  const options = (k: string) => [...new Set<string>((data || []).map((c: any) => c[k]).filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const filtered = Object.values(f).some(Boolean);
  return <>
    <div className="card mb-6 grid gap-3 !p-4 sm:grid-cols-[minmax(0,2fr)_1fr_1fr]">
      <input type="search" aria-label="Search courses" placeholder="Search courses" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      {FILTERS.map(([k, all]) => <select key={k} aria-label={all} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })}>
        <option value="">{all}</option>{options(k).map((o) => <option key={o} value={o}>{k === 'class_level' ? `Class ${o}` : o}</option>)}</select>)}
    </div>
    {filtered && <div className="mb-4 flex flex-wrap items-center gap-2 text-sm"><span className="text-muted">{list.length} {list.length === 1 ? 'course' : 'courses'}</span>
      {['category', 'subject'].filter((k) => f[k]).map((k) => <button key={k} className="chip cursor-pointer" aria-label={`Remove ${f[k]} filter`} onClick={() => setF({ ...f, [k]: '' })}>{f[k]} ✕</button>)}
      <button className="cursor-pointer underline" onClick={() => setF({ q: '', board: '', class_level: '', category: '', subject: '' })}>Clear filters</button></div>}
    <Note error={error} />
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{list.map((c: any) => <CourseCard key={c.id} c={c} user={user} />)}</div>
    {!data && !error && <p className="text-muted">Loading courses…</p>}
    {data && !list.length && <p className="text-muted">{data.length ? 'No courses match your search.' : 'Courses will appear here soon.'}</p>}
  </>;
}
export function CoursesPage({ user, query }: { user: any; query?: string }) {
  const { data, error } = useData('/courses');
  return <main className="section !py-8"><h1 className="mb-6">Courses</h1><CourseBrowser data={data} error={error} user={user} preset={query} /></main>;
}
const BENEFITS = [['book', 'Organised by chapter', 'Find notes and lessons by subject and chapter.'],
  ['play', 'Pick up where you left off', 'Videos resume from your last position.'], ['chart', 'Know where you stand', 'Timed tests with instant scores.']];
const goTo = (id: string) => (e: { preventDefault: () => void }) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' }); };
export function Home({ user, site, section }: any) {
  const { data, error } = useData('/courses');
  useEffect(() => { if (section && data) document.getElementById(section)?.scrollIntoView({ behavior: 'smooth' }); }, [section, !!data]);
  const popular = (data || []).filter((c: any) => c.enrolled > 0).sort((a: any, b: any) => b.enrolled - a.enrolled).slice(0, 3);
  const quotes = pairs(site.testimonials), banner = (data || []).find((c: any) => c.banner);
  const sorted = (l: string[]) => [...new Set(l)].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const chips = [...sorted((data || []).map((c: any) => `Class ${c.class_level}`)), ...sorted((data || []).map((c: any) => `${c.board} Board`))].slice(0, 8);
  return <main>
    <section className="hero border-b border-line">
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-12 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:py-20">
        <div className="text-center lg:text-left">
          <p className="chip">{site.site_name}</p>
          <h1 className="mt-4 !text-4xl !font-extrabold leading-tight tracking-tight sm:!text-5xl">{site.headline}</h1>
          <p className="mx-auto mt-4 max-w-xl text-lg text-muted lg:mx-0">{site.subtitle}</p>
          <div className="mt-7 flex flex-wrap justify-center gap-3 lg:justify-start">
            <a className="btn !px-6 !py-3" href="#courses" onClick={goTo('courses')}>Explore Courses</a>
            <a className="btn2 !px-6 !py-3" href="#/contact">Contact Us</a></div>
          {chips.length > 0 && <ul aria-label="Classes and boards we teach" className="mt-7 flex flex-wrap justify-center gap-2 lg:justify-start">{chips.map((x) => <li key={x} className="chip">{x}</li>)}</ul>}
        </div>
        <div className="card mx-auto w-full max-w-md !p-6 shadow-xl">
          {banner ? <img src={`/api/courses/${banner.id}/banner?v=${banner.banner}`} alt={banner.title} className="aspect-video w-full rounded-xl object-cover" />
            : <div aria-hidden="true" className="board grid aspect-video place-content-center justify-items-center rounded-xl"><img src="/logo.svg" alt="" className="h-20 w-20" />
              <p className="mt-1 font-serif text-2xl">V = I × R</p></div>}
          <ul className="mt-4 grid gap-3">{[['book', 'Chapter-wise notes'], ['play', 'Recorded lessons'], ['chart', 'Timed tests with scores']].map(([icon, t]) =>
            <li key={t} className="flex items-center gap-3 font-semibold"><span className="badge"><Icon name={icon} /></span>{t}</li>)}</ul>
        </div>
      </div>
    </section>
    {popular.length > 0 && <section id="popular" className="section"><Heading title="Popular courses" note="What students are enrolled in now." />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{popular.map((c: any) => <article key={c.id} className="card lift flex flex-col gap-3">{cardTop(c)}
        <div className="mt-auto">{price(c)}</div><a className="btn2 text-center" href={`#/course/${c.id}`}>View details</a></article>)}</div></section>}
    <section id="courses" className="section"><Heading title="Find your course" note="Search, or filter by class and board." /><CourseBrowser data={data} error={error} user={user} /></section>
    <BundleList user={user} />
    <section id="why" className="section"><Heading title="Why study with us" />
      <div className="grid gap-5 sm:grid-cols-3">{BENEFITS.map(([icon, t, d]) => <div key={t} className="card lift grid content-start gap-2"><span className="badge"><Icon name={icon} /></span><h3 className="font-bold">{t}</h3><p className="text-muted">{d}</p></div>)}</div>
    </section>
    {quotes.length > 0 && <section id="testimonials" className="section"><Heading title="What our students say" />
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{quotes.map(([name, quote]) => <figure key={name + quote} className="card flex flex-col gap-4">
        <span aria-hidden="true" className="font-serif text-4xl leading-none text-coral-dark">“</span><blockquote className="-mt-4 flex-1">{quote}</blockquote>
        <figcaption className="flex items-center gap-3 font-semibold"><span aria-hidden="true" className="badge">{name[0].toUpperCase()}</span>{name}</figcaption></figure>)}</div></section>}
    <section id="faq" className="section !max-w-3xl"><Heading title="Frequently asked questions" />
      {(pairs(site.faq).length ? pairs(site.faq) : FAQ).map(([q, a]) => <details key={q} className="faq card mb-3 !p-0">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 font-semibold">{q}<Icon name="down" className="chevron h-5 w-5 text-coral-dark" /></summary><p className="px-5 pb-4 text-muted">{a}</p></details>)}
    </section>
    <section aria-label="Get started" className="section"><div className="card flex flex-col items-center gap-4 !bg-peach !p-8 text-center sm:flex-row sm:justify-between sm:text-left">
      <div><h2 className="!text-2xl">Ready to start?</h2><p className="mt-1 text-muted">{user ? 'Carry on with your learning.' : 'Create an account and choose your course.'}</p></div>
      <a className="btn !px-6 !py-3" href={user ? '#/dashboard' : '#/register'}>{user ? 'Go to dashboard' : 'Get Started'}</a></div></section>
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
