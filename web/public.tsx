import { useState } from 'react';
import { api, useData, Note, Form, Field } from './ui';

const price = (c: any) => <p className="text-lg font-bold">₹{c.offer_price ?? c.price}
  {c.offer_price != null && c.offer_price < c.price && <span className="ml-2 text-sm font-normal text-muted line-through">₹{c.price}</span>}</p>;

function loadRazorpay() {
  return new Promise<void>((ok, no) => {
    if ((window as any).Razorpay) return ok();
    const s = document.createElement('script');
    s.src = 'https://checkout.razorpay.com/v1/checkout.js';
    s.onload = () => ok(); s.onerror = () => no(new Error('Could not load payment window'));
    document.body.appendChild(s);
  });
}
function CourseCard({ c, user }: any) {
  const [error, setError] = useState(''), [coupon, setCoupon] = useState('');
  async function buy() {
    if (!user) return void (location.hash = '#/register');
    try {
      const o = await api(`/checkout/${c.batch_id}`, 'POST', { coupon });
      if (o.free) return void (location.hash = '#/dashboard');
      await loadRazorpay();
      new (window as any).Razorpay({ key: o.key, order_id: o.order_id, amount: o.amount, name: o.name,
        handler: (r: any) => api('/payments/verify', 'POST', r).then(() => { location.hash = '#/dashboard'; }, (e) => setError(e.message)) }).open();
    } catch (e: any) { setError(e.message); }
  }
  return <article className="card flex flex-col gap-2 transition hover:-translate-y-1 hover:shadow-md">
    {c.thumbnail ? <img src={`/api/courses/${c.id}/thumbnail?v=${c.thumbnail}`} alt="" className="aspect-video w-full rounded-xl object-cover" />
      : <div className="rounded-xl bg-gradient-to-br from-peach to-coral p-6 text-2xl font-bold">Class {c.class_level}</div>}
    <p className="text-sm font-semibold text-coral-dark">{c.board} Board</p>
    <h3 className="text-lg font-bold"><a className="hover:underline" href={`#/course/${c.id}`}>{c.title}</a></h3><p className="flex-1 text-muted">{c.description}</p>
    {price(c)}
    {!c.batch_id ? <p className="text-muted">Batch opening soon</p>
      : (!user || user.role === 'student') && <>{user && <input aria-label="Coupon code" placeholder="Coupon code (optional)" value={coupon} onChange={(e) => setCoupon(e.target.value)} />}
        <button className="btn" onClick={buy}>Enrol now</button></>}
    <Note error={error} />
  </article>;
}
/** Settings lines written as "left | right". */
const pairs = (v: string) => v.split('\n').map((l) => l.split('|').map((s) => s.trim())).filter((p) => p[0] && p[1]);
export function CoursePage({ id, user }: { id: number; user: any }) {
  const { data } = useData('/courses'), c = data?.find((x: any) => x.id === id);
  if (!data) return <p className="p-6">Loading…</p>;
  if (!c) return <p className="p-6">This course is not available.</p>;
  return <main className="mx-auto grid max-w-5xl gap-5 px-4 py-8 md:grid-cols-[minmax(0,1fr)_320px]">
    <div className="grid content-start gap-4"><h1>{c.title}</h1><p className="text-muted">{c.board} Board · Class {c.class_level} · Access for {c.validity_days} days</p>
      <p>{c.description}</p><div className="card"><h2>Syllabus</h2><p className="mt-2 whitespace-pre-wrap">{c.syllabus || 'Syllabus will be added soon.'}</p></div></div>
    <CourseCard c={c} user={user} /></main>;
}
export function Offers({ user }: any) {
  const { data } = useData('/courses'), list = (data || []).filter((c: any) => c.offer_price != null && c.offer_price < c.price);
  return <main className="mx-auto max-w-6xl px-4 py-8"><h1>Offers</h1>
    <div className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{list.map((c: any) => <CourseCard key={c.id} c={c} user={user} />)}</div>
    {data && !list.length && <p className="mt-3 text-muted">No offers right now.</p>}</main>;
}
const FAQ = [
  ['Which classes are covered?', 'Classes 8, 9 and 10 for the JAC and CBSE boards.'],
  ['How do I get access to a course?', 'Register, pick a course and pay online, or ask the institute to enrol you.'],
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
      {data && !list.length && <p className="text-muted">No courses match your search.</p>}
    </section>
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
