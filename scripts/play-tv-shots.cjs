// Google Play graphics for the Android TV track: TV screenshots (1920x1080) and the TV banner (1280x720).
// Renders the REAL TV page (mobile/www/tvhome.html) in Electron (offscreen), with a stand-in for the
// native plugin and demo data only.
// Run: node scripts/play-tv-shots.cjs [outDir]      (default outDir: release/play-store/tv)
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'mobile', 'www');
const PORT = 48332;

const now = Date.now();
const item = (id, list, text, qty = '') => ({ id, list, text, qty, by: 'Mom', at: now });
const BOARD = { rev: 3, items: [
  item('s1', 'shop', 'Milk', '2 L'), item('s2', 'shop', 'Tomatoes', '1 kg'), item('s3', 'shop', 'Atta', '5 kg'),
  item('s4', 'shop', 'Bread'), item('s5', 'shop', 'Paneer', '250 g'), item('s6', 'shop', 'Bananas', '1 dozen'),
  item('t1', 'todo', 'Pay the electricity bill'), item('t2', 'todo', 'Recharge the Wi-Fi'), item('t3', 'todo', 'Pick up Riya from tuition at 6'),
  item('n1', 'note', 'Guests coming on Sunday for lunch'),
] };

// TV screens: what to run on the page before the shot.
const SCREENS = [
  { name: 'tv-1-ready', run: '' },
  { name: 'tv-2-family-board', run: `dwTvDemo.showBoard(${JSON.stringify({ board: BOARD, pc: 'Living room PC' })})` },
  { name: 'tv-3-announcement', run: `dwTvDemo.showBoard(${JSON.stringify({ board: BOARD, pc: 'Living room PC' })}); dwTvDemo.announce({ phrase: 'food', text: 'खाना तैयार है', alt: 'Food is ready', tone: 'food', from: 'Mom’s phone' })` },
];

// Stand-in for the native plugin.
const STUB = `(() => {
  const known = { tvHostStart: { name: 'Living room TV' }, tvGharBoard: {}, isTv: { tv: true } };
  const DropWave = new Proxy({}, { get: (_t, k) => {
    if (k === 'addListener') return () => Promise.resolve({ remove() {} });
    if (k === 'then') return undefined;
    return () => Promise.resolve(known[k] || {});
  } });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { DropWave, App: { addListener: () => Promise.resolve({ remove() {} }) } } };
})();`;

if (process.versions.electron) {
  const { app, BrowserWindow } = require('electron');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
  const out = process.env.SHOT_OUT;
  const base = process.env.SHOT_BASE;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const shot = async (win, file, w, h) => fs.writeFileSync(path.join(out, file), (await win.webContents.capturePage()).crop({ x: 0, y: 0, width: w, height: h }).toPNG());
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1920, height: 1080, show: false, frame: false, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
    win.webContents.on('console-message', (...a) => { const e = a[0]; const lvl = e?.level ?? a[1]; if (lvl === 'error' || lvl === 3) process.stdout.write(`  console: ${e?.message ?? a[2]}\n`); });
    for (const s of SCREENS) {
      try {
        win.setContentSize(1920, 1080);
        await win.loadURL(`${base}/tvhome.html`);
        await wait(1200);
        if (s.run) await win.webContents.executeJavaScript(s.run, true);
        await wait(1400);
        await shot(win, `${s.name}.png`, 1920, 1080);
        process.stdout.write(`shot ${s.name}\n`);
      } catch (e) { process.stdout.write(`FAILED ${s.name}: ${e.message}\n`); }
    }
    try {
      win.setContentSize(1280, 720);
      await win.loadURL(`${base}/store/tv-banner.html`);
      await wait(1200);
      await shot(win, 'tv-banner.png', 1280, 720);
      process.stdout.write('shot tv-banner\n');
    } catch (e) { process.stdout.write(`FAILED tv-banner: ${e.message}\n`); }
    app.exit(0);
  });
} else {
  const outDir = path.resolve(process.argv[2] || path.join(ROOT, 'release', 'play-store', 'tv'));
  fs.mkdirSync(outDir, { recursive: true });
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webp': 'image/webp' };
  const server = http.createServer((req, res) => {
    const clean = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    let file = path.join(WEB, clean);
    if (clean.startsWith('/store/')) file = path.join(__dirname, 'play-store', clean.slice(7));
    else if (clean === '/icon-512.png') file = path.join(ROOT, 'electron', 'web', 'icon-512.png');
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    if (clean === '/tvhome.html') { res.end(fs.readFileSync(file, 'utf8').replace('<head>', `<head><script>${STUB}</script>`)); return; }
    fs.createReadStream(file).pipe(res);
  });
  server.listen(PORT, '127.0.0.1', () => {
    const env = { ...process.env, SHOT_OUT: outDir, SHOT_BASE: `http://127.0.0.1:${PORT}` };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' });
    child.on('close', (code) => { server.close(); process.exit(code); });
  });
}
