// Broken-screen kit: rehearse it once while the phone is fine; on the day its screen breaks, open the phone from
// here with your own pattern, PIN or password, use it with the mouse, and copy everything to this PC.
// What is typed here goes straight to the phone (electron/broken.cjs) and is not kept.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, ChevronDown, Circle, Delete, FolderOpen, HardDrive, Loader2, Square } from 'lucide-react';
import { api, fmtSize, fmtEta } from './lib.js';
import { Button } from './components.jsx';
import { UsbRows } from './App.jsx';
import { drawScreen } from './screen-video.js';
import './broken.css';

const err = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const KINDS = [['photos', 'Photos', '#8b7dff'], ['videos', 'Videos', '#22b8dc'], ['whatsapp', 'WhatsApp', '#2fbf80'], ['files', 'Documents and other files', '#e59a2f']];
const big = '!h-11 !rounded-[13px] !px-5 !text-[14.5px] !font-semibold';
const day = (t) => new Date(t).toLocaleDateString(document.documentElement.lang === 'hi' ? 'hi-IN' : 'en-GB', { day: 'numeric', month: 'long' });

// One hit, long arms, short rings: how glass really breaks. The same every time.
const CRACKS = (() => {
  const X = 176, Y = 150, N = 11, out = []; let r = 3;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647, a = Array.from({ length: N }, (_, i) => ((i + rnd() * 0.7) / N) * 6.283);
  const p = (i, d) => { const j = (i + N) % N, k = d * (0.8 + 0.4 * (((j * 7 + d) % 10) / 10)), w = a[j] + Math.sin(d / 60 + j) * 0.07; return `${(X + Math.cos(w) * k).toFixed(1)} ${(Y + Math.sin(w) * k).toFixed(1)}`; };
  for (let i = 0; i < N; i++) {
    out.push([i % 3 ? 't' : '', `M${X} ${Y}L${p(i, 34)} ${p(i, 82)} ${p(i, 150)}${i % 2 ? '' : ` ${p(i, 330)} ${p(i, 620)}`}`]);
    [34, 82, 150].forEach((d, j) => { if ((i + j) % 3) out.push(['t', `M${p(i, d)}L${p(i + 1, d)}`]); });
    if (i % 4 === 0) out.push(['g', `M${X} ${Y}L${p(i, 82)} ${p(i + 1, 82)}Z`]);
  }
  return out;
})();

function Phone({ off, broken, cable, tilt, children }) {
  return (
    <div className={`bk-phone ${tilt ? 'bk-tilt' : ''}`}>
      <div className={`bk-screen ${off ? 'bk-off' : ''}`}>
        {children}
        {broken && <svg className="bk-cracks" viewBox="0 0 250 544" preserveAspectRatio="xMidYMid slice" aria-hidden="true">{CRACKS.map(([c, d], i) => <path key={i} className={c} d={d} />)}</svg>}
      </div>
      {cable && <div className="bk-cable" />}
    </div>
  );
}
function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 10000); return () => clearInterval(t); }, []);
  return <div className="bk-clock" data-no-translate><b>{now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</b></div>;
}

