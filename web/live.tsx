import { useEffect, useRef, useState } from 'react';
import { api, useData, Note, Form, Field, Table } from './ui';
import { upload } from './batch';

export const when = (d: string) => new Date(d).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
/** Value for <input type="datetime-local"> in the viewer's own time zone. */
export const local = (d?: string | null) => d ? new Date(+new Date(d) - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
export const BatchSelect = ({ list, value }: any) => <label className="grid gap-1 text-sm font-medium">Batch
  <select name="batch_id" defaultValue={value} required key={list?.length}>{list?.map((b: any) => <option key={b.id} value={b.id}>{b.title} · {b.name}</option>)}</select></label>;

/** Records the screen (or a tab) with the microphone, then uploads it into the batch library. */
export function Recorder({ batch, subject, title }: { batch: number; subject: string; title: string }) {
  const [state, setState] = useState<'idle' | 'recording' | 'saving' | 'done' | 'failed'>('idle');
  const [info, setInfo] = useState(''), [error, setError] = useState(''), [seconds, setSeconds] = useState(0);
  const rec = useRef<MediaRecorder | null>(null), file = useRef<File | null>(null), copy = useRef('');
  useEffect(() => {
    if (state !== 'recording' && state !== 'saving' && state !== 'failed') return;
    const warn = (e: Event) => e.preventDefault();
    addEventListener('beforeunload', warn);
    const t = state === 'recording' ? setInterval(() => setSeconds((s) => s + 1), 1000) : undefined;
    return () => { removeEventListener('beforeunload', warn); clearInterval(t); };
  }, [state]);
  useEffect(() => () => { if (rec.current?.state === 'recording') rec.current.stop(); }, []);

  async function save() {
    setState('saving'); setError('');
    try {
      await upload(file.current!, batch, { title, subject, chapter: 'Recorded classes' }, (n) => setInfo(`Uploading ${n}%`));
      setState('done'); setInfo('Saved. Review it under Recordings, then publish it.');
    } catch (e: any) { setState('failed'); setError(e.message); }
  }
  async function start() {
    setError(''); setInfo(''); setSeconds(0);
    const open: MediaStream[] = [];
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }); open.push(screen);
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true }); open.push(mic);
      const ctx = new AudioContext(), mix = ctx.createMediaStreamDestination();
      for (const s of open) if (s.getAudioTracks().length) ctx.createMediaStreamSource(s).connect(mix);
      const chunks: Blob[] = [];
      const r = new MediaRecorder(new MediaStream([...screen.getVideoTracks(), ...mix.stream.getAudioTracks()]),
        { mimeType: 'video/webm', videoBitsPerSecond: 1_000_000 });
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        open.forEach((s) => s.getTracks().forEach((t) => t.stop())); ctx.close();
        file.current = new File(chunks, `${title.replace(/[^\p{L}\p{N} ]/gu, '')} ${Date.now()}.webm`, { type: 'video/webm' });
        copy.current = URL.createObjectURL(file.current);
        save();
      };
      screen.getVideoTracks()[0].onended = () => r.state === 'recording' && r.stop(); // browser "Stop sharing"
      r.start(1000); rec.current = r; setState('recording');
    } catch (e: any) {
      open.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      setError('Recording did not start. Allow screen and microphone access. ' + e.message);
    }
  }
  return <div className="card grid gap-2"><h2>Recording</h2>
    <p className="text-sm text-muted">Use Chrome or Edge on a computer. Pick the tab or screen you teach from and keep this page open.</p>
    {state === 'recording' ? <>
      <p role="status" className="font-bold text-bad">● REC {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</p>
      <button className="btn" onClick={() => rec.current!.stop()}>Stop and save</button></>
      : state !== 'saving' && <button className="btn2" onClick={start}>Start recording</button>}
    {info && <p role="status">{info}</p>}<Note error={error} />
    {state === 'failed' && <button className="btn" onClick={save}>Retry upload</button>}
    {(state === 'failed' || state === 'done') && <a className="underline" href={copy.current} download={file.current?.name}>Keep a copy on this computer</a>}
  </div>;
}

const loadLiveKit = () => new Promise<any>((ok, no) => {
  const w = window as any;
  if (w.LivekitClient) return ok(w.LivekitClient);
  const s = document.createElement('script');
  s.src = 'https://cdn.jsdelivr.net/npm/livekit-client@2.22.0/dist/livekit-client.umd.min.js';
  s.onload = () => ok(w.LivekitClient); s.onerror = () => no(new Error('Could not load the classroom. Check your connection.'));
  document.body.appendChild(s);
});

