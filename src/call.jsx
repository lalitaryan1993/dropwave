// Calls and screen sharing on the PC: hook + the overlay UI. The WebRTC logic lives in
// electron/web/rtc.js, shared with the phone page.
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Phone, PhoneOff, Video, VideoOff, Mic, MicOff, MonitorUp, Loader2, MousePointer2, Maximize2, Minimize2 } from 'lucide-react';
import '../electron/web/rtc.js';
import '../electron/web/ring.js';
import { api } from './lib.js';
import { Avatar } from './components.jsx';

const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

export function useCalls(toast) {
  const [call, setCall] = useState(null);
  const ref = useRef(null);
  if (!ref.current) {
    ref.current = window.DWCalls({
      send: (peerId, msg) => api.rtcSend(peerId, msg),
      onChange: setCall,
      onInput: (e) => api.inputEvent(e), // rtc.js only passes these on while control is allowed
    });
  }
  // Remote control runs only while: sharing my screen, the user allowed it, and the call is up.
  const controlOn = !!(call && call.sharing && call.control && call.status !== 'ended');
  useEffect(() => {
    api.inputControl(controlOn).catch((e) => { toast(cleanErr(e), 'error'); ref.current.setControl(false); });
  }, [controlOn, toast]);
  useEffect(() => api.onRtc(({ from, msg }) => ref.current.handle(from, msg)), []);
  // Ring while someone calls us; the caller hears "ringing" until it's answered.
  const status = call?.status;
  useEffect(() => {
    if (status === 'ringing-in') window.DWRing?.incoming();
    else if (status === 'ringing-out') window.DWRing?.outgoing();
    else window.DWRing?.stop();
  }, [status]);
  useEffect(() => () => window.DWRing?.stop(), []);
  // Dev builds only: lets test scripts read call stats over the debugging port.
  useEffect(() => { if (import.meta.env.DEV) window.__dwCalls = ref.current; }, []);
  const start = async (peer, media, share) => {
    try { await ref.current.start({ id: peer.id, name: peer.name }, media, share); } catch (e) { toast(cleanErr(e), 'error'); }
  };
  return { call, calls: ref.current, start };
}

function describe(c) {
  if (c.media === 'screen') {
    if (c.role === 'callee') return c.share === 'callee' ? 'wants to see your screen' : 'wants to show you their screen';
    return c.share === 'caller' ? 'Sharing your screen' : 'Their screen';
  }
  return c.role === 'callee' ? (c.media === 'video' ? 'is video calling you' : 'is calling you') : c.media === 'video' ? 'Video call' : 'Voice call';
}

