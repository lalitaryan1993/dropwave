// The phone's second screen: this window is an extra monitor of the phone. Its apps run here while the phone
// itself shows something else. One pane, or two side by side (each is a display of its own on the phone).
// Mouse: click and drag = touch, wheel = scroll, right-click = Back. The PC's keyboard types into the app.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { LayoutGrid, ArrowLeft, Columns2, Square, Maximize2, Minimize2, Search, X, Lock, Loader2, MonitorSmartphone, ArrowDownToLine, Smartphone, RefreshCw, ZoomIn } from 'lucide-react';
import { api } from './lib.js';
import '../electron/capture-core.js';
import { UsbRows } from './App.jsx';

const C = window.DWCapture;
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(`dw_s2_${k}`)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(`dw_s2_${k}`, JSON.stringify(v)); } catch {} };
const errText = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
// How much fits: the short side of the screen in Android's units (tablet layouts start at 600).
const ZOOMS = [['big', 'Large', 520], ['normal', 'Normal', 680], ['small', 'Small', 860]];
const META = { shift: 0x1, alt: 0x2, ctrl: 0x1000 };
const KEYS = { Enter: 66, Backspace: 67, Tab: 61, Delete: 112, ArrowUp: 19, ArrowDown: 20, ArrowLeft: 21, ArrowRight: 22, Home: 122, End: 123, PageUp: 92, PageDown: 93, F1: 131, F2: 132, F3: 133, F4: 134, F5: 135, F6: 136, F7: 137, F8: 138, F9: 139, F10: 140 };

/** The size to ask the phone for: this pane's real pixels, up to 1920 on the long side. */
export function screenSize(cssW, cssH, dpr, zoom) {
  const k = Math.min(1, 1920 / Math.max(cssW * dpr, cssH * dpr)) * dpr;
  const w = Math.max(480, Math.round(cssW * k)), h = Math.max(320, Math.round(cssH * k));
  const dp = (ZOOMS.find(([id]) => id === zoom) || ZOOMS[1])[2];
  return { w, h, dpi: Math.max(100, Math.min(480, Math.round((Math.min(w, h) * 160) / dp))) };
}