export function Classroom({ id, user }: { id: number; user: any }) {
  const { data, error } = useData('/classes');
  const stage = useRef<HTMLDivElement>(null), room = useRef<any>(null);
  const [status, setStatus] = useState('Connecting…'), [people, setPeople] = useState<any[]>([]), [chat, setChat] = useState<string[]>([]);
  const [on, setOn] = useState<any>({}), [canPublish, setCan] = useState(false), [problem, setProblem] = useState(''), [mins, setMins] = useState(0);
  const staff = user.role !== 'student', cls = data?.classes.find((c: any) => c.id === id);
  useEffect(() => {
    let gone = false;
    const timer = setInterval(() => setMins((m) => m + 1), 60000);
    (async () => {
      const j = await api(`/classes/${id}/join`, 'POST', {});
      if (j.external) return setStatus('This class uses an external meeting link.');
      const LK = await loadLiveKit();
      if (gone) return;
      const r = new LK.Room({ adaptiveStream: true, dynacast: true }); room.current = r;
      const refresh = () => setPeople([r.localParticipant, ...r.remoteParticipants.values()].map((p: any) => ({ id: p.identity, name: p.name || p.identity, me: p === r.localParticipant })));
      r.on(LK.RoomEvent.TrackSubscribed, (track: any) => {
        const el = track.attach();
        el.className = track.kind === 'video' ? 'w-full rounded-xl bg-ink' : '';
        stage.current?.appendChild(el);
      }).on(LK.RoomEvent.TrackUnsubscribed, (track: any) => track.detach().forEach((el: Element) => el.remove()))
        .on(LK.RoomEvent.LocalTrackPublished, (pub: any) => {
          if (pub.track?.kind !== 'video') return; // never play your own microphone back
          const el = pub.track.attach(); el.className = 'w-full rounded-xl bg-ink'; stage.current?.appendChild(el);
        }).on(LK.RoomEvent.LocalTrackUnpublished, (pub: any) => pub.track?.detach().forEach((el: Element) => el.remove()))
        .on(LK.RoomEvent.ParticipantPermissionsChanged, (_old: any, p: any) => {
          if (p !== r.localParticipant) return;
          setCan(!!p.permissions?.canPublish); if (!p.permissions?.canPublish) setOn({});
        })
        .on(LK.RoomEvent.ParticipantConnected, refresh).on(LK.RoomEvent.ParticipantDisconnected, refresh)
        .on(LK.RoomEvent.ConnectionStateChanged, (s: string) => setStatus(s))
        .on(LK.RoomEvent.DataReceived, (bytes: Uint8Array, p: any) => setChat((c) => [...c, `${p?.name || 'Guest'}: ${new TextDecoder().decode(bytes).slice(0, 500)}`]));
      await r.connect(j.url, j.token);
      if (gone) return r.disconnect();
      setCan(j.canPublish); setStatus('connected'); refresh();
    })().catch((e) => setStatus(e.message));
    return () => { gone = true; clearInterval(timer); room.current?.disconnect(); };
  }, [id]);
  async function toggle(kind: 'Microphone' | 'Camera' | 'ScreenShare') {
    try {
      const p = room.current.localParticipant, next = !on[kind];
      await p[`set${kind}Enabled`](next); setOn({ ...on, [kind]: next }); setProblem('');
    } catch (e: any) { setProblem(e.message); }
  }
  return <div className="grid gap-4"><h1>{cls?.title || 'Live class'}</h1>
    <p role="status">Connection: <b>{status}</b> · {mins} min</p><Note error={error || problem} />
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
      <div className="grid content-start gap-3">
        <div ref={stage} className="card grid min-h-64 gap-3" />
        <div className="flex flex-wrap gap-2">
          {canPublish && (['Microphone', 'Camera', 'ScreenShare'] as const).map((k) =>
            <button key={k} className={on[k] ? 'btn' : 'btn2'} onClick={() => toggle(k)}>{k === 'ScreenShare' ? 'Screen share' : k} {on[k] ? 'on' : 'off'}</button>)}
          <button className="btn2" onClick={() => stage.current?.requestFullscreen()}>Full screen</button>
          {staff && <a className="btn2" href="#/board" target="_blank">Open whiteboard</a>}
        </div>
        {staff && cls && <Recorder batch={cls.batch_id} subject={cls.subject} title={cls.title} />}
      </div>
      <aside className="grid content-start gap-3">
        <div className="card"><h2>People ({people.length})</h2><ul className="max-h-60 overflow-auto text-sm">{people.map((p, i) => <li key={p.id || i} className="flex flex-wrap items-center gap-2 py-1">{p.name}
          {staff && !p.me && (['mute', 'allow', 'remove'] as const).map((a) => <button key={a} className="cursor-pointer text-xs capitalize underline"
            onClick={() => api(`/classes/${id}/moderate`, 'POST', { identity: p.id, action: a }).then(() => setProblem(''), (e) => setProblem(e.message))}>{a}</button>)}</li>)}</ul></div>
        <div className="card grid gap-2"><h2>Chat</h2><ul className="max-h-60 overflow-auto text-sm">{chat.map((m, i) => <li key={i}>{m}</li>)}</ul>
          <Form submit="Send" onSubmit={async (v) => {
            if (!room.current) throw new Error('Not connected');
            await room.current.localParticipant.publishData(new TextEncoder().encode(v.message), { reliable: true });
            setChat((c) => [...c, `You: ${v.message}`]);
          }}><input name="message" aria-label="Message" maxLength={500} required /></Form></div>
      </aside>
    </div></div>;
}

