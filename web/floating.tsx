/** Fixed buttons on the right edge: home, call, WhatsApp, and the light/dark toggle below them. */
import { Icon, again, contactInfo } from './site';
import { ThemeSwitch } from './theme';

export function FloatingActions({ user, site }: { user: any; site: any }) {
  const c = contactInfo(site.contact);
  /** A button without a number is hidden from visitors. The admin sees it greyed out, with a link to fix it. */
  const button = (kind: string, icon: string, href: string, label: string, missing: string, external = false) => href
    ? <a className={`fab fab-${kind}`} href={href} aria-label={label} data-tip={label} {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}><Icon name={icon} /></a>
    : user?.role === 'admin' && <a className="fab fab-off" href="#/settings" aria-label={missing} data-tip={missing}><Icon name={icon} /></a>;
  return <div role="group" aria-label="Quick actions" className="fixed bottom-20 right-2 z-10 flex flex-col gap-2 sm:right-3 sm:gap-3 print:hidden">
    <a className="fab fab-school" href="#/" onClick={again('#/')} aria-label={`${site.site_name} home`} data-tip={`${site.site_name} home`}><Icon name="school" /></a>
    {button('call', 'phone', c.tel, `Call ${c.phone}`, 'Add a phone number in Website settings')}
    {c.whatsapp ? button('chat', 'chat', `https://wa.me/${c.whatsapp}?text=${encodeURIComponent(`Hello ${site.site_name}, I would like to know more about your courses.`)}`, 'Chat on WhatsApp', '', true)
      /* No number yet: the button stays visible and says honestly where it goes. */
      : <a className="fab fab-chat" href={user?.role === 'admin' ? '#/settings' : '#/contact'} aria-label={user?.role === 'admin' ? 'Add a WhatsApp number in Website settings' : 'Contact us'}
        data-tip={user?.role === 'admin' ? 'Add a WhatsApp number in Website settings' : 'Contact us'}><Icon name="chat" /></a>}
    <ThemeSwitch user={user} />
  </div>;
}
