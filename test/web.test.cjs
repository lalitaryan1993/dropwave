// Headless test of the phone/TV browser access: login, phone->PC upload, PC->phone offer,
// phone->phone relay, range requests (TV video seeking), cancel.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const https = require('node:https');
const http = require('node:http');
const { WebShare } = require('../electron/webshare.cjs');
const { makeCert, fingerprint } = require('../electron/tls.cjs');

const PORT = 48210;
const base = `http://127.0.0.1:${PORT}`;
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Minimal SSE client on top of fetch.
function sse(cookie, id, name) {
  const events = [];
  const waiters = [];
  const ctrl = new AbortController();
  (async () => {
    const r = await fetch(`${base}/api/events?id=${id}&name=${encodeURIComponent(name)}`, { headers: { cookie }, signal: ctrl.signal });
    const dec = new TextDecoder();
    let buf = '';
    try {
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const ev = block.match(/^event: (.+)$/m)?.[1];
          const data = block.match(/^data: (.+)$/m)?.[1];
          if (!ev) continue;
          const e = { ev, data: JSON.parse(data) };
          events.push(e);
          const w = waiters.find((x) => x.ev === ev);
          if (w) { waiters.splice(waiters.indexOf(w), 1); e.used = true; w.resolve(e.data); }
        }
      }
    } catch {}
  })();
  return {
    next: (ev) => new Promise((resolve) => {
      const seen = events.find((e) => e.ev === ev && !e.used);
      if (seen) { seen.used = true; return resolve(seen.data); }
      waiters.push({ ev, resolve });
    }),
    close: () => ctrl.abort(),
  };
}

const post = (p, cookie, body, raw = false) => fetch(base + p, {
  method: 'POST', headers: { cookie, ...(raw ? {} : { 'Content-Type': 'application/json' }) }, body: raw ? body : JSON.stringify(body),
});

