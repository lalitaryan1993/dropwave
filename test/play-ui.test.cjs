// Headless UI test for the Google Play build of the phone app (see docs/play-store.md).
// Loads the phone's PC page (client.html, built from electron/web) and the phone-to-phone page
// (p2p.html) in Electron with a stand-in for the native DropWave plugin, once as the GitHub build
// ('full') and once as the Play build ('play'), and checks that the Play build shows no button for
// what it leaves out (SMS, phone files, control from PC, installing apps, giving the app) while the
// GitHub build still shows all of it. Also checks the Play manifest itself.
// Run: node test/play-ui.test.cjs        (SHOTS=<folder> also saves screenshots with demo data)
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { spawn, execFileSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'mobile', 'www');
const PORT = 48317;

// ---------- Electron side ----------
if (process.versions.electron) {
  const { app, BrowserWindow, nativeTheme } = require('electron');
  const base = process.env.PLAY_TEST_BASE;
  const shots = process.env.SHOTS || '';
  const out = (obj) => { process.stdout.write('RESULT:' + JSON.stringify(obj) + '\n'); };

  app.on('window-all-closed', () => {}); // one window per run; don't quit in between
  app.whenReady().then(async () => {
    const results = {};
    const consoleErrors = [];
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const step = (t) => process.stdout.write('STEP:' + t + '\n');
    try {
      for (const flavor of ['full', 'play']) {
        for (const scheme of ['light', 'dark']) {
          const win = new BrowserWindow({ width: 412, height: 915, show: false, frame: false, webPreferences: { contextIsolation: true, backgroundThrottling: false } });
          win.webContents.on('console-message', (...args) => {
            const e = args[0]; const level = e?.level ?? args[1]; const msg = e?.message ?? args[2];
            if (level === 'error' || level === 3) consoleErrors.push(`${flavor}: ${msg}`);
          });
          const js = (code) => { step(code.slice(0, 60)); return win.webContents.executeJavaScript(code, true); };
          const shot = async (name) => {
            if (!shots) return;
            const img = await win.webContents.capturePage();
            fs.writeFileSync(path.join(shots, `${flavor}-${name}-${scheme}.png`), img.toPNG());
          };
          nativeTheme.themeSource = scheme; // prefers-color-scheme for the page
          const r = (results[`${flavor}-${scheme}`] = {});

          // The PC page, Home: the "Phone on PC" cards.
          await win.loadURL(`${base}/client.html?flavor=${flavor}`).catch((e) => step('load: ' + e.message));
          await wait(800); step('at ' + win.webContents.getURL());
          await wait(1200);
          await js('window.dwPhone.render(); 0');
          await wait(300);
          r.flavor = await js('window.DW_FLAVOR');
          r.homeCards = await js('[...document.querySelectorAll("#phoneBox .pcard b")].map((b) => b.textContent)');
          r.smsBtn = await js('!!document.querySelector("#pSmsOn")');
          r.filesBtn = await js('!!document.querySelector("#pFilesOn")');
          r.ctlBtn = await js('!!document.querySelector("#pCtlOn")');
          // Ghar: intercom and family board are in both builds (no restricted permission).
          r.gharTiles = await js('!!document.querySelector("#gharCard") && !!document.querySelector("#boardCard") && !!document.querySelector("#hisabCard")');
          await js('window.DWHisabUI.open(); 0');
          await wait(400);
          r.hisabOpen = await js('!!document.querySelector(".dwh") && !!document.querySelector(".dwh-tpl")');
          r.hisabOverflow = await js('(() => { const b = document.querySelector(".dwh-bd"); return !b || b.scrollWidth > b.clientWidth + 1; })()');
          await js('document.querySelector(\'.dwh [data-a="close"]\').click(); 0');
          await wait(300);
          // Bills and recharges: a tile in both builds; reminders come from what the family adds (no SMS).
          r.billsTile = await js('!!document.querySelector("#billsCard")');
          await js('window.DWBillsUI.open(); 0');
          await wait(400);
          r.billsOpen = await js('!!document.querySelector(".dwb") && document.querySelectorAll(".dwb-tpl button").length === 8');
          r.billsOverflow = await js('(() => { const b = document.querySelector(".dwb-bd"); return !b || b.scrollWidth > b.clientWidth + 1; })()');
          await js('document.querySelector(\'.dwb [data-a="close"]\').click(); 0');
          await wait(300);
          r.billsClosed = await js('!document.querySelector(".dwb")');
          await js('window.DWGharUI.open("talk"); 0');
          await wait(500);
          r.gharPhrases = await js('document.querySelectorAll(".dwg [data-say]").length');
          r.gharOverflow = await js('(() => { const b = document.querySelector(".dwg-bd"); return b.scrollWidth > b.clientWidth + 1; })()');
          await shot('ghar');
          await js('document.querySelector(\'.dwg [data-tab="board"]\').click(); 0');
          await wait(300);
          r.gharLists = await js('document.querySelectorAll(".dwg [data-list]").length');
          await js('document.querySelector(\'.dwg [data-a="close"]\').click(); 0');
          await wait(400);
          r.gharClosed = await js('!document.querySelector(".dwg")');
          r.callsText = await js('document.querySelector("#pCallsOn")?.closest(".pcard")?.querySelector("small")?.textContent || ""');
          await js('document.querySelector("#phoneBox").scrollIntoView({ block: "start" }); 0');
          await wait(400);
          await shot('home');

          // Privacy tab.
          await js('document.querySelector(\'#tabbar button[data-go="privacy"]\').click(); 0');
          await wait(600);
          r.privacyRows = await js('[...document.querySelectorAll("#slotPrivacy .prow-h b")].map((b) => b.textContent.trim())');
          r.shareSms = await js('!!document.querySelector(\'#slotPrivacy [data-share="sms"]\')');
          r.shareFiles = await js('!!document.querySelector(\'#slotPrivacy [data-share="files"]\')');
          r.controlBtn = await js('!!document.querySelector(\'#slotPrivacy [data-allow="control"]\')');
          r.notInThis = await js('document.querySelector("#slotPrivacy").textContent.includes("Not in this version")');
          r.overflow = await js('document.documentElement.scrollWidth > innerWidth + 1');
          await shot('privacy');
          await js('[...document.querySelectorAll("#slotPrivacy .sec-h")].find((h) => /Not in this version|Control from PC/.test(h.textContent))?.scrollIntoView({ block: "start" }); 0');
          await wait(400);
          await shot('privacy-end');

          // Phone to phone: the "what to send" tiles.
          await win.loadURL(`${base}/p2p.html?flavor=${flavor}`);
          await wait(1200);
          r.giveApp = await js('(() => { const t = document.querySelector(\'.tile[data-add="dropwave"]\'); return !!t && getComputedStyle(t).display !== "none"; })()');
          r.tiles = await js('[...document.querySelectorAll(".tile")].filter((t) => getComputedStyle(t).display !== "none").length');
          await shot('p2p');
          win.destroy();
        }
      }
      out({ ok: true, results, consoleErrors });
      app.exit(0);
    } catch (e) {
      out({ ok: false, error: String(e?.stack || e) });
      app.exit(1);
    }
  });
} else {
  // ---------- Node side ----------
  execFileSync(process.execPath, [path.join(ROOT, 'mobile', 'build-www.cjs')], { stdio: 'ignore' }); // client.html from electron/web

  // A stand-in for the native plugin (Capacitor.Plugins.DropWave): every call answers with demo data.
  const STUB = `(() => {
    const flavor = new URLSearchParams(location.search).get('flavor') || 'full';
    localStorage.setItem('dw_pcs', JSON.stringify([{ id: 'pc1', name: 'Living room PC', base: location.origin + '/no-pc' }]));
    localStorage.setItem('dw_current', 'pc1');
    localStorage.setItem('dw_oem_ok', '1');
    const access = { notifPost: 'all', notifAccess: true, photos: 'all', calls: 'none', sms: 'none', contacts: 'all', mic: 'all', camera: 'none',
      files: 'none', control: false, battery: 'all', usage: 'none', canRevoke: true, controlBankingOff: true, controlAutoOff: false, edition: flavor };
    const status = { battery: 82, charging: false, model: 'Demo Phone 5G', android: '14', volume: 7, volumeMax: 15, muted: false, notifAccess: true,
      photosAccess: 'all', callsAccess: 'none', smsAccess: 'none', filesAccess: 'none', controlAccess: false, unrestricted: true, maker: 'other', edition: flavor };
    const known = { accessState: access, phoneStatus: status, p2pCheck: { missing: null, photos: 'all', contacts: true, name: 'Demo Phone' },
      p2pInfo: { items: [], running: false }, isTv: { tv: false }, takeShared: { files: [], text: '' }, localIps: { ips: [] } };
    const DropWave = new Proxy({}, { get: (_t, k) => {
      if (k === 'addListener') return () => Promise.resolve({ remove() {} });
      if (k === 'then') return undefined;
      return () => Promise.resolve(known[k] || {});
    } });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { DropWave, App: { addListener: () => Promise.resolve({ remove() {} }) } } };
  })();`;

  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
  const PLAY_FLAVOR = path.join(ROOT, 'mobile', 'android', 'app', 'src', 'play', 'assets', 'public', 'flavor.js');
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const clean = decodeURIComponent(u.pathname);
    // A demo PC: says hello (signed in), and answers everything else with nothing.
    if (clean === '/no-pc/api/hello') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ pc: { id: 'pc1', name: 'Living room PC' }, authed: true })); return; }
    if (clean.startsWith('/no-pc/') && /events/.test(clean)) { res.writeHead(200, { 'content-type': 'text/event-stream' }); res.write(':\n\n'); return; }
    if (clean.startsWith('/no-pc/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
    const flavor = (req.headers.referer && new URL(req.headers.referer).searchParams.get('flavor')) || u.searchParams.get('flavor');
    // flavor.js: the Play build's own copy, the way the Play APK packs it.
    const file = clean === '/flavor.js' && flavor === 'play' ? PLAY_FLAVOR : path.join(WEB, clean);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('{}'); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    if (file.endsWith('.html')) { res.end(fs.readFileSync(file, 'utf8').replace('<head>', `<head><script>${STUB}</script>`)); return; }
    fs.createReadStream(file).pipe(res);
  });

  const electron = require('electron');
  const run = () => new Promise((resolve, reject) => {
    const env = { ...process.env, PLAY_TEST_BASE: `http://127.0.0.1:${PORT}` };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [__filename], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let o = '', err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('play UI test timed out at ' + (o.match(/STEP:.*/g) || []).slice(-2).join(' / '))); }, 120000);
    child.stdout.on('data', (d) => { o += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      const line = o.split(/\r?\n/).reverse().find((l) => l.startsWith('RESULT:'));
      if (!line) return reject(new Error(`no RESULT from electron (code ${code})\n${err || o}`));
      resolve(JSON.parse(line.slice(7)));
    });
  });

  (async () => {
    const check = (cond, name) => { assert.ok(cond, name); console.log('ok  ' + name); };

    console.log('--- Play manifest ---');
    const man = fs.readFileSync(path.join(ROOT, 'mobile', 'android', 'app', 'src', 'play', 'AndroidManifest.xml'), 'utf8');
    for (const p of ['READ_SMS', 'SEND_SMS', 'RECEIVE_SMS', 'READ_CALL_LOG', 'MANAGE_EXTERNAL_STORAGE', 'REQUEST_INSTALL_PACKAGES', 'USE_FULL_SCREEN_INTENT', 'REQUEST_IGNORE_BATTERY_OPTIMIZATIONS']) {
      check(new RegExp(`android\\.permission\\.${p}"\\s+tools:node="remove"`).test(man), `play manifest removes ${p}`);
    }
    check(/\.ControlService"\s+tools:node="remove"/.test(man), 'play manifest removes the Accessibility service');
    const main = fs.readFileSync(path.join(ROOT, 'mobile', 'android', 'app', 'src', 'main', 'AndroidManifest.xml'), 'utf8');
    check(!/QUERY_ALL_PACKAGES|ACCESS_BACKGROUND_LOCATION/.test(main), 'no QUERY_ALL_PACKAGES or background location anywhere');

    await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
    if (process.env.SHOTS) fs.mkdirSync(process.env.SHOTS, { recursive: true });
    let res;
    try { res = await run(); } finally { server.closeAllConnections(); server.close(); }
    if (!res.ok) throw new Error(res.error);

    for (const scheme of ['light', 'dark']) {
      const f = res.results[`full-${scheme}`], p = res.results[`play-${scheme}`];
      console.log(`--- GitHub build (${scheme}) ---`);
      check(f.flavor === 'full', 'flavor.js says full');
      check(f.smsBtn && f.filesBtn && f.ctlBtn, 'Home offers messages, phone files and control from PC');
      check(/Call log/.test(f.callsText), 'the calls card mentions the call log');
      check(f.shareSms && f.shareFiles && f.controlBtn, 'Privacy has SMS, files and control switches');
      check(!f.notInThis, 'Privacy has no "Not in this version" section');
      check(f.giveApp && f.tiles === 6, 'phone to phone can give the DropWave app');
      console.log(`--- Google Play build (${scheme}) ---`);
      check(p.flavor === 'play', 'flavor.js says play');
      check(!p.smsBtn && !p.filesBtn && !p.ctlBtn, 'Home has no messages, phone files or control buttons');
      check(p.callsText && !/Call log/.test(p.callsText), 'the calls card asks only for Phone');
      check(!p.shareSms && !p.shareFiles && !p.controlBtn, 'Privacy has no SMS, files or control switches');
      check(p.notInThis, 'Privacy explains what this version leaves out');
      check(p.privacyRows.includes('Notifications & music') && p.privacyRows.includes('Clipboard') && p.privacyRows.includes('Calls'), 'kept features are still listed');
      check(!p.overflow, 'nothing overflows sideways on a 412px phone');
      check(!p.giveApp && p.tiles === 5, 'phone to phone has no "Give the app" tile');
      for (const [b, x] of [['GitHub', f], ['Play', p]]) {
        check(x.gharTiles && x.gharPhrases === 12 && x.gharLists === 3 && !x.gharOverflow && x.gharClosed, `${b} build: Family intercom (12 phrases) and family board (3 lists) open and close, nothing overflows`);
        check(x.hisabOpen && !x.hisabOverflow, `${b} build: Daily register opens (no services yet: the start cards), nothing overflows`);
        check(x.billsTile && x.billsOpen && !x.billsOverflow && x.billsClosed, `${b} build: Bills and recharges opens (no bills yet: the start cards), nothing overflows, and closes`);
      }
    }
    const errs = res.consoleErrors.filter((e) => !/no-pc|Failed to load resource|net::/.test(e));
    check(errs.length === 0, `no page errors${errs.length ? ': ' + errs.join(' | ') : ''}`);
    console.log('\nAll Play build UI checks passed');
  })().catch((e) => {
    console.error('ERR', e.message);
    process.exit(1);
  });
}
