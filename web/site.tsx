/** Pieces shared by the header, floating buttons, home page and footer. */
import { useData } from './ui';

const PATHS: Record<string, string> = {
  school: 'M3 21h18M5 21V10l7-5 7 5v11M10 21v-5h4v5M12 5V2h4v2h-4',
  phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2',
  chat: 'M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 21l2-5.2A8.5 8.5 0 1 1 21 11.5ZM8.5 11.5h.01M12.5 11.5h.01M16.5 11.5h.01',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8ZM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z',
  book: 'M12 6c-2-1.500-5-2-9-1.500v14c4-.500 7 0 9 1.500 2-1.500 5-2 9-1.500v-14c-4-.500-7 0-9 1.500Zm0 0v14',
  cap: 'M2 9l10-5 10 5-10 5L2 9Zm4 2.500V16c3 3 9 3 12 0v-4.500M22 9v6',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4a5 5 0 1 0 0 10 5 5 0 0 0 0-10Zm0 4a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z',
  tag: 'M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9ZM7.500 7.500h.01',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 8v6M12 7.500h.01',
  play: 'M4 5h16v14H4V5Zm6 4v6l5-3-5-3Z',
  chart: 'M4 20V4M4 20h16M8 16v-4M12 16V8M16 16v-6',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
};
export const Icon = ({ name, className = 'h-5 w-5' }: { name: string; className?: string }) =>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={'shrink-0 ' + className}><path d={PATHS[name]} /></svg>;

/** Scrolls to a section when its link is clicked again (the address does not change, so nothing else would). */
export const again = (href: string) => () => {
  if (location.hash !== href && !(href === '#/' && !location.hash)) return;
  const section = href.startsWith('#/home/') && document.getElementById(href.slice(7));
  if (section) section.scrollIntoView({ behavior: 'smooth' }); else scrollTo({ top: 0, behavior: 'smooth' });
};

const MOBILE = /(?<!\d)(?:\+91[\s-]?|91[\s-]|0)?[6-9](?:[\s-]?\d){9}(?!\d)/;
const LANDLINE = /(?<!\d)0\d{2,4}[\s-]?\d{6,8}(?!\d)/;
const dial = (n: string) => {
  const d = n.replace(/\D/g, '');
  return d.length === 10 && !d.startsWith('0') ? '91' + d : d.startsWith('0') ? '91' + d.slice(1) : d;
};
/**
 * The website settings have one free-text "Contact details" box, so the numbers, email and social links are read from it.
 * A line mentioning WhatsApp, for example "WhatsApp: 98765 43210", wins; otherwise the first mobile number is used.
 */
export function contactInfo(text = '') {
  const lines = text.split('\n'), find = (l?: string) => l?.match(MOBILE)?.[0] || l?.match(LANDLINE)?.[0] || '';
  const wa = find(lines.find((l) => /whats\s*app/i.test(l) && find(l)));
  const phone = find(lines.find((l) => !/whats\s*app/i.test(l) && find(l))) || wa;
  const chat = wa || text.match(MOBILE)?.[0] || '';
  const social = [...text.matchAll(/https?:\/\/(?:www\.)?(facebook|instagram|youtube|youtu\.be|t\.me|twitter|x|linkedin)(?:\.com)?\/[^\s,|]*/gi)]
    .map((m) => ({ url: m[0], name: ({ facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', 'youtu.be': 'YouTube', 't.me': 'Telegram', twitter: 'X', x: 'X', linkedin: 'LinkedIn' } as any)[m[1].toLowerCase()] }));
  return {
    phone, tel: phone && 'tel:+' + dial(phone), whatsapp: chat && dial(chat),
    email: text.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/)?.[0] || '', social,
    text: social.reduce((t, s) => t.replace(s.url, ''), text).split('\n').filter((l) => !/^\s*[\w ]*:?\s*$/.test(l)).join('\n'),
  };
}

export const POLICIES: Record<string, string> = { privacy: 'Privacy policy', terms: 'Terms and conditions', refunds: 'Refund and cancellation policy' };

export function Footer({ site, user }: { site: any; user: any }) {
  const { data } = useData('/courses'), c = contactInfo(site.contact);
  const column = (title: string, links: [string, string][]) => <nav aria-label={title}><h2 className="foot-title">{title}</h2>
    <ul className="mt-3 grid gap-2">{links.map(([href, t]) => <li key={href}><a className="text-muted hover:text-coral-dark hover:underline" href={href} onClick={again(href)}>{t}</a></li>)}</ul></nav>;
  const policies = Object.entries(POLICIES).filter(([k]) => site[k]);
  return <footer className="mt-10 border-t border-line bg-white text-sm print:hidden">
    <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
      <div><a href="#/" onClick={again('#/')} className="flex items-center gap-2 text-lg font-extrabold text-coral-dark"><img src="/logo.svg" alt="" className="h-10 w-10" />{site.site_name}</a>
        <p className="mt-3 text-muted">{site.subtitle}</p></div>
      {column('Explore', [['#/', 'Home'], ['#/courses', 'All courses'], ['#/offers', 'Offers and bundles'], ['#/about', 'About us'], ['#/contact', 'Contact us'],
        ...(user ? [['#/dashboard', 'Dashboard']] : [['#/login', 'Log in'], ['#/register', 'Register']]) as [string, string][]])}
      {data?.length ? column('Courses', data.slice(0, 6).map((x: any) => [`#/course/${x.id}`, x.title])) : null}
      <div className="min-w-0"><h2 className="foot-title">Contact</h2>
        {c.text && <p className="mt-3 whitespace-pre-wrap break-words text-muted">{c.text}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          {c.tel && <a className="btn2" href={c.tel}>Call us</a>}
          {c.email && <a className="btn2" href={`mailto:${c.email}`}>Email us</a>}
          {c.social.map((s) => <a key={s.url} className="btn2" href={s.url} target="_blank" rel="noopener noreferrer">{s.name}</a>)}
          {!c.text && !c.tel && !c.email && <a className="btn2" href="#/contact">Contact us</a>}
        </div></div>
    </div>
    <div className="border-t border-line px-4 py-4"><div className="mx-auto flex max-w-6xl flex-wrap justify-between gap-3 text-muted">
      <span>© {new Date().getFullYear()} {site.site_name}</span>
      <span className="flex flex-wrap gap-4">{policies.map(([k, t]) => <a key={k} className="underline" href={`#/${k}`}>{t}</a>)}</span></div></div>
  </footer>;
}
