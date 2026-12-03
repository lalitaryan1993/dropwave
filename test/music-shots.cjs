// Screenshots of the Music page with the demo library (sample songs only), for design checks.
// Run: node test/music-shots.cjs [outDir] [filter]
// Each shot: a phone-sized window, light or dark, optional Hindi, and a script to reach the screen.
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'mobile', 'www');
const PORT = 48312;

const SHOTS = [
  { name: 'library-light', q: 'playing=1' },
  { name: 'library-dark', q: 'playing=1', dark: true },
  { name: 'library-hi-dark', q: 'playing=1&lang=hi', dark: true },
  { name: 'other-app', q: 'other=1' },
  { name: 'nowplaying', q: 'playing=1', run: '__music.openNP()' },
  { name: 'nowplaying-360', q: 'playing=1', w: 360, h: 740, run: '__music.openNP()' },
  { name: 'queue', q: 'playing=1', run: '__music.openNP(); setTimeout(() => document.querySelector("#npQueue").click(), 450)' },
  { name: 'eq', q: 'playing=1', dark: true, run: '__music.openNP(); setTimeout(() => document.querySelector("#npEq").click(), 450); setTimeout(() => document.querySelector("[data-preset=bass]")?.click(), 900)' },
  { name: 'sleep', q: 'playing=1', run: '__music.openNP(); setTimeout(() => document.querySelector("#npSleep").click(), 450)' },
  { name: 'output', q: 'playing=1', run: 'document.querySelector("#out").click()' },
  { name: 'output-dark', q: 'playing=1&output=car', dark: true, run: 'document.querySelector("#out").click()' },
  { name: 'playlists', q: 'playing=1', run: 'document.querySelector("[data-tab=playlists]").click()' },
  { name: 'playlists-dark', q: 'playing=1', dark: true, run: 'document.querySelector("[data-tab=playlists]").click()' },
  { name: 'playlist', q: 'playing=1', run: 'document.querySelector("[data-tab=playlists]").click(); setTimeout(() => document.querySelector("[data-pl=pdemo2]").click(), 200)' },
  { name: 'playlist-hi', q: 'playing=1&lang=hi', run: 'document.querySelector("[data-tab=playlists]").click(); setTimeout(() => document.querySelector("[data-pl=pdemo]").click(), 200)' },
  { name: 'song-sheet', q: 'playing=1', run: 'setTimeout(() => document.querySelector("#songList [data-act=more]").click(), 200)' },
  { name: 'pick-songs', q: 'playing=1', dark: true, run: 'document.querySelector("[data-tab=playlists]").click(); setTimeout(() => document.querySelector("[data-pl=pdemo3]").click(), 200); setTimeout(() => document.querySelector("#vAdd").click(), 450); setTimeout(() => document.querySelectorAll("[data-pk]")[1]?.click(), 900); setTimeout(() => document.querySelectorAll("[data-pk]")[3]?.click(), 950)' },
  { name: 'album', q: 'playing=1', dark: true, run: 'document.querySelector("[data-tab=albums]").click(); setTimeout(() => document.querySelector(".album").click(), 200)' },
  { name: 'denied', q: 'stub=1' },
];

if (process.versions.electron) {
  const { app, BrowserWindow, nativeTheme } = require('electron');
  // Some Windows setups kill Chromium's helper processes when run from a tool shell: keep it in one.
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
  const out = process.env.SHOT_OUT;
  const list = JSON.parse(process.env.SHOT_LIST);
  app.whenReady().then(async () => {
    // One window for every shot: Chromium on some machines refuses a second renderer after the first closes.
    const win = new BrowserWindow({ width: 390, height: 844, show: false, frame: false, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
    let cur = '';
    win.webContents.on('console-message', (...a) => { const e = a[0]; const lvl = e?.level ?? a[1]; if (lvl === 'error' || lvl === 3) process.stdout.write(`  console (${cur}): ${e?.message ?? a[2]}
`); });
    win.webContents.on('render-process-gone', (_e, d) => process.stdout.write(`  renderer gone (${cur}): ${d.reason}
`));
    for (const s of list) {
      cur = s.name;
      nativeTheme.themeSource = s.dark ? 'dark' : 'light';
      win.setContentSize(s.w || 390, s.h || 844);
      try {
        await win.loadURL(`${process.env.SHOT_BASE}?${s.q || 'demo=1'}`);
        await new Promise((r) => setTimeout(r, 700));
        if (s.run) await win.webContents.executeJavaScript(s.run, true);
        await new Promise((r) => setTimeout(r, s.wait || 1500));
        const img = await win.webContents.capturePage();
        fs.writeFileSync(path.join(out, `${s.name}.png`), img.toPNG());
        process.stdout.write(`shot ${s.name}
`);
      } catch (e) { process.stdout.write(`FAILED ${s.name}: ${e.message}
`); }
    }
    app.exit(0);
  });
} else {
  const outDir = process.argv[2] || path.join(ROOT, 'reports', 'music-shots');
  const filter = process.argv[3];
  fs.mkdirSync(outDir, { recursive: true });
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2' };
  const server = http.createServer((req, res) => {
    const clean = decodeURIComponent(req.url.split('?')[0]);
    const file = path.join(WEB, clean);
    if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  server.listen(PORT, '127.0.0.1', () => {
    const list = SHOTS.filter((s) => !filter || s.name.includes(filter));
    const env = { ...process.env, SHOT_OUT: outDir, SHOT_LIST: JSON.stringify(list), SHOT_BASE: require('node:url').pathToFileURL(path.join(WEB, 'music.html')).href };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' });
    child.on('close', (code) => { server.close(); process.exit(code); });
  });
}
