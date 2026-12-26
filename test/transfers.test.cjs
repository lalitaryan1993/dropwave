// The app's screen without a PC: what was sent and received is there, and saved files open. No phone, no PC.
//   node test/transfers.test.cjs      (SHOT=folder saves pictures; LANG_HI=1 for Hindi)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), assert = require('node:assert/strict');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  process.exit(require('node:child_process').spawnSync(require('electron'), [__filename], { stdio: 'inherit', env, timeout: 60000 }).status ?? 1);
}
const { app, BrowserWindow } = require('electron'), http = require('node:http'), WWW = path.join(__dirname, '..', 'mobile', 'www'), HI = !!process.env.LANG_HI;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'dwxf-'))); app.on('window-all-closed', () => {});
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png' };
const STUB = `<script>(() => {
  const now = Date.now(), calls = window.__calls = [], on = {};
  const files = [{ uri: 'content://media/external/images/media/7', name: 'Beach.png', folder: 'Pictures/DropWave', size: 2400000, type: 'image/png', at: now - 6e5 }, { uri: 'content://media/external/downloads/9', name: 'Bill.pdf', folder: 'Download/DropWave', size: 88000, type: 'application/pdf', at: now - 9e5 }, { uri: 'content://media/external/video/media/4', name: 'Dance.mp4', folder: 'Movies/DropWave', size: 9000000, type: 'video/mp4', at: now - 99e5 }];
  const plain = { listSaved: () => ({ files }), isTv: () => ({ tv: false }), deleteSaved: (a) => { files.splice(files.findIndex((f) => f.uri === a.uri), 1); }, fileThumb: () => { const c = document.createElement('canvas'); c.width = 40; c.height = 160; c.getContext('2d').fillRect(0, 0, 40, 160); return { data: c.toDataURL('image/jpeg').split(',')[1] }; } };
  const DW = new Proxy({}, { get: (_, n) => n === 'addListener' ? (e, f) => { on[e] = f; return { remove() {} }; } : async (a) => { calls.push([n, a]); return plain[n]?.(a) ?? {}; } });
  window.Capacitor = { Plugins: { DropWave: DW, App: { addListener: (e, f) => { on[e] = f; }, getInfo: async () => ({ version: '1.18.0' }) } }, convertFileSrc: () => 'icon-512.png', isNativePlatform: () => true };
  window.__on = on;
  localStorage.setItem('dw_lang', '${HI ? 'hi' : 'en'}'); localStorage.setItem('dw_guide', '1');
  localStorage.setItem('dw_xfer_hist', JSON.stringify([
    { dir: 'in', title: 'Beach.png', to: 'Demo PC', total: 2400000, state: 'done', verified: true, at: now - 6e5, ms: 900, n: 1, names: ['Beach.png'], sizes: [2400000], uri: files[0].uri, folder: files[0].folder },
    { dir: 'out', title: 'Holiday.mp4', to: 'Demo PC', pc: true, bid: 'b1', total: 52000000, state: 'done', verified: true, at: now - 864e5, ms: 5200, n: 1, names: ['Holiday.mp4'], sizes: [52000000], thumb: (() => { const c = document.createElement('canvas'); c.width = 40; c.height = 160; c.getContext('2d').fillRect(0, 0, 40, 160); return c.toDataURL('image/jpeg'); })() }]));
  localStorage.setItem('dw_received', JSON.stringify([{ key: 'k:0', sid: 'k', i: 0, name: 'Still on PC.jpg', size: 900000, type: 'image/jpeg', url: '/f/1', from: 'Demo PC', at: now }]));
})();</script>`;
app.whenReady().then(async () => {
  let code = 0;
  const srv = http.createServer((q, r) => { const f = path.join(WWW, decodeURIComponent(q.url.split('?')[0])); if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); let b = fs.readFileSync(f); if (f.endsWith('index.html')) b = b.toString().replace('<head>', '<head>' + STUB); r.end(b); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    const win = new BrowserWindow({ width: 393, height: 830, useContentSize: true, show: false, frame: false, webPreferences: { backgroundThrottling: false } });
    const errors = []; win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Failed to load resource|CORS policy/.test(e.message)) errors.push(e.message); });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const shot = async (n) => { if (!process.env.SHOT) return; await wait(450); await win.webContents.capturePage(); await wait(250); fs.writeFileSync(path.join(process.env.SHOT, `${n}${HI ? '-hi' : ''}.png`), (await win.webContents.capturePage()).toPNG()); };
    const tap = async (s) => { await js(`document.querySelector(${JSON.stringify(s)}).click()`); await wait(300); };
    const text = (s) => js(`document.querySelector(${JSON.stringify(s)}).innerText`);
    const shown = (s) => js(`!!document.querySelector(${JSON.stringify(s)})?.getClientRects().length`);
    const back = async () => { await js(`window.__on.backButton()`); await wait(300); };
    await win.loadURL(`http://127.0.0.1:${srv.address().port}/index.html?pick=1`); await wait(1500);
    await js(`document.querySelectorAll('.gd, .guide').forEach((e) => e.remove()); window.DWNews?.isOpen() && DWNews.close()`);
    assert.ok(await shown('#xferTile'), 'Transfers is on the first screen'); await shot('1-home'); await tap('#xferTile');
    const list = await text('#xfers'); assert.match(list, /Beach\.png/); assert.match(list, /Holiday\.mp4/); await shot('2-list');
    assert.deepEqual(await js(`(() => { const r = document.querySelector('#xfers .xf-th img').getBoundingClientRect(); return [r.width, r.height]; })()`), [46, 46], 'a tall picture stays in its box');
    await tap('#xfers .xf-row'); assert.match(await text('.xf-sheet'), /Pictures\/DropWave\/Beach\.png/, 'says it is in the gallery folder'); await shot('3-details');
    await back(); assert.ok(!(await shown('.xf-sheet')), 'Back closes the details'); assert.ok(await shown('#xferPage'));
    await js(`[...document.querySelectorAll('#xfers .xf-row')].at(-1).click()`); await wait(400); const sent = await text('.xf-sheet');
    assert.match(sent, HI ? /संपर्क नहीं/ : /isn’t reachable right now/, 'a sent file: says the PC is away'); assert.ok(!/Send again/.test(sent)); await shot('4-sent'); await back();
    await tap('#xfers [data-v=recv]'); await wait(400); const got = await js(`[...document.querySelectorAll('#xfers .xf-tile')].map((t) => [t.innerText.trim(), t.classList.contains('gone')])`);
    assert.deepEqual(got, [['Still on PC.jpg', true], ['Beach.png', false], ['Bill.pdf', false], ['Dance.mp4', false]]); assert.ok(await js(`!!document.querySelectorAll('#xfers .xf-tile')[3].querySelector('img')`), 'a received video shows its picture'); await shot('5-received');
    await tap('#xfers .xf-tile'); assert.ok(!(await js('window.DWViewer.isOpen()')), 'one still on the PC does not open');
    await js(`document.querySelectorAll('#xfers .xf-tile')[1].click()`); await wait(500); assert.ok(await js('window.DWViewer.isOpen()'), 'a saved photo opens'); await shot('6-photo');
    await back(); assert.ok(!(await js('window.DWViewer.isOpen()')), 'Back closes the photo'); assert.ok(await shown('#xferPage'));
    await back(); assert.ok(!(await shown('#xferPage')), 'Back closes Transfers'); assert.ok(!(await js(`window.__calls.some((c) => c[0] === 'minimize')`)));
    assert.deepEqual(errors, []);
    console.log(`Transfers without a PC passed${HI ? ' (hi)' : ''}`);
  } catch (e) { console.error('FAILED', e.message); code = 1; }
  srv.close(); app.exit(code);
});
