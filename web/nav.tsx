/** Site header: desktop mega menu and the phone/tablet accordion, both built from the same menu data. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { api, useData } from './ui';
import { Icon, again } from './site';

type Item = { label: string; href: string; icon?: string; children?: Group[] };
type Group = { title: string; items: Item[] };
type Menu = { label: string; icon?: string; href?: string; groups?: Group[] };

export const coursesLink = (filters: Record<string, string> = {}) => {
  const q = new URLSearchParams(filters).toString();
  return q ? `#/courses/${q}` : '#/courses';
};
const unique = (list: string[]) => [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
export const subjectsOf = (c: any): string[] => String(c.subjects || '').split(',').map((s) => s.trim()).filter(Boolean);
const courseItem = (c: any): Item => ({ label: c.title, href: `#/course/${c.id}` });

/** Every entry comes from real published courses, bundles and settings, so no link leads to an empty page. */
function menus(courses: any[], bundles: any[], site: any): Menu[] {
  const group = (title: string, items: Item[]): Group[] => (items.length ? [{ title, items }] : []);
  const classes = unique(courses.map((c) => c.class_level)), boards = unique(courses.map((c) => c.board));
  const categories = unique(courses.map((c) => c.category)), subjects = unique(courses.flatMap(subjectsOf));
  /** Second level: the matching courses, in one column for each value of `split`. */
  const drill = (key: string, value: string, split: 'board' | 'class_level'): Group[] => {
    const mine = courses.filter((c) => c[key] === value);
    return unique(mine.map((c) => c[split])).map((v) => {
      const title = split === 'board' ? `${v} Board` : `Class ${v}`, list = mine.filter((c) => c[split] === v);
      return { title, items: [...list.slice(0, 5).map(courseItem), { label: `View all ${title}`, href: coursesLink({ [key]: value, [split]: v }) }] };
    });
  };
  const popular = courses.filter((c) => c.enrolled > 0).sort((a, b) => b.enrolled - a.enrolled).slice(0, 5);
  const discounted = courses.filter((c) => c.final_price < c.price);

  const list: Menu[] = [{ label: 'Courses', icon: 'book', groups: [
    ...group('Browse', [{ label: 'All courses', href: '#/courses', icon: 'book' }, { label: 'Offers', href: '#/offers', icon: 'tag' },
      ...(bundles.length ? [{ label: 'Course bundles', href: '#/offers', icon: 'cap' }] : [])]),
    ...group(popular.length ? 'Popular courses' : 'Courses', (popular.length ? popular : courses.slice(0, 5)).map(courseItem)),
    ...group('Subjects', subjects.slice(0, 8).map((s) => ({ label: s, href: coursesLink({ subject: s }) }))),
  ] }];
  if (classes.length) list.push({ label: 'Courses by Class', icon: 'cap', groups: [{ title: 'Choose your class', items: classes.map((v) =>
    ({ label: `Class ${v}`, href: coursesLink({ class_level: v }), icon: 'cap', children: drill('class_level', v, 'board') })) }] });
  if (boards.length || categories.length) list.push({ label: 'Courses by Target', icon: 'target', groups: [
    ...group('Board', boards.map((v) => ({ label: `${v} Board`, href: coursesLink({ board: v }), icon: 'target', children: drill('board', v, 'class_level') }))),
    ...group('Goal', categories.map((v) => ({ label: v, href: coursesLink({ category: v }), icon: 'target', children: drill('category', v, 'class_level') }))),
  ] });
  const offerGroups = [...group('Discounted courses', discounted.slice(0, 6).map(courseItem)),
    ...group('Bundles', bundles.slice(0, 6).map((b) => ({ label: b.title, href: '#/offers' })))];
  list.push(offerGroups.length ? { label: 'Offers', icon: 'tag', groups: [...offerGroups, { title: 'More', items: [{ label: 'See all offers', href: '#/offers', icon: 'tag' }] }] }
    : { label: 'Offers', icon: 'tag', href: '#/offers' });
  list.push({ label: 'About Us', icon: 'info', groups: [{ title: site.site_name, items: [
    { label: 'About us', href: '#/about', icon: 'info' }, { label: 'Why study with us', href: '#/home/why', icon: 'chart' },
    ...(/[^|\n]\s*\|\s*[^|\n]/.test(site.testimonials) ? [{ label: 'Student testimonials', href: '#/home/testimonials', icon: 'chat' }] : []),
    { label: 'Frequently asked questions', href: '#/home/faq', icon: 'info' },
  ] }] });
  list.push({ label: 'Contact Us', icon: 'phone', href: '#/contact' });
  return list;
}

