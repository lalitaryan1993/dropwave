// Home camera: old phones that watch a room. Live picture and sound, and what they recorded, kept on this PC
// (electron/homecam.cjs). The phone's side is HomeCam.kt.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Cctv, Play, Square, SwitchCamera, Flashlight, Volume2, VolumeX, FolderOpen, Trash2, Loader2, Radio, Smartphone, Plug, WifiOff, ChevronLeft, ChevronRight, Maximize, ShieldCheck, Camera } from 'lucide-react';
import { api, fmtSize } from './lib.js';
import { Button, Modal } from './components.jsx';
import { fileUrl } from './viewer.js';
import { useAppLang } from './ghar.jsx';
import { Aim, AimBar, useAim } from './homecam-aim.jsx';
import '../electron/capture-core.js';
import './homecam.css';

const err = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const loc = () => (document.documentElement.lang === 'hi' ? 'hi-IN' : 'en-GB');
const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const mid = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d).getTime(); };
const dayName = (day) => { const n = Math.round((mid(new Date().toLocaleDateString('sv-SE')) - mid(day)) / 864e5); return n === 0 ? 'Today' : n === 1 ? 'Yesterday' : new Date(mid(day)).toLocaleDateString(loc(), { weekday: 'short', day: 'numeric', month: 'short' }); };
const big = '!h-11 !rounded-[13px] !px-5 !text-[14.5px] !font-semibold';

/** The live picture of one phone on a canvas, turned upright, with its sound when `loud`. */
function Live({ id, loud, onState, onView }) {
  const canvas = useRef(null), sound = useRef(null);
  useEffect(() => {
    let dec = null, config = null, needKey = true, turn = 0, aud = null, gone = false, seen = 0, soft = false, broke = 0;
    const C = window.DWCapture;
    const make = () => {
      if (dec && dec.state !== 'closed') dec.close();
      dec = new VideoDecoder({
        output: (f) => {
          const c = canvas.current;
          if (c) {
            const side = turn % 180 !== 0, w = side ? f.displayHeight : f.displayWidth, h = side ? f.displayWidth : f.displayHeight;
            if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
            const g = c.getContext('2d', { alpha: false });
            g.setTransform(1, 0, 0, 1, w / 2, h / 2); g.rotate((turn * Math.PI) / 180); g.drawImage(f, -f.displayWidth / 2, -f.displayHeight / 2);
          }
          f.close(); if (!seen++ && !gone) onState('on');
        },
        // An error closes the decoder for good (the graphics card was busy or restarted): go on with a new one that doesn't need it.
        error: (e) => { console.warn('live picture', e?.name, e?.message); soft = true; if (!gone && broke++ < 5) setTimeout(() => { if (!gone && config) make(); }, 200); },
      });
      dec.configure({ codec: C.codecFrom(config), optimizeForLatency: true, hardwareAcceleration: soft ? 'prefer-software' : 'prefer-hardware' }); needKey = true;
    };
    const makeSound = (asc) => {
      try { aud?.close(); } catch {}
      sound.current?.ctx.close(); const ctx = new AudioContext(), gain = ctx.createGain(); gain.gain.value = 0; gain.connect(ctx.destination); sound.current = { ctx, gain }; let at = 0;
      const rates = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000]; const n = (asc[0] << 8) | asc[1];
      aud = new AudioDecoder({
        output: (a) => {
          const b = ctx.createBuffer(a.numberOfChannels, a.numberOfFrames, a.sampleRate); for (let i = 0; i < a.numberOfChannels; i++) a.copyTo(b.getChannelData(i), { planeIndex: i, format: 'f32-planar' });
          a.close(); const now = ctx.currentTime; if (at < now || at > now + 0.6) at = now + 0.12;
          const s = ctx.createBufferSource(); s.buffer = b; s.connect(gain); s.start(at); at += b.duration;
        }, error: () => {},
      });
      aud.configure({ codec: 'mp4a.40.2', sampleRate: rates[(n >> 7) & 15] || 44100, numberOfChannels: (n >> 3) & 15 || 1, description: asc });
      canvas.current?.dispatchEvent(new Event('dw-sound'));
    };
    const off = api.onHomecamFrame((m) => {
      if (m.id !== id) return;
      const b = m.data instanceof Uint8Array ? m.data : new Uint8Array(m.data);
      if (m.type === -1) return onState('off');
      if (m.type === 3) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); turn = b.byteLength >= 12 ? v.getUint32(8) : 0; return; }
      if (m.type === 7) { try { onView(JSON.parse(new TextDecoder().decode(b))); } catch {} return; }
      if (m.type === 1) { // the same again: keep the decoder, a new one takes seconds on a busy PC
        const same = config?.length === b.length && config.every((v, k) => v === b[k]); if (same && dec?.state === 'configured') return;
        config = b.slice(); make(); return;
      }
      if (m.type === 5) { makeSound(b.slice()); return; }
      if (m.type === 6) { if (aud?.state === 'configured') aud.decode(new EncodedAudioChunk({ type: 'key', timestamp: m.pts, data: b })); return; }
      if (dec?.state !== 'configured') return;
      if (m.type === 2) { const both = new Uint8Array(config.length + b.length); both.set(config); both.set(b, config.length); dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: m.pts, data: both })); needKey = false; }
      else if (m.type === 0 && !needKey) { if (dec.decodeQueueSize > 12) { needKey = true; return; } dec.decode(new EncodedVideoChunk({ type: 'delta', timestamp: m.pts, data: b })); }
    });
    api.homecamDo(id, 'watch').catch((e) => onState('off', err(e)));
    const slow = setTimeout(() => { if (!seen && !soft && config) { soft = true; make(); } }, 4000); // the graphics card gives nothing: do it without
    const late = setTimeout(() => { if (!seen) onState('off', 'No picture came. Is DropWave open on the phone, on the same Wi-Fi?'); }, 15000);
    return () => { gone = true; clearTimeout(late); clearTimeout(slow); off(); try { dec?.close(); } catch {} try { aud?.close(); } catch {} sound.current?.ctx.close(); sound.current = null; api.homecamDo(id, 'unwatch').catch(() => {}); };
  }, [id]);
  useEffect(() => { const set = () => { if (sound.current) { sound.current.gain.gain.value = loud ? 1 : 0; if (loud) sound.current.ctx.resume(); } }; set(); const c = canvas.current; c.addEventListener('dw-sound', set); return () => c.removeEventListener('dw-sound', set); }, [loud, id]);
  return <canvas ref={canvas} className="hc-pic" aria-label="Live picture" />;
}

