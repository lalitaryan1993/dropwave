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
  { name: 'tv-4-library', lib: true, run: '' },
  { name: 'tv-5-movies', lib: true, run: `document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))` },
];

// The PC library: made-up films with drawn pictures.
const FILMS = ['The Last Monsoon', 'Paper Boats', 'Night Train to Jaipur', 'Two Cups of Chai', 'Mountain Road', 'Riya’s Birthday', 'Kite Season', 'Desert Stars', 'The Lighthouse', 'Goa Trip'];
const LIB = { roots: { pc: 'Living room PC', roots: ['Movies', 'Videos', 'Music', 'Photos'].map((name, i) => ({ name, i })) },
  list: { items: FILMS.map((n, i) => ({ type: 'video', name: `${n}.mkv`, path: `${n}.mkv`, size: 1.1e9 + i * 1.7e8, subs: i % 3 ? [{ path: 'a.srt', mime: 'text/plain', lang: 'en' }] : undefined })) } };
const picture = (name) => {
  const n = Math.max(0, FILMS.indexOf(name.replace(/\.mkv$/, ''))), h = [212, 18, 268, 32, 150, 330, 196, 245, 205, 172][n], x = 90 + n * 47;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="hsl(${h},60%,22%)"/><stop offset="1" stop-color="hsl(${(h + 45) % 360},75%,62%)"/></linearGradient></defs><rect width="640" height="360" fill="url(#s)"/><circle cx="${x}" cy="${120 + n % 3 * 25}" r="${34 + n % 4 * 8}" fill="hsl(${(h + 60) % 360},95%,85%)"/><path d="M0 ${250 - n * 4} L${120 + n * 12} ${165 + n * 3} L260 ${245 - n * 2} L${400 + n * 8} ${150 + n * 5} L640 ${255 - n * 3} V360 H0Z" fill="hsl(${h},45%,24%)"/><path d="M0 300 Q160 ${255 + n * 3} 330 295 T640 285 V360 H0Z" fill="hsl(${h},50%,13%)"/></svg>`;
};

// Stand-in for the native plugin.
const STUB = `(() => {
  const lib = location.search.includes('lib'), pc = { id: 'pc1', pc: 'Living room PC', url: location.origin, key: 'demo' };
  const recent = ['The Last Monsoon', 'Paper Boats'].map((t, i) => ({ title: t, key: \`pc1:0:\${t}.mkv\`, pos: [2900000, 5200000][i], dur: 7200000, thumb: \`/lib/thumb?p=\${encodeURIComponent(t + '.mkv')}\` }));
  const known = { ...(lib && { tvLibPcs: { pcs: { pc1: pc }, recent } }), tvHostStart: { name: 'Living room TV' }, tvGharBoard: {}, isTv: { tv: true } };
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
        await win.loadURL(`${base}/tvhome.html${s.lib ? '?lib' : ''}`);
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
    const lib = new URL(req.url, 'http://x');
    if (lib.pathname === '/lib/thumb') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); res.end(picture(lib.searchParams.get('p') || '')); return; }
    if (lib.pathname.startsWith('/lib/')) { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(LIB[lib.pathname.slice(5)] || {})); return; }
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