const Row = ({ item, close }: { item: Item; close: () => void }) =>
  <a href={item.href} className="menu-row" onClick={() => { close(); again(item.href)(); }}>
    {item.icon && <Icon name={item.icon} className="h-4 w-4 text-coral-dark" />}<span>{item.label}</span></a>;
const Column = ({ title, children }: { title: string; children: ReactNode }) =>
  <div className="min-w-0"><p className="menu-title">{title}</p><div className="grid gap-0.5">{children}</div></div>;

/** One dropdown. Items with a second level show it in the area to the right. */
function Panel({ menu, close }: { menu: Menu; close: () => void }) {
  const nested = menu.groups!.flatMap((g) => g.items).filter((i) => i.children);
  const [active, setActive] = useState('');
  const current = nested.find((i) => i.label === active) || nested[0];
  const timer = useRef<any>(0);
  // A short pause, so crossing other rows on the way to the second level does not switch it.
  const aim = (label: string) => { clearTimeout(timer.current); timer.current = setTimeout(() => setActive(label), 120); };
  if (!current) return <div className="mx-auto grid max-w-6xl grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-6 p-6">
    {menu.groups!.map((g) => <Column key={g.title} title={g.title}>{g.items.map((i) => <Row key={i.label} item={i} close={close} />)}</Column>)}</div>;
  return <div className="mx-auto grid max-w-6xl grid-cols-[230px_minmax(0,1fr)] gap-6 p-6">
    <div className="grid content-start gap-4 border-r border-line pr-4">{menu.groups!.map((g) => <Column key={g.title} title={g.title}>
      {g.items.map((i) => <button key={i.label} type="button" aria-expanded={current === i} className="menu-row justify-between aria-expanded:bg-peach"
        onPointerEnter={(e) => e.pointerType === 'mouse' && aim(i.label)} onPointerLeave={() => clearTimeout(timer.current)} onClick={() => setActive(i.label)}>
        <span className="flex items-center gap-2">{i.icon && <Icon name={i.icon} className="h-4 w-4 text-coral-dark" />}{i.label}</span><Icon name="right" className="h-4 w-4" /></button>)}
    </Column>)}</div>
    <div className="grid content-start gap-4">
      <a className="justify-self-start font-semibold text-coral-dark hover:underline" href={current.href} onClick={close}>All {current.label} courses →</a>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-6">
        {current.children!.map((g) => <Column key={g.title} title={g.title}>{g.items.map((i) => <Row key={i.href + i.label} item={i} close={close} />)}</Column>)}</div>
    </div>
  </div>;
}

function Accordion({ label, icon, children }: { label: string; icon?: string; children: ReactNode }) {
  return <details className="acc"><summary className="menu-row min-h-11 cursor-pointer list-none justify-between">
    <span className="flex items-center gap-2">{icon && <Icon name={icon} className="h-4 w-4 text-coral-dark" />}{label}</span>
    <Icon name="down" className="chevron h-4 w-4" /></summary>
    <div className="ml-3 border-l border-line pl-2">{children}</div></details>;
}
const Mobile = ({ groups, close }: { groups: Group[]; close: () => void }) => <>{groups.map((g) => <div key={g.title} className="py-1">
  <p className="menu-title px-3">{g.title}</p>{g.items.map((i) => i.children
    ? <Accordion key={i.label} label={i.label}><a className="menu-row min-h-11 font-semibold text-coral-dark" href={i.href} onClick={close}>All {i.label} courses</a><Mobile groups={i.children} close={close} /></Accordion>
    : <a key={i.href + i.label} className="menu-row min-h-11" href={i.href} onClick={() => { close(); again(i.href)(); }}>{i.label}</a>)}</div>)}</>;

