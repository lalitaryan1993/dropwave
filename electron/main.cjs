const { app, BrowserWindow, ipcMain, dialog, shell, Tray, Menu, Notification, nativeImage, nativeTheme, clipboard, session, desktopCapturer, globalShortcut, protocol } = require('electron');

// Calls/screen sharing stay on the local network: offer real LAN addresses instead of
// mDNS ".local" names, which some phones can't resolve.
app.commandLine.appendSwitch('disable-features', 'WebRtcHideLocalIpsWithMdns');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');
const QRCode = require('qrcode');
const { Engine, localIPv4s, collectFiles, DEFAULT_TCP_PORT } = require('./engine.cjs');
const { WebShare, DEFAULT_WEB_PORT } = require('./webshare.cjs');
const { createOwnWifi, newWifi, PREFIX: OWN_PREFIX } = require('./ownwifi.cjs');
const { wifiQrText, stop: stopHotspot } = require('./hotspot.cjs');
const { createMonitor, clean: cleanMonitor } = require('./monitor.cjs');
const { loadOrCreate: loadOrCreateTls } = require('./tls.cjs');
const { RemoteInput } = require('./input.cjs');
const { PhoneHub } = require('./phone.cjs');
const { UsbLink } = require('./usb.cjs');
const { setupDocs } = require('./docs.cjs');
const { setupPrintShop } = require('./printshop.cjs');
const { setupCollector } = require('./collector.cjs');
const { setupExam } = require('./exam.cjs');
const { setupGhar } = require('./ghar.cjs');
const { setupTvLib } = require('./tvlib.cjs');
const { setupHisab } = require('./hisab.cjs');
const { setupBills } = require('./bills.cjs');
const { setupKit } = require('./kit.cjs');
const { Flow } = require('./flow.cjs');
const { setupAi } = require('./ai.cjs');
const { setupVoice } = require('./voice.cjs');
const { createOrb } = require('./orb.cjs');
const clip = require('./clip.cjs');
const received = require('./received.cjs');
// dwfile:// serves received files to the built-in viewer; must be registered before 'ready'.
received.registerScheme(protocol);

// Remote control: off unless the user allows it for the screen share that is running now.
const remoteInput = new RemoteInput();
let controlOn = false;
let phoneHub = null;
const diagnostics = require('./diagnostics.cjs');
const { NetWatch } = require('./netwatch.cjs');

// ---- profiles (lets two copies run on one PC for testing) ----
const PROFILE = process.env.DROPWAVE_PROFILE;
if (PROFILE) app.setPath('userData', `${app.getPath('userData')}-${PROFILE}`);
const DEV_URL = process.env.VITE_DEV_SERVER_URL;
const START_HIDDEN = process.argv.includes('--hidden');

if (!PROFILE && !app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}
// ---- start screen (native/splash) ----
// Up at once; DropWave's own window needs Chromium's helper processes first, and where an antivirus checks
// each of them that takes many seconds with nothing to see.
let splash = null;
function endSplash() { try { splash?.stdin.end(); } catch { /* gone already */ } splash = null; }
if (process.platform === 'win32' && !START_HIDDEN) {
  const exe = app.isPackaged ? path.join(process.resourcesPath, 'splash', 'DropWaveStart.exe') : path.join(__dirname, '..', 'build', 'splash', 'DropWaveStart.exe');
  if (fs.existsSync(exe)) {
    let dark = nativeTheme.shouldUseDarkColors;
    try { const t = JSON.parse(fs.readFileSync(path.join(app.getPath('userData'), 'settings.json'), 'utf8')).theme; if (t === 'dark' || t === 'light') dark = t === 'dark'; } catch { /* first start */ }
    try {
      splash = spawn(exe, [dark ? 'dark' : 'light'], { stdio: ['pipe', 'ignore', 'ignore'] });
      splash.on('error', () => { splash = null; });
      splash.stdin.on('error', () => {});
    } catch { splash = null; }
  }
}

// Only the installed app has a Start-menu shortcut with this ID. Setting it in dev makes the
// taskbar fall back to electron.exe's icon instead of the DropWave window icon.
if (app.isPackaged) app.setAppUserModelId('com.dropwave.app');

// ---- tiny JSON stores ----
const dataFile = (n) => path.join(app.getPath('userData'), n);
function load(name, fallback) {
  try { return { ...fallback, ...JSON.parse(fs.readFileSync(dataFile(name), 'utf8')) }; } catch { return fallback; }
}
function save(name, value) {
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(dataFile(name), JSON.stringify(value, null, 2));
}

let settings;
let history; // { items: [] }
let win = null;
let nextShareSource = null; // a screen/window id chosen for the next screen share
let tray = null;
let engine = null;
let web = null;
let printShop = null; // Print shop (printshop.cjs)
let collector = null; // Wedding / function photos (collector.cjs)
let exam = null; // Exam / government form helper (exam.cjs)
let ghar = null; // Home intercom and family board (ghar.cjs)
let tvlib = null; // PC library on DropWave TV (tvlib.cjs)
let hisab = null; // Roz ka hisab: milk, maid, newspaper register (hisab.cjs)
let bills = null; // Bills and recharges with reminders (bills.cjs); never reads SMS
let webError = null;
let netWatch = null; // opens the ports and searches again when the network changes (netwatch.cjs)
let usb = null; // USB cable link (adb reverse), started when settings.usb is on
let quitting = false;
const pendingRequests = new Map(); // requestId -> { resolve, request }
const active = new Map(); // transferId -> latest transfer object
const resend = new Map(); // outgoing transferId -> { peerId, paths }, so a failed send can be retried

function defaultSettings() {
  return {
    deviceId: crypto.randomUUID(),
    deviceName: os.hostname(),
    saveDir: path.join(app.getPath('downloads'), 'DropWave'),
    theme: 'system',
    autoStart: false,
    closeToTray: true,
    notifications: true,
    trusted: [], // [{ id, name }]
    autoAcceptTrusted: true,
    webEnabled: true,
    webPin: newPin(),
    identityKey: Engine.generateIdentityKey(), // this PC's long-term signing key (never leaves the PC)
    knownKeys: {}, // device id -> identity key, pinned on first contact
    accent: 'wave', // colour theme: wave, ocean, sunset, forest, graphite
    style: 'aurora', // look: aurora, frost (Windows Mica), petal, ink, dots
    language: 'en', // en | hi
    newsSeen: '', // the version whose "What's new" was shown last
    guideDone: false, // the first-time guide was shown (or DropWave was already in use before there was one)
    usb: false, // connect the phone over a USB cable too (needs adb + USB debugging)
    otpAutoCopy: true, // a new one-time code from the phone is copied here, and cleared after a minute
    clipSync: true, // copy on the phone, paste on the PC (and back) with the Android app
    phoneNotifs: true, // the phone's new notifications pop up on this PC too
    batteryFull: 80,   // tell me when a charging phone reaches this % (0 = off; 80, 85, 90, 100)
    batteryLow: 15,    // tell me when an unplugged phone falls to this % (0 = off; 10, 15, 20)
    remoteAllowed: [], // [{ id, name }] phones that may always use this PC's mouse and keyboard
    printKeepDays: 1,  // Print shop: delete customer files after this many days (0 = never)
    printShopName: '', // Print shop: the name shown on the counter QR
    printToken: '',    // Print shop: the counter link, made once so a printed poster keeps working
    printCounterOn: false, // Print shop: reopen the counter when DropWave starts
    printWifiMode: 'router', // Print shop: 'router' (the shop's Wi-Fi) or 'own' (this PC's Mobile hotspot)
    printWifiSsid: '', printWifiPass: '', // Print shop: this PC's own Wi-Fi name and password
    printPosterHost: '', // Print shop: the address printed on the last saved poster
    collectWifiMode: 'router', // Event photos: 'router' (the venue's Wi-Fi) or 'own' (this PC's Mobile hotspot)
    collectWifiSsid: '', collectWifiPass: '', // Event photos: this PC's own Wi-Fi name and password
  };
}

function newPin() { return String(crypto.randomInt(0, 1000000)).padStart(6, '0'); }

let sendToDevice = null; // send files to a peer (set in registerIpc; the AI apps use it too)
const allPeers = () => [...(engine ? engine.peerList() : []), ...(web ? web.clientList() : [])];

function webInfo() {
  const port = web?.port || Number(process.env.DROPWAVE_WEB_PORT) || DEFAULT_WEB_PORT;
  const ips = localIPv4s();
  const urls = ips.map((i) => `http://${i.address}:${port}`);
  return { enabled: settings.webEnabled && !!web, error: webError, port, pin: settings.webPin, urls, primary: urls[0] || null };
}

// ---- this PC's own Wi-Fi: phone and PC with no router ----
const ownWifi = createOwnWifi({
  exe: app.isPackaged ? path.join(process.resourcesPath, 'ownwifi', 'DropWaveWifi.exe') : path.join(__dirname, '..', 'build', 'ownwifi', 'DropWaveWifi.exe'),
  // The same name and password every time, so a phone that joined once knows it.
  wifi: () => { if (!settings.ownWifi?.pass) { settings.ownWifi = newWifi(); save('settings.json', settings); } return settings.ownWifi; },
  clients: () => (web ? web.clientList().filter((c) => String(c.ip || c.address || '').replace('::ffff:', '').startsWith(OWN_PREFIX)).length : 0),
  onChange: async () => push('ownwifi', await ownWifiState()),
});
let ownQr = { key: '' };
async function ownWifiState() {
  const s = ownWifi.state();
  if (!s.on) return s;
  const link = `http://${s.ip}:${webInfo().port}/?k=${settings.webPin}`, key = s.ssid + s.pass + link;
  if (ownQr.key !== key) {
    const qr = (t) => QRCode.toDataURL(t, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0b0d14', light: '#ffffff' } });
    ownQr = { key, qrWifi: await qr(wifiQrText(s.ssid, s.pass)), qrLink: await qr(link) };
  }
  return { ...s, qrWifi: ownQr.qrWifi, qrLink: ownQr.qrLink };
}

// PC Care: what slows this PC down, start-up, services, caches (care.cjs). Only the main window may use it.
let care = null;
function setupCare() {
  const store = !!process.windowsStore;
  care = require('./care.cjs').createCare({
    exe: app.isPackaged ? path.join(process.resourcesPath, 'care', 'DropWaveCare.exe') : path.join(__dirname, '..', 'build', 'care', 'DropWaveCare.exe'),
    file: dataFile('care.json'), store, push, trash: (p) => shell.trashItem(p),
  });
  const s = (v) => String(v ?? '').slice(0, 1200), names = (v) => (Array.isArray(v) ? v.slice(0, 40).map(s) : []);
  for (const [name, fn] of Object.entries({
    watch: (on) => care.watch(!!on), state: () => care.state(), startup: () => care.startup(), services: () => care.services(), junk: () => care.junk(),
    program: (what, key, part) => care.program(s(what), s(key), s(part)), trim: () => care.trim(), restart: () => care.restart(),
    drives: () => care.drives(), space: (d) => care.space(s(d)), 'space-stop': () => care.stopSpace(), folder: (p) => care.folder(names(p)), largest: () => care.largest(), 'to-bin': (p) => care.toBin(names(p)),
    show: (p) => { const f = care.pathOfParts(names(p)); if (f) shell.showItemInFolder(f); }, search: () => care.search(),
    'set-startup': (id, on) => care.setStartup(s(id), !!on), 'set-service': (n, to) => care.setService(s(n), s(to)), undo: (id) => care.undo(s(id)),
    clean: (ids) => care.clean(Array.isArray(ids) ? ids.map(s) : []),
    settings: (what) => shell.openExternal(what === 'storage' ? 'ms-settings:storagesense' : what === 'apps' ? 'ms-settings:appsfeatures' : 'ms-settings:startupapps'),
    icon: async (id) => { const p = care.pathOf(s(id)); return p ? app.getFileIcon(p, { size: 'normal' }).then((i) => i.toDataURL()).catch(() => '') : ''; },
  })) ipcMain.handle(`care:${name}`, (e, ...a) => { if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('Not allowed'); return fn(...a); });
}

// The floating PC monitor (RAM, network speed, which app uses what).
const appDark = () => settings.theme === 'dark' || (settings.theme === 'system' && nativeTheme.shouldUseDarkColors);
let monitor = null;
function setupMonitor() {
  monitor = createMonitor({
    electron: require('electron'),
    exe: app.isPackaged ? path.join(process.resourcesPath, 'monitor', 'DropWaveMonitor.exe') : path.join(__dirname, '..', 'build', 'monitor', 'DropWaveMonitor.exe'),
    get: () => settings.monitor,
    set: (c) => { settings.monitor = c; save('settings.json', settings); },
    language: () => settings.language || 'en', dark: appDark,
    openSettings: () => { showWindow(); push('open-view', 'monitor'); },
  });
  monitor.register();
  ipcMain.handle('monitor:set', (_e, patch) => {
    const c = monitor.apply(patch && typeof patch === 'object' ? patch : {});
    push('state', publicState());
    trayMenu();
    return c;
  });
}

const publicState = () => ({
  // Never hand the private identity key (or the key store) to the UI.
  settings: (({ identityKey: _k, knownKeys: _kk, ownWifi: _w, ai: _ai, ...rest }) => ({ ...rest, monitor: cleanMonitor(rest.monitor) }))(settings),
  me: {
    id: settings.deviceId, name: settings.deviceName, ips: localIPv4s().map((i) => i.address), port: engine?.port,
    platform: process.platform, fingerprint: engine?.fingerprint, mica: canMica(),
  },
  web: webInfo(),
  peers: allPeers(),
  transfers: [...active.values()],
  history: history.items,
  pending: [...pendingRequests.values()].map((p) => p.request),
  version: app.getVersion(),
});

const push = (channel, payload) => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
  // Phone updates also go to the call popup, and open / close it.
  if (channel === 'phone' || channel === 'phone-gone') callPopup(channel, payload);
};

