// Home camera: the clip store on the PC (whole clips only, sent twice, oldest go first, never anything else), and its
// page in the real PC app with a made-up phone that sends real clips and a real live picture, in English and Hindi.
// Then the phone's own page. Needs a build (npx vite build).
//   node test/homecam.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), http = require('node:http'), crypto = require('node:crypto');
const { spawn } = require('node:child_process'), { Readable } = require('node:stream');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..'), FIX = path.join(__dirname, 'fixtures', 'homecam'), PORT = 47957;
const CLIP = fs.readFileSync(path.join(FIX, 'clip.mp4')), SHA = crypto.createHash('sha256').update(CLIP).digest('hex');

async function store() {
  const { HomeCam, dayOf, nameOf } = require('../electron/homecam.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dwcam-')), keep = { days: 7, gb: 50 }, H = new HomeCam({ root: () => root, keep: () => keep });
  const send = (buf, o, len = buf.length) => { const r = Readable.from([buf]); r.headers = { 'content-length': String(len) }; return H.receive(r, 'Old phone', { ms: 4000, sha: crypto.createHash('sha256').update(buf).digest('hex'), ...o }); };
  const day = 864e5, now = Date.now(), T = now - 2 * day, files = () => fs.readdirSync(root, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name);
  assert.deepEqual(await send(CLIP, { start: T }), { ok: true });
  assert.equal((await send(CLIP, { start: T })).again, true); assert.equal(files().length, 1); // our yes got lost, the phone sends it again
  assert.equal((await send(Buffer.from('other'), { start: T })).ok, true); assert.equal(files().length, 2); // the same second, another clip
  assert.equal((await send(CLIP, { start: T + 9000, sha: '0'.repeat(64) })).ok, false); assert.equal((await send(CLIP, { start: T + 9000 }, CLIP.length + 5)).ok, false);
  for (const bad of [{ start: 5 }, { start: NaN }, { start: T, ms: 0 }, { start: T, sha: '../x' }, { start: now + 9 * day }]) assert.equal((await send(CLIP, bad)).ok, false);
  assert.equal(files().length, 2, 'nothing half is left');
  const dir = path.join(root, 'Home camera', 'Old phone', dayOf(T)), mine = path.join(dir, 'my notes.mp4'); fs.writeFileSync(mine, 'keep me');
  assert.ok(H.own(path.join(dir, nameOf(T, 4000))) && !H.own(mine) && !H.own(path.join(root, 'x.mp4')) && !H.own(path.join(dir, '..', '..', '..', '..', 'a', dayOf(T), nameOf(T, 4000))));
  await assert.rejects(H.remove('..', dayOf(T))); await assert.rejects(H.remove('Old phone', '..'));
  await send(CLIP, { start: now - 6000 }); keep.days = 1; await H.prune(); await H.prune(); assert.deepEqual(files().sort(), [nameOf(now - 6000, 4000), 'my notes.mp4'].sort());
  keep.days = 0; for (let i = 1; i < 5; i++) await send(CLIP, { start: now - i * 60000 }); await H.prune(); await H.prune(); keep.gb = (CLIP.length * 2.5) / 1e9; await H.prune(); await H.prune();
  assert.deepEqual((await H.all()).map((c) => Math.round((now - c.start) / 1000)).sort((a, b) => a - b).map((s) => s > 30), [false, true], 'the two newest stay');
  keep.gb = 0; let left = 5e9 - CLIP.length; await H.prune(); H.o.free = () => left; await H.prune(); assert.equal((await H.all()).length, 1, 'the oldest goes when the drive is nearly full'); left = 5e8; assert.equal((await send(CLIP, { start: now })).full, true); H.o.free = null;
  await H.remove('Old phone', dayOf(now)); assert.ok(fs.existsSync(mine));
  fs.rmSync(root, { recursive: true, force: true });
  console.log('ok  clips: only whole ones, never twice, the oldest go first, other files stay');
}

