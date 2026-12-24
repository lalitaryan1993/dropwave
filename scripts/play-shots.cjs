// Google Play store graphics for the "play" build: phone screenshots (1080x2400) and the feature graphic (1024x500).
// Renders the REAL pages from mobile/www in Electron (offscreen), with a stand-in for the native plugins and demo data only.
// Run: node scripts/play-shots.cjs [outDir] [filter]      (default outDir: release/play-store)
const path = require('node:path');
const http = require('node:http');
const fs = require('node:fs');
const { spawn } = require('node:child_process');

const ROOT = path.join(__dirname, '..');
const WEB = path.join(ROOT, 'mobile', 'www');
const PLAY_FLAVOR = path.join(ROOT, 'mobile', 'android', 'app', 'src', 'play', 'assets', 'public', 'flavor.js');
const PORT = 48331;

// Raw phone screens: page + query + script to reach the screen. All rendered in play mode.
const SCREENS = [
  { name: '1-home', page: 'index.html', q: 'x=1', wait: 1200, run: 'document.querySelector(".cat.soon")?.remove(); document.querySelector("#vaultAdd")?.remove(); const h = document.querySelector("#scanhint"); if (h) h.textContent = "Open DropWave on your PC first. Your phone and PC must be on the same Wi-Fi."' },
  { name: '2-music-library', page: 'music.html', q: 'playing=1' },
  { name: '3-music-now-playing', page: 'music.html', q: 'playing=1', run: '__music.openNP()' },
  { name: '4-phone-to-phone', page: 'p2p.html', q: 'x=1', wait: 1500, run: 'window.scrollTo(0, 250)' },
  { name: '5-tv-remote', page: 'tv.html', q: 'x=1', wait: 1200, run: 'document.querySelector("#saved [data-go]").click(); setTimeout(() => { const a = document.querySelector("#apps"); a.previousElementSibling.style.display = "none"; a.style.display = "none"; }, 400)' },
  { name: '6-equalizer', page: 'music.html', q: 'playing=1', dark: true, run: '__music.openNP(); setTimeout(() => document.querySelector("#npEq").click(), 450); setTimeout(() => document.querySelector("[data-preset=bass]")?.click(), 900)' },
];

// Made-up songs for the store shots, so no real song, artist or brand name shows on Play.
const SHOT_SONGS = [
  ['Monsoon Letters', 'Aarav Sen', 'City of Rain', 268, 2022], ['Chai at Midnight', 'Mira Kapoor', 'Late Trains', 262, 2013],
  ['Paper Boats', 'Aarav Sen', 'City of Rain', 261, 2022], ['Golden Hour', 'Neel & Tara', 'Rooftops', 200, 2023],
  ['Slow Highway', 'Kabir Rao', 'Long Drive', 204, 2023], ['Little Lanterns', 'Ira Sharma', 'Festival Nights', 300, 2009],
  ['Window Seat', 'Mira Kapoor', 'Late Trains', 284, 2019], ['Neon Bazaar', 'The Dhol Collective', 'Neon Bazaar', 230, 2021],
  ['Blue Mango Sky', 'Neel & Tara', 'Rooftops', 234, 2023], ['Sunday Morning', 'Ira Sharma', 'Festival Nights', 226, 2024],
  ['Old Radio', 'Kabir Rao', 'Long Drive', 236, 2023], ['Rangoli', 'The Dhol Collective', 'Neon Bazaar', 234, 2023],
  ['Quiet Streets', 'Aarav Sen', 'City of Rain', 190, 2024], ['Saffron Clouds', 'Tara Mehta', 'Saffron', 232, 2023],
  ['Home by Ten', 'Tara Mehta', 'Saffron', 217, 2024], ['Firefly Dance', 'Sahil & Co.', 'Wedding Season', 189, 2024],
  ['Baraat Beats', 'Sahil & Co.', 'Wedding Season', 212, 2024], ['Hill Station', 'Mira Kapoor', 'Late Trains', 322, 2007],
  ['River Song', 'Ira Sharma', 'Festival Nights', 471, 2011], ['Kite Season', 'Neel & Tara', 'Rooftops', 322, 2013],
  ['Postcards', 'Kabir Rao', 'Long Drive', 214, 2017], ['Starlit Terrace', 'Aarav Sen', 'City of Rain', 262, 2014],
  ['Morning Raga', 'Tara Mehta', 'Saffron', 345, 2015], ['Two Cups', 'Mira Kapoor', 'Late Trains', 301, 2015],
  ['Silver Bangles', 'Sahil & Co.', 'Wedding Season', 336, 2016], ['Autumn Ghats', 'Ira Sharma', 'Festival Nights', 281, 2016],
  ['Lemon Trees', 'Neel & Tara', 'Rooftops', 234, 2017], ['After the Rain', 'Aarav Sen', 'City of Rain', 268, 2016],
  ['Moonlit Yard', 'Kabir Rao', 'Long Drive', 289, 2016], ['Desert Wind', 'The Dhol Collective', 'Neon Bazaar', 348, 2016],
  ['Mehendi Night', 'Sahil & Co.', 'Wedding Season', 302, 2019], ['Lost in Jaipur', 'Tara Mehta', 'Saffron', 336, 2019],
  ['First Light', 'Ira Sharma', 'Festival Nights', 291, 2019], ['Ocean Road', 'Kabir Rao', 'Long Drive', 237, 2019],
  ['Hello Again', 'Mira Kapoor', 'Late Trains', 371, 2019], ['Marigold', 'Tara Mehta', 'Saffron', 219, 2019],
  ['City Lights', 'Neel & Tara', 'Rooftops', 260, 2017], ['Drum Circle', 'The Dhol Collective', 'Neon Bazaar', 240, 2017],
  ['Last Metro', 'Aarav Sen', 'City of Rain', 216, 2019], ['Dance Floor', 'Sahil & Co.', 'Wedding Season', 219, 2020],
];
const demoJs = () => fs.readFileSync(path.join(WEB, 'music-demo.js'), 'utf8')
  .replace(/const SONGS = \[[\s\S]*?\n  \];/,'const SONGS = ' + JSON.stringify(SHOT_SONGS) + ';')
  .replaceAll('JBL Flip 6', 'Bluetooth speaker').replaceAll('Swift Audio', 'Car audio')
  .replace("'Pasoori'", "'Golden Hour'").replace("'Ali Sethi, Shae Gill'", "'Neel & Tara'").replace("'Spotify'", "'Music app'");