// ---- call popup: a small window on top of everything while a phone rings or is on a call ----
let callWin = null;
function callPopup(channel, payload) {
  const calling = channel === 'phone' && payload?.call;
  if (callWin && !callWin.isDestroyed()) callWin.webContents.send(channel, payload);
  if (calling && (!callWin || callWin.isDestroyed())) {
    const { screen } = require('electron');
    const area = screen.getPrimaryDisplay().workArea;
    callWin = new BrowserWindow({
      width: 540, height: 130, x: area.x + area.width - 556, y: area.y + 16,
      frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, show: false, transparent: true, hasShadow: false,
      backgroundColor: '#00000000', title: 'Call · DropWave Hub', icon: iconPath(),
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false },
    });
    callWin.setAlwaysOnTop(true, 'screen-saver');
    const hash = `callwin=${encodeURIComponent(payload.id)}`;
    if (DEV_URL) callWin.loadURL(`${DEV_URL}#${hash}`); else callWin.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash });
    callWin.webContents.on('will-navigate', (e) => e.preventDefault());
    callWin.once('ready-to-show', () => callWin?.showInactive());
    callWin.on('closed', () => { callWin = null; });
  } else if (!calling && callWin && !callWin.isDestroyed()) {
    const id = channel === 'phone' ? payload?.id : payload;
    if (callWin.webContents.getURL().includes(`callwin=${encodeURIComponent(id)}`)) setTimeout(() => { try { callWin?.close(); } catch {} }, 400);
  }
}

// ---- window ----
const STYLE_BG = {
  aurora: ['#f5f6fa', '#0b0d14'], petal: ['#fff3f4', '#170c13'], ink: ['#f3f0e8', '#121212'], dots: ['#fbf6ec', '#13110d'],
};
// Frost lets the Windows 11 Mica backdrop show through (older Windows: a plain colour).
const canMica = () => process.platform === 'win32' && Number(os.release().split('.')[2] || 0) >= 22621;
function themeColors() {
  const dark = settings.theme === 'dark' || (settings.theme === 'system' && nativeTheme.shouldUseDarkColors);
  const symbol = dark ? '#e6e8f0' : '#1d2030';
  if (settings.style === 'frost' && canMica()) return { bg: '#00000000', symbol, mica: true };
  const pair = STYLE_BG[settings.style] || STYLE_BG.aurora;
  return { bg: dark ? pair[1] : pair[0], symbol, mica: false };
}

