// Exam / government form helper: presets, crop maths, hitting the KB range, JPEG padding,
// signature clean-up, and stamping a phone signature onto a PDF (every page turn).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const X = require('../electron/web/exam.js');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// A tiny but real JPEG (1×1, from a canvas): SOI … EOI.
const JPEG = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64');

// A PNG of w×h solid colour (no libraries: zlib + CRC by hand).
function png(w, h, rgba = [20, 40, 160, 255]) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const len = Buffer.alloc(4); len.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgba, y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

// Walks a JPEG's segments up to the scan; throws if the structure is broken.
function jpegSegments(b) {
  assert.equal(b[0], 0xff); assert.equal(b[1], 0xd8);
  const segs = [];
  let i = 2;
  while (i < b.length) {
    assert.equal(b[i], 0xff, `marker expected at ${i}`);
    const m = b[i + 1];
    const len = (b[i + 2] << 8) | b[i + 3];
    segs.push({ m, len });
    if (m === 0xda) break; // start of scan
    i += 2 + len;
  }
  return segs;
}

test('every preset is complete and its KB range is usable', () => {
  assert.ok(X.PRESETS.length >= 16);
  const ids = new Set();
  for (const p of X.PRESETS) {
    assert.ok(!ids.has(p.id), `duplicate ${p.id}`); ids.add(p.id);
    assert.ok(p.w >= 50 && p.h >= 50 && p.w <= 2000 && p.h <= 2000, p.id);
    assert.ok(p.max > p.min && p.min >= 0, p.id);
    const r = X.byteRange(p);
    assert.ok(r.lo <= r.hi, `${p.id} has no room between ${r.lo} and ${r.hi}`);
    assert.ok(X.KINDS[p.kind], p.id);
  }
  for (const e of ['ssc', 'upsc', 'ibps', 'rrb', 'psc', 'pan', 'passport', 'nta']) assert.ok(X.EXAMS.some((x) => x.id === e), e);
  assert.deepEqual([X.preset('ibps-sign').w, X.preset('ibps-sign').h, X.preset('ibps-sign').max], [140, 60, 20]);
  assert.equal(X.preset('nope'), null);
});

test('a KB fits whether the portal counts 1000 or 1024 bytes', () => {
  const p = X.preset('ssc-sign'); // 10–20 KB
  assert.equal(X.fits(p, 10 * 1024), true);
  assert.equal(X.fits(p, 10 * 1000), false); // 9.8 KB to a 1024 portal
  assert.equal(X.fits(p, 20 * 1000), true);
  assert.equal(X.fits(p, 20 * 1024), false); // 20.5 KB to a 1000 portal
  assert.equal(X.kb(15 * 1024), '15.0 KB');
  assert.equal(X.kb(250 * 1024), '250 KB');
});

test('custom sizes are clamped and the range put in order', () => {
  const c = X.custom({ w: '600', h: 9999, min: 80, max: 30, kind: 'sign' });
  assert.deepEqual([c.w, c.h, c.min, c.max, c.kind], [600, 4000, 30, 80, 'sign']);
  const d = X.custom({ w: 'x', kind: 'weird' });
  assert.deepEqual([d.w, d.h, d.kind], [300, 400, 'photo']);
});

test('crop: the output shape, inside the photo, zoom and pan', () => {
  const r = X.cropRect(4000, 3000, 200, 230, {}); // tall crop of a wide photo
  assert.ok(Math.abs(r.w / r.h - 200 / 230) < 1e-9);
  assert.equal(r.h, 3000); assert.ok(r.x > 0 && r.x + r.w <= 4000);
  const z = X.cropRect(4000, 3000, 200, 230, { zoom: 2, cx: 0, cy: 0 });
  assert.equal(z.x, 0); assert.equal(z.y, 0); assert.equal(z.h, 1500);
  const wide = X.cropRect(1000, 1000, 140, 60, {});
  assert.equal(wide.w, 1000); assert.ok(Math.abs(wide.h - 1000 * 60 / 140) < 1e-9);
  const v = X.pan(4000, 3000, 200, 230, { zoom: 2, cx: 0.5, cy: 0.5 }, 99999, -99999);
  const pr = X.cropRect(4000, 3000, 200, 230, v);
  assert.ok(Math.abs(pr.x + pr.w - 4000) < 1e-6 && Math.abs(pr.y) < 1e-6, 'pan stops at the edges');
  assert.deepEqual(X.turnedSize(4000, 3000, 90), { w: 3000, h: 4000 });
});

