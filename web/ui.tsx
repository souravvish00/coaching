import { useCallback, useEffect, useState, type ReactNode, type FormEvent } from 'react';

export async function api(path: string, method = 'GET', body?: unknown) {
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
export const Table = ({ head, rows }: { head: string[]; rows: ReactNode[][] }) => (
  <div className="card overflow-x-auto !p-0"><table className="w-full text-left text-sm">
    <thead className="bg-peach"><tr>{head.map((h) => <th key={h} className="p-3">{h}</th>)}</tr></thead>
    <tbody>{rows.map((r, i) => <tr key={i} className="border-t border-line">{r.map((c, j) => <td key={j} className="p-3">{c}</td>)}</tr>)}</tbody>
  </table>{!rows.length && <p className="p-4 text-muted">Nothing here yet.</p>}</div>
);
