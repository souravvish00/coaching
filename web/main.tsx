import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, useData, Note, Form, Field, Table } from './ui';
import { Home, Login, Info } from './public';
import { Batch } from './batch';
import { Classes, Classroom, RecordPage, Whiteboard, when } from './live';
import { People, Courses, BatchesAdmin, Library, TestSeries, Coupons, Payments, SendNotice, Reports, Settings } from './admin';

function Overview({ user }: any) {
  const batches = useData('/batches'), stats = user.role === 'admin' ? <Stats /> : null;
  return <div className="grid gap-4"><h1>Welcome, {user.name}</h1>{stats}
    <h2>My batches</h2><Note error={batches.error} />
    <div className="grid gap-4 sm:grid-cols-2">{batches.data?.map((b: any) =>
      <a key={b.id} href={`#/batch/${b.id}`} className="card hover:bg-peach"><p className="text-sm text-coral-dark">{b.board} · Class {b.class_level}</p><h3 className="font-bold">{b.title}</h3><p className="text-muted">{b.name}</p></a>)}</div>
    {batches.data && !batches.data.length && <p className="text-muted">No batches yet. <a className="underline" href="#/">Browse courses</a></p>}
  </div>;
}
function Stats() {
  const { data } = useData('/admin/stats');
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">{data && Object.entries(data).map(([k, v]: any) =>
    <div key={k} className="card"><p className="text-sm capitalize text-muted">{k}</p><p className="text-2xl font-bold">{k === 'revenue' ? '₹' : ''}{v}</p></div>)}</div>;
}
function Audit() {
  const { data } = useData('/admin/audit');
  return <div className="grid gap-4"><h1>Audit log</h1><Table head={['When', 'Who', 'Action', 'Detail']}
    rows={(data || []).map((a: any) => [new Date(a.created_at).toLocaleString('en-IN'), a.name, a.action, a.detail])} /></div>;
}
const Profile = () => <div className="card max-w-sm"><h1 className="mb-3">Change password</h1><Form submit="Change" onSubmit={(v) => api('/password', 'POST', v)}>
  <Field label="Current password" name="current" type="password" /><Field label="New password" name="next" type="password" minLength={8} /></Form></div>;

function Notifications() {
  const { data, error, load } = useData('/notifications');
  return <div className="grid gap-3"><h1>Notifications</h1><Note error={error} />
    <button className="btn2 justify-self-start" onClick={() => api('/notifications/read', 'POST', {}).then(load)}>Mark all as read</button>
    {data?.map((n: any) => <div key={n.id} className={`card ${n.read ? '' : '!bg-peach'}`}><p>{n.body}</p><p className="text-sm text-muted">{when(n.created_at)}</p></div>)}
    {data && !data.length && <p className="text-muted">No notifications yet.</p>}</div>;
}
function MyAttendance() {
  const { data } = useData('/attendance/mine');
  return <div className="grid gap-4"><h1>Attendance</h1><Table head={['Class', 'Subject', 'Date', 'Status']}
    rows={(data || []).map((a: any) => [a.title, a.subject, when(a.starts_at), a.present ? 'Present' : 'Absent'])} /></div>;
}

function Dashboard({ user, page, arg }: any) {
  const admin = user.role === 'admin', staff = user.role !== 'student';
  const links = [['dashboard', 'Overview'],
    ...(admin ? [['teachers', 'Teachers'], ['students', 'Students'], ['courses', 'Courses'], ['batches', 'Batches']] : []),
    ['classes', 'Live classes'],
    ...(staff ? [['library', 'Content library'], ['recordings', 'Recordings'], ['tests', 'Test series'], ['board', 'Whiteboard']] : [['attendance', 'Attendance']]),
    ...(admin ? [['payments', 'Payments'], ['offers', 'Coupons'], ['notify', 'Send notice'], ['reports', 'Reports'], ['settings', 'Website settings'], ['audit', 'Audit log']]
      : user.role === 'student' ? [['payments', 'Payments']] : []),
    ['notifications', 'Notifications'], ['profile', 'Profile']];
  const pages: Record<string, ReactNode> = { dashboard: <Overview user={user} />, batch: <Batch key={arg} id={+arg} user={user} />, profile: <Profile />,
    classes: <Classes user={user} />, room: <Classroom key={arg} id={+arg} user={user} />, notifications: <Notifications />,
    ...(staff ? { library: <Library key="all" user={user} />, recordings: <Library key="video" user={user} videos />, tests: <TestSeries />, record: <RecordPage id={+arg} /> }
      : { attendance: <MyAttendance /> }),
    ...(user.role !== 'teacher' ? { payments: <Payments user={user} /> } : {}),
    ...(admin ? { teachers: <People key="t" role="teacher" />, students: <People key="s" role="student" />, courses: <Courses />, batches: <BatchesAdmin />,
      offers: <Coupons />, notify: <SendNotice />, reports: <Reports />, settings: <Settings />, audit: <Audit /> } : {}) };
  return <div className="mx-auto grid max-w-7xl gap-5 p-4 md:grid-cols-[180px_minmax(0,1fr)]">
    <nav className="flex content-start gap-2 overflow-x-auto md:flex-col print:hidden">{links.map(([h, t]) =>
      <a key={h} href={`#/${h}`} target={h === 'board' ? '_blank' : undefined} className={`${page === h ? 'btn' : 'btn2'} shrink-0`}>{t}</a>)}</nav>
    <main className="min-w-0">{pages[page] || <p>Page not found.</p>}</main></div>;
}
function App() {
  const [user, setUser] = useState<any>(undefined), [hash, setHash] = useState(location.hash);
  const me = () => api('/me').then(setUser, () => setUser(null));
  useEffect(() => { me(); const f = () => { setHash(location.hash); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  const [, page = '', arg] = hash.split('/');
  const site = useData('/settings').data;
  useEffect(() => { if (site) document.title = site.site_name; }, [site]);
  if (user === undefined || !site) return <p className="p-6">Loading…</p>;
  if (page === 'board' && user && user.role !== 'student') return <Whiteboard />;
  return <>
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line bg-white px-4 py-3">
      <a href="#/" className="text-xl font-extrabold text-coral-dark">{site.site_name}</a>
      <nav className="flex flex-wrap items-center gap-2"><a className="px-2 font-medium" href="#/">Courses</a><a className="px-2 font-medium" href="#/about">About</a><a className="px-2 font-medium" href="#/contact">Contact</a>
        {user ? <><a className="btn2" href="#/dashboard">Dashboard</a><button className="btn2" onClick={() => api('/logout', 'POST', {}).then(() => { setUser(null); location.hash = '#/'; })}>Log out</button></>
          : <><a className="btn2" href="#/login">Log in</a><a className="btn" href="#/register">Register</a></>}</nav>
    </header>
    {!page ? <Home user={user} site={site} /> : page === 'about' || page === 'contact' ? <Info title={page === 'about' ? 'About us' : 'Contact us'} body={site[page]} /> : page === 'login' || page === 'register' || !user ? <Login register={page === 'register'} onDone={me} />
      : <Dashboard user={user} page={page} arg={arg} />}
  </>;
}
createRoot(document.getElementById('root')!).render(<App />);