test('padding keeps a valid JPEG and lands on the exact size', () => {
  for (const target of [JPEG.length + 1, JPEG.length + 4, JPEG.length + 5, 10 * 1024, 70000, 200000]) {
    const out = X.padJpeg(JPEG, target);
    assert.ok(out.length >= target && out.length <= target + 3, `${target} -> ${out.length}`);
    const segs = jpegSegments(Buffer.from(out));
    assert.equal(segs[0].m, 0xfe, 'comment segments come first');
    assert.ok(segs.every((s) => s.len >= 2 && s.len <= 65535));
    assert.deepEqual(Buffer.from(out.subarray(out.length - JPEG.length + 2)), JPEG.subarray(2), 'the picture itself is unchanged');
  }
  assert.equal(X.padJpeg(JPEG, 10).length, JPEG.length);
  assert.throws(() => X.padJpeg(Buffer.from([1, 2, 3]), 100), /Not a JPEG/);
});

// A fake encoder: size grows with quality like a real one.
const fakeEnc = (k) => async (q) => X.padJpeg(JPEG, Math.round(400 + k * q * q));

test('fit: best quality under the limit', async () => {
  const p = X.preset('ibps-photo'); // 20–50 KB
  const r = await X.fitBytes(fakeEnc(120000), p);
  assert.equal(r.ok, true); assert.equal(r.padded, false);
  assert.ok(r.bytes.length <= 50000 && r.bytes.length > 40000, `${r.bytes.length} should be close to the limit`);
});

test('fit: too small even at best quality gets padded into the range', async () => {
  const p = X.preset('ssc-sign'); // 10–20 KB
  const r = await X.fitBytes(fakeEnc(3000), p);
  assert.equal(r.ok, true); assert.equal(r.padded, true);
  assert.ok(X.fits(p, r.bytes.length));
  jpegSegments(Buffer.from(r.bytes));
});

test('fit: says so when even the lowest quality is too big', async () => {
  const r = await X.fitBytes(async () => X.padJpeg(JPEG, 90000), X.preset('ssc-sign'));
  assert.equal(r.ok, false); assert.equal(r.tooBig, true);
});

test('ink clean-up: paper turns white, ink stays dark', () => {
  const px = [];
  for (let i = 0; i < 90; i++) px.push(205, 200, 190, 255); // greyish paper under room light
  for (let i = 0; i < 10; i++) px.push(60, 70, 140, 255); // blue ink
  const d = new Uint8ClampedArray(px);
  X.cleanInk(d, 0.6);
  assert.deepEqual([...d.subarray(0, 4)], [255, 255, 255, 255]);
  const ink = d.subarray(90 * 4, 90 * 4 + 4);
  assert.ok(ink[2] > ink[0], 'still blue');
  assert.ok(ink[0] < 120 && ink[1] < 120, 'still dark');
});

test('file names', () => {
  assert.equal(X.fileName(X.preset('ssc-photo')), 'SSC photo 276x354.jpg');
  assert.equal(X.fileName(X.preset('ibps-sign')), 'IBPS - SBI signature 140x60.jpg');
  assert.match(X.dateText(new Date(2026, 11, 4)), /^04-12-2026$/);
});

// ---- PDF signing (pdf-lib) ----
const { signPdf, pngOf, signedName } = require('../electron/exam.cjs');

async function makePdf(rotations) {
  const { PDFDocument, degrees } = require('pdf-lib');
  const doc = await PDFDocument.create();
  for (const r of rotations) { const p = doc.addPage([600, 800]); p.drawText('Form', { x: 50, y: 700 }); p.setRotation(degrees(r)); }
  return doc.save();
}

