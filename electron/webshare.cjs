// Browser access for phones, tablets and TVs — no app install needed.
//
// The PC runs a small HTTP server. A phone opens http://<pc-ip>:47823, unlocks it with the
// 6-digit PIN (or the QR code, which carries the PIN), and then:
//   - uploads files to the PC (saved to the receive folder), or to another connected browser
//     (relayed through the PC);
//   - receives files the PC (or another browser) sends it, as download links pushed over
//     Server-Sent Events.
// Connected browsers show up in the desktop app as devices you can drop files on.
//
// The same server also listens with HTTPS on port + 1 (47824) using a self-signed certificate.
// The Android app pins that certificate's fingerprint (from /api/hello) and talks to the PC only
// over HTTPS, so its PIN, files and messages are encrypted. Plain browsers keep using HTTP.

const http = require('node:http');
const https = require('node:https');
const { fingerprint } = require('./tls.cjs');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const zlib = require('node:zlib');
const { crc32: crc32js } = require('./zipstore.cjs');
const { relisten } = require('./netwatch.cjs');
const crc32 = zlib.crc32 || crc32js;

/** This PC's network cards (MAC + broadcast address), so a paired phone can wake it later. Wired first. */
function wakeTargets() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    if (/virtual|vmware|vbox|hyper-v|vethernet|loopback|tailscale|zerotier|bluetooth/i.test(name)) continue;
    for (const a of list || []) {
      if (a.family !== 'IPv4' || a.internal || !a.mac || a.mac === '00:00:00:00:00:00') continue;
      const ip = a.address.split('.').map(Number), mask = a.netmask.split('.').map(Number);
      const bcast = ip.map((b, i) => (b | (~mask[i] & 255))).join('.');
      out.push({ mac: a.mac, bcast, wired: !/wi-?fi|wlan|wireless/i.test(name) });
    }
  }
  return out.sort((x, y) => y.wired - x.wired).slice(0, 4);
}

