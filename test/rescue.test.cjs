// Storage rescue, the way it runs in the Android app: the app's own page, a real WebShare server, real files.
// The stub does what Rescue.kt does (hash the original, delete only what was checked).
// Run: node test/rescue.test.cjs        (SHOT=<folder> saves screenshots, LANG_HI=1 in Hindi)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), crypto = require('node:crypto'), http = require('node:http');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..'), WWW = path.join(ROOT, 'mobile', 'www'), PORT = 48351;
if (!process.versions.electron) {
  execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'build-www.cjs')], { stdio: 'ignore' });
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' });
  const timer = setTimeout(() => { console.error('ERR timed out'); child.kill(); process.exit(1); }, 90000);
  child.on('close', (code) => { clearTimeout(timer); process.exit(code); });
} else {
  const { app, BrowserWindow, session } = require('electron');
  const { WebShare } = require('../electron/webshare.cjs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-rescue-')), inbox = path.join(root, 'inbox');
    // The phone: real bytes, 2 with the same name.
    const day = Date.UTC(2025, 2, 14, 8, 30), phone = new Map(), checked = new Set(), deleted = [];
    const put = (id, name, mb, group, video) => phone.set(id, { id, name, data: crypto.randomBytes(Math.round(mb * 1048576)), group, video, date: day, type: video ? 'video/mp4' : 'image/jpeg' });
    put('v1', 'Goa trip.mp4', 9.3, 'videos', true); put('v2', 'Birthday.mp4', 5, 'videos', true); put('v3', 'Garden.mp4', 3, 'videos', true);
    put('i4', 'IMG-WA0001.jpg', 0.4, 'chats'); put('i5', 'IMG-WA0001.jpg', 0.3, 'chats'); put('i6', 'Screenshot_1.png', 0.2, 'screens'); put('i7', 'Old.jpg', 0.5, 'old');
    let asks = true; // does Android ask before a delete on this phone?
    let afterCopy = null; // plays trouble on the PC between copying and checking
    const native = {
      rescueScan: () => ({ access: 'all', whole: true, canDelete: true, asks, space: { total: 128e9, free: 6.2e9 }, groups: ['videos', 'chats', 'screens', 'old'].map((g) => { const l = [...phone.values()].filter((x) => x.group === g).sort((a, b) => b.data.length - a.data.length); return { id: g, count: l.length, bytes: l.reduce((a, x) => a + x.data.length, 0), items: l.map((x) => ({ id: x.id, name: x.name, size: x.data.length, date: x.date, video: !!x.video, dur: 73 })) }; }) }),
      rescueThumb: ({ id }) => { const h = parseInt(id.slice(1), 10) * 47; return { data: 'data:image/svg+xml;base64,' + Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="90" height="90"><rect width="90" height="90" fill="hsl(${h},45%,45%)"/><circle cx="60" cy="28" r="12" fill="hsl(${h + 40},70%,70%)"/><path d="M0 90 35 45 60 72 75 58 90 90z" fill="hsl(${h},50%,28%)"/></svg>`).toString('base64') }; },
      rescueOpen: ({ ids }) => ({ missed: 0, files: ids.map((id) => { const x = phone.get(id); return { id, path: `rescue:${id}`, name: x.name, size: x.data.length, type: x.type, mtime: x.date, open: true }; }) }),
      sendPiece: async (a) => { const b = phone.get(a.path.slice(7)).data.subarray(a.off, a.off + a.len); const r = await fetch(`${a.url}&sha=${sha(b)}`, { method: 'POST', body: b, headers: { 'X-DropWave-Key': a.key } }); return { status: r.status, body: await r.text() }; },
      rescueVerify: async ({ id, sha: s }) => { const ok = sha(phone.get(id).data) === s; if (ok) checked.add(id); return { ok }; },
      rescueDelete: ({ ids }) => { const can = ids.filter((i) => checked.has(i)); can.forEach((i) => { phone.delete(i); deleted.push(i); }); return { gone: can, space: { total: 128e9, free: 6.2e9 + 17e6 } }; },
      phoneStatus: () => ({}), accessState: () => ({}), takeShared: () => ({ files: [], text: '' }), localIps: () => ({ ips: [] }), listSaved: () => ({ files: [] }),
    };
    const bridge = http.createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', async () => { const h = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' }; try { const f = native[q.url.slice(1)]; const out = f ? await f(JSON.parse(b || '{}')) : {}; r.writeHead(200, h); r.end(JSON.stringify(out)); } catch (e) { r.writeHead(500, h); r.end(JSON.stringify({ message: e.message })); } }); });
    await new Promise((r) => bridge.listen(PORT + 1, '127.0.0.1', r));
    const web = new WebShare({ me: () => ({ id: 'PC', name: 'Asha’s PC' }), saveDir: () => inbox, pin: () => '123456', webRoot: path.join(ROOT, 'electron', 'web'), port: PORT, decide: async () => true });
    web.on('transfer', (t) => { if (t.status === 'completed') afterCopy?.(t); });
    await web.start();
    const base = `http://127.0.0.1:${PORT}`;
    const key = (await (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pin":"123456"}' })).json()).key;
    const STUB = `(() => { localStorage.setItem('dw_pcs', ${JSON.stringify(JSON.stringify([{ id: 'PC', name: 'Asha’s PC', base, key }]))}); localStorage.setItem('dw_current', 'PC'); localStorage.setItem('dw_oem_ok', '1'); localStorage.setItem('ld_name', 'Test phone');
      const net0 = window.fetch; window.fetch = async (u, o) => { if (window.__old && /kept-check/.test(u)) return new Response('{}', { status: 404 }); return net0(u, o); };
      const DropWave = new Proxy({}, { get: (_t, k) => k === 'then' ? undefined : k === 'addListener' ? () => Promise.resolve({ remove() {} }) : async (a) => { const r = await net0('http://127.0.0.1:${PORT + 1}/' + String(k), { method: 'POST', body: JSON.stringify(a || {}) }); const j = await r.json(); if (!r.ok) throw new Error(j.message); return j; } });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', convertFileSrc: (p) => p, Plugins: { DropWave, App: { addListener: () => Promise.resolve({ remove() {} }) } } }; })();`;
    await session.defaultSession.clearStorageData();
    const win = new BrowserWindow({ width: 412, height: 860, show: false, frame: false, webPreferences: { backgroundThrottling: false } });
    const dbg = win.webContents.debugger; dbg.attach('1.3');
    dbg.on('message', (_e, m, p) => { if (m !== 'Fetch.requestPaused') return; const f = path.join(WWW, decodeURIComponent(new URL(p.request.url).pathname)); const ok = fs.existsSync(f) && fs.statSync(f).isFile(); let b = ok ? fs.readFileSync(f) : Buffer.alloc(0); if (f.endsWith('.html')) b = Buffer.from(b.toString().replace('<head>', `<head><script>${STUB}</script>`)); const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.png': 'image/png' }[path.extname(f)] || 'application/octet-stream'; dbg.sendCommand('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: ok ? 200 : 404, responseHeaders: [{ name: 'Content-Type', value: type }], body: b.toString('base64') }).catch(() => {}); });
    await dbg.sendCommand('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost/*' }] });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const text = () => js(`document.querySelector('.dwr')?.innerText || ''`);
    const until = async (what, f, ms = 15000) => { const end = Date.now() + ms; for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`waited too long for ${what}; screen: ${await text()}`); await wait(60); } };
    const see = (re) => until(String(re), async () => re.test(await text()));
    const tap = (s) => js(`(() => { const b = document.querySelector(${JSON.stringify(`.dwr ${s}`)}); if (!b) throw new Error('no ${s.replace(/['"]/g, '')}'); b.click(); })()`);
    const shot = async (n) => { if (!process.env.SHOT) return; fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(450); await win.webContents.capturePage(); await wait(120); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
    const files = () => (fs.existsSync(inbox) ? fs.readdirSync(inbox, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.join(e.parentPath || e.path, e.name)) : []);
    let code = 0;
    try {
      await win.loadURL('http://localhost/client.html');
      await until('the PC', () => js(`document.querySelector('#connText')?.textContent === 'Connected'`));
      assert.equal(await js(`document.querySelector('#rescueCard').classList.contains('hidden')`), false);
      assert.equal(await js(`document.querySelectorAll('.cat.soon').length`), 0);
      await js(`document.querySelector('#rescueCard').click(); 0`);
      if (process.env.LANG_HI) { await js(`window.DWTranslate.set('hi'); 0`); await wait(500); await shot('hi-list'); await tap('[data-g=videos]'); await tap('[data-a=all]'); await shot('hi-group'); await tap('[data-a=copy]'); await until('ready', () => js(`!!document.querySelector('.dwr [data-a=free]')`)); await shot('hi-ready'); console.log(await text()); return; }
      await see(/What fills this phone/); await shot('1-list');

      // Copy, check, delete.
      const orig = new Map([...phone].map(([k, x]) => [k, x]));
      await tap('[data-g=videos]'); await tap('[data-i=v1]'); await tap('[data-i=v2]'); await wait(200); await shot('2-group');
      await tap('[data-a=back]'); await tap('[data-g=chats]'); await tap('[data-a=all]'); await see(/4 items/); await tap('[data-a=copy]'); await shot('3-copy');
      await see(/is safe on/); await shot('4-ready');
      assert.equal(deleted.length, 0, 'nothing goes before the user says so');
      const got = files(); assert.equal(got.length, 4);
      assert.deepEqual(got.map((f) => sha(fs.readFileSync(f))).sort(), ['v1', 'v2', 'i4', 'i5'].map((i) => sha(orig.get(i).data)).sort());
      assert.ok(got.every((f) => /Phone storage[\\/]2025-03[\\/]/.test(f)), got.join()); assert.ok(got.every((f) => Math.abs(fs.statSync(f).mtimeMs - day) < 2000), 'the photo’s own date is kept');
      await tap('[data-a=free]'); await see(/freed/); await shot('5-done');
      assert.deepEqual(deleted.sort(), ['i4', 'i5', 'v1', 'v2']);
      console.log('ok  copied byte for byte with folder and date, then exactly those 4 deleted');

      asks = false;
      // A copy that went bad on the PC's disk: same size, one byte different. The other one is fine.
      deleted.length = 0;
      afterCopy = () => { const f = files().find((x) => /Garden/.test(x)); const b = fs.readFileSync(f); b[1234567] ^= 1; fs.writeFileSync(f, b); afterCopy = null; };
      await tap('[data-a=more]'); await see(/What fills this phone/); await tap('[data-g=videos]'); await tap('[data-a=all]'); await tap('[data-a=back]'); await tap('[data-g=old]'); await tap('[data-a=all]'); await tap('[data-a=copy]');
      await see(/is safe on/); assert.match(await text(), /1 item could not be checked and will stay/); await shot('6-bad-copy');
      // This phone gave DropWave "All files access", so Android would not ask: the page must.
      await tap('[data-a=free]'); await see(/Delete 1 item .* from this phone\?/); await wait(400); assert.equal(deleted.length, 0, 'nothing goes before the yes'); await shot('7-sure');
      await tap('[data-a=no]'); await see(/only copy/); assert.equal(deleted.length, 0, 'Cancel keeps it');
      await tap('[data-a=free]'); await tap('[data-a=yes]'); await see(/freed/); assert.deepEqual(deleted, ['i7']);
      console.log('ok  Android would not ask here: DropWave asks, Cancel keeps everything'); assert.ok(phone.has('v3'));
      console.log('ok  one flipped byte on the PC: that video stays on the phone');

      // The copy is deleted on the PC while the phone waits on "Delete".
      deleted.length = 0;
      await tap('[data-a=more]'); await see(/What fills this phone/); await tap('[data-g=screens]'); await tap('[data-a=all]'); await tap('[data-a=copy]'); await see(/is safe on/);
      for (const f of files()) if (/Screenshot/.test(f)) fs.rmSync(f);
      await tap('[data-a=free]'); await tap('[data-a=yes]'); await wait(800); assert.equal(deleted.length, 0); assert.ok(phone.has('i6'));
      console.log('ok  copy gone from the PC in the meantime: nothing is deleted');

      // An older PC can't check: said before anything is sent.
      await tap('[data-a=keep]'); await js(`window.__old = true; document.querySelector('#rescueCard').click(); 0`); await see(/What fills this phone/); const n = files().length;
      await tap('[data-g=videos]'); await tap('[data-a=all]'); await tap('[data-a=copy]'); await see(/Update DropWave on your PC first/); await shot('7-old-pc'); assert.equal(files().length, n);
      // Another phone can't ask about these copies.
      const r = await fetch(`${base}/api/kept-check`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-DropWave-Key': key }, body: JSON.stringify({ from: 'someone', id: 'x', i: 0 }) }); assert.equal(r.status, 400);
      console.log('ok  older PC: refused before copying');
    } catch (e) { console.error('FAIL', e); await shot('fail'); code = 1; }
    finally { fs.rmSync(root, { recursive: true, force: true, maxRetries: 3 }); app.exit(code); }
  });
}
