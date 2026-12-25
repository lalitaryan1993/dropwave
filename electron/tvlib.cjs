// "PC library on the TV": DropWave TV browses chosen folders of this PC (Videos, Movies, Music,
// Photos...) with the TV remote and plays the files itself, so a movie never lags the way a shared
// screen does: the TV's own decoder plays the file, the PC only hands it out over the home Wi-Fi.
//
// Only TVs the user turned on here get in: each has its own random key, sent to that TV only
// (POST /lib/pc on the TV, port 47834). Without the key every request gets 403. Only files inside
// the chosen folders are served. Nothing goes to the internet.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { postTv } = require('./ghar.cjs');
const { relisten } = require('./netwatch.cjs');

const PORT = 47837;
const VIDEO = new Set(['.mp4', '.m4v', '.mkv', '.webm', '.mov', '.avi', '.ts', '.m2ts', '.mpg', '.mpeg', '.wmv', '.flv', '.3gp']);
const AUDIO = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.opus', '.wma']);
const PHOTO = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.heic']);
const SUBS = { '.srt': 'application/x-subrip', '.vtt': 'text/vtt', '.ass': 'text/x-ssa', '.ssa': 'text/x-ssa' };
const MIME = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm', '.mov': 'video/quicktime', '.avi': 'video/x-msvideo',
  '.ts': 'video/mp2t', '.m2ts': 'video/mp2t', '.mpg': 'video/mpeg', '.mpeg': 'video/mpeg', '.wmv': 'video/x-ms-wmv', '.flv': 'video/x-flv', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.opus': 'audio/ogg', '.wma': 'audio/x-ms-wma',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.heic': 'image/heic',
  ...SUBS,
};
const kindOf = (ext) => (VIDEO.has(ext) ? 'video' : AUDIO.has(ext) ? 'audio' : PHOTO.has(ext) ? 'photo' : null);

/** The usual media folders of this PC that exist. */
function defaultRoots(app) {
  const home = os.homedir();
  const c = [
    { name: 'Videos', dir: app.getPath('videos') },
    { name: 'Movies', dir: path.join(home, 'Movies') },
    { name: 'Music', dir: app.getPath('music') },
    { name: 'Photos', dir: app.getPath('pictures') },
    { name: 'Downloads', dir: app.getPath('downloads') },
  ];
  const seen = new Set();
  return c.filter((r) => { try { const k = fs.realpathSync(r.dir).toLowerCase(); if (seen.has(k) || !fs.statSync(r.dir).isDirectory()) return false; seen.add(k); return true; } catch { return false; } });
}

/** The address of this PC that the TV can reach (same subnet first). */
function myAddressFor(tvHost) {
  const all = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
  const pre = tvHost.split('.').slice(0, 3).join('.') + '.';
  return all.find((a) => a.startsWith(pre)) || all.find((a) => /^(192\.168|10\.)/.test(a)) || all[0];
}