const DEFAULT_WEB_PORT = 47823;
const COOKIE = 'dropwave_key';
const CLIENT_GRACE_MS = 6000;
const SHARE_TTL_MS = 2 * 60 * 60 * 1000;
const STREAM_TTL_MS = 3 * 60 * 60 * 1000;
const DECISION_TIMEOUT_MS = 60000;
const APP_ORIGINS = new Set(['http://localhost', 'https://localhost', 'capacitor://localhost']);
const PROGRESS_EVERY_MS = 200;
// "Print on PC" and "Scan to PC": documents and photos only, opened in a window on the PC (not saved to Downloads).
const DOC_PURPOSES = new Set(['print', 'scan']);
const DOC_EXT = /\.(pdf|jpe?g|png|webp|gif|bmp|heic|heif)$/i;
const DOC_MAX_BYTES = 300 * 1024 * 1024;
// "Drop sessions" (QR drop / Print shop): anyone on the Wi-Fi with the session's link may send files, with
// no PIN and no way to read anything back. Strict limits instead of a login.
const DROP_TOKEN = /^[A-Za-z0-9_-]{20,64}$/;
const DROP_CID = /^[A-Za-z0-9_-]{20,64}$/; // a customer's page: a random id it keeps, so the shop can send files back
const DROP_PRINT_EXT = /\.(pdf|jpe?g|png|webp|heic)$/i;
const DROP_MAX_FILES = 50;
const DROP_PRINT_MAX = 50 * 1024 * 1024;
// Collect (wedding / function photos): full-quality phone videos are big, and a send can resume after the
// Wi-Fi drops, so a file may be up to 4 GB and one send up to 8 GB. The page splits a big pick into sends.
const DROP_COLLECT_MAX = 4 * 1024 * 1024 * 1024;
const DROP_COLLECT_TOTAL = 8 * 1024 * 1024 * 1024;
const DROP_TOTAL_MAX = 1024 * 1024 * 1024;
const COVER_EXT = /\.(jpe?g|png|webp)$/i;
const DROP_STARTS = 20, DROP_STARTS_WINDOW = 10 * 60 * 1000; // per client address and session
const DROP_IDLE_MS = 30 * 60 * 1000;                         // an unfinished send is dropped after this long
const DROP_ACTIVE_MAX = 10;                                  // unfinished sends per session at once
// Chunked uploads from the phone page (pause / resume / survive a dropped Wi-Fi): each POST carries one
// piece at an offset, optionally with its SHA-256. A piece is all-or-nothing, so the file on disk is
// always a verified prefix. An unfinished send waits this long for the phone to come back.
const CHUNK_MAX = 16 * 1024 * 1024;
const WINDOW = 4; // pieces a phone may have on the way at once (they are written in order)
const CHUNK_IDLE_MS = 6 * 60 * 60 * 1000;
const CHUNK_STALL_MS = 8000; // no piece for this long while running = the phone lost its connection

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.vtt': 'text/vtt; charset=utf-8', '.srt': 'text/plain; charset=utf-8', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.svg': 'image/svg+xml', '.heic': 'image/heic', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
  '.mkv': 'video/x-matroska', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav', '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json',
};
const mimeOf = (name) => MIME[path.extname(name).toLowerCase()] || 'application/octet-stream';
// "attachment; filename=…" with a plain-ASCII fallback first (older Safari), then the exact UTF-8 name.
const disposition = (kind, name) => {
  const base = path.basename(name);
  const ascii = base.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'file';
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(base)}`;
};

function safeName(p) {
  const parts = String(p).split(/[\\/]+/).map((s) => s.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim()).filter((s) => s && s !== '.' && s !== '..');
  return parts.length ? parts.join(path.sep) : 'file';
}

async function uniquePath(p) {
  const exists = async (x) => fsp.access(x).then(() => true, () => false);
  if (!(await exists(p))) return p;
  const dir = path.dirname(p), ext = path.extname(p), base = path.basename(p, ext);
  for (let i = 1; ; i++) {
    const c = path.join(dir, `${base} (${i})${ext}`);
    if (!(await exists(c))) return c;
  }
}

function deviceFromUA(ua = '') {
  if (/iPhone/.test(ua)) return { kind: 'phone', name: 'iPhone' };
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && /Mobile/.test(ua))) return { kind: 'tablet', name: 'iPad' };
  if (/SMART-TV|SmartTV|Tizen|Web0S|webOS|BRAVIA|HbbTV|AFT\w|Android TV|GoogleTV|CrKey/i.test(ua)) return { kind: 'tv', name: 'TV' };
  if (/Android/.test(ua)) return /Mobile/.test(ua) ? { kind: 'phone', name: 'Android phone' } : { kind: 'tablet', name: 'Android tablet' };
  if (/Windows/.test(ua)) return { kind: 'computer', name: 'Windows browser' };
  if (/Macintosh/.test(ua)) return { kind: 'computer', name: 'Mac browser' };
  if (/Linux/.test(ua)) return { kind: 'computer', name: 'Linux browser' };
  return { kind: 'phone', name: 'Browser' };
}

function parseCookies(h = '') {
  return Object.fromEntries(h.split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}

const json = (res, code, obj, headers = {}) => {
  res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(obj));
};

class WebShare extends EventEmitter {
  /**
   * @param {object} o
   * @param {() => {id,name}} o.me          this PC's identity
   * @param {() => string} o.saveDir
   * @param {() => string} o.pin            current 6-digit PIN
   * @param {string} o.webRoot              folder with the phone page
   * @param {number} [o.port]
   * @param {{key:string, cert:string}} [o.tls]  enables HTTPS on o.tlsPort (the Android app pins the cert)
   * @param {number} [o.tlsPort]               defaults to port + 1
   * @param {(request) => Promise<boolean>} [o.decide]  accept files a browser sends to this PC
   */
  constructor(o) {
    super();
    this.o = o;
    this.port = o.port || DEFAULT_WEB_PORT;
    this.tlsPort = o.tlsPort || this.port + 1;
    this.tlsInfo = null;       // { port, fp } once the HTTPS server is up
    this.tlsServer = null;
    this.tlsError = null;
    this.clients = new Map();  // id -> { id, name, kind, ip, streams:Set<res>, lastSeen }
    this.shares = new Map();   // id -> share (files offered to a browser)
    this.streamLinks = new Map(); // token -> { files:[{abs,name}], created } — PC-to-PC "Play now"
    this.uploads = new Map();  // batchId -> upload batch
    this.failedLogins = new Map(); // ip -> { n, until }
    this.photoTokens = new Map(); // token -> photos the PC asked a phone for (see allowPhotoUpload)
    this.mirrorTokens = new Map(); // token -> a screen-mirroring stream the PC asked a phone for
    this.mirrorInputs = new Map(); // token -> { clientId, res }: taps/keys for a mirroring phone, read by its native service
    this.drops = new Map();    // token -> { token, kind, name, created, starts: Map<ip, number[]>, jobs }
    this.relayDir = path.join(os.tmpdir(), 'dropwave-relay');
    this.docsDir = path.join(os.tmpdir(), 'dropwave-docs'); // pages to print or scans, until their window closes
    this.server = null;
    this.timer = null;
  }

  // ---------- lifecycle ----------

  async start() {
    this.server = await this.#listen(http.createServer(this.#handler()), this.port);
    this.timer = setInterval(() => this.#sweep(), 2000);
    // HTTPS for the Android app. Optional: if it can't start, plain HTTP keeps working.
    if (this.o.tls) {
      try {
        this.tlsServer = await this.#listen(https.createServer({ key: this.o.tls.key, cert: this.o.tls.cert }, this.#handler()), this.tlsPort);
        this.tlsInfo = { port: this.tlsPort, fp: fingerprint(this.o.tls.cert) };
      } catch (e) {
        this.tlsError = e.code === 'EADDRINUSE' ? `Port ${this.tlsPort} is used by another program` : e.message;
      }
    }
  }

  // A port of its own for the pieces of a phone's files, new for every run of sends. Antivirus and download
  // managers that watch traffic pick DropWave's usual port as a "web" port and read along on everything that
  // comes in there: 7 MB/s instead of 45 on the same PC. Only /api/upload answers here; the app goes back to
  // the usual port when it can't reach this one (a firewall). Closed when no send is left.
  async #lane(secure) {
    const k = secure ? 'tls' : 'plain';
    this.lanes = this.lanes || {};
    if (!this.lanes[k]) {
      const all = this.#handler();
      const only = (req, res) => { if (/^\/(api\/upload\?|dl\/)/.test(req.url || '')) return all(req, res); req.resume(); json(res, 404, { error: 'Not here' }); };
      // Not one the system hands out (49152 and up): those are read along on just the same.
      this.lanes[k] = (async () => {
        for (let n = 0; n < 12; n++) {
          const server = secure ? https.createServer({ key: this.o.tls.key, cert: this.o.tls.cert }, only) : http.createServer(only);
          const s = await this.#listen(server, crypto.randomInt(28000, 47000)).catch(() => null);
          if (s) { s.on('error', () => {}); return s; }
        }
        return null;
      })();
    }
    const s = await this.lanes[k];
    if (!s) { delete this.lanes[k]; return 0; }
    return s.address()?.port || 0;
  }
  // A phone on this PC's own hotspot that knows the PC by its other address (on the router): Windows sends that
  // the long way round, and it looks like it comes from the PC itself. The hotspot's address is ~3x faster.
  #near(req) {
    const from = String(req.socket.remoteAddress).replace(/^::ffff:/, ''), at = String(req.socket.localAddress).replace(/^::ffff:/, '');
    if (from !== at || from.startsWith('127.')) return '';
    return Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && a.address === '192.168.137.1')?.address || '';
  }
  async #closeLanes() {
    const open = Object.values(this.lanes || {}); this.lanes = {};
    await Promise.all(open.map(async (p) => { const s = await p; if (s) { s.closeAllConnections?.(); s.close(); } }));
  }

  #handler() {
    return (req, res) => this.#route(req, res).catch((e) => {
      if (!res.headersSent) json(res, 500, { error: e.message });
      else res.destroy();
    });
  }

  #listen(server, port) {
    server.requestTimeout = 0; // big uploads
    server.headersTimeout = 30000;
    return new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '0.0.0.0', () => { server.off('error', reject); resolve(server); });
    });
  }

  /** The network changed: listen again. Open connections go on. */
  async reopen() { await Promise.all([relisten(this.server, this.port), relisten(this.tlsServer, this.tlsPort)]); }

  async stop() {
    clearInterval(this.timer);
    for (const c of this.clients.values()) for (const s of c.streams) s.end();
    const close = (s) => s && new Promise((r) => { s.closeAllConnections?.(); s.close(() => r()); });
    await Promise.all([close(this.server), close(this.tlsServer), this.#closeLanes()]);
    this.server = null;
    this.tlsServer = null;
    this.tlsInfo = null;
  }

  // After a PIN change: drop every connected browser (their cookie no longer matches).
  kickAll() {
    for (const c of this.clients.values()) for (const s of c.streams) s.end();
    this.clients.clear();
    this.emit('clients', this.clientList());
  }

  clientList() {
    return [...this.clients.values()].map((c) => ({ id: c.id, name: c.name, kind: c.kind, ip: c.ip, web: true, platform: c.kind }));
  }

  #sweep() {
    const now = Date.now();
    let changed = false;
    for (const [id, c] of this.clients) {
      if (!c.streams.size && now - c.lastSeen > CLIENT_GRACE_MS) { this.clients.delete(id); changed = true; }
    }
    for (const [id, s] of this.shares) {
      if (now - s.created > SHARE_TTL_MS) { this.shares.delete(id); if (s.relayDir) fsp.rm(s.relayDir, { recursive: true, force: true }).catch(() => {}); }
    }
    for (const b of [...this.uploads.values()]) {
      if (b.drop && now - b.lastActivity > DROP_IDLE_MS) { for (const r of b.reqs) r.destroy(); b.t.status = 'failed'; b.t.error = 'Timed out'; this.#finishBatch(b); }
      if (b.chunked && now - b.lastActivity > CHUNK_IDLE_MS) { b.t.status = 'failed'; b.t.error = 'The phone did not come back to finish'; this.#finishBatch(b); continue; }
      if (b.chunked && b.flying) for (const p of [...b.flying.keys()]) if (!p.whole && now - p.moved > CHUNK_STALL_MS * 2) p.drop();
      if (b.chunked && b.t.status === 'active' && !b.reqs.size && now - b.lastActivity > CHUNK_STALL_MS) {
        b.t.status = 'reconnecting'; b.t.error = 'Connection lost — waiting for the phone…'; this.#emitBatch(b, true);
      }
    }
    if (Object.keys(this.lanes || {}).length) {
      if ([...this.uploads.values()].some((b) => b.lane) || [...this.shares.values()].some((s) => s.open > 0)) this.laneIdle = 0;
      else if (!this.laneIdle) this.laneIdle = now;
      else if (now - this.laneIdle > 20000) { this.laneIdle = 0; this.#closeLanes(); }
    }
    for (const d of this.drops.values()) for (const [k, v] of d.starts) if (!v.some((t) => now - t < DROP_STARTS_WINDOW)) d.starts.delete(k);
    for (const [token, l] of this.streamLinks) if (now - l.created > STREAM_TTL_MS) this.streamLinks.delete(token);
    for (const [token, t] of this.photoTokens) if (now - t.created > 60 * 60 * 1000) this.photoTokens.delete(token);
    if (changed) this.emit('clients', this.clientList());
  }

  // ---------- PC-to-PC streaming ("Play now") ----------

  /**
   * Make the given files playable by whoever holds the returned token, without the PIN.
   * The token is only sent to the PC the user chose to send these files to.
   * @param {{abs:string,name:string}[]} files
   */
  addStreamLink(files) {
    const token = crypto.randomBytes(16).toString('hex');
    this.streamLinks.set(token, { files: files.map((f) => ({ abs: f.abs, name: f.name })), created: Date.now() });
    return { token, port: this.port };
  }

  async #serveStream(req, res, token, i) {
    const f = this.streamLinks.get(token)?.files[i];
    if (!f) return json(res, 404, { error: 'This stream has expired' });
    let st;
    try { st = await fsp.stat(f.abs); } catch { return json(res, 410, { error: 'File was moved or deleted' }); }
    const headers = {
      'Content-Type': mimeOf(f.name), 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store',
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(path.basename(f.name))}`,
    };
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    let start = 0, end = st.size - 1;
    if (range) {
      start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': st.size });
    }
    if (req.method === 'HEAD') return res.end();
    const rs = fs.createReadStream(f.abs, { start, end, highWaterMark: 1024 * 1024 });
    rs.pipe(res);
    res.on('close', () => rs.destroy());
  }

  // ---------- auth ----------

  // Browsers authenticate with the cookie; the Android app sends the same key in a header
  // (or ?key= for EventSource / media URLs, which can't set headers).
  #streams = new Map(); // token -> stop() for a running screen / app stream

  #authed(req) {
    const k = parseCookies(req.headers.cookie)[COOKIE] || req.headers['x-dropwave-key'] || new URL(req.url, 'http://x').searchParams.get('key');
    if (!k) return false;
    const a = Buffer.from(String(k)), b = Buffer.from(this.#cookieValue());
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  // Cookie is derived from the PIN, so changing the PIN logs every browser out.
  #cookieValue() { return crypto.createHash('sha256').update(`dropwave:${this.o.pin()}:${this.o.me().id}`).digest('hex').slice(0, 32); }
  #setCookie() { return `${COOKIE}=${this.#cookieValue()}; Path=/; HttpOnly; SameSite=Strict; Max-Age=31536000`; }

  // wifi: the app joined this PC's own Wi-Fi by scanning its code, which is shown next to the PIN; knowing
  // that password counts as the PIN, but only over that Wi-Fi.
  #tryPin(req, pin, wifi) {
    const ip = req.socket.remoteAddress;
    const f = this.failedLogins.get(ip);
    if (f && f.until > Date.now()) return 'locked';
    const own = wifi && this.o.ownWifi?.();
    if (own?.pass && own.pass === String(wifi) && own.ip === String(req.socket.localAddress).replace(/^::ffff:/, '')) { this.failedLogins.delete(ip); return 'ok'; }
    if (String(pin).replace(/\D/g, '') === this.o.pin()) { this.failedLogins.delete(ip); return 'ok'; }
    const n = (f?.n || 0) + 1;
    this.failedLogins.set(ip, { n, until: n >= 5 ? Date.now() + 60000 : 0 });
    return 'bad';
  }

  // ---------- routing ----------

  async #route(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const ip = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');

    // The DropWave Android app runs its UI from its own origin (http://localhost) and calls this
    // server directly, so allow exactly that origin.
    const origin = req.headers.origin;
    if (origin && APP_ORIGINS.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-DropWave-Key, X-DW-SHA256');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Private-Network', 'true');
      res.setHeader('Access-Control-Max-Age', '600');
      if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    }

    // QR code link: /?k=PIN unlocks and redirects to a clean URL.
    if (p === '/' && url.searchParams.has('k')) {
      const r = this.#tryPin(req, url.searchParams.get('k'));
      res.writeHead(302, { Location: '/', ...(r === 'ok' ? { 'Set-Cookie': this.#setCookie() } : {}) });
      return res.end();
    }

    // Drop sessions: no login, but only with a valid open token. Nothing here lists or serves files.
    const dm = p.match(/^\/d\/([^/]+)\/?$/);
    if (dm && req.method === 'GET') return this.#dropPage(res, dm[1]);
    // The only files served here are ones the shop sent to one customer, and only to that customer's page.
    const da = p.match(/^\/api\/drop\/([^/]+)\/(info|start|upload|status|cover|inbox|file)$/);
    if (da) return this.#dropApi(req, res, url, ip, da[1], da[2]);

    const sm = p.match(/^\/s\/([a-f0-9]{32})\/(\d+)(?:\/.*)?$/);
    if (sm && (req.method === 'GET' || req.method === 'HEAD')) return this.#serveStream(req, res, sm[1], Number(sm[2]));

    if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/dl/')) return this.#static(p, res);

    if (p === '/api/hello') {
      const me = this.o.me();
      // tls: where the encrypted server is and the certificate fingerprint the app should pin.
      const authed = this.#authed(req);
      // wake: for a paired phone only, what it needs to switch this PC on later (Wake-on-LAN).
      return json(res, 200, { app: 'dropwave', pc: { id: me.id, name: me.name }, authed, tls: this.tlsInfo, secure: !!req.socket.encrypted, ...(authed ? { wake: wakeTargets() } : {}) });
    }
    if (p === '/api/login' && req.method === 'POST') {
      const body = await readJson(req, 1024);
      const r = this.#tryPin(req, body.pin, body.wifi);
      if (r === 'locked') return json(res, 429, { error: 'Too many wrong PINs. Wait a minute and try again.' });
      if (r === 'bad') return json(res, 401, { error: 'Wrong PIN' });
      // The key is what the cookie holds; the app stores it and sends it as X-DropWave-Key.
      return json(res, 200, { ok: true, key: this.#cookieValue() }, { 'Set-Cookie': this.#setCookie() });
    }

    if (!this.#authed(req)) return json(res, 401, { error: 'Locked' });

    if (p === '/api/events') return this.#events(req, res, url, ip);
    if (p === '/api/rename' && req.method === 'POST') {
      const b = await readJson(req, 2048);
      const c = this.clients.get(String(b.id));
      if (c) { c.name = String(b.name || '').trim().slice(0, 40) || c.name; this.emit('clients', this.clientList()); this.#broadcastPeers(); }
      return json(res, 200, { ok: true });
    }
    if (p === '/api/batch' && req.method === 'POST') return this.#newBatch(req, res);
    if (p === '/api/text' && req.method === 'POST') {
      const b = await readJson(req, 128 * 1024);
      const from = this.clients.get(String(b.from));
      const text = String(b.text || '').slice(0, 100 * 1024);
      if (!from || !text) return json(res, 400, { error: 'Nothing to send' });
      const sender = { id: from.id, name: from.name, kind: from.kind, ip: from.ip };
      if (!b.to || b.to === this.o.me().id) this.emit('text', { id: crypto.randomUUID(), from: sender, text, at: Date.now() });
      else if (!this.sendText(String(b.to), text, sender)) return json(res, 400, { error: 'That device is no longer connected' });
      return json(res, 200, { ok: true });
    }
    // Call / screen-sharing signaling (WebRTC). Media itself flows device to device.
    if (p === '/api/rtc' && req.method === 'POST') {
      const b = await readJson(req, 64 * 1024);
      const from = this.clients.get(String(b.from));
      const m = b.msg;
      if (!from || !m || typeof m !== 'object' || typeof m.type !== 'string') return json(res, 400, { error: 'Bad call message' });
      const sender = { id: from.id, name: from.name, kind: from.kind };
      if (!b.to || b.to === this.o.me().id) this.emit('rtc', { from: sender, msg: m });
      else if (!this.sendRtc(String(b.to), m, sender)) return json(res, 400, { error: 'That device is no longer connected' });
      return json(res, 200, { ok: true });
    }
    // The phone itself (Android app): battery, notifications, what's playing, clipboard.
    // Only from a device that is connected right now, from the same address as its live stream.
    if (p === '/api/phone' && req.method === 'POST') {
      const b = await readJson(req, 6 * 1024 * 1024); // a page of photo thumbnails is the biggest
      const from = this.#liveClient(b.from, ip);
      if (!from || typeof b.type !== 'string') return json(res, 400, { error: 'Not connected' });
      this.emit('phone', { from: { id: from.id, name: from.name, kind: from.kind }, type: b.type, data: b.data ?? null });
      return json(res, 200, { ok: true });
    }
    // A phone asks about files it sent here earlier: where they are, open one, show it in its folder.
    if (p === '/api/sent-action' && req.method === 'POST') {
      const b = await readJson(req, 4096);
      const from = this.#liveClient(b.from, ip);
      if (!from) return json(res, 400, { error: 'Not connected' });
      const r = this.o.sentAction ? await this.o.sentAction({ id: from.id, name: from.name }, { id: String(b.id), i: Number(b.i) || 0, what: String(b.what) }) : { ok: false, status: 404 };
      return json(res, r.ok ? 200 : r.status || 400, r);
    }
    // Touchpad, keyboard and Deck from a phone. The PC decides (asks its user the first time).
    if (p === '/api/remote' && req.method === 'POST') {
      const b = await readJson(req, 16 * 1024);
      const from = this.#liveClient(b.from, ip);
      if (!from) return json(res, 400, { error: 'Not connected' });
      const r = this.o.remote ? await this.o.remote({ id: from.id, name: from.name, kind: from.kind }, b.ev) : { ok: false, error: 'Not available' };
      return json(res, r.ok ? 200 : 403, r);
    }
    if (p === '/api/photo-upload' && req.method === 'POST') return this.#photoUpload(req, res, url, ip);
    if (p === '/api/mirror' && req.method === 'POST') return this.#mirror(req, res, url, ip);
    // A finished clip from a phone that is a home camera (homecam.cjs). The PC's user has said yes to that camera.
    if (p === '/api/homecam' && req.method === 'POST') {
      const from = this.#liveClient(url.searchParams.get('from'), ip);
      const r = !from || !this.o.homecam ? { ok: false, error: 'Not connected' }
        : await this.o.homecam({ id: from.id, name: from.name }, url.searchParams.get('ask') ? null : req, { start: Number(url.searchParams.get('start')), ms: Number(url.searchParams.get('ms')), sha: String(url.searchParams.get('sha')) });
      if (!r.ok) req.resume();
      return json(res, r.ok ? 200 : 403, r);
    }
    if (p === '/api/mirror-input' && req.method === 'GET') return this.#mirrorInput(req, res, url, ip);
    if (p === '/api/upload' && req.method === 'POST') return this.#upload(req, res, url);
    if (p === '/api/upload-status' && req.method === 'GET') {
      const b = this.uploads.get(String(url.searchParams.get('batch')));
      const over = this.arrived?.get(String(url.searchParams.get('batch')));
      if (over) return json(res, 200, { have: over.sizes, done: over.sizes.map(() => true), held: false, status: 'completed' });
      if (!b?.chunked) return json(res, 404, { error: 'This send has expired. Send again.' });
      return json(res, 200, { have: b.have, done: b.received, held: b.held, status: b.t.status });
    }
    if (p === '/api/kept-check' && req.method === 'POST') return this.#keptCheck(req, res, ip);
    if (p === '/api/upload-hold' && req.method === 'POST') {
      const body = await readJson(req, 1024);
      const b = this.uploads.get(String(body.id));
      if (!b?.chunked || b.from.id !== String(body.from)) return json(res, 404, { error: 'Unknown upload' });
      b.peerHeld = !!body.held;
      this.#holdStatus(b);
      return json(res, 200, { ok: true, held: b.held });
    }
    // The app (re)connected: these are the sends it still has. Any other one of its sends is over (the
    // app was closed or reloaded and no longer has the files), so don't wait hours for it.
    if (p === '/api/uploads-alive' && req.method === 'POST') {
      const body = await readJson(req, 64 * 1024);
      const alive = new Set((Array.isArray(body.ids) ? body.ids : []).map(String));
      for (const b of [...this.uploads.values()]) {
        if (!b.chunked || b.from.id !== String(body.from) || alive.has(b.id) || b.t.status === 'completed') continue;
        b.t.status = 'failed'; b.t.error = `DropWave was closed on ${b.from.name} before this finished. Send it again.`;
        delete b.t.pausedBy;
        for (const r of b.reqs) r.destroy();
        this.#finishBatch(b);
      }
      return json(res, 200, { ok: true });
    }
    // The app paused / resumed saving a file this PC sent it.
    if (p === '/api/share-hold' && req.method === 'POST') {
      const body = await readJson(req, 1024);
      const s = this.shares.get(String(body.id));
      if (!s || s.toId !== String(body.from)) return json(res, 404, { error: 'This file is no longer available' });
      const f = s.files[Number(body.i)];
      if (body.cancelled && f && !f.done) { f.skipped = true; s.peerHeld = false; this.#shareHold(s); this.#shareDone(s); this.#emitShare(s, true); return json(res, 200, { ok: true }); }
      s.peerHeld = !!body.held;
      this.#shareHold(s);
      return json(res, 200, { ok: true, held: !!s.held });
    }
    if (p === '/api/cancel' && req.method === 'POST') {
      const b = await readJson(req, 1024);
      this.cancel(String(b.id));
      return json(res, 200, { ok: true });
    }
    if (p === '/api/decline' && req.method === 'POST') {
      const b = await readJson(req, 1024);
      const s = this.shares.get(String(b.id));
      if (s && s.status === 'waiting') { s.status = 'rejected'; s.error = 'Declined'; this.#emitShare(s, true); this.shares.delete(s.id); }
      return json(res, 200, { ok: true });
    }
    const dz = p.match(/^\/dl\/([\w-]+)\/zip(?:\/.*)?$/);
    if (dz && (req.method === 'GET' || req.method === 'HEAD')) {
      const s = this.shares.get(dz[1]);
      if (!s || s.status === 'rejected' || s.status === 'cancelled') return json(res, 404, { error: 'This file is no longer available' });
      return this.#downloadZip(req, res, s);
    }
    const dl = p.match(/^\/dl\/([\w-]+)\/(\d+)(?:\/.*)?$/);
    // The app, before it saves a file: which port (and address) is the fast one right now.
    if (p === '/api/lane' && req.method === 'GET') {
      const lane = await this.#lane(!!req.socket.encrypted);
      this.laneIdle = 0;
      return json(res, 200, { lane, near: lane ? this.#near(req) : '' });
    }
    if (dl && req.method === 'GET') return this.#download(req, res, dl[1], Number(dl[2]), url);
    return json(res, 404, { error: 'Not found' });
  }

  async #static(p, res) {
    const root = this.o.webRoot;
    const file = path.normalize(path.join(root, p === '/' ? 'index.html' : decodeURIComponent(p)));
    if (!file.startsWith(root)) { res.writeHead(403); return res.end(); }
    try {
      const data = await fsp.readFile(file);
      res.writeHead(200, {
        'Content-Type': mimeOf(file),
        'Cache-Control': /\.(html|m?js)$/.test(file) ? 'no-store' : 'max-age=3600', // pages and scripts always match this version
        'X-Content-Type-Options': 'nosniff',
        ...(file.endsWith('.html') ? { 'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:" } : {}),
      });
      res.end(data);
    } catch {
      res.writeHead(404); res.end('Not found');
    }
  }

  // ---------- live connection (SSE) ----------

  #events(req, res, url, ip) {
    const id = String(url.searchParams.get('id') || '').slice(0, 64) || crypto.randomUUID();
    const guess = deviceFromUA(req.headers['user-agent']);
    let c = this.clients.get(id);
    const isNew = !c, moved = !!c && c.ip !== ip; // moved: from the USB cable to a Wi-Fi, or to another Wi-Fi
    if (!c) {
      c = { id, name: String(url.searchParams.get('name') || '').slice(0, 40) || guess.name, kind: guess.kind, ip, streams: new Set(), lastSeen: Date.now() };
      this.clients.set(id, c);
    }
    c.ip = ip;
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    c.streams.add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.on('close', () => { clearInterval(ping); c.streams.delete(res); c.lastSeen = Date.now(); });

    this.#send(c, 'hello', { you: { id: c.id, name: c.name, kind: c.kind }, pc: this.o.me() });
    // Re-deliver offers that are still waiting for this browser (e.g. after a reload).
    for (const s of this.shares.values()) if (s.toId === c.id && ['waiting', 'active'].includes(s.status)) this.#send(c, 'offer', this.#offerPayload(s));
    if (isNew || moved) this.emit('clients', this.clientList());
    this.#broadcastPeers();
  }

  #send(c, event, data) {
    const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const s of c.streams) s.write(msg);
  }

  // Each browser sees the PC plus every other connected browser as a send target.
  #broadcastPeers() {
    const me = this.o.me();
    for (const c of this.clients.values()) {
      const peers = [{ id: me.id, name: me.name, kind: 'computer', pc: true },
        ...[...this.clients.values()].filter((x) => x.id !== c.id).map((x) => ({ id: x.id, name: x.name, kind: x.kind }))];
      this.#send(c, 'peers', peers);
    }
  }

  // ---------- browser -> PC / browser ----------

  async #newBatch(req, res) {
    const b = await readJson(req, 512 * 1024);
    const from = this.clients.get(String(b.from));
    if (!from) return json(res, 400, { error: 'Reconnect and try again' });
    const files = (Array.isArray(b.files) ? b.files : []).slice(0, 5000).map((f) => ({ name: safeName(f.name), size: Math.max(0, Number(f.size) || 0), mtime: Math.max(0, Number(f.mtime) || 0) }));
    if (!files.length) return json(res, 400, { error: 'No files' });
    const me = this.o.me();
    const toPc = !b.to || b.to === me.id;
    const target = toPc ? null : this.clients.get(String(b.to));
    if (!toPc && !target) return json(res, 400, { error: 'That device is no longer connected' });

    const id = crypto.randomUUID();
    const total = files.reduce((a, f) => a + f.size, 0);
    const purpose = DOC_PURPOSES.has(b.purpose) ? b.purpose : '';
    if (purpose) {
      // Print / scan: only for this PC, only PDFs and pictures. No Accept prompt: the window that opens
      // is the PC user's say (nothing prints until they press Print).
      if (!toPc) return json(res, 400, { error: 'Printing goes to a PC' });
      if (files.some((f) => !DOC_EXT.test(f.name))) return json(res, 400, { error: 'Only PDFs and photos can be printed' });
      if (total > DOC_MAX_BYTES) return json(res, 400, { error: 'That’s too big to print' });
      const dir = path.join(this.docsDir, id);
      await fsp.mkdir(dir, { recursive: true });
      this.uploads.set(id, {
        id, from, toPc: false, purpose, dir, files, received: new Array(files.length).fill(false), paths: [],
        t: { id, direction: 'in', files, count: files.length, total, done: 0, status: 'active', startedAt: Date.now() },
        lastEmit: 0, reqs: new Set(),
      });
      return json(res, 200, { id });
    }

    // Files for this PC need the same Accept / Decline as PC-to-PC transfers
    // (trusted devices are auto-accepted by the decide() callback).
    if (toPc) {
      const request = {
        id, direction: 'in', web: true, from: { id: from.id, name: from.name, kind: from.kind, ip: from.ip },
        files: files.map((f) => ({ name: f.name.split(path.sep).join('/'), size: f.size })), total, count: files.length,
      };
      let ok = false;
      try {
        ok = await Promise.race([
          Promise.resolve(this.o.decide ? this.o.decide(request) : true),
          new Promise((r) => setTimeout(() => r(false), DECISION_TIMEOUT_MS)),
        ]);
      } catch { ok = false; }
      this.emit('request-closed', id);
      if (!ok) {
        this.emit('transfer', { ...request, status: 'rejected', done: 0, startedAt: Date.now(), finishedAt: Date.now() });
        return json(res, 403, { error: `${me.name} declined the files` });
      }
    }

    const dir = toPc ? path.resolve(this.o.saveDir()) : path.join(this.relayDir, id);
    await fsp.mkdir(dir, { recursive: true });
    const chunked = b.chunked === true;
    const batch = {
      id, from, toPc, target, dir, files, received: new Array(files.length).fill(false), paths: [],
      ...(chunked ? { chunked: true, have: new Array(files.length).fill(0), hashes: files.map(() => crypto.createHash('sha256')), sums: [], held: false, peerHeld: false, lastActivity: Date.now() } : {}),
      t: {
        id, direction: 'in', web: true,
        from: { id: from.id, name: from.name, kind: from.kind },
        files: files.map((f) => ({ name: f.name.split(path.sep).join('/'), size: f.size })),
        count: files.length, total: files.reduce((a, f) => a + f.size, 0), done: 0,
        status: 'active', startedAt: Date.now(), savedTo: [],
        ...(toPc ? {} : { relayTo: target.name }),
        ...(chunked ? { canPause: true } : {}),
      },
      lastEmit: 0, reqs: new Set(),
    };
    batch.lane = chunked && b.lane === true ? await this.#lane(!!req.socket.encrypted) : 0;
    this.uploads.set(id, batch);
    if (toPc) this.emit('transfer', this.#withSpeed(batch.t));
    return json(res, 200, { id, ...(chunked ? { chunked: true, chunkMax: CHUNK_MAX, shaInUrl: true, window: WINDOW, lane: batch.lane, near: batch.lane ? this.#near(req) : '' } : {}) });
  }

  // ---------- chunked upload (pause / resume / checksums) ----------

  /** One piece of file i at offset. Answers { have } (and { sha256, done } once the file is complete). */
  async #receiveChunk(req, res, batch, i, offset) {
    const f = batch?.files[i];
    const len = Number(req.headers['content-length']);
    if (!batch?.chunked || !f || batch.received[i]) { req.resume(); return json(res, 400, { error: 'Unknown upload' }); }
    if (batch.held || batch.peerHeld) { req.resume(); return json(res, 423, { error: 'Paused', have: batch.have[i], held: batch.held }); }
    // Several pieces may be on their way at once, each on its own connection, so a later one can get here
    // first. Each is checked as it comes and then waits for its turn to be written.
    batch.flying = batch.flying || new Map();
    // The same piece again: the phone changed Wi-Fi (or lost it), and this end hasn't noticed that the old
    // connection is dead. The new one counts. Also let go of pieces that stopped moving.
    for (const p of [...batch.flying.keys()]) if (!p.whole && ((p.i === i && p.offset === offset) || Date.now() - p.moved > CHUNK_STALL_MS * 2)) p.drop();
    const twice = [...batch.flying.keys()].some((p) => p.i === i && p.offset === offset); // (it is here, and waits to be written)
    if (twice || offset < batch.have[i] || offset > batch.have[i] + WINDOW * 2 * CHUNK_MAX) { req.resume(); return json(res, 409, { error: 'Send from where it stopped', have: batch.have[i] }); }
    if (batch.reqs.size >= WINDOW * 2) { req.resume(); return json(res, 409, { error: 'Too many pieces at once', have: batch.have[i] }); }
    if (!Number.isSafeInteger(len) || len < 0 || len > CHUNK_MAX || offset + len > f.size || (len === 0 && f.size !== 0)) {
      req.resume(); return json(res, 400, { error: 'Bad piece' });
    }
    // The piece's checksum: in the address (the app; a header there needs the PC's permission first,
    // which 1.17.0 didn't give) or in a header.
    const want = String(new URL(req.url, 'http://x').searchParams.get('sha') || req.headers['x-dw-sha256'] || '').toLowerCase();
    const me = { i, offset, moved: Date.now(), whole: false, drop: () => { fail(409, 'Sent again on a new connection'); req.destroy(); } };
    batch.flying.set(me, 0);
    batch.reqs.add(req);
    batch.lastActivity = Date.now();
    if (batch.t.status === 'reconnecting') { batch.t.status = 'active'; delete batch.t.error; batch.t.startedAt = Date.now(); batch.t.speedBase = batch.t.done; }
    const parts = [];
    let got = 0, failed = false;
    const done = () => { batch.reqs.delete(req); batch.flying.delete(me); for (const go of (batch.turns || []).splice(0)) go(); };
    const fail = (code, msg) => {
      if (failed) return;
      failed = true; done();
      batch.t.done = this.#chunkDone(batch);
      this.#emitBatch(batch, true);
      if (!res.headersSent) json(res, code, { error: msg, have: batch.have[i] });
    };
    req.on('data', (c) => {
      got += c.length;
      if (got > len) { req.destroy(); return fail(400, 'Piece is bigger than announced'); }
      if (failed) return;
      parts.push(c);
      me.moved = Date.now();
      batch.flying.set(me, got);
      batch.t.done = this.#chunkDone(batch);
      batch.lastActivity = Date.now();
      this.#emitBatch(batch, false);
    });
    req.on('aborted', () => fail(400, 'Upload interrupted'));
    req.on('error', () => fail(400, 'Upload interrupted'));
    req.on('end', async () => {
      if (failed) return;
      if (got !== len) return fail(400, 'Piece arrived incomplete');
      me.whole = true;
      const buf = Buffer.concat(parts, got);
      if (want && crypto.createHash('sha256').update(buf).digest('hex') !== want) return fail(409, 'Checksum mismatch — sending that piece again');
      if (batch.have[i] < offset) await this.#myTurn(batch, me);
      if (failed) return;
      if (batch.have[i] !== offset) return fail(409, 'Send from where it stopped'); // the piece before it didn't make it
      if (batch.t.status !== 'active' && batch.t.status !== 'paused' && batch.t.status !== 'reconnecting') return fail(410, batch.t.error || 'Stopped');
      const part = path.join(batch.dir, `.${batch.id.slice(0, 8)}-${i}.dwpart`);
      try {
        if (offset === 0) await fsp.writeFile(part, buf); else await fsp.appendFile(part, buf);
      } catch (e) { return fail(500, `Can't save file: ${e.message}`); }
      batch.flying.set(me, 0);
      batch.hashes[i].update(buf);
      batch.have[i] = offset + got;
      if (want) batch.verifiedBytes = (batch.verifiedBytes || 0) + got;
      if (batch.have[i] < f.size) {
        done();
        batch.t.done = this.#chunkDone(batch);
        this.#emitBatch(batch, false);
        return json(res, 200, { have: batch.have[i] });
      }
      // Complete: move it into place under its real name.
      let final;
      try {
        // One file at a time, so two with the same name can't pick the same free name.
        const place = (batch.placing || Promise.resolve()).then(async () => {
          final = await uniquePath(path.join(batch.dir, f.name));
          await fsp.mkdir(path.dirname(final), { recursive: true });
          await fsp.rename(part, final);
          if (f.mtime) await fsp.utimes(final, new Date(), new Date(f.mtime)).catch(() => {}); // keep the photo's own date
        });
        batch.placing = place.catch(() => {});
        await place;
      } catch (e) { return fail(500, `Can't save file: ${e.message}`); }
      const sha256 = batch.hashes[i].digest('hex');
      batch.sums[i] = sha256;
      batch.received[i] = true;
      batch.paths[i] = final;
      done();
      json(res, 200, { have: f.size, done: true, sha256 });
      if (batch.received.every(Boolean)) {
        batch.t.status = 'completed';
        batch.t.done = batch.t.total;
        batch.t.verified = batch.verifiedBytes === batch.t.total;
        batch.t.sha256 = batch.sums;
        this.#finishBatch(batch);
      } else {
        batch.t.done = this.#chunkDone(batch);
        this.#emitBatch(batch, true);
      }
    });
  }

  // Until every byte before this piece is written; not for long if nothing is bringing those bytes.
  async #myTurn(b, me) {
    let alone = 0;
    while (b.have[me.i] < me.offset && !b.held && !b.peerHeld && this.uploads.has(b.id) && alone < 8) {
      await Promise.race([new Promise((r) => { (b.turns = b.turns || []).push(r); }), new Promise((r) => setTimeout(r, 250))]);
      alone = [...b.flying.keys()].some((p) => p.i === me.i && p.offset < me.offset) ? 0 : alone + 1;
    }
  }

  /**
   * Storage rescue: before a phone deletes its original it asks what is really on this PC's disk.
   * { from, id, i } -> { ok, size, sha256 } of the saved file, read back; quick: only that it is still there.
   * { from, probe } tells the phone that this PC can do this.
   */
  async #keptCheck(req, res, ip) {
    const b = await readJson(req, 4096);
    const from = this.#liveClient(b.from, ip);
    if (!from) return json(res, 400, { error: 'Not connected' });
    if (b.probe) return json(res, 200, { ok: true });
    const a = this.arrived?.get(String(b.id));
    const file = a && a.from === from.id ? a.paths[Number(b.i)] : null;
    if (!file) return json(res, 404, { error: 'This PC doesn’t remember that copy' });
    try {
      const st = await fsp.stat(file);
      if (!st.isFile() || st.size !== a.sizes[Number(b.i)]) return json(res, 200, { ok: false });
      if (b.quick) return json(res, 200, { ok: true, size: st.size });
      const h = await fsp.open(file, 'r+');
      try { await h.sync(); } finally { await h.close(); } // on the disk, not only in memory
      const sum = crypto.createHash('sha256');
      for await (const c of fs.createReadStream(file, { highWaterMark: 1 << 20 })) sum.update(c);
      return json(res, 200, { ok: true, size: st.size, sha256: sum.digest('hex') });
    } catch { return json(res, 200, { ok: false }); }
  }

  #chunkDone(b) {
    let n = b.files.reduce((a, x, k) => a + (b.received[k] ? x.size : b.have[k]), 0);
    if (b.flying) for (const got of b.flying.values()) n += got;
    return Math.min(n, b.t.total);
  }

  /** Pause (on) or resume a phone's upload from the PC. The phone is told over its live connection. */
  hold(id, on) {
    const s = this.shares.get(id);
    if (s && ['active', 'paused', 'reconnecting'].includes(s.status)) {
      s.held = !!on;
      this.#shareHold(s);
      const c = this.clients.get(s.toId);
      if (c) this.#send(c, 'offer-hold', { id, held: s.held });
      return true;
    }
    const b = this.uploads.get(id);
    if (!b?.chunked) return false;
    b.held = !!on;
    this.#holdStatus(b);
    this.#send(b.from, 'upload-hold', { id, held: b.held });
    return true;
  }

  #holdStatus(b) {
    const was = b.t.status;
    if (was !== 'active' && was !== 'paused' && was !== 'reconnecting') return;
    b.t.status = b.held || b.peerHeld ? 'paused' : 'active';
    b.t.pausedBy = b.held ? 'me' : b.peerHeld ? 'peer' : undefined;
    if (b.t.status === 'active') { delete b.t.error; if (was !== 'active') { b.t.startedAt = Date.now(); b.t.speedBase = b.t.done; } }
    b.lastActivity = Date.now();
    this.#emitBatch(b, true);
  }

  /** Files this PC sends to a phone: paused here (held) or on the phone (peerHeld). Open downloads stop reading. */
  #shareHold(s) {
    const on = !!(s.held || s.peerHeld);
    if (on && ['active', 'reconnecting', 'waiting'].includes(s.status)) s.status = 'paused';
    else if (!on && s.status === 'paused') { s.status = 'active'; s.t.startedAt = Date.now(); s.t.speedBase = s.t.done; }
    if (s.status === 'paused') s.t.pausedBy = s.held ? 'me' : 'peer'; else delete s.t.pausedBy;
    if (!on) for (const go of (s.gates || []).splice(0)) go();
    this.#emitShare(s, true);
  }
  /** Resolves at once, or when a paused send goes on. */
  #shareGate(s) { return s.held || s.peerHeld ? new Promise((r) => { (s.gates = s.gates || []).push(r); }) : null; }

  async #upload(req, res, url) {
    const batch = this.uploads.get(String(url.searchParams.get('batch')));
    const i = Number(url.searchParams.get('i'));
    // All of it is here already, but the phone never got the answer (its Wi-Fi dropped, or it was paused
    // right then): say so instead of "unknown".
    const over = this.arrived?.get(String(url.searchParams.get('batch')));
    if (over && i >= 0 && i < over.sizes.length) { req.resume(); return json(res, 200, { have: over.sizes[i], done: true, sha256: over.sums[i] }); }
    if (batch?.chunked && batch.received[i]) { req.resume(); return json(res, 200, { have: batch.files[i].size, done: true, sha256: batch.sums[i] }); }
    if (batch?.chunked) {
      const off = Number(url.searchParams.get('offset') || 0);
      return this.#receiveChunk(req, res, batch, i, Number.isSafeInteger(off) && off >= 0 ? off : -1);
    }
    return this.#receive(req, res, batch, i);
  }

  // Stream one file of a batch into its folder (shared by the PIN-protected upload and drop sessions).
  // A "resumable" batch (collect) writes to a hidden .dwpart file that survives a dropped connection: the
  // page asks /status how much arrived and sends the rest with ?offset=. Only when complete is it renamed.
  async #receive(req, res, batch, i, offset = 0) {
    if (!batch || !(i >= 0 && i < batch.files.length) || batch.received[i]) { req.resume(); return json(res, 400, { error: 'Unknown upload' }); }
    const f = batch.files[i];
    const resumable = !!batch.resumable;
    if (resumable) {
      if (batch.busy[i]) { req.resume(); return json(res, 409, { error: 'Already sending this file', have: batch.have[i] }); }
      if (offset !== batch.have[i]) { req.resume(); return json(res, 409, { error: 'Send from where it stopped', have: batch.have[i] }); }
      batch.busy[i] = true;
    } else if (offset) { req.resume(); return json(res, 400, { error: 'Unknown upload' }); }
    const dest = resumable ? path.join(batch.dir, `.${batch.id.slice(0, 8)}-${i}.dwpart`) : await uniquePath(path.join(batch.dir, f.name));
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    const out = fs.createWriteStream(dest, { flags: offset ? 'a' : 'w' });
    batch.reqs.add(req);
    let got = 0;
    let failed = false;
    const fail = (msg, hard = !resumable) => {
      if (failed) return;
      failed = true;
      out.destroy();
      batch.reqs.delete(req);
      if (!res.headersSent) json(res, 400, { error: msg });
      if (!hard) {
        // Keep what arrived: the page sends the rest after reconnecting.
        out.once('close', async () => {
          const st = await fsp.stat(dest).catch(() => null);
          batch.have[i] = Math.min(st?.size || 0, f.size);
          batch.busy[i] = false;
          batch.t.done = batch.files.reduce((a, x, k) => a + (batch.received[k] ? x.size : batch.have[k]), 0);
          this.#emitBatch(batch, true);
        });
        return;
      }
      fsp.rm(dest, { force: true }).catch(() => {});
      if (batch.t.status === 'active') {
        batch.t.status = 'failed';
        batch.t.error = msg;
        this.#finishBatch(batch);
      }
    };
    req.on('data', (chunk) => {
      got += chunk.length;
      if (batch.drop && offset + got > f.size) { req.pause(); return fail('File is bigger than announced', true); }
      batch.lastActivity = Date.now();
      batch.t.done += chunk.length;
      if (!out.write(chunk)) { req.pause(); out.once('drain', () => req.resume()); }
      this.#emitBatch(batch, false);
    });
    req.on('aborted', () => fail('Upload interrupted'));
    req.on('error', () => fail('Upload interrupted'));
    out.on('error', (e) => fail(`Can't save file: ${e.message}`, true));
    req.on('end', () => {
      if (failed) return;
      out.end(async () => {
        batch.reqs.delete(req);
        if (offset + got !== f.size) return fail('File arrived incomplete');
        let final = dest, dup = false;
        if (resumable) {
          try {
            final = await uniquePath(path.join(batch.dir, f.name));
            await fsp.rename(dest, final);
            if (f.lm > 0) await fsp.utimes(final, new Date(), new Date(f.lm)).catch(() => {}); // keep the photo's own date
            batch.have[i] = f.size;
            batch.busy[i] = false;
            if (this.o.dropFile) {
              const d = batch.drop;
              const r = await this.o.dropFile(d.token, { cid: d.cid, guest: d.guest, name: path.basename(final), path: final, size: f.size, lm: f.lm || 0, hash: await hashFile(final) });
              if (r?.dup) { dup = true; batch.dups++; await fsp.rm(final, { force: true }).catch(() => {}); }
            }
          } catch (e) { return fail(`Can't save file: ${e.message}`, true); }
        }
        batch.received[i] = true;
        batch.paths[i] = dup ? null : final;
        json(res, 200, { ok: true, ...(dup ? { dup: true } : {}) });
        if (batch.received.every(Boolean)) {
          batch.t.status = 'completed';
          batch.t.done = batch.t.total;
          this.#finishBatch(batch);
        }
      });
    });
  }

  #emitBatch(batch, force) {
    const now = Date.now();
    if (!force && now - batch.lastEmit < PROGRESS_EVERY_MS) return;
    batch.lastEmit = now;
    if (batch.toPc) this.emit('transfer', this.#withSpeed(batch.t));
    if (batch.drop) this.emit('drop-progress', this.#dropProgress(batch));
  }

  // A send in progress, for the host's "arriving now" view (no paths: those stay on this PC).
  #dropProgress(b) {
    return {
      token: b.drop.token, kind: b.drop.kind, id: b.id, guest: b.drop.guest, cid: b.drop.cid,
      count: b.files.length, received: b.received.filter(Boolean).length, done: b.t.done, total: b.t.total,
      status: b.t.status, startedAt: b.t.startedAt, waiting: b.resumable && b.t.status === 'active' && !b.reqs.size,
    };
  }

  #finishBatch(batch) {
    this.uploads.delete(batch.id);
    batch.t.finishedAt = Date.now();
    if (batch.chunked && batch.t.status === 'completed') {
      this.arrived = this.arrived || new Map();
      this.arrived.set(batch.id, { sizes: batch.files.map((f) => f.size), sums: batch.sums, from: batch.from.id, paths: batch.toPc ? batch.paths.slice() : [] });
      if (this.arrived.size > 100) this.arrived.delete(this.arrived.keys().next().value);
    }
    if (batch.drop) {
      this.emit('drop-progress', this.#dropProgress(batch));
      if (batch.t.status !== 'completed') {
        // Collect: the guest's folder holds earlier sends, so only this send's unfinished pieces go.
        if (batch.resumable) for (let k = 0; k < batch.files.length; k++) { if (!batch.received[k]) fsp.rm(path.join(batch.dir, `.${batch.id.slice(0, 8)}-${k}.dwpart`), { force: true }).catch(() => {}); }
        else fsp.rm(batch.dir, { recursive: true, force: true }).catch(() => {});
        return;
      }
      const d = this.drops.get(batch.drop.token);
      const job = {
        id: batch.id, guest: batch.drop.guest, options: batch.drop.options,
        files: batch.paths.map((abs, k) => abs && { name: path.basename(abs), size: batch.files[k].size, path: abs }).filter(Boolean),
        folder: batch.dir, at: Date.now(), cid: batch.drop.cid || '', dups: batch.dups || 0,
      };
      if (d) d.jobs.push(job);
      this.emit('drop', { token: batch.drop.token, kind: batch.drop.kind, name: batch.drop.name, job });
      return;
    }
    if (batch.purpose) {
      if (batch.t.status !== 'completed') { fsp.rm(batch.dir, { recursive: true, force: true }).catch(() => {}); return; }
      this.emit('docs', {
        id: batch.id, purpose: batch.purpose, dir: batch.dir,
        from: { id: batch.from.id, name: batch.from.name, kind: batch.from.kind },
        files: batch.paths.map((abs, k) => ({ path: abs, name: path.basename(batch.files[k].name), size: batch.files[k].size })),
      });
      return;
    }
    if (batch.chunked && batch.t.status !== 'completed') {
      for (let k = 0; k < batch.files.length; k++) if (!batch.received[k]) fsp.rm(path.join(batch.dir, `.${batch.id.slice(0, 8)}-${k}.dwpart`), { force: true }).catch(() => {});
    }
    if (batch.toPc) {
      const tops = new Set(batch.paths.filter(Boolean).map((p) => path.join(batch.dir, path.relative(batch.dir, p).split(path.sep)[0])));
      batch.t.savedTo = [...tops];
      if (batch.paths.length <= 500) batch.t.paths = batch.paths.slice();
      this.emit('transfer', this.#withSpeed(batch.t));
      return;
    }
    if (batch.t.status !== 'completed') { fsp.rm(batch.dir, { recursive: true, force: true }).catch(() => {}); return; }
    // Relay: offer the uploaded files to the target browser.
    this.offer(batch.target.id, batch.paths.map((abs, k) => ({ abs, name: batch.t.files[k].name, size: batch.files[k].size })),
      { id: batch.from.id, name: batch.from.name }, batch.dir);
  }

  // ---------- drop sessions (QR drop, Print shop) ----------

  /** Open a session: a link anyone on the network can send files through. kind: 'print' | 'collect'. */
  // Collect only: dir = the event folder (a folder per guest inside), meta = { date, cover } shown to guests.
  openDrop({ kind, name, token: keep, dir, meta }) {
    if (kind !== 'print' && kind !== 'collect') throw new Error('Unknown drop kind');
    // A saved token (the shop's poster) is reused, so a printed QR keeps working after a restart.
    const token = typeof keep === 'string' && DROP_TOKEN.test(keep) ? keep : crypto.randomBytes(18).toString('base64url'); // 24 url-safe characters
    const nm = String(name || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 60) || (kind === 'print' ? 'Print shop' : 'Drop');
    const m = kind === 'collect' ? { date: String(meta?.date || '').slice(0, 40), cover: meta?.cover && COVER_EXT.test(meta.cover) ? String(meta.cover) : '' } : {};
    const folder = kind === 'collect' && dir ? path.resolve(String(dir)) : '';
    const open = this.drops.get(token);
    if (open) { open.name = nm; open.meta = m; open.dir = folder; return { token, url: `http://${this.#lanIp()}:${this.port}/d/${token}` }; }
    this.drops.set(token, { token, kind, name: nm, created: Date.now(), starts: new Map(), jobs: [], meta: m, dir: folder });
    return { token, url: `http://${this.#lanIp()}:${this.port}/d/${token}` };
  }

  /** Close a session: its links 404 at once and sends still in flight are thrown away. */
  closeDrop(token) {
    if (!this.drops.delete(token)) return false;
    for (const b of [...this.uploads.values()]) {
      if (b.drop?.token !== token) continue;
      for (const r of b.reqs) r.destroy();
      b.t.status = 'cancelled';
      b.t.error = 'Closed';
      this.#finishBatch(b);
    }
    return true;
  }

  listDrops() {
    return [...this.drops.values()].map((d) => ({
      token: d.token, kind: d.kind, name: d.name, created: d.created, jobs: d.jobs.length,
      url: `http://${this.#lanIp()}:${this.port}/d/${d.token}`,
    }));
  }

  #lanIp() {
    try { const a = this.o.lanIp?.(); if (a) return a; } catch {}
    for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) return a.address;
    return 'localhost';
  }

  #dropPage(res, token) {
    if (!DROP_TOKEN.test(token) || !this.drops.has(token)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      return res.end('This link is no longer open.');
    }
    return this.#static(this.drops.get(token).kind === 'collect' ? '/collect.html' : '/drop.html', res);
  }

  async #dropApi(req, res, url, ip, token, what) {
    const d = DROP_TOKEN.test(token) ? this.drops.get(token) : null;
    if (!d) { req.resume(); return json(res, 404, { error: 'This link is no longer open' }); }
    if (what === 'info' && req.method === 'GET') {
      const pr = d.kind === 'print';
      const limits = { files: DROP_MAX_FILES, fileMB: (pr ? DROP_PRINT_MAX : DROP_COLLECT_MAX) / 1048576, totalMB: (pr ? DROP_TOTAL_MAX : DROP_COLLECT_TOTAL) / 1048576 };
      return json(res, 200, { kind: d.kind, name: d.name, pc: this.o.me().name, limits, ...(pr ? {} : { date: d.meta.date, cover: !!d.meta.cover, resume: true }) });
    }
    if (what === 'cover' && req.method === 'GET') {
      const f = d.kind === 'collect' ? d.meta.cover : '';
      const st = f ? await fsp.stat(f).catch(() => null) : null;
      if (!st?.isFile() || st.size > 30 * 1048576) return json(res, 404, { error: 'No cover' });
      res.writeHead(200, { 'Content-Type': mimeOf(f), 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      const rs = fs.createReadStream(f);
      rs.on('error', () => res.destroy());
      return rs.pipe(res);
    }
    if (what === 'status' && req.method === 'GET') {
      const batch = this.uploads.get(String(url.searchParams.get('batch')));
      if (!batch || batch.drop?.token !== token || !batch.resumable) return json(res, 404, { error: 'This send has expired. Send again.' });
      return json(res, 200, { have: batch.have, done: batch.received });
    }
    // Files the shop sent back to this customer. cid is the private id that customer's page made for itself.
    if ((what === 'inbox' || what === 'file') && req.method === 'GET') {
      const cid = String(url.searchParams.get('cid') || '');
      if (!DROP_CID.test(cid)) return json(res, 400, { error: 'Unknown page' });
      let list = [];
      try { list = (await this.o.dropInbox?.(token, cid)) || []; } catch {}
      if (what === 'inbox') return json(res, 200, { files: list.map(({ id, name, size, at }) => ({ id, name, size, at })) });
      const f = list.find((x) => x.id === String(url.searchParams.get('id') || ''));
      if (!f) return json(res, 404, { error: 'That file is gone' });
      let st;
      try { st = await fsp.stat(f.path); } catch { return json(res, 404, { error: 'That file is gone' }); }
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(f.name))}`,
      });
      const rs = fs.createReadStream(f.path);
      rs.on('error', () => res.destroy());
      rs.on('end', () => { try { this.o.dropGot?.(token, cid, f.id); } catch {} });
      return rs.pipe(res);
    }
    if (req.method !== 'POST') { req.resume(); return json(res, 405, { error: 'Not allowed' }); }
    if (what === 'upload') {
      const batch = this.uploads.get(String(url.searchParams.get('batch')));
      if (!batch || batch.drop?.token !== token) { req.resume(); return json(res, 400, { error: 'Unknown upload' }); }
      const off = Number(url.searchParams.get('offset') || 0);
      return this.#receive(req, res, batch, Number(url.searchParams.get('i')), Number.isSafeInteger(off) && off >= 0 ? off : -1);
    }

    // start
    const b = await readJson(req, 64 * 1024);
    const now = Date.now();
    const recent = (d.starts.get(ip) || []).filter((t) => now - t < DROP_STARTS_WINDOW);
    if (recent.length >= DROP_STARTS) return json(res, 429, { error: 'Too many sends from this phone. Please wait a few minutes.' });
    const print = d.kind === 'print';
    const guest = String(b.guest || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 40);
    if (!guest && print) return json(res, 400, { error: 'Please type your name' }); // collect: welcome but optional
    const list = Array.isArray(b.files) ? b.files : [];
    if (!list.length) return json(res, 400, { error: 'Choose at least one file' });
    if (list.length > DROP_MAX_FILES) return json(res, 400, { error: `You can send up to ${DROP_MAX_FILES} files at a time` });
    const maxEach = print ? DROP_PRINT_MAX : DROP_COLLECT_MAX;
    const files = [];
    let total = 0;
    for (const f of list) {
      // Names only, never paths: keep the last segment and replace characters Windows doesn't allow.
      const raw = String(f?.name || '').split(/[\\/]+/).pop();
      let name = raw.replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^[. ]+|[. ]+$/g, '').slice(0, 150);
      if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)) name = `_${name}`; // Windows device names
      const size = Number(f?.size);
      if (!name) return json(res, 400, { error: 'A file has no name' });
      if (!Number.isFinite(size) || size <= 0) return json(res, 400, { error: `${name} is empty` });
      if (print && !DROP_PRINT_EXT.test(name)) return json(res, 400, { error: `${name}: only PDF and photos (JPG, PNG, WEBP, HEIC) can be printed` });
      if (size > maxEach) return json(res, 400, { error: `${name} is too big (${Math.round(maxEach / 1048576)} MB limit per file)` });
      total += size;
      const lm = Number(f?.lm);
      files.push({ name, size: Math.floor(size), lm: Number.isFinite(lm) && lm > 0 ? Math.floor(lm) : 0 });
    }
    if (total > (print ? DROP_TOTAL_MAX : DROP_COLLECT_TOTAL)) return json(res, 400, { error: `That is more than ${print ? 1 : 8} GB in one go. Send fewer files at a time.` });
    if ([...this.uploads.values()].filter((x) => x.drop?.token === token).length >= DROP_ACTIVE_MAX) {
      return json(res, 429, { error: print ? 'The counter is busy. Please try again in a minute.' : 'Many guests are sending right now. Please try again in a minute.' });
    }
    const cid = DROP_CID.test(String(b.cid || '')) ? String(b.cid) : '';
    const clean = (x) => String(x).replace(/[<>:"|?*\\/\x00-\x1f]/g, '_').replace(/[. ]+$/, '').trim() || 'guest';

    // Collect: one folder per guest for all their sends; files this guest already sent are skipped.
    let dir = '';
    let take = files.map((_, k) => k);
    if (!print) {
      if (this.o.dropPrepare) {
        let r;
        try { r = await this.o.dropPrepare(token, { cid, guest, total, files: files.map(({ name, size, lm }) => ({ name, size, lm })) }); }
        catch (e) { return json(res, e.status || 507, { error: e.message || 'The host’s PC can’t take files right now' }); }
        if (!r?.dir) return json(res, 507, { error: 'The host’s PC can’t take files right now' });
        dir = path.resolve(r.dir);
        const skip = new Set(r.skip || []);
        take = take.filter((k) => !skip.has(k));
      } else {
        dir = path.join(d.dir || path.join(path.resolve(this.o.saveDir()), 'DropWave drops', clean(d.name)), clean(guest || 'Guest'));
      }
    }
    recent.push(now);
    d.starts.set(ip, recent);
    if (!take.length) return json(res, 200, { id: null, take: [], skipped: files.length });

    const options = print ? {
      copies: Math.max(1, Math.min(50, Math.round(Number(b.options?.copies)) || 1)),
      color: !(b.options?.color === false || b.options?.color === 'bw'),
      note: String(b.options?.note || '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 200),
    } : {};
    if (print) {
      const two = (x) => String(x).padStart(2, '0');
      const n = new Date();
      const stamp = `${n.getFullYear()}-${two(n.getMonth() + 1)}-${two(n.getDate())} ${two(n.getHours())}${two(n.getMinutes())}`;
      const root = path.join(path.resolve(this.o.saveDir()), 'DropWave drops', clean(d.name));
      await fsp.mkdir(root, { recursive: true });
      dir = await uniquePath(path.join(root, `${stamp} ${clean(guest)}`));
    }
    await fsp.mkdir(dir, { recursive: true });
    const id = crypto.randomUUID();
    const sent = take.map((k) => files[k]);
    const sentTotal = sent.reduce((x, f) => x + f.size, 0);
    const batch = {
      id, from: { id: `drop-${ip}`, name: guest, kind: 'phone' }, toPc: false, dir, files: sent, received: new Array(sent.length).fill(false), paths: [],
      drop: { token, kind: d.kind, name: d.name, guest, options, cid },
      t: { id, direction: 'in', files: sent, count: sent.length, total: sentTotal, done: 0, status: 'active', startedAt: now },
      lastEmit: 0, lastActivity: now, reqs: new Set(),
      ...(print ? {} : { resumable: true, have: new Array(sent.length).fill(0), busy: new Array(sent.length).fill(false), dups: 0 }),
    };
    this.uploads.set(id, batch);
    if (!print) this.emit('drop-progress', this.#dropProgress(batch));
    return json(res, 200, print ? { id } : { id, take });
  }

  // ---------- PC / browser -> browser ----------

  /** Push a call/screen-sharing signaling message to a connected browser. False if it isn't connected. */
  sendRtc(clientId, msg, from = null) {
    const c = this.clients.get(clientId);
    if (!c || !c.streams.size) return false;
    const me = this.o.me();
    this.#send(c, 'rtc', { from: from || { id: me.id, name: me.name, kind: 'computer' }, msg });
    return true;
  }

  // ---------- photos the PC asked a phone for ----------

  /**
   * Let a phone upload up to `count` files into `dir` with this token: the PC's user picked them
   * on the Photos page, so they are saved without another Accept prompt.
   * onProgress(bytesSoFarOfThisFile), onFile({ id, name, path, size } | { id, error })
   */
  allowPhotoUpload(token, { clientId, dir, count, onProgress, onFile }) {
    this.photoTokens.set(token, { clientId, dir, left: count, onProgress, onFile, created: Date.now() });
  }

  async #photoUpload(req, res, url, ip) {
    const t = this.photoTokens.get(String(url.searchParams.get('token') || ''));
    const from = this.#liveClient(url.searchParams.get('from'), ip);
    if (!t || !from || from.id !== t.clientId || t.left <= 0) { req.resume(); return json(res, 403, { error: 'Not requested' }); }
    t.left--;
    if (!t.left) this.photoTokens.delete(String(url.searchParams.get('token')));
    const id = String(url.searchParams.get('id') || '').slice(0, 40);
    const name = path.basename(safeName(url.searchParams.get('name') || 'photo')).slice(0, 200);
    await fsp.mkdir(t.dir, { recursive: true });
    const dest = await uniquePath(path.join(t.dir, name));
    const out = fs.createWriteStream(dest);
    let got = 0, last = 0, failed = false;
    const fail = (msg) => {
      if (failed) return;
      failed = true;
      out.destroy();
      fsp.rm(dest, { force: true }).catch(() => {});
      t.onFile?.({ id, name, error: msg });
    };
    req.on('data', (c) => {
      got += c.length;
      const now = Date.now();
      if (now - last > 250) { last = now; t.onProgress?.(got); }
    });
    req.on('aborted', () => fail('The phone stopped sending'));
    out.on('error', (e) => fail(e.message));
    req.pipe(out);
    out.on('finish', async () => {
      if (failed) return;
      const mtime = Number(url.searchParams.get('mtime'));
      if (mtime > 0) await fsp.utimes(dest, new Date(), new Date(mtime)).catch(() => {}); // keep the photo's own date
      t.onProgress?.(got);
      t.onFile?.({ id, name, path: dest, size: got });
      json(res, 200, { ok: true });
    });
  }

  // ---------- phone screen on PC ----------

  /** Accept one screen stream from this phone with this token. onFrame(type, ptsUs, Buffer), onEnd(). */
  allowMirror(token, { clientId, onFrame, onEnd, loopback = false }) {
    this.mirrorTokens.set(token, { clientId, onFrame, onEnd, loopback, created: Date.now() });
  }

  /** The key a helper this PC starts itself (over USB) uses, like a logged-in phone. */
  appKey() { return this.#cookieValue(); }

  /** End a running stream (e.g. its window was closed). */
  endStream(token) { this.mirrorTokens.get(token)?.stop?.(); this.#streams.get(token)?.(); }

  #mirror(req, res, url, ip) {
    const token = String(url.searchParams.get('token') || '');
    const m = this.mirrorTokens.get(token);
    // A helper this PC started on the phone over USB (adb reverse) reaches us on loopback and isn't a
    // logged-in device: the one-time secret token it was given is what identifies its stream.
    const viaUsb = m?.loopback && /^(127\.0\.0\.1|::1)$/.test(ip);
    const from = viaUsb ? { id: m.clientId } : this.#liveClient(url.searchParams.get('from'), ip);
    if (process.env.DROPWAVE_DEBUG) console.log('[mirror] stream', { token: !!m, from: from?.id, want: m?.clientId, ip });
    if (!m || !from || from.id !== m.clientId || (m.loopback && !viaUsb)) { req.resume(); return json(res, 403, { error: 'Not requested' }); }
    this.mirrorTokens.delete(token);
    this.mirrorInputs.set(token, { clientId: from.id, ip, res: null });
    req.socket.setNoDelay(true);
    // Frames: [u32 length][u8 type][u64 timestamp][payload]
    let buf = Buffer.alloc(0);
    req.on('data', (chunk) => {
      buf = buf.length ? Buffer.concat([buf, chunk]) : chunk;
      while (buf.length >= 13) {
        const len = buf.readUInt32BE(0);
        if (len > 8 * 1024 * 1024) { req.destroy(); return; }
        if (buf.length < 13 + len) break;
        const type = buf.readUInt8(4);
        const pts = Number(buf.readBigUInt64BE(5));
        m.onFrame(type, pts, buf.subarray(13, 13 + len));
        buf = buf.subarray(13 + len);
      }
    });
    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      const inp = this.mirrorInputs.get(token);
      this.mirrorInputs.delete(token);
      inp?.res?.end();
      m.onEnd?.();
    };
    req.on('end', () => { end(); json(res, 200, { ok: true }); });
    req.on('close', end);
    this.#streams.set(token, () => req.destroy());
    req.on('close', () => this.#streams.delete(token));
  }

  // The phone's mirroring service reads input here directly (one JSON event per line), so control
  // keeps working while DropWave's page is asleep in the background.
  #mirrorInput(req, res, url, ip) {
    // The secret token of a running stream, from the same address: enough even if the page's own
    // connection has dropped meanwhile (that's exactly when this route is needed).
    const inp = this.mirrorInputs.get(String(url.searchParams.get('token') || ''));
    if (!inp || inp.ip !== ip || String(url.searchParams.get('from') || '') !== inp.clientId) return json(res, 403, { error: 'Not mirroring' });
    inp.res?.end();
    res.writeHead(200, { 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
    res.socket?.setNoDelay(true);
    res.write('{"t":"hello"}\n');
    inp.res = res;
    const ping = setInterval(() => res.write('{"t":"ping"}\n'), 15000);
    req.on('close', () => { clearInterval(ping); if (inp.res === res) inp.res = null; });
  }

  /** Send a tap/key to a mirroring phone's native service. False if it isn't listening. */
  mirrorSend(clientId, ev) {
    for (const inp of this.mirrorInputs.values()) {
      if (inp.clientId === clientId && inp.res) { inp.res.write(JSON.stringify(ev) + '\n'); return true; }
    }
    return false;
  }

  /** A connected device with a live event stream from this address (ids alone are visible to other devices). */
  #liveClient(id, ip) {
    const c = this.clients.get(String(id || ''));
    return c && c.streams.size && c.ip === ip ? c : null;
  }

  /** A command for the phone app (ring, media keys, notification reply, clipboard…). False if it isn't connected. */
  sendPhone(clientId, cmd) {
    const c = this.clients.get(clientId);
    if (!c || !c.streams.size) return false;
    // An id per command: the phone's page and its native link both get it, and only one handles it.
    this.#send(c, 'phone', cmd && typeof cmd === 'object' && !cmd.cid ? { ...cmd, cid: crypto.randomBytes(6).toString('hex') } : cmd);
    return true;
  }

  /** Push a piece of text to a connected browser. Returns false if it isn't connected. */
  sendText(clientId, text, from = null) {
    const c = this.clients.get(clientId);
    if (!c) return false;
    const me = this.o.me();
    this.#send(c, 'text', { id: crypto.randomUUID(), from: from || { id: me.id, name: me.name }, text: String(text).slice(0, 100 * 1024) });
    return true;
  }

  /** Offer files to a connected browser. files: [{abs, name, size}] */
  offer(clientId, files, from = null, relayDir = null) {
    const c = this.clients.get(clientId);
    if (!c) throw new Error('That device is no longer connected');
    const me = this.o.me();
    const id = crypto.randomUUID();
    const s = {
      id, toId: c.id, created: Date.now(), relayDir, status: 'waiting',
      files: files.map((f) => ({ ...f, sent: 0, done: false })),
      fromRelay: !!from,
      t: {
        id, direction: 'out', web: true,
        to: { id: c.id, name: c.name, kind: c.kind },
        files: files.map((f) => ({ name: f.name, size: f.size })), count: files.length,
        total: files.reduce((a, f) => a + f.size, 0), done: 0, status: 'waiting', startedAt: Date.now(),
      },
      from: from || { id: me.id, name: me.name },
      lastEmit: 0,
    };
    this.shares.set(id, s);
    this.#send(c, 'offer', this.#offerPayload(s));
    this.#emitShare(s, true);
    this.#digest(s);
    return id;
  }

  // SHA-256 (sent as X-DW-SHA256 so the app can check what it saved) and CRC-32 (for "all as one ZIP",
  // which iPhones need: Safari saves one download per tap) of every offered file, read once in the background.
  async #digest(s) {
    try {
      for (const f of s.files) {
        if (!this.shares.has(s.id)) return;
        await new Promise((resolve, reject) => {
          const h = crypto.createHash('sha256');
          let c = 0;
          fs.createReadStream(f.abs, { highWaterMark: 1024 * 1024 })
            .on('data', (b) => { h.update(b); c = crc32(b, c); })
            .on('end', () => { f.sha256 = h.digest('hex'); f.crc = c >>> 0; resolve(); })
            .on('error', reject);
        });
      }
      s.ready = true;
      const c = this.clients.get(s.toId);
      if (c && this.shares.has(s.id)) this.#send(c, 'offer-ready', this.#readyPayload(s));
    } catch { /* a file vanished: no ZIP / checksums for this offer */ }
  }

  #readyPayload(s) {
    const zipOk = s.files.length > 1 && s.t.total < 0xffffffff - 1024 * 1024 * 64;
    return { id: s.id, sha256: s.files.map((f) => f.sha256), ...(zipOk ? { zip: `/dl/${s.id}/zip/${encodeURIComponent(zipName(s))}` } : {}) };
  }

  /** All files of an offer as one uncompressed ZIP, streamed (CRCs are known already). */
  async #downloadZip(req, res, s) {
    if (!s.ready || !this.#readyPayload(s).zip) return json(res, 409, { error: 'Still preparing — try again in a moment' });
    const enc = (n) => Buffer.from(n.split(path.sep).join('/'), 'utf8');
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const ent = s.files.map((f) => ({ f, name: enc(f.name) }));
    let size = 0;
    for (const e of ent) size += 30 + e.name.length + e.f.size;
    const cdStart = size;
    for (const e of ent) size += 46 + e.name.length;
    size += 22;
    res.writeHead(200, {
      'Content-Type': 'application/zip', 'Content-Length': size, 'Cache-Control': 'no-store',
      'Content-Disposition': disposition('attachment', zipName(s)), 'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') return res.end();
    if (s.status === 'waiting') { s.status = 'active'; s.t.startedAt = Date.now(); }
    const write = (b) => (res.write(b) ? null : new Promise((r) => res.once('drain', r)));
    let off = 0, aborted = false;
    res.on('close', () => { aborted = !res.writableFinished; });
    const central = [];
    for (const e of ent) {
      const { f, name } = e;
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); lh.writeUInt16LE(0, 8);
      lh.writeUInt16LE(dosTime, 10); lh.writeUInt16LE(dosDate, 12); lh.writeUInt32LE(f.crc, 14);
      lh.writeUInt32LE(f.size, 18); lh.writeUInt32LE(f.size, 22); lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(0, 10);
      cd.writeUInt16LE(dosTime, 12); cd.writeUInt16LE(dosDate, 14); cd.writeUInt32LE(f.crc, 16); cd.writeUInt32LE(f.size, 20); cd.writeUInt32LE(f.size, 24);
      cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(off, 42);
      central.push(cd, name);
      await write(Buffer.concat([lh, name]));
      off += 30 + name.length;
      for await (const chunk of fs.createReadStream(f.abs, { highWaterMark: 1024 * 1024 })) {
        await this.#shareGate(s); // paused
        if (aborted || res.destroyed || s.status === 'cancelled') return res.destroy();
        f.sent += chunk.length;
        this.#emitShare(s, false);
        await write(chunk);
      }
      off += f.size;
    }
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(ent.length, 8); end.writeUInt16LE(ent.length, 10);
    end.writeUInt32LE(size - 22 - cdStart, 12); end.writeUInt32LE(cdStart, 16);
    res.end(Buffer.concat([...central, end]));
    for (const f of s.files) { f.done = true; f.sent = f.size; }
    s.status = 'completed'; s.t.finishedAt = Date.now();
    this.#emitShare(s, true);
  }

  #offerPayload(s) {
    return {
      id: s.id, from: s.from, total: s.t.total, ...(s.ready ? { ready: this.#readyPayload(s) } : {}),
      files: s.files.map((f, i) => ({ name: f.name, size: f.size, type: mimeOf(f.name), url: `/dl/${s.id}/${i}/${encodeURIComponent(path.basename(f.name))}` })),
    };
  }

  #emitShare(s, force) {
    const now = Date.now();
    if (!force && now - s.lastEmit < PROGRESS_EVERY_MS) return;
    s.lastEmit = now;
    s.t.status = s.status;
    s.t.done = s.files.reduce((a, f) => a + (f.done ? f.size : Math.min(f.sent, f.size)), 0);
    if (!s.fromRelay) this.emit('transfer', this.#withSpeed(s.t));
  }

  async #download(req, res, shareId, i, url) {
    const s = this.shares.get(shareId);
    const f = s?.files[i];
    if (!s || !f || s.status === 'rejected' || s.status === 'cancelled') return json(res, 404, { error: 'This file is no longer available' });
    let st;
    try { st = await fsp.stat(f.abs); } catch { return json(res, 410, { error: 'File was moved or deleted on the PC' }); }

    // ?thumb = list thumbnail (never counts as delivered), ?view = opened in the browser
    // (counts as delivered), neither = real download.
    const thumb = url.searchParams.has('thumb');
    const inline = thumb || url.searchParams.has('view');
    const headers = {
      'Content-Type': mimeOf(f.name),
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'no-store',
      'Content-Disposition': disposition(inline ? 'inline' : 'attachment', f.name),
      'X-Content-Type-Options': 'nosniff',
      ...(f.sha256 ? { 'X-DW-SHA256': f.sha256 } : {}),
    };
    // Range support so TVs/phones can seek in videos (and so the app can resume a broken download).
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    let start = 0, end = st.size - 1;
    if (range) {
      start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    } else {
      res.writeHead(200, { ...headers, 'Content-Length': st.size });
    }
    if (req.method === 'HEAD') return res.end();

    const rs = fs.createReadStream(f.abs, { start, end, highWaterMark: 1024 * 1024 });
    if (thumb) { rs.pipe(res); res.on('close', () => rs.destroy()); return; }

    if (['waiting', 'reconnecting'].includes(s.status)) { s.status = 'active'; s.t.startedAt = Date.now(); s.t.speedBase = s.t.done; }
    s.t.canPause = true;
    // Saving the file: from the start, or (a resumed download) from where it stopped to the end.
    const full = !inline && end === st.size - 1;
    if (full) { s.open = (s.open || 0) + 1; f.skipped = false; }
    let sent = 0;
    res.on('close', () => {
      rs.destroy();
      // A full download, or playing/viewing it in the browser, counts as delivered.
      // (A download that broke off doesn't: it comes back for the rest.)
      if (!full || (start + sent === st.size && res.writableFinished)) f.done = true;
      if (full) { s.open--; if (!f.done && !s.open && s.status === 'active') s.status = 'reconnecting'; }
      this.#shareDone(s);
      this.#emitShare(s, true);
    });
    const closed = new Promise((r) => res.once('close', r));
    try {
      for await (const chunk of rs) {
        if (!inline) await Promise.race([this.#shareGate(s), closed]); // paused here or on the phone
        if (res.destroyed) return;
        if (s.status === 'cancelled') return res.destroy();
        const more = res.write(chunk);
        sent += chunk.length;
        if (full) f.sent = start + sent;
        this.#emitShare(s, false);
        if (!more) await Promise.race([new Promise((r) => res.once('drain', r)), closed]);
      }
      res.end();
    } catch { res.destroy(); } // the file could not be read any more, or the phone left
  }

  #shareDone(s) {
    if (!s.files.every((x) => x.done || x.skipped) || ['completed', 'cancelled', 'rejected'].includes(s.status)) return;
    s.status = s.files.some((x) => x.done) ? 'completed' : 'cancelled';
    delete s.t.pausedBy;
    s.t.finishedAt = Date.now();
  }

  cancel(id) {
    const b = this.uploads.get(id);
    if (b) {
      b.t.status = 'cancelled';
      b.t.error = 'Cancelled';
      delete b.t.pausedBy;
      for (const r of b.reqs) r.destroy();
      if (b.chunked) this.#send(b.from, 'upload-closed', { id });
      this.#finishBatch(b);
      return true;
    }
    const s = this.shares.get(id);
    if (s && ['waiting', 'active', 'paused', 'reconnecting'].includes(s.status)) {
      s.status = 'cancelled';
      s.t.error = 'Cancelled';
      delete s.t.pausedBy;
      for (const go of (s.gates || []).splice(0)) go();
      s.t.finishedAt = Date.now();
      const c = this.clients.get(s.toId);
      if (c) this.#send(c, 'offer-closed', { id });
      this.#emitShare(s, true);
      this.shares.delete(id);
      return true;
    }
    return false;
  }

  #withSpeed(t) {
    const secs = Math.max(0.001, (Date.now() - t.startedAt) / 1000);
    const bps = t.status === 'active' ? (t.done - (t.speedBase || 0)) / secs : 0;
    return { ...t, bps, eta: bps > 0 ? (t.total - t.done) / bps : null };
  }
}

/** SHA-256 of a file, streamed (big videos never sit in memory). */
function hashFile(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file, { highWaterMark: 1024 * 1024 }).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

function readJson(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > limit) { reject(new Error('Too large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { resolve({}); } });
    req.on('error', reject);
  });
}

function zipName(s) {
  const tops = [...new Set(s.files.map((f) => f.name.split(/[\\/]/)[0]))];
  const base = tops.length === 1 && s.files.length > 1 ? tops[0] : `${String(s.from?.name || 'DropWave').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 40)} files`;
  return `${base}.zip`;
}

module.exports = { WebShare, DEFAULT_WEB_PORT, deviceFromUA, DROP_PRINT_EXT, hashFile };
