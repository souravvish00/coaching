import { Backdrop } from './backdrop';
import { useEffect, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { api, useData, Note, Table, Status } from './ui';
import { Home, Login, Info, CoursePage, CoursesPage, Offers, Forgot, Reset } from './public';
import { Header } from './nav';
import { Footer, POLICIES } from './site';
import { FloatingActions } from './floating';
import { Home as Overview, Assignments, MyResults, Chapters } from './learn';
import { Batch } from './batch';
import { Classes, Classroom, RecordPage, Whiteboard, when } from './live';
import { People, Courses, BatchesAdmin, Library, TestSeries, SendNotice, Settings } from './admin';
import { Offers as ManageOffers, Bundles, Coupons, Payments, PaymentResult, Requests, Reports, Profile } from './shop';

function Audit() {
  const { data } = useData('/admin/audit');
  return <div className="grid gap-4"><h1>Audit log</h1><Table head={['When', 'Who', 'Action', 'Detail']}
    rows={(data || []).map((a: any) => [new Date(a.created_at).toLocaleString('en-IN'), a.name, a.action, a.detail])} /></div>;
}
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

function Dashboard({ user, page, arg, changed }: any) {
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [page, arg]);
  const admin = user.role === 'admin', staff = user.role !== 'student';
  const links = [['dashboard', 'Overview'],
    ...(admin ? [['teachers', 'Teachers'], ['students', 'Students'], ['courses', 'Courses'], ['batches', 'Batches'], ['chapters', 'Subjects'], ['requests', 'Enrolment requests']] : []),
    ['classes', 'Live classes'], ['assignments', 'Assignments'],
    ...(staff ? [['library', 'Content library'], ['recordings', 'Recordings'], ['tests', 'Test series'], ['board', 'Whiteboard']] : [['results', 'My results'], ['attendance', 'Attendance']]),
    ...(admin ? [['payments', 'Payments'], ['promotions', 'Offers'], ['bundles', 'Bundles'], ['coupons', 'Coupons'], ['notify', 'Send notice'], ['reports', 'Reports'], ['settings', 'Website settings'], ['audit', 'Audit log']]
      : user.role === 'student' ? [['payments', 'Payments']] : []),
    ['notifications', 'Notifications'], ['profile', 'Profile']];
  const pages: Record<string, ReactNode> = { dashboard: <Overview user={user} />, batch: <Batch key={arg} id={+arg} user={user} />, profile: <Profile user={user} changed={changed} />,
    classes: <Classes user={user} />, assignments: <Assignments user={user} />, room: <Classroom key={arg} id={+arg} user={user} />, notifications: <Notifications />,
    ...(staff ? { library: <Library key="all" user={user} />, recordings: <Library key="video" user={user} videos />, tests: <TestSeries />, record: <RecordPage id={+arg} /> }
      : { attendance: <MyAttendance />, results: <MyResults /> }),
    ...(user.role !== 'teacher' ? { payments: <Payments user={user} /> } : {}),
    ...(admin ? { teachers: <People key="t" role="teacher" />, students: <People key="s" role="student" />, courses: <Courses />, batches: <BatchesAdmin />, chapters: <Chapters />,
      promotions: <ManageOffers />, bundles: <Bundles />, coupons: <Coupons />, requests: <Requests />, notify: <SendNotice />, reports: <Reports />, settings: <Settings />, audit: <Audit /> } : {}) };
  return <div className="mx-auto grid max-w-7xl gap-5 p-4 md:grid-cols-[180px_minmax(0,1fr)]">
    <button className="btn2 md:hidden print:hidden" aria-expanded={menu} onClick={() => setMenu(!menu)}>☰ Menu</button>
    <nav aria-label="Dashboard" className={`${menu ? 'grid grid-cols-2' : 'hidden'} content-start gap-2 md:flex md:flex-col md:self-start md:sticky md:top-20 md:max-h-[calc(100vh-6rem)] md:overflow-y-auto print:hidden`}>{links.map(([h, t]) =>
      <a key={h} href={`#/${h}`} target={h === 'board' ? '_blank' : undefined} className={`${page === h ? 'btn' : 'btn2'} shrink-0 text-center md:text-left`}>{t}</a>)}</nav>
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
  const adminGate = page === 'admin';
  // Public pages get the full footer. Signed-in dashboard pages keep the short list of policy links.
  const dashboard = adminGate || (!!user && !['', 'home', 'courses', 'course', 'offers', 'about', 'contact', 'forgot', 'reset', 'login', 'register', ...Object.keys(POLICIES)].includes(page));
  if (page === 'board' && user && user.role !== 'student') return <Whiteboard />;
  return <>
    <Backdrop />
    <Status />
    <Header user={user} site={site} hash={hash} onLogout={() => api('/logout', 'POST', {}).then(() => { setUser(null); location.hash = '#/'; })} />
    {adminGate ? (!user ? <Login admin onDone={me} /> : user.role === 'admin' ? <Dashboard user={user} page="dashboard" changed={me} /> : <p className="p-6">This page is for the admin. Log out, then sign in with the admin account.</p>)
      : !page || page === 'home' ? <Home user={user} site={site} section={arg} /> : page === 'courses' ? <CoursesPage key={arg} user={user} query={arg} /> : page === 'course' ? <CoursePage key={arg} id={+arg} user={user} /> : page === 'offers' ? <Offers user={user} />
      : page === 'forgot' ? <Forgot /> : page === 'reset' ? <Reset token={arg} /> : page === 'about' || page === 'contact' ? <Info title={page === 'about' ? 'About us' : 'Contact us'} body={site[page]} /> : POLICIES[page] ? <Info title={POLICIES[page]} body={site[page]} />
      : page === 'login' || page === 'register' || !user ? <Login register={page === 'register'} onDone={me} />
      : page === 'payment' ? <PaymentResult key={arg} id={arg} /> : <Dashboard user={user} page={page} arg={arg} changed={me} />}
    {dashboard ? <footer className="flex flex-wrap justify-center gap-4 p-4 text-sm print:hidden">{Object.entries(POLICIES).filter(([k]) => site[k]).map(([k, t]) => <a key={k} className="underline" href={`#/${k}`}>{t}</a>)}</footer>
      : <Footer site={site} user={user} />}
    <FloatingActions user={user} site={site} />
  </>;
}
createRoot(document.getElementById('root')!).render(<App />);