function createWindow() {
  const c = themeColors();
  win = new BrowserWindow({
    width: 1180,
    height: 760,
    minWidth: 860,
    minHeight: 560,
    show: false,
    backgroundColor: c.bg,
    title: 'DropWave Hub',
    icon: iconPath(),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: c.bg, symbolColor: c.symbol, height: 44 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      // DropWave works while hidden in the tray; without this, Chromium pauses animation
      // frames in background windows and dialogs could stay stuck mid-close.
      backgroundThrottling: false,
    },
  });
  if (DEV_URL) win.loadURL(DEV_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));

  if (c.mica) { try { win.setBackgroundMaterial('mica'); } catch {} }
  win.once('ready-to-show', () => { if (!START_HIDDEN || pendingSend) win.show(); endSplash(); });
  win.webContents.once('did-fail-load', endSplash);

  // Dev-only: save window screenshots for visual checks.
  if (process.env.DROPWAVE_SHOT_DIR) {
    const dir = process.env.DROPWAVE_SHOT_DIR;
    let n = 0;
    setInterval(async () => {
      if (!win) return;
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(dir, `shot-${PROFILE || 'main'}-${++n}.png`), img.toPNG());
    }, 3000);
  }
  win.on('close', (e) => {
    if (!quitting && settings.closeToTray) { e.preventDefault(); win.hide(); }
  });
  win.on('closed', () => { win = null; });
  // Never let a dropped file navigate the window away from the app.
  win.webContents.on('will-navigate', (e, url) => { if (!DEV_URL || !url.startsWith(DEV_URL)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
}

function openPlayer(src, name, local) {
  const p = new BrowserWindow({
    width: 1040, height: 640, minWidth: 420, minHeight: 280, backgroundColor: '#000000',
    title: `${name} · DropWave Hub`, icon: iconPath(), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  p.setMenu(null);
  p.loadFile(path.join(__dirname, 'player.html'), { query: { src, name, local: local ? '1' : '0' } });
  p.webContents.on('will-navigate', (e) => e.preventDefault());
  p.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

// ---- received files: one floating window, beside DropWave and not over all of it ----
let viewerWin = null, viewerNow = null;
function openViewerWindow(v) {
  viewerNow = v;
  if (viewerWin && !viewerWin.isDestroyed()) { viewerWin.webContents.send('viewer', v); if (viewerWin.isMinimized()) viewerWin.restore(); viewerWin.show(); viewerWin.focus(); return; }
  const { screen } = require('electron');
  const a = (win && !win.isDestroyed() ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay()).workArea;
  const width = Math.min(settings.viewerSize?.width || 760, a.width - 40), height = Math.min(settings.viewerSize?.height || 560, a.height - 40);
  const w = viewerWin = new BrowserWindow({
    width, height, x: a.x + a.width - width - 28, y: a.y + a.height - height - 28, minWidth: 420, minHeight: 320,
    backgroundColor: '#0b0d14', title: 'DropWave Hub', icon: iconPath(), autoHideMenuBar: true,
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#0b0d14', symbolColor: '#e6e8f0', height: 44 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false },
  });
  if (DEV_URL) w.loadURL(`${DEV_URL}#viewer=1`); else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash: 'viewer=1' });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  w.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  w.on('close', () => { if (!w.isMaximized() && !w.isFullScreen()) { const b = w.getNormalBounds(); settings.viewerSize = { width: b.width, height: b.height }; save('settings.json', settings); } });
  w.on('closed', () => { if (viewerWin === w) viewerWin = null; });
}

// ---- phone screen windows (one per phone) ----
const mirrorWins = new Map(); // phone id -> BrowserWindow
// Game capture (recording, replay buffer) for the phone screen windows: see capture.cjs.
const capture = require('./capture.cjs').createCapture({
  dir: () => path.join(settings.saveDir, 'Phone', 'Captures'),
  push: (id, s) => { const w = mirrorWins.get(id); if (w && !w.isDestroyed()) w.webContents.send('capture-state', s); },
  askKey: (id) => web?.mirrorSend(id, { t: 'key' }),
});
const mirrorIdOf = (sender) => { for (const [id, w] of mirrorWins) if (!w.isDestroyed() && w.webContents === sender) return id; return null; };
// Ctrl+Alt+R record, Ctrl+Alt+B save replay, Ctrl+Alt+S screenshot: work while the game has the focus.
// On while a phone screen window is in capture mode; they go to the last one that asked.
const hotkeyWins = new Set();
let hotkeysOn = false;
function syncHotkeys() {
  for (const w of [...hotkeyWins]) if (w.isDestroyed()) hotkeyWins.delete(w);
  const want = hotkeyWins.size > 0;
  if (want === hotkeysOn) return;
  hotkeysOn = want;
  const keys = { 'CommandOrControl+Alt+R': 'record', 'CommandOrControl+Alt+B': 'replay', 'CommandOrControl+Alt+S': 'shot' };
  for (const [acc, action] of Object.entries(keys)) {
    if (!want) { try { globalShortcut.unregister(acc); } catch {} continue; }
    try {
      globalShortcut.register(acc, () => {
        const w = [...hotkeyWins].pop();
        if (w && !w.isDestroyed()) w.webContents.send('capture-hotkey', action);
      });
    } catch {}
  }
}
function openMirror(p) {
  const old = mirrorWins.get(p.id);
  if (old && !old.isDestroyed()) { old.show(); old.focus(); return; }
  // No system frame: the window draws its own title bar and buttons, so capture mode can hide all of
  // them and OBS's Window Capture gets the picture only.
  const w = new BrowserWindow({
    width: 430, height: 880, minWidth: 260, minHeight: 300,
    backgroundColor: '#05060a', title: `${p.name} · DropWave Hub`, icon: iconPath(),
    frame: false, thickFrame: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  capture.open(p.id);
  const wcId = w.webContents.id; // still known after 'closed', when webContents is gone
  const hash = `mirror=${encodeURIComponent(p.id)}&name=${encodeURIComponent(p.name)}${p.app ? `&app=1&phone=${encodeURIComponent(p.phone)}` : ''}`;
  if (DEV_URL) w.loadURL(`${DEV_URL}#${hash}`);
  else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  mirrorWins.set(p.id, w);
  w.on('closed', () => {
    mirrorWins.delete(p.id);
    capture.end(p.id);
    hotkeyWins.delete(w); syncHotkeys();
    if (vcam?.owner === wcId) vcamStop();
    const a = appWins.get(p.id);
    if (a) { appWins.delete(p.id); web?.endStream(a.token); try { a.child.kill(); } catch {} }
    else phoneHub?.mirrorStop(p.id);
  });
}

function mirrorStateTo(id, s) { const w = mirrorWins.get(id); if (w && !w.isDestroyed()) w.webContents.send('mirror-state', s); }

// ---- a phone app in its own window (Elevated, over USB) ----
// DropWave's helper runs on the phone as the shell user (adb app_process), puts the app on a virtual
// display of its own and streams it here like the phone's screen. Taps go back to that display only.
const appWins = new Map(); // window id -> { child, token }
let dbgFrames = 0;
function appWindowStart(phoneId, pkg, label) {
  if (!/^[\w.]+$/.test(String(pkg))) throw new Error('Unknown app');
  if (!web) throw new Error('Turn on “Allow phones, tablets and TVs” in Settings first.');
  const d = usb?.ready();
  if (!d) throw new Error('To open phone apps in their own window, connect the phone with a USB cable: Settings › Phones & TVs › Connect over a USB cable.');
  const id = `aw:${phoneId}:${pkg}`;
  const open = mirrorWins.get(id);
  if (open && !open.isDestroyed() && appWins.has(id)) { open.show(); open.focus(); return true; }
  const token = crypto.randomBytes(16).toString('hex');
  web.allowMirror(token, {
    clientId: id, loopback: true,
    onFrame: (type, pts, data) => { if (process.env.DROPWAVE_DEBUG && (dbgFrames = (dbgFrames || 0) + 1) % 60 === 1) console.log('[appwin] frame', type, data.length, dbgFrames); sendFrame(mirrorWins.get(id), type, pts, data); capture.video(id, type, pts, data); },
    onEnd: () => { if (process.env.DROPWAVE_DEBUG) console.log('[appwin] stream ended'); mirrorStateTo(id, { state: 'off' }); },
  });
  openMirror({ id, name: label || pkg, app: true, phone: phoneId });
  mirrorStateTo(id, { state: 'asking' });
  const child = usb.helper(d.serial, 'com.dropwave.app.elevated.AppWindowServer', [`http://127.0.0.1:${web.port}`, web.appKey(), token, id, pkg, 720, 1520, 320]);
  let err = '';
  child.stderr.on('data', (b) => { err = (err + b).slice(-400); if (process.env.DROPWAVE_DEBUG) console.log('[appwin:err]', String(b).trim()); });
  child.stdout.on('data', (b) => { if (process.env.DROPWAVE_DEBUG) console.log('[appwin]', String(b).trim()); });
  child.on('exit', () => {
    const a = appWins.get(id);
    if (a?.child !== child) return;
    appWins.delete(id);
    const msg = err.trim().split(/\r?\n/).pop();
    if (msg) mirrorStateTo(id, { state: 'error', error: msg.includes('no launcher') ? 'This app can’t be opened in a window.' : msg });
  });
  appWins.set(id, { child, token });
  return true;
}

// ---- the phone's second screen (over adb): see screen2.cjs ----
const screen2 = require('./screen2.cjs').createSecondScreen({
  usb: () => usb, web: () => web, clipboard, main: () => (win && !win.isDestroyed() ? win.webContents : null),
  // The phone's own switch for showing its screen here counts for this screen too.
  blocked: () => ((phoneHub?.list() || []).some((p) => p.status?.off?.includes('mirror')) ? 'Showing the screen is off in DropWave › Privacy on the phone. Turn it on there.' : ''),
  open: (hash) => {
    const w = new BrowserWindow({
      width: 1280, height: 800, minWidth: 640, minHeight: 440,
      backgroundColor: '#07080d', title: 'Second screen · DropWave Hub', icon: iconPath(),
      titleBarStyle: 'hidden', titleBarOverlay: { color: '#07080d', symbolColor: '#e6e8f0', height: 40 },
      webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
    });
    if (DEV_URL) w.loadURL(`${DEV_URL}#${hash}`);
    else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    return w;
  },
});

// ---- "DropWave Camera": the phone's camera as a Windows 11 webcam (Zoom, Meet, Teams…) ----
// dwcam.exe adds the camera while it runs and gets the pictures from the webcam window.
const vcamDir = () => (app.isPackaged ? path.join(process.resourcesPath, 'vcam') : path.join(__dirname, '..', 'build', 'vcam'));
const vcamExe = () => { const p = path.join(vcamDir(), 'dwcam.exe'); return process.platform === 'win32' && fs.existsSync(p) ? p : null; };
const VCAM_FRAME = 1280 * 720 * 3 / 2;
let vcam = null; // { child, ready }
const vcamPush = (s) => { for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('vcam-state', s); };
// A laptop's battery for the phone's "PC status" (null on desktops). Windows can take seconds to
// answer, so the phone always gets the last known value at once and it refreshes in the background,
// at most once a minute.
let batteryCache = { at: 0, v: null, busy: false };
function pcBattery() {
  if (process.platform !== 'win32') return Promise.resolve(null);
  if (Date.now() - batteryCache.at > 60000 && !batteryCache.busy) {
    batteryCache.busy = true;
    const ps = '$b = Get-CimInstance Win32_Battery | Select-Object -First 1; if ($b) { "$($b.EstimatedChargeRemaining) $($b.BatteryStatus)" }';
    require('node:child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15000 }, (err, out) => {
      const [pct, st] = String(out || '').trim().split(/\s+/).map(Number);
      // BatteryStatus: 2 on mains, 3 full, 6–9 charging; the rest means running on battery
      const v = !err && Number.isFinite(pct) ? { pct, charging: [2, 3, 6, 7, 8, 9].includes(st) } : null;
      batteryCache = { at: Date.now(), v, busy: false };
    });
  }
  return Promise.resolve(batteryCache.v);
}

function vcamStatus() {
  const exe = vcamExe();
  if (!exe) return Promise.resolve({ status: 'missing', on: false });
  return new Promise((resolve) => {
    require('node:child_process').execFile(exe, ['status'], { windowsHide: true, timeout: 8000 }, (err, out) => {
      resolve({ status: err ? 'missing' : String(out).trim(), on: !!vcam?.ready });
    });
  });
}
function vcamInstall() {
  const exe = vcamExe();
  if (!exe) return Promise.resolve({ status: 'missing', on: false });
  // One Windows admin prompt: the camera is registered for the whole PC (Windows' camera service needs that).
  const q = (s) => `'${s.replace(/'/g, "''")}'`;
  const ps = `Start-Process -FilePath ${q(exe)} -ArgumentList @('install', ${q('"' + path.join(vcamDir(), 'DropWaveCam.dll') + '"')}) -Verb RunAs -Wait -WindowStyle Hidden`;
  return new Promise((resolve) => {
    require('node:child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 120000 }, () => resolve(vcamStatus()));
  });
}
// One "DropWave Camera" for the PC: the window that turned it on last feeds it (webcam or phone screen).
function vcamStart(owner) {
  const exe = vcamExe();
  if (!exe) return Promise.resolve({ status: 'missing', on: false });
  if (vcam) { if (owner != null) vcam.owner = owner; vcamPush({ status: 'installed', on: vcam.ready, owner: vcam.owner }); return Promise.resolve({ status: 'installed', on: vcam.ready, owner: vcam.owner }); }
  return new Promise((resolve) => {
    const child = spawn(exe, ['run'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    vcam = { child, ready: false, owner };
    let out = '';
    let answered = false;
    const answer = (r) => { if (!answered) { answered = true; resolve(r); vcamPush(r); } };
    child.stdout.on('data', (b) => {
      out += b;
      if (out.includes('ready')) { vcam && (vcam.ready = true); answer({ status: 'installed', on: true, owner }); }
      else if (out.includes('error')) answer({ status: /not-installed/.test(out) ? 'not-installed' : /unsupported/.test(out) ? 'unsupported' : 'error', on: false, error: out.trim().slice(0, 200) });
    });
    child.stdin.on('error', () => {});
    child.on('exit', () => { vcam = null; answer({ status: 'error', on: false, error: 'The camera helper stopped' }); vcamPush({ status: 'installed', on: false }); });
    setTimeout(() => answer({ status: 'error', on: false, error: 'The camera didn’t start' }), 15000);
  });
}
function vcamStop() { if (vcam) { try { vcam.child.stdin.end(); } catch {} setTimeout(() => { try { vcam?.child.kill(); } catch {} }, 3000); } }
function vcamFrame(data, from) {
  if (!vcam?.ready || !data || data.byteLength !== VCAM_FRAME) return;
  if (from != null && vcam.owner != null && from !== vcam.owner) return; // another window feeds it now
  const s = vcam.child.stdin;
  if (s.writableLength > VCAM_FRAME * 2) return; // the helper is behind: drop this one
  const h = Buffer.alloc(4); h.writeUInt32LE(VCAM_FRAME, 0);
  s.write(h); s.write(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
}

// A window that opens (or reloads) after the stream started missed its setup frames (size, codec
// config): remember them and send them again before the next key frame.
const streamMeta = new WeakMap(); // window -> { config, size, primed }
function sendFrame(w, type, pts, data) {
  if (!w || w.isDestroyed()) return;
  let m = streamMeta.get(w);
  if (!m) {
    m = { config: null, size: null, primed: false };
    streamMeta.set(w, m);
    w.webContents.on('did-finish-load', () => { m.primed = false; });
  }
  if (type === 3) m.size = Buffer.from(data);
  if (type === 1) { m.config = Buffer.from(data); m.primed = true; }
  if (type === 2 && !m.primed && m.config) {
    if (m.size) w.webContents.send('mirror-frame', { type: 3, pts: 0, data: m.size });
    w.webContents.send('mirror-frame', { type: 1, pts: 0, data: m.config });
    m.primed = true;
  }
  w.webContents.send('mirror-frame', { type, pts, data });
}

// ---- phone-as-webcam windows (one per phone) ----
const camWins = new Map();
function openCam(p) {
  const old = camWins.get(p.id);
  if (old && !old.isDestroyed()) { old.show(); old.focus(); return; }
  const w = new BrowserWindow({
    width: 960, height: 600, minWidth: 320, minHeight: 220,
    backgroundColor: '#000000', title: `${p.name} camera · DropWave Hub`, icon: iconPath(),
    titleBarStyle: 'hidden', titleBarOverlay: { color: '#000000', symbolColor: '#e6e8f0', height: 36 },
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: false, backgroundThrottling: false },
  });
  const hash = `webcam=${encodeURIComponent(p.id)}&name=${encodeURIComponent(p.name)}`;
  if (DEV_URL) w.loadURL(`${DEV_URL}#${hash}`);
  else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash });
  w.webContents.on('will-navigate', (e) => e.preventDefault());
  camWins.set(p.id, w);
  w.on('closed', () => { camWins.delete(p.id); phoneHub?.webcamStop(p.id); });
}

// ---- "Print on PC" / "Scan to PC" windows ----
let docsUi = null;
function openDocs(d) {
  docsUi ||= setupDocs({
    preload: path.join(__dirname, 'preload.cjs'),
    iconPath,
    colors: () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && nativeTheme.shouldUseDarkColors);
      return dark ? { bg: '#0b0d14', bar: '#0b0d14', symbol: '#e6e8f0' } : { bg: '#f5f6fa', bar: '#f5f6fa', symbol: '#1d2030' };
    },
    load: (w, hash) => { if (DEV_URL) w.loadURL(`${DEV_URL}#${hash}`); else w.loadFile(path.join(__dirname, '..', 'dist', 'index.html'), { hash }); },
  });
  docsUi.open(d);
}

// ---- home camera: an old phone watches a room, its clips are kept here (homecam.cjs) ----
let homecams = null;
function homecamStore() {
  return (homecams ||= new (require('./homecam.cjs').HomeCam)({
    root: () => settings.homecamDir || settings.saveDir, keep: () => ({ days: settings.homecamDays ?? 7, gb: settings.homecamGb ?? 50 }),
    onChange: () => push('homecam', { clips: true }),
  }));
}
/** The folder of a phone's clips. Two phones with the same name get one each. */
function homecamName(id, name) { return require('./homecam.cjs').safe([...phoneHub.phones.values()].some((p) => p.id !== id && p.name === name) ? `${name} ${id.slice(0, 4)}` : name); }
/** Cameras whose clips the user wants on this PC. false = said no. */
function homecamAllow(id, yes) { settings.homecamPhones = { ...(settings.homecamPhones || {}), [id]: yes }; save('settings.json', settings); push('homecam', { cams: true }); }
async function homecamClip(from, req, clip) {
  if (settings.homecamPhones?.[from.id] !== true) return { ok: false, error: 'This PC hasn’t said yes to this camera yet' };
  if (!req) return { ok: true }; // only asked whether clips are wanted
  const r = await homecamStore().receive(req, homecamName(from.id, from.name), clip);
  if (r.full && Date.now() - (homecams.told || 0) > 36e5) { homecams.told = Date.now(); push('homecam', { error: r.error }); notify('Home camera', r.error); }
  return r;
}
async function homecamState() {
  const o = await homecamStore().overview();
  const phones = [...phoneHub.phones.values()].filter((p) => p.status?.app === 'android' || p.homecam)
    .map((p) => ({ id: p.id, name: p.name, folder: homecamName(p.id, p.name), online: !!web?.clients.get(p.id)?.streams.size, battery: p.status?.battery ?? null, charging: !!p.status?.charging, allowed: settings.homecamPhones?.[p.id] ?? null, cam: p.homecam || null }));
  return { ...o, phones, days: settings.homecamDays ?? 7, gb: settings.homecamGb ?? 50 };
}
function homecamNews(p, was) {
  push('homecam', { cams: true });
  const c = p.homecam;
  if (c.on && !was?.on && c.mode === 'home' && settings.homecamPhones?.[p.id] === undefined) notify('Home camera', `${p.name} is a home camera now. Open DropWave to keep its recordings on this PC.`);
  if (!c.on && c.problem && (was ? was.on : /by itself|restarted/.test(c.problem))) notify(`${p.name}: the camera stopped`, c.problem);
}

function showWindow() {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// "AI apps": an AI program on this PC may use DropWave (ai.cjs has the tools, mcp.cjs the server). Off by default.
let ai = null;
function setupAiApps() {
  const mine = (e) => { if (!win || e.sender !== win.webContents) throw new Error('Not allowed'); };
  const peer = (d) => { const p = allPeers().find((x) => x.id === d.id); if (!p) throw new Error('That device is no longer online'); return p; };
  ai = setupAi({
    version: app.getVersion(), port: Number(process.env.DROPWAVE_AI_PORT) || undefined, dataDir: app.getPath('userData'),
    settings: () => settings, saveSettings: (patch) => { Object.assign(settings, patch); save('settings.json', settings); },
    push, peers: allPeers, phones: () => phoneHub, tvs: () => ghar.tvs, family: () => ghar, bills: () => bills,
    received: () => received.listReceived(history.items),
    sendFiles: (d, paths) => sendToDevice(peer(d), paths),
    sendText: async (d, text) => { const p = peer(d); if (!p.web) return engine.sendText(p, text); if (!web?.sendText(p.id, text)) throw new Error('That device is no longer connected'); return undefined; },
    playOnTv: async (t, file) => { const r = await tvlib.play(t.host, t.port, file); if (r.error) throw new Error(r.error); },
    // The question waits under a minute, so it must be seen: the window comes up without taking the keyboard.
    attention: (a) => { notify('An AI app is asking', `${a.client}: ${a.title}`); if (!win) createWindow(); else if (!win.isVisible()) win.showInactive(); win?.flashFrame(true); },
  });
  // Apps that start a program (Claude Desktop) run this small file. It stays at one place while DropWave's own folder can
  // change with an update (the Store copy's does), so what the user pasted keeps working.
  const starter = path.join(PROFILE ? app.getPath('userData') : path.join(os.homedir(), '.dropwave'), 'ai-bridge.cmd');
  const writeStarter = () => { try {
    fs.mkdirSync(path.dirname(starter), { recursive: true });
    fs.writeFileSync(starter, `@echo off\r\nchcp 65001 >nul\r\nset ELECTRON_RUN_AS_NODE=1\r\n"${process.execPath}" "${path.join(__dirname, 'mcp-bridge.cjs')}"\r\n`);
  } catch (e) { console.error('[ai] starter', e.message); } };
  const full = (s) => ({ ...s, starter });
  ipcMain.handle('ai:state', (e) => { mine(e); return full(ai.state()); });
  ipcMain.handle('ai:set', async (e, p) => { mine(e); if (p?.on) writeStarter(); await ai.server.set({ on: p?.on, personal: p?.personal, full: p?.full, newKey: p?.newKey === true }); return full(ai.state()); });
  ipcMain.handle('ai:answer', (e, id, v) => { mine(e); ai.server.respond(String(id), v); });
  if (settings.ai?.on) writeStarter();
  ai.start();
}

// "Talk to DropWave": spoken commands, heard on this PC (voice.cjs). Off by default.
let talk = null, orb = null;
function setupTalk() {
  const mine = (e) => { if (!win || e.sender !== win.webContents) throw new Error('Not allowed'); };
  orb = createOrb({
    get: () => settings.voice || {}, set: (p) => { settings.voice = { ...settings.voice, ...p }; save('settings.json', settings); },
    voice: () => talk, dark: appDark, language: () => settings.language || 'en', open: () => { showWindow(); push('open-view', 'voice'); },
  });
  talk = setupVoice({
    worker: () => require('electron').utilityProcess.fork(path.join(__dirname, 'voice-worker.cjs'), [], { serviceName: 'DropWave voice' }), ear: (m) => orb.ear(m),
    dataDir: app.getPath('userData'), downloads: () => app.getPath('downloads'),
    settings: () => settings, saveSettings: (patch) => { Object.assign(settings, patch); save('settings.json', settings); },
    push: (c, v) => { push(c, v); if (c === 'voice') orb.state(v); if (c === 'voice') tray?.setToolTip(v.on && v.status !== 'off' ? 'DropWave Hub: listening for “DropWave”' : 'DropWave Hub'); },
    ai: () => ai, phones: () => phoneHub, family: () => ghar, bills: () => bills,
  });
  ipcMain.handle('voice:state', (e) => { mine(e); return talk.state(); });
  ipcMain.handle('voice:set', (e, p) => { mine(e); return talk.set(p); });
  ipcMain.handle('voice:press', (e) => { mine(e); talk.press(); });
  ipcMain.handle('voice:get', (e, what) => { mine(e); talk.get(what); });
  ipcMain.handle('voice:remove', (e) => { mine(e); talk.remove(); });
  ipcMain.handle('voice:cancel', (e) => { mine(e); talk.cancel(); });
  ipcMain.handle('voice:help', (e, what) => { mine(e); shell.openExternal(what === 'mic' ? 'ms-settings:sound' : 'ms-settings:privacy-microphone'); });
  talk.start();
}

function applyTheme() {
  nativeTheme.themeSource = settings.theme;
  if (win) {
    const c = themeColors();
    try { win.setTitleBarOverlay({ color: c.bg, symbolColor: c.symbol, height: 44 }); } catch {}
    win.setBackgroundColor(c.bg);
    try { win.setBackgroundMaterial(c.mica ? 'mica' : 'none'); } catch {}
  }
}

function iconPath(name = process.platform === 'win32' ? 'icon.ico' : 'icon.png') {
  const p = path.join(__dirname, '..', 'build', name);
  return fs.existsSync(p) ? p : undefined;
}

function createTray() {
  const p = iconPath('tray.png') || iconPath('icon.png');
  const img = p ? nativeImage.createFromPath(p).resize({ width: 16, height: 16, quality: 'best' }) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('DropWave Hub');
  trayMenu();
  tray.on('click', showWindow);
}

function trayMenu() {
  tray?.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open DropWave Hub', click: showWindow },
    { label: 'Open received files', click: () => { fs.mkdirSync(settings.saveDir, { recursive: true }); shell.openPath(settings.saveDir); } },
    { label: 'PC monitor', type: 'checkbox', checked: !!monitor?.config().on, click: () => { monitor.apply({ on: !monitor.config().on }); push('state', publicState()); trayMenu(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]));
}

function notify(title, body, onClick) {
  if (!settings.notifications || !Notification.isSupported()) return;
  const n = new Notification({ title, body, icon: iconPath(), silent: false });
  n.on('click', () => { showWindow(); onClick?.(); });
  n.show();
}

const fmtSize = (b) => {
  const u = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; }
  return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`;
};
const describe = (t) => (t.count === 1 ? t.files[0].name.split(/[\\/]/).pop() : `${t.count} files`);

function updateTaskbarProgress() {
  if (!win) return;
  const list = [...active.values()].filter((t) => t.status === 'active');
  if (!list.length) return win.setProgressBar(-1);
  const total = list.reduce((a, t) => a + t.total, 0) || 1;
  win.setProgressBar(list.reduce((a, t) => a + t.done, 0) / total);
}

// Text (clipboard) received from a PC or a browser: show it, never act on it automatically.
// ---- chat: one conversation per device, saved to chats.json ----
let chats; // { threads: { [peerId]: { peer:{id,name,kind,web}, messages:[], unread } } }
let openChat = null; // peer id whose conversation is on screen (no unread / notification for it)
const MAX_MESSAGES = 500;
let chatSaveTimer = null;
function saveChats() { clearTimeout(chatSaveTimer); chatSaveTimer = setTimeout(() => save('chats.json', chats), 300); }
function thread(peer) {
  const t = chats.threads[peer.id] || (chats.threads[peer.id] = { peer: {}, messages: [], unread: 0 });
  t.peer = { id: peer.id, name: peer.name || t.peer.name || 'Unknown', kind: peer.kind || peer.platform || t.peer.kind, web: !!peer.web || !!t.peer.web };
  return t;
}
function addMessage(peer, msg) {
  const t = thread(peer);
  t.messages.push(msg);
  if (t.messages.length > MAX_MESSAGES) t.messages.splice(0, t.messages.length - MAX_MESSAGES);
  if (msg.dir === 'in' && openChat !== peer.id) t.unread++;
  t.updatedAt = msg.at;
  saveChats();
  push('chat', { peerId: peer.id, peer: t.peer, message: msg, unread: t.unread });
  return t;
}
function updateMessage(peerId, msgId, patch) {
  const m = chats.threads[peerId]?.messages.find((x) => x.id === msgId);
  if (!m) return;
  Object.assign(m, patch);
  saveChats();
  push('chat', { peerId, peer: chats.threads[peerId].peer, message: m, unread: chats.threads[peerId].unread, update: true });
}
const chatSummaries = () => Object.values(chats.threads)
  .map((t) => ({ peer: t.peer, unread: t.unread, last: t.messages.at(-1) || null, updatedAt: t.updatedAt || 0 }))
  .sort((a, b) => b.updatedAt - a.updatedAt);

// ---- vault: messages and files for a device that is away, sent by themselves when it is back ----
let vault = []; // [{ id, peer:{id,name,kind,web}, text?, paths?, msgId?, at }]
const VAULT_KEEP = 7 * 24 * 3600 * 1000;
const vaultList = () => vault.map((x) => ({ id: x.id, peer: x.peer, text: x.text || '', names: (x.paths || []).map((p) => path.basename(p)), msgId: x.msgId || null, at: x.at }));
function saveVault() { save('vault.json', vault); push('vault', vaultList()); }
let flushVault = () => {}; // set in registerIpc (needs the senders there)
let vaultTimer = null;
const vaultSoon = () => { if (!vault.length) return; clearTimeout(vaultTimer); vaultTimer = setTimeout(() => flushVault(), 2500); };

// Text from a PC or a browser lands in that device's conversation.
function handleText(m) {
  const t = addMessage({ ...m.from, kind: m.from.kind }, { id: m.id || crypto.randomUUID(), dir: 'in', text: m.text, at: m.at || Date.now() });
  const watching = openChat === m.from.id && win?.isVisible() && win?.isFocused();
  if (!watching) {
    notify(`Message from ${t.peer.name}`, m.text.length > 120 ? `${m.text.slice(0, 117)}…` : m.text, () => push('open-chat', m.from.id));
  }
}

// Call / screen-sharing signaling from a phone: hand it to the window; a ring brings it to the front.
function handleRtc({ from, msg }) {
  if (msg?.type === 'ring') {
    showWindow();
    win?.flashFrame(true);
    const what = msg.media === 'screen' ? (msg.share === 'callee' ? 'wants to see your screen' : 'wants to share their screen') : msg.media === 'video' ? 'is video calling' : 'is calling';
    notify(`${from.name} ${what}`, 'Open DropWave to answer');
  }
  push('rtc', { from, msg });
}

// The phone's Transfers list: files it sent here. Only its own, only ones this PC remembers. It can open
// pictures, music, documents and the like; never programs or scripts.
const PHONE_OPENS = /\.(jpe?g|png|gif|webp|bmp|heic|heif|avif|tiff?|mp4|m4v|mov|mkv|webm|avi|3gp|mp3|m4a|aac|wav|flac|ogg|opus|pdf|txt|csv|docx|xlsx|pptx|odt|ods|odp|epub)$/i;
async function sentAction(from, { id, i, what }) {
  const t = history.items.find((h) => h.id === id && h.direction === 'in' && h.status === 'completed' && h.from?.id === from.id);
  if (!t) return { ok: false, status: 404, error: 'The PC no longer remembers this transfer.' };
  const p = t.paths?.[i] || t.savedTo?.[i];
  if (!p || !fs.existsSync(p)) return { ok: false, status: 404, error: 'This file was moved or deleted on the PC.' };
  const canOpen = PHONE_OPENS.test(p) && fs.statSync(p).isFile();
  if (what === 'where') return { ok: true, path: t.paths?.length > 1 ? path.dirname(p) : p, canOpen };
  if (what === 'folder') { shell.showItemInFolder(p); return { ok: true }; }
  if (what !== 'open') return { ok: false, error: 'Unknown action' };
  if (!canOpen) return { ok: false, error: 'This kind of file can only be opened on the PC itself.' };
  const err = await shell.openPath(p);
  return err ? { ok: false, error: err } : { ok: true };
}

function handleTransfer(t) {
  const finished = ['completed', 'failed', 'rejected', 'cancelled'].includes(t.status);
  if (t.direction === 'out' && resend.has(t.id)) t = { ...t, canRetry: true };
  if (finished) {
    active.delete(t.id);
    // Keep what's needed to send it again (failed / cancelled only; history lives on this PC).
    const r = resend.get(t.id);
    resend.delete(t.id);
    if (r && (t.status === 'failed' || t.status === 'cancelled')) t = { ...t, retry: r };
    history.items = [{ ...t, bps: undefined, eta: undefined }, ...history.items.filter((h) => h.id !== t.id)].slice(0, 300);
    save('history.json', history);
    if (t.direction === 'in' && t.status === 'completed' && (!win || !win.isFocused())) {
      notify('Files received', `${describe(t)} from ${t.from.name}`, () => t.savedTo?.[0] && shell.showItemInFolder(t.savedTo[0]));
    }
    if (t.direction === 'out' && t.status === 'completed' && (!win || !win.isFocused())) {
      notify('Sent', `${describe(t)} to ${t.to.name}`);
    }
  } else {
    if (t.direction === 'in' && t.web && !active.has(t.id) && (!win || !win.isFocused())) {
      notify(`Receiving from ${t.from.name}`, `${describe(t)} · ${fmtSize(t.total)}`);
    }
    active.set(t.id, t);
  }
  push('transfer', t);
  updateTaskbarProgress();
}

function forgetDevice(id) {
  const { [id]: _gone, ...rest } = settings.knownKeys || {};
  settings.knownKeys = rest;
  engine?.forgetPeerKey(id);
}

// Accept / Decline for anything arriving at this PC — from another PC or from a phone/TV browser.
function askUser(request) {
  const trusted = settings.trusted.some((d) => d.id === request.from.id);
  if (trusted && settings.autoAcceptTrusted) return Promise.resolve(true);
  return new Promise((resolve) => {
    pendingRequests.set(request.id, { resolve, request });
    push('incoming', request);
    if (!win || !win.isVisible() || !win.isFocused()) {
      notify(`${request.from.name} wants to send you files`, `${describe(request)} · ${fmtSize(request.total)}`);
      win?.flashFrame(true);
    }
  });
}

// ---- phones & TVs (browser access) ----
// The HTTPS certificate the Android app pins. Kept in its own file (private key: never in settings/UI).
function webTls() {
  try { return loadOrCreateTls(path.join(app.getPath('userData'), 'web-tls.json')); } catch (e) { console.error('web TLS:', e); return null; }
}

async function startWeb() {
  webError = null;
  if (!settings.webEnabled || web) return;
  const port = Number(process.env.DROPWAVE_WEB_PORT) || DEFAULT_WEB_PORT;
  const w = new WebShare({
    me: () => ({ id: settings.deviceId, name: settings.deviceName }),
    saveDir: () => settings.saveDir,
    pin: () => settings.webPin,
    webRoot: path.join(__dirname, 'web'),
    port,
    tls: webTls(),
    decide: askUser,
    homecam: homecamClip,
    lanIp: () => localIPv4s()[0]?.address,
    ownWifi: () => ownWifi.state(),
    remote: (from, ev) => phoneHub.remote(from, ev),
    sentAction,
    dropInbox: (token, cid) => printShop?.inbox(token, cid) || [],
    dropGot: (token, cid, id) => printShop?.got(token, cid, id),
    dropPrepare: (token, o) => collector ? collector.prepare(token, o) : Promise.reject(Object.assign(new Error('Not ready'), { status: 503 })),
    dropFile: (token, f) => collector?.onFile(token, f) || { dup: false },
  });
  w.on('clients', (list) => { push('peers', allPeers()); if (ownWifi.state().on) ownWifi.changed(); phoneHub.sync(list); vaultSoon(); });
  w.on('phone', (m) => (m.type === 'sign' ? exam?.gotSign(m) : m.type === 'ghar' ? ghar?.onPhone(m) : m.type === 'hisab' ? hisab?.onPhone(m) : m.type === 'bills' ? bills?.onPhone(m) : phoneHub.handle(m)));
  w.on('transfer', handleTransfer);
  w.on('text', handleText);
  w.on('rtc', handleRtc);
  w.on('docs', openDocs);
  w.on('drop', (e) => { printShop?.onDrop(e); collector?.onDrop(e); });
  w.on('drop-progress', (p) => collector?.onProgress(p));
  w.on('request-closed', (id) => { pendingRequests.delete(id); push('request-closed', id); });
  try {
    await w.start();
    web = w;
    if (engine) engine.webPort = port;
    printShop?.resume();
    collector?.resume();
    usb?.poll();
  } catch (e) {
    webError = e.code === 'EADDRINUSE' ? `Port ${port} is used by another program` : e.message;
  }
}

async function stopWeb() {
  if (!web) return;
  const w = web;
  web = null;
  if (engine) engine.webPort = null;
  await w.stop();
  push('peers', allPeers());
  phoneHub.sync([]);
  printShop?.pushState();
  collector?.pushState();
}

// ---- one mouse and keyboard for two PCs (flow.cjs + native/kvm/dwkvm.exe) ----
let flow = null;
const kvmExe = () => { const p = app.isPackaged ? path.join(process.resourcesPath, 'kvm', 'dwkvm.exe') : path.join(__dirname, '..', 'build', 'kvm', 'dwkvm.exe'); return process.platform === 'win32' && fs.existsSync(p) ? p : null; };
let flowToldControlled = false;
function startFlow() {
  flow = new Flow({
    engine,
    helper: kvmExe,
    config: () => settings.kvm || { on: false },
    // Another PC wants its mouse to reach this screen: only with this PC user's yes (remembered).
    allow: async (from) => {
      if (settings.kvmAllowed?.[from.id]) return true;
      showWindow();
      const r = await dialog.showMessageBox(win, {
        type: 'question', buttons: ['Allow', 'Decline'], defaultId: 1, cancelId: 1, noLink: true,
        title: 'One mouse, two PCs',
        message: `${from.name} wants to share its mouse and keyboard with this PC`,
        detail: 'Its pointer can then move onto this screen and type here, and what you copy goes along. Allow only your own PCs. You can turn this off in Settings.',
      });
      if (r.response !== 0) return false;
      settings.kvmAllowed = { ...settings.kvmAllowed, [from.id]: from.name };
      save('settings.json', settings);
      return true;
    },
    clipboard: { read: clip.read, write: clip.write },
  });
  flow.on('state', (s) => push('flow', { ...s, allowed: settings.kvmAllowed || {} }));
  flow.on('log', (m) => console.log('[flow]', m));
  flow.on('controlled', (p) => {
    if (flowToldControlled) return;
    flowToldControlled = true;
    if (Notification.isSupported()) new Notification({ title: 'One mouse, two PCs', body: `${p?.name || 'Another PC'} is using this PC’s screen with its mouse and keyboard. Move the pointer back, or press Ctrl+Alt+Home on it.` }).show();
  });
  // Files copied on the other PC: a notice while big ones travel, and when they are ready for Ctrl+V.
  const fmtMB = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`);
  const what = (names) => (names.length === 1 ? names[0] : `${names.length} items`);
  const tell = (body) => { if (Notification.isSupported()) new Notification({ title: 'One mouse, two PCs', body, silent: true }).show(); };
  flow.on('files-in', ({ from, names, total }) => { if (total > 20e6) tell(`Copying ${what(names)} (${fmtMB(total)}) from ${from.name}…`); });
  flow.on('files-ready', ({ names }) => tell(`${what(names)} is ready to paste. Press Ctrl+V where you want it.`));
  flow.on('files-too-big', ({ total }) => tell(`Those files are too big to copy and paste (${fmtMB(total)}). Drag them onto the other PC in Nearby instead.`));
  setTimeout(() => flow.sync(), 3000); // once the other PC has been discovered
}

// ---- engine wiring ----
async function startEngine() {
  const port = Number(process.env.DROPWAVE_PORT) || DEFAULT_TCP_PORT;
  engine = new Engine({
    id: settings.deviceId,
    name: settings.deviceName,
    saveDir: settings.saveDir,
    port,
    decide: askUser,
    identityKey: settings.identityKey,
    knownKeys: settings.knownKeys,
    onNewKey: (id, key) => { settings.knownKeys = { ...settings.knownKeys, [id]: key }; save('settings.json', settings); },
  });

  engine.on('peers', () => { push('peers', allPeers()); vaultSoon(); });
  engine.on('request-closed', (id) => { pendingRequests.delete(id); push('request-closed', id); });
  engine.on('log', (m) => console.log('[engine]', m));
  engine.on('transfer', handleTransfer);
  engine.on('text', handleText);
  engine.on('rtc', handleRtc);
  engine.on('ghar', (m) => ghar?.onPeer(m));
  startFlow();

  try {
    await engine.start();
  } catch (e) {
    dialog.showErrorBox('DropWave could not start',
      e.code === 'EADDRINUSE'
        ? `Port ${port} is already in use. Another copy of DropWave may be running.`
        : e.message);
    quitting = true;
    app.quit();
  }
}

// ---- IPC ----
function registerIpc() {
  ipcMain.handle('state', () => publicState());

  ipcMain.handle('settings:update', async (_e, patch) => {
    const allowed = ['deviceName', 'theme', 'autoStart', 'closeToTray', 'notifications', 'autoAcceptTrusted', 'trusted', 'webEnabled', 'clipSync', 'phoneNotifs', 'accent', 'style', 'language', 'usb', 'otpAutoCopy', 'batteryFull', 'batteryLow', 'printKeepDays', 'guideDone', 'newsSeen'];
    if ('trusted' in patch) {
      // Removing a trusted device also forgets its pinned identity (e.g. after a reinstall).
      const keep = new Set((patch.trusted || []).map((d) => d.id));
      for (const d of settings.trusted) if (!keep.has(d.id)) forgetDevice(d.id);
    }
    for (const k of allowed) if (k in patch) settings[k] = patch[k];
    if ('deviceName' in patch) {
      settings.deviceName = String(patch.deviceName).trim().slice(0, 40) || os.hostname();
      engine.setName(settings.deviceName);
    }
    if ('printKeepDays' in patch) { settings.printKeepDays = [0, 1, 7].includes(Number(patch.printKeepDays)) ? Number(patch.printKeepDays) : 1; printShop?.cleanup(); }
    if ('style' in patch && !['aurora', 'frost', 'petal', 'ink', 'dots'].includes(settings.style)) settings.style = 'aurora';
    if ('theme' in patch || 'style' in patch) applyTheme();
    if ('autoStart' in patch && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: !!settings.autoStart, args: ['--hidden'] });
    }
    if ('webEnabled' in patch) { if (settings.webEnabled) await startWeb(); else await stopWeb(); }
    if ('usb' in patch) { if (settings.usb) usb.start(); else await usb.stop(); }
    save('settings.json', settings);
    if ('language' in patch || 'theme' in patch) { monitor?.refresh(); orb?.look(); }
    push('state', publicState());
    return publicState();
  });

  // Updates
  // store: the Microsoft Store copy, which the Store updates.
  const store = !!process.windowsStore;
  ipcMain.handle('update:state', () => ({ ...update, supported: !!updater, store, version: app.getVersion() }));
  ipcMain.handle('update:check', async () => {
    if (!updater) return { ...update, supported: false, store };
    try { await updater.checkForUpdates(); } catch (e) { setUpdate({ state: 'error', error: String(e?.message || e).split('\n')[0] }); }
    return { ...update, supported: true };
  });
  ipcMain.handle('update:install', () => { if (update.state === 'ready') { quitting = true; updater.quitAndInstall(false, true); } });

  // Forget every remembered device identity (after someone reinstalled DropWave on their PC).
  ipcMain.handle('security:forgetKeys', () => {
    for (const id of Object.keys(settings.knownKeys || {})) forgetDevice(id);
    save('settings.json', settings);
    return Object.keys(settings.knownKeys || {}).length;
  });

  ipcMain.handle('settings:chooseSaveDir', async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Save received files to', defaultPath: settings.saveDir, properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return publicState();
    settings.saveDir = r.filePaths[0];
    engine.setSaveDir(settings.saveDir);
    save('settings.json', settings);
    return publicState();
  });

  const findPeer = (peerId) => {
    const p = allPeers().find((x) => x.id === peerId);
    if (!p) throw new Error('That device is no longer online');
    return p;
  };

  // Computers get a direct TCP transfer; phones/TVs get download links in their browser.
  const sendTo = sendToDevice = async (peer, paths) => {
    const id = await sendToRaw(peer, paths);
    if (id) resend.set(id, { peerId: peer.id, paths: [...paths] });
    return id;
  };
  const sendToRaw = async (peer, paths) => {
    if (!peer.web) {
      // Let the receiving PC play media straight from us ("Play now") while it decides or copies.
      return engine.sendPaths(peer, paths, {
        streamLink: web ? (files) => web.addStreamLink(files.map((f) => ({ abs: f.abs, name: f.path }))) : null,
      });
    }
    const files = await collectFiles(paths);
    if (!files.length) throw new Error('Nothing to send — the folder is empty');
    return web.offer(peer.id, files.map((f) => ({ abs: f.abs, name: f.path, size: f.size })));
  };

  ipcMain.handle('send:paths', async (_e, peerId, paths) => {
    const clean = (paths || []).filter((p) => typeof p === 'string' && p && fs.existsSync(p));
    if (!clean.length) throw new Error('Could not read the dropped items');
    return sendTo(findPeer(peerId), clean);
  });

  // ---- vault ----
  const knownPeer = (peerId) => allPeers().find((x) => x.id === peerId) || chats.threads[peerId]?.peer || null;
  const vaultAdd = (peer, item) => {
    const it = { id: crypto.randomUUID(), peer: { id: peer.id, name: peer.name, kind: peer.kind || peer.platform, web: !!peer.web }, at: Date.now(), ...item };
    vault.push(it);
    saveVault();
    return it;
  };
  // Files for a device: sent now if it is online, else kept (with a line in the chat) until it is back.
  const filesFor = async (peerId, paths) => {
    const clean = (paths || []).filter((p) => typeof p === 'string' && p && fs.existsSync(p));
    if (!clean.length) throw new Error('Could not read the dropped items');
    const online = allPeers().find((x) => x.id === peerId);
    if (online) { await sendTo(online, clean); return { sent: true }; }
    const peer = knownPeer(peerId);
    if (!peer) throw new Error('That device is no longer online');
    const names = clean.map((p) => path.basename(p));
    const msg = { id: crypto.randomUUID(), dir: 'out', text: `📎 ${names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3} more` : names.join(', ')}`, at: Date.now(), status: 'queued' };
    addMessage(peer, msg);
    vaultAdd(peer, { paths: clean, msgId: msg.id });
    return { queued: true, name: peer.name };
  };
  let vaultBusy = false;
  flushVault = async () => {
    if (vaultBusy || !vault.length) return;
    vaultBusy = true;
    try {
      vault = vault.filter((x) => Date.now() - x.at < VAULT_KEEP);
      for (const item of [...vault]) {
        const peer = allPeers().find((p) => p.id === item.peer.id);
        if (!peer) continue;
        try {
          if (item.text) {
            if (peer.web) { if (!web?.sendText(peer.id, item.text)) throw new Error('That device is no longer connected'); }
            else await engine.sendText(peer, item.text);
          }
          const paths = (item.paths || []).filter((p) => fs.existsSync(p));
          if (paths.length) await sendTo(peer, paths);
          if (item.msgId) updateMessage(item.peer.id, item.msgId, { status: 'sent', error: undefined });
          vault = vault.filter((x) => x.id !== item.id);
          saveVault();
        } catch (e) {
          console.warn('[vault]', item.peer.name, e.message);
        }
      }
    } finally { vaultBusy = false; }
  };
  // ---- TV remote (Android TV / Google TV) ----
  let tvHub = null;
  const tv = () => {
    if (tvHub) return tvHub;
    const { TvHub } = require('./tv.cjs');
    tvHub = new TvHub(dataFile('tv.json'));
    tvHub.on('changed', () => push('tv', { type: 'list', ...tvHub.list() }));
    tvHub.on('state', (s) => push('tv', { type: 'state', state: s }));
    tvHub.on('closed', (host) => push('tv', { type: 'closed', host }));
    return tvHub;
  };
  const tvCall = (fn) => async (_e, ...a) => { try { return await fn(...a); } catch (e) { throw new Error(e.code === 'pair' || e.message === 'pair' ? 'pair' : (e.message || 'TV error')); } };
  ipcMain.handle('tv:list', tvCall(() => tv().list()));
  ipcMain.handle('tv:find', tvCall((on) => { tv().find(!!on); return tv().list(); }));
  ipcMain.handle('tv:pair', tvCall((host, name) => tv().pairStart(String(host), String(name || 'TV'))));
  ipcMain.handle('tv:code', tvCall((code) => tv().pairCode(String(code))));
  ipcMain.handle('tv:open', tvCall(async (host) => { await tv().open(String(host)); return tv().list(); }));
  ipcMain.handle('tv:close', tvCall(() => { tv().close(); return tv().list(); }));
  ipcMain.handle('tv:key', tvCall((code, dir) => tv().key(Number(code) | 0, Number(dir) || 3)));
  ipcMain.handle('tv:text', tvCall((s) => tv().text(String(s || '').slice(0, 500))));
  ipcMain.handle('tv:launch', tvCall((link) => { const l = String(link); if (!/^(https?:|market:|spotify:|vnd\.|intent:)/i.test(l)) throw new Error('Not a link'); tv().launch(l); }));
  ipcMain.handle('tv:rename', tvCall((host, name) => { tv().rename(String(host), String(name)); return tv().list(); }));
  ipcMain.handle('tv:forget', tvCall((host) => { tv().forget(String(host)); return tv().list(); }));

  // Screens and windows to choose from for "Screen to TV" (with small previews).
  ipcMain.handle('screen:sources', async () => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: true });
    const own = new Set(BrowserWindow.getAllWindows().map((w) => w.getMediaSourceId?.()).filter(Boolean));
    const screens = list.filter((s) => s.id.startsWith('screen:'));
    return list.filter((s) => !own.has(s.id) && s.name && !/^(Program Manager|Default IME|MSCTFIME UI)$/.test(s.name))
      .map((s) => {
        const screen = s.id.startsWith('screen:');
        return { id: s.id, screen, name: screen ? (screens.length > 1 ? `Screen ${screens.indexOf(s) + 1}` : 'Whole screen') : s.name,
          thumb: s.thumbnail?.isEmpty() ? null : s.thumbnail.toDataURL(), icon: s.appIcon && !s.appIcon.isEmpty() ? s.appIcon.toDataURL() : null };
      });
  });
  ipcMain.handle('screen:choose', (_e, id) => { nextShareSource = typeof id === 'string' ? id : null; });
  // "Screen to TV": the offer and the stop go to DropWave TV from here, not from the page,
  // because the page's CSP only lets it talk to itself (connect-src 'self'). Only a TV on the
  // local network, and only these two calls.
  ipcMain.handle('tv:rtc', (_e, host, port, what, body) => new Promise((resolve) => {
    const lan = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)\d{1,3}\.\d{1,3}(\.\d{1,3})?$/;
    if (typeof host !== 'string' || !lan.test(host) || !Number.isInteger(port) || port < 1 || port > 65535 || !['offer', 'stop'].includes(what)) return resolve({ error: 'Not a TV on this Wi-Fi' });
    const data = Buffer.from(typeof body === 'string' ? body.slice(0, 256 * 1024) : '');
    const req = require('http').request({ host, port, path: `/rtc/${what}`, method: 'POST', timeout: 25000, headers: { 'Content-Type': 'text/plain', 'Content-Length': data.length } }, (res) => {
      let txt = ''; res.setEncoding('utf8');
      res.on('data', (c) => { if (txt.length < 512 * 1024) txt += c; });
      res.on('end', () => { try { resolve(JSON.parse(txt || '{}')); } catch { resolve({ error: 'The TV sent something unexpected' }); } });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', (e) => resolve({ error: e.message === 'timeout' ? 'The TV didn’t answer in time. Is DropWave TV open on it?' : 'The TV didn’t answer. Is DropWave TV open on it?' }));
    req.end(data);
  }));

  // "Show on TV": photos, videos and music from this PC on a TV with Chromecast built-in.
  let castHub = null;
  const cast = () => {
    if (castHub) return castHub;
    const { CastHub } = require('./cast.cjs');
    castHub = new CastHub();
    castHub.on('changed', () => push('cast', { type: 'list', ...castHub.list() }));
    castHub.on('state', (s) => push('cast', { type: 'state', state: s }));
    castHub.on('closed', () => push('cast', { type: 'closed' }));
    app.on('before-quit', () => castHub?.stop());
    return castHub;
  };
  ipcMain.handle('cast:find', tvCall((on) => { cast().find(!!on); return cast().list(); }));
  ipcMain.handle('cast:connect', tvCall((host) => cast().connect(String(host))));
  ipcMain.handle('cast:disconnect', tvCall(() => { cast().disconnect(); return cast().list(); }));
  ipcMain.handle('cast:pick', tvCall(async () => {
    const r = await dialog.showOpenDialog(win, { title: 'Show on TV', properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Photos, videos and music', extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'mp4', 'm4v', 'mov', 'webm', 'mkv', 'mp3', 'm4a', 'aac', 'wav', 'ogg', 'flac', 'opus'] }] });
    return r.canceled ? [] : cast().add(r.filePaths);
  }));
  ipcMain.handle('cast:add', tvCall((paths) => cast().add((Array.isArray(paths) ? paths : []).map(String))));
  ipcMain.handle('cast:remove', tvCall((id) => cast().remove(Number(id))));
  ipcMain.handle('cast:show', tvCall((id) => cast().show(Number(id))));
  ipcMain.handle('cast:control', tvCall((action, value) => cast().control(String(action), value)));

  ipcMain.handle('vault:list', () => vaultList());
  ipcMain.handle('vault:remove', (_e, id) => {
    const it = vault.find((x) => x.id === id || (x.msgId && x.msgId === id));
    if (!it) return vaultList();
    vault = vault.filter((x) => x !== it);
    if (it.msgId) updateMessage(it.peer.id, it.msgId, { status: 'failed', error: 'Removed from the Vault' });
    saveVault();
    return vaultList();
  });
  ipcMain.handle('vault:files', (_e, peerId, paths) => filesFor(String(peerId), paths));
  ipcMain.handle('vault:pick', async (_e, peerId) => {
    const peer = knownPeer(String(peerId));
    const r = await dialog.showOpenDialog(win, { title: `Send to ${peer?.name || 'device'}`, properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return null;
    return filesFor(String(peerId), r.filePaths);
  });
  setTimeout(() => flushVault(), 8000);

  ipcMain.handle('send:pick', async (_e, peerId, kind) => {
    const peer = findPeer(peerId);
    const r = await dialog.showOpenDialog(win, {
      title: `Send to ${peer.name}`,
      properties: kind === 'folder' ? ['openDirectory'] : ['openFile', 'multiSelections'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    return sendTo(peer, r.filePaths);
  });

  // Explorer "Send with DropWave": the UI takes the waiting paths and sends them to a chosen device.
  ipcMain.handle('send:pending', () => pendingSend);
  ipcMain.handle('send:pendingDone', () => { pendingSend = null; });

  // Clipboard / text sharing
  ipcMain.handle('clipboard:read', () => clip.readText());
  ipcMain.handle('clipboard:write', (_e, text) => clip.writeText(String(text || '')));
  // Remote control. The window turns it on only after the user presses "Allow" during a
  // screen share, and off when they stop it or the share ends.
  // DROPWAVE_INPUT_LOG (testing only): write the events to that file instead of moving the mouse.
  const inputLog = process.env.DROPWAVE_INPUT_LOG;
  ipcMain.handle('input:control', async (_e, on) => {
    controlOn = !!on;
    if (inputLog) { fs.appendFileSync(inputLog, JSON.stringify({ control: controlOn }) + '\n'); return controlOn; }
    if (controlOn) { await remoteInput.start(); win?.flashFrame(false); }
    else remoteInput.stop();
    return controlOn;
  });
  ipcMain.on('input:event', (_e, ev) => {
    if (!controlOn) return;
    if (inputLog) fs.appendFileSync(inputLog, JSON.stringify(ev) + '\n');
    else remoteInput.handle(ev);
  });
  // Phone on PC (Android app)
  ipcMain.handle('phone:list', () => ({ phones: phoneHub.list(), timeline: phoneHub.timeline, asks: phoneHub.pendingAsks(), remote: phoneHub.remoteState() }));
  ipcMain.handle('phone:cmd', (_e, id, cmd) => phoneHub.command(String(id), cmd));
  ipcMain.handle('call:dismiss', (_e, id) => phoneHub.dismissCall(String(id)));
  ipcMain.handle('remote:respond', (_e, id, allow, always) => phoneHub.respond(String(id), !!allow, !!always));
  ipcMain.handle('remote:revoke', (_e, id) => phoneHub.revoke(String(id)));
  ipcMain.handle('photos:get', (_e, id) => phoneHub.photos(String(id)));
  ipcMain.handle('photos:load', (_e, id, opts) => phoneHub.photosLoad(String(id), opts || {}));
  ipcMain.handle('photos:download', (_e, id, ids) => phoneHub.photosGet(String(id), Array.isArray(ids) ? ids.map(String) : []));
  ipcMain.handle('mirror:start', (_e, id) => phoneHub.mirrorStart(String(id)));
  // A stream window finished subscribing: send the codec setup again with the next key frame.
  ipcMain.on('mirror:ready', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    const m = streamMeta.get(w);
    if (m) m.primed = false;
    // An app window: ask the helper for a fresh key frame right away.
    for (const [id, win] of mirrorWins) if (win === w && appWins.has(id)) web?.mirrorSend(id, { t: 'refresh' });
  });
  screen2.ipc(ipcMain);
  // Home camera (homecam.cjs). Only the main window may use it.
  const cams = homecamStore();
  for (const [name, fn] of Object.entries({
    state: homecamState, day: (cam, day) => cams.day(String(cam), String(day)), remove: (cam, day) => cams.remove(String(cam), String(day)),
    do: (id, what, more) => {
      id = String(id);
      if (what === 'watch') return phoneHub.homecamWatch(id);
      if (what === 'unwatch') return phoneHub.homecamUnwatch(id);
      if (!['start', 'stop', 'set', 'state'].includes(what)) throw new Error('Unknown');
      if (what === 'start') homecamAllow(id, true); // asked for here, so its clips are wanted here
      const m = {}; for (const k of ['front', 'torch', 'sound', 'follow', 'hold']) if (typeof more?.[k] === 'boolean') m[k] = more[k];
      for (const k of ['z', 'x', 'y', 'bright', 'spin']) if (Number.isFinite(more?.[k])) m[k] = more[k];
      return phoneHub.homecamDo(id, what, m);
    },
    photo: (cam, jpg) => cams.photo(String(cam), jpg),
    allow: (id, yes) => { homecamAllow(String(id), !!yes); return homecamState(); },
    keep: (k) => {
      if ([1, 3, 7, 14, 30, 0].includes(k?.days)) settings.homecamDays = k.days;
      if ([10, 25, 50, 100, 250, 500].includes(k?.gb)) settings.homecamGb = k.gb;
      save('settings.json', settings); cams.prune(); return homecamState();
    },
    choose: async () => {
      const r = await dialog.showOpenDialog(win, { title: 'Keep the recordings in', defaultPath: settings.homecamDir || settings.saveDir, properties: ['openDirectory', 'createDirectory'] });
      if (!r.canceled && r.filePaths[0]) { settings.homecamDir = r.filePaths[0]; save('settings.json', settings); }
      return homecamState();
    },
    folder: () => { fs.mkdirSync(cams.root, { recursive: true }); return shell.openPath(cams.root); },
  })) ipcMain.handle(`homecam:${name}`, (e, ...a) => { if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('Not allowed'); return fn(...a); });
  // Broken-screen kit (broken.cjs). Only the main window may use it.
  const kit = new (require('./broken.cjs').BrokenKit)({ adb: () => usb?.adb, devices: () => usb?.devices || [], file: path.join(app.getPath('userData'), 'broken.json'), saveDir: () => settings.rescueDir || settings.saveDir });
  kit.on('job', (j) => push('broken-job', j));
  for (const [name, fn] of Object.entries({
    status: () => kit.status(), lock: () => kit.lock(), look: () => kit.look(), open: (o) => kit.open(o || {}), stay: (on) => kit.stayReady(!!on), options: () => kit.devOptions(), save: () => kit.save(),
    choose: async () => {
      const r = await dialog.showOpenDialog(win, { title: 'Copy the phone to', defaultPath: kit.place().dir, properties: ['openDirectory', 'createDirectory'] });
      if (r.canceled || !r.filePaths[0]) return kit.place();
      settings.rescueDir = r.filePaths[0]; save('settings.json', settings);
      return kit.moved();
    },
    pause: () => kit.pause(),
    folder: () => { const dir = kit.view()?.dir; if (dir && fs.existsSync(dir)) return shell.openPath(dir); throw new Error('Nothing is copied yet.'); },
  })) ipcMain.handle(`broken:${name}`, (e, arg) => { if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('Not allowed'); return fn(arg); });
  ipcMain.handle('appwin:start', (_e, phoneId, pkg, label) => appWindowStart(String(phoneId), String(pkg), String(label || '')));
  ipcMain.handle('mirror:stop', (_e, id) => phoneHub.mirrorStop(String(id)));
  // ---- game capture (phone screen window) ----
  const capId = (e) => { const id = mirrorIdOf(e.sender); if (!id) throw new Error('Not a phone screen window'); return id; };
  // Stream quality: saved for next time and sent to a phone that is streaming now (newer phones change on the fly).
  ipcMain.handle('mirror:quality', (e, q) => {
    const C = require('./capture-core.js');
    const r = C.streamRequest(q || {});
    settings.mirrorQuality = r; save('settings.json', settings);
    const id = mirrorIdOf(e.sender);
    return { live: !!(id && web?.mirrorSend(id, { t: 'quality', s: JSON.stringify(r) })), quality: r };
  });
  ipcMain.on('mirror:key', (e) => { const id = mirrorIdOf(e.sender); if (id) web?.mirrorSend(id, { t: 'key' }); });
  ipcMain.on('mirror:probe', (e, n) => { const id = mirrorIdOf(e.sender); if (id) web?.mirrorSend(id, { t: 'probe', s: String(Number(n) || 0) }); });
  ipcMain.handle('cap:state', (e) => capture.state(capId(e)));
  ipcMain.handle('cap:rec', (e, on, name) => {
    const id = capId(e);
    return on ? capture.recStart(id, String(name || 'Phone')) : capture.recStop(id);
  });
  ipcMain.handle('cap:replay', (e, seconds) => capture.replay(capId(e), seconds));
  ipcMain.handle('cap:replay-save', (e, name) => capture.saveReplay(capId(e), String(name || 'Phone')));
  ipcMain.on('cap:audio-config', (e, cfg) => { const id = mirrorIdOf(e.sender); if (id) capture.audioConfig(id, cfg); });
  ipcMain.on('cap:audio', (e, data, pts, dur) => { const id = mirrorIdOf(e.sender); if (id) capture.audio(id, data, Number(pts) || 0, Number(dur) || 0); });
  ipcMain.on('cap:hotkeys', (e, on) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return;
    hotkeyWins.delete(w); if (on) hotkeyWins.add(w);
    syncHotkeys();
  });
  // The phone screen window's own title bar buttons, full screen and exact sizes (for OBS).
  ipcMain.handle('win:ctl', (e, what, a, b) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w || w === win) return null;
    if (what === 'min') w.minimize();
    else if (what === 'max') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (what === 'close') w.close();
    else if (what === 'full') w.setFullScreen(a == null ? !w.isFullScreen() : !!a);
    else if (what === 'size') {
      const W = Math.round(Number(a)), H = Math.round(Number(b));
      if (W >= 200 && H >= 150 && W <= 7680 && H <= 4320) { if (w.isFullScreen()) w.setFullScreen(false); if (w.isMaximized()) w.unmaximize(); w.setContentSize(W, H); w.center(); }
    }
    return { full: w.isFullScreen(), max: w.isMaximized(), top: w.isAlwaysOnTop() };
  });
  ipcMain.handle('webcam:start', (_e, id, front) => phoneHub.webcamStart(String(id), !!front));
  ipcMain.handle('webcam:stop', (_e, id) => phoneHub.webcamStop(String(id)));
  ipcMain.handle('scan:start', (_e, id) => phoneHub.scanStart(String(id)));
  ipcMain.handle('flow:get', () => ({ ...(flow?.state() || {}), config: settings.kvm || { on: false }, allowed: settings.kvmAllowed || {} }));
  ipcMain.handle('flow:set', (_e, patch) => {
    const c = { on: false, peer: '', side: 'right', ...settings.kvm, ...patch };
    settings.kvm = { on: !!c.on, peer: String(c.peer || ''), side: c.side === 'left' ? 'left' : 'right' };
    save('settings.json', settings);
    flow?.sync();
    return { ...(flow?.state() || {}), config: settings.kvm, allowed: settings.kvmAllowed || {} };
  });
  ipcMain.handle('flow:forget', (_e, id) => {
    const a = { ...settings.kvmAllowed }; delete a[String(id)];
    settings.kvmAllowed = a; save('settings.json', settings);
    if (flow?.peer?.id === String(id) && !flow.outgoing) flow.stop();
    return a;
  });
  ipcMain.handle('mic:start', (_e, id) => phoneHub.micStart(String(id)));
  ipcMain.handle('mic:stop', (_e, id) => phoneHub.micStop(String(id)));
  ipcMain.handle('webcam:set', (_e, id, patch) => phoneHub.webcamSet(String(id), patch && typeof patch === 'object' ? patch : {}));
  ipcMain.handle('callwin:size', (_e, h) => { if (callWin && !callWin.isDestroyed()) callWin.setSize(540, Math.max(110, Math.min(360, Number(h) || 130))); });
  ipcMain.handle('vcam:status', () => vcamStatus());
  ipcMain.handle('usb:status', () => usb.status());
  ipcMain.handle('usb:download', () => usb.download());
  ipcMain.handle('usb:pair', (_e, code, addr) => usb.pair(code, addr));
  ipcMain.handle('usb:install', async (_e, apk) => {
    const d = usb.ready();
    if (!d) throw new Error('Connect the phone with a USB cable first (Settings › Phones & TVs › Connect over a USB cable).');
    let file = apk && String(apk);
    if (!file) {
      const r = await dialog.showOpenDialog(win, { title: 'Install an app on the phone', filters: [{ name: 'Android apps', extensions: ['apk'] }], properties: ['openFile'] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      file = r.filePaths[0];
    }
    if (!/\.apk$/i.test(file) || !fs.existsSync(file)) throw new Error('That isn’t an .apk file');
    return { ...(await usb.install(d.serial, file)), name: path.basename(file) };
  });
  ipcMain.handle('usb:radios', async () => { const d = usb.ready(); return d ? { usb: true, ...(await usb.radios(d.serial)) } : { usb: false }; });
  ipcMain.handle('usb:radio', async (_e, which, on) => {
    const d = usb.ready();
    if (!d || !['wifi', 'bluetooth'].includes(which)) throw new Error('Needs the USB cable');
    const r = await usb.setRadio(d.serial, which, !!on);
    if (!r.ok) throw new Error(`The phone didn’t allow that${r.error ? `: ${r.error}` : ''}`);
    return usb.radios(d.serial);
  });
  ipcMain.handle('vcam:install', () => vcamInstall());
  ipcMain.handle('vcam:start', (e) => vcamStart(e.sender.id));
  ipcMain.handle('vcam:stop', (e) => { if (!vcam || vcam.owner == null || vcam.owner === e.sender.id) vcamStop(); return { on: false }; });
  ipcMain.on('vcam:frame', (e, data) => vcamFrame(data, e.sender.id));
  ipcMain.handle('win:top', (e, on) => { const w = BrowserWindow.fromWebContents(e.sender); if (w && w !== win) w.setAlwaysOnTop(!!on, 'floating'); return !!on; });
  ipcMain.on('mirror:input', (_e, id, ev) => phoneHub.mirrorInput(String(id), ev));
  ipcMain.handle('mirror:shot', async (_e, name, dataUrl) => {
    const m = /^data:image\/png;base64,(.+)$/.exec(String(dataUrl || ''));
    if (!m) return null;
    const dir = path.join(settings.saveDir, 'Phone');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `Screenshot ${String(name || 'phone').replace(/[<>:"/\\|?*]/g, '_')} ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.png`);
    fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
    return file;
  });
  ipcMain.handle('backup:get', (_e, id) => phoneHub.backupState(String(id)));
  ipcMain.handle('backup:set', (_e, id, on) => phoneHub.backupSet(String(id), !!on));
  ipcMain.handle('backup:now', (_e, id) => phoneHub.backupCheck(String(id)));
  ipcMain.handle('sms:get', (_e, id) => phoneHub.sms(String(id)));
  ipcMain.handle('sms:load', (_e, id) => phoneHub.smsLoad(String(id)));
  ipcMain.handle('sms:open', (_e, id, thread, address) => phoneHub.smsOpen(String(id), thread, address));
  ipcMain.handle('sms:send', (_e, id, to, text) => phoneHub.smsSend(String(id), to, text));
  // Contacts, apps, phone controls: one question, one answer from the phone.
  const RPC_OK = new Set(['contacts', 'contactPhoto', 'apps', 'appIcons', 'appAction', 'controls', 'controlsSet']);
  ipcMain.handle('phone:rpc', (_e, id, method, args) => {
    if (!RPC_OK.has(method)) throw new Error('Unknown request');
    return phoneHub.rpc(String(id), method, args && typeof args === 'object' ? args : {}, method === 'contacts' || method === 'apps' ? 30000 : 20000);
  });
  ipcMain.handle('camera:take', (_e, id, mode) => phoneHub.cameraTake(String(id), mode === 'video' ? 'video' : 'photo'));
  ipcMain.handle('camera:copy', (_e, p) => {
    if (typeof p !== 'string' || !fs.existsSync(p) || !/\.(jpe?g|png|webp)$/i.test(p)) return false;
    const img = nativeImage.createFromPath(p);
    if (img.isEmpty()) return false;
    return clip.writeImage(img).then(() => true, () => false);
  });
  ipcMain.handle('image:preview', (_e, p) => {
    if (typeof p !== 'string' || !fs.existsSync(p)) return null;
    const img = nativeImage.createFromPath(p);
    return img.isEmpty() ? null : img.resize({ width: 640, quality: 'good' }).toDataURL();
  });
  ipcMain.handle('apps:apk', (_e, id, pkg, name, size) => phoneHub.appApk(String(id), String(pkg || ''), String(name || ''), Number(size) || 0));
  ipcMain.handle('files:get', (_e, id) => phoneHub.files(String(id)));
  ipcMain.handle('files:list', (_e, id, rel, hidden) => phoneHub.filesList(String(id), String(rel || ''), hidden));
  ipcMain.handle('files:download', (_e, id, names) => phoneHub.filesGet(String(id), Array.isArray(names) ? names.map(String) : []));
  ipcMain.handle('rtc:send', async (_e, peerId, msg) => {
    const peer = findPeer(peerId);
    if (!peer.web) return engine.sendRtc(peer, msg); // another PC: over the encrypted engine channel
    if (!web?.sendRtc(peer.id, msg)) throw new Error('That device is no longer connected');
  });
  ipcMain.handle('text:send', async (_e, peerId, text) => {
    const peer = findPeer(peerId);
    if (peer.web) { if (!web?.sendText(peer.id, text)) throw new Error('That device is no longer connected'); return; }
    return engine.sendText(peer, text);
  });

  // Chat
  ipcMain.handle('chat:list', () => chatSummaries());
  ipcMain.handle('chat:get', (_e, peerId) => chats.threads[peerId]?.messages || []);
  ipcMain.handle('chat:open', (_e, peerId) => {
    openChat = peerId || null;
    const t = peerId && chats.threads[peerId];
    if (t && t.unread) { t.unread = 0; saveChats(); push('chat-read', peerId); }
  });
  ipcMain.handle('chat:clear', (_e, peerId) => { delete chats.threads[peerId]; saveChats(); return chatSummaries(); });
  ipcMain.handle('chat:send', async (_e, peerId, text) => {
    const body = String(text || '').trim().slice(0, 100 * 1024);
    if (!body) throw new Error('Nothing to send');
    const known = allPeers().find((x) => x.id === peerId) || chats.threads[peerId]?.peer || { id: peerId, name: 'Unknown' };
    const msg = { id: crypto.randomUUID(), dir: 'out', text: body, at: Date.now(), status: 'sending' };
    addMessage(known, msg);
    if (!allPeers().some((x) => x.id === peerId) && chats.threads[peerId]) { // away: keep it until it is back
      updateMessage(peerId, msg.id, { status: 'queued' });
      vaultAdd(known, { text: body, msgId: msg.id });
      return msg.id;
    }
    try {
      const peer = findPeer(peerId);
      if (peer.web) { if (!web?.sendText(peer.id, body)) throw new Error('That device is no longer connected'); }
      else await engine.sendText(peer, body);
      updateMessage(peerId, msg.id, { status: 'sent' });
    } catch (e) {
      updateMessage(peerId, msg.id, { status: 'failed', error: String(e.message || e).slice(0, 160) });
    }
    return msg.id;
  });
  ipcMain.handle('link:open', (_e, url) => { if (/^https?:\/\//i.test(String(url))) shell.openExternal(String(url)); });

  ipcMain.handle('transfer:cancel', (_e, id) => { if (!web?.cancel(id)) engine.cancel(id); });
  ipcMain.handle('transfer:hold', (_e, id, on) => !!(web?.hold(String(id), !!on) || engine.hold(String(id), !!on)));
  // Send a failed / cancelled transfer again (same device, same files). The old history row goes.
  ipcMain.handle('transfer:retry', async (_e, id) => {
    const h = history.items.find((x) => x.id === id);
    if (!h?.retry) throw new Error('This transfer can’t be sent again');
    const paths = h.retry.paths.filter((p) => fs.existsSync(p));
    if (!paths.length) throw new Error('The files were moved or deleted');
    const newId = await sendTo(findPeer(h.retry.peerId), paths);
    history.items = history.items.filter((x) => x.id !== id);
    save('history.json', history);
    return newId;
  });

  ipcMain.handle('ownwifi', async (_e, what) => {
    if (what === 'start' || what === 'replace') {
      if (!settings.webEnabled || !web) return { ...ownWifi.state(), error: webError || 'Phone & TV access is turned off. Turn it on in Settings first.' };
      await (what === 'replace' ? ownWifi.replace(stopHotspot) : ownWifi.start());
    } else if (what === 'stop') ownWifi.stop();
    return ownWifiState();
  });
  ipcMain.handle('web:qr', async () => {
    const info = { ...webInfo(), offline: !localIPv4s().some((i) => !i.virtual && !i.address.startsWith(OWN_PREFIX)) };
    if (!info.primary || info.offline) return { ...info, primary: null, urls: [], qr: null }; // only WSL / virtual addresses: a phone can't open those
    const qr = await QRCode.toDataURL(`${info.primary}/?k=${settings.webPin}`, { margin: 1, width: 360, errorCorrectionLevel: 'M', color: { dark: '#0b0d14', light: '#ffffff' } });
    return { ...info, qr };
  });
  ipcMain.handle('web:resetPin', () => {
    settings.webPin = newPin();
    save('settings.json', settings);
    web?.kickAll();
    push('state', publicState());
    return publicState();
  });

  ipcMain.handle('request:respond', (_e, id, accept, trust) => {
    const p = pendingRequests.get(id);
    if (!p) return;
    if (accept && trust && p.request.from.id && !settings.trusted.some((d) => d.id === p.request.from.id)) {
      settings.trusted.push({ id: p.request.from.id, name: p.request.from.name });
      save('settings.json', settings);
    }
    pendingRequests.delete(id);
    p.resolve(!!accept);
    win?.flashFrame(false);
  });

  ipcMain.handle('peer:add', async (_e, address) => {
    const [ip, port] = String(address).trim().split(':');
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) throw new Error('Enter an IP address like 192.168.1.20');
    return engine.probe(ip, Number(port) || DEFAULT_TCP_PORT);
  });

  // Received files still on disk (newest first), with a dwfile:// url the viewer can read.
  ipcMain.handle('received:list', () => received.listReceived(history.items).map((r) => ({ ...r, url: received.fileUrl(r.path) })));
  ipcMain.handle('viewer:open', (_e, v) => { if (Array.isArray(v?.items) && v.items.length) openViewerWindow({ items: v.items, index: Number(v.index) || 0 }); });
  ipcMain.handle('viewer:get', () => viewerNow);
  ipcMain.handle('viewer:pin', (e, on) => { const w = BrowserWindow.fromWebContents(e.sender); if (w !== viewerWin) return false; w.setAlwaysOnTop(!!on); return w.isAlwaysOnTop(); });
  ipcMain.handle('history:clear', () => { history.items = []; save('history.json', history); return []; });

  ipcMain.handle('shell:open', (_e, p) => {
    if (typeof p === 'string' && fs.existsSync(p)) return shell.openPath(p);
  });
  ipcMain.handle('shell:show', (_e, p) => {
    if (typeof p === 'string' && fs.existsSync(p)) shell.showItemInFolder(p);
    else { fs.mkdirSync(settings.saveDir, { recursive: true }); shell.openPath(settings.saveDir); }
  });
  ipcMain.handle('shell:openSaveDir', () => { fs.mkdirSync(settings.saveDir, { recursive: true }); return shell.openPath(settings.saveDir); });

  // Network check: why devices can't see each other, with one-click (UAC) fixes.
  // The search and the ports follow the network (netwatch.cjs): no restart after Private, a firewall yes or a new Wi-Fi.
  const diagCtx = () => ({
    exe: process.execPath, engineOk: !!engine?.server, webOk: !settings.webEnabled || !!web, peerCount: allPeers().length,
  });
  let lastChecks = [];
  netWatch = new NetWatch({
    trouble: () => lastChecks.some((c) => !c.ok && ['profile', 'firewall'].includes(c.id)),
    changed: async () => { lastChecks = await diagnostics.runChecks(diagCtx()); push('net-checks', lastChecks); },
    reopen: async () => {
      await Promise.all([engine?.reopen(), web ? web.reopen() : startWeb(), tvlib?.reopen()]);
      ghar?.reopen(); castHub?.reopen(); tvHub?.reopen();
      push('state', publicState()); push('peers', allPeers());
    },
  });
  ipcMain.handle('diag:run', async () => (lastChecks = await diagnostics.runChecks(diagCtx())));
  ipcMain.handle('diag:fix', async (_e, id) => {
    const ok = await diagnostics.fix(String(id), diagCtx(), lastChecks.find((c) => c.id === id));
    if (ok) await netWatch.now('fix').catch(() => {});
    lastChecks = await diagnostics.runChecks(diagCtx());
    return { ran: ok, checks: lastChecks };
  });

  // In-app player: a stream from another PC ("Play now") or a file already on this PC.
  ipcMain.handle('player:open', (_e, { url, file, name } = {}) => {
    let src, local = false;
    if (typeof url === 'string' && /^http:\/\/[\d.]+:\d{1,5}\/s\/[a-f0-9]{32}\/\d+(\/[^?#]*)?$/.test(url)) src = url;
    else if (typeof file === 'string' && fs.existsSync(file) && fs.statSync(file).isFile()) { src = require('node:url').pathToFileURL(file).href; local = true; }
    else throw new Error('Nothing to play');
    openPlayer(src, String(name || path.basename(file || 'Media')), local);
  });
}

// ---- lifecycle ----
// ---- auto-update (GitHub releases) ----
let update = { state: 'idle' }; // idle | checking | available | downloading | ready | latest | error
let updater = null;
function setUpdate(u) { update = { ...update, ...u }; push('update', update); }
function initUpdater() {
  // Only the installed app updates itself (dev builds and test profiles don't).
  // The Microsoft Store build is updated by the Store.
  if (!app.isPackaged || PROFILE || process.windowsStore) return;
  try { updater = require('electron-updater').autoUpdater; } catch { return; }
  updater.autoDownload = true;
  updater.autoInstallOnAppQuit = true;
  updater.on('checking-for-update', () => setUpdate({ state: 'checking' }));
  updater.on('update-available', (i) => setUpdate({ state: 'downloading', version: i.version, percent: 0 }));
  updater.on('update-not-available', () => setUpdate({ state: 'latest', checkedAt: Date.now() }));
  updater.on('download-progress', (p) => setUpdate({ state: 'downloading', percent: Math.round(p.percent) }));
  updater.on('update-downloaded', (i) => {
    setUpdate({ state: 'ready', version: i.version });
    notify('DropWave update ready', `Version ${i.version} will install when you restart DropWave.`);
  });
  updater.on('error', (e) => setUpdate({ state: 'error', error: String(e?.message || e).split('\n')[0].slice(0, 160) }));
  const check = () => updater.checkForUpdates().catch(() => {});
  setTimeout(check, 10000);
  setInterval(check, 6 * 60 * 60 * 1000);
}

// ---- Explorer "Send with DropWave" ----
// Explorer starts DropWave once per selected item ("--send <path>"); the single-instance lock
// forwards each to this process, so collect them briefly and show one "Send to…" picker.
let sendQueue = [];
let sendTimer = null;
let pendingSend = null; // paths waiting for the UI to pick a device
function pathsFromArgv(argv) {
  if (!argv.includes('--send')) return [];
  // Chromium may reorder switches and, in dev, passes the app folder as an argument too,
  // so take every absolute, existing path except the executable and the app itself.
  const skip = new Set([process.execPath, ...(app.isPackaged ? [] : [app.getAppPath()])].map((p) => path.resolve(p).toLowerCase()));
  return argv.slice(1).filter((a) => a && !a.startsWith('-') && path.isAbsolute(a)
    && !skip.has(path.resolve(a).toLowerCase()) && fs.existsSync(a));
}
function queueSend(paths) {
  if (!paths.length) return;
  sendQueue.push(...paths);
  clearTimeout(sendTimer);
  sendTimer = setTimeout(() => {
    pendingSend = [...new Set(sendQueue)];
    sendQueue = [];
    showWindow();
    push('send-request', pendingSend);
  }, 700);
}

app.on('second-instance', (_e, argv) => {
  const paths = pathsFromArgv(argv);
  if (paths.length) queueSend(paths); else showWindow();
});

app.whenReady().then(async () => {
  // Screen sharing: share the main screen (with its sound on Windows). The share is only ever
  // started after the user accepts a request or presses "Share screen" in DropWave.
  // DROPWAVE_SHARE_SOURCE (demos/screenshots only): share the window whose title contains this
  // text instead of the whole screen, so a demo never shows someone's real desktop.
  const demoSource = process.env.DROPWAVE_SHARE_SOURCE;
  session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
    // A screen or window picked in DropWave ("Screen to TV" › choose), used once.
    const want = nextShareSource; nextShareSource = null;
    desktopCapturer.getSources({ types: demoSource || want?.startsWith('window:') ? ['window'] : ['screen'] })
      .then((sources) => {
        const src = demoSource ? sources.find((s) => s.name.includes(demoSource)) : (want && sources.find((s) => s.id === want)) || sources[0];
        // Sound: the PC's whole output (Windows can't take one window's sound alone).
        callback(src ? { video: src, ...(process.platform === 'win32' && !demoSource ? { audio: 'loopback' } : {}) } : {});
      })
      .catch(() => callback({}));
  });
  const firstRun = !fs.existsSync(dataFile('settings.json'));
  settings = load('settings.json', defaultSettings());
  if (!firstRun && !Object.hasOwn(load('settings.json', {}), 'guideDone')) settings.guideDone = true;
  if (firstRun) settings.newsSeen = app.getVersion(); // a new install: nothing is "new" yet
  // Test profiles get a distinguishable default name, but never override a name the user chose.
  if (firstRun && PROFILE) settings.deviceName = `${os.hostname()} (${PROFILE})`;
  // Always write back, so settings added in a newer version (e.g. the identity key) persist.
  save('settings.json', settings);
  history = load('history.json', { items: [] });
  received.handleProtocol(protocol, { getHistory: () => history.items, vendorDir: path.join(__dirname, 'web', 'vendor', 'pdfjs'), also: (f) => homecamStore().own(f) });
  chats = load('chats.json', { threads: {} });
  // load() merges objects, so a list is read as it is.
  try { vault = JSON.parse(fs.readFileSync(dataFile('vault.json'), 'utf8')); } catch { vault = []; }
  vault = (Array.isArray(vault) ? vault : Object.values(vault)).filter((x) => x && x.peer?.id && Date.now() - x.at < VAULT_KEEP);
  nativeTheme.themeSource = settings.theme;
  nativeTheme.on('updated', () => { applyTheme(); monitor?.refresh(); orb?.look(); push('state', publicState()); });

  if (!settings.webPin) { settings.webPin = newPin(); save('settings.json', settings); }
  phoneHub = new PhoneHub({
    push, notify,
    web: () => web,
    settings: () => settings,
    saveSettings: (patch) => { Object.assign(settings, patch); save('settings.json', settings); push('state', publicState()); },
    clipboard, remoteInput,
    focused: () => !!win && win.isVisible() && win.isFocused(),
    attention: (title, body) => { notify(title, body); win?.flashFrame(true); },
    transfer: handleTransfer,
    openMirror,
    openCam,
    camFrame: (id, type, pts, data) => sendFrame(camWins.get(id), type, pts, data),
    camState: (id, s) => { const w = camWins.get(id); if (w && !w.isDestroyed()) w.webContents.send('mirror-state', s); },
    micFrame: (id, type, pts, data) => { if (win && !win.isDestroyed()) win.webContents.send('mic-frame', { id, type, data: Buffer.from(data) }); }, // a copy: a view into the socket's buffer doesn't reach the window
    micState: (id, s) => push('phone-mic', { id, ...s }),
    homecam: homecamNews,
    homecamFrame: (id, type, pts, data) => { if (win && !win.isDestroyed()) win.webContents.send('homecam-frame', { id, type, pts, data: Buffer.from(data) }); },
    mirrorFrame: (id, type, pts, data) => { sendFrame(mirrorWins.get(id), type, pts, data); capture.video(id, type, pts, data); },
    // Always ask (newer phones then send stats and take changes live); the default is what the mirror always sent.
    mirrorQuality: () => settings.mirrorQuality || { res: '720p', fps: 60, quality: 'balanced', game: false },
    mirrorState: (id, s) => { const w = mirrorWins.get(id); if (w && !w.isDestroyed()) w.webContents.send('mirror-state', s); },
    inputLog: process.env.DROPWAVE_INPUT_LOG,
    battery: pcBattery,
  });
  phoneHub.start();
  const directWifi = () => { const s = ownWifi.state(); return s.on || s.busy; };
  printShop = setupPrintShop({
    load, save, web: () => web, settings: () => settings,
    saveSettings: (patch) => { Object.assign(settings, patch); save('settings.json', settings); },
    push, notify, openDocs, iconPath, lan: localIPv4s, directWifi,
  });
  printShop.register();
  collector = setupCollector({
    load, save, web: () => web, settings: () => settings,
    saveSettings: (patch) => { Object.assign(settings, patch); save('settings.json', settings); },
    push, notify, iconPath, lan: localIPv4s, directWifi,
  });
  collector.register();
  exam = setupExam({ web: () => web, push, settings: () => settings });
  exam.register();
  ghar = setupGhar({ web: () => web, engine: () => engine, push, notify, settings: () => settings, load, save,
    focused: () => !!win && win.isVisible() && win.isFocused() });
  ghar.register();
  // PC library on the TV: DropWave TV plays this PC's movies with its own player (no screen-share lag).
  tvlib = setupTvLib({ app, settings: () => settings, tvs: () => ghar.tvs, push, nativeImage,
    saveSettings: (patch) => { Object.assign(settings, patch); save('settings.json', settings); } });
  tvlib.register(ipcMain, dialog, () => win);
  tvlib.start();
  hisab = setupHisab({ web: () => web, push, settings: () => settings, load, save,
    docsDir: () => path.join(app.getPath('documents'), 'DropWave Bills') });
  hisab.register();
  bills = setupBills({ web: () => web, push, notify, settings: () => settings, load, save, onOpen: () => push('open-view', 'bills') });
  bills.register();
  setupAiApps();
  setupTalk();
  setupKit({ app }).register(); // File tools: save / read / temp for the tools that run in the page
  registerIpc();
  await startEngine();
  usb = new UsbLink({ dir: app.getPath('userData'), ports: () => (web ? [web.port, web.tlsInfo?.port] : []) });
  usb.on('status', (st) => { push('usb', st); screen2.push('usb', st); });
  usb.on('connected', (d) => console.log('[usb] phone connected', d.serial, d.model));
  await startWeb();
  printShop.begin();
  collector.begin();
  ghar.start();
  if (settings.usb) usb.start();
  netWatch.start();
  require('electron').powerMonitor.on('resume', () => setTimeout(() => netWatch.now('awake').catch(() => {}), 4000)); // the Wi-Fi needs a moment
  const startupSend = pathsFromArgv(process.argv);
  if (startupSend.length) pendingSend = startupSend; // picked up by the UI via send:pending
  createWindow();
  initUpdater();
  setupMonitor();
  setupCare();
  createTray();
  monitor.begin();
});

app.on('before-quit', () => { quitting = true; netWatch?.stop(); ai?.stop(); talk?.stop(); orb?.stop(); screen2.stop(); ownWifi.stop(); monitor?.stop(); care?.stop(); vcamStop(); controlOn = false; remoteInput.stop(); phoneHub?.stop(); usb?.stop(); ghar?.stop(); });
app.on('will-quit', (e) => {
  if (engine || web) {
    e.preventDefault();
    const eng = engine, w = web;
    engine = null; web = null;
    // Never wait long: an update can only install once DropWave is gone.
    Promise.race([Promise.allSettled([eng?.stop(), w?.stop()]), new Promise((r) => setTimeout(r, 2500))]).finally(() => app.exit(0));
  }
});
app.on('window-all-closed', () => { /* keep running in tray */ });