if (!process.versions.electron) {
  store().then(() => {
    const profile = `homecam${process.pid}`, dir = path.join(process.env.APPDATA || os.tmpdir(), `dropwave-${profile}`), save = fs.mkdtempSync(path.join(os.tmpdir(), 'dwhomecam-'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ guideDone: true, newsSeen: require('../package.json').version, deviceName: 'Demo PC', saveDir: save, webEnabled: true, webPin: '123456', theme: 'dark' }));
    // The PC app and the phone's page at the same time.
    const run = (part, wait) => new Promise((done) => {
      const c = spawn(require('electron'), [__filename], { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, CAM_PART: part, CAM_SAVE: save, DROPWAVE_PROFILE: `${profile}${part}`, DROPWAVE_PORT: '47958', DROPWAVE_WEB_PORT: String(PORT) } });
      const t = setTimeout(() => { console.log(`${part || 'app'}: took too long`); c.kill(); }, wait); c.on('exit', (code) => { clearTimeout(t); done(code ?? 1); });
    });
    Promise.all([run('', 130000), run('phone', 120000)]).then((codes) => {
      for (const d of [dir, save, `${dir}phone`]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
      process.exit(codes.some(Boolean) ? 1 : 0);
    });
  }).catch((e) => { console.error(e); process.exit(1); });
  return;
}
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.on('browser-window-created', (_e, w) => { w.show = w.showInactive; w.focus = () => {}; w.on('show', () => w.setPosition(-9000, 60)); });
app.setName('dropwave'); app.setPath('userData', path.join(app.getPath('appData'), process.env.CAM_PART ? `dropwave-${process.env.DROPWAVE_PROFILE}` : 'dropwave'));
require('../electron/ghar.cjs').TvFinder.prototype.start = () => {}; // never a real TV at home
const PHONE = process.env.CAM_PART === 'phone'; // its page needs no PC app
if (!PHONE) require(path.join(ROOT, 'electron', 'main.cjs'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), bad = [];
const ok = (what, yes) => { if (yes) console.log(`ok  ${what}`); else { bad.push(what); console.log(`NO  ${what}`); } };
const end = (code) => { setTimeout(() => process.exit(code), 3000); app.exit(code); };

/** The live file as the phone would send it: setup, whole pictures, small pictures. */
function pieces() {
  const b = fs.readFileSync(path.join(FIX, 'live.h264')), at = []; for (let i = 0; i + 3 < b.length; i++) if (!b[i] && !b[i + 1] && b[i + 2] === 1) { at.push(i && !b[i - 1] ? i - 1 : i); i += 2; }
  const out = []; let conf = [];
  at.forEach((s, k) => { const n = b.subarray(s, at[k + 1] ?? b.length), t = n[n[2] === 1 ? 3 : 4] & 31; if (t === 7 || t === 8) conf.push(n); else if (t === 5 || t === 1) { if (conf.length) { out.push([1, Buffer.concat(conf)]); conf = []; } out.push([t === 5 ? 2 : 0, n]); } });
  return out;
}

const shot = async (n, w) => { if (!process.env.SHOT) return; await wait(450); await w.webContents.capturePage(); await wait(200); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
const english = (w, sel) => w.webContents.executeJavaScript(`(() => { const out = [], keep = /Demo PC|Wi-Fi|DropWave|PC|[KMG]B/g, w = document.createTreeWalker(document.querySelector('${sel}'), 4); while (w.nextNode()) if (!w.currentNode.parentElement.closest('[data-no-translate],script,style')) out.push(w.currentNode.data);
  document.querySelectorAll('${sel} [title],${sel} [aria-label]').forEach((e) => ['title', 'aria-label'].forEach((a) => out.push(e.getAttribute(a) || ''))); return [...new Set(out)].filter((t) => /[A-Za-z]{3}/.test(t.replace(keep, ''))); })()`);
const hindi = async (what, w, sel) => { await wait(400); const l = await english(w, sel); if (l.length) console.log('   ', l); ok(`Hindi: ${what}`, !l.length); };

async function phonePage() {
  // ---- the phone's page ----
  const ph = new BrowserWindow({ width: 400, height: 830, show: false, frame: false, webPreferences: { backgroundThrottling: false } });
  await ph.loadFile(path.join(__dirname, 'fixtures', 'homecam', 'phone.html')); const pj = (c) => ph.webContents.executeJavaScript(c), W = path.join(ROOT, 'electron', 'web');
  await pj(`window.calls = []; window.S = { on: false, problem: '', pc: 'Demo PC', view: 1 }; window.DW_PAGE = { pcName: () => 'Demo PC', toast: (m) => calls.push(m) }; const f = (n) => async (a) => { calls.push([n, a]); return S; }; window.Capacitor = { Plugins: { DropWave: { homecamState: f('state'), homecamStart: f('start'), homecamStop: f('stop') } } }; 0`);
  await pj(fs.readFileSync(path.join(W, 'homecam.js'), 'utf8') + ';0'); await pj('DWCamera.open().then(() => 0)');
  const pt = () => pj(`document.querySelector('.dwh').innerText`), pc = (s) => pj(`document.querySelector('.dwh ${s}').click()`);
  ok('phone: names the PC', (await pt()).includes('For Demo PC')); await shot('p1', ph);
  await pc('[data-k=front][data-v="1"]'); await pc('[data-a=start]'); ok('phone: starts with the choice', JSON.stringify(await pj(`calls.at(-1)`)) === JSON.stringify(['start', { mode: 'home', front: true, sound: true, follow: false }]));
  await pj(`DWCamera.state({ ...S, pc: '' }); 0`); await pj(`document.querySelector('.dwh [data-m=home]').click(); 0`); ok('phone: no PC, no home camera, a long video still', (await pt()).includes('Connect to your PC first') && await pj(`document.querySelector('.dwh .go').disabled`));
  await pj(`DWCamera.state({ ...S, on: true, mode: 'home', since: Date.now() - 3725000, waiting: 2, waitingBytes: 34e6 })`); ok('phone: running', /1:02:0\d/.test(await pt()) && (await pt()).includes('2 · 34 MB')); await shot('p2', ph);
  await pc('[data-a=stop]'); ok('phone: stop', (await pj('calls.at(-1)[0]')) === 'stop');
  await pj(`DWCamera.state({ ...S, problem: 'The battery is almost empty. Connect the charger and start it again.' })`); await pc('[data-m=video]'); ok('phone: a long video, and why it ended', (await pt()).includes('Start recording') && (await pt()).includes('almost empty')); await shot('p3', ph);
  await pj(`DWCamera.state({ ...S, closed: true, problem: 'The phone closed the camera by itself, mostly to save battery.' })`); ok('phone: closed by the battery saver: says so, with the setting', (await pt()).includes('Open the setting')); await shot('p5', ph);
  ok('phone: nothing sticks out', await pj(`document.documentElement.scrollWidth <= innerWidth`));
  await pj(`localStorage.setItem('dw_lang', 'hi'); 0`); await pj(fs.readFileSync(path.join(W, 'translate.js'), 'utf8') + ';0'); await pj(`window.DWTranslate?.set?.('hi'); 0`); await hindi('phone, long video', ph, '.dwh'); await pc('[data-m=home]'); await hindi('phone, room', ph, '.dwh'); await shot('p4', ph);
  await pj(`DWCamera.state({ ...S, on: true, mode: 'home', since: Date.now(), waiting: 0 })`); await hindi('phone, running', ph, '.dwh');
}

app.whenReady().then(async () => {
  if (PHONE) { await phonePage(); console.log(bad.length ? `\n${bad.length} FAILED` : '\nThe phone page is fine'); return end(bad.length ? 1 : 0); }
  let win;
  for (let i = 0; i < 300 && !win; i++) { await wait(200); win = BrowserWindow.getAllWindows().find((w) => /dist.index\.html$/.test(w.webContents.getURL())); }
  const js = (c) => win.webContents.executeJavaScript(c);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Autofill|ERR_/.test(e.message)) { bad.push(e.message.slice(0, 300)); console.log('page error:', e.message.slice(0, 300)); } });
  for (let i = 0; i < 100 && !(await js(`!!document.querySelector('main')`).catch(() => false)); i++) await wait(150);
  const until = async (f, ms = 9000) => { const t = Date.now(); for (;;) { const v = await f(); if (v || Date.now() - t > ms) return v; await wait(150); } };
  const has = (t) => until(() => js(`document.querySelector('.hc')?.innerText.includes(${JSON.stringify(t)}) || false`), 5000);
  const click = async (sel) => { const y = await js(`(() => { const b = [...document.querySelectorAll('.hc button')].find((b) => b.innerText.trim() === ${JSON.stringify(sel)} || b.getAttribute('aria-label') === ${JSON.stringify(sel)}); b?.click(); return !!b; })()`); if (!y) ok(`button ${sel}`, false); await wait(400); };
  win.setSize(1280, 860); win.webContents.send('open-view', 'homecam');

  ok('no phone: says what to do', await has('Your old phone, now a camera at home') && await has('No phone is connected right now')); await shot('1-none', win);

  // ---- the made-up phone ----
  const base = `http://127.0.0.1:${PORT}`, asked = [];
  const login = await until(() => fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pin":"123456"}' }).then((r) => r.json()).catch(() => null), 15000), H = { 'X-DropWave-Key': login.key, 'Content-Type': 'application/json' };
  const cam = { on: false, mode: 'home', since: 0, front: false, sound: true, torch: false, live: false, problem: '', heat: 0, waiting: 0, waitingBytes: 0, view: 1, follow: false, bright: 0, spin: 0, hold: false };
  const aim = { z: 1, x: 0.5, y: 0.5, people: [] }; let say = () => {};
  const tell = (type, data) => fetch(`${base}/api/phone`, { method: 'POST', headers: H, body: JSON.stringify({ from: 'cam1', type, data }) }).then((r) => r.status);
  let picture = null;
  const live = (token) => { // turned by 90 degrees, as from a phone that stands upright
    const list = pieces(), r = http.request(`${base}/api/mirror?token=${token}&from=cam1`, { method: 'POST', headers: { 'X-DropWave-Key': login.key } }); r.on('error', () => {}); picture = r;
    const put = (t, d, pts = 0) => { const h = Buffer.alloc(13); h.writeUInt32BE(d.length); h[4] = t; h.writeBigUInt64BE(BigInt(pts), 5); r.write(Buffer.concat([h, d])); }, size = Buffer.alloc(12); size.writeUInt32BE(320); size.writeUInt32BE(180, 4); size.writeUInt32BE(90, 8); put(3, size); put(5, Buffer.from([0x12, 0x08]));
    say = () => put(7, Buffer.from(JSON.stringify({ ...aim, follow: cam.follow }))); say();
    let i = 0; const t = setInterval(() => { if (r.destroyed) return clearInterval(t); const [k, d] = list[i++ % list.length]; put(k, d, i * 66000); }, 50); r.on('close', () => clearInterval(t));
  };
  http.get(`${base}/api/events?id=cam1&name=${encodeURIComponent('Old phone')}`, { headers: { 'X-DropWave-Key': login.key } }, (r) => { let b = ''; r.on('data', (d) => {
    b += d; let k; while ((k = b.indexOf('\n\n')) >= 0) { const m = b.slice(0, k); b = b.slice(k + 2); if (!/event: ?phone/.test(m)) continue; const c = JSON.parse(m.match(/data: ?(.*)/)[1]); if (c.type !== 'homecam') continue; asked.push(c);
      if (c.do === 'state') tell('homecam', cam); if (c.do === 'live') live(c.token); if (c.do === 'unwatch') picture?.destroy(); if (c.do === 'set') { for (const k of ['front', 'torch', 'follow', 'bright', 'spin', 'hold']) if (c[k] !== undefined) cam[k] = c[k]; if (c.z) { cam.follow = false; Object.assign(aim, { z: c.z, x: c.x, y: c.y }); } say(); tell('homecam', cam); } if (c.do === 'stop') { cam.on = false; tell('homecam', cam); } } }); });
  await until(async () => (await tell('status', { app: 'android', battery: 82, charging: true, model: 'Old phone' })) === 200);
  ok('a phone that is there can be started from here', await has('Old phone') && await has('Ready')); await shot('2-ready', win);
  await click('Start'); await until(() => asked.some((c) => c.do === 'start')); ok('Start asks the phone', asked.some((c) => c.do === 'start'));
  await tell('homecam', { ...cam, asked: 'notified' }); ok('says to tap the notification', await has('Tap the notification on the phone'));
  const clip = (start, id = 'cam1', sha = SHA) => fetch(`${base}/api/homecam?from=${id}&start=${start}&ms=4000&sha=${sha}`, { method: 'POST', headers: { 'X-DropWave-Key': login.key }, body: CLIP }).then(async (r) => [r.status, await r.json()]);
  await js(`window.dropwave.homecamAllow('cam1', false)`); cam.on = true; cam.since = Date.now() - 5400e3; await tell('homecam', cam);
  ok('a camera without a yes keeps nothing here', (await clip(Date.now() - 1e6))[0] === 403 && await has('Recordings of this camera are not kept on this PC.'));
  const wanted = () => fetch(`${base}/api/homecam?ask=1&from=cam1`, { method: 'POST', headers: { 'X-DropWave-Key': login.key } }).then((r) => r.status); ok('the phone can ask first', (await wanted()) === 403);
  await click('Keep them'); ok('and hears the yes', (await wanted()) === 200); ok('someone else cannot send clips', (await clip(Date.now() - 1e6, 'nobody'))[0] === 403);
  const noon = new Date(); noon.setHours(0, 0, 0, 0); const t0 = noon.getTime() - 864e5; // yesterday, so that no time is in the future
  for (const m of [510, 510.1, 510.2, 780, 1200]) ok(`clip at ${m} min kept`, (await clip(Math.round(t0 + m * 60000)))[0] === 200);
  ok('a broken clip is refused', (await clip(t0 + 900 * 60000, 'cam1', 'f'.repeat(64)))[0] === 403);
  ok('the day and its recordings show', await has('Yesterday') && await until(() => js(`document.querySelectorAll('.hc-track i').length === 3`))); await shot('3-day', win);

  await js(`(() => { const V = window.VideoDecoder; window.__decs = []; window.VideoDecoder = class extends V { constructor(i) { super(i); window.__decs.push([this, i]); } configure(c) { window.__how = c.hardwareAcceleration; super.configure(c); } }; })()`);
  await click('Watch live');
  ok('the live picture comes, upright', await until(() => js(`(() => { const c = document.querySelector('canvas.hc-pic'); if (!c || c.width !== 180 || c.height !== 320) return false; const d = c.getContext('2d').getImageData(0, 0, 180, 320).data; let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n > 30; })()`)));
  if (bad.length) console.log('   decoders:', await js(`JSON.stringify(window.__decs.map(([d, i]) => [d.state, d.decodeQueueSize]))`), 'way:', await js('window.__how'), 'page:', await js(`document.querySelector('.hc-stage')?.innerText.slice(0, 120)`));
  ok('one decoder is enough', await js('window.__decs.length') <= 2);
  ok('marked as live', await has('Live')); await shot('4-live', win);
  const lives = () => asked.filter((c) => c.do === 'live').length, n0 = lives(); picture.destroy(); ok('the Wi-Fi hiccups: live comes back by itself', await until(() => lives() > n0) && await until(() => js(`!!document.querySelector('.hc-tag') && document.querySelector('canvas.hc-pic')?.width === 180`)));
  // The decoder breaks (as when the graphics card restarts): the picture goes on with a new one.
  await js(`(() => { const [d, init] = window.__decs.at(-1); window.__n = window.__decs.length; if (d.state !== 'closed') d.close(); init.error(new DOMException('broken', 'EncodingError')); })()`);
  ok('a broken decoder is replaced', await until(() => js(`window.__decs.length > window.__n && window.__how === 'prefer-software'`)));
  await js(`(() => { const c = document.querySelector('canvas.hc-pic'), g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); })()`); ok('and the picture moves again', await until(() => js(`(() => { const d = document.querySelector('canvas.hc-pic').getContext('2d').getImageData(0, 0, 180, 320).data; let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n > 30; })()`)));
  await click('Light'); await until(() => cam.torch); ok('the light goes on', cam.torch && await until(() => js(`document.querySelector('[aria-label=Light]')?.getAttribute('aria-pressed') === 'true'`)));
  // Zoom to the pointer, look around, follow, light, views, a photo.
  const mouse = (type, fx, fy, more = {}) => js(`(() => { const a = document.querySelector('.hc-aim'), r = a.getBoundingClientRect(), k = Math.min(r.width / 180, r.height / 320), w = 180 * k, h = 320 * k; a.setPointerCapture = () => {}; a.dispatchEvent(new ${type === 'wheel' ? 'WheelEvent' : type.startsWith('pointer') ? 'PointerEvent' : 'MouseEvent'}('${type}', { bubbles: true, cancelable: true, pointerId: 1, clientX: r.left + (r.width - w) / 2 + w * ${fx}, clientY: r.top + (r.height - h) / 2 + h * ${fy}, ...${JSON.stringify(more)} })); })()`);
  await mouse('dblclick', 0.5, 0.25); ok('a double click zooms in there', await until(() => Math.abs(aim.z - 2.5) < 0.01 && Math.abs(aim.x - 0.5) < 0.01 && Math.abs(aim.y - 0.35) < 0.01));
  for (let i = 0; i < 3; i++) await mouse('wheel', 0.5, 0.5, { deltaY: -100 }); ok('the wheel zooms further', await until(() => aim.z > 4 && aim.z < 5.5));
  const x0 = aim.x; await mouse('pointerdown', 0.5, 0.5); await mouse('pointermove', 0.2, 0.5); await mouse('pointerup', 0.2, 0.5); ok('dragging looks around', await until(() => aim.x > x0 + 0.04)); await shot('4b-zoom', win);
  ok('a small map shows where', await js(`!!document.querySelector('.hc-map i')`));
  await click('Save this view'); await js(`(() => { const i = document.querySelector('.hc-name'); i.value = 'Door'; i.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); })()`); await wait(300); ok('a view can be saved', await js(`document.querySelector('.hc-view')?.innerText.trim() === 'Door'`));
  const saved = { ...aim }; await click('Whole room'); ok('back to the whole room', await until(() => aim.z === 1)); await wait(1000); await click('Door'); ok('and to the saved view', await until(() => Math.abs(aim.z - saved.z) < 0.01 && Math.abs(aim.x - saved.x) < 0.01));
  await click('Follow people'); await until(() => cam.follow); ok('says that it looks for people', await until(() => js(`document.querySelector('.hc-follow').innerText === 'Looking for people'`))); Object.assign(aim, { z: 2, x: 0.6, y: 0.5, people: [[0.5, 0.3, 0.7, 0.7]] }); say(); ok('and shows who it follows', await until(() => js(`document.querySelector('.hc-follow').innerText === 'Following' && document.querySelectorAll('.hc-map u').length === 1`))); await shot('4c-follow', win);
  await click('Zoom out'); ok('zooming by hand ends the following', await until(() => !cam.follow)); aim.people = [];
  await js(`(() => { const i = document.querySelector('[aria-label=Brightness]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '50'); i.dispatchEvent(new Event('input', { bubbles: true })); })()`); ok('brightness', await until(() => cam.bright === 0.5));
  await click('Turn picture'); ok('turned', await until(() => cam.spin === 90)); await click('Record this view'); ok('this view for the recordings', await until(() => cam.hold));
  await click('Take a photo'); ok('a photo is saved', await until(() => fs.readdirSync(process.env.CAM_SAVE, { recursive: true }).some((f) => /Photos.*\.jpg$/.test(f))));
  await click('Listen'); ok('sound can be turned on', await js(`!!document.querySelector('[aria-label=Mute]')`));
  await click('Stop watching'); ok('stops sending when nobody watches', await until(() => asked.some((c) => c.do === 'unwatch') && picture.destroyed));

  await js(`(() => { const t = document.querySelector('.hc-track'), r = t.getBoundingClientRect(); t.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: r.left + r.width * 790 / 1440, clientY: r.top + 9 })); })()`);
  ok('a click on the day plays the nearest recording', await until(() => js(`(() => { const v = document.querySelector('video.hc-pic'); return !!v && v.videoWidth === 320 && v.currentTime > 0.3 && /13-00-00/.test(decodeURIComponent(v.src)); })()`))); await shot('5-play', win);
  await click('Earlier recording'); ok('earlier', await until(() => js(`/08-30-12/.test(decodeURIComponent(document.querySelector('video.hc-pic')?.src || ''))`)));
  ok('the next one follows by itself', await until(() => js(`/13-00-00/.test(decodeURIComponent(document.querySelector('video.hc-pic')?.src || ''))`), 12000));
  ok('files outside are not served', await js(`fetch('dwfile://file/' + encodeURIComponent(${JSON.stringify(path.join(ROOT, 'package.json'))})).then((r) => r.status === 403, () => true)`));

  cam.problem = 'Another app is using the camera. It comes back by itself.'; cam.waiting = 3; cam.waitingBytes = 51e6; await tell('homecam', cam); ok('a problem on the phone shows here', await has('Another app is using the camera') && await has('Waiting on the phone'));
  for (const [w, h] of [[980, 700], [1500, 950]]) { win.setSize(w, h); await wait(400); ok(`fits ${w} × ${h}`, await js(`(() => { const s = document.querySelector('.hc').parentElement; return s.scrollWidth <= s.clientWidth && [...document.querySelectorAll('.hc button')].every((b) => b.closest('.hc-days') || b.getBoundingClientRect().right <= innerWidth); })()`)); if (w === 980) await shot('6-narrow', win); }
  win.setSize(1280, 860);
  await js(`window.dropwave.updateSettings({ language: 'hi', theme: 'light' })`); await wait(500); await hindi('a camera with recordings', win, '.hc'); await shot('7-hindi', win);
  await click('लाइव पर लौटें'); await until(() => js(`!!document.querySelector('.hc-ctl')`)); await hindi('live', win, '.hc');
  await js(`window.dropwave.updateSettings({ language: 'en' })`); await wait(400);
  await click('Stop watching'); await click('Delete this day'); await shot('8-delete', win); await click('Delete'); ok('a day can be deleted', await until(() => !fs.readdirSync(process.env.CAM_SAVE, { recursive: true }).some((f) => /\.mp4$/.test(f))));
  cam.problem = ''; await tell('homecam', cam); await click('Stop the camera'); ok('stopped from here', await until(() => asked.some((c) => c.do === 'stop')));
  await js(`window.dropwave.updateSettings({ language: 'hi' })`); await hindi('no camera', win, '.hc');

  console.log(bad.length ? `\n${bad.length} FAILED` : '\nAll home camera tests passed'); end(bad.length ? 1 : 0);
}).catch((e) => { console.error(e); end(1); });
