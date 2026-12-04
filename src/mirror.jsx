// Phone screen window: decodes the phone's H.264 stream with WebCodecs (hardware) and draws it.
// Mouse: click = tap, hold = long press, drag = swipe, wheel = scroll, right-click = Back.
// Keyboard: type into the focused field, Enter, Backspace; Esc = Back; Ctrl+V pastes the PC clipboard.
//
// Game capture (like a capture card): fit / fill / stretch with no black bars, crop and zoom, turning
// and a landscape lock, whole-number scaling; stream size, FPS and quality presets with a low-latency
// game mode; stats; game sound volume; a clean "capture mode" window for OBS; the picture as the
// DropWave Camera; MP4 recording, a replay buffer and screenshots with hotkeys; a webcam overlay.
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Circle, Square, Camera, X, Loader2, MousePointer2, Smartphone, Bell, Volume2, VolumeX, Upload, Minus, Copy, Clapperboard, History, Maximize2 } from 'lucide-react';
import { api } from './lib.js';
import '../electron/capture-core.js';
import { CapturePanel } from './capture-panel.jsx';

const C = window.DWCapture;
const load = (k, d) => { try { const v = localStorage.getItem(`dw_cap_${k}`); return v == null ? d : { ...d, ...JSON.parse(v) }; } catch { return d; } };
const loadV = (k, d) => { try { const v = localStorage.getItem(`dw_cap_${k}`); return v == null ? d : JSON.parse(v); } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem(`dw_cap_${k}`, JSON.stringify(v)); } catch {} };
const errText = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const NO_CROP = { l: 0, t: 0, r: 0, b: 0 };
const DEFAULT_PIC = { fit: 'fit', rot: 0, lock: false, scale: 'smooth', crop: NO_CROP, zoom: 1, autoCrop: false };
const DEFAULT_Q = { res: '720p', fps: 60, quality: 'balanced', game: false };
const VW = 1280, VH = 720; // the DropWave Camera's picture

