// Headless check of game capture in the phone screen window, with the demo stream (a made-up
// game drawn and H.264-encoded in the window; no phone, no real screen). Uses the built app
// (dist/, run `npm run build` first), the real preload and the real recorder (electron/capture.cjs).
// Checks: the picture fills the window with Fill + Remove black bars, capture mode hides every bar,
// recording and the replay buffer make MP4s that play (picture and sound), screenshots, and the
// narrow window. Run: node test/capture-ui.test.cjs     (SHOTS=<folder> also saves screenshots)
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.join(__dirname, '..');

if (!process.versions.electron) {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) { console.error('Run `npm run build` first'); process.exit(1); }
  const electron = require('electron');
  const r = spawnSync(electron, [__filename], { stdio: 'inherit', env: { ...process.env, ELECTRON_ENABLE_LOGGING: '' } });
  process.exit(r.status ?? 1);
}

const { app, BrowserWindow, ipcMain } = require('electron');
// The window is shown off screen (a hidden one doesn't lay out or paint, so screenshots go stale).
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
const assert = require('node:assert/strict');
const { createCapture } = require(path.join(ROOT, 'electron', 'capture.cjs'));
const { parseBoxes } = require(path.join(ROOT, 'electron', 'mp4.cjs'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dwcapui-'));
app.setPath('userData', path.join(tmp, 'profile'));
const shots = process.env.SHOTS || '';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let win = null;
const capture = createCapture({ dir: () => path.join(tmp, 'Captures'), push: (_id, s) => win?.webContents.send('capture-state', s), askKey: () => {} });

function stubs() {
  ipcMain.handle('state', () => ({ settings: { language: 'en' } }));
  ipcMain.handle('vcam:status', () => ({ status: 'installed', on: false }));
  ipcMain.handle('win:top', (_e, on) => !!on);
  ipcMain.handle('win:ctl', (e, what, a, b) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (what === 'size') w.setContentSize(a, b);
    if (what === 'full') w.setFullScreen(a == null ? !w.isFullScreen() : !!a);
    return { full: w.isFullScreen(), max: w.isMaximized() };
  });
  ipcMain.handle('mirror:shot', (_e, name, dataUrl) => {
    const f = path.join(tmp, `Screenshot ${name}.png`);
    fs.writeFileSync(f, Buffer.from(String(dataUrl).split(',')[1], 'base64'));
    return f;
  });
  ipcMain.handle('shell:show', () => {});
  ipcMain.handle('mirror:quality', (_e, q) => ({ live: false, quality: q }));
  for (const ch of ['mirror:probe', 'mirror:key', 'cap:hotkeys', 'mirror:ready', 'vcam:frame']) ipcMain.on(ch, () => {});
  capture.open('demo');
  ipcMain.on('demo:frame', (_e, type, pts, data) => capture.video('demo', type, pts, Buffer.from(data)));
  ipcMain.handle('cap:state', () => capture.state('demo'));
  ipcMain.handle('cap:rec', (_e, on, name) => (on ? capture.recStart('demo', name) : capture.recStop('demo')));
  ipcMain.handle('cap:replay', (_e, s) => capture.replay('demo', s));
  ipcMain.handle('cap:replay-save', (_e, name) => capture.saveReplay('demo', name));
  ipcMain.on('cap:audio-config', (_e, cfg) => capture.audioConfig('demo', cfg));
  ipcMain.on('cap:audio', (_e, data, pts, dur) => capture.audio('demo', data, pts, dur));
}

// Plays an MP4 in a window: duration, size, and whether sound was decoded.
async function probe(file) {
  const w = new BrowserWindow({ show: false, width: 640, height: 360, webPreferences: { backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
  const page = path.join(tmp, 'probe.html');
  fs.writeFileSync(page, '<video id=v muted></video>');
  await w.loadFile(page);
  const r = await w.webContents.executeJavaScript(`new Promise((res) => {
    const v = document.getElementById('v');
    v.onerror = () => res({ error: v.error && v.error.message || 'error' });
    v.onloadedmetadata = () => { v.play(); setTimeout(() => res({ duration: v.duration, w: v.videoWidth, h: v.videoHeight, frames: v.getVideoPlaybackQuality().totalVideoFrames, audio: v.webkitAudioDecodedByteCount }), 1500); };
    v.src = ${JSON.stringify('file:///' + file.replace(/\\/g, '/'))};
  })`, true);
  w.destroy();
  return r;
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  let failed = false;
  const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed = true; console.error(`✗ ${name}\n`, e.message); } };
  try {
    stubs();
    win = new BrowserWindow({ x: -5000, y: -5000, width: 1600, height: 900, show: false, focusable: false, skipTaskbar: true, frame: false, backgroundColor: '#000', webPreferences: { preload: path.join(ROOT, 'electron', 'preload.cjs'), contextIsolation: true, sandbox: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    const errors = [];
    win.webContents.on('console-message', (...a) => { const e = a[0]; const level = e?.level ?? a[1]; const msg = e?.message ?? a[2]; if (process.env.DEBUGLOG) console.log('[page]', level, msg); if (level === 'error' || level === 3) errors.push(msg); });
    await win.loadFile(path.join(ROOT, 'dist', 'index.html'), { hash: 'mirror=demo&name=Demo phone&demo=1' });
    win.showInactive(); win.setPosition(-5000, -5000);
    const js = (code) => win.webContents.executeJavaScript(code, true);
    const shot = async (n) => { if (shots) fs.writeFileSync(path.join(shots, `capture-${n}.png`), (await win.webContents.capturePage()).toPNG()); };
    const key = async (k, mods = ['control']) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await wait(150); };
    const click = async (label) => {
      const ok = await js(`(() => { const t = ${JSON.stringify(label)}; const b = [...document.querySelectorAll('button')].find((x) => x.title.startsWith(t) || x.textContent.trim().startsWith(t)); if (!b) return false; b.click(); return true; })()`);
      if (!ok) throw new Error(`no button “${label}”`);
      await wait(120);
      return ok;
    };
    // Brightness of the canvas in a column / row band (0..255), in canvas pixels.
    const bright = (x0, x1, y0, y1) => js(`(() => { const c = document.querySelector('canvas'); const g = c.getContext('2d'); const W = c.width, H = c.height;
      const d = g.getImageData(Math.round(${x0} * W), Math.round(${y0} * H), Math.max(1, Math.round((${x1} - ${x0}) * W)), Math.max(1, Math.round((${y1} - ${y0}) * H))).data;
      let s = 0; for (let i = 0; i < d.length; i += 4) s += (d[i] + d[i + 1] + d[i + 2]) / 3; return s / (d.length / 4); })()`);
    await win.webContents.executeJavaScript('localStorage.clear()', true);
    await win.webContents.insertCSS('*, *::before, *::after { transition: none !important; animation-duration: 0s !important; }'); // a hidden window doesn't run transitions
    // The demo encoder takes a moment to start: wait for the picture (up to 15 s), then a little more.
    for (let i = 0; i < 60 && !(await js('/\d+ fps/.test(document.body.innerText)')); i++) await wait(250);
    await wait(1500);

    const t1 = await js('document.body.innerText');
    check('the demo stream shows, with stats', () => { assert.match(t1, /Demo phone/); assert.match(t1, /1280×576 · \d+ fps/); });
    const fps = Number((t1.match(/(\d+) fps/) || [])[1]);
    check('frames keep coming', () => assert.ok(fps >= 20, `fps ${fps}`));
    // Default "Fit": the game's own black bars show at the sides.
    const edgeFit = await bright(0, 0.03, 0.3, 0.7);
    check('fit: the game’s side bars are black', () => assert.ok(edgeFit < 8, String(edgeFit)));
    await shot('1-fit');

    // Picture: Fill + Remove black bars
    assert.ok(await click('Game capture'));
    await wait(400);
    await shot('2-panel');
    await click('Fill'); await click('Remove black bars');
    await wait(2600);
    await click('Close (Ctrl+G)');
    await wait(300);
    const edgeFill = await bright(0, 0.03, 0.3, 0.7), topFill = await bright(0.3, 0.7, 0, 0.02);
    check('fill + remove black bars: picture to every edge', () => { assert.ok(edgeFill > 20, `left ${edgeFill}`); assert.ok(topFill > 20, `top ${topFill}`); });
    await shot('3-fill-no-bars');

    // Screenshot at the phone's resolution, with the crop
    await key('S');
    await wait(600);
    const png = fs.readdirSync(tmp).find((f) => f.endsWith('.png'));
    check('screenshot saved, black bars cut', () => {
      assert.ok(png, 'a PNG');
      const b = fs.readFileSync(path.join(tmp, png));
      const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
      assert.ok(w < 1280 && w > 1000 && h === 576, `${w}×${h}`);
    });

    // Capture mode: every bar hides after a moment
    await click('Game capture'); await click('Show stats on the picture'); await click('Close (Ctrl+G)');
    await key('H');
    await wait(3200);
    const hidden = await js(`[document.querySelector('button[title^="Minimize"]').closest('.drag'), document.querySelector('button[title^="Back"]').closest('.h-14')].map((el) => getComputedStyle(el).opacity)`);
    check('capture mode hides the title bar and the buttons', () => assert.deepEqual(hidden.map(Number), [0, 0]));
    await shot('4-capture-mode');

    // Record ~3 s
    await key('R');
    await wait(3500);
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 800, y: 450 });
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 820, y: 460 });
    await wait(300);
    const recText = await js('document.body.innerText');
    check('recording shows a timer', () => assert.match(recText, /REC 0:0[2-4]/));
    await shot('5-recording');
    await key('R');
    await wait(800);
    const mp4s = () => fs.existsSync(path.join(tmp, 'Captures')) ? fs.readdirSync(path.join(tmp, 'Captures')).filter((f) => f.endsWith('.mp4')) : [];
    const recFile = mp4s().find((f) => !f.startsWith('Replay'));
    check('recording saved as MP4', () => assert.ok(recFile, mp4s().join(', ')));
    if (recFile) {
      const f = path.join(tmp, 'Captures', recFile);
      const tree = parseBoxes(fs.readFileSync(f));
      check('MP4 has picture and sound tracks', () => assert.equal(tree.find((n) => n.type === 'moov').children.filter((n) => n.type === 'trak').length, 2));
      const p = await probe(f);
      check('the recording plays', () => { assert.ok(!p.error, p.error); assert.ok(p.duration > 2.5 && p.duration < 6.5, `duration ${p.duration}`); assert.equal(p.w, 1280); assert.equal(p.h, 576); assert.ok(p.frames > 10, `frames ${p.frames}`); assert.ok(p.audio > 0, 'sound decoded'); });
    }

    // Replay buffer: 15 s, save after ~4 s
    await js(`[...document.querySelectorAll('button')].find((b) => b.title.startsWith('Replay buffer')).click()`); // turns it on (30 s)
    await wait(4500);
    await key('B');
    await wait(1000);
    const rep = mp4s().find((f) => f.startsWith('Replay'));
    check('replay saved', () => assert.ok(rep));
    if (rep) {
      const p = await probe(path.join(tmp, 'Captures', rep));
      check('the replay plays', () => { assert.ok(!p.error, p.error); assert.ok(p.duration > 2 && p.duration < 7, `duration ${p.duration}`); assert.ok(p.audio > 0, 'sound'); });
    }

    // Leave capture mode; the bars while recording
    await key('H');
    await key('R');
    await wait(2200);
    await shot('5b-recording-bars');
    await key('R');
    await wait(500);
    // Narrow portrait window with the sheet open
    win.setContentSize(430, 880);
    await wait(500);
    await click('Game capture');
    await wait(500);
    const narrow = await js('document.querySelector("aside").getBoundingClientRect().width');
    check('the sheet fits a narrow window', () => assert.ok(narrow <= 430, String(narrow)));
    await shot('6-narrow-sheet');
    await click('Close (Ctrl+G)');
    await wait(300);
    const bar = await js(`(() => { const t = document.querySelector('button[title^="Back"]').closest('.h-14'); return { sw: t.scrollWidth, cw: t.clientWidth }; })()`);
    check('the buttons fit a narrow window', () => assert.ok(bar.sw <= bar.cw, JSON.stringify(bar)));
    await shot('7-narrow');
    check('no errors in the window', () => assert.deepEqual(errors.filter((e) => !/Autofill|DevTools|Electron Security/.test(e)), []));
  } catch (e) {
    failed = true; console.error(e);
  }
  await wait(300);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch {}
  console.log(failed ? 'capture-ui: FAILED' : 'capture-ui: passed');
  app.exit(failed ? 1 : 0);
});
