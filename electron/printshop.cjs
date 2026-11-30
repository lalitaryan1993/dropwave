// Print shop: a counter QR that any phone can scan to send PDFs and photos for printing, with no app,
// no PIN and nothing browsable. The upload server lives in webshare.cjs ("drop sessions"); this file keeps
// the shop's job queue (saved in userData so a restart keeps it), the counter window and poster, the
// "delete customer files after N days" clean-up, and opens a job in the existing Print-on-PC window.
const { BrowserWindow, ipcMain, dialog, shell, screen, app, nativeImage } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const QRCode = require('qrcode');

const DROPS_DIR = 'DropWave drops';
const HOUR = 60 * 60 * 1000;
const IMG = /\.(jpe?g|png|gif|bmp)$/i;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function setupPrintShop({ load, save, web, settings, saveSettings, push, notify, openDocs, iconPath }) {
  let jobs = [];
  try { jobs = (load('printjobs.json', { jobs: [] }).jobs || []).filter((j) => j && j.id && Array.isArray(j.files)); } catch {}
  let counter = null;      // { token, url, name, qr } while the counter is open
  let secondWin = null;
  let timer = null;

  const persist = () => { try { save('printjobs.json', { jobs }); } catch {} };
  const keepDays = () => { const d = Number(settings().printKeepDays); return d === 0 ? 0 : d > 0 ? d : 1; };

  function sync() {
    // The upload server forgets sessions when it restarts; follow what it really has open.
    const open = web()?.listDrops().find((d) => d.kind === 'print');
    if (!open) counter = null;
    else if (!counter || counter.token !== open.token) counter = { token: open.token, url: open.url, name: open.name, qr: counter?.qr || null };
  }

  const state = () => {
    sync();
    return {
      counter: counter ? { on: true, url: counter.url, name: counter.name, qr: counter.qr } : { on: false, name: settings().printShopName || '' },
      jobs: [...jobs].sort((a, b) => b.at - a.at),
      keepDays: keepDays(),
    };
  };
  const pushState = (extra) => push('print', { ...state(), ...extra });

  const qrOf = (url, width = 720) => QRCode.toDataURL(url, { margin: 2, width, errorCorrectionLevel: 'M', color: { dark: '#0b0d14', light: '#ffffff' } });

  // ---- a customer's files arrived ----
  function onDrop(e) {
    if (e.kind !== 'print') return;
    const job = { ...e.job, status: 'new', session: e.name };
    jobs.push(job);
    persist();
    const o = job.options || {};
    const n = job.files.length;
    notify('New print job', `${job.guest} · ${n} file${n === 1 ? '' : 's'} · ${o.copies || 1} cop${(o.copies || 1) === 1 ? 'y' : 'ies'} · ${o.color === false ? 'black & white' : 'colour'}`, () => push('print-open', null));
    pushState({ fresh: job.id });
  }

  // Only ever touch folders DropWave made for customers.
  const inDrops = (p) => { const parts = path.resolve(String(p || '')).split(path.sep); const i = parts.lastIndexOf(DROPS_DIR); return i >= 0 && i < parts.length - 2; };
  const removeFolder = (j) => (inDrops(j.folder) ? fsp.rm(j.folder, { recursive: true, force: true }).catch(() => {}) : Promise.resolve());

  async function cleanup() {
    const days = keepDays();
    if (!days) return;
    const cut = Date.now() - days * 24 * HOUR;
    const old = jobs.filter((j) => j.at < cut);
    if (!old.length) return;
    for (const j of old) await removeFolder(j);
    jobs = jobs.filter((j) => j.at >= cut);
    persist();
    pushState();
  }

  // ---- counter on / off ----
  async function start(name) {
    const w = web();
    if (!w) throw new Error('The phone web server is off. Turn it on in Settings first.');
    sync();
    if (counter) return state();
    const nm = String(name || '').trim().slice(0, 60) || 'Print shop';
    saveSettings({ printShopName: nm });
    const { token, url } = w.openDrop({ kind: 'print', name: nm });
    counter = { token, url, name: nm, qr: await qrOf(url) };
    pushState();
    return state();
  }

  function stop() {
    sync();
    if (counter) web()?.closeDrop(counter.token);
    counter = null;
    if (secondWin && !secondWin.isDestroyed()) secondWin.close();
    pushState();
    return state();
  }

  // ---- big QR on a second screen ----
  async function second() {
    sync();
    if (!counter) throw new Error('Start the counter first');
    if (secondWin && !secondWin.isDestroyed()) { secondWin.focus(); return; }
    const qr = counter.qr || (counter.qr = await qrOf(counter.url, 900));
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const other = displays.find((d) => d.id !== primary.id);
    const b = (other || primary).bounds;
    const w = new BrowserWindow({
      ...(other ? { x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: true } : { width: 760, height: 900, center: true }),
      frame: false, show: false, backgroundColor: '#0b0d14', title: 'Print shop · DropWave', icon: iconPath(), autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    secondWin = w;
    const html = `<!doctype html><meta charset="utf-8"><title>Print shop</title><style>
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{font-family:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;color:#e8eaf3;display:grid;place-items:center;text-align:center;overflow:hidden;
background:radial-gradient(60vmax 40vmax at 100% 0,rgba(139,125,255,.28),transparent 60%),radial-gradient(50vmax 40vmax at 0 100%,rgba(44,200,234,.2),transparent 60%),#0b0d14;-webkit-app-region:drag;cursor:default}
main{display:grid;gap:3vmin;justify-items:center;padding:4vmin}
h1{margin:0;font-size:5.4vmin;letter-spacing:-.02em;line-height:1.1}
.sub{font-size:3.2vmin;color:#a0a6bd}
.qr{background:#fff;border-radius:4vmin;padding:2.4vmin;box-shadow:0 5vmin 14vmin -5vmin rgba(139,125,255,.6)}
.qr img{display:block;width:min(56vmin,700px);height:min(56vmin,700px)}
.hi{font-size:2.8vmin;color:#a0a6bd}.hint{font-size:2.2vmin;color:#6e7590;margin-top:1vmin}
</style><main><h1>${esc(counter.name)}</h1><div class="sub">Scan to send files to print</div><div class="qr"><img src="${qr}" alt=""></div>
<div class="hi">प्रिंट के लिए फ़ाइलें भेजने को स्कैन करें</div><div class="sub" style="font-size:2.4vmin">Any phone · same Wi-Fi · no app</div><div class="hint">Press Esc or double-click to close</div></main>
<script>addEventListener('dblclick',()=>window.close());</script>`;
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    w.once('ready-to-show', () => w.show());
    w.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.key === 'Escape') w.close(); });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('closed', () => { secondWin = null; });
  }

  // ---- poster (PNG) ----
  async function poster() {
    sync();
    if (!counter) throw new Error('Start the counter first');
    const qr = await qrOf(counter.url, 900);
    const html = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body{margin:0;width:1240px;height:1754px}
body{font-family:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;color:#151827;background:#fff;display:flex;flex-direction:column;align-items:center;text-align:center;overflow:hidden}
.band{width:100%;padding:90px 80px 70px;color:#fff;background:linear-gradient(120deg,#6d5dfc,#19b5d8)}
.band h1{margin:0;font-size:96px;letter-spacing:-.02em;line-height:1.05;overflow-wrap:anywhere}.band p{margin:18px 0 0;font-size:44px;opacity:.92}
.qr{margin-top:80px;padding:34px;border:4px solid #e6e8f0;border-radius:48px}.qr img{display:block;width:760px;height:760px}
.steps{display:flex;gap:36px;margin:70px 80px 0;width:calc(100% - 160px)}
.s{flex:1;padding:30px 24px;border-radius:30px;background:#f5f6fa;font-size:32px;line-height:1.3}.s b{display:grid;place-items:center;width:62px;height:62px;margin:0 auto 14px;border-radius:50%;color:#fff;font-size:34px;background:#6d5dfc}
.hi{margin-top:56px;font-size:34px;color:#5f6478}.foot{margin-top:auto;padding:0 0 44px;font-size:26px;color:#8a8fa3}
</style><div class="band"><h1>${esc(counter.name)}</h1><p>Scan to send your files for printing</p></div>
<div class="qr"><img src="${qr}" alt=""></div>
<div class="steps"><div class="s"><b>1</b>Scan this code with your phone camera</div><div class="s"><b>2</b>Type your name and pick your files</div><div class="s"><b>3</b>Tap Send, then tell us your name</div></div>
<div class="hi">प्रिंट के लिए अपनी फ़ाइलें भेजने को QR स्कैन करें</div><div class="foot">Same Wi-Fi · no app needed · your files stay private · DropWave</div>`;
    const w = new BrowserWindow({ show: false, width: 1240, height: 1754, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
      await new Promise((r) => setTimeout(r, 250));
      let img = await w.webContents.capturePage();
      if (img.getSize().width !== 1240) img = img.resize({ width: 1240, quality: 'best' });
      const r = await dialog.showSaveDialog({ title: 'Save poster', defaultPath: path.join(app.getPath('pictures'), 'Print shop poster.png'), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      await fsp.writeFile(r.filePath, img.toPNG());
      shell.showItemInFolder(r.filePath);
      return { ok: true, path: r.filePath };
    } finally { try { w.destroy(); } catch {} }
  }

  // ---- one job ----
  const find = (id) => { const j = jobs.find((x) => x.id === String(id)); if (!j) throw new Error('That job is gone'); return j; };

  async function print(j) {
    // The print window deletes its folder when it closes, so give it copies.
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dropwave-printjob-'));
    const files = [];
    for (const f of j.files) {
      try { const to = path.join(dir, path.basename(f.path)); await fsp.copyFile(f.path, to); files.push({ path: to, name: f.name, size: f.size }); } catch {}
    }
    if (!files.length) { fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); throw new Error('The files are gone from this PC'); }
    openDocs({
      id: crypto.randomUUID(), purpose: 'print', dir, from: { id: `printshop-${j.id}`, name: j.guest, kind: 'phone' }, files,
      options: { copies: j.options?.copies || 1, color: j.options?.color !== false },
    });
  }

  function thumb(id, i) {
    const f = find(id).files[Number(i)];
    if (!f || !IMG.test(f.name)) return null;
    try {
      const img = nativeImage.createFromPath(f.path);
      if (img.isEmpty()) return null;
      const { width, height } = img.getSize();
      const s = 96 / Math.max(1, Math.min(width, height));
      return `data:image/jpeg;base64,${img.resize({ width: Math.max(1, Math.round(width * s)), height: Math.max(1, Math.round(height * s)), quality: 'good' }).toJPEG(72).toString('base64')}`;
    } catch { return null; }
  }

  function register() {
    ipcMain.handle('print:state', () => state());
    ipcMain.handle('print:start', (_e, name) => start(name));
    ipcMain.handle('print:stop', () => stop());
    ipcMain.handle('print:second', () => second());
    ipcMain.handle('print:poster', () => poster());
    ipcMain.handle('print:thumb', (_e, id, i) => thumb(id, i));
    ipcMain.handle('print:job', async (_e, id, action) => {
      const j = find(id);
      if (action === 'print') await print(j);
      else if (action === 'folder') { if (inDrops(j.folder)) await shell.openPath(j.folder); }
      else if (action === 'printed' || action === 'new') { j.status = action === 'new' ? 'new' : 'printed'; j.printedAt = action === 'new' ? undefined : Date.now(); persist(); pushState(); }
      else if (action === 'delete') { await removeFolder(j); jobs = jobs.filter((x) => x !== j); persist(); pushState(); }
      else throw new Error('Unknown action');
      return state();
    });
  }

  function begin() {
    cleanup();
    timer = setInterval(cleanup, HOUR);
    timer.unref?.();
  }

  return { register, begin, onDrop, cleanup, stop: () => clearInterval(timer), pushState };
}

module.exports = { setupPrintShop };
