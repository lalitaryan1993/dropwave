// A small MP4 writer for game capture: the phone's H.264 as it arrives (no re-encoding, so the PC's
// CPU stays free for the game and the file has the stream's own quality) plus AAC or Opus sound.
// Sample data is written as it comes; the index (moov) goes at the end, so a long recording never
// sits in memory. One chunk per sample and 64-bit offsets keep it simple and safe past 4 GB.
'use strict';
const fs = require('node:fs');

const u8 = (n) => Buffer.from([n & 0xff]);
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff); return b; };
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const i32 = (n) => { const b = Buffer.alloc(4); b.writeInt32BE(n | 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64BE(BigInt(Math.max(0, Math.round(n)))); return b; };
const str = (s) => Buffer.from(s, 'latin1');
const box = (type, ...parts) => { const body = Buffer.concat(parts.flat(Infinity)); return Buffer.concat([u32(8 + body.length), str(type), body]); };
const full = (type, version, flags, ...parts) => box(type, u8(version), u8(flags >> 16), u16(flags & 0xffff), ...parts);
const MATRIX = [0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32);
const zeros = (n) => Buffer.alloc(n);

// MPEG-4 descriptor with a 4-byte length (always accepted).
const desc = (tag, body) => Buffer.concat([u8(tag), Buffer.from([0x80, 0x80, 0x80, body.length & 0x7f]), body]);
function esds(asc, bitrate) {
  const dsi = desc(5, Buffer.from(asc));
  const dcd = desc(4, Buffer.concat([u8(0x40), u8(0x15), Buffer.from([0, 0x18, 0]), u32(bitrate), u32(bitrate), dsi]));
  const es = desc(3, Buffer.concat([u16(1), u8(0), dcd, desc(6, Buffer.from([2]))]));
  return full('esds', 0, 0, es);
}

/**
 * new Mp4Writer(sink, { video: { width, height, avcC }, audio: { codec: 'aac' | 'opus', sampleRate, channels, config } | null })
 * sink: { write(buf) , writeAt(buf, position) } — see fileSink / memorySink.
 */
class Mp4Writer {
  constructor(sink, tracks) {
    this.sink = sink;
    this.v = { ...tracks.video, ts: 90000, samples: [] }; // { off, size, pts, key }
    this.a = tracks.audio ? { ...tracks.audio, ts: tracks.audio.sampleRate || 48000, samples: [] } : null;
    this.pos = 0;
    this.put(box('ftyp', str('isom'), u32(512), str('isom'), str('iso2'), str('avc1'), str('mp41')));
    this.mdatAt = this.pos;
    this.put(Buffer.concat([u32(1), str('mdat'), u64(0)])); // 64-bit size, filled in at the end
    this.done = false;
  }
  put(buf) { this.sink.write(buf); this.pos += buf.length; }
  /** A video sample in MP4 form (length-prefixed NAL units), pts in µs. */
  addVideo(data, key, pts) {
    if (this.done || !data.length) return;
    if (!this.v.samples.length && !key) return; // a file starts at a key frame
    this.v.samples.push({ off: this.pos, size: data.length, pts, key: !!key });
    this.put(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }
  /** An encoded audio frame, pts and dur in µs. Sound from before the first picture is dropped. */
  addAudio(data, pts, dur) {
    if (this.done || !this.a || !data.length || !this.v.samples.length || pts < this.v.samples[0].pts) return;
    this.a.samples.push({ off: this.pos, size: data.length, pts, dur });
    this.put(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  }
  get videoCount() { return this.v.samples.length; }
  /** Seconds of picture so far. */
  get seconds() { const s = this.v.samples; return s.length > 1 ? (s[s.length - 1].pts - s[0].pts) / 1e6 : 0; }

  /** Writes the index and closes the mdat box. Returns the file size. */
  finish() {
    if (this.done) return this.pos;
    this.done = true;
    const mdatSize = this.pos - this.mdatAt;
    this.sink.writeAt(u64(mdatSize), this.mdatAt + 8);
    const t0 = this.v.samples.length ? this.v.samples[0].pts : 0;
    const tracks = [this.#video(t0)];
    if (this.a && this.a.samples.length) tracks.push(this.#audio(t0));
    const durMs = Math.max(...tracks.map((t) => t.durMs), 0);
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(durMs), u32(0x00010000), u16(0x0100), zeros(10), MATRIX, zeros(24), u32(tracks.length + 1));
    this.put(box('moov', mvhd, tracks.map((t) => t.trak)));
    return this.pos;
  }

  // Durations from the gaps between time stamps (the last one repeats the one before).
  static #durations(samples, ts) {
    const out = [];
    for (let i = 0; i < samples.length; i++) {
      const next = samples[i + 1];
      const us = next ? next.pts - samples[i].pts : samples[i].dur || (i ? samples[i].pts - samples[i - 1].pts : 1e6 / 30);
      out.push(Math.max(1, Math.round((us * ts) / 1e6)));
    }
    return out;
  }

  static #stbl(sampleEntry, samples, durs, withSync) {
    const stts = [];
    for (const d of durs) { const l = stts[stts.length - 1]; if (l && l[1] === d) l[0]++; else stts.push([1, d]); }
    const parts = [
      full('stsd', 0, 0, u32(1), sampleEntry),
      full('stts', 0, 0, u32(stts.length), stts.map(([c, d]) => [u32(c), u32(d)])),
    ];
    if (withSync) { const keys = samples.map((s, i) => (s.key ? i + 1 : 0)).filter(Boolean); parts.push(full('stss', 0, 0, u32(keys.length), keys.map(u32))); }
    parts.push(
      full('stsc', 0, 0, u32(1), u32(1), u32(1), u32(1)),
      full('stsz', 0, 0, u32(0), u32(samples.length), samples.map((s) => u32(s.size))),
      full('co64', 0, 0, u32(samples.length), samples.map((s) => u64(s.off))),
    );
    return box('stbl', parts);
  }

  static #trak(id, kind, ts, mediaDur, delayMs, width, height, stbl) {
    const durMs = Math.round((mediaDur * 1000) / ts) + delayMs;
    const tkhd = full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(durMs), zeros(8), u16(0), u16(0), u16(kind === 'soun' ? 0x0100 : 0), u16(0), MATRIX, u32(width << 16), u32(height << 16));
    // Sound that starts after the picture: an empty edit first, so both stay in step.
    const edts = delayMs > 0 ? [box('edts', full('elst', 0, 0, u32(2), u32(delayMs), i32(-1), u32(0x00010000), u32(durMs - delayMs), u32(0), u32(0x00010000)))] : [];
    const mdhd = full('mdhd', 0, 0, u32(0), u32(0), u32(ts), u32(mediaDur), u16(0x55c4), u16(0));
    const hdlr = full('hdlr', 0, 0, u32(0), str(kind), zeros(12), str(kind === 'vide' ? 'DropWave video\0' : 'DropWave sound\0'));
    const head = kind === 'vide' ? full('vmhd', 0, 1, zeros(8)) : full('smhd', 0, 0, zeros(4));
    const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    return { durMs, trak: box('trak', tkhd, edts, box('mdia', mdhd, hdlr, box('minf', head, dinf, stbl))) };
  }

  #video() {
    const v = this.v;
    const durs = Mp4Writer.#durations(v.samples, v.ts);
    const entry = box('avc1', zeros(6), u16(1), zeros(16), u16(v.width), u16(v.height), u32(0x00480000), u32(0x00480000), u32(0), u16(1),
      Buffer.concat([u8(8), str('DropWave'), zeros(23)]), u16(0x18), u16(0xffff), box('avcC', Buffer.from(v.avcC)));
    const mediaDur = durs.reduce((s, d) => s + d, 0);
    return Mp4Writer.#trak(1, 'vide', v.ts, mediaDur, 0, v.width, v.height, Mp4Writer.#stbl(entry, v.samples, durs, true));
  }

  #audio(t0) {
    const a = this.a;
    const durs = a.samples.map((s, i) => {
      const next = a.samples[i + 1];
      const d = s.dur || (next ? next.pts - s.pts : 20000);
      return Math.max(1, Math.round((d * a.ts) / 1e6));
    });
    const ch = a.channels || 2;
    let entry;
    if (a.codec === 'opus') {
      const head = a.config && a.config.length >= 12 ? Buffer.from(a.config) : null; // OpusHead, when the encoder gives one
      const preSkip = head ? head.readUInt16LE(10) : 312;
      const dOps = box('dOps', u8(0), u8(ch), u16(preSkip), u32(a.sampleRate || 48000), u16(0), u8(0));
      entry = box('Opus', zeros(6), u16(1), zeros(8), u16(ch), u16(16), u32(0), u32((48000 << 16) >>> 0), dOps);
    } else {
      entry = box('mp4a', zeros(6), u16(1), zeros(8), u16(ch), u16(16), u32(0), u32(((a.sampleRate || 48000) * 65536) >>> 0), esds(a.config || Buffer.from([0x11, 0x90]), a.bitrate || 160000));
    }
    const delayMs = Math.max(0, Math.round((a.samples[0].pts - t0) / 1000));
    const mediaDur = durs.reduce((s, d) => s + d, 0);
    return Mp4Writer.#trak(2, 'soun', a.ts, mediaDur, delayMs, 0, 0, Mp4Writer.#stbl(entry, a.samples, durs, false));
  }
}