// ---------- the lock ----------
const dot = (k) => [50 + 100 * (k % 3), 50 + 100 * Math.floor(k / 3)];
function Pattern({ onDone, busy }) {
  const [cells, setCells] = useState([]), [cur, setCur] = useState(null);
  const live = useRef(null);
  const at = (e) => { const b = e.currentTarget.getBoundingClientRect(); return [((e.clientX - b.left) * 300) / b.width, ((e.clientY - b.top) * 300) / b.height]; };
  const hit = (p) => {
    const c = live.current;
    for (let k = 0; k < 9; k++) {
      const [x, y] = dot(k);
      if (Math.hypot(p[0] - x, p[1] - y) > 34 || c.includes(k)) continue;
      const a = c.at(-1);
      if (a != null) { const dx = (k % 3) - (a % 3), dy = Math.floor(k / 3) - Math.floor(a / 3), m = (a + k) / 2; if (dx % 2 === 0 && dy % 2 === 0 && !c.includes(m)) c.push(m); } // a dot passed over counts, as on the phone
      c.push(k);
    }
    setCells([...c]); setCur(p);
  };
  const end = (ok) => { const c = live.current; if (!c) return; live.current = null; setCur(null); if (ok && c.length > 3) onDone({ cells: c }); setTimeout(() => { if (!live.current) setCells([]); }, 300); };
  return (
    <svg className="bk-pattern" viewBox="0 0 300 300" role="img" aria-label="Draw your pattern" aria-busy={busy}
      onPointerDown={(e) => { if (busy || e.button) return; e.currentTarget.setPointerCapture(e.pointerId); live.current = []; hit(at(e)); }}
      onPointerMove={(e) => { if (live.current) hit(at(e)); }} onPointerUp={() => end(true)} onPointerCancel={() => end(false)}>
      <rect width="300" height="300" fill="transparent" />
      {cells.length > 0 && <path d={`M${[...cells.map(dot), ...(cur ? [cur] : [])].map((p) => p.join(' ')).join('L')}`} />}
      {Array.from({ length: 9 }, (_, k) => { const [x, y] = dot(k), on = cells.includes(k); return <g key={k}>{on && <circle className="r" cx={x} cy={y} r="32" />}<circle className={on ? 'h' : ''} cx={x} cy={y} r={on ? 11 : 8} /></g>; })}
    </svg>
  );
}

