// The floating button of "Talk to DropWave": always at the edge of the screen while it listens. Press it (or say
// "DropWave") and it shows that it hears you, what it understood and the answer. It never takes the keyboard focus.
// The same window holds the microphone and plays the answers, so it is there, unseen, when the button is hidden.
// The window is as wide as the answer card, but only the button's own square exists until there is something to say.
const path = require('node:path');
const { BrowserWindow, Menu, ipcMain, screen } = require('electron');

const W = 430, H = 148, D = 96; // the window, and the square of the button in it

function createOrb({ get, set, voice, dark, language, open }) {
  let win = null, drag = null, wide = false, ready = false, last = null, seen = false, ears = { on: false };
  const alive = () => !!win && !win.isDestroyed();
  const send = (c, v) => { if (alive() && ready) win.webContents.send(c, v); };
  const spot = () => { const p = get().orbAt || {}; return { side: p.side === 'left' ? 'left' : 'right', y: Number.isFinite(p.y) ? Math.min(1, Math.max(0, p.y)) : 0.72, display: p.display }; };
  const words = () => ({ dark: dark(), hindi: language() === 'hi', side: spot().side });

  function put() {
    if (!alive() || drag) return;
    const s = spot(), d = screen.getAllDisplays().find((x) => x.id === s.display) || screen.getPrimaryDisplay(), a = d.workArea;
    win.setBounds({ x: s.side === 'right' ? a.x + a.width - W : a.x, y: Math.round(a.y + s.y * (a.height - H)), width: W, height: H });
    shape();
  }
  /** Outside this shape the window is not there: clicks go to whatever is behind it. */
  function shape() {
    if (!alive()) return;
    win.setShape([wide ? { x: 0, y: 0, width: W, height: H } : { x: spot().side === 'right' ? W - D : 0, y: (H - D) / 2, width: D, height: D }]);
  }
  function show() {
    if (alive()) return;
    ready = false; wide = false;
    win = new BrowserWindow({
      width: W, height: H, frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: false, resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
      focusable: false, skipTaskbar: true, show: false, title: 'DropWave voice button',
      webPreferences: { preload: path.join(__dirname, 'orb-preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
    });
    win.setMenu(null); win.setAlwaysOnTop(true, 'floating');
    win.webContents.on('will-navigate', (e) => e.preventDefault()); win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.on('closed', () => { win = null; ready = false; seen = false; clearInterval(drag?.timer); drag = null; });
    win.loadFile(path.join(__dirname, 'orb.html')); put();
  }
  function hide() { if (alive()) win.destroy(); win = null; }
  /** Every change of the voice state comes through here. */
  function state(v) {
    last = v; if (!v.on) { hide(); return; }
    if (!alive()) show(); send('orb:state', slim(v)); visible();
  }
  function visible() { const want = !!last?.pack.asr && (last.orb || !last.wake); if (!alive() || !ready || seen === want) return; seen = want; if (seen) win.showInactive(); else win.hide(); }
  /** To the microphone's side: { on, mic } to listen or not; { beep }, { play }, { say }, { hush }. */
  function ear(m) { if ('on' in m) ears = { on: m.on, mic: m.mic ?? ears.mic ?? '' }; send('orb:ear', 'on' in m ? { ...m, ...ears } : m); }
  const slim = (v) => ({ status: v.status, error: v.error, armedMs: v.armedMs, wake: v.wake, voice: v.voiceNow, row: v.log[0] ? { id: v.log[0].id, said: v.log[0].said, reply: v.log[0].reply, ok: v.log[0].ok } : null });

  /** Let go: it glides to the nearer edge and stays there. */
  function settle() {
    const b = win.getBounds(), s = spot(), cx = b.x + (s.side === 'right' ? W - D / 2 : D / 2), d = screen.getDisplayNearestPoint({ x: Math.round(cx), y: b.y + H / 2 }), a = d.workArea;
    const side = cx > a.x + a.width / 2 ? 'right' : 'left', y = Math.min(a.y + a.height - H, Math.max(a.y, b.y));
    // where the window has to be, as it is laid out now, for the button to be at that edge
    const to = (side === 'right' ? a.x + a.width - D : a.x) - (s.side === 'right' ? W - D : 0), from = { x: b.x, y: b.y }, t0 = Date.now();
    drag = { timer: setInterval(() => {
      if (!alive()) return;
      const t = Math.min(1, (Date.now() - t0) / 260), e = 1 - (1 - t) ** 4;
      win.setBounds({ x: Math.round(from.x + (to - from.x) * e), y: Math.round(from.y + (y - from.y) * e), width: W, height: H });
      if (t < 1) return;
      clearInterval(drag.timer); drag = null;
      set({ orbAt: { side, y: (y - a.y) / Math.max(1, a.height - H), display: d.id } });
      send('orb:side', side); put();
    }, 10) };
  }

  const mine = (e) => alive() && e.sender === win.webContents;
  ipcMain.handle('orb:start', (e) => { if (!mine(e)) return null; ready = true; setTimeout(() => { visible(); send('orb:ear', ears); }, 60); return { look: words(), state: last && slim(last) }; });
  ipcMain.on('orb:press', (e) => { if (mine(e)) voice().press(); });
  ipcMain.on('orb:ear', (e, m) => { if (mine(e) && m && typeof m === 'object') voice().fromEar(m); });
  ipcMain.on('orb:wide', (e, v) => { if (mine(e) && wide !== !!v) { wide = !!v; shape(); } });
  ipcMain.on('orb:drag', (e, on) => {
    if (!mine(e)) return;
    if (on && !drag) {
      const from = screen.getCursorScreenPoint(), b = win.getBounds();
      drag = { timer: setInterval(() => { if (alive()) { const p = screen.getCursorScreenPoint(); win.setBounds({ x: b.x + p.x - from.x, y: b.y + p.y - from.y, width: W, height: H }); } }, 10) };
    } else if (!on && drag) { clearInterval(drag.timer); settle(); }
  });
  ipcMain.on('orb:menu', (e) => {
    if (!mine(e)) return;
    const hi = language() === 'hi', L = (a, b) => (hi ? b : a);
    Menu.buildFromTemplate([
      { label: L('What you can say', 'क्या-क्या बोल सकते हैं'), click: open }, { type: 'separator' },
      { label: L('Hide this button', 'यह बटन छिपाएँ'), click: () => voice().set({ orb: false }) }, { label: L('Stop listening', 'सुनना बंद करें'), click: () => voice().set({ on: false }) },
    ]).popup({ window: win });
  });
  for (const ev of ['display-metrics-changed', 'display-added', 'display-removed']) screen.on(ev, put);
  return { state, ear, look: () => { if (alive() && ready) win.webContents.send('orb:side', words()); }, window: () => win, stop: hide };
}

module.exports = { createOrb };