function setupTvLib({ app, settings, saveSettings, tvs, push, nativeImage }) {
  let play = async () => ({ error: 'Not ready yet' });
  const conf = () => {
    const s = settings().tvLib || {};
    return { roots: Array.isArray(s.roots) ? s.roots : defaultRoots(app), tvs: s.tvs && typeof s.tvs === 'object' ? s.tvs : {}, one: s.one && typeof s.one === 'object' ? s.one : {} };
  };
  const setConf = (patch) => { saveSettings({ tvLib: { ...conf(), ...patch } }); push('tvlib', state()); };
  // Files sent with "Play on TV": id -> path. Kept (last 50) so "Continue watching" on the TV still works after a restart.
  const oneOff = new Map(Object.entries(settings().tvLib?.one || {}));
  const keepOne = () => { const one = Object.fromEntries([...oneOff].slice(-50)); saveSettings({ tvLib: { ...conf(), one } }); };
  const sent = new Map(); // tv name -> { host, at } (last time we told the TV about us)

  function state() {
    const c = conf();
    const found = tvs().list();
    const names = new Set([...found.map((t) => t.name), ...Object.keys(c.tvs)]);
    return {
      roots: c.roots.map((r) => ({ name: r.name, dir: r.dir, ok: fs.existsSync(r.dir) })),
      tvs: [...names].sort().map((name) => ({ name, on: !!c.tvs[name], here: found.some((t) => t.name === name) })),
    };
  }

  const tvByKey = (key) => {
    if (typeof key !== 'string' || key.length < 20) return null;
    const c = conf();
    for (const [name, k] of Object.entries(c.tvs)) if (k.length === key.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(key))) return name;
    return null;
  };

  /** A path inside root i, or null if it would leave it. */
  function resolve(i, rel) {
    const r = conf().roots[Number(i)];
    if (!r) return null;
    const base = path.resolve(r.dir);
    const abs = path.resolve(base, String(rel || '').replace(/^[/\\]+/, ''));
    if (abs !== base && !abs.startsWith(base + path.sep)) return null;
    try { const real = fs.realpathSync(abs); const realBase = fs.realpathSync(base); if (real !== realBase && !real.startsWith(realBase + path.sep)) return null; } catch { return null; }
    return abs;
  }

  function listDir(i, rel) {
    const abs = resolve(i, rel);
    if (!abs) return null;
    let ents; try { ents = fs.readdirSync(abs, { withFileTypes: true }); } catch { return null; }
    const names = new Set(ents.map((e) => e.name.toLowerCase()));
    const out = [];
    for (const e of ents) {
      if (e.name.startsWith('.') || e.name.startsWith('$') || /^(desktop\.ini|thumbs\.db)$/i.test(e.name)) continue;
      const p = path.posix.join(String(rel || '').replace(/\\/g, '/'), e.name);
      if (e.isDirectory()) { out.push({ type: 'folder', name: e.name, path: p }); continue; }
      const ext = path.extname(e.name).toLowerCase();
      const kind = kindOf(ext);
      if (!kind) continue;
      let size = 0, at = 0; try { const st = fs.statSync(path.join(abs, e.name)); size = st.size; at = st.mtimeMs; } catch {}
      const stem = e.name.slice(0, -ext.length).toLowerCase();
      // Subtitles next to a video: "Movie.srt", "Movie.en.srt", "Movie.hi.srt".
      const subs = kind === 'video' ? [...names].filter((n) => SUBS[path.extname(n)] && (n.startsWith(stem + '.'))).map((n) => {
        const real = ents.find((x) => x.name.toLowerCase() === n).name;
        const lang = n.slice(stem.length + 1, -path.extname(n).length) || '';
        return { name: real, path: path.posix.join(String(rel || '').replace(/\\/g, '/'), real), lang, mime: SUBS[path.extname(n)] };
      }) : [];
      out.push({ type: kind, name: e.name, path: p, size, at, ...(subs.length ? { subs } : {}) });
    }
    const rank = { folder: 0, video: 1, audio: 2, photo: 3 };
    out.sort((a, b) => rank[a.type] - rank[b.type] || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
    return out;
  }

  const thumbs = new Map(); // abs|mtime -> jpeg (last 300)
  async function thumb(abs) {
    let st; try { st = fs.statSync(abs); } catch { return null; }
    const k = abs + '|' + st.mtimeMs;
    if (thumbs.has(k)) return thumbs.get(k);
    let img = null;
    try { img = await nativeImage.createThumbnailFromPath(abs, { width: 480, height: 270 }); } catch {}
    if ((!img || img.isEmpty()) && PHOTO.has(path.extname(abs).toLowerCase())) { try { img = nativeImage.createFromPath(abs).resize({ width: 480 }); } catch {} }
    const buf = img && !img.isEmpty() ? img.toJPEG(78) : null;
    thumbs.set(k, buf);
    if (thumbs.size > 300) thumbs.delete(thumbs.keys().next().value);
    return buf;
  }

  const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Private-Network': 'true', 'Cache-Control': 'no-store' };
  const json = (res, code, body) => { res.writeHead(code, { ...cors, 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };

  function sendFile(req, res, abs) {
    let st; try { st = fs.statSync(abs); } catch { return json(res, 404, { error: 'Not found' }); }
    if (!st.isFile()) return json(res, 404, { error: 'Not found' });
    const type = MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream';
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = st.size - 1, code = 200;
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), end); } else { start = Math.max(0, st.size - Number(m[2])); }
      if (start > end || start >= st.size) { res.writeHead(416, { ...cors, 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      code = 206;
    }
    res.writeHead(code, { ...cors, 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...(code === 206 ? { 'Content-Range': `bytes ${start}-${end}/${st.size}` } : {}) });
    if (req.method === 'HEAD') return res.end();
    const s = fs.createReadStream(abs, { start, end, highWaterMark: 1 << 20 });
    s.on('error', () => res.destroy());
    res.on('close', () => s.destroy());
    s.pipe(res);
  }

  const server = http.createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      if (req.method === 'OPTIONS') { res.writeHead(204, { ...cors, 'Access-Control-Allow-Methods': 'GET, HEAD', 'Access-Control-Allow-Headers': 'Range' }); return res.end(); }
      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'No' });
      const tv = tvByKey(u.searchParams.get('k'));
      if (!tv) return json(res, 403, { error: 'This TV isn’t allowed. On the PC: DropWave › Show on TV › PC library on TV.' });
      const r = u.searchParams.get('r'), p = u.searchParams.get('p') || '';
      if (u.pathname === '/lib/roots') return json(res, 200, { pc: settings().deviceName || os.hostname(), roots: conf().roots.map((x, i) => ({ i, name: x.name })) });
      if (u.pathname === '/lib/list') { const items = listDir(r, p); return items ? json(res, 200, { items }) : json(res, 404, { error: 'That folder isn’t there any more' }); }
      if (u.pathname === '/lib/file') { const abs = resolve(r, p); return abs ? sendFile(req, res, abs) : json(res, 404, { error: 'Not found' }); }
      if (u.pathname === '/lib/one') { const abs = oneOff.get(u.searchParams.get('id')); return abs ? sendFile(req, res, abs) : json(res, 404, { error: 'Not found' }); }
      if (u.pathname === '/lib/thumb') {
        const abs = r === 'one' ? oneOff.get(u.searchParams.get('id')) : resolve(r, p);
        const buf = abs && await thumb(abs);
        if (!buf) return json(res, 404, { error: 'No picture' });
        res.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=3600' }); return res.end(buf);
      }
      return json(res, 404, { error: 'Not found' });
    } catch { try { json(res, 500, { error: 'Something went wrong' }); } catch {} }
  });
  let listening = false;
  server.on('error', () => { listening = false; });

  /** Tell each turned-on TV where this PC's library is (again when its address changes). */
  async function announce(force = false) {
    const c = conf();
    for (const t of tvs().list()) {
      const key = c.tvs[t.name];
      if (!key) continue;
      const last = sent.get(t.name);
      if (!force && last && last.host === t.host && Date.now() - last.at < 120000) continue;
      const ok = await postTv(t, '/lib/pc', { id: settings().deviceId, pc: settings().deviceName || os.hostname(), url: `http://${myAddressFor(t.host)}:${PORT}`, key });
      if (ok) sent.set(t.name, { host: t.host, at: Date.now() });
    }
  }
  const reopen = () => relisten(server, PORT);
  let timer = null;
  function start() {
    if (!listening) { server.listen(PORT, '0.0.0.0'); listening = true; }
    clearInterval(timer);
    timer = setInterval(() => announce().catch(() => {}), 20000);
    setTimeout(() => announce().catch(() => {}), 3000);
  }

  function register(ipcMain, dialog, win) {
    ipcMain.handle('tvlib:state', () => state());
    ipcMain.handle('tvlib:tv', async (_e, name, on) => {
      name = String(name || '').slice(0, 80);
      const c = conf();
      const t = tvs().list().find((x) => x.name === name);
      if (on) { c.tvs[name] = crypto.randomBytes(18).toString('hex'); setConf({ tvs: c.tvs }); sent.delete(name); await announce(true); }
      else {
        delete c.tvs[name]; setConf({ tvs: c.tvs }); sent.delete(name);
        if (t) await postTv(t, '/lib/forget', { id: settings().deviceId });
      }
      return state();
    });
    ipcMain.handle('tvlib:addRoot', async () => {
      const r = await dialog.showOpenDialog(win(), { title: 'A folder to show on the TV', properties: ['openDirectory'] });
      if (r.canceled || !r.filePaths[0]) return state();
      const dir = r.filePaths[0]; const c = conf();
      if (!c.roots.some((x) => path.resolve(x.dir).toLowerCase() === path.resolve(dir).toLowerCase())) c.roots.push({ name: path.basename(dir) || dir, dir });
      setConf({ roots: c.roots });
      return state();
    });
    ipcMain.handle('tvlib:removeRoot', (_e, i) => { const c = conf(); c.roots.splice(Number(i), 1); setConf({ roots: c.roots }); return state(); });
    ipcMain.handle('tvlib:pickPlay', async (_e, host, port) => {
      const r = await dialog.showOpenDialog(win(), { title: 'A video or song to play on the TV', properties: ['openFile'],
        filters: [{ name: 'Videos and music', extensions: [...VIDEO, ...AUDIO].map((x) => x.slice(1)) }] });
      if (r.canceled || !r.filePaths[0]) return { canceled: true };
      return playFile(host, port, r.filePaths[0]);
    });
    // "Play on TV": a video or song from this PC, played by DropWave TV's own player.
    ipcMain.handle('tvlib:play', (_e, host, port, file) => playFile(host, port, file));
    play = playFile;
    async function playFile(host, port, file) {
      const t = tvs().list().find((x) => x.host === host) || { host, port };
      const name = Object.keys(conf().tvs).find((n) => n === t.name);
      if (!name) return { error: 'Turn on “PC library on TV” for this TV first' };
      if (typeof file !== 'string' || !fs.existsSync(file)) return { error: 'That file isn’t there any more' };
      file = path.resolve(file);
      const idOf = (f) => crypto.createHash('sha256').update(f.toLowerCase()).digest('hex').slice(0, 20);
      const id = idOf(file); oneOff.delete(id); oneOff.set(id, file);
      const base = `http://${myAddressFor(t.host)}:${PORT}`; const key = conf().tvs[name];
      const dir = path.dirname(file), ext = path.extname(file), stem = path.basename(file, ext).toLowerCase();
      const subs = [];
      try { for (const n of fs.readdirSync(dir)) if (SUBS[path.extname(n).toLowerCase()] && n.toLowerCase().startsWith(stem + '.')) { const sid = idOf(path.join(dir, n)); oneOff.set(sid, path.join(dir, n)); subs.push({ url: `${base}/lib/one?k=${key}&id=${sid}`, mime: SUBS[path.extname(n).toLowerCase()], lang: n.slice(stem.length + 1, -path.extname(n).length) }); } } catch {}
      while (oneOff.size > 50) oneOff.delete(oneOff.keys().next().value);
      keepOne();
      const ok = await postTv(t, '/play', { url: `${base}/lib/one?k=${key}&id=${id}`, title: path.basename(file, path.extname(file)), kind: kindOf(ext.toLowerCase()), thumb: `${base}/lib/thumb?k=${key}&r=one&id=${id}`, subs, from: settings().deviceName || 'PC', key: `one:${file}` }, 8000);
      return ok ? { ok: true, name: path.basename(file) } : { error: 'The TV didn’t answer. Is DropWave TV open on it?' };
    }
  }

  return { start, reopen, register, state, announce, PORT, play: (...a) => play(...a) };
}

module.exports = { setupTvLib, PORT };