function Pin({ onDone, busy }) {
  const [pin, setPin] = useState('');
  const press = (k) => { if (!busy) setPin((p) => (k === 'x' ? p.slice(0, -1) : (p + k).slice(0, 16))); };
  const go = () => { if (busy || pin.length < 4) return; onDone({ text: pin }); setPin(''); };
  const now = useRef(null); now.current = { press, go };
  useEffect(() => {
    const key = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (/^\d$/.test(e.key)) now.current.press(e.key); else if (e.key === 'Backspace') now.current.press('x');
      else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') now.current.go();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, []);
  return (
    <div>
      <div className="bk-dots" role="status" aria-label={`${pin.length}`}>{pin ? [...pin].map((_, i) => <i key={i} />) : <span>Phone PIN</span>}</div>
      <div className="bk-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((k) => <button key={k} disabled={busy} onClick={() => press(k)} data-no-translate>{k}</button>)}
        <button disabled={busy} aria-label="Delete" onClick={() => press('x')}><Delete className="mx-auto h-5 w-5" /></button>
        <button disabled={busy} onClick={() => press('0')} data-no-translate>0</button>
        <button className="go" disabled={busy || pin.length < 4} onClick={go}>Open</button>
      </div>
    </div>
  );
}

function Password({ onDone, busy }) {
  const box = useRef(null);
  useEffect(() => { box.current?.focus(); }, []);
  return (
    <form className="flex flex-wrap gap-2.5" onSubmit={(e) => { e.preventDefault(); const text = box.current.value; box.current.value = ''; if (text && !busy) onDone({ text }); }}>
      <input ref={box} type="password" autoComplete="off" aria-label="Phone password" placeholder="Phone password" className="h-11 w-[260px] rounded-[13px] border border-line-strong bg-panel-solid px-4 text-[14.5px]" />
      <Button variant="primary" className={big} disabled={busy}>Open</Button>
    </form>
  );
}

const LOCKS = [['pattern', 'Pattern', Pattern], ['pin', 'PIN', Pin], ['password', 'Password', Password]];
/** Reads what the phone asks for, takes it from the user and opens the phone. */
function Unlock({ rehearsal, onOpen }) {
  const [kind, setKind] = useState(''), [busy, setBusy] = useState('look'), [msg, setMsg] = useState(null), [shake, setShake] = useState(0);
  const done = useRef(onOpen); done.current = onOpen;
  useEffect(() => {
    let gone = false;
    (rehearsal ? api.brokenLock() : api.brokenLook()).then((l) => {
      if (gone) return;
      if (l.open) { done.current(); return; }
      setKind(l.kind || 'pattern'); setBusy('');
    }).catch((e) => { if (!gone) { setMsg({ text: err(e) }); setKind('pattern'); setBusy(''); } });
    return () => { gone = true; };
  }, [rehearsal]);
  const open = async (secret) => {
    setBusy('open'); setMsg(null);
    try {
      const r = await api.brokenOpen({ ...secret, rehearsal });
      if (r.ok) { done.current(); return; }
      setShake((n) => n + 1); setMsg({ text: 'That didn’t open it. Check it and try again.', says: r.says });
    } catch (e) { setMsg({ text: err(e) }); }
    setBusy('');
  };
  if (busy === 'look') return <p className="mt-7 flex items-center gap-2.5 text-[14px] text-muted" role="status"><Loader2 className="h-4.5 w-4.5 animate-spin" /><span>{rehearsal ? 'Locking the phone…' : 'Waking the phone…'}</span></p>;
  const Lock = (LOCKS.find(([k]) => k === kind) || LOCKS[0])[2];
  return (
    <div className="mt-6">
      <div className="bk-tabs" role="tablist" aria-label="How does the phone open?">{LOCKS.map(([k, n]) => <button key={k} role="tab" aria-selected={kind === k} disabled={!!busy} onClick={() => { setKind(k); setMsg(null); }}>{n}</button>)}</div>
      <div key={shake} className={`${shake ? 'bk-shake' : ''} ${busy ? 'opacity-55' : ''} transition-opacity`}><Lock key={kind} onDone={open} busy={!!busy} /></div>
      <div className="mt-3 min-h-10 text-[13.5px]" role="status">
        {busy === 'open' && <span className="flex items-center gap-2 text-muted"><Loader2 className="h-4 w-4 animate-spin" /><span>Opening the phone…</span></span>}
        {!busy && msg && <span className="text-bad">{msg.text}{msg.says && <span className="block text-muted" data-no-translate>{msg.says}</span>}</span>}
      </div>
    </div>
  );
}

// ---------- the phone's own screen, live ----------
function LivePhone({ size, onLocked }) {
  const canvas = useRef(null), typing = useRef(null), down = useRef(false), next = useRef({ raf: 0 });
  const [st, setSt] = useState({ state: 'starting' });
  const send = (ev) => api.screenSend('phone', ev);
  const start = useCallback(() => {
    const [w, h] = size || [1080, 2400], k = Math.min(720 / Math.min(w, h), 1920 / Math.max(w, h));
    setSt({ state: 'starting' });
    api.screenStart('phone', { w: Math.round(w * k), h: Math.round(h * k), dpi: 320 })
      .then((r) => { if (r?.need) setSt({ state: 'off', error: 'Connect the phone with its cable first.' }); else if (r?.error) setSt({ state: 'off', error: r.error }); })
      .catch((e) => setSt({ state: 'off', error: err(e) }));
  }, [size?.[0], size?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const offs = [drawScreen('phone', canvas, () => setSt((s) => (s.state === 'on' ? s : { state: 'on' }))), api.onScreenState((m) => { if (m.pane === 'phone') setSt(m); })];
    const t = setTimeout(start, 30); // React's development double-mount would start it twice
    return () => { clearTimeout(t); offs.forEach((f) => f()); api.screenStop('phone'); };
  }, [start]);
  const at = (e) => { const r = canvas.current.getBoundingClientRect(); return { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) }; };
  const flush = () => { const n = next.current; n.raf = 0; if (n.move) { send(n.move); n.move = null; } if (n.wheel) { send({ t: 'wheel', ...n.wheel }); n.wheel = null; } };
  const later = () => { if (!next.current.raf) next.current.raf = requestAnimationFrame(flush); };
  useEffect(() => {
    const el = canvas.current;
    const wheel = (e) => { e.preventDefault(); const w = next.current.wheel || { dx: 0, dy: 0 }, k = e.deltaMode ? 3 : 100; next.current.wheel = { ...at(e), dx: w.dx - e.deltaX / k, dy: w.dy - e.deltaY / k }; later(); };
    el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const text = () => { const t = typing.current; if (t.value) { send({ t: 'text', s: t.value }); t.value = ''; } };
  const nav = [['back', 'Back', ArrowLeft], ['home', 'Home', Circle], ['recent', 'Recent apps', Square]];
  return (
    <div>
      <Phone cable off>
        <canvas ref={canvas} className="bk-live" aria-label="The phone’s screen"
          onPointerDown={(e) => { typing.current?.focus({ preventScroll: true }); e.preventDefault(); if (e.button === 2) { send({ t: 'back' }); return; } if (e.button) return; flush(); down.current = true; e.currentTarget.setPointerCapture(e.pointerId); send({ t: 'down', ...at(e) }); }}
          onPointerMove={(e) => { if (down.current) { next.current.move = { t: 'move', ...at(e) }; later(); } }}
          onPointerUp={(e) => { if (down.current) { flush(); down.current = false; send({ t: 'up', ...at(e) }); } }}
          onPointerCancel={(e) => { if (down.current) { down.current = false; send({ t: 'up', ...at(e) }); } }} onContextMenu={(e) => e.preventDefault()} />
        <textarea ref={typing} aria-label="Type into the phone" autoComplete="off" spellCheck={false} className="pointer-events-none absolute bottom-0 left-0 h-px w-px opacity-0"
          onInput={(e) => { if (!e.nativeEvent.isComposing) text(); }} onCompositionEnd={text}
          onKeyDown={(e) => { const c = { Enter: 66, Backspace: 67, Tab: 61, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22 }[e.key]; if (e.nativeEvent.isComposing) return; if (c || e.key === 'Escape') { e.preventDefault(); text(); send(c ? { t: 'key', c, m: 0 } : { t: 'back' }); } }} />
        {(onLocked || st.state !== 'on') && (
          <div className="absolute inset-0 grid place-items-center bg-black/80 p-5 text-center text-[13.5px] leading-relaxed text-white/80">
            {onLocked ? <div><p>The phone locked itself. Copying goes on.</p><button className="bk-white" onClick={onLocked}>Open it again</button></div>
              : st.state === 'starting' ? <div><Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" />Showing the phone’s screen…</div>
                : <div><p>{st.error}</p><button className="bk-white" onClick={start}>Try again</button></div>}
          </div>
        )}
      </Phone>
      <div className="bk-nav">{nav.map(([t, n, I]) => <button key={t} aria-label={n} title={n} onClick={() => send({ t })}><I className="h-4 w-4" /></button>)}</div>
    </div>
  );
}

// ---------- copying ----------
function Saving({ job, place, onPlace, toast }) {
  const act = (f) => f().catch((e) => toast(err(e), 'error'));
  const run = job && ['listing', 'copying'].includes(job.state);
  const folder = <Button variant="soft" className={big} onClick={() => act(api.brokenFolder)}><FolderOpen className="h-4.5 w-4.5" />Open the folder</Button>;
  const where = place && (
    <div className="mt-6 flex max-w-[540px] items-center gap-3 rounded-2xl border border-line bg-panel py-2.5 pl-4 pr-2.5" data-place>
      <HardDrive className="h-5 w-5 shrink-0 text-muted" />
      <div className="min-w-0 flex-1"><div className="truncate text-[14px] font-medium" title={place.dir} data-no-translate>{place.dir}</div>
        <div className={`text-[13px] tabular ${place.free == null ? 'text-bad' : 'text-muted'}`}>{place.free == null ? 'This drive isn’t connected' : `${fmtSize(place.free)} free`}</div></div>
      <Button variant="soft" onClick={() => act(() => api.brokenChoose().then(onPlace))}>Change folder</Button>
    </div>
  );
  if (!job) return (
    <>
      <h1>The phone is open</h1>
      <p className="bk-lead">Use it with your mouse and keyboard, or bring everything to this PC first.</p>
      {where}
      <div className="mt-5"><Button variant="primary" className={big} disabled={place?.free === null} onClick={() => act(api.brokenSave)}>Copy everything to this PC</Button></div>
      <p className="bk-note">Photos, videos, WhatsApp files, documents and contacts. Nothing is deleted from the phone. Chats and app data stay inside their apps.</p>
    </>
  );
  const pct = job.total ? Math.floor((job.bytes / job.total) * 100) : 0;
  const n = Object.values(job.kinds).reduce((a, k) => a + k.done, 0);
  return (
    <>
      <h1>{job.state === 'done' ? (job.failed || job.big ? 'Almost everything is safe' : 'Everything is safe on this PC') : job.state === 'paused' ? 'Paused' : job.state === 'stopped' ? 'Copying stopped' : 'Your files are coming across'}</h1>
      {job.state === 'stopped' && <p className="bk-lead !text-bad">{job.error}</p>}
      {job.state === 'done' && <p className="bk-lead">{job.failed ? 'Some files could not be read from the phone. Try once more, or copy them by hand from its screen.' : 'Every copy was checked against the phone.'}</p>}
      {job.state === 'listing' ? <p className="mt-7 flex items-center gap-2.5 text-[14px] text-muted" role="status"><Loader2 className="h-4.5 w-4.5 animate-spin" /><span>Looking through the phone…</span></p> : job.total > 0 && (
        <div className="mt-6 max-w-[540px]">
          <div className="flex flex-wrap items-baseline gap-x-3"><span className="font-display text-[40px] font-semibold leading-none tracking-tight tabular" data-no-translate>{fmtSize(job.bytes)}</span>
            <span className="text-[14px] text-muted tabular">{job.state === 'done' ? `${n.toLocaleString('en-IN')} files copied` : `of ${fmtSize(job.total)}`}</span>{run && job.left > 0 && <span className="text-[14px] text-muted tabular">{fmtEta(job.left)}</span>}</div>
          <div className="bk-seg" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Copied">
            {KINDS.filter(([k]) => job.kinds[k]?.files).map(([k, , c]) => { const x = job.kinds[k]; return <i key={k} style={{ flexGrow: Math.max(x.bytes / job.total, 0.035), '--c': c, '--w': `${x.bytes ? (x.doneBytes / x.bytes) * 100 : 100}%` }} />; })}
          </div>
          <ul className="mt-4">
            {KINDS.filter(([k]) => job.kinds[k]?.files).map(([k, name, c]) => { const x = job.kinds[k], all = x.done === x.files; return (
              <li key={k} className="flex items-center gap-3 py-1.5 text-[14px]"><i className="h-2.5 w-2.5 rounded-[3px]" style={{ background: c }} /><span className="flex-1">{name}</span>
                <span className="text-muted tabular">{all ? `${x.done.toLocaleString('en-IN')} saved` : `${x.done.toLocaleString('en-IN')} of ${x.files.toLocaleString('en-IN')}`}</span>{all && <Check className="h-4 w-4 text-good" />}</li>); })}
            {job.contacts > 0 && <li className="flex items-center gap-3 py-1.5 text-[14px]"><i className="h-2.5 w-2.5 rounded-[3px] bg-faint" /><span className="flex-1">Contacts</span><span className="text-muted tabular">{`${job.contacts.toLocaleString('en-IN')} saved`}</span><Check className="h-4 w-4 text-good" /></li>}
          </ul>
        </div>
      )}
      {job.big > 0 && <p className="mt-3 max-w-[540px] text-[13.5px] leading-relaxed text-warn">{`${job.big} files over 4 GB don’t fit on this kind of drive (FAT32). Copy them to another drive.`}</p>}
      {!run && where}
      <div className="mt-5 flex flex-wrap items-center gap-2.5">
        {!run && (job.state !== 'done' || job.failed > 0) && <Button variant="primary" className={big} onClick={() => act(api.brokenSave)}>{job.state === 'done' ? 'Try those again' : 'Continue'}</Button>}
        {folder}
        {run && <Button className={big} onClick={() => act(api.brokenPause)}>Pause</Button>}
        {job.state === 'done' && !job.failed && <Button className={big} onClick={() => act(api.brokenSave)}>Look for new files</Button>}
      </div>
      <p className="bk-note">Nothing is deleted from the phone. Banking and authenticator apps look black here, because they hide their screen.</p>
    </>
  );
}

const HELP = [
  ['It shows a picture, but touch is dead', 'Plug a USB mouse into the phone with a small OTG adapter. A pointer appears: unlock it, then allow this PC.'],
  ['Touch works, but it’s all black', 'If your phone can show its screen over USB-C, connect it to a TV or monitor with a USB-C to HDMI adapter. Many low-cost phones can’t.'],
  ['It only rings or vibrates', 'Ask a repair shop for a new screen. Your files stay on the phone, and everything opens again. Tell them not to reset it.'],
];

function Step({ n, done, now, title, children }) {
  return <li className={`${done ? 'done' : ''} ${now ? 'now' : ''}`}><span className="n">{done ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : n}</span><div><b>{title}</b>{(now || !done) && children}</div></li>;
}

export function BrokenView({ settings, update, toast }) {
  const [s, setS] = useState(null), [stage, setStage] = useState(''), [job, setJob] = useState(null), [help, setHelp] = useState(-1), [byHand, setByHand] = useState(false);
  useEffect(() => {
    let gone = false, t = 0;
    const read = () => api.brokenStatus().then((x) => { if (gone) return; setS(x); setJob(x.job); }).catch(() => {}).finally(() => { if (!gone) t = setTimeout(read, 3000); });
    read();
    const off = api.onBrokenJob(setJob);
    return () => { gone = true; clearTimeout(t); off(); };
  }, []);
  const active = !!job && ['listing', 'copying'].includes(job.state);
  useEffect(() => { if (active) setStage((x) => (x === 'open' ? x : 'save')); }, [active]); // so a copy that stops stays on screen, with its Continue
  const until = !!s?.until;
  useEffect(() => { setByHand(false); }, [until]); // the switch was turned on the phone
  if (!s) return <div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-faint" /></div>;

  const ready = s.state === 'ready';
  const view = active && stage !== 'open' ? 'save' : stage === 'save' && (job || ready) ? 'save' : !ready ? (stage === 'help' || (s.state === 'unknown' && s.wasKnown) ? 'help' : 'setup') : stage || (s.rehearsed ? 'ready' : 'setup');
  const back = <button className="bk-back" onClick={() => setStage('')}><ArrowLeft className="h-4 w-4" />Back</button>;
  const fail = (e) => toast(err(e), 'error');
  const stay = (on) => api.brokenStay(on).then((x) => { setS(x); setByHand(x.refused); if (!x.refused) toast(on ? 'This PC stays allowed until you change it' : 'Back to 7 days'); }).catch(fail);
  let art, body;

  if (view === 'rehearse' || view === 'open') {
    const re = view === 'rehearse';
    art = <Phone off broken={!re} tilt={re} cable />;
    body = <>{back}<h1>{re ? 'Face down. No peeking.' : 'Your phone is alive. Let’s open it.'}</h1>
      <p className="bk-lead">{re ? 'Open the phone from here, the way you would with a dead screen.' : 'Use the same lock as on the phone. It goes straight over the cable and is never saved.'}</p>
      <Unlock key={view} rehearsal={re} onOpen={() => { if (re) { api.brokenStatus().then(setS).catch(() => {}); setStage(''); toast('It worked. You’re ready.'); } else { api.brokenStatus().then(setS).catch(() => {}); setStage('save'); } }} /></>;
  } else if (view === 'save') {
    art = ready ? <LivePhone size={s.size} onLocked={s.locked ? () => setStage('open') : null} /> : <Phone off broken />;
    body = <>{!active && back}<Saving job={job} place={s.place} onPlace={(place) => setS((x) => ({ ...x, place }))} toast={toast} /></>;
  } else if (view === 'help') {
    art = <Phone off broken cable={s.state === 'unknown'} />;
    body = <>{stage === 'help' && back}<h1>{s.wasKnown ? 'The phone has forgotten this PC' : 'This phone doesn’t know this PC yet'}</h1>
      <p className="bk-lead">Your files are still in there. What does the phone still do?</p>
      <div className="mt-6 max-w-[560px] space-y-2.5">{HELP.map(([q, a], i) => (
        <div key={q} className="bk-help"><button aria-expanded={help === i} onClick={() => setHelp(help === i ? -1 : i)}><span>{q}</span><ChevronDown className={`h-4.5 w-4.5 text-faint transition-transform ${help === i ? 'rotate-180' : ''}`} /></button>{help === i && <p>{a}</p>}</div>))}</div>
      <p className="bk-note">Think twice before paying for a “recovery” program. Most need the same permission this phone hasn’t given.</p></>;
  } else if (view === 'ready') {
    art = <Phone cable><Clock /></Phone>;
    body = <><div className={`bk-state ${s.until ? 'text-warn' : 'text-good'}`}>{s.until ? <span>{`Ready until ${day(s.until)}`}</span> : <span>Ready for good</span>}</div>
      <h1>If it breaks, plug it in here</h1>
      <p className="bk-lead">Then open this page and use your pattern, PIN or password. You rehearsed it, and it worked.</p>
      {s.until > 0 && <><div className="bk-week" aria-hidden="true">{Array.from({ length: 7 }, (_, i) => <div key={i}><i />{i ? new Date(Date.now() + i * 864e5).toLocaleDateString(document.documentElement.lang === 'hi' ? 'hi-IN' : 'en-GB', { weekday: 'short' }) : 'Today'}</div>)}</div>
        <p className="bk-note !mt-4">Android forgets a PC it hasn’t seen for 7 days. Each connection starts the week again.</p></>}
      {byHand && (
        <div className="mt-6 max-w-[560px] rounded-2xl border border-line-strong bg-panel p-5" role="status">
          <b className="text-[15px] font-semibold">This phone wants you to change it yourself</b>
          <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{s.until ? 'In Developer options, find “Disable adb authorization timeout” and turn it on. This page changes by itself when it’s done.' : 'In Developer options, find “Disable adb authorization timeout” and turn it off. This page changes by itself when it’s done.'}</p>
          <Button variant="primary" className="mt-3.5" onClick={() => api.brokenOptions().catch(fail)}>Open Developer options on the phone</Button>
        </div>
      )}
      <div className="mt-7 flex flex-wrap items-center gap-2.5">
        {s.until > 0 && !byHand && <Button variant="primary" className={big} onClick={() => stay(true)}>Stay ready for good</Button>}
        <Button variant={s.until ? 'soft' : 'primary'} className={big} onClick={() => setStage('open')}>Open the phone now</Button>
        <Button className={big} onClick={() => setStage('rehearse')}>Rehearse again</Button>
        {!s.until && !byHand && <Button className={big} onClick={() => stay(false)}>Go back to 7 days</Button>}
      </div>
      <p className="bk-note">A PC you allow can reach your phone while it’s unlocked, so do this only on your own PC. To remove it, turn off USB debugging on the phone.</p></>;
  } else {
    const step = !ready ? (s.state === 'unknown' ? 2 : 1) : 3;
    art = <Phone cable={step > 1}><Clock /></Phone>;
    body = <><h1>Get in, even if the screen breaks</h1>
      <p className="bk-lead">Your files survive a smashed screen. Set this up once, and this PC can open the phone for you.</p>
      <ol className="bk-steps">
        <Step n={1} done={step > 1} now={step === 1} title="Connect the phone with its cable">{step === 1 && <div className="mt-3 max-w-[560px] rounded-2xl border border-line bg-panel p-4">
          {settings.webEnabled ? <UsbRows on={!!settings.usb} set={(v) => update({ usb: v })} /> : <Button variant="primary" onClick={() => update({ webEnabled: true })}>Allow phones on this PC</Button>}</div>}</Step>
        <Step n={2} done={step > 2} now={step === 2} title="Allow this PC on the phone">{step === 2 && <p>The phone is asking “Allow USB debugging?”. Tick “Always allow from this computer”, then tap Allow.</p>}</Step>
        <Step n={3} now={step === 3} title="Rehearse it">{step === 3 && <><p>We lock the phone. You turn it face down and open it from here. If that works today, it works on a bad day.</p>
          <Button variant="primary" className={`${big} mt-3`} onClick={() => setStage('rehearse')}>Lock the phone and start</Button></>}</Step>
      </ol>
      <p className="bk-note">{ready ? 'A PC you allow can reach your phone while it’s unlocked, so do this only on your own PC.' : null}</p>
      <div className="mt-1 flex flex-wrap gap-x-5">{ready ? <button className="bk-link" onClick={() => setStage('open')}>The screen is already broken</button> : <button className="bk-link" onClick={() => setStage('help')}>The screen is broken and this was never set up</button>}</div></>;
  }
  return <div className="h-full overflow-y-auto"><div className="bk" data-view={view}><div className="bk-art">{art}</div><div className="bk-body" key={view}>{body}</div></div></div>;
}
