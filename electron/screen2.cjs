// The phone's second screen: a window on this PC that is an extra monitor of the phone.
// DropWave's helper on the phone (elevated/SecondScreen.kt, over adb) makes the display and streams it here.
// A window has one or two panes side by side; each pane is a display of its own with its own helper.
const crypto = require('node:crypto');

const CLS = 'com.dropwave.app.elevated.SecondScreen';
const PANES = ['a', 'b'];
const PHONE = 'phone'; // the phone's own screen, shown in the main window (broken-screen kit)
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

/** What went wrong on the phone, in words for the user. */
function reason(err) {
  if (/ClassNotFound|NoClassDefFound|Unable to find class/i.test(err)) return 'Update DropWave on the phone: this version doesn’t have the second screen yet.';
  if (/Unable to open|No package|unable to resolve/i.test(err)) return 'Install DropWave on the phone first.';
  if (/device (offline|unauthorized|.* not found)|no devices|closed/i.test(err)) return 'The connection to the phone dropped. Check the cable or Wireless debugging.';
  return err.trim().split(/\r?\n/).pop() || 'The second screen stopped on the phone.';
}

/**
 * @param {{ usb: () => any, web: () => any, open: (hash: string) => Electron.BrowserWindow, clipboard: Electron.Clipboard,
 *   blocked?: () => string, main?: () => Electron.WebContents | null }} o
 */
function createSecondScreen(o) {
  let win = null;
  const panes = new Map(); // 'a' | 'b' -> { id, token, child, w, h, dpi }
  const push = (ch, m) => { if (win && !win.isDestroyed()) win.webContents.send(ch, m); };
  const tell = (pane, ch, m) => { if (pane !== PHONE) return push(ch, m); const c = o.main?.(); if (c && !c.isDestroyed()) c.send(ch, m); };
  const state = (pane, s) => tell(pane, 'screen-state', { pane, ...s });

  function stop(pane) {
    const p = panes.get(pane);
    if (!p) return;
    panes.delete(pane);
    o.web()?.endStream(p.token);
    try { p.child.kill(); } catch {}
  }

  function start(pane, size) {
    if (!PANES.includes(pane) && pane !== PHONE) throw new Error('Unknown pane');
    const web = o.web(), usb = o.usb(), d = usb?.ready();
    if (!web || !d) return { need: 'phone' };
    const no = o.blocked?.();
    if (no) return { error: no };
    stop(pane);
    const token = crypto.randomBytes(16).toString('hex');
    const p = { id: `s2:${pane}:${token.slice(0, 8)}`, token, child: null, w: num(size?.w, 480, 1920), h: num(size?.h, 320, 1920), dpi: num(size?.dpi, 100, 480) };
    const mine = () => panes.get(pane) === p;
    web.allowMirror(token, {
      clientId: p.id, loopback: true,
      onFrame: (type, pts, data) => {
        if (!mine()) return;
        if (type !== 7) return tell(pane, 'screen-frame', { pane, type, pts, data });
        let m; try { m = JSON.parse(data.toString('utf8')); } catch { return; }
        // An older app on the phone doesn't know "phone" and makes an empty extra screen instead.
        if (pane === PHONE && m.open && !m.phone) { stop(pane); return state(pane, { state: 'off', error: 'Update DropWave on the phone to see its screen here. Copying works without it.' }); }
        if (typeof m.copied === 'string') o.clipboard.writeText(m.copied);
        tell(pane, 'screen-info', { pane, ...m, copied: m.copied != null });
      },
      onEnd: () => { if (mine()) { stop(pane); state(pane, { state: 'off', error: reason(err) }); } },
    });
    let err = '';
    p.child = usb.helper(d.serial, CLS, [`http://127.0.0.1:${web.port}`, web.appKey(), token, p.id, p.w, p.h, p.dpi, ...(pane === PHONE ? ['phone'] : [])]);
    panes.set(pane, p);
    const log = (b) => { if (process.env.DROPWAVE_DEBUG) console.log('[screen2]', String(b).trim()); };
    p.child.stderr.on('data', (b) => { err = (err + b).slice(-1500); log(b); });
    p.child.stdout.on('data', log);
    p.child.on('error', (e) => { err += e.message; });
    p.child.on('exit', () => { if (mine()) { stop(pane); state(pane, { state: 'off', error: reason(err) }); } });
    return { ok: true, model: d.model || '', wireless: !!d.wireless };
  }

  function send(pane, ev) {
    const p = panes.get(pane);
    if (!p || !ev || typeof ev.t !== 'string') return;
    if (ev.t === 'size') { p.w = num(ev.w, 480, 1920); p.h = num(ev.h, 320, 1920); p.dpi = num(ev.dpi, 100, 480); }
    // The clipboard is read here, only when the user pastes.
    if (ev.t === 'paste') { const s = o.clipboard.readText(); if (!s) return; ev = { t: 'paste', s: s.slice(0, 200000) }; }
    o.web()?.mirrorSend(p.id, ev);
  }

  function open(name) {
    if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); return true; }
    win = o.open(`screen2=1&name=${encodeURIComponent(name || '')}`);
    win.on('closed', () => { PANES.forEach(stop); win = null; });
    win.on('enter-full-screen', () => push('screen-full', true));
    win.on('leave-full-screen', () => push('screen-full', false));
    win.webContents.on('did-start-navigation', (e) => { if (e.isMainFrame && !e.isSameDocument) PANES.forEach(stop); }); // a reload starts afresh
    return true;
  }

  const own = (sender, pane) => (pane === PHONE ? o.main?.() === sender : !!win && !win.isDestroyed() && win.webContents === sender);
  return {
    open, push, stop: () => [...PANES, PHONE].forEach(stop),
    ipc(ipcMain) {
      const guard = (f) => (e, ...a) => { if (!own(e.sender, String(a[0]))) throw new Error('Not the second screen window'); return f(...a); };
      ipcMain.handle('screen:open', (_e, name) => open(String(name || '')));
      ipcMain.handle('screen:start', guard((pane, size) => start(String(pane), size)));
      ipcMain.handle('screen:stop', guard((pane) => stop(String(pane))));
      ipcMain.on('screen:send', (e, pane, ev) => { if (own(e.sender, String(pane))) send(String(pane), ev); });
    },
  };
}

module.exports = { createSecondScreen, reason };