export function Classes({ user }: any) {
  const { data, error, load } = useData('/classes'), batches = useData('/batches');
  const [edit, setEdit] = useState<any>(null), [roll, setRoll] = useState<any>(null), [msg, setMsg] = useState('');
  const staff = user.role !== 'student';
  const act = (p: Promise<any>) => p.then(() => { setMsg(''); load(); }, (e) => setMsg(e.message));
  async function join(c: any) {
    if (!c.external) return void (location.hash = `#/room/${c.id}`);
    const tab = window.open('', '_blank'); // opened during the click so it is not blocked
    try { const j = await api(`/classes/${c.id}/join`, 'POST', {}); tab!.opener = null; tab!.location.href = j.external; }
    catch (e: any) { tab?.close(); setMsg(e.message); }
  }
  return <div className="grid gap-4"><h1>Live classes</h1><Note error={error || msg} />
    {staff && <div className="card"><h2 className="mb-2">{edit ? 'Edit class' : 'Schedule a class'}</h2>
      {data && !data.builtIn && <p className="mb-2 text-sm text-muted">The built-in classroom is not set up, so paste a Zoom or Google Meet link.</p>}
      <Form key={edit?.id || 'new'} submit={edit ? 'Save class' : 'Schedule'} onSubmit={async (v) => {
        const body = { ...v, starts_at: new Date(v.starts_at).toISOString(), students_can_speak: !!v.students_can_speak };
        await api(edit ? `/classes/${edit.id}` : '/classes', edit ? 'PATCH' : 'POST', body); setEdit(null); load();
      }}>
        <div className="grid gap-3 sm:grid-cols-2">{!edit && <BatchSelect list={batches.data} />}
          <Field label="Class title" name="title" defaultValue={edit?.title} /><Field label="Subject" name="subject" defaultValue={edit?.subject} />
          <Field label="Date and time" name="starts_at" type="datetime-local" defaultValue={local(edit?.starts_at)} />
          <Field label="Description" name="description" required={false} defaultValue={edit?.description} />
          <Field label="Meeting link (optional with built-in classroom)" name="meeting_url" type="url" required={false} defaultValue={edit?.meeting_url || ''} /></div>
        <label className="flex gap-2 text-sm"><input type="checkbox" name="students_can_speak" defaultChecked={edit?.students_can_speak} /> Students may use mic and camera</label>
      </Form>{edit && <button className="btn2 mt-2" onClick={() => setEdit(null)}>Cancel editing</button>}</div>}
    <Table head={['When', 'Class', 'Course', 'Status', 'Actions']} rows={(data?.classes || []).map((c: any) => [when(c.starts_at), `${c.title} (${c.subject})`, `${c.course} · ${c.batch}`, c.status,
      <div className="flex flex-wrap gap-2">
        {c.status === 'live' && <button className="btn" onClick={() => join(c)}>Join</button>}
        {staff && c.status === 'scheduled' && <><button className="btn" onClick={() => act(api(`/classes/${c.id}`, 'PATCH', { status: 'live' }))}>Start class</button>
          <button className="btn2" onClick={() => setEdit(c)}>Edit</button>
          <button className="btn2 text-bad" onClick={() => confirm('Cancel this class?') && act(api(`/classes/${c.id}`, 'PATCH', { status: 'cancelled' }))}>Cancel</button></>}
        {staff && c.status === 'live' && <button className="btn2" onClick={() => confirm('End the class for everyone?') && act(api(`/classes/${c.id}`, 'PATCH', { status: 'ended' }))}>End class</button>}
        {staff && c.status !== 'cancelled' && <button className="btn2" onClick={() => setRoll(c)}>Attendance</button>}
        {staff && c.status !== 'cancelled' && c.external && <a className="btn2" href={`#/record/${c.id}`}>Record</a>}
      </div>])} />
    {roll && <Roll key={roll.id} cls={roll} close={() => setRoll(null)} />}
  </div>;
}
function Roll({ cls, close }: any) {
  const { data, error, load } = useData(`/classes/${cls.id}/attendance`);
  return <div className="card grid gap-2"><div className="flex justify-between"><h2>Attendance: {cls.title}</h2><button className="btn2" onClick={close}>Close</button></div>
    <Note error={error} />
    {data?.map((s: any) => <label key={s.id} className="flex gap-2"><input type="checkbox" checked={!!s.present}
      onChange={(e) => api(`/classes/${cls.id}/attendance/${s.id}`, 'PUT', { present: e.target.checked }).then(load)} />{s.name}</label>)}
  </div>;
}
export function RecordPage({ id }: { id: number }) {
  const { data } = useData('/classes'), c = data?.classes.find((x: any) => x.id === id);
  return c ? <div className="grid gap-4"><h1>Record: {c.title}</h1><a className="btn2 justify-self-start" href="#/board" target="_blank">Open whiteboard</a>
    <Recorder batch={c.batch_id} subject={c.subject} title={c.title} /></div> : <p>Loading…</p>;
}