// Stand-in for the native plugins: every DropWave call answers with demo data.
const STUB = `(() => {
  const q = new URLSearchParams(location.search);
  const status = { battery: 82, charging: false, model: 'Demo Phone', android: '14', notifAccess: true, photosAccess: 'all', callsAccess: 'none', smsAccess: 'none', filesAccess: 'none', controlAccess: false, edition: 'play' };
  const known = { phoneStatus: status, p2pCheck: { missing: null, photos: 'all', contacts: true, name: 'Demo Phone' },
    p2pInfo: location.pathname.endsWith('p2p.html') ? { running: true, url: 'http://192.168.1.23:8080', mode: 'wifi', qrLink: '__QR__', pin: '', guests: [], sentBytes: 0,
      items: [['Beach-01.jpg', 3400000, 'photo'], ['Beach-02.jpg', 2900000, 'photo'], ['Beach-03.jpg', 3100000, 'photo'], ['Trip.mp4', 84000000, 'video'], ['Notes.pdf', 520000, 'file']].map(([name, size, kind], i) => ({ i, name, size, kind })) } : { items: [], running: false }, isTv: { tv: false }, takeShared: { files: [], text: '' }, localIps: { ips: [] },
    tvFind: { saved: [{ name: 'Living room TV', host: '192.168.1.40' }] } };
  const DropWave = new Proxy({}, { get: (_t, k) => {
    if (k === 'addListener') return () => Promise.resolve({ remove() {} });
    if (k === 'then') return undefined;
    return () => Promise.resolve(known[k] || {});
  } });
  const Plugins = { DropWave, App: { addListener: () => Promise.resolve({ remove() {} }) } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', convertFileSrc: (p) => p, Plugins };
  window.__plugins = Plugins;
  // the Home page's "now playing" card and a saved PC: the same demo player the Music page uses
  if (!location.pathname.endsWith('music.html')) {
    const x = new XMLHttpRequest(); x.open('GET', 'music-demo.js', false); x.send();
    (0, eval)(x.responseText);
    Plugins.DropWaveMusic = window.MusicDemo.create({ granted: true, playing: true });
    if (location.pathname.endsWith('index.html')) localStorage.setItem('dw_pcs', JSON.stringify([{ id: 'pc1', name: 'Living room PC', base: 'http://192.168.1.8:47823', lastUsed: 1 }]));
  }
})();`;