export function Header({ user, site, hash, onLogout }: { user: any; site: any; hash: string; onLogout: () => void }) {
  const courses = useData('/courses'), bundles = useData('/bundles');
  const list = menus(courses.data || [], bundles.data || [], site);
  const [open, setOpen] = useState(''), [drawer, setDrawer] = useState(false);
  const timer = useRef<any>(0), byHover = useRef(false), root = useRef<HTMLElement>(null);
  const close = () => { clearTimeout(timer.current); setOpen(''); setDrawer(false); };
  useEffect(close, [hash]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      const focused = document.activeElement?.closest('[data-menu]');
      if (focused) focused.querySelector<HTMLElement>('button')?.focus();
      close();
    };
    const outside = (e: Event) => { if (!root.current?.contains(e.target as Node)) close(); };
    addEventListener('keydown', key); addEventListener('pointerdown', outside);
    return () => { removeEventListener('keydown', key); removeEventListener('pointerdown', outside); clearTimeout(timer.current); };
  }, []);
  /** Picks up newly published courses and bundles without reloading the page. */
  const refresh = () => { api('/courses').then(() => { courses.load(); bundles.load(); }, () => {}); };
  const show = (label: string) => { clearTimeout(timer.current); setOpen(label); };

  const account = (block: boolean) => {
    const cls = block ? ' min-h-11 text-center' : ' whitespace-nowrap';
    return user ? <><a className={'btn2' + cls} href="#/dashboard" onClick={close}>Dashboard</a><button className={'btn2' + cls} onClick={() => { close(); onLogout(); }}>Log out</button></>
      : <><a className={'btn2' + cls} href="#/login" onClick={close}>Log in</a><a className={'btn' + cls} href="#/register" onClick={close}>Register</a></>;
  };
  return <header ref={root} className="sticky top-0 z-20 border-b border-line bg-white print:hidden">
    <div className="mx-auto flex h-17 max-w-7xl items-center justify-between gap-3 px-4">
      <a href="#/" onClick={() => { close(); again('#/')(); }} className="flex min-w-0 items-center gap-2 text-lg font-extrabold text-coral-dark sm:text-xl">
        <img src="/logo.svg" alt="Ohm Shine logo" className="h-11 w-11 shrink-0" /><span className="truncate lg:max-xl:sr-only">{site.site_name}</span></a>
      <nav aria-label="Main" className="hidden self-stretch lg:block"><ul className="flex h-full">
        {list.map((m) => <li key={m.label} data-menu className="flex"
          onPointerEnter={(e) => { if (e.pointerType !== 'mouse') return; clearTimeout(timer.current);
            if (!m.groups) { timer.current = setTimeout(() => setOpen(''), 120); return; }
            timer.current = setTimeout(() => { byHover.current = true; setOpen(m.label); }, open ? 120 : 60); }}
          onPointerLeave={(e) => { if (e.pointerType !== 'mouse') return; clearTimeout(timer.current); timer.current = setTimeout(() => setOpen(''), 250); }}
          onBlur={(e) => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen((o) => (o === m.label ? '' : o)); }}>
          {m.groups ? <button type="button" className="nav-link" aria-expanded={open === m.label}
              onClick={() => { if (open === m.label && !byHover.current) setOpen(''); else { byHover.current = false; refresh(); show(m.label); } }}>
              {m.label}<Icon name="down" className="h-3.5 w-3.5" /></button>
            : <a className="nav-link" href={m.href} aria-current={hash === m.href ? 'page' : undefined} onClick={close}>{m.label}</a>}
          {m.groups && <div className="mega" data-open={open === m.label} tabIndex={-1}><Panel menu={m} close={close} /></div>}
        </li>)}</ul></nav>
      <div className="flex items-center gap-2">
        <div className="hidden items-center gap-2 sm:flex">{account(false)}</div>
        <button type="button" className="btn2 !px-2.5 lg:hidden" aria-label={drawer ? 'Close menu' : 'Open menu'} aria-expanded={drawer} aria-controls="drawer"
          onClick={() => { if (!drawer) refresh(); setDrawer(!drawer); }}><Icon name={drawer ? 'close' : 'menu'} /></button>
      </div>
    </div>
    {drawer && <nav id="drawer" aria-label="Main" className="drawer lg:hidden">
      {list.map((m) => m.groups
        ? <Accordion key={m.label} label={m.label} icon={m.icon}><Mobile groups={m.groups} close={close} /></Accordion>
        : <a key={m.label} className="menu-row min-h-11" href={m.href} onClick={close}>{m.icon && <Icon name={m.icon} className="h-4 w-4 text-coral-dark" />}{m.label}</a>)}
      <div className="mt-3 grid grid-cols-2 gap-2 sm:hidden">{account(true)}</div>
    </nav>}
  </header>;
}
