// The floating PC monitor: a small window that stays on top and shows what this PC is doing (RAM, CPU,
// network and more); clicked, it opens into the list of apps with what each one uses, and can close them.
// The numbers come from native/monitor (DropWaveMonitor.exe); the window is monitor.html.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = {
  on: false, look: 'bar', theme: 'dark', color: 'mint', size: 1, opacity: 100, rate: 2,
  show: { ram: true, cpu: true, net: true, gpu: false, disk: false, battery: false },
  top: true, lock: false, hideFull: true, pos: null,
};
const LOOKS = ['bar', 'card', 'drop', 'strip'], THEMES = ['dark', 'light', 'auto'], COLORS = ['mint', 'violet', 'sky', 'amber', 'rose', 'plain'];

/** Settings as they may be used: anything unknown or out of range falls back. */
function clean(c, old = DEFAULTS) {
  const p = { ...DEFAULTS, ...old, ...(c && typeof c === 'object' ? c : {}) };
  const pick = (v, list, d) => (list.includes(v) ? v : d);
  const num = (v, lo, hi, d) => (Number.isFinite(Number(v)) ? Math.max(lo, Math.min(hi, Number(v))) : d);
  const show = {}, want = { ...DEFAULTS.show, ...(old?.show || {}), ...(c?.show || {}) };
  for (const k of Object.keys(DEFAULTS.show)) show[k] = !!want[k];
  if (!Object.values(show).some(Boolean)) show.ram = true; // never an empty window
  return {
    on: !!p.on, look: pick(p.look, LOOKS, 'bar'), theme: pick(p.theme, THEMES, 'dark'), color: pick(p.color, COLORS, 'mint'),
    size: num(p.size, 0.8, 1.5, 1), opacity: Math.round(num(p.opacity, 40, 100, 100)), rate: pick(Number(p.rate), [1, 2, 5], 2), show,
    top: !!p.top, lock: !!p.lock, hideFull: !!p.hideFull,
    pos: p.pos && ['x', 'y'].every((k) => Number.isFinite(p.pos[k])) ? { x: p.pos.x, y: p.pos.y, right: !!p.pos.right, bottom: !!p.pos.bottom, display: p.pos.display } : null,
  };
}

/** Where the window goes: its place is kept as a distance from the nearest corner of the screen, so it
 *  stays put when it grows, and when the screen changes size. */
function place(pos, size, displays, main) {
  const a = (displays.find((d) => d.id === pos?.display) || main).workArea;
  const p = pos || { x: 18, y: 18, right: true, bottom: false };
  const x = p.right ? a.x + a.width - p.x - size.width : a.x + p.x, y = p.bottom ? a.y + a.height - p.y - size.height : a.y + p.y;
  return { x: Math.round(Math.max(a.x, Math.min(a.x + a.width - size.width, x))), y: Math.round(Math.max(a.y, Math.min(a.y + a.height - size.height, y))) };
}
function remember(b, d) {
  const a = d.workArea, right = b.x + b.width / 2 > a.x + a.width / 2, bottom = b.y + b.height / 2 > a.y + a.height / 2;
  const snap = (v) => (v < 14 ? 4 : v); // it settles neatly near an edge
  return { display: d.id, right, bottom, x: snap(Math.max(0, right ? a.x + a.width - b.x - b.width : b.x - a.x)), y: snap(Math.max(0, bottom ? a.y + a.height - b.y - b.height : b.y - a.y)) };
}