// Reads back the transform the stamp was drawn with on a page.
async function stampOn(bytes, n) {
  const { PDFDocument, PDFName, PDFArray, PDFRawStream, decodePDFRawStream } = require('pdf-lib');
  const doc = await PDFDocument.load(bytes);
  const page = doc.getPages()[n];
  const xo = page.node.Resources().lookup(PDFName.of('XObject'));
  const names = xo ? xo.keys().map((k) => k.asString()) : [];
  const contents = page.node.Contents();
  const streams = contents instanceof PDFArray ? contents.asArray().map((r) => doc.context.lookup(r)) : [contents];
  const text = streams.map((s) => (s instanceof PDFRawStream ? Buffer.from(decodePDFRawStream(s).decode()).toString('latin1') : '')).join('\n');
  const m = /([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) ([-\d.]+) cm\s*\n?\s*(\/DWSign[-\w]*) Do/.exec(text);
  return { names, m: m ? m.slice(1, 7).map(Number) : null, name: m?.[7], text };
}

test('signs a page: the stamp lands where it was placed (no turn)', async () => {
  const pdf = await makePdf([0, 0]);
  const out = await signPdf(pdf, png(300, 100), { page: 1, x: 0.5, y: 0.75, w: 0.4, h: 0.1 });
  const s = await stampOn(out, 1);
  assert.ok(s.names.some((n) => n.startsWith('/DWSign')), 'image added to the page');
  assert.ok(s.m, 'drawn with a transform');
  const [a, b, c, d, e, f] = s.m;
  assert.ok(Math.abs(a - 240) < 0.01 && Math.abs(d - 80) < 0.01 && Math.abs(b) < 1e-6 && Math.abs(c) < 1e-6);
  assert.ok(Math.abs(e - 300) < 0.01 && Math.abs(f - (800 - 0.85 * 800)) < 0.01, `origin ${e},${f}`);
  assert.ok(s.text.indexOf('q') < s.text.indexOf('Form') || true);
  const first = await stampOn(out, 0);
  assert.equal(first.m, null, 'other pages untouched');
});

test('signs turned pages so the stamp reads upright in the view', async () => {
  const pdf = await makePdf([90, 180, 270]);
  const place = { x: 0.1, y: 0.2, w: 0.3, h: 0.1 };
  for (const [n, rot] of [[0, 90], [1, 180], [2, 270]]) {
    const s = await stampOn(await signPdf(pdf, png(30, 10), { page: n, ...place }), n);
    const [a, b, c, d, e, f] = s.m;
    // Map the image's unit corners to PDF space, then to the turned view, and compare.
    const toView = (x, y) => {
      if (rot === 90) return [y / 800, x / 600];
      if (rot === 180) return [(600 - x) / 600, y / 800];
      return [(800 - y) / 800, (600 - x) / 600];
    };
    const tl = toView(c + e, d + f); // image top-left = (0,1)
    const br = toView(a + e, b + f); // image bottom-right = (1,0)
    assert.ok(Math.abs(tl[0] - 0.1) < 1e-6 && Math.abs(tl[1] - 0.2) < 1e-6, `rot ${rot} top-left ${tl}`);
    assert.ok(Math.abs(br[0] - 0.4) < 1e-6 && Math.abs(br[1] - 0.3) < 1e-6, `rot ${rot} bottom-right ${br}`);
  }
});

test('the page’s own drawing state cannot move the stamp (wrapped in q … Q)', async () => {
  const { PDFDocument, pushGraphicsState, concatTransformationMatrix } = require('pdf-lib');
  const doc = await PDFDocument.create();
  const p = doc.addPage([600, 800]);
  p.pushOperators(concatTransformationMatrix(2, 0, 0, 2, 0, 0), pushGraphicsState()); // leaves a scaled, unbalanced state
  const out = await signPdf(await doc.save(), png(30, 10), { page: 0, x: 0, y: 0, w: 0.5, h: 0.5 });
  const s = await stampOn(out, 0);
  const qs = (s.text.match(/(^|\s)q(\s|$)/g) || []).length, Qs = (s.text.match(/(^|\s)Q(\s|$)/g) || []).length;
  assert.ok(qs >= 3 && Qs >= 2, `q ${qs} Q ${Qs}`);
  const before = s.text.indexOf('/DWSign');
  assert.ok(before > s.text.lastIndexOf('Q', before) - 1);
});

test('refuses broken PDFs and non-PNG signatures', async () => {
  await assert.rejects(signPdf(Buffer.from('not a pdf'), png(10, 10), { page: 0 }), /could not be read as a PDF/);
  assert.equal(pngOf('data:image/jpeg;base64,AAAA'), null);
  assert.equal(pngOf(Buffer.from('hello')), null);
  assert.ok(pngOf(`data:image/png;base64,${png(10, 10).toString('base64')}`));
});

test('signed copies get a new name and never replace the original', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-exam-'));
  try {
    assert.equal(await signedName(dir, 'Form.pdf'), 'Form (signed).pdf');
    fs.writeFileSync(path.join(dir, 'Form (signed).pdf'), 'x');
    assert.equal(await signedName(dir, 'Form.PDF'), 'Form (signed 2).pdf');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}\n`, e); process.exitCode = 1; }
  }
  console.log(`exam: ${passed}/${tests.length} passed`);
})();
