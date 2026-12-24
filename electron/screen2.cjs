// The phone's second screen: a window on this PC that is an extra monitor of the phone.
// DropWave's helper on the phone (elevated/SecondScreen.kt, over adb) makes the display and streams it here.
// A window has one or two panes side by side; each pane is a display of its own with its own helper.
const crypto = require('node:crypto');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const CLS = 'com.dropwave.app.elevated.SecondScreen';
const PANES = ['a', 'b'];
const PHONE = 'phone'; // the phone's own screen, shown in the main window (broken-screen kit)
const num = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

const BOX = '/sdcard/Download/DropWave'; // where pasted files stay on the phone
const MAX_FILES = 30;

/** What the user pasted or dropped, as files on this PC: paths, or a picture that is only in the clipboard. */
function takeFiles(list) {
  const made = [];
  const files = (Array.isArray(list) ? list : []).map((f) => {
    if (typeof f === 'string') return { file: f, name: path.basename(f) };
    if (!f?.data || !f.data.byteLength) return null;
    const file = path.join(os.tmpdir(), `dropwave-paste-${crypto.randomBytes(6).toString('hex')}`);
    fs.writeFileSync(file, Buffer.from(f.data)); made.push(file);
    return { file, name: path.basename(String(f.name || 'picture.png')) };
  }).filter(Boolean);
  const done = () => made.forEach((f) => fs.rm(f, { force: true }, () => {}));
  let error = '';
  if (!files.length) error = 'There is no file to paste.';
  else if (files.length > MAX_FILES) error = `Up to ${MAX_FILES} files at once. For more, use Send files.`;
  else for (const f of files) {
    let st; try { st = fs.statSync(f.file); } catch { error = 'That file isn’t there any more.'; break; }
    if (!st.isFile()) { error = 'A folder can’t go into an app. Pick the files inside it.'; break; }
    f.size = st.size;
  }
  if (error) done();
  return { files, error, done };
}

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
    cancelGive(pane);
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
        if (m.can) p.files = m.can.includes('files');
        if (m.files) { if (m.files.id === p.give?.id) p.give.answer?.(m.files); return; }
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

  /**
   * Files from this PC into the app that is open on that screen: they go to Downloads › DropWave on the phone,
   * then onto its clipboard, and are pasted (or shared, for apps that make posts). Resolves with { ok, id, app, pasted, shared } or { error }.
   */
  async function give(pane, list) {
    const p = panes.get(pane), usb = o.usb(), d = usb?.ready();
    if (!p || !d) return { error: 'The phone isn’t connected.' };
    if (p.give) return { error: 'Wait for the files before these to arrive.' };
    if (!p.files) return { error: 'Update DropWave on the phone to put files into its apps.' };
    const t = takeFiles(list);
    if (t.error) return { error: t.error };
    const id = crypto.randomBytes(5).toString('hex'), dir = `${BOX}/.dw-${id}`;
    const total = t.files.reduce((n, f) => n + f.size, 0);
    const g = p.give = { id, child: null, cancelled: false, answer: null };
    const say = (sent) => push('screen-files', { pane, id, sent, total });
    let timer = 0, before = 0;
    try {
      say(0);
      const mk = await usb.sh(d.serial, `mkdir -p ${dir}`, 8000);
      if (!mk.ok) return { error: reason(mk.err) };
      for (let i = 0; i < t.files.length && !g.cancelled; i++) {
        const f = t.files[i];
        let busy = false;
        if (f.size > 8e6) timer = setInterval(async () => { if (busy) return; busy = true; const r = await usb.sh(d.serial, `stat -c %s ${dir}/${i}`, 4000); busy = false; const n = Number(r.out); if (n && timer) say(before + Math.min(n, f.size)); }, 900);
        const r = await usb.push(d.serial, f.file, `${dir}/${i}`, (c) => { g.child = c; });
        clearInterval(timer); timer = 0;
        if (g.cancelled) break;
        if (!r.ok) return { error: /No space/i.test(r.err) ? 'The phone has no room for this.' : reason(r.err) };
        before += f.size; say(before);
      }
      if (g.cancelled || panes.get(pane) !== p) return { cancelled: true };
      const r = await new Promise((res) => {
        g.answer = res; setTimeout(() => res(null), 20000);
        if (!o.web()?.mirrorSend(p.id, { t: 'files', id, names: t.files.map((f) => f.name) })) res(null);
      });
      if (!r) return { error: 'The phone didn’t answer. Try again.' };
      if (r.error) return { error: 'The phone couldn’t save the file.' };
      return { ok: true, id, app: String(r.app || ''), pasted: !!r.pasted, shared: !!r.shared };
    } finally {
      clearInterval(timer); t.done(); p.give = null;
      usb.sh(d.serial, `rm -rf ${dir}`, 8000); // gone already when all went well
    }
  }
  function cancelGive(pane) { const g = panes.get(pane)?.give; if (g) { g.cancelled = true; try { g.child?.kill(); } catch {} } }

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
      ipcMain.handle('screen:give', guard((pane, list) => give(String(pane), list)));
      ipcMain.handle('screen:cancel', guard((pane) => cancelGive(String(pane))));
      ipcMain.on('screen:send', (e, pane, ev) => { if (own(e.sender, String(pane))) send(String(pane), ev); });
    },
  };
}

module.exports = { createSecondScreen, reason, takeFiles };
