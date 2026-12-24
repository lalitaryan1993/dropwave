// Store pictures with a headline: the PC app for the Microsoft Store (1920x1080) and the phone app for Google Play (1080x1920).
// They only frame real pictures of the app, made by the tests with demo data (SHOT=<folder>) and by scripts/play-shots.cjs.
// Run: node scripts/store-slides.cjs <pictures folder> <out folder> [name filter]
const path = require('node:path'), fs = require('node:fs'), { pathToFileURL } = require('node:url');
const ROOT = path.join(__dirname, '..');
// [name, headline, line below, picture, [x, y, w, h] of it, extra picture]
const PC = [
  ['pc-1-home', 'Your phone, on your PC', 'Notifications, calls, files, music and controls. All on your own Wi-Fi.', 'home/home-light.png', [0, 58, 1645, 1077]],
  ['pc-2-voice', 'Just say it', '“DropWave, find my phone.” In Hindi or English, without the internet.', 'vo2/voice-dark.png', [118, 135, 1075, 819], 'vo2/orb-armed.png', 'Optional module · Beta'],
  ['pc-3-ai', 'Your AI can use it too', 'Claude, Cursor or VS Code can ring the phone, send files and play on the TV.', 'ai/ai-dark.png', [118, 65, 1075, 889], '', 'Off until you turn it on'],
  ['pc-4-broken-screen', 'Phone screen dead?', 'Open it from the PC with a mouse, and copy your photos and files out.', 'bk/6-open.png', [120, 150, 1160, 830], '', 'Beta · Set it up before it breaks'],
  ['pc-5-reply', 'Reply. Copy codes. See it all.', 'Phone notifications and every PC tool, right on Home.', 'home/home-light-2.png', [130, 610, 1515, 500]],
  ['pc-6-second-screen', 'Phone apps in a window', 'Open them on the PC with mouse and keyboard, while the phone stays free.', 'home/screen2-apps.png', [0, 0, 1604, 1004]],
];
const PHONE = [
  ['phone-1-home', 'Phone, PC and TV.\nOne Wi-Fi.', 'store/play/1-home.png', [0, 0, 1080, 2400]],
  ['phone-2-send', 'Phone to phone,\nno internet', 'store/play/4-phone-to-phone.png', [0, 300, 1080, 2100]],
  ['phone-3-storage', 'Storage full?\nMove it to the PC', 'store/big/rescue/1-list.png', [0, 0, 1, 1]],
  ['phone-4-live', 'Go live on up to\n4 places at once', 'store/big/live/2-places.png', [0, .15, 1, .85], 'Beta · Needs the internet'],
  ['phone-5-tv-remote', 'Your TV remote,\nin your pocket', 'store/play/5-tv-remote.png', [0, 0, 1080, 2400]],
  ['phone-6-music', 'Your own songs,\nno ads', 'store/play/2-music-library.png', [0, 0, 1080, 2400]],
  ['phone-7-player', 'A player worth\nlooking at', 'store/play/3-music-now-playing.png', [0, 0, 1080, 2400]],
  ['phone-8-equalizer', 'Make it sound\nyour way', 'store/play/6-equalizer.png', [0, 0, 1080, 2400]],
];
const { app, BrowserWindow, nativeImage } = process.versions.electron ? require('electron') : {};
if (!app) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  require('node:child_process').spawn(require('electron'), [__filename, ...process.argv.slice(2).map((x) => x)], { env, stdio: 'inherit' }).on('close', (c) => process.exit(c));
} else {
  const [from, out, only = ''] = process.argv.slice(2), esc = (s) => s.replace(/&/g, '&amp;').replace(/\n/g, '<br>'), url = (f) => pathToFileURL(f).href;
  app.commandLine.appendSwitch('disable-gpu');
  const crop = (f, [x, y, w, h], W) => {
    const s = nativeImage.createFromPath(path.join(from, f)).getSize(); if (!s.width) throw new Error(`no ${f}`);
    if (w <= 1) { x *= s.width; w *= s.width; y *= s.height; h *= s.height; }
    const k = W / w; return { h: Math.round(h * k), css: `background:url('${url(path.join(from, f))}') ${-x * k}px ${-y * k}px / ${s.width * k}px ${s.height * k}px no-repeat` };
  };
  const head = `<!doctype html><meta charset="utf-8"><style>@font-face{font-family:J;src:url("${url(path.join(ROOT, 'electron/web/fonts/jakarta.woff2'))}");font-weight:200 800}
*{box-sizing:border-box;margin:0}body{position:relative;overflow:hidden;color:#fff;font-family:J,system-ui;background:radial-gradient(60% 60% at 88% 12%,rgba(109,93,252,.55),transparent 70%),radial-gradient(55% 55% at 5% 100%,rgba(25,181,216,.4),transparent 70%),#0a0d1b}
h1{font-weight:800;letter-spacing:-.035em;line-height:1.08}p{color:#c4cae2;line-height:1.45}.brand{display:flex;align-items:center;font-weight:700}.tag{display:inline-block;border-radius:99px;font-weight:700;background:#7ff0d2;color:#06281f}
.shot{position:absolute;box-shadow:0 40px 100px -20px rgba(0,0,0,.75),0 0 0 1px rgba(255,255,255,.12)}</style>`;
  const icon = url(path.join(ROOT, 'electron/web/icon-512.png'));
  const pc = ([, t, sub, f, box, extra, tag]) => {
    const wide = box[2] / box[3] > 2.4, W = wide ? 1720 : 1210, c = crop(f, box, W), H = Math.min(c.h, wide ? 640 : 900), e = extra && crop(extra, [225, 30, 315, 130], 560);
    const text = `<div style="position:absolute;left:100px;top:${wide ? 90 : 210}px;width:${wide ? 1500 : 490}px"><div class="brand" style="font-size:28px;margin-bottom:${wide ? 26 : 56}px"><img src="${icon}" style="width:52px;border-radius:15px;margin-right:16px">DropWave Hub</div><h1 style="font-size:${wide ? 72 : 68}px">${esc(t)}</h1><p style="font-size:29px;margin-top:24px">${esc(sub)}</p>${tag ? `<span class="tag" style="font-size:21px;padding:10px 20px;margin-top:32px">${esc(tag)}</span>` : ''}</div>`;
    return `${head}<body style="width:1920px;height:1080px">${text}<div class="shot" style="${wide ? `left:100px;top:${1080 - H - 60}px` : `left:640px;top:${(1080 - H) / 2}px`};width:${W}px;height:${H}px;border-radius:26px;${c.css}"></div>${e ? `<div class="shot" style="left:90px;bottom:80px;width:490px;height:${Math.round(e.h * .875)}px;border-radius:24px;${crop(extra, [225, 30, 315, 130], 490).css}"></div>` : ''}`;
  };
  const phone = ([, t, f, box, tag]) => {
    const c = crop(f, box, 800), H = Math.min(c.h, 1500);
    return `${head}<body style="width:1080px;height:1920px;text-align:center"><h1 style="font-size:88px;margin-top:100px">${esc(t)}</h1>${tag ? `<span class="tag" style="font-size:30px;padding:12px 28px;margin-top:30px">${esc(tag)}</span>` : ''}<div class="shot" style="left:126px;top:${tag ? 470 : 380}px;width:828px;height:1700px;border-radius:78px;background:#05060c;padding:14px"><div style="width:800px;height:${H}px;border-radius:64px 64px 0 0;${c.css}"></div></div>`;
  };
  fs.mkdirSync(out, { recursive: true });
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: 1920, height: 1080, show: false, frame: false, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
    for (const [list, make, w, h] of [[PC, pc, 1920, 1080], [PHONE, phone, 1080, 1920]]) for (const s of list.filter((x) => x[0].includes(only))) try {
      const page = path.join(out, '_page.html'); fs.writeFileSync(page, make(s)); win.setContentSize(w, h); await win.loadFile(page); await new Promise((r) => setTimeout(r, 700));
      fs.writeFileSync(path.join(out, `${s[0]}.png`), (await win.webContents.capturePage()).crop({ x: 0, y: 0, width: w, height: h }).toPNG()); console.log('made', s[0]);
    } catch (e) { console.log('FAILED', s[0], e.message); }
    fs.rmSync(path.join(out, '_page.html'), { force: true }); app.exit(0);
  });
}