if (process.versions.electron) {
  const { app, BrowserWindow, nativeTheme } = require('electron');
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');
  const out = process.env.SHOT_OUT;
  const list = JSON.parse(process.env.SHOT_LIST);
  const base = process.env.SHOT_BASE;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1080, height: 2400, show: false, frame: false, useContentSize: true, webPreferences: { backgroundThrottling: false, offscreen: true } });
    let cur = '';
    win.webContents.on('console-message', (...a) => { const e = a[0]; const lvl = e?.level ?? a[1]; if (lvl === 'error' || lvl === 3) process.stdout.write(`  console (${cur}): ${e?.message ?? a[2]}\n`); });
    for (const s of list) {
      cur = s.name;
      try {
        nativeTheme.themeSource = s.dark ? 'dark' : 'light';
        win.setContentSize(s.w || 1080, s.h || 2400);
        if (s.kind === 'feature') {
          await win.loadURL(`${base}/${s.page}`);
          await wait(1500);
          const img = await win.webContents.capturePage();
          fs.writeFileSync(path.join(out, s.file), img.toPNG());
        } else {
          await win.loadURL(`${base}/${s.page}?${s.q}&flavor=play`);
          win.webContents.setZoomFactor(3);
          await win.webContents.insertCSS('::-webkit-scrollbar { display: none }');
          await wait(s.wait || 900);
          if (s.run) await win.webContents.executeJavaScript(s.run, true);
          await wait(1600);
          const img = (await win.webContents.capturePage()).crop({ x: 0, y: 0, width: 1080, height: 2400 }); // the window adds a 1px border
          fs.writeFileSync(path.join(out, `${s.name}.png`), img.toPNG());
        }
        process.stdout.write(`shot ${s.name}\n`);
      } catch (e) { process.stdout.write(`FAILED ${s.name}: ${e.message}\n`); }
    }
    // The feature graphic: a page that uses the screenshots just made (only when every screen was shot).
    if (process.env.SHOT_FEATURE) {
      cur = 'feature-graphic';
      try {
        nativeTheme.themeSource = 'dark';
        win.webContents.setZoomFactor(1);
        win.setContentSize(1024, 500);
        await win.loadURL(`${base}/store/feature.html`);
        await wait(1500);
        const img = (await win.webContents.capturePage()).crop({ x: 0, y: 0, width: 1024, height: 500 });
        fs.writeFileSync(path.join(out, 'feature-graphic.png'), img.toPNG());
        process.stdout.write('shot feature-graphic\n');
      } catch (e) { process.stdout.write(`FAILED feature-graphic: ${e.message}\n`); }
    }
    app.exit(0);
  });
} else {
  const outDir = path.resolve(process.argv[2] || path.join(ROOT, 'release', 'play-store'));
  const filter = process.argv[3];
  fs.mkdirSync(outDir, { recursive: true });
  let QR = '';
  const mime = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.woff2': 'font/woff2', '.css': 'text/css' };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const clean = decodeURIComponent(u.pathname);
    let file = path.join(WEB, clean);
    if (clean === '/flavor.js') file = PLAY_FLAVOR;
    else if (clean.startsWith('/out/')) file = path.join(outDir, clean.slice(5));
    else if (clean.startsWith('/store/')) file = path.join(__dirname, 'play-store', clean.slice(7));
    else if (clean === '/icon-512.png') file = path.join(ROOT, 'electron', 'web', 'icon-512.png');
    if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': mime[path.extname(file)] || 'application/octet-stream' });
    if (file.endsWith('.html') && !clean.startsWith('/store/')) { res.end(fs.readFileSync(file, 'utf8').replace('<head>', `<head><script>${STUB.replace('__QR__', QR)}</script>`)); return; }
    if (clean === '/music-demo.js') { const js = demoJs(); if (!js.includes('Monsoon Letters')) throw new Error('demo songs not replaced'); res.end(js); return; }
    fs.createReadStream(file).pipe(res);
  });
  require('qrcode').toDataURL('http://192.168.1.23:8080', { margin: 1, width: 300 }).then((u) => { QR = u; }).then(() => server.listen(PORT, '127.0.0.1', () => {
    const list = SCREENS.filter((s) => !filter || s.name.includes(filter));
    const env = { ...process.env, SHOT_OUT: outDir, SHOT_LIST: JSON.stringify(list), SHOT_BASE: `http://127.0.0.1:${PORT}`, SHOT_FEATURE: filter ? '' : '1' };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' });
    child.on('close', (code) => { server.close(); process.exit(code); });
  }));
}
