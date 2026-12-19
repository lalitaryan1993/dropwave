import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Tv, Play, Pause, SkipBack, SkipForward, Square, Plus, X, Loader2, RefreshCw, Image as ImageIcon, Film, Music, Repeat, Volume2, Unplug, UploadCloud, MonitorUp, Folder, Clapperboard } from 'lucide-react';
import { api } from './lib.js';

const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const fmt = (s) => { s = Math.max(0, Math.round(s || 0)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return `${h ? h + ':' + String(m).padStart(2, '0') : m}:${String(s % 60).padStart(2, '0')}`; };
const KindIcon = ({ kind, className }) => (kind === 'video' ? <Film className={className} /> : kind === 'music' ? <Music className={className} /> : <ImageIcon className={className} />);

// This PC's screen (with its sound) on a TV running DropWave TV, over WebRTC: about a quarter of a
// second behind, so slides, videos and even games work. The offer goes to the TV app, which answers.
// How the picture is sent: smooth motion, a balance, or sharp text.
const QUALITY = {
  smooth: { label: 'Smooth', note: '60 fps · videos and games', fps: 60, maxH: 1080, kbps: 12000, pref: 'maintain-framerate', hint: 'motion' },
  balanced: { label: 'Balanced', note: '30 fps · 1080p', fps: 30, maxH: 1080, kbps: 8000, pref: 'balanced', hint: '' },
  sharp: { label: 'Sharp', note: 'Full size · slides and text', fps: 30, maxH: 2160, kbps: 12000, pref: 'maintain-resolution', hint: 'detail' },
};

async function sendScreen(host, port, from, quality = 'balanced') {
  const q = QUALITY[quality] || QUALITY.balanced;
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: q.fps, height: { max: q.maxH } }, audio: true });
  try { if (q.hint) stream.getVideoTracks()[0].contentHint = q.hint; } catch {}
  const pc = new RTCPeerConnection({ iceServers: [] });
  for (const t of stream.getTracks()) pc.addTrack(t, stream);
  const tx = pc.getTransceivers().find((x) => x.sender.track?.kind === 'video');
  // VP8 first: every TV's WebView decodes it in WebRTC. Many TV WebViews list H.264 but have no
  // decoder for it there (the picture stays stuck on the play icon), so H.264 only comes after.
  try {
    const caps = RTCRtpSender.getCapabilities('video').codecs;
    const rank = (c) => (/vp8/i.test(c.mimeType) ? 0 : /h264/i.test(c.mimeType) && /42e01f|42001f/i.test(c.sdpFmtpLine || '') ? 1 : 5);
    tx.setCodecPreferences([...caps].sort((a, b) => rank(a) - rank(b)));
  } catch {}
  try {
    const p = tx.sender.getParameters();
    p.encodings = [{ maxBitrate: q.kbps * 1000, maxFramerate: q.fps }];
    p.degradationPreference = q.pref;
    await tx.sender.setParameters(p);
  } catch {}
  await pc.setLocalDescription(await pc.createOffer());
  await new Promise((r) => { if (pc.iceGatheringState === 'complete') return r(); const t = setTimeout(r, 2000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); r(); } }; });
  // The app sends it (the page itself may only talk to DropWave).
  const res = await api.tvRtc(host, Number(port), 'offer', JSON.stringify({ sdp: pc.localDescription.sdp, from, kind: 'screen' }))
    .catch(() => ({ error: 'The TV didn’t answer. Is DropWave TV open on it?' }));
  if (!res?.sdp) { pc.close(); stream.getTracks().forEach((t) => t.stop()); throw new Error(res?.error || 'The TV said no'); }
  // Same Wi-Fi: start at a few Mbit/s instead of the internet default of a few hundred kbit/s,
  // which otherwise keeps the picture tiny and choppy for the first minute.
  const sdp = res.sdp
    .replace(/a=fmtp:(\d+) ([^\r\n]*)/g, (_m, pt, rest) => `a=fmtp:${pt} ${rest};x-google-start-bitrate=4000;x-google-min-bitrate=1500;x-google-max-bitrate=${q.kbps}`)
    .replace(/(m=video[^\r\n]*\r?\n)/, `$1b=AS:${q.kbps}\r\n`);
  await pc.setRemoteDescription({ type: 'answer', sdp });
  const stop = () => { try { pc.close(); } catch {} stream.getTracks().forEach((t) => t.stop()); api.tvRtc(host, Number(port), 'stop', '').catch(() => {}); };
  return { pc, stream, stop };
}

