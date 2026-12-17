// Transfers from the Android app to the PC, the way they really run: the app's own page (client.html)
// on the app's own origin (http://localhost), a real WebShare server on another address, and a small
// proxy between them that plays the Wi-Fi (slow, or gone). The browser's cross-origin rules apply here,
// which is what a plain fetch() test cannot see (1.17.0 shipped with every app upload blocked by them).
// Run: node test/app-transfer.test.cjs        (SHOT=<folder> saves screenshots)
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WWW = path.join(ROOT, 'mobile', 'www');
const PC_PORT = 48341, WIFI_PORT = 48342;

if (!process.versions.electron) {
  execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'build-www.cjs')], { stdio: 'ignore' });
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' });
  const timer = setTimeout(() => { console.error('ERR timed out'); child.kill(); process.exit(1); }, 180000);
  child.on('close', (code) => { clearTimeout(timer); process.exit(code); });
} else {
  const { app, BrowserWindow } = require('electron');
  const { WebShare } = require(process.env.WEBSHARE || '../electron/webshare.cjs');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const oldPc = !!process.env.WEBSHARE; // an older PC: files must arrive, without the "verified" mark

  // The "Wi-Fi": passes bytes on at `rate` bytes a second, or drops everything while it is off.
  // ghost: the phone's side goes away and the PC never hears of it (the phone changed to another Wi-Fi).
  const wifi = { on: true, rate: 0, ghost: false, socks: new Set(), phone: new Set() };
  // (Files go over a port of their own, which the PC opens for them: that one passes through here too.)
  let pcWeb = null, lanes = 0;
  const overWifi = (port) => net.createServer(async (a) => {
    if (!wifi.on) return a.destroy();
    a.on('error', () => {}); a.pause();
    const to = await port(); if (!to || a.destroyed) return a.destroy();
    const b = net.connect(to, '127.0.0.1'); a.resume();
    wifi.socks.add(a); wifi.socks.add(b);
    wifi.phone.add(a); a.on('close', () => wifi.phone.delete(a));
    const bye = () => { a.destroy(); if (wifi.ghost) return; b.destroy(); wifi.socks.delete(a); wifi.socks.delete(b); };
    a.on('error', bye).on('close', bye); b.on('error', bye).on('close', bye);
    b.pipe(a);
    a.on('data', (d) => {
      if (!b.destroyed) b.write(d);
      if (wifi.rate) { a.pause(); setTimeout(() => a.resume(), (d.length / wifi.rate) * 1000); }
    });
  });
  const proxy = overWifi(() => PC_PORT), laneProxy = overWifi(async () => { lanes++; return (await pcWeb.lanes?.plain)?.address()?.port; });
  const drop = () => { wifi.on = false; for (const s of wifi.socks) s.destroy(); };

  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-app-'));
    const inbox = path.join(root, 'inbox');
    const last = new Map(); // transfer id -> newest state on the PC
    let newest = null;
    const asked = []; // what the phone asked about files it sent
    const sharedFile = crypto.randomBytes(11 * 1024 * 1024 + 123);
    const web = new WebShare({
      me: () => ({ id: 'PC', name: 'Test PC' }), saveDir: () => inbox, pin: () => '123456',
      webRoot: path.join(ROOT, 'electron', 'web'), port: PC_PORT, decide: async () => true,
      sentAction: async (_from, a) => { asked.push(a); return { ok: true, path: 'C:\\Users\\Asha\\Downloads\\DropWave\\recording.mp3', canOpen: true }; },
    });
    web.on('transfer', (t) => { last.set(t.id, { ...t }); newest = t.id; });
    await web.start();
    await new Promise((r) => proxy.listen(WIFI_PORT, '127.0.0.1', r));
    await new Promise((r) => laneProxy.listen(WIFI_PORT + 1, '127.0.0.1', r)); pcWeb = web;
    const base = `http://127.0.0.1:${WIFI_PORT}`;
    const key = (await (await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pin":"123456"}' })).json()).key;

    const STUB = `(() => {
      if (!localStorage.getItem('dw_pcs')) localStorage.setItem('dw_pcs', ${JSON.stringify(JSON.stringify([{ id: 'PC', name: 'Test PC', base, key }]))});
      localStorage.setItem('dw_current', 'PC'); localStorage.removeItem('dw_xfer_hist'); localStorage.removeItem('dw_received'); localStorage.setItem('dw_oem_ok', '1'); localStorage.setItem('ld_name', 'Test phone');
      const net0 = window.fetch; window.fetch = async (u, o) => { const r = await net0(u, o); if (!/\\/api\\/batch$/.test(u) || !r.ok) return r; const j = await r.json(); if (j.lane) j.lane = window.__shut ? 1 : ${WIFI_PORT + 1}; return new Response(JSON.stringify(j), { status: r.status }); };
      window.__native = []; window.__on = {};
      const known = { phoneStatus: {}, accessState: {}, takeShared: { files: [], text: '' }, localIps: { ips: [] }, listSaved: { files: [] }, download: { id: 7 } };
      const DropWave = new Proxy({}, { get: (_t, k) => k === 'then' ? undefined : k === 'addListener' ? (n, f) => { window.__on[n] = f; return Promise.resolve({ remove() {} }); }
        : k === 'dropPiece' ? (a) => { window.__ctl?.[a.id]?.abort(); return Promise.resolve(); }
        : k === 'sendPiece' ? async (a) => { // what SendPiece.kt does
          window.__native.push([k, a]); const ctl = new AbortController(); (window.__ctl ||= {})[a.id] = ctl;
          const s = atob(window.__data).slice(a.off, a.off + a.len), u = new Uint8Array(s.length); for (let n = 0; n < s.length; n++) u[n] = s.charCodeAt(n);
          const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', u))].map((x) => x.toString(16).padStart(2, '0')).join('');
          const r = await fetch(a.url + '&sha=' + sha, { method: 'POST', body: u, signal: ctl.signal, headers: { 'X-DropWave-Key': a.key } });
          window.__on.piece?.({ id: a.id, sent: a.len }); return { status: r.status, body: await r.text() };
        }
        : k === 'readShared' ? (a) => window.__read(a)
        : (a) => { window.__native.push([k, a]); return Promise.resolve(known[k] || {}); } });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', convertFileSrc: (p) => p, Plugins: { DropWave, App: { addListener: () => Promise.resolve({ remove() {} }) } } };
    })();`;
    await require('electron').session.defaultSession.clearStorageData();
    const win = new BrowserWindow({ width: 412, height: 915, show: false, frame: false, webPreferences: { contextIsolation: true, backgroundThrottling: false } });
    // http://localhost is the app's own page (as Capacitor serves it); every other address is the real network.
    const dbg = win.webContents.debugger;
    dbg.attach('1.3');
    dbg.on('message', (_e, method, p) => {
      if (method !== 'Fetch.requestPaused') return;
      const name = decodeURIComponent(new URL(p.request.url).pathname);
      const file = path.join(WWW, name);
      const ok = file.startsWith(WWW) && fs.existsSync(file) && fs.statSync(file).isFile();
      let body = ok ? fs.readFileSync(file) : Buffer.from('');
      if (name.endsWith('.html')) body = Buffer.from(body.toString('utf8').replace('<head>', `<head><script>${STUB}</script>`));
      const type = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript', '.png': 'image/png', '.woff2': 'font/woff2' }[path.extname(file)] || 'application/octet-stream';
      dbg.sendCommand('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: ok ? 200 : 404, responseHeaders: [{ name: 'Content-Type', value: type }], body: body.toString('base64') }).catch(() => {});
    });
    await dbg.sendCommand('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost/*' }] });
    const js = (code) => win.webContents.executeJavaScript(code, true);
    const until = async (what, f, ms = 30000) => {
      const end = Date.now() + ms;
      for (;;) { const v = await f(); if (v) return v; if (Date.now() > end) throw new Error(`waited too long for: ${what} (PC: ${JSON.stringify(last.get(newest) && { s: last.get(newest).status, done: last.get(newest).done, by: last.get(newest).pausedBy })}, phone: ${await sub().catch(() => '?')})`); await wait(60); }
    };
    const sub = () => js(`document.querySelector('#xfers .xf-card [data-sub], #xfers .xf-row .xf-sub')?.innerText.replace(/\\s+/g, ' ') || ''`);
    const tap = async (a) => { await until(`the ${a} button`, () => js(`!!document.querySelector('#xfers .xf-card [data-a="${a}"]')`)); await js(`document.querySelector('#xfers .xf-card [data-a="${a}"]').click(); 0`); };
    const pc = () => last.get(newest);
    const shot = async (name) => { if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(400); fs.writeFileSync(path.join(process.env.SHOT, name + '.png'), (await win.webContents.capturePage()).toPNG()); } };
    // Pick a file in the app, as a tap on "Send files" does. Returns its bytes' SHA-256.
    const pick = async (name, mb) => {
      const data = crypto.randomBytes(Math.round(mb * 1024 * 1024));
      const file = path.join(root, name);
      fs.writeFileSync(file, data);
      const before = newest;
      const { root: doc } = await dbg.sendCommand('DOM.getDocument');
      const { nodeId } = await dbg.sendCommand('DOM.querySelector', { nodeId: doc.nodeId, selector: '#file' });
      await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [file] });
      await until('the transfer to start on the PC', () => newest !== before);
      await js(`document.querySelector('#tabbar [data-go="activity"]')?.click(); 0`);
      return sha(data);
    };
    const arrived = async (name, want, ms) => {
      await until(`${name} to arrive`, () => pc().status === 'completed', ms);
      assert.equal(sha(fs.readFileSync(path.join(inbox, name))), want, `${name} is exactly what was sent`);
      if (!oldPc) assert.equal(pc().verified, true);
      await until('the phone to know it is done', () => js(`![...document.querySelectorAll('#xfers .xf-card.live .xf-title')].some((x) => x.textContent === '${name}')`), 4000);
    };

    let code = 0;
    try {
      await win.loadURL('http://localhost/client.html');
      assert.equal(await js('location.origin'), 'http://localhost');
      await until('the app to connect', () => web.clientList().length === 1);
      await wait(400);

      let h = await pick('recording.mp3', 5.6);
      await arrived('recording.mp3', h, 10000);
      await until('the phone to show it as sent', async () => /^Sent/.test(await sub()));
      assert.equal(/verified/.test(await sub()), !oldPc);
      console.log(`ok  app -> PC: a 5.6 MB file arrives whole${oldPc ? ' on an older PC' : ', checked'}`);
      if (oldPc) return;

      // A finished transfer: tap it for its place on the PC and what can be done with it.
      await until('the list', () => js(`!!document.querySelector('#xfers .xf-row')`));
      await shot('phone-list');
      await js(`document.querySelector('#xfers .xf-row').click(); 0`);
      await until('its place on the PC', () => js(`/Downloads.DropWave.recording/.test(document.querySelector('.xf-path em')?.textContent || '')`));
      await shot('phone-details');
      await js(`[...document.querySelectorAll('.xf-acts2 button')].find((b) => /Show in folder/.test(b.textContent)).click(); 0`);
      await until('the PC to be asked', () => asked.some((a) => a.what === 'folder'));
      const was = newest;
      await js(`[...document.querySelectorAll('.xf-acts2 button')].find((b) => /Send again/.test(b.textContent)).click(); 0`);
      await until('it to be sent again', () => newest !== was && pc().status === 'completed');
      console.log('ok  a sent file: where it is, show in folder, send again');

      // A big file shared from another app is read piece by piece, never loaded whole.
      await js(`window.__reads = []; window.__read = (a) => { window.__reads.push(a.len); const s = atob(window.__data).slice(a.off, a.off + a.len); return Promise.resolve({ data: btoa(s) }); }; window.__data = '${sharedFile.toString('base64')}'; 0`);
      const before = newest;
      await js(`window.Capacitor.Plugins.DropWave.takeShared = 0; window.dwShare([window.__lazy({ path: 'content://x/1', name: 'shared.mp4', size: ${sharedFile.length}, type: 'video/mp4' })], ''); document.querySelector('#share-card [data-go]').click(); 0`);
      await until('it to start', () => newest !== before);
      await js(`document.querySelector('#tabbar [data-go="activity"]')?.click(); 0`);
      await arrived('shared.mp4', sha(sharedFile));
      assert.ok(Math.max(...await js('window.__reads')) <= 2 * 1024 * 1024, 'read in pieces');
      console.log('ok  a big shared file is sent piece by piece');

      wifi.rate = 6 * 1024 * 1024;
      h = await pick('pause-phone.bin', 14);
      await until('some of it', () => pc().done > 2.5 * 1024 * 1024);
      await tap('pause');
      await until('the PC to say paused', () => pc().status === 'paused' && pc().pausedBy === 'peer');
      await wait(500); const at = pc().done; await wait(1500);
      assert.equal(pc().status, 'paused'); assert.equal(pc().done, at, 'nothing moves while paused');
      await shot('phone-paused');
      await tap('resume');
      await arrived('pause-phone.bin', h);
      console.log('ok  pause and resume on the phone');

      h = await pick('holiday video.mp4', 24); wifi.rate = 5 * 1024 * 1024;
      await until('most of it', () => pc().done > 15 * 1024 * 1024);
      await shot('phone-live');
      await arrived('holiday video.mp4', h); wifi.rate = 6 * 1024 * 1024;

      h = await pick('quick.bin', 10);
      await until('some of it', () => pc().done > 1024 * 1024);
      for (let i = 0; i < 4; i++) { await tap('pause'); await tap('resume'); }
      await arrived('quick.bin', h);
      console.log('ok  pause and resume tapped quickly, several times');

      h = await pick('pause-pc.bin', 14);
      await until('some of it', () => pc().done > 2 * 1024 * 1024);
      web.hold(newest, true);
      await until('the phone to say the PC paused it', async () => /Paused on/.test(await sub()));
      await wait(800);
      web.hold(newest, false);
      await arrived('pause-pc.bin', h);
      console.log('ok  pause and resume on the PC');

      h = await pick('drop.bin', 14);
      await until('some of it', () => pc().done > 2.5 * 1024 * 1024);
      drop();
      await until('the phone to notice', async () => /reconnecting/.test(await sub()));
      await shot('phone-reconnecting');
      await wait(2500); wifi.on = true;
      await arrived('drop.bin', h);
      console.log('ok  Wi-Fi drops and comes back: it carries on by itself');

      h = await pick('drop-pause.bin', 14);
      await until('some of it', () => pc().done > 2.5 * 1024 * 1024);
      drop();
      await until('the phone to notice', async () => /reconnecting/.test(await sub()));
      await tap('pause');
      await wait(600); wifi.on = true;
      await wait(5000);
      assert.match(await sub(), /^Paused ?·/, 'still paused after the Wi-Fi came back');
      assert.equal(pc().status, 'paused');
      await tap('resume');
      await arrived('drop-pause.bin', h);
      console.log('ok  paused while the Wi-Fi was gone: stays paused, then resumes');

      h = await pick('held-drop.bin', 14);
      await until('some of it', () => pc().done > 2 * 1024 * 1024);
      web.hold(newest, true);
      await until('the phone to say the PC paused it', async () => /Paused on/.test(await sub()));
      drop(); await wait(300);
      web.hold(newest, false); // the phone is offline and misses this
      await wait(300); wifi.on = true;
      await arrived('held-drop.bin', h);
      console.log('ok  the PC resumes while the phone is offline: the phone finds out');

      wifi.rate = 1024 * 1024;
      h = await pick('long-drop.bin', 6);
      await until('some of it', () => pc().done > 2.5 * 1024 * 1024);
      wifi.rate = 0; drop();
      await wait(26000);
      assert.match(await js('location.pathname'), /client\.html/, 'the app stays on this page while a transfer waits');
      await until('the PC to say it is reconnecting', () => pc().status === 'reconnecting');
      wifi.on = true;
      await arrived('long-drop.bin', h);
      console.log('ok  Wi-Fi gone for 26 s: the transfer is not lost');

      h = await pick('cancel.bin', 40);
      await tap('cancel');
      await until('the PC to stop', () => pc().status === 'cancelled');
      console.log('ok  cancel on the phone');

      // The app was closed (or its page reloaded) in the middle: the PC must not wait for it for hours.
      wifi.rate = 4 * 1024 * 1024;
      await pick('closed.bin', 20);
      await until('some of it', () => pc().done > 1024 * 1024);
      const id = newest;
      win.webContents.on('will-prevent-unload', (e) => e.preventDefault());
      await win.loadURL('http://localhost/client.html');
      await until('the PC to end it', () => last.get(id).status === 'failed', 15000);
      console.log('ok  the app was closed in the middle: the PC ends that transfer');

      // PC -> phone: the app downloads natively; pause goes both ways.
      wifi.rate = 0;
      const f = path.join(root, 'movie.mp4'); fs.writeFileSync(f, crypto.randomBytes(1024));
      const phone = await until('the phone', () => web.clientList()[0]);
      const sid = web.offer(phone.id, [{ abs: f, name: 'movie.mp4', size: 1024 }]);
      await until('the offer', () => js(`!!document.querySelector('#o-${sid} [data-dl]')`));
      await js(`document.querySelector('#o-${sid} [data-dl]').click(); 0`);
      await wait(300);
      await js(`window.dwDownload({ id: 7, name: 'movie.mp4', state: 'active', done: 300, total: 1024 }); 0`);
      await js(`document.querySelector('#tabbar [data-go="activity"]')?.click(); 0`);
      const native = (k) => js(`window.__native.filter((x) => x[0] === '${k}').length`);
      await tap('pause');
      assert.equal(await native('pauseDownload'), 1);
      await until('the PC to show it', () => last.get(sid).status === 'paused' && last.get(sid).pausedBy === 'peer');
      await js(`window.dwDownload({ id: 7, name: 'movie.mp4', state: 'paused', done: 300, total: 1024 }); 0`);
      assert.match(await sub(), /^Paused ?·/);
      await tap('resume');
      assert.equal(await native('resumeDownload'), 1);
      await until('the PC to show it', () => last.get(sid).status !== 'paused');
      web.hold(sid, true);
      await until('the phone to pause it', async () => (await native('pauseDownload')) === 2);
      assert.match(await sub(), /Paused on/);
      web.hold(sid, false);
      await until('the phone to resume it', async () => (await native('resumeDownload')) === 2);
      console.log('ok  PC -> app: pause and resume from the phone and from the PC');

      // The app sends a picked file itself, piece by piece; paused in the middle; and the phone changes to
      // another Wi-Fi meanwhile, which the PC doesn't notice (its old connections look alive).
      await js(`window.__data = '${sharedFile.toString('base64')}'; 0`);
      const direct = async (name) => { const was = newest; await js(`window.__on.x = 0; document.querySelector('#tabbar [data-go="home"]').click(); window.DW_PAGE.sendToPc([window.__lazy({ path: 'content://x/2', name: '${name}', size: ${sharedFile.length}, type: 'video/mp4', open: true })]); 0`); await until('it to start', () => newest !== was); await js(`document.querySelector('#tabbar [data-go="activity"]').click(); 0`); };
      wifi.rate = 3e6; await direct('direct.mp4');
      await until('some of it', () => pc().done > 4e6); await tap('pause'); await until('the PC to pause', () => pc().status === 'paused'); await tap('resume');
      await arrived('direct.mp4', sha(sharedFile), 30000);
      assert.ok(await js(`window.__native.some((x) => x[0] === 'sendPiece')`));
      console.log('ok  the app sends a picked file itself, with pause and resume');
      await direct('moved.mp4'); await until('some of it', () => pc().done > 4e6);
      wifi.ghost = true; for (const s of [...wifi.phone]) s.destroy(); await wait(300); wifi.ghost = false;
      await arrived('moved.mp4', sha(sharedFile), 20000); wifi.rate = 0;
      console.log('ok  the phone changes to another Wi-Fi in the middle: it goes on by itself');

      // That port of their own, and a firewall that keeps it shut: the usual port is used instead.
      assert.ok(oldPc || lanes > 0, 'files use their own port');
      const n = lanes; await js(`window.__shut = true; 0`); await direct('shut.mp4'); await arrived('shut.mp4', sha(sharedFile), 20000);
      assert.equal(lanes, n); console.log('ok  files go over a port of their own; shut by a firewall: the usual one');

      // The PC restarts (an update): the app goes to its start screen and connects again by itself.
      drop();
      await js(`location.href = 'client.html'; 0`).catch(() => {});
      await until('the start screen', () => js(`/index.html/.test(location.pathname) && !/pick/.test(location.search)`).catch(() => false), 15000);
      // While the PC stays away the app sits still (it once kept opening the PC's page and coming back: the screen blinked).
      let loads = 0; const loaded = () => { loads++; }; win.webContents.on('did-finish-load', loaded);
      await wait(14000); assert.ok(loads <= 1, `the page was loaded ${loads} times while the PC was away`);
      // The PC answers but doesn't know this phone any more (its PIN was changed): the same.
      const keyTo = (k) => js(`{ const l = JSON.parse(localStorage.getItem('dw_pcs')); l.forEach((p) => { p.key = '${k}'; }); localStorage.setItem('dw_pcs', JSON.stringify(l)); location.reload(); } 0`).catch(() => {});
      await js(`{ const l = JSON.parse(localStorage.getItem('dw_pcs')); l.forEach((p) => { p.ok = true; }); localStorage.setItem('dw_pcs', JSON.stringify(l)); location.reload(); } 0`).catch(() => {});
      await wait(2500); loads = 0; await wait(12000); assert.ok(loads <= 1, `the page was loaded ${loads} times with an old "ok" saved`);
      wifi.on = true; await keyTo('old'); await wait(2500); loads = 0;
      await wait(12000); assert.ok(loads <= 1, `the page was loaded ${loads} times while the key was wrong`);
      drop(); await keyTo(key); await wait(2500); win.webContents.off('did-finish-load', loaded);
      console.log('ok  PC away, or it forgot this phone: the start screen stays still');
      const kept = newest; // kept in the Vault meanwhile (a file shared into the app): goes by itself
      await js(`(async () => { const b = new Uint8Array(6e6); b.fill(7); await DWVault.add({ files: [new File([b], 'kept.bin')], pc: 'PC' }); })()`);
      await wait(4000);
      wifi.on = true;
      await until('the app to connect again by itself', () => js(`/client.html/.test(location.pathname) && document.querySelector('#connText')?.textContent === 'Connected'`).catch(() => false), 15000);
      await until('the Vault to be sent', () => newest !== kept && pc().status === 'completed', 15000);
      assert.equal(fs.statSync(path.join(inbox, 'kept.bin')).size, 6e6);
      await until('the Vault to be empty', async () => (await js(`DWVault.list().then((l) => l.length)`)) === 0);
      console.log('ok  PC restarts: the app connects again by itself, and sends what waited in the Vault');
      console.log('\nAll app transfer tests passed');
    } catch (e) { console.error('ERR', e.stack || e.message); code = 1; }
    finally { proxy.close(); laneProxy.close(); drop(); await Promise.race([web.stop(), wait(1500)]); try { fs.rmSync(root, { recursive: true, force: true }); } catch {} app.exit(code); }
  });
}