function MediaEl({ stream, muted, className, audioOnly, videoRef }) {
  const own = useRef(null);
  const ref = videoRef || own;
  useEffect(() => { if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream || null; }, [stream]);
  return audioOnly
    ? <audio ref={ref} autoPlay />
    : <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

function Elapsed({ live }) {
  const [t0] = useState(Date.now());
  const [, tick] = useState(0);
  useEffect(() => { const i = setInterval(() => tick((x) => x + 1), 1000); return () => clearInterval(i); }, []);
  if (!live) return null;
  const s = Math.floor((Date.now() - t0) / 1000);
  return <span className="tabular-nums">{String(Math.floor(s / 60)).padStart(2, '0')}:{String(s % 60).padStart(2, '0')}</span>;
}

const roundBtn = 'grid h-12 w-12 place-items-center rounded-full transition active:scale-95';

// Keys sent by name (the rest of the keyboard arrives as typed text).
const NAMED_KEYS = new Set(['Enter', 'Backspace', 'Tab', 'Escape', 'Delete', 'ArrowLeft', 'ArrowUp', 'ArrowRight', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown', ...Array.from({ length: 12 }, (_, i) => `F${i + 1}`)]);

/** Over the remote screen while we control it: mouse and keyboard go to the other PC. */
function ControlSurface({ videoRef, send }) {
  const ref = useRef(null);
  const raf = useRef(0);
  const pending = useRef(null);
  const toScreen = (e) => {
    const v = videoRef.current; if (!v?.videoWidth) return null;
    const r = v.getBoundingClientRect();
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const w = v.videoWidth * k, h = v.videoHeight * k;
    const x = (e.clientX - (r.left + (r.width - w) / 2)) / w, y = (e.clientY - (r.top + (r.height - h) / 2)) / h;
    return x < 0 || x > 1 || y < 0 || y > 1 ? null : { x, y };
  };
  const btn = (b) => (b === 2 ? 'r' : b === 1 ? 'm' : 'l');
  useEffect(() => {
    ref.current?.focus();
    const onKey = (e) => {
      if (document.activeElement !== ref.current) return;
      const mods = [e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta'].filter(Boolean);
      if (NAMED_KEYS.has(e.key)) send({ t: 'key', key: e.key, mods });
      else if ((e.ctrlKey || e.altKey || e.metaKey) && /^[a-z]$/i.test(e.key)) send({ t: 'key', key: e.key.toUpperCase(), mods });
      else if (e.key.length === 1) send({ t: 'text', s: e.key });
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [send]);
  return (
    <div
      ref={ref} tabIndex={0} className="absolute inset-0 cursor-crosshair outline-none"
      onPointerMove={(e) => { const p = toScreen(e); if (!p) return; pending.current = p; if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; send({ t: 'move', ...pending.current }); }); }}
      onPointerDown={(e) => { ref.current.focus(); const p = toScreen(e); if (!p) return; e.currentTarget.setPointerCapture(e.pointerId); send({ t: 'move', ...p }); send({ t: 'down', b: btn(e.button) }); }}
      onPointerUp={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) send({ t: 'up', b: btn(e.button) }); }}
      onWheel={(e) => send({ t: 'wheel', dy: Math.round(Math.max(-1200, Math.min(1200, -e.deltaY))) })}
      onContextMenu={(e) => e.preventDefault()}
    />
  );
}

/** Someone is calling or asking for the screen: who, what, and two big buttons. */
function Incoming({ c, calls }) {
  const screenAsk = c.media === 'screen' && c.share === 'callee';
  const kind = c.media === 'screen' ? (screenAsk ? 'Wants to see your screen' : 'Wants to show you their screen') : c.media === 'video' ? 'Incoming video call' : 'Incoming voice call';
  const AcceptIcon = screenAsk ? MonitorUp : c.media === 'video' ? Video : Phone;
  // No keyboard shortcuts: a ring brings this window to the front, and an Enter meant for another
  // app must never answer a call or share the screen.
  return (
    <motion.div className="fixed inset-0 z-[70] grid place-items-center overflow-hidden bg-[#06070c]/85 backdrop-blur-md" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
      <div className="pointer-events-none absolute left-1/2 top-[38%] h-[640px] w-[640px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60 blur-3xl"
        style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--accent) 55%, transparent), transparent 65%)' }} />
      <motion.div initial={{ scale: 0.94, y: 16, opacity: 0 }} animate={{ scale: 1, y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 260, damping: 24 }}
        className="relative w-[400px] rounded-[34px] border border-white/10 bg-[#10121b]/90 px-8 pb-9 pt-11 text-center text-white shadow-[0_50px_120px_-30px_rgba(0,0,0,.95)]">
        <div className="relative mx-auto grid h-[168px] w-[168px] place-items-center">
          {[0, 1, 2].map((i) => (
            <span key={i} className="absolute inset-[22px] rounded-full border-2 border-accent/60 [animation:ring-wave_2.4s_cubic-bezier(.2,.6,.3,1)_infinite]" style={{ animationDelay: `${i * 0.8}s` }} />
          ))}
          <Avatar id={c.peer.id} name={c.peer.name} size={112} />
        </div>
        <div className="mt-6 text-[11.5px] font-semibold uppercase tracking-[.16em] text-white/55">{kind}</div>
        <div className="mt-1.5 truncate font-display text-[28px] font-bold leading-tight">{c.peer.name}</div>
        <div className="mt-1 text-[13.5px] text-white/60">on your Wi-Fi · DropWave</div>
        {screenAsk && <div className="mt-4 rounded-2xl bg-warn/12 px-4 py-2.5 text-[12.5px] leading-snug text-warn">They will see everything on your main screen until you stop sharing.</div>}
        <div className="mt-9 flex justify-center gap-16">
          <div className="flex flex-col items-center gap-2">
            <button onClick={() => calls.decline()} title="Decline"
              className="grid h-[68px] w-[68px] place-items-center rounded-full bg-bad text-white shadow-[0_12px_30px_-8px_rgba(229,72,77,.8)] transition hover:brightness-110 active:scale-95">
              <PhoneOff className="h-7 w-7" />
            </button>
            <span className="text-[12.5px] text-white/70">Decline</span>
          </div>
          <div className="flex flex-col items-center gap-2">
            <button onClick={() => calls.accept()} title="Accept"
              className="relative grid h-[68px] w-[68px] place-items-center rounded-full bg-good text-white shadow-[0_12px_30px_-8px_rgba(18,163,107,.9)] transition hover:brightness-110 active:scale-95">
              <span className="absolute inset-0 rounded-full bg-good [animation:ring-beat_1.6s_ease-out_infinite]" />
              <AcceptIcon className="relative h-7 w-7 [animation:ring-shake_1.6s_ease-in-out_infinite]" />
            </button>
            <span className="text-[12.5px] text-white/70">{screenAsk ? 'Share screen' : 'Accept'}</span>
          </div>
        </div>
      </motion.div>
    </motion.div>
  );
}