function Pane({ id, active, onActive, zoom, info, launcher, apps, icons, onState, onLaunch, onHideLauncher }) {
  const box = useRef(null), canvas = useRef(null), keys = useRef(null);
  const [st, setSt] = useState({ state: 'starting' });
  const send = useCallback((ev) => api.screenSend(id, ev), [id]);
  const zoomRef = useRef(zoom); zoomRef.current = zoom;
  const measure = () => { const r = box.current.getBoundingClientRect(); return screenSize(r.width, r.height, window.devicePixelRatio || 1, zoomRef.current); };

  const start = useCallback(() => {
    setSt({ state: 'starting' });
    api.screenStart(id, measure()).then((r) => { if (r?.need) onState('need'); else if (r?.error) setSt({ state: 'off', error: r.error }); }).catch((e) => setSt({ state: 'off', error: errText(e) }));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- picture ----------
  useEffect(() => {
    let dec = null, config = null, needKey = true, gone = false;
    const make = () => {
      if (dec && dec.state !== 'closed') dec.close();
      dec = new VideoDecoder({
        output: (f) => {
          const c = canvas.current;
          if (c) { if (c.width !== f.displayWidth || c.height !== f.displayHeight) { c.width = f.displayWidth; c.height = f.displayHeight; } c.getContext('2d', { alpha: false, desynchronized: true }).drawImage(f, 0, 0); }
          f.close(); setSt((s) => (s.state === 'on' ? s : { state: 'on' }));
        },
        error: () => { needKey = true; send({ t: 'refresh' }); if (!gone && config) make(); },
      });
      dec.configure({ codec: C.codecFrom(config), optimizeForLatency: true, hardwareAcceleration: 'prefer-hardware' });
      needKey = true;
    };
    const frame = (m) => {
      if (m.pane !== id) return;
      const b = m.data instanceof Uint8Array ? m.data : new Uint8Array(m.data);
      if (m.type === 1) { config = b.slice(); make(); return; }
      if ((m.type !== 0 && m.type !== 2) || dec?.state !== 'configured') return;
      if (m.type === 2) {
        const both = new Uint8Array(config.length + b.length); both.set(config); both.set(b, config.length);
        dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: m.pts, data: both })); needKey = false;
      } else if (!needKey) {
        if (dec.decodeQueueSize > 8) { needKey = true; send({ t: 'refresh' }); return; }
        dec.decode(new EncodedVideoChunk({ type: 'delta', timestamp: m.pts, data: b }));
      }
    };
    // An empty screen draws nothing, so the phone's first word about what is open is what says it is up.
    const offs = [api.onScreenFrame(frame), api.onScreenInfo((m) => { if (m.pane === id && m.open) setSt((x) => (x.state === 'on' ? x : { state: 'on' })); }), api.onScreenState((m) => { if (m.pane === id) setSt({ state: m.state, error: m.error }); })];
    // After a tick: React's development double-mount would otherwise start it twice.
    const t = setTimeout(start, 30);
    return () => { gone = true; clearTimeout(t); offs.forEach((f) => f()); if (dec && dec.state !== 'closed') dec.close(); api.screenStop(id); };
  }, [id, start, send]);

  // The phone's screen follows the window: apps lay themselves out again, like on a resized monitor.
  useEffect(() => {
    let t = 0, last = '';
    const fit = () => { clearTimeout(t); t = setTimeout(() => { if (!box.current) return; const s = measure(), k = JSON.stringify(s); if (last && k !== last) send({ t: 'size', ...s }); last = k; }, 300); };
    const ro = new ResizeObserver(fit); ro.observe(box.current); fit();
    return () => { ro.disconnect(); clearTimeout(t); };
  }, [send, zoom]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- mouse ----------
  const mouse = useRef({ down: false, next: null, wheel: null, raf: 0 });
  const at = (e) => { const r = canvas.current.getBoundingClientRect(); return { x: +((e.clientX - r.left) / r.width).toFixed(4), y: +((e.clientY - r.top) / r.height).toFixed(4) }; };
  const flush = () => { const m = mouse.current; m.raf = 0; if (m.next) { send(m.next); m.next = null; } if (m.wheel) { send({ t: 'wheel', ...m.wheel }); m.wheel = null; } };
  const later = () => { const m = mouse.current; if (!m.raf) m.raf = requestAnimationFrame(flush); };
  const pointer = {
    onPointerDown: (e) => {
      onActive(id); keys.current?.focus({ preventScroll: true }); e.preventDefault();
      if (e.button === 2) { send({ t: 'back' }); return; }
      if (e.button !== 0) return;
      flush(); mouse.current.down = true; e.currentTarget.setPointerCapture(e.pointerId); send({ t: 'down', ...at(e) });
    },
    onPointerMove: (e) => { mouse.current.next = { t: mouse.current.down ? 'move' : 'hover', ...at(e) }; later(); },
    onPointerUp: (e) => { if (!mouse.current.down || e.button !== 0) return; flush(); mouse.current.down = false; send({ t: 'up', ...at(e) }); },
    onPointerCancel: (e) => { if (mouse.current.down) { mouse.current.down = false; send({ t: 'up', ...at(e) }); } },
    onContextMenu: (e) => e.preventDefault(),
  };
  useEffect(() => {
    const el = canvas.current;
    const wheel = (e) => { e.preventDefault(); const w = mouse.current.wheel || { dx: 0, dy: 0 }; const k = e.deltaMode ? 3 : 100; const side = e.shiftKey && !e.deltaX; mouse.current.wheel = { ...at(e), dx: w.dx + (side ? -e.deltaY : e.deltaX) / k, dy: w.dy - (side ? 0 : e.deltaY) / k }; later(); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- keyboard ----------
  // An unseen text box takes the typing, so Hindi keyboards, the emoji panel (Win + .) and dead keys all work.
  useEffect(() => { if (active && !launcher) keys.current?.focus({ preventScroll: true }); }, [active, launcher, st.state]);
  const flushText = () => { const t = keys.current; if (t.value) { send({ t: 'text', s: t.value }); t.value = ''; } };
  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    const mod = e.ctrlKey && !e.altKey;
    const m = (e.shiftKey ? META.shift : 0) | (e.ctrlKey ? META.ctrl : 0) | (e.altKey ? META.alt : 0);
    if (e.key === 'F11' || (mod && e.code === 'Space')) return; // the window's own
    const go = (ev) => { e.preventDefault(); e.stopPropagation(); flushText(); send(ev); };
    if (e.key === 'Escape') return go({ t: 'back' });
    if (mod && !e.shiftKey && e.code === 'KeyV') return go({ t: 'paste' });
    if (mod && !e.shiftKey && e.code === 'KeyC') return go({ t: 'copy' });
    if (mod && !e.shiftKey && e.code === 'KeyX') return go({ t: 'cut' });
    if (KEYS[e.key]) return go({ t: 'key', c: KEYS[e.key], m });
    if (mod && /^Key[A-Z]$/.test(e.code)) return go({ t: 'key', c: 29 + e.code.charCodeAt(3) - 65, m });
    return undefined;
  };

  const empty = st.state === 'on' && !info.open.length;
  const showLauncher = st.state === 'on' && (empty || (launcher && active));
  return (
    <div ref={box} className={`relative min-w-0 flex-1 overflow-hidden rounded-[14px] bg-black transition-shadow duration-200 ${active ? 'shadow-[0_0_0_1.5px_rgba(139,125,255,.75)]' : 'shadow-[0_0_0_1px_rgba(255,255,255,.08)]'}`} data-pane={id}>
      <canvas ref={canvas} {...pointer} className="absolute inset-0 h-full w-full touch-none" />
      <textarea ref={keys} aria-label="Type into the app" onKeyDown={onKeyDown} onInput={(e) => { if (!e.nativeEvent.isComposing) flushText(); }} onCompositionEnd={flushText}
        autoComplete="off" spellCheck={false} className="pointer-events-none absolute bottom-2 left-2 h-px w-px resize-none opacity-0" />
      {showLauncher && <Launcher apps={apps} icons={icons} open={info.open} onPick={(a) => onLaunch(id, a)} onClose={empty ? null : onHideLauncher} onFocus={() => onActive(id)} focus={active} />}
      {st.state !== 'on' && (
        <div className="s2-wall absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-sm">
            {st.state === 'starting' ? <Loader2 className="mx-auto h-8 w-8 animate-spin text-white/70" /> : <MonitorSmartphone className="mx-auto h-9 w-9 text-white/60" />}
            <div className="mt-4 text-[16px] font-semibold text-white">{st.state === 'starting' ? 'Adding a screen to your phone…' : 'This screen is off'}</div>
            <p className="mt-1.5 text-[13px] leading-relaxed text-white/65">{st.state === 'starting' ? 'Your phone stays free to use the whole time.' : st.error}</p>
            {st.state !== 'starting' && <button onClick={start} className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl bg-white px-4 text-[13.5px] font-semibold text-[#151827] transition hover:bg-white/90"><RefreshCw className="h-4 w-4" /> Turn on again</button>}
          </div>
        </div>
      )}
    </div>
  );
}

function AppIcon({ app, src, size = 56 }) {
  return src ? <img src={src} alt="" draggable={false} style={{ width: size, height: size }} className="object-contain" />
    : <span style={{ width: size, height: size, fontSize: size * 0.4 }} className="grid place-items-center rounded-[28%] bg-white/14 font-semibold text-white">{(app?.name || app?.pkg || '?').slice(0, 1).toUpperCase()}</span>;
}

function Launcher({ apps, icons, open, onPick, onClose, onFocus, focus }) {
  const [q, setQ] = useState('');
  const input = useRef(null);
  useEffect(() => { if (focus) input.current?.focus(); }, [focus]);
  const used = load('used', {});
  const list = useMemo(() => { const s = q.trim().toLowerCase(); return apps.filter((a) => !s || a.name.toLowerCase().includes(s) || a.pkg.toLowerCase().includes(s)); }, [apps, q]);
  const often = q ? [] : apps.filter((a) => used[a.pkg] && !a.locked).sort((a, b) => used[b.pkg] - used[a.pkg]).slice(0, 8);
  const tile = (a) => (
    <button key={a.pkg} disabled={a.locked} onClick={() => onPick(a)} title={a.locked ? 'Banking and payment apps stay on the phone, to keep them safe' : a.name}
      className="group flex min-w-0 flex-col items-center gap-2 rounded-2xl px-1.5 py-3 outline-none transition hover:bg-white/10 focus-visible:bg-white/15 disabled:opacity-40 disabled:hover:bg-transparent">
      <span className="relative transition duration-200 group-hover:-translate-y-0.5 group-active:scale-95"><AppIcon app={a} src={icons[a.pkg]} />{a.locked && <Lock className="absolute -bottom-1 -right-1 h-4 w-4 rounded-full bg-black/80 p-0.5 text-white" />}{open.some((o) => o.pkg === a.pkg) && <i className="absolute -bottom-1.5 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-white" />}</span>
      <span className="w-full truncate text-center text-[12px] text-white/90" data-no-translate>{a.name}</span>
    </button>
  );
  const grid = 'grid gap-1 [grid-template-columns:repeat(auto-fill,minmax(94px,1fr))]';
  return (
    <div className={`s2-launcher absolute inset-0 flex flex-col ${onClose ? 's2-over' : 's2-wall'}`} onPointerDown={onFocus} onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="mx-auto flex w-full max-w-[860px] shrink-0 items-center gap-2 px-6 pt-7">
        <label className="flex h-11 min-w-0 flex-1 items-center gap-2.5 rounded-2xl border border-white/12 bg-white/10 px-3.5 transition focus-within:border-white/35 focus-within:bg-white/14">
          <Search className="h-4.5 w-4.5 shrink-0 text-white/60" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search your phone’s apps" style={{ outline: 'none' }} className="min-w-0 flex-1 bg-transparent text-[14px] text-white placeholder:text-white/50"
            onKeyDown={(e) => { if (e.key === 'Escape') { if (q) setQ(''); else onClose?.(); } if (e.key === 'Enter') { const a = list.find((x) => !x.locked); if (a) onPick(a); } }} />
        </label>
        {onClose && <button aria-label="Close the app list" onClick={onClose} className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/10 text-white transition hover:bg-white/18"><X className="h-4.5 w-4.5" /></button>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-8 pt-4" onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
        <div className="mx-auto max-w-[860px]">
          {!apps.length && <div className="py-16 text-center text-[13px] text-white/60"><Loader2 className="mx-auto mb-3 h-6 w-6 animate-spin" />Reading your phone’s apps…</div>}
          {often.length > 0 && <><div className="px-2 pb-1 text-[12.5px] font-semibold text-white/60">Used here often</div><div className={grid}>{often.map(tile)}</div><div className="px-2 pb-1 pt-4 text-[12.5px] font-semibold text-white/60">All apps</div></>}
          <div className={grid}>{list.map(tile)}</div>
          {apps.length > 0 && !list.length && <div className="py-14 text-center text-[13px] text-white/60">No app with that name on the phone.</div>}
          {apps.length > 0 && !q && <p className="pt-6 text-center text-[12px] text-white/45">Sound plays on the phone. Banking and payment apps stay on the phone.</p>}
        </div>
      </div>
    </div>
  );
}

function DockBtn({ title, onClick, disabled, on, children }) {
  return (
    <button title={title} aria-label={title} disabled={disabled} onClick={onClick}
      className={`grid h-11 min-w-11 place-items-center rounded-[13px] px-2 text-white/85 outline-none transition hover:bg-white/12 hover:text-white focus-visible:bg-white/15 active:scale-95 disabled:pointer-events-none disabled:opacity-30 ${on ? 'bg-white/16 text-white' : ''}`}>{children}</button>
  );
}

const NOINFO = { open: [] };
export function SecondScreen() {
  const params = new URLSearchParams(location.hash.slice(1));
  const name = params.get('name') || 'Phone';
  const [ready, setReady] = useState(null); // is a phone connected over USB / Wireless debugging?
  const [settings, setSettings] = useState(null);
  const [split, setSplit] = useState(() => load('split', false));
  const [zoom, setZoom] = useState(() => load('zoom', 'normal'));
  const [active, setActive] = useState('a');
  const [launcher, setLauncher] = useState(false);
  const [apps, setApps] = useState([]);
  const [icons, setIcons] = useState({});
  const [info, setInfo] = useState({ a: NOINFO, b: NOINFO });
  const [full, setFull] = useState(false);
  const [toast, setToast] = useState('');
  const timer = useRef(0);
  const flash = (t) => { setToast(t); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 3200); };
  const appsRef = useRef([]); appsRef.current = apps;
  const cur = info[active] || NOINFO, top = cur.open[0];
  const send = (ev) => api.screenSend(active, ev);
  const byPkg = (p) => apps.find((a) => a.pkg === p) || { pkg: p, name: p.split('.').pop() };

  useEffect(() => {
    const read = () => { api.usbStatus().then((s) => setReady((s.devices || []).some((d) => d.state === 'device' && d.reversed))).catch(() => setReady(false)); api.getState().then((s) => setSettings({ ...s.settings, webError: s.web?.error })).catch(() => {}); };
    read();
    const t = setInterval(read, 1500);
    const offs = [api.onScreenInfo((m) => {
      if (m.apps) setApps(m.apps);
      if (m.icons) setIcons((x) => ({ ...x, ...m.icons }));
      if (m.open) setInfo((x) => ({ ...x, [m.pane]: { open: m.open } }));
      if (m.copied) flash('Copied to this PC');
      if (m.note) {
        const n = appsRef.current.find((a) => a.pkg === m.app)?.name || m.app;
        flash({ payment: 'Banking and payment apps stay on the phone, to keep them safe', cant: `${n} can’t open on this screen`, nothing: 'Open an app on the phone first, then bring it here' }[m.note] || '');
      }
    }), api.onScreenState((m) => { if (m.state === 'off') setInfo((x) => ({ ...x, [m.pane]: NOINFO })); }), api.onScreenFull(setFull)];
    return () => { clearInterval(t); offs.forEach((f) => f()); };
  }, []);
  useEffect(() => {
    const key = (e) => { if (e.key === 'F11') { e.preventDefault(); api.winCtl('full'); } if (e.ctrlKey && !e.altKey && e.code === 'Space') { e.preventDefault(); setLauncher((v) => !v); } };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  const toggleSplit = () => { const v = !split; setSplit(v); save('split', v); setActive(v ? 'b' : 'a'); setInfo((x) => ({ ...x, b: NOINFO })); setLauncher(false); };
  const pickZoom = () => { const i = ZOOMS.findIndex(([id]) => id === zoom), next = ZOOMS[(i + 1) % ZOOMS.length]; setZoom(next[0]); save('zoom', next[0]); flash({ big: 'Large text and buttons', normal: 'Normal size', small: 'Small: more fits' }[next[0]]); };
  const launch = (pane, a) => { const u = load('used', {}); u[a.pkg] = (u[a.pkg] || 0) + 1; save('used', u); api.screenSend(pane, { t: 'open', pkg: a.pkg }); setActive(pane); setLauncher(false); };
  const pane = (id) => <Pane key={id} id={id} active={!split || active === id} onActive={setActive} zoom={zoom} info={info[id]} launcher={launcher} apps={apps} icons={icons} onLaunch={launch} onHideLauncher={() => setLauncher(false)} onState={(s) => { if (s === 'need') setReady(false); }} />;
  // The running panes stay up when the check misses a beat; only a real stop turns them off.
  // Once a phone has worked here, a short drop (an update, a loose cable) waits for it instead of showing the set-up page again.
  const [begun, setBegun] = useState(() => load('begun', false));
  useEffect(() => { if (ready) { setBegun(true); save('begun', true); } }, [ready]);
  const running = ready || (begun && (info.a.open.length || info.b.open.length));
  const [late, setLate] = useState(false);
  useEffect(() => { setLate(false); if (running) return undefined; const t = setTimeout(() => setLate(true), 20000); return () => clearTimeout(t); }, [!!running]);
  const waiting = begun && !late && settings?.webEnabled && settings?.usb;

  return (
    <div className="dark flex h-screen flex-col overflow-hidden bg-[#07080d] text-white select-none">
      {!full && (
        <header className="drag flex h-10 shrink-0 items-center gap-2 pl-4 pr-[150px] text-[12.5px] text-white/75">
          <MonitorSmartphone className="h-4 w-4 text-[#a79dff]" /><b className="font-semibold text-white" data-no-translate>{name}</b><span>Second screen</span>
        </header>
      )}
      {!running ? <Setup ready={ready} settings={settings} waiting={waiting} onSetup={() => setLate(true)} /> : (
        <>
          <main className={`flex min-h-0 flex-1 gap-2 ${full ? 'p-0' : 'px-2'}`}>{pane('a')}{split && pane('b')}</main>
          <nav aria-label="Second screen" className="flex h-[60px] shrink-0 items-center justify-center gap-1 px-3">
            <DockBtn title="Apps (Ctrl + Space)" on={launcher} onClick={() => setLauncher((v) => !v)}><LayoutGrid className="h-5 w-5" /></DockBtn>
            <DockBtn title="Back (right-click or Esc)" disabled={!top} onClick={() => send({ t: 'back' })}><ArrowLeft className="h-5 w-5" /></DockBtn>
            {cur.open.length > 0 && <i className="mx-1.5 h-6 w-px bg-white/14" />}
            <div className="flex min-w-0 items-center gap-1 overflow-x-auto py-1.5 [scrollbar-width:none]" data-open>
              {[...cur.open].sort((a, b) => a.id - b.id).map((o) => { const a = byPkg(o.pkg), on = o.id === top?.id; return (
                <span key={o.id} className="group relative shrink-0">
                  <button title={a.name} aria-label={a.name} aria-current={on} onClick={() => { send({ t: 'front', id: o.id }); setLauncher(false); }} className={`grid h-11 w-11 place-items-center rounded-[13px] outline-none transition hover:bg-white/12 focus-visible:bg-white/15 active:scale-95 ${on ? 'bg-white/16' : ''}`}><AppIcon app={a} src={icons[o.pkg]} size={30} /></button>
                  {on && <i className="absolute bottom-0 left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full bg-[#a79dff]" />}
                  <button title={`Close ${a.name}`} aria-label={`Close ${a.name}`} onClick={() => send({ t: 'close', id: o.id })} className="absolute -right-0.5 -top-0.5 grid h-4.5 w-4.5 place-items-center rounded-full bg-[#2b2f40] text-white opacity-0 transition hover:bg-[#e5484d] focus-visible:opacity-100 group-hover:opacity-100"><X className="h-3 w-3" /></button>
                </span>); })}
            </div>
            <i className="mx-1.5 h-6 w-px bg-white/14" />
            <DockBtn title="Bring the app that’s open on the phone here" onClick={() => send({ t: 'take' })}><ArrowDownToLine className="h-5 w-5 rotate-[-90deg]" /></DockBtn>
            <DockBtn title="Continue this app on the phone" disabled={!top} onClick={() => { send({ t: 'give', id: top.id }); flash('It’s on the phone now, just as you left it'); }}><Smartphone className="h-5 w-5" /></DockBtn>
            <i className="mx-1.5 h-6 w-px bg-white/14" />
            <DockBtn title={split ? 'One screen' : 'Two screens side by side'} on={split} onClick={toggleSplit}>{split ? <Square className="h-5 w-5" /> : <Columns2 className="h-5 w-5" />}</DockBtn>
            <DockBtn title="Size of text and buttons" onClick={pickZoom}><ZoomIn className="h-5 w-5" /></DockBtn>
            <DockBtn title={full ? 'Leave full screen (F11)' : 'Full screen (F11)'} onClick={() => api.winCtl('full')}>{full ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}</DockBtn>
          </nav>
        </>
      )}
      <div role="status" className={`pointer-events-none fixed bottom-[76px] left-1/2 z-20 -translate-x-1/2 rounded-xl bg-[#1b2031] px-4 py-2.5 text-[13px] shadow-2xl ring-1 ring-white/12 transition duration-200 ${toast ? 'opacity-100' : 'translate-y-2 opacity-0'}`}>{toast}</div>
    </div>
  );
}

/** Nothing connected yet: the same connection steps as in Settings, right here. */
function Setup({ ready, settings, waiting, onSetup }) {
  if (ready === null || !settings) return <div className="s2-wall m-2 grid flex-1 place-items-center rounded-[14px]"><Loader2 className="h-7 w-7 animate-spin text-white/60" /></div>;
  if (waiting) return (
    <div className="s2-wall m-2 grid flex-1 place-items-center rounded-[14px] text-center">
      <div>
        <Loader2 className="mx-auto h-7 w-7 animate-spin text-white/60" />
        <div className="mt-4 text-[15px] font-semibold">Reconnecting to your phone…</div>
        <button onClick={onSetup} className="mt-3 h-10 rounded-xl px-3.5 text-[13px] text-white/70 transition hover:bg-white/10 hover:text-white">Check the connection</button>
      </div>
    </div>
  );
  return (
    <div className="s2-wall m-2 min-h-0 flex-1 overflow-y-auto rounded-[14px]">
      <div className="mx-auto flex min-h-full max-w-[620px] flex-col justify-center px-6 py-10">
        <MonitorSmartphone className="h-9 w-9 text-white" />
        <h1 className="mt-4 text-[26px] font-semibold leading-tight tracking-tight">Give your phone a big second screen</h1>
        <p className="mt-2 max-w-[54ch] text-[14px] leading-relaxed text-white/72">Phone apps open here, with this PC’s mouse and keyboard, while the phone stays free for something else. It starts by itself once the phone is connected.</p>
        <div className="mt-6 space-y-3 rounded-2xl bg-panel-solid p-4 text-fg ring-1 ring-white/10">
          {!settings.webEnabled && <button className="h-10 rounded-xl bg-accent px-4 text-[13.5px] font-semibold text-white" onClick={() => api.updateSettings({ webEnabled: true })}>Allow phones on this PC</button>}
          {settings.webEnabled && settings.webError && <p className="text-[13px] text-bad">{settings.webError}</p>}
          {settings.webEnabled && <UsbRows on={!!settings.usb} set={(v) => api.updateSettings({ usb: v })} />}
        </div>
      </div>
    </div>
  );
}