/** One day: what was recorded, on a line of 24 hours. */
function DayLine({ day, clips, at, onPick }) {
  const box = useRef(null), t0 = mid(day), pos = (t) => `${((t - t0) / 864e5) * 100}%`;
  const [hover, setHover] = useState(null);
  const time = (e) => { const r = box.current.getBoundingClientRect(); return t0 + Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)) * 864e5; };
  // Clips that follow each other are drawn as one piece.
  const runs = []; for (const c of clips) { const l = runs.at(-1); if (l && c.start - l.end < 20000) l.end = c.start + c.s * 1000; else runs.push({ start: c.start, end: c.start + c.s * 1000 }); }
  return (
    <div className="hc-line">
      <div ref={box} className="hc-track" role="slider" tabIndex={0} aria-label="Time of the day" aria-valuemin={0} aria-valuemax={1440} aria-valuenow={Math.round(((at || t0) - t0) / 60000)} aria-valuetext={at ? clock(at) : ''}
        onMouseMove={(e) => setHover(time(e))} onMouseLeave={() => setHover(null)} onClick={(e) => onPick(time(e))}
        onKeyDown={(e) => { const d = { ArrowRight: 60000, ArrowLeft: -60000, PageUp: 3600000, PageDown: -3600000 }[e.key]; if (d) { e.preventDefault(); onPick((at || clips[0]?.start || t0) + d, d); } }}>
        {runs.map((r) => <i key={r.start} style={{ left: pos(r.start), width: `max(2px, ${((r.end - r.start) / 864e5) * 100}%)` }} />)}
        {hover && <span className="hc-tip" style={{ left: pos(hover) }} data-no-translate>{clock(hover)}</span>}
        {at && <b style={{ left: pos(at) }} />}
      </div>
      <div className="hc-hours" aria-hidden="true" data-no-translate>{[0, 3, 6, 9, 12, 15, 18, 21, 24].map((h) => <span key={h}>{String(h).padStart(2, '0')}</span>)}</div>
    </div>
  );
}