export function CallLayer({ call, calls }) {
  return <AnimatePresence>{call && <CallView key={call.id} c={call} calls={calls} />}</AnimatePresence>;
}

function CallView({ c, calls }) {
  const boxRef = useRef(null);
  const videoRef = useRef(null);
  const [isFull, setIsFull] = useState(false);
  useEffect(() => {
    const on = () => setIsFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', on);
    return () => { document.removeEventListener('fullscreenchange', on); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); };
  }, []);
  const ended = c.status === 'ended';
  const statusText = ended ? (c.reason || 'Call ended') : c.status === 'ringing-out' ? 'Ringing…' : c.status === 'connecting' ? 'Connecting…' : null;

  // Incoming: a full ringing screen, like a phone call.
  if (c.status === 'ringing-in') return <Incoming c={c} calls={calls} />;

  const seesVideo = c.media === 'video' || (c.media === 'screen' && !c.sharing);
  const watching = c.media === 'screen' && !c.sharing && c.status === 'live';
  const controls = (
    <div className="flex items-center gap-3">
      {watching && (
        <button onClick={() => { if (!c.control) calls.requestControl(); }} disabled={c.controlPending}
          className={`${roundBtn} ${c.control ? 'bg-warn text-black' : 'bg-white/15 text-white hover:bg-white/25'} disabled:opacity-60`}
          title={c.control ? 'You are controlling this PC (they can stop it)' : c.controlPending ? 'Asking…' : 'Ask to control their mouse & keyboard'}>
          {c.controlPending ? <Loader2 className="h-5 w-5 animate-spin" /> : <MousePointer2 className="h-5 w-5" />}
        </button>
      )}
      {watching && (
        <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : boxRef.current?.requestFullscreen())} className={`${roundBtn} bg-white/15 text-white hover:bg-white/25`} title="Full screen">
          {isFull ? <Minimize2 className="h-5 w-5" /> : <Maximize2 className="h-5 w-5" />}
        </button>
      )}
      {c.hasMic && (
        <button onClick={() => calls.toggleMute()} className={`${roundBtn} ${c.muted ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'}`} title={c.muted ? 'Unmute' : 'Mute'}>
          {c.muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        </button>
      )}
      {c.media === 'video' && c.local && (
        <button onClick={() => calls.toggleCam()} className={`${roundBtn} ${c.camOff ? 'bg-white text-black' : 'bg-white/15 text-white hover:bg-white/25'}`} title={c.camOff ? 'Turn camera on' : 'Turn camera off'}>
          {c.camOff ? <VideoOff className="h-5 w-5" /> : <Video className="h-5 w-5" />}
        </button>
      )}
      <button onClick={() => calls.end()} disabled={ended} className={`${roundBtn} bg-bad text-white disabled:opacity-50`} title={c.sharing ? 'Stop sharing' : 'End'}>
        <PhoneOff className="h-5 w-5" />
      </button>
    </div>
  );

  // Watching a screen or on a video call: big view.
  if (seesVideo) {
    return (
      <motion.div ref={boxRef} className="group fixed inset-4 z-[70] overflow-hidden rounded-3xl border border-line-strong bg-black shadow-2xl" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.98 }}>
        {c.remote ? <MediaEl stream={c.remote} className="h-full w-full object-contain" videoRef={videoRef} /> : (
          <div className="grid h-full place-items-center text-white/80">
            <div className="text-center"><Avatar id={c.peer.id} name={c.peer.name} size={84} /><div className="mt-3 flex items-center justify-center gap-2 text-[14px]">{!ended && <Loader2 className="h-4 w-4 animate-spin" />}{statusText}</div></div>
          </div>
        )}
        {watching && c.control && <ControlSurface videoRef={videoRef} send={calls.sendInput} />}
        {c.media === 'video' && c.local && !c.camOff && (
          <MediaEl stream={c.local} muted className="absolute right-4 top-4 h-36 w-56 rounded-2xl border border-white/20 bg-black object-cover shadow-xl [transform:scaleX(-1)]" />
        )}
        <div className={`absolute inset-x-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/70 to-transparent px-5 py-4 text-white ${c.control ? 'pointer-events-none opacity-0 transition group-hover:opacity-100' : ''}`}>
          <span className="font-semibold">{c.peer.name}</span>
          <span className="text-[13px] text-white/70">{describe(c)} {c.status === 'live' && <>· <Elapsed live /></>} {statusText && c.remote ? `· ${statusText}` : ''}</span>
        </div>
        <div className={`absolute inset-x-0 bottom-0 flex justify-center pb-6 ${c.control ? 'pointer-events-none [&>*]:pointer-events-auto' : 'bg-gradient-to-t from-black/70 to-transparent pt-10'}`}>{controls}</div>
      </motion.div>
    );
  }

  // Voice call, or sharing my own screen: a compact bar.
  return (
    <motion.div className="fixed bottom-6 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-4 rounded-full border border-line-strong bg-[#14151d] py-2 pl-2 pr-3 text-white shadow-2xl" initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }}>
      {c.remote && <MediaEl stream={c.remote} audioOnly />}
      <Avatar id={c.peer.id} name={c.peer.name} size={44} />
      {c.sharing && c.controlAsked && !ended && (
        <div className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-warn/15 py-1.5 pl-3 pr-1.5 text-[12.5px]">
          <MousePointer2 className="h-4 w-4 shrink-0 text-warn" />
          <span>{c.peer.name} wants to control your mouse &amp; keyboard</span>
          <button onClick={() => calls.setControl(false)} className="rounded-full px-3 py-1 text-white/80 hover:bg-white/10">Deny</button>
          <button onClick={() => calls.setControl(true)} className="rounded-full bg-warn px-3 py-1 font-semibold text-black">Allow</button>
        </div>
      )}
      {c.sharing && c.control && !ended && (
        <button onClick={() => calls.setControl(false)} className="flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full bg-warn px-3.5 py-2 text-[12.5px] font-semibold text-black" title="Take back your mouse and keyboard">
          <MousePointer2 className="h-4 w-4 shrink-0" /> {c.peer.name} is in control · Stop
        </button>
      )}
      <div className="min-w-[150px]">
        <div className="text-[14px] font-semibold">{c.sharing ? <span className="flex items-center gap-1.5"><span className="h-2 w-2 animate-pulse rounded-full bg-bad" /> Sharing your screen</span> : c.peer.name}</div>
        <div className="text-[12px] text-white/60">{c.sharing ? `with ${c.peer.name}` : describe(c)} {c.status === 'live' ? <>· <Elapsed live /></> : statusText ? `· ${statusText}` : ''}</div>
      </div>
      {controls}
    </motion.div>
  );
}
