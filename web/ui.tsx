import { useCallback, useEffect, useState, type ReactNode, type FormEvent } from 'react';

export const toast = (message: string) => dispatchEvent(new CustomEvent('toast', { detail: message }));
let inflight = 0;
const busy = (d: number) => { inflight += d; dispatchEvent(new CustomEvent('busy', { detail: inflight > 0 })); };
export function Status() {
  const [loading, setLoading] = useState(false), [message, setMessage] = useState('');
  useEffect(() => {
    let timer: any;
    const b = (e: any) => setLoading(e.detail);
    const t = (e: any) => { setMessage(e.detail); clearTimeout(timer); timer = setTimeout(() => setMessage(''), 3000); };
    addEventListener('busy', b); addEventListener('toast', t);
    return () => { removeEventListener('busy', b); removeEventListener('toast', t); };
  }, []);
  return <>{loading && <div aria-label="Loading" role="progressbar" className="fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-coral" />}
    <div aria-live="polite" className="fixed bottom-4 right-4 z-50">{message && <p className="card font-semibold text-good shadow-lg">{message}</p>}</div></>;
}
export async function api(path: string, method = 'GET', body?: unknown) {
  busy(1);
  try { return await send(path, method, body); } finally { busy(-1); }
}
async function send(path: string, method: string, body?: unknown) {
  const raw = body instanceof Blob;
  const r = await fetch('/api' + path, {
    method,
    headers: body ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' } : {},
    body: raw ? body : body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}
export function useData(path: string) {
  const [data, setData] = useState<any>(null), [error, setError] = useState('');
  const load = useCallback(() => api(path).then((d) => { setData(d); setError(''); }, (e) => setError(e.message)), [path]);
  useEffect(() => { setData(null); load(); }, [load]);
  return { data, error, load };
}
export const Note = ({ error, ok }: { error?: string; ok?: string }) =>
  error ? <p role="alert" className="text-bad font-medium">{error}</p> : ok ? <p role="status" className="text-good font-medium">{ok}</p> : null;

/** Form that collects named fields, shows errors, and blocks double submit. */
export function Form({ onSubmit, submit, children, className = 'grid gap-3' }:
  { onSubmit: (v: any) => Promise<unknown>; submit: string; children: ReactNode; className?: string }) {
  const [error, setError] = useState(''), [ok, setOk] = useState(''), [busy, setBusy] = useState(false);
  async function go(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true); setError(''); setOk('');
    try { await onSubmit(Object.fromEntries(new FormData(form))); setOk('Saved'); form.reset(); }
    catch (x: any) { setError(x.message); }
    setBusy(false);
  }
  return <form onSubmit={go} className={className}>{children}
    <button className="btn" disabled={busy}>{busy ? 'Please wait…' : submit}</button><Note error={error} ok={ok} /></form>;
}
export const Field = ({ label, ...p }: any) => <label className="grid gap-1 text-sm font-medium">{label}<input name={p.name} required {...p} /></label>;
export const Table = ({ head, rows }: { head: string[]; rows?: ReactNode[][] }) => (
  <div className="card overflow-x-auto !p-0"><table className="w-full text-left text-sm">
    <thead className="bg-peach"><tr>{head.map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
    <tbody>{rows?.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="p-3">{c}</td>)}</tr>)}</tbody>
  </table>{!rows ? <p className="p-4 text-muted">Loading…</p> : !rows.length && <p className="p-4 text-muted">Nothing here yet.</p>}</div>
);