/** Full-window whiteboard. Works with mouse, touch or pen tablet. Share this tab to teach with it. */
export function Whiteboard() {
  const canvas = useRef<HTMLCanvasElement>(null), last = useRef<[number, number] | null>(null);
  const [color, setColor] = useState('#242424'), [slides, setSlides] = useState<string[]>([]), [n, setN] = useState(0);
  const ctx = () => canvas.current!.getContext('2d')!;
  const clear = () => ctx().clearRect(0, 0, 1600, 900);
  const at = (e: any): [number, number] => { const r = canvas.current!.getBoundingClientRect(); return [(e.clientX - r.left) * 1600 / r.width, (e.clientY - r.top) * 900 / r.height]; };
  const go = (i: number) => { clear(); setN(i); };
  return <div className="grid gap-3 p-3">
    <div className="flex flex-wrap items-center gap-2">
      {[['#242424', 'Black'], ['#E5484D', 'Red'], ['#2463EB', 'Blue'], ['#219653', 'Green'], ['eraser', 'Eraser']].map(([c, t]) =>
        <button key={c} className={color === c ? 'btn' : 'btn2'} onClick={() => setColor(c)}>{t}</button>)}
      <button className="btn2" onClick={clear}>Clear</button>
      <label className="btn2">Load slide images<input type="file" accept="image/*" multiple className="hidden"
        onChange={(e) => { setSlides([...e.target.files!].map((f) => URL.createObjectURL(f))); go(0); }} /></label>
      {slides.length > 0 && <><button className="btn2" disabled={!n} onClick={() => go(n - 1)}>Previous</button><span>{n + 1} / {slides.length}</span>
        <button className="btn2" disabled={n === slides.length - 1} onClick={() => go(n + 1)}>Next</button></>}
    </div>
    <div className="relative mx-auto aspect-video w-full max-w-[1600px] rounded-xl border border-line bg-white">
      {slides[n] && <img src={slides[n]} alt="" className="absolute inset-0 h-full w-full object-contain" />}
      <canvas ref={canvas} width={1600} height={900} aria-label="Whiteboard" className="absolute inset-0 h-full w-full touch-none"
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); last.current = at(e); }}
        onPointerUp={() => { last.current = null; }}
        onPointerMove={(e) => {
          if (!last.current) return;
          const c = ctx(), p = at(e);
          c.globalCompositeOperation = color === 'eraser' ? 'destination-out' : 'source-over';
          c.strokeStyle = color === 'eraser' ? '#000' : color;
          c.lineWidth = color === 'eraser' ? 40 : 2 + (e.pressure || 0.5) * 6; c.lineCap = 'round';
          c.beginPath(); c.moveTo(...last.current); c.lineTo(...p); c.stroke(); last.current = p;
        }} />
    </div></div>;
}
