// File tools (the "drop anything" kit): ZIP, PDF tools, file kinds and suggestions, page ranges,
// QR payloads, units and the word counter. Everything runs offline; nothing here touches the network.
const assert = require('node:assert/strict');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const enc = new TextEncoder();

(async () => {
  const Z = await import('../src/kit/zip.mjs');
  const P = await import('../src/kit/pdf.mjs');
  const U = await import('../src/kit/util.mjs');
  const { PDFDocument } = require('pdf-lib');

  test('ZIP: made here, opened here, names and bytes intact', async () => {
    const big = enc.encode('DropWave '.repeat(5000));
    const files = [
      { name: 'notes.txt', data: big },
      { name: 'रसीद.txt', data: enc.encode('हिंदी नाम') },
      { name: 'photo.jpg', data: new Uint8Array([255, 216, 255, 1, 2, 3]) },
      { name: 'notes.txt', data: enc.encode('second') },
      { name: 'empty.txt', data: new Uint8Array(0) },
    ];
    let progress = 0;
    const zip = await Z.makeZip(files, { onProgress: (d) => { progress = d; } });
    assert.equal(progress, 5);
    assert.ok(zip.length < big.length / 10, 'text is squeezed');
    const back = Z.readZip(zip);
    assert.deepEqual(back.map((e) => e.name), ['notes.txt', 'रसीद.txt', 'photo.jpg', 'notes (2).txt', 'empty.txt']);
    assert.deepEqual(await back[0].read(), big);
    assert.equal(new TextDecoder().decode(await back[1].read()), 'हिंदी नाम');
    assert.equal(back[2].packed, back[2].size, 'a JPEG is stored, not squeezed');
    assert.equal((await back[4].read()).length, 0);
    assert.throws(() => Z.readZip(enc.encode('not a zip at all, just text')), /isn’t a ZIP/);
  });

  test('ZIP: a damaged file inside is caught, unsafe names are made safe', async () => {
    const zip = await Z.makeZip([{ name: 'a.txt', data: enc.encode('hello hello hello hello hello hello hello hello hello hello hello') }], { level: 'store' });
    zip[40] ^= 0xff; // flip a byte of the stored data
    await assert.rejects(Z.readZip(zip)[0].read(), /damaged/);
    assert.equal(Z.safePath('../../Windows/evil.exe'), 'Windows/evil.exe');
    assert.equal(Z.safePath('a/b:c?.txt'), 'a/b_c_.txt');
    assert.equal(Z.safePath('C:/x.txt'), 'C_/x.txt');
    assert.deepEqual(Z.uniqueNames(['a.pdf', 'A.pdf', 'a.pdf']), ['a.pdf', 'A (2).pdf', 'a (3).pdf']);
  });

  async function pdfOf(n, label = 'p') {
    const d = await PDFDocument.create();
    for (let i = 0; i < n; i++) { const p = d.addPage([200 + i, 300]); p.drawText(`${label}${i + 1}`, { x: 20, y: 150 }); }
    return new Uint8Array(await d.save());
  }
  const widths = async (u8) => (await PDFDocument.load(u8)).getPages().map((p) => Math.round(p.getWidth()));

  test('PDF: merge keeps every page in order', async () => {
    const out = await P.merge([await pdfOf(2), await pdfOf(3)]);
    assert.deepEqual(await widths(out), [200, 201, 200, 201, 202]);
    assert.equal(await P.pageCount(out), 5);
    await assert.rejects(P.merge([]), /at least one/);
    await assert.rejects(P.merge([enc.encode('nope')]), /could not be opened/);
  });

  test('PDF: pick, split and rotate pages', async () => {
    const src = await pdfOf(5);
    assert.deepEqual(await widths(await P.pick(src, U.parseRanges('5, 1-2', 5))), [204, 200, 201]);
    const parts = await P.split(src, U.chunks(5, 2));
    assert.deepEqual(await Promise.all(parts.map(widths)), [[200, 201], [202, 203], [204]]);
    const r = await P.rotate(src, 90, [0, 2]);
    const rot = (await PDFDocument.load(r)).getPages().map((p) => p.getRotation().angle);
    assert.deepEqual(rot, [90, 0, 90, 0, 0]);
    const r2 = await P.rotate(r, 270);
    assert.deepEqual((await PDFDocument.load(r2)).getPages().map((p) => p.getRotation().angle), [0, 270, 0, 270, 270]);
  });

  test('PDF: pictures become pages (A4, turned for wide pictures, or the picture’s own size)', async () => {
    // A 1×1 PNG.
    const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'));
    const out = await P.imagesToPdf([{ data: png, type: 'png', w: 800, h: 600 }, { data: png, type: 'png', w: 600, h: 800 }]);
    const pages = (await PDFDocument.load(out)).getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]);
    assert.deepEqual(pages, [[842, 595], [595, 842]]);
    const fit = await P.imagesToPdf([{ data: png, type: 'png', w: 1000, h: 500 }], { paper: 'fit' });
    assert.deepEqual((await PDFDocument.load(fit)).getPages().map((p) => Math.round(p.getWidth())), [750]);
    // The strong compress: page pictures keep each page's own size.
    const kept = await P.imagesToPdf([{ data: png, type: 'png', w: 1240, h: 1754, pw: 595.28, ph: 841.89 }]);
    assert.deepEqual((await PDFDocument.load(kept)).getPages().map((p) => [Math.round(p.getWidth()), Math.round(p.getHeight())]), [[595, 842]]);
  });

  test('page ranges as people type them', () => {
    assert.deepEqual(U.parseRanges('1-3, 5', 6), [0, 1, 2, 4]);
    assert.deepEqual(U.parseRanges('4-', 6), [3, 4, 5]);
    assert.deepEqual(U.parseRanges('-2', 6), [0, 1]);
    assert.deepEqual(U.parseRanges('3–1', 6), [2, 1, 0]);
    assert.throws(() => U.parseRanges('7', 6), /6 pages/);
    assert.throws(() => U.parseRanges('two', 6), /isn’t a page number/);
    assert.throws(() => U.parseRanges('', 6), /Type the pages/);
    assert.deepEqual(U.chunks(3), [[0], [1], [2]]);
  });

  test('what a dropped file is, and what to offer for it', () => {
    assert.equal(U.kindOf('IMG_2041.JPG'), 'image');
    assert.equal(U.kindOf('x', 'application/pdf'), 'pdf');
    assert.equal(U.kindOf('a.ZIP'), 'zip');
    assert.equal(U.kindOf('a.bin'), 'other');
    assert.equal(U.editableImage('a.heic'), false);
    assert.equal(U.editableImage('a.webp'), true);
    const f = (name) => ({ name, type: '', size: 1 });
    assert.deepEqual(U.suggest([f('a.jpg')]), ['send', 'img-compress', 'img-convert', 'img-to-pdf', 'img-strip', 'exam', 'zip']);
    assert.deepEqual(U.suggest([f('a.jpg'), f('b.png')]), ['send', 'img-compress', 'img-convert', 'img-to-pdf', 'img-strip', 'img-resize', 'zip']);
    assert.deepEqual(U.suggest([f('a.pdf'), f('b.pdf')]), ['send', 'pdf-merge', 'pdf-compress', 'pdf-pages', 'pdf-rotate', 'zip']);
    assert.deepEqual(U.suggest([f('a.pdf')]), ['send', 'pdf-compress', 'pdf-pages', 'pdf-rotate', 'pdf-sign', 'zip']);
    assert.deepEqual(U.suggest([f('a.zip')]), ['send', 'unzip']);
    assert.deepEqual(U.suggest([f('a.pdf'), f('b.jpg')]), ['send', 'pdf-merge', 'zip']);
    assert.deepEqual(U.suggest([f('a.mp4')]), ['send', 'zip']);
    assert.deepEqual(U.suggest([]), []);
  });

  test('sizes and names', () => {
    assert.equal(U.bytes(512), '512 B');
    assert.equal(U.bytes(1536), '1.5 KB');
    assert.equal(U.bytes(5 * 1024 * 1024), '5 MB');
    assert.equal(U.bytes(123.4 * 1024), '123 KB');
    assert.equal(U.saving(1000, 370), '−63%');
    assert.equal(U.saving(100, 112), '+12%');
    assert.equal(U.withExt('IMG 1.jpeg', 'webp'), 'IMG 1.webp');
  });

  test('QR: Wi-Fi and UPI texts phones understand', () => {
    assert.equal(U.wifiQr({ ssid: 'Sharma Home', password: 'p@ss;word' }), 'WIFI:T:WPA;S:Sharma Home;P:p@ss\\;word;;');
    assert.equal(U.wifiQr({ ssid: 'Guest' }), 'WIFI:T:nopass;S:Guest;;');
    assert.throws(() => U.wifiQr({ ssid: ' ' }), /Wi-Fi name/);
    assert.equal(U.upiQr({ pa: 'ramesh@okbank', pn: 'Ramesh Dairy', amount: '450', note: 'Milk Nov' }), 'upi://pay?pa=ramesh%40okbank&pn=Ramesh%20Dairy&am=450.00&cu=INR&tn=Milk%20Nov');
    assert.equal(U.upiQr({ pa: 'shop@ybl' }), 'upi://pay?pa=shop%40ybl&cu=INR');
    assert.throws(() => U.upiQr({ pa: 'not an id' }), /UPI ID/);
  });

  test('units, including Indian ones', () => {
    const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);
    near(U.convert(1, 'km', 'm', 'length'), 1000);
    near(U.convert(5, 'ft', 'cm', 'length'), 152.4);
    near(U.convert(100, '°C', '°F', 'temperature'), 212);
    near(U.convert(0, 'K', '°C', 'temperature'), -273.15);
    near(U.convert(1, 'acre', 'gaj²', 'area'), 4840);
    near(U.convert(10, 'g', 'tola', 'weight'), 0.857353);
    assert.equal(U.niceNumber(0.1 + 0.2), '0.3');
    assert.equal(U.niceNumber(1234567.5), '12,34,567.5');
    assert.equal(U.niceNumber(-2500), '−2,500');
    assert.equal(U.niceNumber(NaN), '—');
  });

  test('word counter (English and Hindi)', () => {
    const c = U.countText('Hello world. It’s DropWave!\n\nदूसरा पैराग्राफ़ यहाँ है।');
    assert.equal(c.words, 8);
    assert.equal(c.sentences, 3);
    assert.equal(c.paragraphs, 2);
    assert.equal(c.lines, 3);
    assert.equal(U.countText('').words, 0);
    assert.equal(U.countText('a b').noSpace, 2);
  });

  const M = await import('../src/kit/meta.mjs');
  /** A tiny JPEG with EXIF: make, model, orientation and a GPS latitude. */
  function jpegWithExif(orientation = 1) {
    const t = [];
    const w16 = (v) => t.push(v & 255, v >> 8), w32 = (v) => t.push(v & 255, (v >> 8) & 255, (v >> 16) & 255, v >>> 24);
    t.push(0x49, 0x49); w16(42); w32(8);
    // IFD0 at 8: 4 entries → ends at 8+2+48+4 = 62; strings after.
    w16(4);
    w16(0x010f); w16(2); w32(8); w32(62);          // Make "Samsung\0"
    w16(0x0110); w16(2); w32(8); w32(70);          // Model "SM-A525\0"
    w16(0x0112); w16(3); w32(1); w16(orientation); w16(0);
    w16(0x8825); w16(4); w32(1); w32(78);          // GPS IFD at 78
    w32(0);
    t.push(...Buffer.from('Samsung\0SM-A525\0'));
    w16(1); w16(2); w16(5); w32(3); w32(0); w32(0); // GPS: latitude tag 2
    const exif = [...Buffer.from('Exif\0\0'), ...t];
    const app1 = [0xff, 0xe1, (exif.length + 2) >> 8, (exif.length + 2) & 255, ...exif];
    const app0 = [0xff, 0xe0, 0, 16, ...Buffer.from('JFIF\0'), 1, 1, 0, 0, 1, 0, 1, 0, 0];
    const com = [0xff, 0xfe, 0, 7, ...Buffer.from('hello')];
    const scan = [0xff, 0xda, 0, 2, 1, 2, 3, 4, 0xff, 0xd9];
    return Uint8Array.from([0xff, 0xd8, ...app0, ...app1, ...com, ...scan]);
  }

  test('photos: the place and the phone are found, and taken out without re-saving', () => {
    const j = jpegWithExif();
    const info = M.inspect(j);
    assert.equal(info.gps, true); assert.equal(info.camera, 'Samsung SM-A525'); assert.equal(info.orientation, 1);
    const s = M.strip(j);
    assert.ok(s.removed > 60); assert.equal(s.turned, false);
    const after = M.inspect(s.data);
    assert.equal(after.gps, false); assert.equal(after.camera, ''); assert.equal(after.blocks, 0);
    assert.deepEqual([...s.data.slice(-10)], [0xff, 0xda, 0, 2, 1, 2, 3, 4, 0xff, 0xd9], 'the picture bytes are untouched');
    assert.deepEqual([...s.data.slice(2, 6)], [0xff, 0xe0, 0, 16], 'JFIF stays');
    assert.equal(M.strip(jpegWithExif(6)).turned, true, 'a sideways phone photo must be re-saved upright');
    assert.equal(M.strip(new Uint8Array([1, 2, 3])).unsupported, true);
  });

  test('PC side: saves next to each other, unzips only inside the folder, reads back', async () => {
    const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
    const { setupKit } = require('../electron/kit.cjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-kit-'));
    const kit = setupKit({ app: { getPath: () => dir }, tempDir: () => path.join(dir, 'tmp') });
    const a = await kit.save(null, 'bill.pdf', enc.encode('one'), { testDir: dir });
    const b = await kit.save(null, 'bill.pdf', enc.encode('two'), { testDir: dir });
    assert.equal(path.basename(a), 'bill.pdf'); assert.equal(path.basename(b), 'bill (2).pdf');
    const into = path.join(dir, 'out');
    const paths = await kit.saveAll(into, [{ name: 'a/b.txt', data: enc.encode('x') }, { name: 'c:?.txt', data: enc.encode('y') }]);
    assert.deepEqual(paths.map((p) => path.relative(into, p)), [path.join('a', 'b.txt'), 'c__.txt']);
    const r = await kit.read(a);
    assert.equal(r.name, 'bill.pdf'); assert.equal(r.data.toString(), 'one');
    await assert.rejects(kit.read('relative.txt'), /No file/);
    const t = await kit.temp('to phone.jpg', enc.encode('z'));
    assert.ok(fs.existsSync(t));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  const E = await import('../src/studio/edit.js');
  const SZ = await import('../src/studio/sizes.js');
  test('Photo studio: corners keep the opposite corner, arms keep the shape, nothing leaves the picture', () => {
    const c = { x: 100, y: 100, w: 200, h: 100 };
    // free shape: the east arm only changes the width
    assert.deepEqual(E.resizeCrop(c, 'e', 50, 30, 800, 600, 0), { x: 100, y: 100, w: 250, h: 100 });
    // free shape: the north-west corner moves, the south-east corner stays
    const nw = E.resizeCrop(c, 'nw', -40, -20, 800, 600, 0);
    assert.deepEqual([nw.x + nw.w, nw.y + nw.h], [300, 200]);
    // locked 2:1: dragging a corner keeps 2:1 and the opposite corner still
    const se = E.resizeCrop(c, 'se', 100, 0, 800, 600, 2);
    assert.equal(se.w / se.h, 2); assert.deepEqual([se.x, se.y], [100, 100]);
    // locked: an arm stays centred on the other axis
    const s2 = E.resizeCrop(c, 's', 0, 40, 800, 600, 2);
    assert.equal(s2.w / s2.h, 2); assert.equal(s2.x + s2.w / 2, 200);
    // moving is clamped to the picture, growing is too
    assert.deepEqual(E.resizeCrop(c, 'move', -500, 900, 800, 600), { x: 0, y: 500, w: 200, h: 100 });
    const big = E.resizeCrop(c, 'se', 5000, 5000, 800, 600, 2);
    assert.ok(big.x + big.w <= 800 + 1e-9 && big.y + big.h <= 600 + 1e-9);
    const z = E.zoomCrop(c, 10, 800, 600);
    assert.ok(z.w <= 800 && z.h <= 600 && Math.abs(z.w / z.h - 2) < 1e-9);
  });

  test('Photo studio: straighten fills the frame, crops fit the shape, sizes are sane', () => {
    assert.equal(E.coverScale(400, 300, 0), 1);
    const k = E.coverScale(400, 300, 10);
    // the rotated, scaled picture still covers every corner of the frame
    const a = 10 * Math.PI / 180;
    assert.ok(400 * k >= 400 * Math.cos(a) + 300 * Math.sin(a) - 1e-6 || 300 * k >= 400 * Math.sin(a) + 300 * Math.cos(a) - 1e-6);
    const f = E.fitCrop(4000, 3000, 35 / 45);
    assert.ok(Math.abs((f.w * 4000) / (f.h * 3000) - 35 / 45) < 1e-9 && f.h === 1);
    for (const s of SZ.SIZES) {
      if (s.group === 'free') continue;
      assert.ok(s.w > 0 && s.h > 0, s.id);
      if (s.max) assert.ok(!s.min || s.min <= s.max, s.id);
    }
    assert.equal(SZ.sizeById('pp-35x45').w, 413);
    assert.equal(SZ.custom({ w: 2, h: 2, unit: 'in' }).w, 600);
    assert.equal(SZ.custom({ w: 35, h: 45, unit: 'mm' }).h, 531);
    // looks: black and white really is grey, warmth makes it warmer
    const px = Uint8ClampedArray.from([200, 120, 60, 255]);
    E.adjust(px, { ...E.BLANK.adj }, { contrast: 10 }, true);
    assert.ok(px[0] === px[1] && px[1] === px[2]);
    const w = Uint8ClampedArray.from([120, 120, 120, 255]);
    E.adjust(w, { ...E.BLANK.adj, warmth: 50 });
    assert.ok(w[0] > 120 && w[2] < 120);
  });

  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}\n`, e); process.exitCode = 1; }
  }
  console.log(`kit: ${passed}/${tests.length} passed`);
})();