// "Show on TV": photos, videos and music from this PC on a TV with Chromecast built-in,
// and this PC's whole screen on a TV running DropWave TV.
export function CastView({ toast }) {
  const [share, setShare] = useState(null); // { host, name, stop }
  const [sharing, setSharing] = useState(null); // host being connected
  const shareRef = useRef(null);
  useEffect(() => () => shareRef.current?.stop(), []);
  const [chooser, setChooser] = useState(null); // the TV we're choosing a screen/window for
  const toggleScreen = (t) => {
    if (share?.host === t.host) { share.stop(); setShare(null); shareRef.current = null; return toast?.('Stopped showing this PC on the TV'); }
    setChooser(t);
  };
  const startScreen = async (t, source, quality) => {
    setChooser(null);
    share?.stop();
    setSharing(t.host);
    try {
      const me = (await api.getState().catch(() => null))?.settings?.deviceName || 'PC';
      await api.screenChoose(source.id);
      const s = await sendScreen(t.host, t.port, me, quality);
      const done = { host: t.host, name: t.name, what: source.name, stop: s.stop };
      s.stream.getVideoTracks()[0]?.addEventListener('ended', () => { s.stop(); setShare(null); shareRef.current = null; });
      s.pc.addEventListener('connectionstatechange', () => { if (['failed', 'closed'].includes(s.pc.connectionState)) { s.stop(); setShare(null); shareRef.current = null; } });
      setShare(done); shareRef.current = done;
      toast?.(`${source.screen ? 'This PC' : source.name} is on ${t.name}`);
    } catch (e) { toast?.(clean(e), 'error'); }
    finally { setSharing(null); }
  };
  const [list, setList] = useState({ tvs: [], tv: null, state: {} });
  const [busy, setBusy] = useState(null);
  const [items, setItems] = useState([]);
  const [cur, setCur] = useState(-1);
  const [st, setSt] = useState({ state: 'idle' });
  const [slide, setSlide] = useState(() => { try { return { on: false, secs: Number(localStorage.getItem('dw_cast_secs')) || 5 }; } catch { return { on: false, secs: 5 }; } });
  const [drag, setDrag] = useState(false);
  const [seekTo, setSeekTo] = useState(null);
  const [vol, setVol] = useState(0.5);
  const timer = useRef(null);
  const live = useRef({});
  live.current = { items, cur, slide };

  useEffect(() => {
    api.castFind(true).then(setList).catch(() => {});
    const off = api.onCast((e) => {
      if (e.type === 'list') setList(e);
      if (e.type === 'state') setSt(e.state);
      if (e.type === 'closed') { toast?.('The TV disconnected', 'error'); setSt({ state: 'idle' }); }
    });
    return () => { off(); api.castFind(false).catch(() => {}); clearTimeout(timer.current); };
  }, [toast]);

  const tv = list.tv;
  const item = items[cur];

  const connect = async (t) => {
    setBusy(t.host);
    try { setList(await api.castConnect(t.host)); toast?.(`Connected to ${t.name}`); if (live.current.items.length) showAt(Math.max(0, live.current.cur)); }
    catch (e) { toast?.(clean(e), 'error'); }
    finally { setBusy(null); }
  };

  const add = (added) => {
    if (!added?.length) return;
    const first = live.current.items.length;
    setItems((x) => [...x, ...added]);
    if (tv && live.current.cur < 0) setTimeout(() => showAt(first), 0);
    else if (!tv) toast?.(`${added.length} added. Now pick a TV on the left.`);
  };
  const pick = async () => { try { add(await api.castPick()); } catch (e) { toast?.(clean(e), 'error'); } };
  const onDrop = async (e) => {
    e.preventDefault(); setDrag(false);
    const paths = api.pathsFromFiles(e.dataTransfer.files);
    if (!paths.length) return;
    const added = await api.castAdd(paths).catch(() => []);
    if (!added.length) return toast?.('Only photos, videos and music can go to the TV', 'error');
    add(added);
  };

  async function showAt(i) {
    const { items: list2 } = live.current;
    if (i < 0 || i >= list2.length) return;
    clearTimeout(timer.current);
    setCur(i);
    try {
      await api.castShow(list2[i].id);
      if (list2[i].kind === 'photo') armSlide(i);
    } catch (e) { toast?.(clean(e), 'error'); }
  }
  function armSlide(i) {
    clearTimeout(timer.current);
    const { slide: s, items: l } = live.current;
    if (s.on && l[i]?.kind === 'photo') timer.current = setTimeout(() => next(true), s.secs * 1000);
  }
  function next(auto) {
    const { items: l, cur: c, slide: s } = live.current;
    if (!l.length) return;
    if (c < l.length - 1) showAt(c + 1); else if (auto && s.on) showAt(0); else if (!auto) toast?.('That was the last one');
  }
  const prev = () => { if (live.current.cur > 0) showAt(live.current.cur - 1); };

  // Videos and songs: go on when one ends (slideshow on).
  useEffect(() => { if (st.ended && item && item.kind !== 'photo' && st.id === item.id && slide.on) next(true); }, [st.ended]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (st.error && item && st.id === item.id) toast?.(`The TV couldn’t play ${item.name}. Videos need to be MP4 or WebM.`, 'error'); }, [st.error]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { armSlide(live.current.cur); }, [slide.on, slide.secs]); // eslint-disable-line react-hooks/exhaustive-deps
  // Position while a video or song plays.
  useEffect(() => {
    if (st.state !== 'playing' || !item || item.kind === 'photo') return;
    const t = setInterval(() => api.castControl('status'), 1000);
    return () => clearInterval(t);
  }, [st.state, item]);

  const remove = (i) => { api.castRemove(items[i].id); setItems((x) => x.filter((_, k) => k !== i)); if (cur > i) setCur(cur - 1); else if (cur === i) setCur(-1); };
  const setSlideSecs = (secs) => { setSlide((s) => ({ ...s, secs })); try { localStorage.setItem('dw_cast_secs', secs); } catch {} };
  const media = item && item.kind !== 'photo';
  const playing = st.state === 'playing';
  const pos = seekTo ?? st.pos ?? 0;

  return (
    <div className="flex h-full min-h-0" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }} onDrop={onDrop}>
      <AnimatePresence>{chooser && <ScreenChooser tv={chooser} onClose={() => setChooser(null)} onStart={(src, q) => startScreen(chooser, src, q)} />}</AnimatePresence>
      {/* TVs */}
      <aside className="flex w-[240px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-line p-4 2xl:w-[300px] 2xl:p-5">
        <div className="mb-1 flex items-center gap-2">
          <div className="font-display text-[20px] font-semibold tracking-tight">Screen to TV</div>
        </div>
        {(list.screens || []).map((t) => {
          const on = share?.host === t.host;
          return (
            <motion.button layout key={t.host} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} onClick={() => toggleScreen(t)}
              className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition ${on ? 'border-accent bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]' : 'border-line bg-raised hover:border-line-strong'}`}>
              <span className="grad-bg relative grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white">
                {sharing === t.host ? <Loader2 className="h-5 w-5 animate-spin" /> : <MonitorUp className="h-5 w-5" />}
                {on && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 animate-pulse rounded-full bg-[#ff4d6d] ring-2 ring-[var(--panel-solid)]" />}
              </span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold">{t.name}</span><span className="block truncate text-[11.5px] text-faint">{on ? `Showing ${share.what || 'this PC'} · click to stop` : sharing === t.host ? 'Starting…' : 'DropWave TV · show this PC'}</span></span>
            </motion.button>
          );
        })}
        {!(list.screens || []).length && (
          <div className="rounded-2xl border border-line bg-raised p-3.5 text-[12px] leading-relaxed text-muted">
            Open <b className="text-fg">DropWave TV</b> on an Android TV to show this PC’s whole screen there, with sound and almost no delay.
          </div>
        )}
        <TvLibrary toast={toast} screens={list.screens || []} />
        <div className="mb-1 mt-4 flex items-center gap-2">
          <div className="font-display text-[20px] font-semibold tracking-tight">Photos and videos</div>
          {!tv && <span className="ml-auto flex items-center gap-1.5 text-[11.5px] text-faint"><RefreshCw className="h-3.5 w-3.5 animate-spin [animation-duration:3s]" />Looking</span>}
        </div>
        {list.tvs.map((t) => {
          const on = tv?.host === t.host;
          return (
            <motion.button layout key={t.host} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} onClick={() => (on ? null : connect(t))}
              className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition ${on ? 'border-accent bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]' : 'border-line bg-raised hover:border-line-strong'}`}>
              <span className="relative grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(140deg,#ff8a4c,#e83e8c)' }}>
                {busy === t.host ? <Loader2 className="h-5 w-5 animate-spin" /> : <Tv className="h-5 w-5" />}
                {on && <span className="absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full bg-good ring-2 ring-[var(--panel-solid)]" />}
              </span>
              <span className="min-w-0 flex-1"><span className="block truncate text-[14px] font-semibold">{t.name}</span><span className="block truncate text-[11.5px] text-faint">{on ? 'Showing from this PC' : busy === t.host ? 'Connecting…' : 'Chromecast built-in · click'}</span></span>
            </motion.button>
          );
        })}
        {tv && <button onClick={() => api.castDisconnect().then(setList)} className="mt-1 flex items-center justify-center gap-2 rounded-xl border border-line py-2 text-[12.5px] font-semibold text-muted hover:text-bad"><Unplug className="h-4 w-4" />Disconnect</button>}
        {!list.tvs.length && (
          <div className="mt-2 rounded-2xl border border-line bg-raised p-4 text-[12.5px] leading-relaxed text-muted">
            Turn the TV on, on the same Wi-Fi as this PC. TVs with Chromecast built-in show up here by themselves: most Android TV and Google TV sets, Chromecast and the Mi TV Stick.
          </div>
        )}
      </aside>

      {/* stage + queue */}
      <section className="@container relative min-w-0 flex-1 overflow-y-auto p-5 @4xl:p-6">
        <div className="mx-auto grid max-w-[1100px] gap-5 @5xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          {/* what's on the TV */}
          <div className="rounded-3xl border border-line bg-[var(--panel)] p-4">
            <div className="relative grid aspect-video place-items-center overflow-hidden rounded-2xl bg-[#05060a] ring-1 ring-white/5">
              <AnimatePresence mode="wait">
                {item ? (
                  <motion.div key={item.id} initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 grid place-items-center">
                    {item.thumb ? <img src={item.thumb} alt="" className="h-full w-full object-contain" /> : <KindIcon kind={item.kind} className="h-16 w-16 text-white/40" />}
                  </motion.div>
                ) : (
                  <motion.div key="none" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="px-6 text-center text-[13px] text-white/50">
                    {tv ? 'Click a photo, video or song on the right to show it on the TV' : 'Pick a TV on the left, then add photos, videos or music'}
                  </motion.div>
                )}
              </AnimatePresence>
              {item && tv && <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-lg bg-black/55 px-2.5 py-1 text-[11.5px] font-bold text-white backdrop-blur"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff4d6d]" />On {tv.name}</span>}
              {st.state === 'loading' && item && <Loader2 className="absolute h-9 w-9 animate-spin text-white" />}
            </div>
            <div className="mt-3 flex items-center gap-2 px-1">
              <div className="min-w-0 flex-1 truncate text-[14.5px] font-semibold">{item ? item.name : 'Nothing on the TV yet'}</div>
              {item && <div className="text-[12px] font-semibold text-faint">{cur + 1} of {items.length}</div>}
            </div>
            {media && (
              <div className="mt-2 flex items-center gap-3 px-1 text-[12px] tabular-nums text-faint">
                <span>{fmt(pos)}</span>
                <input type="range" min={0} max={Math.max(1, st.dur || 0)} step={1} value={Math.min(pos, st.dur || 0)} className="h-1.5 flex-1 accent-[var(--accent)]"
                  onChange={(e) => setSeekTo(Number(e.target.value))} onPointerUp={() => { if (seekTo != null) { api.castControl('seek', seekTo); setSeekTo(null); } }} />
                <span>{fmt(st.dur)}</span>
              </div>
            )}
            <div className="mt-3 flex items-center justify-center gap-3">
              <button onClick={prev} disabled={!tv || cur <= 0} title="Previous" className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-raised transition active:scale-90 disabled:opacity-40"><SkipBack className="h-5 w-5" /></button>
              <button onClick={() => media && api.castControl(playing ? 'pause' : 'play')} disabled={!media} title="Play / pause"
                className="grad-bg grid h-14 w-14 place-items-center rounded-2xl text-white shadow-[0_14px_28px_-12px_var(--glow)] transition active:scale-90 disabled:opacity-40">{playing ? <Pause className="h-6 w-6" /> : <Play className="h-6 w-6" />}</button>
              <button onClick={() => next(false)} disabled={!tv || !items.length} title="Next" className="grid h-12 w-12 place-items-center rounded-2xl border border-line bg-raised transition active:scale-90 disabled:opacity-40"><SkipForward className="h-5 w-5" /></button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              <button onClick={() => setSlide((s) => ({ ...s, on: !s.on }))} className={`flex h-9 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-semibold transition ${slide.on ? 'grad-bg text-white' : 'border border-line-strong bg-raised'}`}><Repeat className="h-4 w-4" />Slideshow</button>
              {slide.on && [3, 5, 10].map((s) => (
                <button key={s} onClick={() => setSlideSecs(s)} className={`h-9 rounded-xl px-3 text-[12.5px] font-semibold ${slide.secs === s ? 'grad-bg text-white' : 'border border-line-strong bg-raised'}`}>{s} s</button>
              ))}
              {tv && <label className="ml-auto flex items-center gap-2 text-faint" title="TV volume"><Volume2 className="h-4 w-4" /><input type="range" min={0} max={1} step={0.05} value={vol} onChange={(e) => { setVol(Number(e.target.value)); api.castControl('volume', Number(e.target.value)); }} className="w-24 accent-[var(--accent)]" /></label>}
              {item && tv && <button onClick={() => { clearTimeout(timer.current); api.castControl('stop'); setCur(-1); }} className="flex h-9 items-center gap-1.5 rounded-xl border border-line px-3 text-[12.5px] font-semibold text-bad"><Square className="h-3.5 w-3.5" />Stop</button>}
            </div>
          </div>

          {/* the queue */}
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-2">
              <div className="font-display text-[17px] font-semibold tracking-tight">Photos, videos and music</div>
              {items.length > 0 && <button onClick={pick} className="ml-auto flex items-center gap-1 text-[13px] font-semibold text-accent"><Plus className="h-4 w-4" />Add</button>}
            </div>
            {!items.length ? (
              <button onClick={pick} className={`flex w-full flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed px-6 py-12 text-center transition ${drag ? 'border-accent bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]' : 'border-line-strong hover:border-accent'}`}>
                <UploadCloud className="h-9 w-9 text-accent" />
                <span className="text-[15px] font-semibold">Drop files here, or click to pick</span>
                <span className="max-w-xs text-[12.5px] text-faint">Photos, MP4 and WebM videos, and music. They play straight from this PC over the Wi-Fi.</span>
              </button>
            ) : (
              <div className={`grid grid-cols-3 gap-2 rounded-3xl transition @2xl:grid-cols-4 ${drag ? 'outline-dashed outline-2 outline-offset-4 outline-[var(--accent)]' : ''}`}>
                {items.map((it, i) => (
                  <motion.button layout key={it.id} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} onClick={() => (tv ? showAt(i) : toast?.('Pick a TV on the left first'))}
                    className={`group relative aspect-square overflow-hidden rounded-2xl border bg-[var(--line)] ${i === cur ? 'border-accent ring-2 ring-[var(--accent)]' : 'border-line'}`}>
                    {it.thumb ? <img src={it.thumb} alt="" className="h-full w-full object-cover" /> : (
                      <span className="flex h-full w-full flex-col items-center justify-center gap-1 p-2 text-faint"><KindIcon kind={it.kind} className="h-7 w-7" /><span className="line-clamp-2 break-all text-[10.5px]">{it.name}</span></span>
                    )}
                    {it.kind !== 'photo' && <span className="absolute bottom-1.5 right-1.5 grid h-6 w-6 place-items-center rounded-lg bg-black/55 text-white"><KindIcon kind={it.kind} className="h-3.5 w-3.5" /></span>}
                    {i === cur && <span className="grad-bg absolute bottom-1.5 left-1.5 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold text-white">On TV</span>}
                    {i !== cur && <span role="button" tabIndex={-1} onClick={(e) => { e.stopPropagation(); remove(i); }} title="Remove" className="absolute right-1.5 top-1.5 hidden h-6 w-6 place-items-center rounded-lg bg-black/55 text-white group-hover:grid"><X className="h-3.5 w-3.5" /></span>}
                  </motion.button>
                ))}
                <button onClick={pick} title="Add" className="grid aspect-square place-items-center rounded-2xl border-2 border-dashed border-line-strong text-accent hover:border-accent"><Plus className="h-7 w-7" /></button>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

// Choose what goes to the TV: a whole screen (one of several monitors) or one window (a video
// player, a browser, slides), and how: smooth, balanced or sharp.
/** PC library on TV: DropWave TV browses chosen folders here and plays the files on its own player. */
function TvLibrary({ toast, screens }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    if (!api.tvLibState) return;
    api.tvLibState().then(setSt).catch(() => {});
    const off = api.onTvLib?.(setSt);
    const t = setInterval(() => api.tvLibState().then(setSt).catch(() => {}), 8000);
    return () => { off?.(); clearInterval(t); };
  }, []);
  if (!st) return null;
  const toggle = async (tv) => { setBusy(tv.name); try { setSt(await api.tvLibTv(tv.name, !tv.on)); if (!tv.on) toast?.(`${tv.name} can now open this PC’s library`); } finally { setBusy(''); } };
  const playOn = async (tv) => {
    const scr = screens.find((x) => x.name === tv.name);
    if (!scr) return toast?.(`Open DropWave TV on ${tv.name} first`);
    setBusy('play:' + tv.name);
    try { const r = await api.tvPickPlay(scr.host, Number(scr.port)); if (r?.error) toast?.(r.error); else if (r?.ok) toast?.(`Playing ${r.name} on ${tv.name}`); } finally { setBusy(''); }
  };
  const on = st.tvs.filter((t) => t.on);
  return (
    <div className="mt-4">
      <div className="mb-1 flex items-center gap-2">
        <div className="font-display text-[20px] font-semibold tracking-tight">PC library on TV</div>
        <span className="rounded-md bg-[color-mix(in_oklab,var(--accent)_16%,transparent)] px-1.5 py-0.5 text-[10px] font-bold text-accent">NEW</span>
      </div>
      <p className="mb-2 text-[12px] leading-relaxed text-muted">Movies play on the TV’s own player: no lag, with subtitles, and they carry on where you stopped. Pick them with the TV remote.</p>
      {st.tvs.length ? st.tvs.map((t) => (
        <div key={t.name} className={`mb-2 rounded-2xl border px-3 py-2.5 transition ${t.on ? 'border-accent bg-[color-mix(in_oklab,var(--accent)_8%,transparent)]' : 'border-line bg-raised'}`}>
          <div className="flex items-center gap-3">
            <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ background: 'linear-gradient(140deg,#ff5f6d,#c33cff)' }}><Clapperboard className="h-[18px] w-[18px]" /></span>
            <span className="min-w-0 flex-1"><span className="block truncate text-[13.5px] font-semibold">{t.name}</span><span className="block truncate text-[11px] text-faint">{t.on ? (t.here ? 'Can open your folders' : 'Allowed · TV is off') : 'Not allowed'}</span></span>
            <button role="switch" aria-checked={t.on} aria-label={`Let ${t.name} open this PC’s library`} disabled={busy === t.name} onClick={() => toggle(t)}
              className={`relative h-6 w-11 shrink-0 rounded-full transition ${t.on ? 'bg-accent' : 'bg-[var(--line-strong)]'}`}>
              <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${t.on ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </div>
          {t.on && t.here && (
            <button onClick={() => playOn(t)} disabled={busy === 'play:' + t.name} className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-[var(--panel)] py-2 text-[12.5px] font-semibold hover:border-line-strong">
              {busy === 'play:' + t.name ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}Play a video…
            </button>
          )}
        </div>
      )) : (
        <div className="rounded-2xl border border-line bg-raised p-3.5 text-[12px] leading-relaxed text-muted">Open <b className="text-fg">DropWave TV</b> on the TV and it shows up here.</div>
      )}
      {on.length > 0 && (
        <div className="mt-1 rounded-2xl border border-line bg-raised p-2">
          <div className="px-1.5 pb-1 pt-0.5 text-[11px] font-semibold uppercase tracking-wide text-faint">Folders the TV can open</div>
          {st.roots.map((r, i) => (
            <div key={r.dir} title={r.dir} className="group flex items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-[var(--panel)]">
              <Folder className={`h-4 w-4 shrink-0 ${r.ok ? 'text-accent' : 'text-faint'}`} />
              <span className="min-w-0 flex-1 truncate text-[12.5px]">{r.name}{!r.ok && <span className="text-faint"> · missing</span>}</span>
              <button aria-label={`Remove ${r.name}`} onClick={() => api.tvLibRemoveRoot(i).then(setSt)} className="rounded-md p-0.5 text-faint opacity-0 hover:text-bad group-hover:opacity-100 focus:opacity-100"><X className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          <button onClick={() => api.tvLibAddRoot().then(setSt)} className="mt-0.5 flex w-full items-center gap-2 rounded-lg px-1.5 py-1.5 text-[12.5px] font-semibold text-accent hover:bg-[var(--panel)]"><Plus className="h-4 w-4" />Add a folder</button>
        </div>
      )}
    </div>
  );
}

function ScreenChooser({ tv, onClose, onStart }) {
  const [sources, setSources] = useState(null);
  const [pick, setPick] = useState(null);
  const [quality, setQuality] = useState(() => { try { return localStorage.getItem('dw_screen_q') || 'balanced'; } catch { return 'balanced'; } });
  useEffect(() => {
    let alive = true;
    const load = () => api.screenSources().then((s) => { if (alive) { setSources(s); setPick((p) => p || s.find((x) => x.screen)?.id || s[0]?.id); } }).catch(() => alive && setSources([]));
    load();
    const t = setInterval(load, 3000); // previews stay fresh, new windows show up
    const esc = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', esc);
    return () => { alive = false; clearInterval(t); window.removeEventListener('keydown', esc); };
  }, [onClose]);
  const screens = (sources || []).filter((s) => s.screen);
  const windows = (sources || []).filter((s) => !s.screen);
  const chosen = (sources || []).find((s) => s.id === pick);
  const setQ = (q) => { setQuality(q); try { localStorage.setItem('dw_screen_q', q); } catch {} };
  const Tile = ({ s }) => (
    <button onClick={() => setPick(s.id)} onDoubleClick={() => onStart(s, quality)}
      className={`group overflow-hidden rounded-2xl border text-left transition ${pick === s.id ? 'border-accent ring-2 ring-[var(--accent)]' : 'border-line hover:border-line-strong'}`}>
      <div className="grid aspect-video place-items-center bg-[#05060a]">{s.thumb ? <img src={s.thumb} alt="" className="h-full w-full object-contain" /> : <Tv className="h-8 w-8 text-white/30" />}</div>
      <div className="flex items-center gap-2 px-2.5 py-2">
        {s.icon && <img src={s.icon} alt="" className="h-4 w-4 shrink-0" />}
        <span className="truncate text-[12.5px] font-semibold">{s.name}</span>
      </div>
    </button>
  );
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 grid place-items-center bg-black/55 p-6 backdrop-blur-sm" onClick={onClose}>
      <motion.div initial={{ y: 16, scale: 0.98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, opacity: 0 }} onClick={(e) => e.stopPropagation()}
        className="flex max-h-[86vh] w-full max-w-[860px] flex-col overflow-hidden rounded-3xl border border-line bg-[var(--panel-solid)] shadow-2xl">
        <div className="flex items-center gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="font-display text-[18px] font-semibold tracking-tight">Show on {tv.name}</div>
            <div className="text-[12.5px] text-faint">Pick a whole screen, or just one window: a video player, a browser or your slides.</div>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl text-faint hover:bg-[var(--line)] hover:text-fg"><X className="h-4 w-4" /></button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!sources ? <div className="grid h-40 place-items-center text-faint"><Loader2 className="h-6 w-6 animate-spin" /></div> : (
            <>
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-faint">{screens.length > 1 ? 'Screens' : 'Screen'}</div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{screens.map((s) => <Tile key={s.id} s={s} />)}</div>
              {windows.length > 0 && <div className="mb-2 mt-5 text-[11px] font-semibold uppercase tracking-wider text-faint">Windows</div>}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">{windows.map((s) => <Tile key={s.id} s={s} />)}</div>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-3 border-t border-line px-5 py-4 sm:flex-nowrap">
          <div className="flex shrink-0 rounded-2xl border border-line bg-raised p-1">
            {Object.entries(QUALITY).map(([k, q]) => (
              <button key={k} onClick={() => setQ(k)} title={q.note} className={`rounded-xl px-3 py-1.5 text-left transition ${quality === k ? 'grad-bg text-white' : 'text-muted hover:text-fg'}`}>
                <span className="block text-[12.5px] font-semibold">{q.label}</span><span className={`block text-[10.5px] ${quality === k ? 'text-white/80' : 'text-faint'}`}>{q.note}</span>
              </button>
            ))}
          </div>
          <div className="ml-auto min-w-0 flex-1 text-right text-[11.5px] leading-snug text-faint">{chosen && !chosen.screen ? 'Sound: the whole PC (Windows can’t send one window’s sound).' : 'With the PC’s sound.'}</div>
          <button disabled={!chosen} onClick={() => onStart(chosen, quality)} className="grad-bg flex h-11 shrink-0 items-center gap-2 rounded-2xl px-5 text-[14px] font-semibold text-white shadow-[0_14px_28px_-12px_var(--glow)] disabled:opacity-50">
            <MonitorUp className="h-4 w-4" />Show on TV
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}
