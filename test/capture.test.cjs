// Game capture: picture layout (fit / fill / stretch, crop, zoom, turning, whole-number scaling)
// and taps mapped back to the phone, black-bar detection, quality presets, H.264 to MP4, the MP4
// writer, the replay buffer and recording sessions (parts on a size change, sound placement).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const C = require('../electron/capture-core.js');
const { Mp4Writer, memorySink, parseBoxes } = require('../electron/mp4.cjs');
const { createCapture } = require('../electron/capture.cjs');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const near = (a, b, eps = 1e-6, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg || ''} ${a} ≈ ${b}`);

// ---------- quality ----------
test('stream size fits the box either way round', () => {
  assert.deepEqual(C.streamSize(2400, 1080, '720p'), { w: 1280, h: 576 }); // the users' 1280×576
  assert.deepEqual(C.streamSize(1080, 2400, '720p'), { w: 576, h: 1280 });
  assert.deepEqual(C.streamSize(2400, 1080, '1080p'), { w: 1920, h: 864 });
  assert.deepEqual(C.streamSize(2560, 1600, '1080p'), { w: 1728, h: 1080 }); // tablet: the short side caps it
  assert.deepEqual(C.streamSize(2400, 1080, 'native'), { w: 2400, h: 1080 });
  assert.deepEqual(C.streamSize(1279, 719, '720p'), { w: 1278, h: 718 }); // even numbers for the encoder
});

test('bitrate presets grow with quality and stay in range', () => {
  const s = C.bitrate(1920, 1080, 60, 'smooth'), b = C.bitrate(1920, 1080, 60, 'balanced'), x = C.bitrate(1920, 1080, 60, 'sharp');
  assert.ok(s < b && b < x, `${s} < ${b} < ${x}`);
  assert.equal(b, 14900000);
  assert.ok(C.bitrate(1280, 576, 60, 'balanced') >= 5e6, 'default no worse than the old 6 Mbps-ish');
  assert.equal(C.bitrate(320, 240, 30, 'smooth'), 2e6); // floor
  assert.equal(C.bitrate(3200, 1440, 120, 'sharp'), 40e6); // ceiling
  assert.equal(C.bitrate(1280, 720, 60, 'nonsense'), C.bitrate(1280, 720, 60, 'balanced'));
});

test('frame rates offered follow the phone', () => {
  assert.deepEqual(C.fpsChoices(60), [30, 60]);
  assert.deepEqual(C.fpsChoices(120), [30, 60, 90, 120]);
  assert.deepEqual(C.fpsChoices(90.0001), [30, 60, 90]);
  assert.deepEqual(C.fpsChoices(undefined), [30, 60]);
  assert.deepEqual(C.streamRequest({ res: 'x', fps: 45, quality: 'y' }), { res: '720p', fps: 60, quality: 'balanced', game: false });
  assert.deepEqual(C.streamRequest({ res: '1080p', fps: '120', quality: 'sharp', game: 1 }), { res: '1080p', fps: 120, quality: 'sharp', game: true });
});

// ---------- picture ----------
const base = { srcW: 1280, srcH: 576, vw: 1600, vh: 900 };
test('fit leaves bars only where the shapes differ', () => {
  const L = C.layout({ ...base, fit: 'fit' });
  near(L.dw, 1600); near(L.dh, 720); near(L.dx, 0); near(L.dy, 90);
});
test('fill covers the window (no bars), stretch fills exactly', () => {
  const F = C.layout({ ...base, fit: 'fill' });
  near(F.dh, 900); near(F.dw, 2000); near(F.dx, -200);
  const S = C.layout({ ...base, fit: 'stretch' });
  assert.deepEqual([S.dx, S.dy, S.dw, S.dh], [0, 0, 1600, 900]);
});
test('crop and zoom pick the middle part', () => {
  const r = C.cropRect(1000, 500, { l: 0.1, r: 0.1, t: 0, b: 0.2 }, 2);
  near(r.w, 400); near(r.h, 200); near(r.x, 300); near(r.y, 100);
  const huge = C.cropRect(1000, 500, { l: 0.9, r: 0.9 }, 9); // clamped
  near(huge.w, 1000 * 0.1 / 4);
});
test('whole-number scaling picks the largest whole factor', () => {
  const L = C.layout({ srcW: 640, srcH: 360, vw: 1600, vh: 900, fit: 'fit', integer: true });
  assert.deepEqual([L.dw, L.dh, L.dx, L.dy], [1280, 720, 160, 90]);
  const small = C.layout({ srcW: 2400, srcH: 1080, vw: 1600, vh: 900, fit: 'fit', integer: true }); // shrinking: smooth
  assert.equal(small.dw, 1600);
});
test('landscape lock turns a tall picture', () => {
  const L = C.layout({ srcW: 576, srcH: 1280, vw: 1600, vh: 900, fit: 'fit', lockLandscape: true });
  assert.equal(L.rot, 90); near(L.dw, 1600); near(L.dh, 720);
  const W = C.layout({ srcW: 1280, srcH: 576, vw: 1600, vh: 900, fit: 'fit', lockLandscape: true });
  assert.equal(W.rot, 0);
  assert.equal(C.layout({ ...base, rot: -90 }).rot, 270);
});
test('taps map back to the phone through crop, zoom and turning', () => {
  for (const rot of [0, 90, 180, 270]) {
    for (const fit of ['fit', 'fill', 'stretch']) {
      const L = C.layout({ srcW: 1280, srcH: 576, vw: 1000, vh: 700, fit, rot, crop: { l: 0.1, t: 0.05, r: 0.05, b: 0.1 }, zoom: 1.5 });
      // The middle of the picture is the middle of the kept part.
      const m = C.viewToSource(L, L.dx + L.dw / 2, L.dy + L.dh / 2);
      near(m.x, (L.sx + L.sw / 2) / 1280, 1e-9, `rot ${rot} ${fit}`); near(m.y, (L.sy + L.sh / 2) / 576, 1e-9);
    }
  }
  // Turned 90° clockwise: the picture's top-left corner is the view's top-right.
  const L = C.layout({ srcW: 400, srcH: 200, vw: 200, vh: 400, fit: 'fit', rot: 90 });
  const p = C.viewToSource(L, L.dx + L.dw - 0.001, L.dy + 0.001);
  near(p.x, 0, 1e-4); near(p.y, 0, 1e-4);
  assert.equal(C.viewToSource(C.layout({ ...base, fit: 'fit' }), 10, 10), null); // on a bar
  assert.deepEqual(C.viewToSource(C.layout({ ...base, fit: 'fit' }), -50, 10, true), { x: 0, y: 0 }); // a swipe that ends on a bar
});
test('draw() puts the frame where layout says', () => {
  const calls = [];
  const ctx = { save() {}, restore() {}, translate: (x, y) => calls.push(['t', x, y]), rotate: (a) => calls.push(['r', a]), drawImage: (...a) => calls.push(['d', ...a.slice(1)]) };
  C.draw(ctx, {}, C.layout({ srcW: 100, srcH: 50, vw: 50, vh: 100, fit: 'fit', rot: 90 }));
  assert.deepEqual(calls[0], ['t', 25, 50]);
  near(calls[1][1], Math.PI / 2);
  assert.deepEqual(calls[2], ['d', 0, 0, 100, 50, -50, -25, 100, 50]);
});

// ---------- black bars ----------
function frame(w, h, box, v = 160) { const l = new Uint8Array(w * h); for (let y = box.t; y < box.b; y++) for (let x = box.l; x < box.r; x++) l[y * w + x] = v; return l; }
test('auto crop finds game bars and a notch strip', () => {
  const c = C.autoCrop(frame(200, 100, { l: 20, r: 180, t: 0, b: 100 }), 200, 100);
  assert.deepEqual(c, { l: 0.1, t: 0, r: 0.1, b: 0 });
  const notch = C.autoCrop(frame(200, 100, { l: 9, r: 200, t: 0, b: 100 }), 200, 100);
  assert.equal(notch.l, 0.045); assert.equal(notch.r, 0);
});
test('auto crop leaves dark or tiny pictures alone', () => {
  assert.deepEqual(C.autoCrop(new Uint8Array(200 * 100), 200, 100), { l: 0, t: 0, r: 0, b: 0 });
  assert.deepEqual(C.autoCrop(frame(200, 100, { l: 90, r: 110, t: 40, b: 60 }), 200, 100), { l: 0, t: 0, r: 0, b: 0 });
  assert.deepEqual(C.autoCrop(frame(200, 100, { l: 1, r: 199, t: 0, b: 100 }), 200, 100), { l: 0, t: 0, r: 0, b: 0 }); // < 1 %: noise
  const g = C.lumaOf(new Uint8Array([255, 255, 255, 255, 0, 0, 0, 255]), 2, 1);
  assert.deepEqual([...g], [255, 0]);
});
test('NV12 for the Windows camera', () => {
  const rgba = new Uint8Array(4 * 4 * 4).fill(255);
  const out = C.toNV12(rgba, 4, 4, new Uint8Array(24));
  assert.equal(out[0], 235); assert.equal(out[16], 128); assert.equal(out[17], 128);
});

// ---------- H.264 ----------
const SPS = Uint8Array.from([0x67, 0x42, 0xc0, 0x1f, 0xda, 0x01, 0x40, 0x16, 0xe8]);
const SPS_HIGH = Uint8Array.from([0x67, 0x64, 0x00, 0x28, 0xac, 0xd9]);
const PPS = Uint8Array.from([0x68, 0xce, 0x3c, 0x80]);
const annexB = (...units) => { const parts = []; units.forEach((u, i) => { parts.push(i % 2 ? [0, 0, 1] : [0, 0, 0, 1], [...u]); }); return Uint8Array.from(parts.flat()); };
const CONFIG = annexB(SPS, PPS);
const IDR = (n) => Uint8Array.from([0x65, 0x88, ...new Array(n).fill(7)]);
const P = (n) => Uint8Array.from([0x41, 0x9a, ...new Array(n).fill(3)]);

test('Annex B splits into NAL units, both start code lengths', () => {
  const u = C.nals(annexB(SPS, PPS, IDR(5)));
  assert.equal(u.length, 3);
  assert.deepEqual([...u[0]], [...SPS]); assert.deepEqual([...u[1]], [...PPS]); assert.equal(u[2].length, 7);
  assert.equal(C.codecFrom(CONFIG), 'avc1.42c01f');
  assert.equal(C.codecFrom(new Uint8Array(4)), 'avc1.42E029');
});
test('MP4 samples: length prefixes, parameter sets left out', () => {
  const s = C.toAvcc(annexB(Uint8Array.from([0x09, 0xf0]), SPS, PPS, IDR(3)));
  assert.deepEqual([...s.slice(0, 4)], [0, 0, 0, 5]); assert.equal(s[4], 0x65); assert.equal(s.length, 9);
});
test('avcC record (baseline and high)', () => {
  const a = C.avcC(SPS, PPS);
  assert.deepEqual([...a.slice(0, 8)], [1, 0x42, 0xc0, 0x1f, 0xff, 0xe1, 0, SPS.length]);
  assert.equal(a.length, 11 + SPS.length + PPS.length);
  const h = C.avcC(SPS_HIGH, PPS);
  assert.equal(h.length, 15 + SPS_HIGH.length + PPS.length);
  assert.deepEqual(C.paramSets(CONFIG).pps && [...C.paramSets(CONFIG).pps], [...PPS]);
});

// ---------- replay ring ----------
test('replay ring keeps N seconds, from a key frame', () => {
  const r = new C.ReplayRing(3);
  r.push({ kind: 'a', pts: 0, data: new Uint8Array(4) }); // before any picture: dropped
  r.push({ kind: 'v', key: false, pts: 0, data: new Uint8Array(4) }); // not a key frame: dropped
  for (let t = 0; t <= 10; t += 0.5) { r.push({ kind: 'v', key: t % 2 === 0, pts: t * 1e6, data: new Uint8Array(10) }); r.push({ kind: 'a', pts: t * 1e6 + 1, data: new Uint8Array(2) }); }
  const items = r.snapshot();
  assert.equal(items[0].kind, 'v'); assert.ok(items[0].key);
  assert.equal(items[0].pts, 6e6); // newest key frame at least 3 s before 10 s
  assert.ok(r.seconds() >= 3 && r.seconds() < 5);
  assert.equal(r.bytes, items.reduce((s, x) => s + x.data.length, 0));
  r.setSeconds(0);
  assert.equal(r.snapshot()[0].pts, 10e6);
  r.clear(); assert.equal(r.seconds(), 0);
});
test('clock text', () => {
  assert.equal(C.clock(65000), '1:05'); assert.equal(C.clock(3723000), '1:02:03'); assert.equal(C.clock(-5), '0:00');
});

// ---------- MP4 ----------
function find(tree, pathStr) {
  let nodes = tree, node = null;
  for (const t of pathStr.split('.')) { node = nodes.find((n) => n.type === t); if (!node) return null; nodes = node.children || []; }
  return node;
}
const findAll = (tree, type, out = []) => { for (const n of tree) { if (n.type === type) out.push(n); if (n.children) findAll(n.children, type, out); } return out; };

test('MP4 writer: structure, sample tables, sync samples, sound delay', () => {
  const sink = memorySink();
  const w = new Mp4Writer(sink, { video: { width: 1280, height: 576, avcC: C.avcC(SPS, PPS) }, audio: { codec: 'aac', sampleRate: 48000, channels: 2, config: Uint8Array.from([0x11, 0x90]) } });
  w.addVideo(C.toAvcc(annexB(P(4))), false, 0); // before a key frame: dropped
  for (let i = 0; i < 60; i++) w.addVideo(C.toAvcc(annexB(i % 30 ? P(20) : IDR(50))), i % 30 === 0, 1e6 + i * 16667);
  w.addAudio(new Uint8Array(10), 0, 21333); // before the picture: dropped
  for (let i = 0; i < 40; i++) w.addAudio(new Uint8Array(30), 1.1e6 + i * 21333, 21333);
  const size = w.finish();
  const b = sink.bytes();
  assert.equal(b.length, size);
  const tree = parseBoxes(b);
  assert.deepEqual(tree.map((n) => n.type), ['ftyp', 'mdat', 'moov']);
  assert.equal(find(tree, 'mdat').size, tree[2].start - tree[1].start);
  const traks = find(tree, 'moov').children.filter((n) => n.type === 'trak');
  assert.equal(traks.length, 2);
  const stsz = findAll(traks[0].children, 'stsz')[0];
  assert.equal(b.readUInt32BE(stsz.start + 16), 60);
  const stss = findAll(traks[0].children, 'stss')[0];
  assert.equal(b.readUInt32BE(stss.start + 12), 2);
  assert.deepEqual([b.readUInt32BE(stss.start + 16), b.readUInt32BE(stss.start + 20)], [1, 31]);
  assert.equal(b.readUInt32BE(findAll(traks[1].children, 'stsz')[0].start + 16), 40);
  // co64 offsets point at the samples: the first video sample starts with its length (0x00000034 = IDR 52 bytes)
  const co = findAll(traks[0].children, 'co64')[0];
  const off0 = Number(b.readBigUInt64BE(co.start + 16));
  assert.equal(b.readUInt32BE(off0), 52); assert.equal(b[off0 + 4], 0x65);
  // ~1 s of video at 90 kHz
  const mdhd = findAll(traks[0].children, 'mdhd')[0];
  assert.equal(b.readUInt32BE(mdhd.start + 20), 90000);
  near(b.readUInt32BE(mdhd.start + 24) / 90000, 1.0, 0.02);
  // The sound starts 100 ms after the picture: an empty edit of 100 ms.
  const elst = findAll(traks[1].children, 'elst')[0];
  assert.ok(elst, 'sound has an edit list');
  assert.equal(b.readUInt32BE(elst.start + 16), 100); assert.equal(b.readInt32BE(elst.start + 20), -1);
  assert.ok(findAll(traks[1].children, 'stsd').length && b.includes(Buffer.from('esds')));
});
test('MP4 writer: Opus sound and video only', () => {
  const s1 = memorySink();
  const w = new Mp4Writer(s1, { video: { width: 640, height: 360, avcC: C.avcC(SPS, PPS) }, audio: { codec: 'opus', sampleRate: 48000, channels: 2 } });
  w.addVideo(C.toAvcc(annexB(IDR(4))), true, 0); w.addAudio(new Uint8Array(8), 0, 20000);
  w.finish();
  assert.ok(s1.bytes().includes(Buffer.from('dOps')));
  const s2 = memorySink();
  const v = new Mp4Writer(s2, { video: { width: 640, height: 360, avcC: C.avcC(SPS, PPS) }, audio: null });
  v.addVideo(C.toAvcc(annexB(IDR(4))), true, 0);
  v.finish();
  assert.equal(findAll(parseBoxes(s2.bytes()), 'trak').length, 1);
});

// ---------- sessions ----------
test('recording: starts at once from the last key frame, splits on a new size, keeps sound in step', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwcap-'));
  let t = 0, keys = 0;
  const cap = createCapture({ dir: () => dir, now: () => t, askKey: () => keys++ });
  const size = (w, h) => { const b = Buffer.alloc(8); b.writeUInt32BE(w, 0); b.writeUInt32BE(h, 4); return b; };
  cap.open('ph');
  cap.audioConfig('ph', { codec: 'aac', sampleRate: 48000, channels: 2, config: [0x11, 0x90] });
  cap.video('ph', 3, 0, size(1280, 576));
  cap.video('ph', 1, 0, CONFIG);
  const feed = (from, n, pts0) => {
    for (let i = from; i < from + n; i++) {
      t = i * 16.667; cap.video('ph', i % 60 ? 0 : 2, pts0 + i * 16667, annexB(i % 60 ? P(10) : IDR(30)));
      if (i % 2 === 0) cap.audio('ph', new Uint8Array(12), pts0 + i * 16667, 21333);
    }
  };
  feed(0, 70, 5e6); // key frames at 0 and 60
  const st = cap.recStart('ph', 'Demo phone');
  assert.ok(st.rec && st.rec.bytes > 0, 'writing from the key frame already here');
  assert.equal(keys, 0);
  feed(70, 60, 5e6);
  // Rotated: new config and size, a second part
  cap.video('ph', 3, 0, size(576, 1280));
  cap.video('ph', 1, 0, annexB(SPS_HIGH, PPS));
  feed(130, 70, 5e6);
  const out = cap.recStop('ph');
  assert.equal(out.parts.length, 2);
  for (const f of out.parts) {
    const b = fs.readFileSync(f);
    const tree = parseBoxes(b);
    assert.deepEqual(tree.map((n) => n.type), ['ftyp', 'mdat', 'moov']);
    assert.equal(findAll(tree, 'trak').length, 2, 'picture and sound');
  }
  assert.match(path.basename(out.parts[1]), /\(part 2\)\.mp4$/);
  assert.equal(cap.state('ph').rec, null);
  // A phone with another clock for sound: placed by arrival time instead.
  cap.audio('ph', new Uint8Array(4), 999e9, 21333);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('a recording started before the sound format restarts with sound', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwcap-'));
  let keys = 0;
  const cap = createCapture({ dir: () => dir, now: () => 0, askKey: () => keys++ });
  cap.open('ph');
  const sz = Buffer.alloc(8); sz.writeUInt32BE(640, 0); sz.writeUInt32BE(360, 4);
  cap.video('ph', 3, 0, sz); cap.video('ph', 1, 0, CONFIG);
  cap.video('ph', 2, 0, annexB(IDR(9)));
  cap.recStart('ph', 'Demo');
  for (let i = 1; i < 10; i++) cap.video('ph', 0, i * 33333, annexB(P(5)));
  cap.audioConfig('ph', { codec: 'aac', sampleRate: 48000, channels: 2, config: [0x11, 0x90] });
  assert.equal(keys, 1, 'asked for a key frame');
  for (let i = 10; i < 70; i++) { cap.video('ph', i % 30 ? 0 : 2, i * 33333, annexB(i % 30 ? P(5) : IDR(9))); cap.audio('ph', new Uint8Array(9), i * 33333, 21333); }
  const out = cap.recStop('ph');
  assert.equal(out.parts.length, 1);
  assert.equal(findAll(parseBoxes(fs.readFileSync(out.file)), 'trak').length, 2, 'picture and sound');
  fs.rmSync(dir, { recursive: true, force: true });
});
test('replay buffer: off by default, saves the last seconds, asks for a key frame when needed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dwcap-'));
  let keys = 0, pushed = 0;
  const cap = createCapture({ dir: () => dir, now: () => 0, askKey: () => keys++, push: () => pushed++ });
  cap.open('ph');
  assert.throws(() => cap.saveReplay('ph', 'x'), /replay buffer/);
  cap.replay('ph', 2);
  assert.throws(() => cap.saveReplay('ph', 'x'), /Nothing/);
  const sz = Buffer.alloc(8); sz.writeUInt32BE(640, 0); sz.writeUInt32BE(360, 4);
  cap.video('ph', 3, 0, sz); cap.video('ph', 1, 0, CONFIG);
  for (let i = 0; i < 300; i++) cap.video('ph', i % 30 ? 0 : 2, i * 33333, annexB(i % 30 ? P(5) : IDR(9)));
  const st = cap.state('ph');
  assert.ok(st.replay.on && st.replay.seconds >= 2 && st.replay.seconds < 3.1, String(st.replay.seconds));
  const r = cap.saveReplay('ph', 'Demo');
  assert.ok(fs.existsSync(r.file) && /^Replay Demo /.test(path.basename(r.file)));
  assert.ok(r.seconds >= 2 && r.seconds < 3.1);
  // Recording with no recent key frame asks the phone for one
  cap.replay('ph', 0);
  const c2 = createCapture({ dir: () => dir, now: () => 0, askKey: () => keys++ });
  c2.open('x'); c2.recStart('x', 'Demo');
  assert.equal(keys, 1);
  assert.equal(c2.end('x').file, null); // nothing came: no file left behind
  assert.ok(pushed >= 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; } catch (e) { console.error(`✗ ${name}\n`, e); process.exitCode = 1; }
  }
  console.log(`capture: ${passed}/${tests.length} passed`);
})();