function Select({ value, onChange, options, label }) {
  return <select aria-label={label} className="hc-select" value={value} onChange={(e) => onChange(Number(e.target.value))}>{options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select>;
}

export function HomeCamView({ toast }) {
  useAppLang();
  const [s, setS] = useState(null), [cam, setCam] = useState(null), [day, setDay] = useState(null), [clips, setClips] = useState([]);
  const [show, setShow] = useState(null); // { live: id } | { clip }
  const [live, setLive] = useState({ state: '' }), [loud, setLoud] = useState(false), [at, setAt] = useState(null), [ask, setAsk] = useState(null);
  const [said, setSaid] = useState(null);
  const video = useRef(null), stage = useRef(null), jump = useRef(0);
  const load = useCallback(() => api.homecamState().then(setS).catch((e) => toast(err(e), 'error')), [toast]);
  useEffect(() => { load(); let t = 0; const off = api.onHomecam((m) => { if (m.error) toast(m.error, 'error'); clearTimeout(t); t = setTimeout(load, 200); }); const i = setInterval(load, 30000); return () => { off(); clearInterval(i); clearTimeout(t); }; }, [load, toast]);

  const phones = s?.phones || [];
  const names = s ? [...new Set([...phones.filter((p) => p.cam?.on && p.cam.mode === 'home').map((p) => p.folder), ...s.cams.map((c) => c.name)])] : [];
  const name = names.includes(cam) ? cam : names[0] || null;
  const phone = phones.find((p) => p.folder === name) || null, on = !!phone?.cam?.on && phone.cam.mode === 'home';
  const days = s?.cams.find((c) => c.name === name)?.days || [];
  const today = days.find((d) => d.day === day)?.day || days[0]?.day || null, stamp = days.find((d) => d.day === today)?.clips;
  useEffect(() => { let ok = true; if (name && today) api.homecamDay(name, today).then((l) => ok && setClips(l)).catch(() => {}); else setClips([]); return () => { ok = false; }; }, [name, today, stamp]);
  useEffect(() => { setShow(null); setAt(null); setLive({ state: '' }); }, [name, today]);
  useEffect(() => { if (!on && show?.live) { setShow(null); setLive({ state: '' }); } }, [on, show]);

  const watch = () => { setAt(null); setSaid(null); setLive({ state: 'wait' }); setShow({ live: phone.id }); };
  // The Wi-Fi hiccups: a live picture that was there is asked for again by itself, three times at most.
  const again = useRef({ on: false, n: 0 });
  const onLive = useCallback((state, why) => {
    const a = again.current;
    if (state === 'on') { a.on = true; clearTimeout(a.t); a.t = setTimeout(() => { a.n = 0; }, 20000); }
    if (state === 'off') {
      clearTimeout(a.t);
      if (a.on && !why && a.n < 3) { a.on = false; a.n++; setLive({ state: 'wait' }); setTimeout(() => setShow((s) => (s?.live ? { live: s.live, n: Date.now() } : s)), 1200); return; }
      a.on = false; a.n = 0; setShow(null);
    }
    setLive({ state, why });
  }, []);
  const play = (c, t = c.start) => { jump.current = Math.max(0, (t - c.start) / 1000); if (show?.clip?.file === c.file && video.current) video.current.currentTime = jump.current; setShow({ clip: c }); setAt(t); };
  const pick = (t, dir) => {
    if (!clips.length) return;
    const hit = clips.find((c) => t >= c.start && t < c.start + c.s * 1000); if (hit) return play(hit, t);
    const c = dir > 0 ? clips.find((x) => x.start > t) : dir < 0 ? clips.filter((x) => x.start < t).at(-1) : clips.reduce((a, b) => (Math.min(Math.abs(b.start - t), Math.abs(b.start + b.s * 1000 - t)) < Math.min(Math.abs(a.start - t), Math.abs(a.start + a.s * 1000 - t)) ? b : a));
    if (c) play(c);
  };
  const i = show?.clip ? clips.findIndex((c) => c.file === show.clip.file) : -1;
  const aim = useAim(phone?.id, said);
  const some = clips.slice(-10), secs = some.reduce((n, q) => n + q.s, 0), perDay = secs >= 60 ? (some.reduce((n, q) => n + q.size, 0) / secs) * 86400 : 0;
  const photo = () => stage.current.querySelector('canvas').toBlob((b) => b.arrayBuffer().then((a) => api.homecamPhoto(name, new Uint8Array(a))).then(() => toast('Photo saved in the camera’s folder')).catch((e) => toast(err(e), 'error')), 'image/jpeg', 0.92);
  const act = (what, more) => api.homecamDo(phone.id, what, more).catch((e) => toast(err(e), 'error'));
  const start = (p) => api.homecamDo(p.id, 'start', { sound: true }).then(() => toast(`Look at ${p.name} and tap the notification to start`)).catch((e) => toast(err(e), 'error'));

  if (!s) return <div className="grid h-full place-items-center text-muted"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  const free = phones.filter((p) => p.online && !p.cam?.on);
  const Ready = () => free.map((p) => p.cam?.old || !p.cam
    ? <div key={p.id} className="hc-ph"><Smartphone /><span><b data-no-translate>{p.name}</b><small>Update DropWave on this phone to use it as a camera</small></span></div>
    : <div key={p.id} className="hc-ph"><Smartphone /><span><b data-no-translate>{p.name}</b><small>{p.cam.asked ? 'Tap the notification on the phone' : 'Ready'}</small></span><Button variant="primary" className="!h-10" onClick={() => start(p)}>Start</Button></div>);

  if (!name) return (
    <div className="hc hc-empty">
      <div className="hc-room" aria-hidden="true"><div className="hc-beam" /><div className="hc-cam"><i /></div></div>
      <div>
        <h1>Your old phone, now a camera at home</h1>
        <p className="hc-lead">Put it in the shop, the baby’s room or by the door. Watch it live here, and find the recordings on this PC. No account and no cloud.</p>
        {free.length ? <div className="hc-list"><Ready /></div> : <p className="hc-none"><WifiOff className="h-4 w-4" />No phone is connected right now</p>}
        <ol className="hc-steps">
          <li>Open DropWave on the old phone and connect it to this PC.</li><li>There, tap “Home camera”, then “Start the camera”.</li><li>Keep it on its charger. You can turn its screen off.</li>
        </ol>
        <p className="hc-note"><ShieldCheck className="h-4 w-4 shrink-0" />Works on your home Wi-Fi. The phone always shows that its camera is on. Tell the people in the room.</p>
      </div>
    </div>
  );

  const c = phone?.cam;
  return (
    <div className="hc">
      <div className="hc-main">
        <div className="hc-head">
          <h1 data-no-translate>{name}</h1>
          <span className={`hc-badge ${on && phone.online && !c.problem ? 'on' : ''}`}><i />{!on ? 'Off' : !phone.online ? 'Not reachable' : c.problem ? 'Waiting' : 'On'}</span>
          {names.length > 1 && <div className="hc-tabs">{names.map((n) => <button key={n} aria-pressed={n === name} onClick={() => setCam(n)} data-no-translate>{n}</button>)}</div>}
        </div>
        {on && phone.allowed === null && <div className="hc-ask" role="alert"><span><b>Keep this camera’s recordings on this PC?</b><small>Until you say yes, they wait on the phone.</small></span><Button variant="primary" className="!h-10" onClick={() => api.homecamAllow(phone.id, true).then(setS)}>Yes, keep them</Button><Button variant="soft" className="!h-10" onClick={() => api.homecamAllow(phone.id, false).then(setS)}>No</Button></div>}
        {on && phone.allowed === false && <div className="hc-ask"><span><small>Recordings of this camera are not kept on this PC.</small></span><Button variant="soft" className="!h-10" onClick={() => api.homecamAllow(phone.id, true).then(setS)}>Keep them</Button></div>}
        {(on ? c.problem || c.heat === 1 : c?.problem) && <div className="hc-ask"><span><small>{c.problem || 'The phone is warm, so the picture is a little simpler for now.'}</small></span></div>}

        <div ref={stage} className="hc-stage">
          {show?.live && <Live key={show.n || 0} id={show.live} loud={loud} onState={onLive} onView={setSaid} />}
          {show?.clip && <video key={show.clip.file} ref={video} className="hc-pic" src={fileUrl(show.clip.file)} autoPlay controls controlsList="nodownload noremoteplayback" disablePictureInPicture
            onLoadedMetadata={(e) => { if (jump.current) e.target.currentTime = Math.min(jump.current, e.target.duration - 0.2); jump.current = 0; }}
            onTimeUpdate={(e) => setAt(show.clip.start + e.target.currentTime * 1000)} onEnded={() => { if (clips[i + 1]) play(clips[i + 1]); }} onError={() => toast('This recording can’t be played', 'error')} />}
          {!show && <div className="hc-idle">
            {on && phone.online ? <><button className="hc-play" onClick={watch} aria-label="Watch live"><Play /></button><b>Watch live</b></> : <><Cctv /><b>{clips.length ? 'Choose a time below' : 'This camera is off'}</b></>}
            {live.why && <small role="alert">{live.why}</small>}
          </div>}
          {show?.live && live.state === 'wait' && <div className="hc-idle"><Loader2 className="animate-spin" /><b>Connecting to the camera…</b></div>}
          {show?.live && live.state === 'on' && <>{c?.view ? <Aim stage={stage} aim={aim} said={said} follow={{ on: !!c.follow, toggle: () => act('set', { follow: !c.follow }) }} /> : null}<span className="hc-tag"><Radio />Live</span>
            <div className="hc-ctl">
              {c?.sound && <button onClick={() => setLoud(!loud)} aria-pressed={loud} title={loud ? 'Mute' : 'Listen'} aria-label={loud ? 'Mute' : 'Listen'}>{loud ? <Volume2 /> : <VolumeX />}</button>}
              <button onClick={() => act('set', { front: !c.front })} title="Front or back camera" aria-label="Front or back camera"><SwitchCamera /></button>
              {!c?.front && <button onClick={() => act('set', { torch: !c.torch })} aria-pressed={!!c?.torch} title="Light" aria-label="Light"><Flashlight /></button>}
              <button onClick={photo} title="Take a photo" aria-label="Take a photo"><Camera /></button>
              <button onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stage.current.requestFullscreen())} title="Full screen" aria-label="Full screen"><Maximize /></button>
              <button onClick={() => { setShow(null); setLive({ state: '' }); }} title="Stop watching" aria-label="Stop watching"><Square /></button>
            </div></>}
        </div>
        {show?.live && live.state === 'on' && c?.view && <AimBar id={phone.id} name={name} cam={c} aim={aim} />}

        {today ? <>
          <div className="hc-days">{days.slice(0, 31).map((d) => <button key={d.day} aria-pressed={d.day === today} onClick={() => setDay(d.day)}><b>{dayName(d.day)}</b></button>)}</div>
          <DayLine day={today} clips={clips} at={at} onPick={pick} />
          <div className="hc-foot">
            <Button variant="soft" disabled={i <= 0} onClick={() => play(clips[i - 1])} aria-label="Earlier recording"><ChevronLeft className="h-4 w-4" />Earlier</Button>
            <Button variant="soft" disabled={i < 0 || i >= clips.length - 1} onClick={() => play(clips[i + 1])} aria-label="Later recording">Later<ChevronRight className="h-4 w-4" /></Button>
            {on && show?.clip && <Button variant="soft" onClick={watch}><Radio className="h-4 w-4" />Back to live</Button>}
            <span className="flex-1" />
            <Button variant="danger" onClick={() => setAsk(today)}><Trash2 className="h-4 w-4" />Delete this day</Button>
          </div></> : <p className="hc-note">The first recording appears here about 2 minutes after the camera starts.</p>}
      </div>

      <aside className="hc-side">
        {phone && <section><h2>This camera</h2>
          <dl>
            <div><dt>Battery</dt><dd data-no-translate>{phone.battery == null ? '—' : `${phone.battery}%`}{phone.charging && <Plug className="ml-1 inline h-3.5 w-3.5" />}</dd></div>
            {on && <div><dt>On since</dt><dd data-no-translate>{clock(c.since)}</dd></div>}
            {c?.waiting > 0 && <div><dt>Waiting on the phone</dt><dd data-no-translate>{fmtSize(c.waitingBytes)}</dd></div>}
          </dl>
          {on && !phone.charging && phone.battery != null && <p className="hc-note">Connect its charger, or it stops when the battery is empty.</p>}
          {on ? <Button variant="soft" className="mt-3 w-full !h-10" disabled={!phone.online} onClick={() => act('stop')}><Square className="h-4 w-4" />Stop the camera</Button>
            : phone.online && c && !c.old && <Button variant="primary" className="mt-3 w-full !h-10" onClick={() => start(phone)}>Start the camera</Button>}
        </section>}
        {free.some((p) => p.folder !== name) && <section><h2>Another camera</h2><div className="hc-list">{free.filter((p) => p.folder !== name).map((p) => <div key={p.id} className="hc-ph"><Smartphone /><span><b data-no-translate>{p.name}</b><small>{!p.cam || p.cam.old ? 'Needs an update' : p.cam.asked ? 'Tap the notification on the phone' : 'Ready'}</small></span>{p.cam && !p.cam.old && <Button variant="soft" onClick={() => start(p)}>Start</Button>}</div>)}</div></section>}
        <section><h2>Recordings on this PC</h2>
          <dl><div><dt>Used</dt><dd data-no-translate>{fmtSize(s.bytes)}</dd></div><div><dt>Free on this drive</dt><dd data-no-translate>{fmtSize(s.free)}</dd></div>
            {perDay > 0 && <div><dt>A full day takes about</dt><dd data-no-translate>{fmtSize(perDay)}</dd></div>}
            <div><dt>Delete after</dt><dd><Select label="Delete after" value={s.days} onChange={(d) => api.homecamKeep({ days: d }).then(setS)} options={[[1, '1 day'], [3, '3 days'], [7, '7 days'], [14, '14 days'], [30, '30 days'], [0, 'Never']]} /></dd></div>
            <div><dt>Use at most</dt><dd><Select label="Use at most" value={s.gb} onChange={(g) => api.homecamKeep({ gb: g }).then(setS)} options={[10, 25, 50, 100, 250, 500].map((g) => [g, `${g} GB`])} /></dd></div></dl>
          <div className="mt-3 flex gap-2"><Button variant="soft" className="flex-1 !h-10" onClick={() => api.homecamFolder()}><FolderOpen className="h-4 w-4" />Open folder</Button><Button variant="soft" className="!h-10" onClick={() => api.homecamChoose().then(setS)}>Change</Button></div>
          <p className="hc-note">The oldest go first.</p>
        </section>
      </aside>
      {ask && <Modal onClose={() => setAsk(null)}><h3 className="text-[18px] font-semibold">Delete this day’s recordings?</h3><p className="mt-2 text-[14px] text-muted"><span>{dayName(ask)}</span> · <span data-no-translate>{name}</span></p><p className="mt-1 text-[14px] text-muted">They can’t be brought back.</p>
        <div className="mt-5 flex justify-end gap-2"><Button variant="soft" className={big} onClick={() => setAsk(null)}>Cancel</Button><Button variant="soft" className={`${big} !border-transparent !bg-[#c9323a] !text-white`} onClick={() => { const d = ask; setAsk(null); setShow(null); setTimeout(() => api.homecamRemove(name, d).then(load).catch((e) => toast(err(e), 'error')), 150); }}>Delete</Button></div></Modal>}
    </div>
  );
}
