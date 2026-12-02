// Headless UI test for the Music page: loads mobile/www/music.html?demo=1 in Electron, drives it with
// real DOM events and checks what the phone would show. No device needed.
// Run: node test/music-ui.test.cjs
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'mobile', 'www');
const PORT = 48311;

// ---------- Electron side (this same file, run by the electron binary) ----------
if (process.versions.electron) {
  const { app, BrowserWindow } = require('electron');
  const url = process.env.MUSIC_TEST_URL;
  const out = (obj) => { process.stdout.write('RESULT:' + JSON.stringify(obj) + '\n'); };

  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 430, height: 900, show: false, frame: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    });
    const consoleErrors = [];
    win.webContents.on('console-message', (...args) => {
      // Electron 45 passes an event object; older versions pass (event, level, message).
      const e = args[0];
      const level = e?.level ?? args[1];
      const msg = e?.message ?? args[2];
      if (level === 'error' || level === 3) consoleErrors.push(String(msg));
    });
    win.webContents.on('render-process-gone', (_e, d) => { out({ ok: false, error: 'renderer gone: ' + d.reason }); app.exit(1); });

    const js = (code) => win.webContents.executeJavaScript(code, true);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitFor = async (expr, timeout = 6000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        if (await js(expr)) return true;
        await wait(100);
      }
      return false;
    };

    try {
      await win.loadURL(url);
      if (!(await waitFor('!!(window.__music && window.__music.state && window.__music.state.tracks.length)'))) {
        out({ ok: false, error: 'music page never loaded its library' });
        return app.exit(1);
      }

      const results = {};

      // 1. default view
      results.stats = await js('document.querySelector("#stats").textContent');
      results.tabs = await js('document.querySelectorAll("#tabs .tab").length');
      results.rows = await js('document.querySelectorAll("#songList .row").length');
      results.firstRow = await js('document.querySelector("#songList .row .name").textContent');
      results.horizontalOverflow = await js('document.documentElement.scrollWidth > innerWidth + 1');

      // 2. search narrows the list
      await js(`(() => { const q = document.querySelector('#q'); q.value = 'kesariya'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await wait(400);
      results.searchRows = await js('document.querySelectorAll("#songList .row").length');
      results.searchNames = await js('[...document.querySelectorAll("#songList .row .name")].map((n) => n.textContent)');

      // 3. a query with no matches shows the empty state
      await js(`(() => { const q = document.querySelector('#q'); q.value = 'zzzz'; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
      await wait(400);
      results.emptyHeading = await js('document.querySelector("#main h2")?.textContent || ""');
      results.emptyHasClear = await js('!!document.querySelector("#clearEmpty")');

      // 4. clearing the search brings the list back
      await js('document.querySelector("#clearEmpty")?.click()');
      await wait(300);
      results.afterClearRows = await js('document.querySelectorAll("#songList .row").length');

      // 5. albums tab
      await js('document.querySelector(\'[data-tab="albums"]\').click()');
      await wait(300);
      results.albums = await js('document.querySelectorAll("#main .album").length');
      results.albumTitle = await js('document.querySelector("#main .album .an")?.textContent || ""');
      results.albumsSorted = await js('(() => { const c = new Intl.Collator(undefined, { sensitivity: "base", numeric: true }); const names = [...document.querySelectorAll("#main .an")].map((n) => n.textContent); return JSON.stringify(names) === JSON.stringify(names.slice().sort(c.compare)); })()');
      results.derived = await js('({ albums: MusicLib.albums(__music.state.tracks).length, artists: MusicLib.artists(__music.state.tracks).length, folders: MusicLib.folders(__music.state.tracks).length })');

      // 6. artists tab
      await js('document.querySelector(\'[data-tab="artists"]\').click()');
      await wait(250);
      results.artists = await js('document.querySelectorAll("#main .row").length');

      // 7. folders tab
      await js('document.querySelector(\'[data-tab="folders"]\').click()');
      await wait(250);
      results.folders = await js('document.querySelectorAll("#main .row").length');

      // 8. song sheet opens with the tapped song
      await js('document.querySelector(\'[data-tab="songs"]\').click()');
      await wait(250);
      results.tappedName = await js('document.querySelector("#songList .row .name").textContent');
      await js('document.querySelector("#songList .row").click()');
      await wait(300);
      results.sheetOpen = await js('document.querySelector("#sheet").classList.contains("on")');
      results.sheetTitle = await js('document.querySelector("#shTitle").textContent');
      results.sheetChips = await js('document.querySelectorAll("#shChips .chip").length');
      await js('document.querySelector("#shClose").click()');
      await wait(250);
      results.sheetClosed = await js('!document.querySelector("#sheet").classList.contains("on")');

      // 9. sorting by longest first puts the 7:51 track on top
      await js('document.querySelector("#sortBtn").click()');
      await wait(150);
      await js('document.querySelector(\'[data-sort="duration"]\').click()');
      await wait(300);
      results.longestFirst = await js('document.querySelector("#songList .row .time").textContent');
      results.sortLabel = await js('document.querySelector("#sortBtn").textContent.trim().split(" ")[0]');

      // 10. permission flow: the page asks first, then lists the library once access is granted
      await win.loadURL(url.replace('?demo=1', '?stub=1'));
      await waitFor('!!window.__music');
      results.permHeading = await js('document.querySelector("#main h2")?.textContent || ""');
      await js('document.querySelector("#allow").click()');
      await wait(700);
      results.permRows = await js('document.querySelectorAll("#songList .row").length');
      results.permStats = await js('document.querySelector("#stats").textContent');

      results.consoleErrors = consoleErrors;
      out({ ok: true, results });
      app.exit(0);
    } catch (e) {
      out({ ok: false, error: String(e?.stack || e) });
      app.exit(1);
    }
  });
} else {
  // ---------- Node side: serve the page, run Electron, check the results ----------
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.png': 'image/png', '.woff2': 'font/woff2' };
  const server = http.createServer((req, res) => {
    const clean = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(WEB, clean === '/' ? 'index.html' : clean);
    if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });

  const electron = require('electron'); // path to the electron binary when required from Node
  const run = () => new Promise((resolve, reject) => {
    const env = { ...process.env, MUSIC_TEST_URL: `http://127.0.0.1:${PORT}/music.html?demo=1` };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [__filename], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('music UI test timed out')); }, 90000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      const line = out.split(/\r?\n/).reverse().find((l) => l.startsWith('RESULT:'));
      if (!line) return reject(new Error(`no RESULT from electron (code ${code})\n${err || out}`));
      resolve(JSON.parse(line.slice(7)));
    });
  });

  (async () => {
    await new Promise((r) => server.listen(PORT, '127.0.0.1', r));
    let res;
    try { res = await run(); } finally { server.close(); }
    if (!res.ok) throw new Error(res.error);
    const r = res.results;
    const check = (cond, name) => { assert.ok(cond, name); console.log('ok  ' + name); };

    console.log('--- music page (demo library) ---');
    check(/^40 songs · 18 albums/.test(r.stats), 'stats show the library size');
    check(r.tabs === 4, 'four sections (Songs, Albums, Artists, Folders)');
    check(r.rows === 40, 'all songs render');
    check(r.firstRow === 'Aaj Ki Raat', 'songs start in A-Z order');
    check(r.horizontalOverflow === false, 'nothing overflows sideways on a 430px phone');
    check(r.searchRows === 1 && r.searchNames[0] === 'Kesariya', 'search narrows to Kesariya');
    check(r.emptyHeading === 'Nothing matches' && r.emptyHasClear, 'no results shows an empty state with a way out');
    check(r.afterClearRows === 40, 'clearing the search restores the list');
    check(r.albums === r.derived.albums, 'albums tab lists every album');
    check(r.albumsSorted === true, 'albums are alphabetical');
    check(r.artists === r.derived.artists, 'artists tab counts every artist');
    check(r.folders === r.derived.folders, 'folders tab groups by folder');
    check(r.sheetOpen && r.sheetTitle === r.tappedName, 'tapping a song opens its sheet');
    check(r.sheetChips >= 3, 'the sheet shows duration, format and size');
    check(r.sheetClosed, 'the sheet closes again');
    check(r.longestFirst === '7:51', 'longest-first sorting puts the 7:51 track on top');
    check(r.sortLabel === 'Longest', 'the sort button shows the active order');
    check(r.permHeading === 'Your music stays on your phone', 'without access the page asks instead of showing an empty library');
    check(r.permRows === 40 && /^40 songs/.test(r.permStats), 'granting access loads the library without a reload');
    check(r.consoleErrors.length === 0, 'no console errors while using the page');

    console.log('\nAll music UI checks passed');
  })().catch((e) => {
    console.error('ERR', e.message);
    process.exit(1);
  });
}