/** @param o {electron, exe, get() -> saved settings, set(cfg), language(), dark(), openSettings(), changed(), hidden (tests)} */
function createMonitor(o) {
  const { BrowserWindow, ipcMain, screen, shell, app } = o.electron;
  let win = null, child = null, cfg = clean(o.get()), open = false, full = false, last = null, apps = new Map(), drag = null;
  let size = { width: 230, height: 60 }, seq = 0, fails = 0, again = null, ready = false;
  const waiting = new Map(), icons = new Map();
  const send = (ch, v) => { if (win && !win.isDestroyed()) win.webContents.send(ch, v); };
  const tell = (line) => { if (child?.stdin.writable) child.stdin.write(line + '\n'); };
  const look = () => ({ ...cfg, dark: cfg.theme === 'auto' ? o.dark() : cfg.theme === 'dark', language: o.language(), right: cfg.pos?.right ?? true, bottom: cfg.pos?.bottom ?? false });

  // ---- the readings ----
  function startHelper() {
    clearTimeout(again);
    if (child || !cfg.on) return;
    if (!fs.existsSync(o.exe)) return send('monitor:error', 'missing');
    const c = child = spawn(o.exe, [String(process.pid)], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let buf = '';
    c.stdout.setEncoding('utf8');
    c.stdin.on('error', () => {});
    c.stdout.on('data', (d) => {
      if (c !== child) return;
      buf += d;
      const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const line of lines) { let m; try { m = JSON.parse(line); } catch { continue; } onLine(m); }
    });
    const gone = () => {
      if (child !== c) return;
      child = null;
      for (const r of [...waiting.values()]) r({ ok: false, error: 'stopped' });
      if (!cfg.on) return;
      if (++fails > 3) return send('monitor:error', 'stopped');
      again = setTimeout(startHelper, 2000 * fails);
    };
    c.on('error', gone); c.on('exit', gone);
    tune();
  }
  function tune() { tell(`gpu ${cfg.show.gpu ? 1 : 0}`); tell(`detail ${open && !full ? 1 : 0}`); tell(`rate ${full ? 4000 : cfg.rate * 1000}`); }
  function stopHelper() { clearTimeout(again); const c = child; child = null; c?.stdin.end(); for (const r of [...waiting.values()]) r({ ok: false, error: 'stopped' }); }
  function onLine(m) {
    if (m.t === 'r') return waiting.get(m.id)?.(m);
    if (m.t !== 's') return;
    fails = 0; last = m;
    if (m.apps) apps = new Map(m.apps.map((a) => [a.k, a]));
    const hide = cfg.hideFull && m.full;
    if (hide !== full) { full = hide; tune(); visible(); }
    if (!full) send('monitor:stats', m);
  }
  const ask = (what, rest = '') => new Promise((resolve) => {
    if (!child) return resolve({ ok: false, error: 'stopped' });
    const id = String(++seq), end = (m) => { clearTimeout(t); waiting.delete(id); resolve(m); }, t = setTimeout(() => end({ ok: false, error: 'slow' }), 12000);
    waiting.set(id, end);
    tell(`${what} ${id}${rest ? ' ' + rest : ''}`);
  });

  // ---- the window ----
  const top = () => { if (win && !win.isDestroyed()) win.setAlwaysOnTop(cfg.top, 'screen-saver'); };
  function visible() {
    if (!win || win.isDestroyed() || !ready || o.hidden) return;
    if (full) win.hide(); else if (!win.isVisible()) { win.showInactive(); top(); }
  }
  function put() {
    if (!win || win.isDestroyed() || drag) return;
    win.setBounds({ ...place(cfg.pos, size, screen.getAllDisplays(), screen.getPrimaryDisplay()), ...size });
  }
  function openWindow() {
    if (win && !win.isDestroyed()) return;
    ready = false;
    win = new BrowserWindow({
      ...size, ...place(cfg.pos, size, screen.getAllDisplays(), screen.getPrimaryDisplay()),
      frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      focusable: false, skipTaskbar: true, show: false, title: 'DropWave PC monitor', // (never takes the focus from what you are typing in)
      webPreferences: { preload: path.join(__dirname, 'monitor-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
    });
    win.setMenu(null);
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => { win = null; open = false; clearInterval(drag?.timer); drag = null; });
    win.loadFile(path.join(__dirname, 'monitor.html'));
  }

  function apply(patch, save = true) {
    const was = cfg;
    cfg = clean(patch, cfg);
    if (save) o.set(cfg);
    if (!cfg.on) { open = false; full = false; stopHelper(); if (win && !win.isDestroyed()) win.destroy(); win = null; return cfg; }
    openWindow();
    if (!child) { fails = 0; startHelper(); } else tune();
    if (!cfg.hideFull && full) { full = false; tune(); visible(); }
    if (was.size !== cfg.size) win.webContents.setZoomFactor(cfg.size);
    top(); put();
    send('monitor:look', look());
    return cfg;
  }

  const mine = (e) => !!win && !win.isDestroyed() && e.sender === win.webContents;
  function register() {
    ipcMain.handle('monitor:start', (e) => { if (!mine(e)) return null; win.webContents.setZoomFactor(cfg.size); return { look: look(), last, error: fs.existsSync(o.exe) ? '' : 'missing' }; });
    ipcMain.on('monitor:size', (e, w, h) => {
      if (!mine(e) || !Number.isFinite(w) || !Number.isFinite(h)) return;
      size = { width: Math.max(20, Math.min(900, Math.ceil(w * cfg.size))), height: Math.max(16, Math.min(1200, Math.ceil(h * cfg.size))) };
      put();
      if (!ready) { ready = true; visible(); }
    });
    ipcMain.on('monitor:open', (e, on) => { if (mine(e)) { open = !!on; tune(); } });
    ipcMain.on('monitor:drag', (e, on) => {
      if (!mine(e)) return;
      if (on && !cfg.lock && !drag) {
        const from = screen.getCursorScreenPoint(), b = win.getBounds();
        drag = { timer: setInterval(() => {
          if (!win || win.isDestroyed()) return;
          const p = screen.getCursorScreenPoint();
          win.setBounds({ x: b.x + p.x - from.x, y: b.y + p.y - from.y, ...size });
        }, 10) };
      } else if (!on && drag) {
        clearInterval(drag.timer); drag = null;
        const b = win.getBounds();
        cfg = { ...cfg, pos: remember(b, screen.getDisplayMatching(b)) };
        o.set(cfg); send('monitor:look', look()); put();
      }
    });
    ipcMain.handle('monitor:act', async (e, what, key) => {
      if (!mine(e)) return { ok: false };
      if (what === 'trim') return ask('trim');
      if (what === 'settings') { o.openSettings(); return { ok: true }; }
      const a = apps.get(String(key));
      if (!a) return { ok: false, error: 'gone' };
      if (what === 'folder') { if (a.p) shell.showItemInFolder(a.p); return { ok: !!a.p }; }
      if (a.sys || a.self) return { ok: false, error: 'protected' }; // (the helper refuses too)
      if (what === 'close' || what === 'kill') return ask(what, a.k);
      if (what === 'slow') return ask('slow', `${a.slow ? 0 : 1} ${a.k}`);
      return { ok: false };
    });
    ipcMain.handle('monitor:icon', (e, key) => {
      const p = mine(e) && apps.get(String(key))?.p;
      if (!p) return '';
      if (!icons.has(p)) icons.set(p, app.getFileIcon(p, { size: 'normal' }).then((i) => i.toDataURL()).catch(() => ''));
      return icons.get(p);
    });
    for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, put);
  }

  return {
    register, apply, config: () => cfg, window: () => win, act: ask,
    begin: () => { if (cfg.on) apply({}, false); },
    refresh: () => send('monitor:look', look()), // (the app's language or theme changed)
    stop: () => { cfg = { ...cfg, on: false }; stopHelper(); },
  };
}

module.exports = { createMonitor, clean, place, remember, DEFAULTS };
