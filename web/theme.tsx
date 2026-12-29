import { useEffect, useState } from 'react';
import { api } from './ui';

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
  return <div className="flex gap-1" role="group" aria-label="Colour theme">
    {[['light', '☀️', 'Light mode'], ['dark', '🌙', 'Dark mode']].map(([t, icon, label]) =>
      <button key={t} aria-label={label} title={label} aria-pressed={theme === t} onClick={() => choose(t)}
        className={`cursor-pointer rounded-lg border px-2 py-1 ${theme === t ? 'border-coral-dark bg-peach' : 'border-line'}`}>{icon}</button>)}
  </div>;
}
