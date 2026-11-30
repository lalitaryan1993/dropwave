// Print shop: a counter QR that any phone can scan to send PDFs and photos for printing, with no app,
// no PIN and nothing browsable. The upload server lives in webshare.cjs ("drop sessions"); this file keeps
// the shop's job queue (saved in userData so a restart keeps it), the counter window and poster, the
// "delete customer files after N days" clean-up, and opens a job in the existing Print-on-PC window.
//
// A poster is printed once and stays on the wall, so the link must not change: the counter's token is
// saved once and reused, the counter reopens by itself when DropWave starts, and the shop can use this
// PC's own Wi-Fi (Windows Mobile hotspot, always 192.168.137.1) so the router can't move the address.
// On the shop's router, DropWave warns when the address changes and shows how to keep it fixed.
const { BrowserWindow, ipcMain, dialog, shell, screen, app, nativeImage } = require('electron');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const QRCode = require('qrcode');
const hotspot = require('./hotspot.cjs');

const DROPS_DIR = 'DropWave drops';
const HOUR = 60 * 60 * 1000;
const IMG = /\.(jpe?g|png|gif|bmp)$/i;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ALNUM = 'abcdefghjkmnpqrstuvwxyz23456789';

function setupPrintShop({ load, save, web, settings, saveSettings, push, notify, openDocs, iconPath, lan }) {
  let jobs = [];
  try { jobs = (load('printjobs.json', { jobs: [] }).jobs || []).filter((j) => j && j.id && Array.isArray(j.files)); } catch {}
  let counter = null;      // { token, url, name, qr } while the counter is open
  let wifiQr = null;       // { key, qr } the "join this PC's Wi-Fi" code
  let hs = { supported: null, on: false, clients: 0, ssid: '', error: '', message: '' }; // this PC's own Wi-Fi
  let hsBusy = false;
  let warned = '';         // the address we last warned about
  let secondWin = null;
  let timer = null, watch = null;

  const persist = () => { try { save('printjobs.json', { jobs }); } catch {} };
  const keepDays = () => { const d = Number(settings().printKeepDays); return d === 0 ? 0 : d > 0 ? d : 1; };
  const ownWifi = () => settings().printWifiMode === 'own';

  // Where customers' phones reach this PC. On this PC's own Wi-Fi it never changes (192.168.137.1);
  // on the shop's router it is whatever address the router gave this PC.
  const lanAddr = () => (lan() || []).find((a) => !a.virtual && !a.address.startsWith(hotspot.HOTSPOT_PREFIX)) || null;
  const host = () => (ownWifi() ? hotspot.hotspotIp() : lanAddr()?.address || 'localhost');
  const urlOf = (token) => `http://${host()}:${web()?.port}/d/${token}`;

  function sync() {
    // The upload server forgets sessions when it restarts; follow what it really has open.
    const open = web()?.listDrops().find((d) => d.kind === 'print');
    if (!open) { counter = null; return; }
    const url = urlOf(open.token);
    if (!counter || counter.token !== open.token || counter.url !== url) counter = { token: open.token, url, name: open.name, qr: null };
    else counter.name = open.name;
  }

  const qrOf = (text, width = 720) => QRCode.toDataURL(text, { margin: 2, width, errorCorrectionLevel: 'M', color: { dark: '#0b0d14', light: '#ffffff' } });

  function wifiInfo() {
    const st = settings();
    return { mode: ownWifi() ? 'own' : 'router', ssid: st.printWifiSsid || '', pass: st.printWifiPass || '' };
  }

  function addressInfo() {
    const a = lanAddr();
    const now = host();
    const poster = settings().printPosterHost || '';
    return {
      now, poster,
      moved: !!(counter && poster && poster !== now),
      lan: a?.address || '',
      mac: a?.mac && a.mac !== '00:00:00:00:00:00' ? a.mac.toUpperCase() : '',
      router: a?.address ? `${a.address.split('.').slice(0, 3).join('.')}.1` : '',
    };
  }

  async function state() {
    sync();
    if (counter && !counter.qr) counter.qr = await qrOf(counter.url);
    const w = wifiInfo();
    if (w.mode === 'own' && w.ssid && w.pass) {
      const key = `${w.ssid}\n${w.pass}`;
      if (wifiQr?.key !== key) wifiQr = { key, qr: await qrOf(hotspot.wifiQrText(w.ssid, w.pass)) };
    }
    return {
      counter: counter ? { on: true, url: counter.url, name: counter.name, qr: counter.qr } : { on: false, name: settings().printShopName || '' },
      jobs: [...jobs].sort((a, b) => b.at - a.at),
      keepDays: keepDays(),
      autoStart: !!settings().autoStart,
      wifi: { ...w, qr: w.mode === 'own' && wifiQr ? wifiQr.qr : null, hotspot: { ...hs, busy: hsBusy } },
      address: addressInfo(),
    };
  }
  const pushState = async (extra) => { try { push('print', { ...(await state()), ...extra }); } catch {} };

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

  // ---- this PC's own Wi-Fi (Windows Mobile hotspot) ----
  async function hotspotDo(fn) {
    hsBusy = true; pushState();
    try { hs = await fn(); } finally { hsBusy = false; }
    pushState();
    return hs;
  }
  const hotspotOn = () => { const w = wifiInfo(); return hotspotDo(() => hotspot.start(w.ssid, w.pass)); };
  const hotspotOff = () => hotspotDo(() => hotspot.stop());

  const newPass = () => Array.from({ length: 10 }, () => ALNUM[crypto.randomInt(ALNUM.length)]).join('');
  const defaultSsid = () => {
    let nm = (settings().printShopName || 'Print shop').replace(/[^\x20-\x7e]/g, '').trim() || 'Print shop';
    while (Buffer.byteLength(`${nm} DropWave`) > 32) nm = nm.slice(0, -1);
    return `${nm.trim()} DropWave`;
  };

  async function setWifi(o = {}) {
    if (o.mode !== 'own') {
      const was = ownWifi();
      saveSettings({ printWifiMode: 'router' });
      if (was) await hotspotOff();
      return state();
    }
    const ssid = String(o.ssid ?? settings().printWifiSsid ?? '').trim() || defaultSsid();
    const pass = String(o.pass ?? settings().printWifiPass ?? '') || newPass();
    if (Buffer.byteLength(ssid) > 32) throw new Error('The Wi-Fi name can be at most 32 letters');
    if (!/^[\x20-\x7e]{8,63}$/.test(pass)) throw new Error('The Wi-Fi password needs 8 to 63 English letters or numbers');
    saveSettings({ printWifiMode: 'own', printWifiSsid: ssid, printWifiPass: pass });
    if (counter) await hotspotOn();
    return state();
  }

  // ---- counter on / off ----
  async function start(name) {
    const w = web();
    if (!w) throw new Error('The phone web server is off. Turn it on in Settings first.');
    const nm = String(name || '').trim().slice(0, 60) || 'Print shop';
    // The same link every time (saved once), so a printed poster keeps working after a restart.
    const { token } = w.openDrop({ kind: 'print', name: nm, token: settings().printToken });
    saveSettings({ printShopName: nm, printToken: token, printCounterOn: true });
    sync();
    if (ownWifi()) hotspotOn().catch(() => {});
    pushState();
    return state();
  }

  async function stop() {
    sync();
    if (counter) web()?.closeDrop(counter.token);
    counter = null;
    saveSettings({ printCounterOn: false });
    if (secondWin && !secondWin.isDestroyed()) secondWin.close();
    if (ownWifi()) hotspotOff().catch(() => {});
    pushState();
    return state();
  }

  /** A fresh link: old posters stop working at once (for a QR that is being misused). */
  async function newLink() {
    sync();
    const was = counter;
    if (was) web()?.closeDrop(was.token);
    counter = null;
    saveSettings({ printToken: '', printPosterHost: '' });
    if (was) return start(was.name);
    pushState();
    return state();
  }

  /** After DropWave starts (or the web server comes back): reopen the counter if it was left on. */
  async function resume() {
    if (!settings().printCounterOn || !web()) return;
    sync();
    if (!counter) { try { await start(settings().printShopName); } catch {} }
  }

  // Every minute: keep this PC's Wi-Fi on (Windows turns an idle hotspot off by itself), and warn once
  // when the router gave this PC a new address, because the printed QR no longer reaches it.
  async function check() {
    sync();
    if (counter && ownWifi() && !hsBusy) {
      hs = await hotspot.status();
      if (hs.supported && !hs.on) await hotspotOn();
    }
    const a = addressInfo();
    if (a.moved && warned !== a.now) {
      warned = a.now;
      notify('The poster QR stopped working', `This PC's address changed from ${a.poster} to ${a.now}. Open Print shop to make a new poster or keep the address fixed.`, () => push('print-open', null));
    }
    pushState();
  }

  // ---- big QR on a second screen ----
  // One QR per screen and per poster: a camera that sees two codes at once may open the wrong one.
  // 'wifi' = zone 1 (join this PC's Wi-Fi, at the door), 'send' = zone 2 (send files, at the counter).
  let secondKind = '';
  async function second(kind) {
    sync();
    if (!counter) throw new Error('Start the counter first');
    const w0 = wifiInfo();
    const wifi = kind === 'wifi';
    if (wifi && !(w0.mode === 'own' && w0.ssid)) throw new Error('Turn on this PC’s own Wi-Fi first');
    if (secondWin && !secondWin.isDestroyed()) {
      if (secondKind === kind) { secondWin.focus(); return; }
      secondWin.close();
    }
    const qr = await qrOf(wifi ? hotspot.wifiQrText(w0.ssid, w0.pass) : counter.url, 900);
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const other = displays.find((d) => d.id !== primary.id);
    const b = (other || primary).bounds;
    const w = new BrowserWindow({
      ...(other ? { x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: true } : { width: 760, height: 900, center: true }),
      frame: false, show: false, backgroundColor: '#0b0d14', title: 'Print shop · DropWave', icon: iconPath(), autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    secondWin = w; secondKind = kind;
    const own = w0.mode === 'own' && w0.ssid;
    const head = wifi
      ? `<div class="tag"><b>1</b>Wi-Fi zone</div><h1>Join our Wi-Fi</h1><div class="sub">Scan with your phone camera, then tap Join</div>`
      : `${own ? '<div class="tag"><b>2</b>Send files</div>' : ''}<h1>${esc(counter.name)}</h1><div class="sub">Scan to send files to print</div>`;
    const foot = wifi
      ? `<div class="hi">हमारे Wi-Fi से जुड़ने को स्कैन करें</div><div class="net">${esc(w0.ssid)} · ${esc(w0.pass)}</div><div class="sub" style="font-size:2.4vmin">Then scan the “Send files” code at the counter</div>`
      : `<div class="hi">प्रिंट के लिए फ़ाइलें भेजने को स्कैन करें</div><div class="sub" style="font-size:2.4vmin">${own ? `First join our Wi-Fi “${esc(w0.ssid)}”` : 'Any phone · same Wi-Fi'} · no app</div>`;
    const html = `<!doctype html><meta charset="utf-8"><title>Print shop</title><style>
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{font-family:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;color:#e8eaf3;display:grid;place-items:center;text-align:center;overflow:hidden;
background:radial-gradient(60vmax 40vmax at 100% 0,rgba(139,125,255,.28),transparent 60%),radial-gradient(50vmax 40vmax at 0 100%,rgba(44,200,234,.2),transparent 60%),#0b0d14;-webkit-app-region:drag;cursor:default}
main{display:grid;gap:2.6vmin;justify-items:center;padding:4vmin}
.tag{display:flex;align-items:center;gap:1.2vmin;padding:.6vmin 2vmin .6vmin .6vmin;border-radius:99px;background:rgba(139,125,255,.18);color:#c4bcff;font-size:2.4vmin;font-weight:600}
.tag b{display:grid;place-items:center;width:4vmin;height:4vmin;border-radius:50%;background:linear-gradient(120deg,#6d5dfc,#19b5d8);color:#fff}
h1{margin:0;font-size:5.4vmin;letter-spacing:-.02em;line-height:1.1}
.sub{font-size:3vmin;color:#a0a6bd}.net{font:600 3vmin Consolas,monospace;color:#e8eaf3}
.qr{background:#fff;border-radius:4vmin;padding:2.4vmin;box-shadow:0 5vmin 14vmin -5vmin rgba(139,125,255,.6)}
.qr img{display:block;width:min(52vmin,680px);height:min(52vmin,680px)}
.hi{font-size:2.8vmin;color:#a0a6bd}.hint{font-size:2.2vmin;color:#6e7590;margin-top:1vmin}
</style><main>${head}<div class="qr"><img src="${qr}" alt=""></div>${foot}<div class="hint">Press Esc or double-click to close</div></main>
<script>addEventListener('dblclick',()=>window.close());</script>`;
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    w.once('ready-to-show', () => w.show());
    w.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.key === 'Escape') w.close(); });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.on('closed', () => { if (secondWin === w) { secondWin = null; secondKind = ''; } });
  }

  // ---- posters (PNG), one QR each ----
  function posterHtml(kind, name, qr, w0) {
    const own = w0.mode === 'own' && w0.ssid;
    const css = `<!doctype html><meta charset="utf-8"><style>
*{box-sizing:border-box}html,body{margin:0;width:1240px;height:1754px}
body{font-family:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;color:#151827;background:#fff;display:flex;flex-direction:column;align-items:center;text-align:center;overflow:hidden}
.band{width:100%;padding:80px 80px 66px;color:#fff;background:linear-gradient(120deg,#6d5dfc,#19b5d8)}
.tag{display:inline-flex;align-items:center;gap:14px;padding:8px 26px 8px 8px;border-radius:99px;background:rgba(255,255,255,.2);font-size:30px;font-weight:600}
.tag b{display:grid;place-items:center;width:52px;height:52px;border-radius:50%;background:#fff;color:#6d5dfc;font-size:30px}
.band h1{margin:26px 0 0;font-size:92px;letter-spacing:-.02em;line-height:1.05;overflow-wrap:anywhere}.band h1:first-child{margin-top:0}.band p{margin:16px 0 0;font-size:42px;opacity:.92}
.qr{margin-top:70px;padding:34px;border:4px solid #e6e8f0;border-radius:48px}.qr img{display:block;width:720px;height:720px}
.net{display:flex;gap:40px;margin-top:44px}.net div{padding:20px 34px;border-radius:26px;background:#f5f6fa;font:700 40px Consolas,"Segoe UI",monospace}.net span{display:block;font:500 24px "Segoe UI",sans-serif;color:#8a8fa3;margin-bottom:4px}
.steps{display:flex;gap:30px;margin:56px 80px 0;width:calc(100% - 160px)}
.s{flex:1;padding:28px 22px;border-radius:30px;background:#f5f6fa;font-size:31px;line-height:1.3}.s b{display:grid;place-items:center;width:58px;height:58px;margin:0 auto 12px;border-radius:50%;color:#fff;font-size:32px;background:#6d5dfc}
.qr.w{margin-top:56px}.qr.w img{width:580px;height:580px}.hi{margin-top:48px;font-size:34px;color:#5f6478}.foot{margin-top:auto;padding:0 0 44px;font-size:26px;color:#8a8fa3}
</style>`;
    if (kind === 'wifi') {
      return `${css}<div class="band"><div class="tag"><b>1</b>Step 1 · Wi-Fi</div><h1>Join our Wi-Fi</h1><p>to send your files for printing</p></div>
<div class="qr w"><img src="${qr}" alt=""></div>
<div class="net"><div><span>Wi-Fi name</span>${esc(w0.ssid)}</div><div><span>Password</span>${esc(w0.pass)}</div></div>
<div class="steps"><div class="s"><b>1</b>Scan this code with your phone camera</div><div class="s"><b>2</b>Tap Join or Connect</div><div class="s"><b>3</b>Then scan the “Send files” code at the counter</div></div>
<div class="hi">हमारे Wi-Fi से जुड़ने के लिए QR स्कैन करें</div><div class="foot">${esc(name)} · free, no app needed · DropWave</div>`;
    }
    return `${css}<div class="band">${own ? '<div class="tag"><b>2</b>Step 2 · Send files</div>' : ''}<h1>${esc(name)}</h1><p>Scan to send your files for printing</p></div>
<div class="qr"><img src="${qr}" alt=""></div>
<div class="steps"><div class="s"><b>1</b>${own ? `Join our Wi-Fi “${esc(w0.ssid)}” first` : 'Scan this code with your phone camera'}</div><div class="s"><b>2</b>${own ? 'Scan this code, type your name and pick files' : 'Type your name and pick your files'}</div><div class="s"><b>3</b>Tap Send, then tell us your name</div></div>
<div class="hi">प्रिंट के लिए अपनी फ़ाइलें भेजने को QR स्कैन करें</div><div class="foot">${own ? 'No app · no phone number' : 'Same Wi-Fi · no app needed'} · your files stay private · DropWave</div>`;
  }

  async function poster(kind) {
    sync();
    if (!counter) throw new Error('Start the counter first');
    const w0 = wifiInfo();
    const wifi = kind === 'wifi';
    if (wifi && !(w0.mode === 'own' && w0.ssid && w0.pass)) throw new Error('Turn on this PC’s own Wi-Fi first');
    const qr = await qrOf(wifi ? hotspot.wifiQrText(w0.ssid, w0.pass) : counter.url, 900);
    const w = new BrowserWindow({ show: false, width: 1240, height: 1754, useContentSize: true, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      await w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(posterHtml(wifi ? 'wifi' : 'send', counter.name, qr, w0))}`);
      await new Promise((r) => setTimeout(r, 250));
      let img = await w.webContents.capturePage();
      if (img.getSize().width !== 1240) img = img.resize({ width: 1240, quality: 'best' });
      const file = wifi ? 'Wi-Fi poster.png' : w0.mode === 'own' ? 'Send files poster.png' : 'Print shop poster.png';
      const r = await dialog.showSaveDialog({ title: 'Save poster', defaultPath: path.join(app.getPath('pictures'), file), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      await fsp.writeFile(r.filePath, img.toPNG());
      // Remember which address went on paper, to warn if this PC's address ever changes.
      if (!wifi) { saveSettings({ printPosterHost: host() }); warned = ''; }
      shell.showItemInFolder(r.filePath);
      pushState();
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

  // ---- files the shop sends back to one customer (a scan, an edited photo, a filled form, a bill) ----
  // Copied into that job's folder, so they are deleted with it. Only the page that sent the job (its private
  // cid) can list or download them, and only while the counter is open.
  const FROM_SHOP = 'From the shop';
  async function give(id) {
    const j = find(id);
    if (!j.cid) throw new Error('This customer used an older page. Ask them to scan the QR again and send any file.');
    if (!inDrops(j.folder)) throw new Error('This job’s folder is gone');
    const r = await dialog.showOpenDialog({ title: `Send files to ${j.guest}`, properties: ['openFile', 'multiSelections'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const dir = path.join(j.folder, FROM_SHOP);
    await fsp.mkdir(dir, { recursive: true });
    j.gives ||= [];
    for (const src of r.filePaths.slice(0, 20)) {
      const st = await fsp.stat(src).catch(() => null);
      if (!st?.isFile()) continue;
      let to = path.join(dir, path.basename(src));
      for (let k = 1; await fsp.access(to).then(() => true, () => false); k++) { const e = path.extname(src); to = path.join(dir, `${path.basename(src, e)} (${k})${e}`); }
      await fsp.copyFile(src, to);
      j.gives.push({ id: crypto.randomBytes(9).toString('base64url'), name: path.basename(to), size: st.size, path: to, at: Date.now() });
    }
    persist();
    pushState();
    return { ok: true };
  }

  async function ungive(id, fileId) {
    const j = find(id);
    const f = (j.gives || []).find((x) => x.id === String(fileId));
    if (!f) return;
    if (inDrops(f.path)) await fsp.rm(f.path, { force: true }).catch(() => {});
    j.gives = j.gives.filter((x) => x !== f);
    persist();
    pushState();
  }

  /** What the server may hand to one customer's page. */
  function inbox(token, cid) {
    sync();
    if (!counter || token !== counter.token || !cid) return [];
    return jobs.filter((j) => j.cid === cid).flatMap((j) => j.gives || []);
  }

  function got(token, cid, fileId) {
    for (const j of jobs) {
      if (j.cid !== cid) continue;
      const f = (j.gives || []).find((x) => x.id === fileId);
      if (f && !f.gotAt) { f.gotAt = Date.now(); persist(); pushState(); }
    }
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
    ipcMain.handle('print:second', (_e, kind) => second(kind === 'wifi' ? 'wifi' : 'send'));
    ipcMain.handle('print:poster', (_e, kind) => poster(kind === 'wifi' ? 'wifi' : 'send'));
    ipcMain.handle('print:wifi', (_e, o) => setWifi(o));
    ipcMain.handle('print:newlink', () => newLink());
    ipcMain.handle('print:hotspot', async (_e, on) => { await (on ? hotspotOn() : hotspotOff()); return state(); });
    ipcMain.handle('print:thumb', (_e, id, i) => thumb(id, i));
    ipcMain.handle('print:give', (_e, id) => give(id));
    ipcMain.handle('print:ungive', (_e, id, fileId) => ungive(id, fileId));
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
    watch = setInterval(() => { check().catch(() => {}); }, 60 * 1000);
    watch.unref?.();
    resume().then(() => check()).catch(() => {});
  }

  return { register, begin, resume, onDrop, inbox, got, cleanup, stop: () => { clearInterval(timer); clearInterval(watch); }, pushState };
}

module.exports = { setupPrintShop };
