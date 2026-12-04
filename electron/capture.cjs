// Game capture on the PC: recording and the replay buffer ("save the last 30 seconds") for a phone
// screen window. The picture is the phone's own H.264 stream, written to MP4 as it arrives (no
// re-encoding); the sound comes from the window, already encoded (AAC, or Opus where AAC isn't
// available). One session per phone screen window.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const C = require('./capture-core.js');
const { Mp4Writer, fileSink } = require('./mp4.cjs');

const safe = (s) => String(s || 'Phone').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 60).trim() || 'Phone';
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
};

/**
 * o.dir(): folder for recordings and replays
 * o.push(id, state): tell the window what changed
 * o.askKey(id): ask the phone for a key frame now (newer phones; older ones send one every 2 s anyway)
 * o.now(): ms clock (tests)
 */
function createCapture(o) {
  const now = o.now || (() => Number(process.hrtime.bigint() / 1000n) / 1000);
  const sessions = new Map();
  const get = (id) => {
    let s = sessions.get(id);
    if (!s) {
      s = { config: null, avcC: null, w: 0, h: 0, ring: new C.ReplayRing(0), replaySecs: 0, rec: null, audio: null, shift: null, lastV: null };
      sessions.set(id, s);
    }
    return s;
  };
  const tracks = (s) => ({ video: { width: s.w, height: s.h, avcC: s.avcC }, audio: s.audio });
  const state = (id) => {
    const s = sessions.get(id);
    if (!s) return { rec: null, replay: { on: false, seconds: 0, want: 0 } };
    return {
      rec: s.rec ? { file: s.rec.file, startedAt: s.rec.startedAt, bytes: s.rec.writer ? s.rec.writer.pos : 0, seconds: s.rec.writer ? s.rec.writer.seconds : 0, parts: s.rec.parts.length } : null,
      replay: { on: s.replaySecs > 0, seconds: s.replaySecs > 0 ? Math.min(s.replaySecs, s.ring.seconds()) : 0, want: s.replaySecs },
      audio: s.audio ? s.audio.codec : null,
    };
  };
  const push = (id) => o.push?.(id, state(id));

  function openPart(s) {
    const r = s.rec;
    const file = r.parts.length ? r.file.replace(/\.mp4$/, ` (part ${r.parts.length + 1}).mp4`) : r.file;
    r.sink = fileSink(file);
    r.writer = new Mp4Writer(r.sink, tracks(s));
    r.parts.push(file);
  }
  function closePart(s) {
    const r = s.rec;
    if (!r?.writer) return;
    try { r.writer.finish(); } finally { r.sink.close(); }
    if (!r.writer.videoCount) { try { fs.unlinkSync(r.sink.file); } catch {} r.parts.pop(); }
    r.writer = null; r.sink = null;
  }

  function video(id, type, pts, data) {
    const s = sessions.get(id);
    if (!s) return; // nothing asked for capture in this window
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (type === 3 && bytes.length >= 8) { const v = new DataView(bytes.buffer, bytes.byteOffset, 8); s.w = v.getUint32(0); s.h = v.getUint32(4); return; }
    if (type === 1) {
      const same = s.config && Buffer.compare(Buffer.from(s.config), Buffer.from(bytes)) === 0;
      const { sps, pps } = C.paramSets(bytes);
      if (!sps || !pps) return;
      if (!same) {
        // New size or settings: the replay buffer starts over, a recording goes on in a new part.
        s.ring.clear();
        if (s.rec?.writer) closePart(s);
      }
      s.config = Buffer.from(bytes); s.avcC = C.avcC(sps, pps);
      return;
    }
    if ((type !== 0 && type !== 2) || !s.avcC || !s.w) return;
    const key = type === 2;
    const sample = C.toAvcc(bytes);
    if (!sample.length) return;
    s.lastV = { pts, at: now() };
    s.ring.push({ kind: 'v', key, pts, data: sample });
    const r = s.rec;
    if (r) {
      if (!r.writer && key) openPart(s);
      r.writer?.addVideo(sample, key, pts);
    }
  }

  function audioConfig(id, cfg) {
    const s = get(id);
    if (!cfg) { s.audio = null; return; }
    s.audio = { codec: cfg.codec === 'opus' ? 'opus' : 'aac', sampleRate: Number(cfg.sampleRate) || 48000, channels: Number(cfg.channels) || 2, config: cfg.config ? Buffer.from(cfg.config) : null, bitrate: Number(cfg.bitrate) || 160000 };
    // A recording that began before the sound's format was known has no sound track: if it's only
    // just started, begin it again at the next key frame, now with sound.
    const r = s.rec;
    if (r?.writer && !r.writer.a && r.writer.seconds < 5) {
      try { r.writer.finish(); } finally { r.sink.close(); }
      try { fs.unlinkSync(r.sink.file); } catch {}
      r.parts.pop(); r.writer = null; r.sink = null;
      o.askKey?.(id);
    }
  }

  function audio(id, data, pts, dur) {
    const s = sessions.get(id);
    if (!s || !s.audio || !s.lastV) return;
    // The phone stamps sound and picture with the same clock. If it doesn't, place the sound by arrival time.
    const expect = s.lastV.pts + (now() - s.lastV.at) * 1000;
    if (s.shift == null) s.shift = Math.abs(expect - pts) > 2e6 ? expect - pts : 0;
    const t = pts + s.shift;
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    s.ring.push({ kind: 'a', pts: t, dur, data: bytes });
    s.rec?.writer?.addAudio(bytes, t, dur);
  }

  /** Turns the replay buffer on (seconds > 0) or off. */
  function replay(id, seconds) {
    const s = get(id);
    s.replaySecs = Math.max(0, Math.min(300, Number(seconds) || 0));
    s.ring.setSeconds(s.replaySecs);
    push(id);
    return state(id);
  }

  function write(file, s, items) {
    const sink = fileSink(file);
    const w = new Mp4Writer(sink, tracks(s));
    try {
      for (const it of items) {
        if (it.kind === 'v') w.addVideo(it.data, it.key, it.pts);
        else w.addAudio(it.data, it.pts, it.dur);
      }
      w.finish();
    } finally { sink.close(); }
    return { file, seconds: w.seconds, bytes: w.pos };
  }

  /** Saves what the replay buffer holds. */
  function saveReplay(id, name) {
    const s = sessions.get(id);
    if (!s || !s.replaySecs) throw new Error('Turn on the replay buffer first');
    const items = s.ring.snapshot();
    if (!items.some((x) => x.kind === 'v') || !s.avcC) throw new Error('Nothing to save yet');
    const dir = o.dir();
    fs.mkdirSync(dir, { recursive: true });
    return write(path.join(dir, `Replay ${safe(name)} ${stamp()}.mp4`), s, items);
  }

  function recStart(id, name) {
    const s = get(id);
    if (s.rec) return state(id);
    const dir = o.dir();
    fs.mkdirSync(dir, { recursive: true });
    s.rec = { file: path.join(dir, `${safe(name)} ${stamp()}.mp4`), startedAt: Date.now(), parts: [], writer: null, sink: null };
    // Start at the newest key frame already here, so the first seconds aren't lost; ask for a fresh one too.
    const items = s.ring.snapshot();
    let k = -1;
    for (let i = items.length - 1; i >= 0; i--) if (items[i].kind === 'v' && items[i].key) { k = i; break; }
    if (k >= 0 && s.avcC && s.w && s.lastV && s.lastV.pts - items[k].pts < 1.5e6) {
      openPart(s);
      for (const it of items.slice(k)) it.kind === 'v' ? s.rec.writer.addVideo(it.data, it.key, it.pts) : s.rec.writer.addAudio(it.data, it.pts, it.dur);
    } else o.askKey?.(id);
    push(id);
    return state(id);
  }

  function recStop(id) {
    const s = sessions.get(id);
    if (!s?.rec) return null;
    const r = s.rec;
    const seconds = r.writer ? r.writer.seconds : 0;
    closePart(s);
    s.rec = null;
    push(id);
    return { file: r.parts[0] || null, parts: r.parts, seconds };
  }

  /** The window closed or the stream ended for good: finish any recording. */
  function end(id) {
    const s = sessions.get(id);
    if (!s) return null;
    const out = recStop(id);
    sessions.delete(id);
    return out;
  }

  return { video, audio, audioConfig, replay, saveReplay, recStart, recStop, end, state, has: (id) => sessions.has(id), open: (id) => (get(id), state(id)) };
}

module.exports = { createCapture, stamp, safe };