(async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'dropwave-web-'));
  const saveDir = path.join(root, 'inbox');
  const pcEvents = [];
  let acceptPhone = true;
  const web = new WebShare({
    me: () => ({ id: 'PC', name: 'Test PC' }), saveDir: () => saveDir, pin: () => '123456',
    webRoot: path.join(__dirname, '..', 'electron', 'web'), port: PORT,
    decide: async () => acceptPhone,
  });
  web.on('transfer', (t) => pcEvents.push(t));
  await web.start();

  // 1. Auth
  assert.equal((await post('/api/batch', '', {})).status, 401);
  assert.equal((await post('/api/login', '', { pin: '000000' })).status, 401);
  const login = await post('/api/login', '', { pin: '123456' });
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const page = await fetch(base + '/', { headers: { cookie } });
  assert.match(await page.text(), /DropWave/);
  console.log('ok  PIN login + page served');

  // 1b. Android app: key in a header / query, CORS only for the app's origin
  const key = (await (await post('/api/login', '', { pin: '123456' })).json()).key;
  assert.equal(key.length, 32);
  assert.equal((await (await fetch(`${base}/api/hello`, { headers: { 'X-DropWave-Key': key } })).json()).authed, true);
  assert.equal((await (await fetch(`${base}/api/hello?key=${key}`)).json()).authed, true);
  assert.equal((await (await fetch(`${base}/api/hello`, { headers: { 'X-DropWave-Key': 'x'.repeat(32) } })).json()).authed, false);
  const pre = await fetch(`${base}/api/batch`, { method: 'OPTIONS', headers: { Origin: 'http://localhost', 'Access-Control-Request-Method': 'POST' } });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('access-control-allow-origin'), 'http://localhost');
  assert.match(pre.headers.get('access-control-allow-headers'), /X-DW-SHA256/); // app uploads send it

  const evil = await fetch(`${base}/api/hello`, { headers: { Origin: 'http://evil.example' } });
  assert.equal(evil.headers.get('access-control-allow-origin'), null);
  console.log('ok  app key login + CORS limited to the app origin');

  // 2. Two browsers connect
  const phone = sse(cookie, 'phone1', 'Riya iPhone');
  const tv = sse(cookie, 'tv1', 'Living room TV');
  await phone.next('hello'); await tv.next('hello');
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(web.clientList().map((c) => c.name).sort(), ['Living room TV', 'Riya iPhone']);
  console.log('ok  phone + TV listed as devices');

  // 3. Phone -> PC
  const data = crypto.randomBytes(5 * 1024 * 1024 + 3);
  let r = await post('/api/batch', cookie, { from: 'phone1', to: 'PC', files: [{ name: 'clip.mp4', size: data.length }] });
  const { id: b1 } = await r.json();
  r = await post(`/api/upload?batch=${b1}&i=0`, cookie, data, true);
  assert.equal(r.status, 200);
  assert.equal(sha(fs.readFileSync(path.join(saveDir, 'clip.mp4'))), sha(data));
  assert.equal(pcEvents.at(-1).status, 'completed');
  console.log('ok  phone -> PC upload (hash match)');

  // 3a. Chunked phone -> PC upload: pieces with checksums, a bad piece is refused, pause from the PC and
  //     from the phone, the phone asks where to continue, and the finished file is verified.
  {
    const big = crypto.randomBytes(3 * 1024 * 1024 + 11);
    const small = Buffer.from('notes for the trip');
    let r = await post('/api/batch', cookie, { from: 'phone1', to: 'PC', chunked: true, files: [{ name: 'Trip/video.mp4', size: big.length }, { name: 'Trip/notes.txt', size: small.length }] });
    const j = await r.json();
    assert.equal(j.chunked, true);
    const piece = (i, off, buf, hash = sha(buf)) => fetch(`${base}/api/upload?batch=${j.id}&i=${i}&offset=${off}`, { method: 'POST', headers: { cookie, 'X-DW-SHA256': hash }, body: buf });
    const C = 1024 * 1024;
    assert.equal((await piece(0, 0, big.subarray(0, C))).status, 200);
    // A corrupted piece is refused and nothing is kept from it.
    r = await piece(0, C, big.subarray(C, 2 * C), sha(Buffer.from('not it')));
    assert.equal(r.status, 409);
    assert.equal((await r.json()).have, C);
    // The wrong offset tells the phone where to continue.
    r = await piece(0, 5, big.subarray(5, 10));
    assert.equal(r.status, 409);
    assert.equal((await r.json()).have, C);
    // The PC pauses: the phone is told, and pieces are refused until it resumes.
    assert.equal(web.hold(j.id, true), true);
    assert.deepEqual(await phone.next('upload-hold'), { id: j.id, held: true });
    assert.equal(pcEvents.at(-1).status, 'paused');
    assert.equal(pcEvents.at(-1).pausedBy, 'me');
    assert.equal((await piece(0, C, big.subarray(C, 2 * C))).status, 423);
    web.hold(j.id, false);
    assert.deepEqual(await phone.next('upload-hold'), { id: j.id, held: false });
    // The phone pauses: the PC shows who paused it.
    await post('/api/upload-hold', cookie, { id: j.id, from: 'phone1', held: true });
    assert.equal(pcEvents.at(-1).pausedBy, 'peer');
    await post('/api/upload-hold', cookie, { id: j.id, from: 'phone1', held: false });
    assert.equal(pcEvents.at(-1).status, 'active');
    // After a "dropped connection" the phone asks how much arrived.
    const st = await (await fetch(`${base}/api/upload-status?batch=${j.id}`, { headers: { cookie } })).json();
    assert.deepEqual(st.have, [C, 0]);
    for (let off = C; off < big.length; off += C) assert.equal((await piece(0, off, big.subarray(off, off + C))).status, 200);
    r = await piece(1, 0, small);
    const last = await r.json();
    assert.equal(last.sha256, sha(small));
    assert.equal(sha(fs.readFileSync(path.join(saveDir, 'Trip', 'video.mp4'))), sha(big));
    assert.equal(fs.readFileSync(path.join(saveDir, 'Trip', 'notes.txt'), 'utf8'), 'notes for the trip');
    assert.ok(!fs.readdirSync(saveDir).some((n) => n.endsWith('.dwpart')), 'no leftover pieces');
    const fin = pcEvents.at(-1);
    assert.equal(fin.status, 'completed');
    assert.equal(fin.verified, true);
    assert.deepEqual(fin.sha256, [sha(big), sha(small)]);
    console.log('ok  chunked phone -> PC: checksummed pieces, pause from both sides, resume, verified');
  }

  // 3a2. PC -> phone: pausing on the PC stops the bytes, resuming finishes the same download; a download
  //      that breaks off is not counted as delivered, and asking for the rest completes it.
  {
    const movie = path.join(root, 'movie.bin');
    const bytes = crypto.randomBytes(48 * 1024 * 1024);
    fs.writeFileSync(movie, bytes);
    const get = (url, from, onData) => new Promise((resolve, reject) => {
      const req = http.get(base + url, { headers: { cookie, ...(from ? { range: `bytes=${from}-` } : {}) } }, (res) => {
        const got = []; let n = 0;
        res.on('data', (d) => { got.push(d); n += d.length; onData?.(n, req); });
        res.on('end', () => resolve(Buffer.concat(got))); res.on('close', () => resolve(Buffer.concat(got))); res.on('error', () => {});
      });
      req.on('error', () => {});
    });
    const st = (id) => pcEvents.filter((t) => t.id === id).at(-1);
    const id = web.offer('phone1', [{ abs: movie, name: 'movie.bin', size: bytes.length }]);
    const url = (await phone.next('offer')).files[0].url;
    let held = false, atHold = 0, seen = 0;
    const dl = get(url, 0, (n) => { seen = n; if (!held && n > 4 * 1024 * 1024) { held = true; web.hold(id, true); } });
    await new Promise((r) => setTimeout(r, 700));
    atHold = seen;
    assert.equal(st(id).status, 'paused'); assert.equal(st(id).pausedBy, 'me'); assert.equal(st(id).canPause, true);
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(seen, atHold, 'nothing arrives while paused');
    assert.ok(seen < bytes.length);
    assert.deepEqual(await phone.next('offer-hold'), { id, held: true });
    web.hold(id, false);
    assert.equal(sha(await dl), sha(bytes));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(st(id).status, 'completed');

    const id2 = web.offer('phone1', [{ abs: movie, name: 'movie.bin', size: bytes.length }]);
    let o2; do { o2 = await phone.next('offer'); } while (o2.id !== id2);
    const part = await get(o2.files[0].url, 0, (n, req) => { if (n > 4 * 1024 * 1024) req.destroy(); });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(st(id2).status, 'reconnecting');
    const rest = await get(o2.files[0].url, part.length);
    assert.equal(sha(Buffer.concat([part, rest])), sha(bytes));
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(st(id2).status, 'completed');
    await phone.next('offer-ready'); await phone.next('offer-ready'); // not needed by the next tests
    console.log('ok  PC -> phone: pause on the PC, resume, and a broken download finishes from where it stopped');
  }

  // 3b. The PC user can decline files from a phone
  acceptPhone = false;
  r = await post('/api/batch', cookie, { from: 'phone1', to: 'PC', files: [{ name: 'spam.zip', size: 10 }] });
  assert.equal(r.status, 403);
  assert.match((await r.json()).error, /declined/);
  assert.equal(pcEvents.at(-1).status, 'rejected');
  acceptPhone = true;
  console.log('ok  PC can decline files sent from a phone');

  // 3b2. Print / scan: no Accept prompt (even when the PC would decline), opened as documents, never saved to the inbox.
  acceptPhone = false;
  const pdf = Buffer.from('%PDF-1.4 test');
  const docsEv = new Promise((r) => web.once('docs', r));
  r = await post('/api/batch', cookie, { from: 'phone1', to: 'PC', files: [{ name: 'form.pdf', size: pdf.length }], purpose: 'print' });
  assert.equal(r.status, 200);
  const { id: pb } = await r.json();
  assert.equal((await post('/api/upload?batch=' + pb + '&i=0', cookie, pdf, true)).status, 200);
  const docs = await docsEv;
  assert.equal(docs.purpose, 'print');
  assert.equal(docs.from.name, 'Riya iPhone');
  assert.equal(sha(fs.readFileSync(docs.files[0].path)), sha(pdf));
  assert.ok(!fs.existsSync(path.join(saveDir, 'form.pdf')), 'pages to print must not land in the PC inbox');
  r = await post('/api/batch', cookie, { from: 'phone1', to: 'PC', files: [{ name: 'setup.exe', size: 10 }], purpose: 'print' });
  assert.equal(r.status, 400, 'only PDFs and pictures can be printed');
  r = await post('/api/batch', cookie, { from: 'phone1', to: 'tv1', files: [{ name: 'a.jpg', size: 10 }], purpose: 'scan' });
  assert.equal(r.status, 400, 'print / scan only goes to the PC');
  acceptPhone = true;
  console.log('ok  print / scan from a phone: opens on the PC, no prompt, PDFs and photos only');

  // 3c. Text: phone -> PC and phone -> TV
  const pcText = new Promise((r) => web.once('text', r));
  assert.equal((await post('/api/text', cookie, { from: 'phone1', to: 'PC', text: 'hello PC' })).status, 200);
  assert.equal((await pcText).text, 'hello PC');
  assert.equal((await post('/api/text', cookie, { from: 'phone1', to: 'tv1', text: 'https://youtu.be/x' })).status, 200);
  const tvText = await tv.next('text');
  assert.equal(tvText.text, 'https://youtu.be/x');
  assert.equal(tvText.from.name, 'Riya iPhone');
  console.log('ok  text from a phone reaches the PC and the TV');

  // 4. Phone -> TV relay
  const photo = crypto.randomBytes(300000);
  r = await post('/api/batch', cookie, { from: 'phone1', to: 'tv1', files: [{ name: 'photo.jpg', size: photo.length }] });
  const { id: b2 } = await r.json();
  await post(`/api/upload?batch=${b2}&i=0`, cookie, photo, true);
  const offer = await tv.next('offer');
  assert.equal(offer.from.name, 'Riya iPhone');
  const got = Buffer.from(await (await fetch(base + offer.files[0].url, { headers: { cookie } })).arrayBuffer());
  assert.equal(sha(got), sha(photo));
  assert.ok(!fs.existsSync(path.join(saveDir, 'photo.jpg')), 'relayed files must not land in the PC inbox');
  console.log('ok  phone -> TV relay (hash match, not saved on PC)');

  // 5. PC -> TV with range request (video seeking)
  const vid = path.join(root, 'movie.mp4');
  fs.writeFileSync(vid, crypto.randomBytes(1024 * 1024));
  web.offer('tv1', [{ abs: vid, name: 'movie.mp4', size: 1024 * 1024 }]);
  const o2 = await tv.next('offer');
  assert.equal(o2.files[0].type, 'video/mp4');
  r = await fetch(base + o2.files[0].url + '?view', { headers: { cookie, range: 'bytes=1000-1999' } });
  assert.equal(r.status, 206);
  assert.equal((await r.arrayBuffer()).byteLength, 1000);
  console.log('ok  PC -> TV video with range requests');
  // 5a. PC -> iPhone: proper download headers, every file's SHA-256, and "all as one ZIP" (Safari saves one
  //     download per tap, so several files come as a single .zip that the Files app opens).
  {
    const pics = [['Holi 2026/रंग.jpg', crypto.randomBytes(300 * 1024 + 5)], ['Holi 2026/group.mp4', crypto.randomBytes(700 * 1024)]];
    const list = pics.map(([name, buf]) => { const abs = path.join(root, path.basename(name)); fs.writeFileSync(abs, buf); return { abs, name: name.split('/').join(path.sep), size: buf.length }; });
    web.offer('phone1', list);
    const o = await phone.next('offer');
    const ready = await phone.next('offer-ready');
    assert.equal(ready.id, o.id);
    assert.deepEqual(ready.sha256, pics.map(([, b]) => sha(b)));
    let r = await fetch(base + o.files[0].url, { headers: { cookie } });
    const cd = r.headers.get('content-disposition');
    assert.match(cd, /^attachment; filename="_+\.jpg"; filename\*=UTF-8''/);
    assert.ok(cd.includes(encodeURIComponent('रंग.jpg')));
    assert.equal(r.headers.get('x-dw-sha256'), sha(pics[0][1]));
    assert.equal(sha(Buffer.from(await r.arrayBuffer())), sha(pics[0][1]));
    // Resume a broken download with a range.
    r = await fetch(base + o.files[1].url, { headers: { cookie, range: 'bytes=500000-' } });
    assert.equal(r.status, 206);
    assert.equal(Buffer.compare(Buffer.from(await r.arrayBuffer()), pics[1][1].subarray(500000)), 0);
    // The app asks for the fast port and fetches the rest of the file there; only files are served on it, only to a paired phone.
    assert.equal((await fetch(base + '/api/lane')).status, 401);
    const { lane } = await (await fetch(base + '/api/lane', { headers: { cookie } })).json();
    assert.ok(lane >= 28000 && lane < 47000, `lane ${lane}`);
    const laneBase = `http://127.0.0.1:${lane}`;
    r = await fetch(laneBase + o.files[1].url, { headers: { cookie, range: 'bytes=500000-' } });
    assert.equal(r.status, 206);
    assert.equal(Buffer.compare(Buffer.from(await r.arrayBuffer()), pics[1][1].subarray(500000)), 0);
    assert.equal((await fetch(laneBase + o.files[1].url)).status, 401);
    assert.equal((await fetch(laneBase + '/api/hello')).status, 404);
    console.log('ok  PC -> app: files over the fast port, only to a paired phone');
    // The ZIP: a valid archive holding both files byte for byte.
    r = await fetch(base + ready.zip, { headers: { cookie } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-disposition'), /Holi%202026\.zip/);
    const zip = Buffer.from(await r.arrayBuffer());
    assert.equal(zip.length, Number(r.headers.get('content-length')));
    let p = 0;
    for (const [name, buf] of pics) {
      assert.equal(zip.readUInt32LE(p), 0x04034b50);
      const n = zip.readUInt16LE(p + 26);
      assert.equal(zip.subarray(p + 30, p + 30 + n).toString('utf8'), name);
      assert.equal(zip.readUInt32LE(p + 14), require('node:zlib').crc32(buf));
      assert.equal(Buffer.compare(zip.subarray(p + 30 + n, p + 30 + n + buf.length), buf), 0);
      p += 30 + n + buf.length;
    }
    assert.equal(zip.readUInt32LE(zip.length - 22), 0x06054b50);
    assert.equal(zip.readUInt16LE(zip.length - 12), 2);
    console.log('ok  PC -> iPhone: download headers, SHA-256 per file, resumable range, all files as one ZIP');
  }


  // 6. Cancel an offer
  const sid = web.offer('phone1', [{ abs: vid, name: 'movie.mp4', size: 1024 * 1024 }]);
  const o3 = await phone.next('offer');
  // Loading a list thumbnail must not count as receiving the file.
  await (await fetch(base + o3.files[0].url + '?thumb', { headers: { cookie } })).arrayBuffer();
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(pcEvents.filter((t) => t.id === sid).at(-1).status, 'waiting');
  console.log('ok  thumbnail preview does not mark the file as delivered');
  web.cancel(sid);
  assert.equal((await phone.next('offer-closed')).id, sid);
  assert.equal((await fetch(`${base}/dl/${sid}/0/movie.mp4`, { headers: { cookie } })).status, 404);
  console.log('ok  cancelled offer is withdrawn');

  // 6b. PC-to-PC "Play now": token link works without the PIN, supports seeking, bad tokens 404
  const { token, port } = web.addStreamLink([{ abs: vid, name: 'movie.mp4' }]);
  assert.equal(port, PORT);
  r = await fetch(`${base}/s/${token}/0/movie.mp4`, { headers: { range: 'bytes=0-99' } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-type'), 'video/mp4');
  assert.equal((await r.arrayBuffer()).byteLength, 100);
  assert.equal((await fetch(`${base}/s/${'0'.repeat(32)}/0/x.mp4`)).status, 404);
  assert.equal((await fetch(`${base}/s/${token}/5/x.mp4`)).status, 404);
  console.log('ok  "Play now" stream link: no PIN needed, range requests, unknown tokens rejected');

  // 7. Path traversal is blocked
  r = await post('/api/batch', cookie, { from: 'phone1', to: 'PC', files: [{ name: '../../evil.txt', size: 4 }] });
  const { id: b3 } = await r.json();
  await post(`/api/upload?batch=${b3}&i=0`, cookie, Buffer.from('evil'), true);
  assert.ok(fs.existsSync(path.join(saveDir, 'evil.txt')) && !fs.existsSync(path.join(root, 'evil.txt')));
  console.log('ok  "../" in file names stays inside the receive folder');

  phone.close(); tv.close();
  await web.stop();

  // 8. HTTPS for the Android app: /api/hello advertises the port + certificate fingerprint, the
  //    HTTPS server presents exactly that certificate, and login + an authed call work over it.
  const tlsCert = makeCert();
  const sweb = new WebShare({
    me: () => ({ id: 'PC', name: 'Test PC' }), saveDir: () => saveDir, pin: () => '123456',
    webRoot: path.join(__dirname, '..', 'electron', 'web'), port: PORT + 10, tls: tlsCert,
  });
  await sweb.start();
  const h = await (await fetch(`http://127.0.0.1:${PORT + 10}/api/hello`)).json();
  assert.deepEqual(h.tls, { port: PORT + 11, fp: fingerprint(tlsCert.cert) });
  assert.equal(h.secure, false);
  const httpsReq = (p, { method = 'GET', headers = {}, body } = {}) => new Promise((resolve, reject) => {
    const q = https.request({ host: '127.0.0.1', port: PORT + 11, path: p, method, headers, rejectUnauthorized: false, agent: false }, (res) => {
      const fp = res.socket.getPeerX509Certificate().fingerprint256.replace(/:/g, '').toLowerCase(), cipher = res.socket.getCipher().name;
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, fp, json: JSON.parse(d || '{}'), cipher }));
    });
    q.on('error', reject); q.end(body);
  });
  const sh = await httpsReq('/api/hello');
  assert.equal(sh.fp, h.tls.fp);
  assert.equal(sh.json.secure, true);
  const tlsLogin = await httpsReq('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: '123456' }) });
  assert.equal(tlsLogin.status, 200);
  assert.equal((await httpsReq('/api/hello', { headers: { 'X-DropWave-Key': tlsLogin.json.key } })).json.authed, true);
  console.log(`ok  HTTPS for the app: pinned certificate, PIN login over TLS (${sh.cipher})`);
  await sweb.stop();

  // Phone on PC: the app reports to the PC, the PC sends commands back, and the touchpad
  // goes through the PC's permission. Only a device with a live connection can do either.
  {
    const pweb = new WebShare({
      me: () => ({ id: 'PC', name: 'Test PC' }), saveDir: () => saveDir, pin: () => '123456',
      webRoot: path.join(__dirname, '..', 'electron', 'web'), port: PORT + 20,
      remote: async (from, ev) => (from.id === 'phoneP' ? { ok: true, got: ev } : { ok: false, ask: true }),
    });
    await pweb.start();
    const pbase = `http://127.0.0.1:${PORT + 20}`;
    const pkey = (await (await fetch(`${pbase}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: '123456' }) })).json()).key;
    const ppost = (p, body) => fetch(pbase + p, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DropWave-Key': pkey }, body: JSON.stringify(body) });
    const got = [];
    pweb.on('phone', (m) => got.push(m));
    // Not connected yet: refused.
    assert.equal((await ppost('/api/phone', { from: 'phoneP', type: 'status', data: { battery: 80 } })).status, 400);
    const ctrl = new AbortController();
    const stream = await fetch(`${pbase}/api/events?id=phoneP&name=Pixel&key=${pkey}`, { signal: ctrl.signal });
    const reader = stream.body.getReader();
    const dec = new TextDecoder();
    let sbuf = '';
    const until = async (re) => { while (!re.test(sbuf)) { const { value } = await reader.read(); sbuf += dec.decode(value); } };
    await until(/event: hello/);
    assert.equal((await ppost('/api/phone', { from: 'phoneP', type: 'status', data: { battery: 80 } })).status, 200);
    assert.deepEqual(got[0], { from: { id: 'phoneP', name: 'Pixel', kind: 'phone' }, type: 'status', data: { battery: 80 } });
    assert.equal(pweb.sendPhone('phoneP', { type: 'ring', on: true }), true);
    await until(/event: phone\ndata: \{"type":"ring","on":true,"cid":"[0-9a-f]{12}"\}/); // with an id: the page or the native link takes it
    assert.equal(pweb.sendPhone('nobody', { type: 'ring' }), false);
    const rr = await ppost('/api/remote', { from: 'phoneP', ev: { t: 'click', b: 'l' } });
    assert.deepEqual(await rr.json(), { ok: true, got: { t: 'click', b: 'l' } });
    assert.equal((await ppost('/api/remote', { from: 'other', ev: { t: 'click' } })).status, 400);
    // Photos the PC asked for: saved without a prompt, once per requested file, only from that phone.
    const photoDir = path.join(root, 'phone-photos');
    const gotFiles = [];
    pweb.allowPhotoUpload('tok1', { clientId: 'phoneP', dir: photoDir, count: 1, onFile: (f) => gotFiles.push(f) });
    const up = (from, token) => fetch(`${pbase}/api/photo-upload?token=${token}&from=${from}&id=i7&name=${encodeURIComponent('../IMG_1.jpg')}&mtime=1700000000000`,
      { method: 'POST', headers: { 'X-DropWave-Key': pkey }, body: Buffer.from('jpegbytes') });
    assert.equal((await up('other', 'tok1')).status, 403);
    assert.equal((await up('phoneP', 'tok1')).status, 200);
    assert.equal(fs.readFileSync(path.join(photoDir, 'IMG_1.jpg'), 'utf8'), 'jpegbytes');
    assert.equal(fs.statSync(path.join(photoDir, 'IMG_1.jpg')).mtimeMs, 1700000000000);
    assert.equal(gotFiles[0].id, 'i7');
    assert.equal((await up('phoneP', 'tok1')).status, 403); // used up
    // Screen mirroring: a frame arrives on the PC, and taps reach the phone's native input stream.
    const frames = [];
    pweb.allowMirror('mtok', { clientId: 'phoneP', onFrame: (type, pts, data) => frames.push({ type, pts, data: data.toString() }) });
    assert.equal((await fetch(`${pbase}/api/mirror-input?token=mtok&from=phoneP`, { headers: { 'X-DropWave-Key': pkey } })).status, 403); // no stream yet
    const head = Buffer.alloc(13); head.writeUInt32BE(3, 0); head.writeUInt8(2, 4); head.writeBigUInt64BE(42n, 5);
    const mirrorReq = http.request(`${pbase}/api/mirror?token=mtok&from=phoneP`, { method: 'POST', headers: { 'X-DropWave-Key': pkey } });
    mirrorReq.on('error', () => {}); // destroyed on purpose at the end
    mirrorReq.write(Buffer.concat([head, Buffer.from('abc')]));
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual(frames, [{ type: 2, pts: 42, data: 'abc' }]);
    const inCtrl = new AbortController();
    const inRes = await fetch(`${pbase}/api/mirror-input?token=mtok&from=phoneP`, { headers: { 'X-DropWave-Key': pkey }, signal: inCtrl.signal });
    assert.equal(inRes.status, 200);
    const inReader = inRes.body.getReader();
    let inBuf = '';
    const inUntil = async (s) => { while (!inBuf.includes(s)) inBuf += dec.decode((await inReader.read()).value); };
    await inUntil('hello');
    assert.equal(pweb.mirrorSend('phoneP', { t: 'tap', x: 0.5, y: 0.5 }), true);
    await inUntil('"t":"tap"');
    assert.equal((await fetch(`${pbase}/api/mirror-input?token=wrong&from=phoneP`, { headers: { 'X-DropWave-Key': pkey } })).status, 403);
    inCtrl.abort();
    mirrorReq.destroy();
    ctrl.abort();
    await pweb.stop();
    console.log('ok  phone on PC: status in, commands out, touchpad only for a connected device');
  }

  // Drop sessions: print (name required, own folder per send) and collect (wedding photos: name optional,
  // one folder per guest, skip what a guest already sent, resume after a dropped connection, cover picture).
  {
    const dport = PORT + 30, dbase = `http://127.0.0.1:${dport}`;
    const evDir = path.join(root, 'Riya-Aman');
    const cover = path.join(root, 'cover.jpg');
    fs.writeFileSync(cover, Buffer.from('coverbytes'));
    const seen = new Set(), hashes = new Set(), prepared = [], drops = [], progress = [];
    const dweb = new WebShare({
      me: () => ({ id: 'PC', name: 'Test PC' }), saveDir: () => saveDir, pin: () => '123456',
      webRoot: path.join(__dirname, '..', 'electron', 'web'), port: dport,
      dropPrepare: async (token, o) => {
        prepared.push(o);
        if (o.total > 1e12) throw Object.assign(new Error('The host’s PC is full'), { status: 507 });
        return { dir: path.join(evDir, o.guest || 'Guest 1'), skip: o.files.map((f, k) => (seen.has(`${o.cid}|${f.name}|${f.size}|${f.lm}`) ? k : -1)).filter((k) => k >= 0) };
      },
      dropFile: async (token, f) => { const dup = hashes.has(f.hash); hashes.add(f.hash); seen.add(`${f.cid}|${f.name}|${f.size}|${f.lm}`); return { dup }; },
    });
    dweb.on('drop', (e) => drops.push(e));
    dweb.on('drop-progress', (e) => progress.push(e));
    await dweb.start();
    const dpost = (p, body, raw) => fetch(dbase + p, { method: 'POST', headers: raw ? {} : { 'Content-Type': 'application/json' }, body: raw ? body : JSON.stringify(body) });

    // print
    const pr = dweb.openDrop({ kind: 'print', name: 'Sharma Xerox' });
    assert.equal((await dpost(`/api/drop/${pr.token}/start`, { guest: '', files: [{ name: 'a.pdf', size: 3 }] })).status, 400);
    assert.equal((await dpost(`/api/drop/${pr.token}/start`, { guest: 'Ravi', files: [{ name: 'a.exe', size: 3 }] })).status, 400);
    const ps = await (await dpost(`/api/drop/${pr.token}/start`, { guest: 'Ravi', files: [{ name: 'a.pdf', size: 3 }] })).json();
    assert.equal((await dpost(`/api/drop/${pr.token}/upload?batch=${ps.id}&i=0`, Buffer.from('pdf'), true)).status, 200);
    assert.equal(drops.at(-1).job.guest, 'Ravi');
    assert.match(await (await fetch(`${dbase}/d/${pr.token}`)).text(), /Send files/);
    console.log('ok  print drop: name required, PDFs and photos only, job arrives');

    // collect
    const col = dweb.openDrop({ kind: 'collect', name: 'Riya & Aman', dir: evDir, meta: { date: '12 Dec', cover } });
    assert.match(await (await fetch(`${dbase}/d/${col.token}`)).text(), /Share your photos/);
    const info = await (await fetch(`${dbase}/api/drop/${col.token}/info`)).json();
    assert.equal(info.kind, 'collect'); assert.equal(info.cover, true); assert.equal(info.date, '12 Dec'); assert.equal(info.resume, true);
    assert.equal(await (await fetch(`${dbase}/api/drop/${col.token}/cover`)).text(), 'coverbytes');
    assert.equal((await fetch(`${dbase}/api/drop/${pr.token}/cover`)).status, 404);
    const cid = 'c'.repeat(24);
    const photo = crypto.randomBytes(2 * 1024 * 1024 + 7);
    const lm = 1700000000000;
    let st = await (await dpost(`/api/drop/${col.token}/start`, { guest: '', cid, files: [{ name: 'IMG_1.jpg', size: photo.length, lm }, { name: 'IMG_2.jpg', size: 5, lm }] })).json();
    assert.deepEqual(st.take, [0, 1]);
    // Wi-Fi drops halfway through the first file…
    await new Promise((resolve) => {
      const q = http.request(`${dbase}/api/drop/${col.token}/upload?batch=${st.id}&i=0`, { method: 'POST', headers: { 'Content-Length': photo.length } });
      q.on('error', () => resolve());
      q.write(photo.subarray(0, 1024 * 1024), () => setTimeout(() => { q.destroy(); resolve(); }, 200));
    });
    await new Promise((r) => setTimeout(r, 300));
    const s1 = await (await fetch(`${dbase}/api/drop/${col.token}/status?batch=${st.id}`)).json();
    assert.ok(s1.have[0] > 0 && s1.have[0] <= 1024 * 1024 && !s1.done[0], `kept part ${s1.have[0]}`);
    assert.equal((await dpost(`/api/drop/${col.token}/upload?batch=${st.id}&i=0&offset=5`, photo.subarray(5), true)).status, 409); // wrong place
    // …and carries on from where it stopped.
    assert.equal((await dpost(`/api/drop/${col.token}/upload?batch=${st.id}&i=0&offset=${s1.have[0]}`, photo.subarray(s1.have[0]), true)).status, 200);
    assert.equal((await dpost(`/api/drop/${col.token}/upload?batch=${st.id}&i=1`, Buffer.from('hello'), true)).status, 200);
    const g1 = path.join(evDir, 'Guest 1');
    assert.equal(sha(fs.readFileSync(path.join(g1, 'IMG_1.jpg'))), sha(photo));
    assert.equal(fs.statSync(path.join(g1, 'IMG_1.jpg')).mtimeMs, lm);
    assert.deepEqual(fs.readdirSync(g1).sort(), ['IMG_1.jpg', 'IMG_2.jpg']); // no .dwpart left
    assert.equal(drops.at(-1).job.files.length, 2);
    assert.ok(progress.some((p) => p.status === 'completed' && p.received === 2));
    console.log('ok  collect: name optional, upload resumes after a dropped connection, photo date kept');
    // Same files again from the same phone: skipped before sending.
    st = await (await dpost(`/api/drop/${col.token}/start`, { guest: '', cid, files: [{ name: 'IMG_1.jpg', size: photo.length, lm }, { name: 'IMG_2.jpg', size: 5, lm }] })).json();
    assert.equal(st.id, null); assert.equal(st.skipped, 2);
    // Same picture under another name from another guest: arrives, then is dropped as a duplicate.
    st = await (await dpost(`/api/drop/${col.token}/start`, { guest: 'Neha', cid: 'd'.repeat(24), files: [{ name: 'copy.jpg', size: 5, lm }] })).json();
    const dupR = await (await dpost(`/api/drop/${col.token}/upload?batch=${st.id}&i=0`, Buffer.from('hello'), true)).json();
    assert.equal(dupR.dup, true);
    assert.ok(!fs.existsSync(path.join(evDir, 'Neha', 'copy.jpg')));
    assert.equal(drops.at(-1).job.dups, 1);
    console.log('ok  collect: files a guest already sent are skipped, duplicate photos are not kept');
    // Nothing to read back: no listing, and a closed event's links stop at once.
    assert.equal((await fetch(`${dbase}/api/drop/${col.token}/inbox`)).status, 400);
    assert.equal((await fetch(`${dbase}/api/drop/${col.token}/status?batch=nope`)).status, 404);
    assert.equal((await dpost(`/api/drop/${col.token}/start`, { cid, files: [{ name: 'big.mp4', size: 5 * 1024 ** 4 }] })).status, 400);
    dweb.closeDrop(col.token);
    assert.equal((await fetch(`${dbase}/d/${col.token}`)).status, 404);
    assert.equal((await fetch(`${dbase}/api/drop/${col.token}/info`)).status, 404);
    console.log('ok  collect: nothing browsable, closed link stops working');
    await dweb.stop();
  }

  await fsp.rm(root, { recursive: true, force: true });
  console.log('\nAll web tests passed');
  process.exit(0);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