/** Writes straight to a file. */
function fileSink(file) {
  const fd = fs.openSync(file, 'w');
  return {
    file,
    write(buf) { fs.writeSync(fd, buf); },
    writeAt(buf, pos) { fs.writeSync(fd, buf, 0, buf.length, pos); },
    close() { fs.closeSync(fd); },
  };
}

/** Keeps the file in memory (tests). */
function memorySink() {
  const parts = [];
  let patches = [];
  return {
    write(buf) { parts.push(Buffer.from(buf)); },
    writeAt(buf, pos) { patches.push([Buffer.from(buf), pos]); },
    close() {},
    bytes() { const b = Buffer.concat(parts); for (const [p, at] of patches) p.copy(b, at); return b; },
  };
}

/** Box tree of an MP4 (tests and checks): [{ type, start, size, children? }]. */
function parseBoxes(b, start = 0, end = b.length) {
  const out = [];
  const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts', 'dinf']);
  let p = start;
  while (p + 8 <= end) {
    let size = b.readUInt32BE(p);
    const type = b.toString('latin1', p + 4, p + 8);
    let head = 8;
    if (size === 1) { size = Number(b.readBigUInt64BE(p + 8)); head = 16; }
    if (size < head || p + size > end) throw new Error(`bad box ${type} at ${p}`);
    const node = { type, start: p, size, head };
    if (containers.has(type)) node.children = parseBoxes(b, p + head, p + size);
    out.push(node);
    p += size;
  }
  return out;
}

module.exports = { Mp4Writer, fileSink, memorySink, parseBoxes };
