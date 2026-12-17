// Wedding / function photos: guests scan one QR and send their photos and videos, in full quality, to this
// PC. No app, no PIN, no internet. Each guest gets a folder in the event's folder, and the host sees the
// photos arrive live. The upload server is webshare.cjs ("drop sessions", kind 'collect'); this file keeps
// the event (saved in userData), decides each guest's folder, skips repeats and duplicates, and makes the
// posters, the big-QR and slideshow windows and the "save everything" copy or ZIP.
//
// Like the Print shop, the link is made once per event and reused, so a printed table card keeps working
// after a restart, and a venue without a router can use this PC's own Wi-Fi (Windows Mobile hotspot). The
// hotspot is turned on only when the host asks: it changes the PC's hotspot name and password.
const { BrowserWindow, ipcMain, dialog, shell, screen, app, nativeImage } = require('electron');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const hotspot = require('./hotspot.cjs');
const { esc, qrOf, newPass, ssidFrom, renderPng } = require('./qrkit.cjs');
const { writeZip } = require('./zipstore.cjs');

const VIDEO = /\.(mp4|mov|m4v|3gp|webm|mkv|avi)$/i;
const IMAGE = /\.(jpe?g|png|webp|gif|bmp|heic|heif)$/i;
const SLIDE = /\.(jpe?g|png|webp|gif|bmp)$/i;
const KEEP_FREE = 300 * 1024 * 1024; // never fill the disk to the last byte
const cleanName = (x) => String(x).replace(/[<>:"|?*\\/\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').trim().slice(0, 60);
const fileKey = (f) => `${f.name}|${f.size}|${f.lm || 0}`;

  // ---- printed cards (PNG), one QR each ----
  const IVORY = `*{box-sizing:border-box}html,body{margin:0}body{font-family:"Segoe UI Variable","Segoe UI",system-ui,sans-serif;color:#2a1d1a;background:#fffaf2;text-align:center;overflow:hidden;position:relative}
.serif{font-family:"Palatino Linotype","Book Antiqua",Georgia,serif}
.toran{position:absolute;left:0;right:0;top:0;height:46px;background:radial-gradient(circle at 18px 0,#e8a317 17px,transparent 18px) 0 0/36px 46px repeat-x}
.toran2{position:absolute;left:0;right:0;top:26px;height:30px;background:radial-gradient(circle at 36px 0,#d35400 12px,transparent 13px) 0 0/72px 30px repeat-x;opacity:.85}
.frame{position:absolute;inset:34px;border:3px solid #d6a34a;border-radius:10px;pointer-events:none}
.q{background:#fff;border:4px solid #e8a317;border-radius:26px;padding:16px;display:inline-block}.q img{display:block}
.zone{display:inline-flex;align-items:center;gap:12px;font-weight:700;color:#7a1f2b;background:#fbeaea;border-radius:99px;padding:6px 22px 6px 6px}.zone b{width:40px;height:40px;border-radius:50%;background:#7a1f2b;color:#fff;display:grid;place-items:center}`;

  function posterHtml(kind, ev, qr, w0) {
    const own = w0.mode === 'own' && w0.ssid;
    if (kind === 'wifi') {
      return `<!doctype html><meta charset="utf-8"><style>${IVORY}html,body{width:1240px;height:874px}</style><div class="toran"></div><div class="toran2"></div><div class="frame"></div>
<div style="display:flex;align-items:center;gap:60px;padding:150px 110px 0;text-align:left">
<div class="q"><img src="${qr}" width="460" height="460"></div>
<div><div class="zone" style="font-size:30px"><b>1</b>Wi-Fi first</div>
<h1 class="serif" style="font-size:66px;margin:26px 0 10px;color:#7a1f2b;line-height:1.05">Join “${esc(w0.ssid)}”</h1>
<div style="font-size:32px;color:#8a6f5e">Password <b style="font-family:Consolas,monospace;color:#2a1d1a">${esc(w0.pass)}</b></div>
<div style="font-size:30px;color:#5a463c;margin-top:26px;line-height:1.4">Scan with your phone camera and tap Join.<br>Then scan the photo QR on your table.</div>
<div style="font-size:28px;color:#7a1f2b;margin-top:18px">पहले Wi-Fi से जुड़ें, फिर टेबल वाला QR स्कैन करें</div></div></div>`;
    }
    const step1 = own ? `Join the Wi-Fi “${esc(w0.ssid)}”` : 'Open your camera and scan';
    if (kind === 'card') {
      return `<!doctype html><meta charset="utf-8"><style>${IVORY}html,body{width:1240px;height:874px}</style><div class="toran"></div><div class="toran2"></div><div class="frame"></div>
<div style="display:flex;align-items:center;gap:60px;padding:150px 110px 0;text-align:left">
<div class="q"><img src="${qr}" width="460" height="460"></div>
<div>${own ? '<div class="zone" style="font-size:28px"><b>2</b>Send photos</div>' : ''}<h1 class="serif" style="font-size:64px;margin:20px 0 10px;color:#7a1f2b;line-height:1.05">Clicked something lovely?</h1>
<div style="font-size:32px;color:#5a463c;line-height:1.4">Scan and send it to ${esc(ev.name)} in full quality. No app, no blur.</div>
<div style="font-size:30px;color:#7a1f2b;margin-top:22px;font-weight:600">फ़ोटो और वीडियो भेजने के लिए स्कैन करें</div>
${own ? `<div style="font-size:24px;color:#8a6f5e;margin-top:18px">First join our Wi-Fi “${esc(w0.ssid)}”</div>` : ''}</div></div>`;
    }
    return `<!doctype html><meta charset="utf-8"><style>${IVORY}html,body{width:1240px;height:1754px}
.st{display:flex;gap:26px;justify-content:center;margin:52px 110px 0}.st div{flex:1;background:#fbeedb;border-radius:26px;padding:26px 18px;font-size:30px;line-height:1.3;color:#5a463c}.st b{display:grid;place-items:center;width:56px;height:56px;margin:0 auto 12px;border-radius:50%;background:#7a1f2b;color:#fff}</style>
<div class="toran"></div><div class="toran2"></div><div class="frame"></div>
<div style="padding-top:150px">${own ? '<div class="zone" style="font-size:30px"><b>2</b>Send photos</div>' : ''}
<h1 class="serif" style="font-size:104px;margin:${own ? 30 : 0}px 80px 0;color:#7a1f2b;line-height:1.05;overflow-wrap:anywhere">${esc(ev.name)}</h1>
${ev.date ? `<div style="font-size:34px;letter-spacing:.18em;text-transform:uppercase;color:#8a6f5e;margin-top:18px">${esc(ev.date)}</div>` : ''}
<div style="margin-top:60px"><div class="q"><img src="${qr}" width="640" height="640"></div></div>
<div style="font-size:46px;color:#7a1f2b;font-weight:600;margin-top:44px">Scan to share your photos &amp; videos with us</div>
<div style="font-size:36px;color:#8a6f5e;margin-top:10px">अपनी फ़ोटो और वीडियो हमारे साथ शेयर करने के लिए स्कैन करें</div>
<div class="st"><div><b>1</b>${step1}</div><div><b>2</b>Pick your photos &amp; videos</div><div><b>3</b>Tap Send. Full quality!</div></div>
<div style="position:absolute;left:0;right:0;bottom:70px;font-size:26px;color:#a08a7a">No app · no internet · no WhatsApp blur · DropWave</div></div>`;
  }


function setupCollector({ load, save, web, settings, saveSettings, push, notify, iconPath, lan, directWifi = () => false }) {
  let data = { events: [], current: '' };
  try { const d = load('collect.json', null); if (d && Array.isArray(d.events)) data = d; } catch {}
  const arriving = new Map(); // batch id -> progress
  const thumbs = new Map();   // file id -> data URL
  let hs = { supported: null, on: false, clients: 0, ssid: '', error: '', message: '' };
  let hsBusy = false;
  let exporting = null;       // { kind, done, total, ctrl }
  let qrCache = { key: '', qr: null }, wifiQrCache = { key: '', qr: null };
  let saveTimer = null, pushTimer = null, watch = null, warned = '';
  let bigWin = null, bigKind = '', showWin = null, showTimer = null, showQueue = [], showSeen = new Set();

  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { save('collect.json', data); } catch {} }, 400); };
  const cur = () => data.events.find((e) => e.id === data.current) || null;
  const byToken = (t) => data.events.find((e) => e.token === t && e.on) || null;
  const ownWifi = () => settings().collectWifiMode === 'own';
  const lanAddr = () => (lan() || []).find((a) => !a.virtual && !a.address.startsWith(hotspot.HOTSPOT_PREFIX)) || null;
  const host = () => (ownWifi() ? hotspot.hotspotIp() : lanAddr()?.address || 'localhost');
  const urlOf = (ev) => `http://${host()}:${web()?.port}/d/${ev.token}`;
  const isOpen = (ev) => !!(ev?.on && ev.token && web()?.listDrops().some((d) => d.token === ev.token));
  const allFiles = (ev) => Object.values(ev.guests || {}).flatMap((g) => g.files.map((f) => ({ ...f, guest: g })));

  function wifiInfo() {
    const st = settings();
    return { mode: ownWifi() ? 'own' : 'router', ssid: st.collectWifiSsid || '', pass: st.collectWifiPass || '' };
  }

  async function diskFree(dir) {
    try { const s = await fsp.statfs(path.parse(path.resolve(dir)).root); return s.bavail * s.bsize; } catch { return null; }
  }

  function summary(ev) {
    const files = allFiles(ev);
    const videos = files.filter((f) => VIDEO.test(f.name)).length;
    return {
      id: ev.id, name: ev.name, date: ev.date, dir: ev.dir, on: !!ev.on, created: ev.created,
      photos: files.length - videos, videos, guests: Object.keys(ev.guests || {}).length,
      bytes: files.reduce((a, f) => a + f.size, 0), dups: ev.dups || 0,
    };
  }

  async function state() {
    const ev = cur();
    let event = null;
    if (ev) {
      const open = isOpen(ev);
      const url = open ? urlOf(ev) : '';
      if (url && qrCache.key !== url) qrCache = { key: url, qr: await qrOf(url) };
      const guests = Object.values(ev.guests || {})
        .filter((g) => g.files.length)
        .map((g) => ({ id: g.id, name: g.name, folder: g.folder, last: g.last || 0, bytes: g.files.reduce((a, f) => a + f.size, 0),
          photos: g.files.filter((f) => !VIDEO.test(f.name)).length, videos: g.files.filter((f) => VIDEO.test(f.name)).length,
          files: [...g.files].sort((a, b) => b.at - a.at).map((f) => ({ id: f.id, name: f.name, size: f.size, at: f.at, video: VIDEO.test(f.name) })) }))
        .sort((a, b) => b.last - a.last);
      event = { ...summary(ev), cover: ev.cover || '', coverUrl: ev.cover ? coverData(ev) : '', open, url, qr: open ? qrCache.qr : null, guestList: guests, free: await diskFree(ev.dir) };
    }
    const w = wifiInfo();
    if (w.mode === 'own' && w.ssid && w.pass) {
      const key = `${w.ssid}\n${w.pass}`;
      if (wifiQrCache.key !== key) wifiQrCache = { key, qr: await qrOf(hotspot.wifiQrText(w.ssid, w.pass)) };
    }
    const a = lanAddr();
    return {
      event,
      events: data.events.filter((e) => e.id !== data.current).map(summary).sort((x, y) => y.created - x.created),
      arriving: [...arriving.values()].filter((p) => ev && p.token === ev.token).sort((x, y) => y.startedAt - x.startedAt),
      wifi: { ...w, qr: w.mode === 'own' ? wifiQrCache.qr : null, hotspot: { ...hs, busy: hsBusy } },
      address: { now: host(), poster: ev?.posterHost || '', moved: !!(ev && isOpen(ev) && ev.posterHost && ev.posterHost !== host()), lan: a?.address || '' },
      webOn: !!web(), exporting: exporting && { kind: exporting.kind, done: exporting.done, total: exporting.total },
      defaultDir: path.join(app.getPath('pictures'), 'DropWave events'),
    };
  }
  const pushState = async (extra) => { try { push('collect', { ...(await state()), ...extra }); } catch {} };
  const pushSoon = () => { if (pushTimer) return; pushTimer = setTimeout(() => { pushTimer = null; pushState(); }, 250); };

  const coverCache = { key: '', url: '' };
  function coverData(ev) {
    if (coverCache.key === ev.cover) return coverCache.url;
    let url = '';
    try {
      const img = nativeImage.createFromPath(ev.cover);
      if (!img.isEmpty()) { const { width } = img.getSize(); url = (width > 640 ? img.resize({ width: 640, quality: 'good' }) : img).toDataURL(); }
    } catch {}
    coverCache.key = ev.cover; coverCache.url = url;
    return url;
  }

  // ---- events ----
  async function create(o = {}) {
    const name = String(o.name || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 60);
    if (!name) throw new Error('Type the event’s name, for example “Riya’s birthday”');
    const dir = path.resolve(String(o.dir || path.join(app.getPath('pictures'), 'DropWave events', cleanName(name) || 'Event')));
    await fsp.mkdir(dir, { recursive: true });
    const was = cur();
    if (was?.on) await stop();
    const ev = { id: crypto.randomUUID(), name, date: String(o.date || '').slice(0, 40), dir, cover: '', token: '', on: false, created: Date.now(), guests: {}, dups: 0, seq: 0 };
    data.events.push(ev);
    data.current = ev.id;
    if (o.cover) await setCover(ev, o.cover);
    persist();
    return start();
  }

  async function update(o = {}) {
    const ev = cur();
    if (!ev) throw new Error('No event yet');
    if (o.name != null) { const n = String(o.name).replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 60); if (n) ev.name = n; }
    if (o.date != null) ev.date = String(o.date).slice(0, 40);
    if (o.cover === '') ev.cover = '';
    else if (o.cover) await setCover(ev, o.cover);
    persist();
    if (isOpen(ev)) openDrop(ev);
    pushState();
    return state();
  }

  async function setCover(ev, src) {
    if (!IMAGE.test(src) || !/\.(jpe?g|png|webp)$/i.test(src)) throw new Error('Choose a JPG, PNG or WEBP photo for the cover');
    const dir = path.join(app.getPath('userData'), 'collect-covers');
    await fsp.mkdir(dir, { recursive: true });
    const to = path.join(dir, `${ev.id}-${Date.now()}${path.extname(src).toLowerCase()}`);
    await fsp.copyFile(src, to);
    ev.cover = to;
  }

  function openDrop(ev) {
    const { token } = web().openDrop({ kind: 'collect', name: ev.name, token: ev.token, dir: ev.dir, meta: { date: ev.date, cover: ev.cover } });
    ev.token = token;
  }

  async function start() {
    const ev = cur();
    if (!ev) throw new Error('No event yet');
    if (!web()) throw new Error('The phone web server is off. Turn on “Phones & TVs” in Settings first.');
    openDrop(ev);
    ev.on = true;
    persist();
    if (ownWifi() && settings().collectWifiSsid) hotspotOn().catch(() => {});
    pushState();
    return state();
  }

  async function stop() {
    const ev = cur();
    if (ev?.token) web()?.closeDrop(ev.token);
    if (ev) ev.on = false;
    persist();
    if (bigWin && !bigWin.isDestroyed()) bigWin.close();
    if (ownWifi()) hotspotOff().catch(() => {});
    pushState();
    return state();
  }

  async function switchTo(id) {
    const ev = data.events.find((e) => e.id === id);
    if (!ev) throw new Error('That event is gone');
    if (cur()?.on && cur() !== ev) await stop();
    data.current = ev.id;
    persist();
    pushState();
    return state();
  }

  async function close() {
    if (cur()?.on) await stop();
    data.current = '';
    persist();
    pushState();
    return state();
  }

  /** After DropWave starts (or the web server comes back): reopen the event if it was collecting. */
  async function resume() {
    const ev = cur();
    if (!ev?.on || !web() || isOpen(ev)) return;
    try { openDrop(ev); } catch {}
    pushState();
  }

  // ---- guests' sends (called by webshare) ----
  async function prepare(token, o) {
    const ev = byToken(token);
    if (!ev) throw Object.assign(new Error('This link is no longer open'), { status: 404 });
    const free = await diskFree(ev.dir);
    if (free != null && free - o.total < KEEP_FREE) {
      notify('The event folder’s disk is full', `Guests can’t send more to “${ev.name}”. Free some space on this PC.`, () => push('collect-open', null));
      throw Object.assign(new Error('The host’s computer is full. Please tell them.'), { status: 507 });
    }
    ev.guests ||= {};
    const key = o.cid || 'nocid';
    let g = ev.guests[key];
    if (!g) {
      ev.seq = (ev.seq || 0) + 1;
      g = { id: crypto.randomBytes(6).toString('hex'), name: o.guest || `Guest ${ev.seq}`, folder: '', files: [], keys: [], last: Date.now() };
      const base = cleanName(o.guest) || `Guest ${ev.seq}`;
      const taken = new Set(Object.values(ev.guests).map((x) => x.folder.toLowerCase()));
      let folder = base;
      for (let k = 2; taken.has(folder.toLowerCase()) || fs.existsSync(path.join(ev.dir, folder)); k++) folder = `${base} (${k})`;
      g.folder = folder;
      ev.guests[key] = g;
    } else if (o.guest && o.guest !== g.name) g.name = o.guest; // they typed their name later: show it (the folder stays)
    persist();
    const keys = new Set(g.keys);
    return { dir: path.join(ev.dir, g.folder), skip: o.files.map((f, k) => (keys.has(fileKey(f)) ? k : -1)).filter((k) => k >= 0) };
  }

  async function onFile(token, f) {
    const ev = byToken(token);
    if (!ev) return { dup: false };
    const g = ev.guests?.[f.cid || 'nocid'];
    if (!g) return { dup: false };
    g.keys.push(fileKey(f));
    if (g.keys.length > 20000) g.keys = g.keys.slice(-20000);
    ev.hashes ||= [];
    if (ev.hashes.includes(f.hash)) { ev.dups = (ev.dups || 0) + 1; persist(); pushSoon(); return { dup: true }; }
    ev.hashes.push(f.hash);
    const file = { id: crypto.randomBytes(8).toString('hex'), name: f.name, size: f.size, path: f.path, at: Date.now(), lm: f.lm || 0 };
    g.files.push(file);
    g.last = Date.now();
    persist();
    if (SLIDE.test(f.name)) showQueue.unshift(file); // newest first on the slideshow
    pushSoon();
    return { dup: false };
  }

  function onProgress(p) {
    if (p.kind !== 'collect') return;
    if (p.status === 'active') arriving.set(p.id, p);
    else { arriving.set(p.id, p); setTimeout(() => { arriving.delete(p.id); pushSoon(); }, 5000); }
    pushSoon();
  }

  function onDrop(e) {
    if (e.kind !== 'collect') return;
    const ev = byToken(e.token);
    if (!ev || !e.job.files.length) return;
    const n = e.job.files.length;
    const vids = e.job.files.filter((f) => VIDEO.test(f.name)).length;
    const what = vids && vids < n ? `${n - vids} photo${n - vids === 1 ? '' : 's'} and ${vids} video${vids === 1 ? '' : 's'}` : vids ? `${vids} video${vids === 1 ? '' : 's'}` : `${n} photo${n === 1 ? '' : 's'}`;
    notify(`${e.job.guest || 'A guest'} sent ${what}`, ev.name, () => push('collect-open', null));
    pushState({ fresh: e.job.id });
  }

  // ---- host's view of the files ----
  const findFile = (id) => { const ev = cur(); for (const g of Object.values(ev?.guests || {})) { const f = g.files.find((x) => x.id === id); if (f) return { f, g, ev }; } return null; };
  async function thumb(id) {
    if (thumbs.has(id)) return thumbs.get(id);
    const hit = findFile(String(id));
    if (!hit) return null;
    let url = null;
    try { url = (await nativeImage.createThumbnailFromPath(hit.f.path, { width: 220, height: 220 })).toDataURL(); } catch {}
    if (!url && SLIDE.test(hit.f.name)) {
      try { const img = nativeImage.createFromPath(hit.f.path); if (!img.isEmpty()) url = img.resize({ height: 220, quality: 'good' }).toDataURL(); } catch {}
    }
    if (thumbs.size > 3000) thumbs.clear();
    thumbs.set(id, url);
    return url;
  }

  async function openItem(o = {}) {
    const ev = cur();
    if (!ev) return;
    if (o.file) { const hit = findFile(o.file); if (hit) await shell.openPath(hit.f.path); return; }
    if (o.guest) { const g = Object.values(ev.guests).find((x) => x.id === o.guest); if (g) await shell.openPath(path.join(ev.dir, g.folder)); return; }
    await fsp.mkdir(ev.dir, { recursive: true });
    await shell.openPath(ev.dir);
  }

  async function pickDir() {
    const r = await dialog.showOpenDialog({ title: 'Where should the photos go?', properties: ['openDirectory', 'createDirectory'], defaultPath: cur()?.dir || path.join(app.getPath('pictures')) });
    return r.canceled ? null : r.filePaths[0];
  }
  async function pickCover() {
    const r = await dialog.showOpenDialog({ title: 'Choose a cover photo', properties: ['openFile'], filters: [{ name: 'Photos', extensions: ['jpg', 'jpeg', 'png', 'webp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    let url = '';
    try { const img = nativeImage.createFromPath(r.filePaths[0]); if (!img.isEmpty()) url = img.resize({ width: 480, quality: 'good' }).toDataURL(); } catch {}
    return { path: r.filePaths[0], url };
  }

  // ---- save everything: a copy in one folder (a pen drive, say) or one ZIP ----
  async function exportAll(zip) {
    const ev = cur();
    if (!ev) throw new Error('No event yet');
    if (exporting) throw new Error('Already saving. Wait for it to finish.');
    const entries = [];
    for (const g of Object.values(ev.guests)) for (const f of g.files) if (fs.existsSync(f.path)) entries.push({ path: f.path, name: `${g.folder}/${path.basename(f.path)}`, size: f.size });
    if (!entries.length) throw new Error('No photos yet');
    const total = entries.reduce((a, e) => a + e.size, 0);
    const base = cleanName(ev.name) || 'Event';
    let target;
    if (zip) {
      const r = await dialog.showSaveDialog({ title: 'Save everything as a ZIP', defaultPath: path.join(app.getPath('desktop'), `${base}.zip`), filters: [{ name: 'ZIP file', extensions: ['zip'] }] });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      target = r.filePath;
    } else {
      const r = await dialog.showOpenDialog({ title: 'Copy everything into…', properties: ['openDirectory', 'createDirectory'], defaultPath: app.getPath('desktop') });
      if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
      target = path.join(r.filePaths[0], base);
      if (path.resolve(target).toLowerCase().startsWith(path.resolve(ev.dir).toLowerCase())) throw new Error('Choose a folder outside the event’s own folder');
    }
    const free = await diskFree(path.dirname(target));
    if (free != null && free < total + 50 * 1048576) throw new Error(`Not enough space there: ${(total / 1073741824).toFixed(1)} GB needed`);
    const ctrl = new AbortController();
    exporting = { kind: zip ? 'zip' : 'copy', done: 0, total, ctrl };
    pushState();
    let last = 0;
    const tick = (done) => { exporting.done = done; const n = Date.now(); if (n - last > 300) { last = n; pushState(); } };
    try {
      if (zip) await writeZip(target, entries, { signal: ctrl.signal, onProgress: (d) => tick(d) });
      else {
        let done = 0;
        for (const e of entries) {
          if (ctrl.signal.aborted) throw Object.assign(new Error('Stopped'), { name: 'AbortError' });
          const to = path.join(target, ...e.name.split('/'));
          await fsp.mkdir(path.dirname(to), { recursive: true });
          await fsp.copyFile(e.path, to);
          done += e.size; tick(done);
        }
      }
      shell.showItemInFolder(zip ? target : path.join(target, entries[0].name.split('/')[0]));
      return { ok: true, path: target, files: entries.length };
    } catch (e) {
      if (e.name === 'AbortError') return { ok: false, canceled: true };
      throw e;
    } finally { exporting = null; pushState(); }
  }
  const cancelExport = () => exporting?.ctrl.abort();

  // ---- this PC's own Wi-Fi ----
  async function hotspotDo(fn) {
    hsBusy = true; pushState();
    try { hs = await fn(); } finally { hsBusy = false; }
    pushState();
    return hs;
  }
  const hotspotOn = () => { const w = wifiInfo(); return hotspotDo(() => hotspot.start(w.ssid, w.pass)); };
  const hotspotOff = () => hotspotDo(() => hotspot.stop());

  async function setWifi(o = {}) {
    if (o.mode !== 'own') {
      const was = ownWifi();
      saveSettings({ collectWifiMode: 'router' });
      if (was) await hotspotOff();
      return state();
    }
    const ssid = String(o.ssid ?? settings().collectWifiSsid ?? '').trim() || ssidFrom(cur()?.name, 'Photos', 'Event');
    const pass = String(o.pass ?? settings().collectWifiPass ?? '') || newPass();
    if (Buffer.byteLength(ssid) > 32) throw new Error('The Wi-Fi name can be at most 32 letters');
    if (!/^[\x20-\x7e]{8,63}$/.test(pass)) throw new Error('The Wi-Fi password needs 8 to 63 English letters or numbers');
    saveSettings({ collectWifiMode: 'own', collectWifiSsid: ssid, collectWifiPass: pass });
    if (isOpen(cur())) await hotspotOn();
    return state();
  }

  async function check() {
    const ev = cur();
    if (isOpen(ev) && ownWifi() && !hsBusy && !directWifi() && settings().collectWifiSsid) {
      hs = await hotspot.status();
      if (hs.supported && !hs.on) await hotspotOn();
    }
    if (isOpen(ev) && ev.posterHost && ev.posterHost !== host() && warned !== host()) {
      warned = host();
      notify('The table card QR stopped working', `This PC’s address changed from ${ev.posterHost} to ${host()}. Open Event photos to save a new card.`, () => push('collect-open', null));
    }
    pushState();
  }

  async function poster(kind) {
    const ev = cur();
    if (!isOpen(ev)) throw new Error('Start collecting first');
    const w0 = wifiInfo();
    const wifi = kind === 'wifi';
    if (wifi && !(w0.mode === 'own' && w0.ssid && w0.pass)) throw new Error('Turn on this PC’s own Wi-Fi first');
    const qr = await qrOf(wifi ? hotspot.wifiQrText(w0.ssid, w0.pass) : urlOf(ev), 900);
    const tall = kind === 'poster';
    const png = await renderPng(posterHtml(kind, ev, qr, w0), 1240, tall ? 1754 : 874);
    const file = wifi ? 'Wi-Fi card.png' : tall ? `${cleanName(ev.name) || 'Event'} poster.png` : `${cleanName(ev.name) || 'Event'} table card.png`;
    const r = await dialog.showSaveDialog({ title: 'Save', defaultPath: path.join(app.getPath('pictures'), file), filters: [{ name: 'PNG picture', extensions: ['png'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    await fsp.writeFile(r.filePath, png);
    if (!wifi) { ev.posterHost = host(); warned = ''; persist(); }
    shell.showItemInFolder(r.filePath);
    pushState();
    return { ok: true, path: r.filePath };
  }

  // ---- windows for a second screen or TV ----
  function screenWindow(title, bg) {
    const displays = screen.getAllDisplays();
    const primary = screen.getPrimaryDisplay();
    const other = displays.find((d) => d.id !== primary.id);
    const b = (other || primary).bounds;
    const w = new BrowserWindow({
      ...(other ? { x: b.x, y: b.y, width: b.width, height: b.height, fullscreen: true } : { width: 1280, height: 760, center: true }),
      frame: false, show: false, backgroundColor: bg, title, icon: iconPath(), autoHideMenuBar: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    w.once('ready-to-show', () => w.show());
    w.webContents.on('before-input-event', (_e, i) => { if (i.type === 'keyDown' && i.key === 'Escape') w.close(); });
    w.webContents.on('will-navigate', (e) => e.preventDefault());
    return w;
  }

  // One QR per screen: a camera that sees two codes at once may open the wrong one.
  async function bigQr(kind) {
    const ev = cur();
    if (!isOpen(ev)) throw new Error('Start collecting first');
    const w0 = wifiInfo();
    const wifi = kind === 'wifi';
    if (wifi && !(w0.mode === 'own' && w0.ssid)) throw new Error('Turn on this PC’s own Wi-Fi first');
    if (bigWin && !bigWin.isDestroyed()) { if (bigKind === kind) return bigWin.focus(); bigWin.close(); }
    const qr = await qrOf(wifi ? hotspot.wifiQrText(w0.ssid, w0.pass) : urlOf(ev), 900);
    const w = screenWindow('Event photos · DropWave Hub', '#fffaf2');
    bigWin = w; bigKind = kind;
    const head = wifi ? `<div class="zone"><b>1</b>Wi-Fi first</div><h1 class="serif">Join “${esc(w0.ssid)}”</h1><div class="sub">Password ${esc(w0.pass)} · then scan the photo QR</div>`
      : `<h1 class="serif">${esc(ev.name)}</h1><div class="sub">Scan to send us your photos &amp; videos · full quality, no app</div>`;
    const html = `<!doctype html><meta charset="utf-8"><title>QR</title><style>${IVORY}html,body{height:100%}body{display:grid;place-items:center;-webkit-app-region:drag}
main{display:grid;gap:2.4vmin;justify-items:center}h1{margin:0;font-size:6vmin;color:#7a1f2b;line-height:1.1}.sub{font-size:2.8vmin;color:#8a6f5e}.zone{font-size:2.4vmin}.zone b{width:4vmin;height:4vmin}
.q{padding:2vmin;border-width:.5vmin;border-radius:3vmin}.q img{width:min(54vmin,700px);height:min(54vmin,700px)}.hi{font-size:2.6vmin;color:#7a1f2b}.hint{font-size:1.8vmin;color:#b8a597}
.toran{height:4vmin;background-size:3.6vmin 4vmin}.toran2{display:none}.frame{inset:2.4vmin}</style><div class="toran"></div><div class="frame"></div>
<main>${head}<div class="q"><img src="${qr}"></div><div class="hi">${wifi ? 'Wi-Fi से जुड़ने को स्कैन करें' : 'फ़ोटो भेजने के लिए स्कैन करें'}</div><div class="hint">Esc or double-click to close</div></main>
<script>addEventListener('dblclick',()=>window.close());</script>`;
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    w.on('closed', () => { if (bigWin === w) { bigWin = null; bigKind = ''; } });
  }

  // Slideshow: the guests' photos, newest first, then the rest in a shuffle. A small send QR in the corner.
  async function slideshow() {
    const ev = cur();
    if (!ev) throw new Error('No event yet');
    if (showWin && !showWin.isDestroyed()) return showWin.focus();
    const qr = isOpen(ev) ? await qrOf(urlOf(ev), 400) : '';
    const w = screenWindow(`${ev.name} · slideshow`, '#1b1210');
    showWin = w; showSeen = new Set(); showQueue = [];
    const html = `<!doctype html><meta charset="utf-8"><title>Slideshow</title><style>
*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden;background:#1b1210;font-family:"Segoe UI Variable","Segoe UI",sans-serif;cursor:none}
.bg{position:fixed;inset:-40px;background-size:cover;background-position:center;filter:blur(40px) brightness(.45);transition:opacity 1.2s}
.ph{position:fixed;inset:5vh 4vw 12vh;background-size:contain;background-position:center;background-repeat:no-repeat;transition:opacity 1.2s;opacity:0}
.ph.on,.bg.on{opacity:1}.bg{opacity:0}
.bar{position:fixed;z-index:3;left:0;right:0;bottom:0;height:12vh;display:flex;align-items:center;gap:2vw;padding:0 4vw;color:#fdf3e4;background:linear-gradient(transparent,rgba(0,0,0,.55))}
.ev{font:600 3.4vh "Palatino Linotype",Georgia,serif;color:#f6c86a}.who{font-size:2.4vh;opacity:.85}.sp{flex:1}
.qr{display:flex;align-items:center;gap:1.2vw;font-size:1.9vh;text-align:right;opacity:.92}.qr img{width:9vh;height:9vh;background:#fff;padding:.6vh;border-radius:1vh}
.toran{position:fixed;z-index:3;left:0;right:0;top:0;height:2.4vh;background:radial-gradient(circle at 1.1vh 0,#e8a317 1vh,transparent 1.1vh) 0 0/2.2vh 2.4vh repeat-x;opacity:.9}
.empty{position:fixed;inset:0;display:grid;place-items:center;text-align:center;color:#f6c86a;font:600 5vh "Palatino Linotype",Georgia,serif}.empty small{display:block;font:400 2.4vh "Segoe UI",sans-serif;color:#d8c4b0;margin-top:1.5vh}
</style><div class="toran"></div><div class="bg" id="b0"></div><div class="bg" id="b1"></div><div class="ph" id="p0"></div><div class="ph" id="p1"></div>
<div class="empty" id="empty">${esc(ev.name)}<small>Photos from the guests will play here</small></div>
<div class="bar"><div><div class="ev">${esc(ev.name)}</div><div class="who" id="who"></div></div><div class="sp"></div>${qr ? `<div class="qr"><div>Send yours<br>फ़ोटो भेजें</div><img src="${qr}"></div>` : ''}</div>
<script>let k=0;function show(src,who){k^=1;const p=document.getElementById('p'+k),b=document.getElementById('b'+k),q=document.getElementById('p'+(k^1)),c=document.getElementById('b'+(k^1));
p.style.backgroundImage=b.style.backgroundImage='url('+src+')';p.classList.add('on');b.classList.add('on');q.classList.remove('on');c.classList.remove('on');document.getElementById('who').textContent=who?'📷 '+who:'';document.getElementById('empty').style.display='none';}
addEventListener('dblclick',()=>window.close());</script>`;
    w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
    const next = async () => {
      if (!showWin || showWin.isDestroyed()) return;
      const e2 = cur();
      const pool = e2 ? allFiles(e2).filter((f) => SLIDE.test(f.name)) : [];
      let f = null;
      while (showQueue.length && !f) { const q = showQueue.shift(); f = pool.find((x) => x.id === q.id) || null; }
      if (!f && pool.length) {
        let left = pool.filter((x) => !showSeen.has(x.id));
        if (!left.length) { showSeen.clear(); left = pool; }
        f = left[crypto.randomInt(left.length)];
      }
      if (f) {
        showSeen.add(f.id);
        try {
          let img = await nativeImage.createThumbnailFromPath(f.path, { width: 1920, height: 1920 }).catch(() => null);
          if (!img || img.isEmpty()) img = nativeImage.createFromPath(f.path);
          if (!img.isEmpty()) {
            const { width, height } = img.getSize();
            if (width > 1920 || height > 1920) img = width >= height ? img.resize({ width: 1920, quality: 'good' }) : img.resize({ height: 1920, quality: 'good' });
            const src = `data:image/jpeg;base64,${img.toJPEG(85).toString('base64')}`;
            await showWin.webContents.executeJavaScript(`show(${JSON.stringify(src)}, ${JSON.stringify(f.guest?.name || '')})`).catch(() => {});
          }
        } catch {}
      }
      showTimer = setTimeout(next, 6000);
    };
    w.webContents.once('did-finish-load', () => { next(); });
    w.on('closed', () => { clearTimeout(showTimer); if (showWin === w) showWin = null; });
  }

  function register() {
    ipcMain.handle('collect:state', () => state());
    ipcMain.handle('collect:create', (_e, o) => create(o));
    ipcMain.handle('collect:update', (_e, o) => update(o));
    ipcMain.handle('collect:start', () => start());
    ipcMain.handle('collect:stop', () => stop());
    ipcMain.handle('collect:switch', (_e, id) => switchTo(id));
    ipcMain.handle('collect:close', () => close());
    ipcMain.handle('collect:pickDir', () => pickDir());
    ipcMain.handle('collect:pickCover', () => pickCover());
    ipcMain.handle('collect:thumb', (_e, id) => thumb(id));
    ipcMain.handle('collect:open', (_e, o) => openItem(o));
    ipcMain.handle('collect:export', (_e, zip) => exportAll(!!zip));
    ipcMain.handle('collect:cancelExport', () => cancelExport());
    ipcMain.handle('collect:poster', (_e, kind) => poster(['wifi', 'card'].includes(kind) ? kind : 'poster'));
    ipcMain.handle('collect:bigQr', (_e, kind) => bigQr(kind === 'wifi' ? 'wifi' : 'send'));
    ipcMain.handle('collect:slideshow', () => slideshow());
    ipcMain.handle('collect:wifi', (_e, o) => setWifi(o));
    ipcMain.handle('collect:hotspot', async (_e, on) => { await (on ? hotspotOn() : hotspotOff()); return state(); });
  }

  function begin() {
    watch = setInterval(() => { check().catch(() => {}); }, 60 * 1000);
    watch.unref?.();
    resume().catch(() => {});
  }

  return { register, begin, resume, prepare, onFile, onProgress, onDrop, pushState, stop: () => clearInterval(watch) };
}

module.exports = { setupCollector, posterHtml };
