import { useEffect, useState } from 'react';
import { api } from './ui';
import { Icon } from './site';

/** The choice is saved on the account; the browser copy is only for before login and first paint. */
export function ThemeSwitch({ user }: { user: any }) {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || 'dark');
  function apply(t: string) {
    document.documentElement.dataset.theme = t;
    try { localStorage.setItem('theme', t); } catch { /* private window */ }
    setTheme(t);
  }
  useEffect(() => { if (user?.theme) apply(user.theme); }, [user?.id, user?.theme]);
  function choose(t: string) {
    apply(t);
    if (user) { user.theme = t; api('/me/theme', 'PUT', { theme: t }).catch(() => {}); }
  }
  const next = theme === 'dark' ? 'light' : 'dark', label = `Switch to ${next} mode`;
  return <button type="button" className="fab fab-theme" aria-label={label} data-tip={label} onClick={() => choose(next)}>
    <Icon name={theme === 'dark' ? 'sun' : 'moon'} /></button>;
}