export function MirrorApp() {
  const params = new URLSearchParams(location.hash.slice(1));
  const id = params.get('mirror');
  const name = params.get('name') || 'Phone';
  const demo = params.get('demo') === '1';
  // An app in its own window (Elevated, over USB): id is aw:<phone id>:<package>.
  const appMode = params.get('app') === '1';
  const phoneId = params.get('phone') || id;
  const pkg = appMode ? id.split(':').slice(2).join(':') : '';
  const canvas = useRef(null);
  const wrap = useRef(null);
  const [state, setState] = useState({ state: 'asking' });
  const [size, setSize] = useState(null);
  const [fps, setFps] = useState(0);
  const [stats, setStats] = useState({ lat: null, dec: null, bps: 0 });
  const [control, setControl] = useState(null); // phone's controlAccess
  const [playEdition, setPlayEdition] = useState(false); // DropWave from Google Play: no control from PC
  const [toast, setToast] = useState('');
  const [muted, setMuted] = useState(() => loadV('muted', false));
  const [vol, setVol] = useState(() => loadV('vol', 1));
  const [hasSound, setHasSound] = useState(false);
  const [pic, setPicRaw] = useState(() => load('pic', DEFAULT_PIC));
  const [q, setQRaw] = useState(() => C.streamRequest(load('q', DEFAULT_Q)));
  const [info, setInfo] = useState(null); // what the phone streams (null: not yet, false: an older phone)
  const [panel, setPanel] = useState(false);
  const [capMode, setCapModeRaw] = useState(() => loadV('capMode', false));
  const [chrome, setChrome] = useState(true); // bars shown (always, outside capture mode)
  const [hud, setHud] = useState(() => loadV('hud', false));
  const [onTop, setOnTopRaw] = useState(false);
  const [maxed, setMaxed] = useState(false);
  const [vcam, setVcam] = useState({ status: null, on: false, busy: false });
  const [cap, setCap] = useState({ rec: null, replay: { on: false, seconds: 0 } });
  const [replaySecs, setReplaySecsRaw] = useState(() => loadV('replay', 0));
  const [lastFile, setLastFile] = useState('');
  const [pip, setPipRaw] = useState(() => load('pip', { on: false, device: '', corner: 'br', size: 0.24 }));
  const [cams, setCams] = useState([]);
  const [width, setWidth] = useState(window.innerWidth);
  const [, tick] = useState(0);
  const audio = useRef({ ctx: null, gain: null, next: 0 });
  const enc = useRef(null); // sound encoder for recordings / replay
  const frameRef = useRef(null); // the stream handler (the demo feeds it too)
  const demoRef = useRef(null);
  const last = useRef(null); // last decoded VideoFrame, kept for redraws, screenshots, the camera
  const layoutRef = useRef(null);
  const autoCropRef = useRef(NO_CROP);
  const pipVideo = useRef(null);
  const shapedOnce = useRef(false);
  const vcamOwner = useRef(null);
  const toastTimer = useRef(null);
  const synced = useRef(false);

  const setPic = (v) => { setPicRaw(v); save('pic', v); };
  const setPip = (v) => { setPipRaw(v); save('pip', v); };
  const setCapMode = (v) => { setCapModeRaw(v); save('capMode', v); if (v) flash('Capture mode: move the mouse for the buttons · Ctrl+H to leave'); };
  const setReplaySecs = (v) => { setReplaySecsRaw(v); save('replay', v); api.capReplay?.(v).then(setCap).catch(() => {}); };
  const setOnTop = (v) => api.setOnTop(v).then(setOnTopRaw);
  useEffect(() => save('muted', muted), [muted]);
  useEffect(() => save('vol', vol), [vol]);
  useEffect(() => save('hud', hud), [hud]);

  const live = state.state === 'on';
  // Settings the drawing reads on every frame, without re-subscribing.
  const cfg = useRef({});
  cfg.current = { pic, hud, pip, vcamOn: vcam.on, game: q.game, muted, vol };

  // ---------- sound ----------
  // The phone's sound: 16-bit stereo 48 kHz PCM chunks, played back to back with a little headroom.
  const play = (bytes, pts) => {
    const a = audio.current;
    if (!a.ctx) {
      a.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'interactive' });
      a.gain = a.ctx.createGain();
      a.gain.gain.value = cfg.current.muted ? 0 : cfg.current.vol;
      a.gain.connect(a.ctx.destination);
      setHasSound(true);
    }
    const n = bytes.byteLength >> 2;
    if (!n) return;
    const v = new DataView(bytes.buffer, bytes.byteOffset, n * 4);
    const buf = a.ctx.createBuffer(2, n, 48000);
    const l = buf.getChannelData(0), r = buf.getChannelData(1);
    for (let i = 0; i < n; i++) { l[i] = v.getInt16(i * 4, true) / 32768; r[i] = v.getInt16(i * 4 + 2, true) / 32768; }
    const src = a.ctx.createBufferSource();
    src.buffer = buf;
    src.connect(a.gain);
    const now = a.ctx.currentTime;
    // Too far behind (or ahead after a hiccup): restart close to now so the sound stays in sync with the picture.
    const lead = cfg.current.game ? 0.035 : 0.08, max = cfg.current.game ? 0.15 : 0.4;
    if (a.next < now + 0.015 || a.next > now + max) a.next = now + lead;
    src.start(a.next);
    a.next += buf.duration;
    // Recording or replay buffer on: encode for the MP4 (the phone stamps the end of each chunk).
    const e = enc.current;
    if (e && e.state === 'configured' && pts) {
      try {
        const d = new AudioData({ format: 's16', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.max(0, pts - Math.round((n / 48000) * 1e6)), data: bytes.slice(0, n * 4) });
        e.encode(d); d.close();
      } catch {}
    }
  };
  const playRef = useRef(play);
  playRef.current = play;
  useEffect(() => { const a = audio.current; if (a.gain) a.gain.gain.setTargetAtTime(muted ? 0 : vol, a.ctx.currentTime, 0.02); }, [muted, vol]);
  useEffect(() => () => { audio.current.ctx?.close(); }, []);

  useEffect(() => {
    document.documentElement.classList.add('dark');
    const rec = cap.rec ? `● REC ${C.clock(Date.now() - cap.rec.startedAt)} · ` : '';
    document.title = `${rec}${name} · DropWave`;
  });

  // Is control from the PC turned on, on the phone?
  useEffect(() => {
    if (appMode || demo) { setControl(true); return undefined; } // the helper taps on its own display, no Accessibility needed
    const pick = (p) => { if (p?.id !== id) return; setControl(!!p.status?.controlAccess); setPlayEdition(p.status?.edition === 'play'); };
    api.phoneList().then((r) => pick(r.phones.find((p) => p.id === id)));
    return api.onPhone(pick);
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- drawing ----------
  const pipDraw = (g, W, H) => {
    const p = cfg.current.pip, v = pipVideo.current;
    if (!p.on || !v || v.readyState < 2 || !v.videoWidth) return;
    const w = Math.round(W * (p.size || 0.24)), h = Math.round(w * 9 / 16), m = Math.round(W * 0.02);
    const x = p.corner?.[1] === 'l' ? m : W - w - m, y = p.corner?.[0] === 't' ? m : H - h - m;
    const k = Math.max(w / v.videoWidth, h / v.videoHeight), sw = w / k, sh = h / k;
    g.save();
    g.beginPath(); g.roundRect(x, y, w, h, Math.round(w * 0.06)); g.clip();
    g.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, x, y, w, h);
    g.restore();
    g.save(); g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = Math.max(2, Math.round(W / 480));
    g.beginPath(); g.roundRect(x, y, w, h, Math.round(w * 0.06)); g.stroke(); g.restore();
  };
  const layoutFor = (f, vw, vh) => {
    const p = cfg.current.pic;
    return C.layout({ srcW: f.displayWidth, srcH: f.displayHeight, crop: p.autoCrop ? autoCropRef.current : p.crop, zoom: p.zoom, rot: p.rot, lockLandscape: p.lock, fit: p.fit, integer: p.scale === 'integer', vw, vh });
  };
  const paint = () => {
    const c = canvas.current, f = last.current;
    if (!c) return;
    const g = c.getContext('2d', { alpha: false, desynchronized: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, c.width, c.height);
    if (!f) return;
    const L = layoutFor(f, c.width, c.height);
    g.imageSmoothingEnabled = cfg.current.pic.scale === 'smooth'; g.imageSmoothingQuality = 'high';
    C.draw(g, f, L);
    layoutRef.current = L;
    pipDraw(g, c.width, c.height);
  };
  const paintRef = useRef(paint);
  paintRef.current = paint;
  useEffect(() => { paint(); }); // settings changed: redraw the last frame

  // The canvas is the window's picture area, in device pixels.
  useEffect(() => {
    const el = wrap.current;
    const ro = new ResizeObserver(() => {
      const dpr = window.devicePixelRatio || 1, c = canvas.current;
      const w = Math.max(1, Math.round(el.clientWidth * dpr)), h = Math.max(1, Math.round(el.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; paintRef.current(); }
      setWidth(window.innerWidth);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The DropWave Camera: the same picture at 1280×720, at most 30 times a second.
  const vcamCanvas = useRef(null);
  const vcamLast = useRef(0);
  const nv12 = useRef(null);
  const pushVcam = () => {
    if (!cfg.current.vcamOn || !last.current) return;
    const now = performance.now();
    if (now - vcamLast.current < 32) return;
    vcamLast.current = now;
    vcamCanvas.current ||= new OffscreenCanvas(VW, VH);
    nv12.current ||= new Uint8Array(VW * VH * 3 / 2);
    const g = vcamCanvas.current.getContext('2d', { willReadFrequently: true });
    g.fillStyle = '#000'; g.fillRect(0, 0, VW, VH);
    g.imageSmoothingEnabled = cfg.current.pic.scale === 'smooth'; g.imageSmoothingQuality = 'high';
    C.draw(g, last.current, layoutFor(last.current, VW, VH));
    pipDraw(g, VW, VH);
    api.vcamFrame(C.toNV12(g.getImageData(0, 0, VW, VH).data, VW, VH, nv12.current));
  };
  const pushVcamRef = useRef(pushVcam);
  pushVcamRef.current = pushVcam;

  // ---------- the stream ----------
  useEffect(() => {
    let decoder = null, config = null, needKey = true, frames = 0, bytes = 0, probeAt = 0, gotInfo = false;
    const arrived = new Map(); // pts -> ms it arrived (decode time)
    const decTimes = [];
    let rtt = null;
    const statTimer = setInterval(() => {
      setFps(frames); frames = 0;
      const dec = decTimes.length ? decTimes.reduce((s, x) => s + x, 0) / decTimes.length : null;
      decTimes.length = 0;
      setStats({ bps: bytes * 8, dec, lat: rtt != null ? Math.round(rtt / 2 + (dec || 0)) : null });
      bytes = 0;
      probeAt = Math.round(performance.now());
      if (demoRef.current) demoRef.current.probe(probeAt); else api.mirrorProbe?.(probeAt);
    }, 1000);
    const make = () => {
      decoder?.close?.();
      decoder = new VideoDecoder({
        output: (f) => {
          const t = arrived.get(f.timestamp);
          if (t != null) { decTimes.push(performance.now() - t); arrived.delete(f.timestamp); }
          if (arrived.size > 120) arrived.clear();
          last.current?.close();
          last.current = f;
          paintRef.current();
          pushVcamRef.current();
          frames++;
        },
        error: (e) => { console.warn('decoder', e); needKey = true; },
      });
      decoder.configure({ codec: C.codecFrom(config), optimizeForLatency: true, hardwareAcceleration: 'prefer-hardware' });
      needKey = true;
    };
    const handle = ({ type, pts, data }) => {
      const b = data instanceof Uint8Array ? data : new Uint8Array(data);
      if (type === 3) { const v = new DataView(b.buffer, b.byteOffset, b.byteLength); setSize({ w: v.getUint32(0), h: v.getUint32(4) }); return; }
      if (type === 4) { playRef.current(b, pts); return; }
      if (type === 5) { const sent = Number(new TextDecoder().decode(b)); if (sent === probeAt) rtt = performance.now() - sent; return; }
      if (type === 6) { try { gotInfo = true; setInfo(JSON.parse(new TextDecoder().decode(b))); } catch {} return; }
      if (type === 1) {
        config = b.slice(); make(); setState({ state: 'on' });
        setTimeout(() => { if (!gotInfo) setInfo((i) => i || false); }, 3000);
        return;
      }
      if (type !== 0 && type !== 2) return; // anything newer than this window knows
      if (!decoder || decoder.state !== 'configured') return;
      bytes += b.length;
      arrived.set(pts, performance.now());
      if (type === 2) {
        const both = new Uint8Array(config.length + b.length); both.set(config); both.set(b, config.length);
        decoder.decode(new EncodedVideoChunk({ type: 'key', timestamp: pts, data: both }));
        needKey = false;
      } else if (!needKey) {
        // Falling behind: wait for the next key frame (game mode: sooner, and ask for one now).
        if (decoder.decodeQueueSize > (cfg.current.game ? 3 : 12)) { needKey = true; if (cfg.current.game) api.mirrorKey?.(); return; }
        decoder.decode(new EncodedVideoChunk({ type: 'delta', timestamp: pts, data: b }));
      }
    };
    frameRef.current = handle;
    const offs = [api.onMirrorFrame(handle), api.onMirrorState((s) => setState(s))];
    api.mirrorReady?.(); // frames may have started before this window was listening
    return () => { offs.forEach((f) => f()); clearInterval(statTimer); decoder?.close?.(); last.current?.close(); last.current = null; };
  }, []);

  // Demo stream (screenshots, checks): a made-up game, encoded here and sent like a phone's.
  useEffect(() => {
    if (!demo) return undefined;
    let stopped = false;
    import('./capture-demo.js').then(({ startDemo }) => {
      if (stopped) return;
      demoRef.current = startDemo((type, pts, data) => { frameRef.current?.({ type, pts, data }); api.demoFrame?.(type, pts, data); }, { fps: 60 });
    });
    return () => { stopped = true; demoRef.current?.stop(); demoRef.current = null; };
  }, [demo]);

  // Black bars: look at a small copy of the picture every 2 s.
  useEffect(() => {
    if (!pic.autoCrop) return undefined;
    const oc = new OffscreenCanvas(192, 96), g = oc.getContext('2d', { willReadFrequently: true });
    const look = () => {
      const f = last.current;
      if (!f) return;
      g.drawImage(f, 0, 0, 192, 96);
      const c = C.autoCrop(C.lumaOf(g.getImageData(0, 0, 192, 96).data, 192, 96), 192, 96);
      const o = autoCropRef.current;
      if (Math.abs(c.l - o.l) + Math.abs(c.r - o.r) + Math.abs(c.t - o.t) + Math.abs(c.b - o.b) > 0.008) { autoCropRef.current = c; paintRef.current(); }
    };
    look();
    const t = setInterval(look, 2000);
    return () => { clearInterval(t); autoCropRef.current = NO_CROP; };
  }, [pic.autoCrop]);
  const detectBars = () => {
    const f = last.current;
    if (!f) return flash('Nothing on screen yet');
    const oc = new OffscreenCanvas(192, 96), g = oc.getContext('2d', { willReadFrequently: true });
    g.drawImage(f, 0, 0, 192, 96);
    const c = C.autoCrop(C.lumaOf(g.getImageData(0, 0, 192, 96).data, 192, 96), 192, 96);
    setPic({ ...pic, autoCrop: false, crop: c });
    flash(c.l || c.r || c.t || c.b ? 'Black bars cut' : 'No black bars found');
  };

  // A landscape game in a tall window: give the window the picture's shape once.
  useEffect(() => {
    if (!size || shapedOnce.current || demo) return;
    shapedOnce.current = true;
    const a = size.w / size.h;
    if (a > 1.3 && window.innerWidth / window.innerHeight < 1 && !capMode) {
      const w = Math.min(1280, Math.round(window.screen.availWidth * 0.8));
      api.winCtl?.('size', w, Math.round(w / a) + 96);
    }
  }, [size]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- quality ----------
  const setQ = (v) => {
    const r = C.streamRequest(v);
    setQRaw(r); save('q', r);
    if (demo) return;
    api.mirrorQuality?.(r).then((x) => { if (!x?.live && live) flash(info === false ? 'Update DropWave on the phone to change the picture' : 'Used the next time the screen starts'); }).catch(() => {});
  };
  // A phone that streamed with other settings (another PC window changed them): ask once for ours.
  useEffect(() => {
    if (!info || synced.current || demo) return;
    synced.current = true;
    if (info.res !== q.res || info.fps !== q.fps || info.quality !== q.quality || !!info.game !== q.game) api.mirrorQuality?.(q);
  }, [info]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- capture: recording, replay, sound encoder ----------
  useEffect(() => {
    api.capState?.().then(setCap).catch(() => {});
    const off = api.onCapture?.(setCap);
    if (replaySecs) api.capReplay?.(replaySecs).then(setCap).catch(() => {});
    return () => off?.();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const capturing = !!cap.rec || !!cap.replay?.on;
  // The sound encoder runs while the picture is live (cheap: 160 kb/s AAC), so the recorder knows the
  // sound format before a recording starts and the replay buffer has the sound too.
  useEffect(() => {
    if (!live || !hasSound || typeof AudioEncoder === 'undefined') return undefined;
    let closed = false, e = null;
    (async () => {
      let codec = null;
      for (const c of ['mp4a.40.2', 'opus']) {
        try { if ((await AudioEncoder.isConfigSupported({ codec: c, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 })).supported) { codec = c; break; } } catch {}
      }
      if (!codec || closed) return;
      let sentConfig = false;
      e = new AudioEncoder({
        output: (chunk, meta) => {
          if (!sentConfig) {
            const d = meta?.decoderConfig?.description;
            api.capAudioConfig({ codec: codec === 'opus' ? 'opus' : 'aac', sampleRate: 48000, channels: 2, bitrate: 160000, config: d ? new Uint8Array(d instanceof ArrayBuffer ? d : d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength)) : null });
            sentConfig = true;
          }
          const out = new Uint8Array(chunk.byteLength); chunk.copyTo(out);
          api.capAudio(out, chunk.timestamp, chunk.duration || 0);
        },
        error: (x) => console.warn('sound encoder', x),
      });
      e.configure({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: 160000 });
      enc.current = e;
    })();
    return () => { closed = true; enc.current = null; try { e?.close(); } catch {} };
  }, [live, hasSound]);
  useEffect(() => {
    if (!capturing) return undefined;
    const t = setInterval(() => { tick((n) => n + 1); if (cap.replay?.on) api.capState?.().then(setCap).catch(() => {}); }, 1000);
    return () => clearInterval(t);
  }, [capturing, cap.replay?.on]);
  // The stream stopped: finish a recording.
  useEffect(() => { if (['off', 'error'].includes(state.state) && cap.rec) toggleRec(); }, [state.state]); // eslint-disable-line react-hooks/exhaustive-deps

  const flash = (t) => { setToast(t); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), 2200); };
  const toggleRec = async () => {
    try {
      if (cap.rec) {
        const r = await api.capRec(false);
        if (r?.file) { setLastFile(r.file); flash(`Saved ${C.clock(r.seconds * 1000)} of video${r.parts?.length > 1 ? ` in ${r.parts.length} parts` : ''}`); }
        else flash('Nothing was recorded');
      } else {
        if (!live) return flash('Start the screen first');
        await api.capRec(true, name);
        flash('Recording · Ctrl+Alt+R to stop');
      }
    } catch (e) { flash(errText(e)); }
  };
  const saveReplay = async () => {
    if (!replaySecs) { setReplaySecs(30); flash('Replay buffer on: it keeps the last 30 s from now'); return; }
    try { const r = await api.capReplaySave(name); setLastFile(r.file); flash(`Saved the last ${Math.round(r.seconds)} s`); }
    catch (e) { flash(errText(e)); }
  };
  const shot = async () => {
    const f = last.current;
    if (!f) return flash('Nothing on screen yet');
    // At the phone's own resolution, with the crop and turn shown here.
    const L0 = layoutFor(f, 1, 1);
    const w = Math.round(L0.rot % 180 ? L0.sh : L0.sw), h = Math.round(L0.rot % 180 ? L0.sw : L0.sh);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d');
    C.draw(g, f, { ...layoutFor(f, w, h), dx: 0, dy: 0, dw: w, dh: h });
    const file = await api.mirrorShot(name, c.toDataURL('image/png'));
    if (file) { setLastFile(file); flash('Screenshot saved'); if (!capMode) api.showInFolder(file); }
  };
  const winSize = (w, h) => {
    if (!w) { api.winCtl('full', true).then((s) => setMaxed(!!s?.max)); setCapModeRaw(true); save('capMode', true); flash('Full screen · F11 to leave'); return; }
    setCapModeRaw(true); save('capMode', true);
    api.winCtl('size', w, h);
    flash(`Window is ${w}×${h} · capture mode on`);
  };

  // ---------- the DropWave Camera ----------
  useEffect(() => {
    api.vcamStatus?.().then((s) => setVcam((v) => ({ ...v, ...s, on: false }))).catch(() => {});
    // Off here when the camera stops, or when another window (the phone webcam) feeds it now.
    const off = api.onVcam?.((s) => setVcam((v) => ({ ...v, status: s.status ?? v.status, on: v.on && s.on !== false && (s.owner == null || s.owner === vcamOwner.current) })));
    return () => { off?.(); if (cfg.current.vcamOn) api.vcamStop(); };
  }, []);
  const toggleVcam = async () => {
    if (vcam.busy) return;
    if (vcam.on) { setVcam((v) => ({ ...v, on: false })); api.vcamStop(); flash('DropWave Camera is off'); return; }
    setVcam((v) => ({ ...v, busy: true }));
    let s = await api.vcamStatus();
    if (s.status === 'not-installed') { flash('Windows will ask for permission once, to add DropWave Camera'); s = await api.vcamInstall(); }
    if (s.status === 'installed') s = await api.vcamStart();
    vcamOwner.current = s.owner ?? null;
    setVcam({ ...s, busy: false });
    if (s.on) flash('Pick “DropWave Camera” in OBS, Discord or Meet');
    else flash({ unsupported: 'Needs Windows 11', missing: 'This build has no camera driver', 'not-installed': 'DropWave Camera wasn’t added' }[s.status] || s.error || 'Couldn’t start DropWave Camera');
  };

  // ---------- webcam overlay ----------
  useEffect(() => {
    if (!panel && !pip.on) return;
    navigator.mediaDevices?.enumerateDevices?.().then((d) => setCams(d.filter((x) => x.kind === 'videoinput' && !/dropwave/i.test(x.label)))).catch(() => {});
  }, [panel, pip.on]);
  useEffect(() => {
    if (!pip.on) return undefined;
    let stream = null, stop = false;
    navigator.mediaDevices.getUserMedia({ video: { deviceId: pip.device ? { exact: pip.device } : undefined, width: 1280, height: 720 }, audio: false })
      .then((s) => {
        if (stop) { s.getTracks().forEach((t) => t.stop()); return; }
        stream = s;
        const v = pipVideo.current; v.srcObject = s; v.play().catch(() => {});
        navigator.mediaDevices.enumerateDevices().then((d) => setCams(d.filter((x) => x.kind === 'videoinput' && !/dropwave/i.test(x.label)))).catch(() => {});
      })
      .catch(() => { flash('Couldn’t open the camera'); setPip({ ...pip, on: false }); });
    return () => { stop = true; stream?.getTracks().forEach((t) => t.stop()); if (pipVideo.current) pipVideo.current.srcObject = null; };
  }, [pip.on, pip.device]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------- capture mode: the bars hide, the mouse brings them back ----------
  useEffect(() => {
    api.capHotkeys?.(capMode);
    if (!capMode) { setChrome(true); return () => api.capHotkeys?.(false); }
    let t = null, at = '';
    const show = (e) => {
      // Chromium sends a mousemove when the page changes under a still mouse: only real moves count.
      if (e?.type === 'mousemove') { const p = `${e.screenX},${e.screenY}`, first = !at; if (p === at) return; at = p; if (first) return; }
      setChrome(true); clearTimeout(t); t = setTimeout(() => setChrome(false), 2200);
    };
    show();
    window.addEventListener('mousemove', show);
    window.addEventListener('mousedown', show);
    return () => { clearTimeout(t); window.removeEventListener('mousemove', show); window.removeEventListener('mousedown', show); api.capHotkeys?.(false); };
  }, [capMode]);
  const showChrome = !capMode || chrome || panel;

  // Keys for capture (this window and, in capture mode, anywhere).
  const actions = useRef({});
  actions.current = { record: toggleRec, replay: saveReplay, shot, capmode: () => setCapMode(!capMode), panel: () => setPanel((p) => !p), mute: () => setMuted((m) => !m), full: () => api.winCtl('full').then((s) => setMaxed(!!s?.max)) };
  useEffect(() => api.onCaptureHotkey?.((a) => actions.current[a]?.()), []);

  // Files dropped on this window go to the phone (it asks there, like any file from the PC).
  const [dropping, setDropping] = useState(false);
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    const enter = (e) => { if (!hasFiles(e)) return; e.preventDefault(); depth++; setDropping(true); };
    const over = (e) => { if (hasFiles(e)) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
    const leave = () => { depth = Math.max(0, depth - 1); if (!depth) setDropping(false); };
    const drop = async (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0; setDropping(false);
      const paths = api.pathsFromFiles([...e.dataTransfer.files]);
      if (!paths.length) return;
      try { await api.sendPaths(phoneId, paths); flash(`Sending ${paths.length} item${paths.length > 1 ? 's' : ''} to ${name}…`); }
      catch (err) { flash(errText(err)); }
    };
    window.addEventListener('dragenter', enter); window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave); window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragenter', enter); window.removeEventListener('dragover', over); window.removeEventListener('dragleave', leave); window.removeEventListener('drop', drop); };
  }, [id, name]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = (ev) => { if (!demo) api.mirrorInput(id, ev); };

  // Mouse -> touch, through the crop, zoom and turn shown here.
  useEffect(() => {
    const c = canvas.current;
    let down = null, lastWheel = 0;
    const pos = (e, clamp) => {
      const L = layoutRef.current;
      if (!L) return null;
      const r = c.getBoundingClientRect(), k = c.width / r.width;
      return C.viewToSource(L, (e.clientX - r.left) * k, (e.clientY - r.top) * k, clamp);
    };
    const pd = (e) => { if (e.button === 2) return; const p = pos(e); if (!p) return; c.setPointerCapture(e.pointerId); down = { ...p, t: Date.now() }; };
    const pu = (e) => {
      if (!down || e.button === 2) return;
      const p = pos(e, true), dt = Date.now() - down.t, dist = Math.hypot(p.x - down.x, p.y - down.y);
      if (dist < 0.012) send({ t: dt > 500 ? 'long' : 'tap', x: down.x, y: down.y });
      else send({ t: 'swipe', x: down.x, y: down.y, x2: p.x, y2: p.y, ms: Math.min(1500, Math.max(80, dt)) });
      down = null;
    };
    const ctxm = (e) => { e.preventDefault(); send({ t: 'back' }); };
    const wheel = (e) => {
      e.preventDefault();
      const now = Date.now();
      if (now - lastWheel < 180) return;
      lastWheel = now;
      const p = pos(e, true);
      if (!p) return;
      const dy = Math.max(-0.35, Math.min(0.35, e.deltaY / 900));
      send({ t: 'swipe', x: p.x, y: Math.min(0.85, Math.max(0.15, p.y)), x2: p.x, y2: Math.min(0.95, Math.max(0.05, p.y - dy)), ms: 160 });
    };
    c.addEventListener('pointerdown', pd); c.addEventListener('pointerup', pu); c.addEventListener('contextmenu', ctxm); c.addEventListener('wheel', wheel, { passive: false });
    return () => { c.removeEventListener('pointerdown', pd); c.removeEventListener('pointerup', pu); c.removeEventListener('contextmenu', ctxm); c.removeEventListener('wheel', wheel); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keyboard -> typing (letters are batched into one "text" event); capture keys first.
  useEffect(() => {
    let pending = '', timer = null;
    const flush = () => { if (pending) send({ t: 'text', s: pending }); pending = ''; };
    const key = async (e) => {
      if (e.target?.closest?.('aside, select, input')) return; // the capture sheet's own controls
      const k = e.key.toLowerCase(), a = actions.current;
      if (e.key === 'F11') { e.preventDefault(); a.full(); return; }
      if (e.ctrlKey && !e.altKey) {
        const map = { r: 'record', b: 'replay', s: 'shot', h: 'capmode', g: 'panel', m: 'mute' };
        if (map[k]) { e.preventDefault(); a[map[k]](); return; }
      }
      if (e.ctrlKey && k === 'v') { e.preventDefault(); const t = await api.readClipboard(); if (t) { flush(); send({ t: 'text', s: t.slice(0, 500) }); } return; }
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.key === 'Escape') { e.preventDefault(); flush(); send({ t: 'back' }); return; }
      if (e.key === 'Enter') { e.preventDefault(); flush(); send({ t: 'enter' }); return; }
      if (e.key === 'Backspace') { e.preventDefault(); flush(); send({ t: 'backspace' }); return; }
      if (e.key.length === 1) { e.preventDefault(); pending += e.key; clearTimeout(timer); timer = setTimeout(flush, 120); }
    };
    window.addEventListener('keydown', key);
    return () => { window.removeEventListener('keydown', key); clearTimeout(timer); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const recTime = cap.rec ? C.clock(Date.now() - cap.rec.startedAt) : '';
  const mbps = stats.bps ? `${(stats.bps / 1e6).toFixed(1)} Mbps` : '';
  const statLine = [size && `${size.w}×${size.h}`, `${fps} fps`, stats.lat != null ? `${stats.lat} ms` : stats.dec != null ? `decode ${Math.round(stats.dec)} ms` : null, mbps].filter(Boolean).join(' · ');
  const narrow = width < 620, tiny = width < 500;
  const Btn = ({ title, onClick, children, danger, on, className = '' }) => (
    <button title={title} onClick={onClick} className={`no-drag grid ${tiny ? 'h-9 w-9' : 'h-10 w-10'} shrink-0 place-items-center rounded-full transition active:scale-95 ${danger ? 'bg-[#e5484d] text-white hover:bg-[#f05055]' : on ? 'bg-white/15 text-white' : 'text-white/85 hover:bg-white/12'} ${className}`}>{children}</button>
  );
  const WinBtn = ({ title, onClick, children, close }) => (
    <button title={title} onClick={onClick} className={`no-drag grid h-10 w-[46px] place-items-center text-white/75 transition ${close ? 'hover:bg-[#e81123] hover:text-white' : 'hover:bg-white/10 hover:text-white'}`}>{children}</button>
  );
  const sep = tiny ? null : <span className="mx-1 h-6 w-px shrink-0 bg-white/10" />;

  const titleBar = (
    <div className={`drag flex h-10 shrink-0 items-center gap-2 pl-3 text-[12.5px] ${capMode ? 'absolute inset-x-0 top-0 z-20 bg-gradient-to-b from-black/80 to-black/0 transition-opacity duration-300' : 'bg-[#05060a]'} ${showChrome ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
      <Smartphone className="h-4 w-4 shrink-0 text-white/60" />
      <span className="truncate font-semibold">{name}</span>
      {live && <span className="truncate text-white/45 tabular">{statLine}</span>}
      <span className="flex-1" />
      {cap.rec && <span className="flex shrink-0 items-center gap-1.5 rounded-full bg-[#e5484d]/20 px-2.5 py-0.5 text-[11.5px] font-semibold tabular text-[#ff8a8d]"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#ff4d52]" />REC {recTime}</span>}
      {vcam.on && <span className="shrink-0 rounded-full bg-[#3ddc97]/15 px-2 py-0.5 text-[11px] font-semibold text-[#3ddc97]">Camera on</span>}
      <div className="flex shrink-0 self-stretch">
        <WinBtn title="Minimize" onClick={() => api.winCtl('min')}><Minus className="h-4 w-4" /></WinBtn>
        <WinBtn title={maxed ? 'Restore' : 'Maximize'} onClick={() => api.winCtl('max').then((s) => setMaxed(!!s?.max))}>{maxed ? <Copy className="h-3.5 w-3.5" /> : <Square className="h-3.5 w-3.5" />}</WinBtn>
        <WinBtn title="Close" close onClick={() => window.close()}><X className="h-4 w-4" /></WinBtn>
      </div>
    </div>
  );

  const toolbar = (
    <div className={`flex h-14 shrink-0 items-center justify-center ${tiny ? 'gap-0.5 px-1' : 'gap-1 px-2'} ${capMode ? 'absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black/85 to-black/0 transition-opacity duration-300' : 'bg-[#05060a]'} ${showChrome ? 'opacity-100' : 'pointer-events-none opacity-0'}`}>
      <Btn title="Back (right-click, Esc)" onClick={() => send({ t: 'back' })}><ArrowLeft className="h-5 w-5" /></Btn>
      {!appMode && <Btn title="Home" onClick={() => send({ t: 'home' })}><Circle className="h-5 w-5" /></Btn>}
      {!appMode && <Btn title="Recent apps" onClick={() => send({ t: 'recents' })}><Square className="h-4.5 w-4.5" /></Btn>}
      {!appMode && !narrow && <Btn title="Notifications" onClick={() => send({ t: 'notifications' })}><Bell className="h-5 w-5" /></Btn>}
      {sep}
      <Btn title="Screenshot to this PC (Ctrl+S)" onClick={shot}><Camera className="h-5 w-5" /></Btn>
      {cap.rec
        ? <button title="Stop recording (Ctrl+R)" onClick={toggleRec} className="no-drag flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#e5484d] pl-3 pr-3.5 text-[13px] font-semibold tabular text-white transition hover:bg-[#f05055] active:scale-95"><Square className="h-3 w-3 fill-current" />{recTime}</button>
        : <Btn title="Record to MP4 (Ctrl+R)" onClick={toggleRec}><span className="grid h-5 w-5 place-items-center rounded-full border-2 border-current"><span className="h-2 w-2 rounded-full bg-[#ff4d52]" /></span></Btn>}
      {!narrow && <Btn title={replaySecs ? `Save the last ${replaySecs} s (Ctrl+B)` : 'Replay buffer: keep the last 30 s (Ctrl+B)'} on={!!replaySecs} onClick={saveReplay}><History className="h-5 w-5" /></Btn>}
      {sep}
      <Btn title={hasSound ? (muted ? 'Unmute the phone’s sound (Ctrl+M)' : 'Mute the phone’s sound (Ctrl+M)') : 'No sound from the phone (allow the microphone on the phone to get it)'} onClick={() => setMuted((m) => !m)}>
        {muted || !hasSound ? <VolumeX className={`h-5 w-5 ${hasSound ? '' : 'opacity-40'}`} /> : <Volume2 className="h-5 w-5" />}
      </Btn>
      {!narrow && <Btn title={capMode ? 'Leave capture mode (Ctrl+H)' : 'Capture mode: just the picture, for OBS (Ctrl+H)'} on={capMode} onClick={() => setCapMode(!capMode)}><Maximize2 className="h-5 w-5" /></Btn>}
      <Btn title="Game capture: picture, quality, recording, OBS (Ctrl+G)" on={panel} onClick={() => setPanel((p) => !p)}><Clapperboard className="h-5 w-5" /></Btn>
      {sep}
      <Btn title={appMode ? `Close ${name}` : 'Stop showing the screen'} danger onClick={() => { if (!appMode) api.mirrorStop(id); window.close(); }}><X className="h-5 w-5" /></Btn>
    </div>
  );

  return (
    <div className={`relative flex h-full flex-col overflow-hidden bg-black text-white select-none ${capMode && !showChrome ? 'dw-hide-cursor' : ''}`}>
      {titleBar}
      <div ref={wrap} className="relative min-h-0 flex-1 overflow-hidden bg-black">
        <canvas ref={canvas} className={`absolute inset-0 h-full w-full ${live ? '' : 'opacity-0'} ${control ? 'cursor-pointer' : ''}`} />
        <video ref={pipVideo} muted playsInline className="hidden" />
        {hud && live && (
          <div className="pointer-events-none absolute left-3 top-3 rounded-lg bg-black/65 px-2.5 py-1.5 font-mono text-[11.5px] leading-tight text-white/90 tabular backdrop-blur-sm" style={capMode && showChrome ? { top: 48 } : undefined}>
            <div><span className="text-[#3ddc97]">{fps}</span> fps{stats.lat != null && <> · <span className="text-[#3ddc97]">{stats.lat}</span> ms</>}</div>
            <div className="text-white/60">{mbps || '—'}{size ? ` · ${size.w}×${size.h}` : ''}{q.game ? ' · game' : ''}</div>
          </div>
        )}
        {!live && (
          <div className="absolute inset-0 grid place-items-center px-8 text-center">
            <div>
              {state.state === 'asking' ? <Loader2 className="mx-auto h-8 w-8 animate-spin text-white/60" /> : <Smartphone className="mx-auto h-8 w-8 text-white/50" />}
              <div className="mt-4 font-display text-[16px] font-semibold">
                {{ asking: appMode ? `Opening ${name} on the phone…` : 'Waiting for the phone…', declined: 'The phone said no', off: appMode ? `${name} was closed` : 'Stopped', error: appMode ? `Couldn’t open ${name} here` : 'Couldn’t show the screen' }[state.state] || 'Connecting…'}
              </div>
              <div className="mt-1 text-[12.5px] text-white/60">
                {state.state === 'asking' ? (appMode ? 'Over the USB cable. It runs on the phone in the background, so you can keep using the phone.' : `On ${name}, tap “Start now” (or tap DropWave’s notification first).`) : state.error || (appMode ? 'Close this window, or open it again from Apps.' : 'Close this window, or start again from Home.')}
              </div>
              {['declined', 'off', 'error'].includes(state.state) && (
                <button onClick={() => { setState({ state: 'asking' }); (appMode ? api.appWinStart(phoneId, pkg, name) : api.mirrorStart(id)).catch((e) => setState({ state: 'error', error: errText(e) })); }}
                  className="no-drag mt-4 h-9 rounded-xl bg-white/15 px-4 text-[13px] font-semibold hover:bg-white/25">Try again</button>
              )}
            </div>
          </div>
        )}
        {live && control === false && !capMode && (
          <div className="absolute left-3 right-3 top-3 flex items-start gap-2 rounded-xl bg-black/75 px-3 py-2 text-[11.5px] text-white/85 backdrop-blur">
            <MousePointer2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {playEdition ? 'The Google Play version of DropWave shows the screen only. Control from the PC is in the version from GitHub.' : 'To control the phone from here, turn on “DropWave: control from PC” on the phone (Settings › Accessibility).'}
          </div>
        )}
        {toast && <div className={`pointer-events-none absolute left-1/2 z-40 -translate-x-1/2 rounded-xl bg-[#15171f]/90 px-3.5 py-2 text-[12.5px] shadow-lg backdrop-blur ${capMode ? 'bottom-20' : 'bottom-4'}`}>{toast}</div>}
        {dropping && (
          <div className="pointer-events-none absolute inset-3 grid place-items-center rounded-[22px] border-2 border-dashed border-white/50 bg-black/60 backdrop-blur-sm">
            <div className="text-center"><Upload className="mx-auto h-8 w-8" /><div className="mt-2 font-semibold">Drop to send to {name}</div></div>
          </div>
        )}
        {panel && (
          <CapturePanel
            pic={pic} setPic={setPic} q={q} setQ={setQ} info={info} phoneSize={info || size}
            vol={vol} setVol={setVol} muted={muted} setMuted={setMuted} hasSound={hasSound}
            capMode={capMode} setCapMode={setCapMode} onTop={onTop} setOnTop={setOnTop} hud={hud} setHud={setHud}
            vcam={vcam} toggleVcam={toggleVcam}
            rec={!!cap.rec} recTime={recTime} toggleRec={toggleRec} replaySecs={replaySecs} setReplaySecs={setReplaySecs} saveReplay={saveReplay} replayHeld={cap.replay?.seconds || 0}
            shot={shot} pip={pip} setPip={setPip} cams={cams} winSize={winSize} name={name} detectBars={detectBars}
            lastFile={lastFile} showFile={(f) => api.showInFolder(f)} onClose={() => setPanel(false)}
          />
        )}
      </div>
      {toolbar}
    </div>
  );
}
