// "Show on TV" from the PC: plays photos, videos and music from this PC on a TV with
// Chromecast built-in (most Android TV / Google TV sets, Chromecast, Mi TV Stick).
//
// - Finds TVs with mDNS (_googlecast._tcp), no library.
// - Talks the Cast v2 protocol itself: TLS to port 8009, length-prefixed protobuf CastMessage,
//   JSON payloads. Launches Google's Default Media Receiver (CC1AD845), so nothing is installed on the TV.
// - Serves the chosen files to the TV from a small HTTP server with a random token in the path.
//   Photos are sent as a JPEG no larger than 1920 px; videos and music as they are, with Range.
const tls = require('node:tls');
const http = require('node:http');
const dgram = require('node:dgram');
const os = require('node:os');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');

const RECEIVER = 'CC1AD845';
const NS = {
  conn: 'urn:x-cast:com.google.cast.tp.connection',
  beat: 'urn:x-cast:com.google.cast.tp.heartbeat',
  recv: 'urn:x-cast:com.google.cast.receiver',
  media: 'urn:x-cast:com.google.cast.media',
};
const PORT = 47833;
const MIME = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp', '.heic': 'image/heic',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/mp4', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.opus': 'audio/ogg',
};
const mimeOf = (f) => MIME[path.extname(f).toLowerCase()] || '';
const kindOf = (m) => (m.startsWith('image/') ? 'photo' : m.startsWith('video/') ? 'video' : m.startsWith('audio/') ? 'music' : '');

// ---------- protobuf CastMessage ----------
function varint(n) { const b = []; while (n > 127) { b.push((n & 127) | 128); n >>>= 7; } b.push(n); return Buffer.from(b); }
function field(no, wire, val) {
  const key = varint((no << 3) | wire);
  if (wire === 0) return Buffer.concat([key, varint(val)]);
  const v = Buffer.from(val, 'utf8');
  return Buffer.concat([key, varint(v.length), v]);
}
function encode(src, dst, ns, payload) {
  const body = Buffer.concat([field(1, 0, 0), field(2, 2, src), field(3, 2, dst), field(4, 2, ns), field(5, 0, 0), field(6, 2, JSON.stringify(payload))]);
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  return Buffer.concat([len, body]);
}
function decode(b) {
  const out = {}; let i = 0;
  const rv = () => { let n = 0, s = 0, x; do { x = b[i++]; n |= (x & 127) << s; s += 7; } while (x & 128); return n >>> 0; };
  while (i < b.length) {
    const key = rv(); const no = key >> 3, wire = key & 7;
    if (wire === 0) out[no] = rv();
    else if (wire === 2) { const len = rv(); out[no] = b.subarray(i, i + len); i += len; }
    else break;
  }
  return { src: out[2]?.toString(), dst: out[3]?.toString(), ns: out[4]?.toString(), data: out[6]?.toString() };
}

// ---------- mDNS ----------
const SERVICE = '_googlecast._tcp.local';
const DWTV = '_dwtv._tcp.local'; // DropWave on a TV: shows a PC's or phone's screen
function dnsName(b, off) {
  const labels = []; let jumped = false, end = off;
  for (let i = off, guard = 0; guard < 64; guard++) {
    const len = b[i];
    if (len === 0) { if (!jumped) end = i + 1; break; }
    if ((len & 0xc0) === 0xc0) { if (!jumped) end = i + 2; i = ((len & 0x3f) << 8) | b[i + 1]; jumped = true; continue; }
    labels.push(b.toString('utf8', i + 1, i + 1 + len)); i += len + 1;
  }
  return { name: labels.join('.'), end };
}
function query(service = SERVICE) {
  return Buffer.concat([Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
    ...service.split('.').map((l) => Buffer.concat([Buffer.from([l.length]), Buffer.from(l)])), Buffer.from([0, 0, 0x0c, 0x80, 0x01])]);
}
function parse(b) {
  const out = { ptr: [], srv: {}, a: {}, txt: {} };
  const qd = b.readUInt16BE(4); const rrs = b.readUInt16BE(6) + b.readUInt16BE(8) + b.readUInt16BE(10);
  let i = 12;
  for (let k = 0; k < qd; k++) i = dnsName(b, i).end + 4;
  for (let k = 0; k < rrs && i < b.length; k++) {
    const n = dnsName(b, i); i = n.end;
    const type = b.readUInt16BE(i); const len = b.readUInt16BE(i + 8); const d = i + 10; i = d + len;
    if (type === 12) out.ptr.push({ from: n.name, to: dnsName(b, d).name });
    if (type === 33) out.srv[n.name] = { port: b.readUInt16BE(d + 4), target: dnsName(b, d + 6).name };
    if (type === 1) out.a[n.name] = `${b[d]}.${b[d + 1]}.${b[d + 2]}.${b[d + 3]}`;
    if (type === 16) {
      const t = {}; let j = d;
      while (j < d + len) { const l = b[j]; const s = b.toString('utf8', j + 1, j + 1 + l); j += l + 1; const k2 = s.indexOf('='); if (k2 > 0) t[s.slice(0, k2)] = s.slice(k2 + 1); }
      out.txt[n.name] = t;
    }
  }
  return out;
}

class CastHub extends EventEmitter {
  constructor() {
    super();
    this.found = new Map(); // host -> { host, port, name, model, at }
    this.screens = new Map(); // DropWave TVs: host -> { host, port, name, at }
    this.items = new Map(); // id -> { id, abs, name, mime, kind }
    this.nextId = 1;
    this.token = crypto.randomBytes(12).toString('hex');
    this.scaled = new Map(); // id -> jpeg Buffer (last few)
    this.sock = null; this.tv = null; this.transport = null; this.session = null; this.mediaSession = null;
    this.req = 1; this.waiting = new Map(); this.state = { state: 'idle' };
  }

  list() {
    const byName = (a, b) => a.name.localeCompare(b.name);
    return { tvs: [...this.found.values()].sort(byName), screens: [...this.screens.values()].sort(byName), tv: this.sock ? this.tv : null, state: this.state };
  }

  // ----- discovery -----
  /** The network changed: a search that is on starts again. */
  reopen() { if (this.mdns?.length) this.find(true); }
  find(on) {
    clearInterval(this.findTimer);
    for (const s of this.mdns || []) try { s.close(); } catch {}
    this.mdns = [];
    if (!on) return;
    const handle = (msg, rinfo) => {
      let r; try { r = parse(msg); } catch { return; }
      for (const p of r.ptr.filter((x) => x.from === SERVICE)) {
        const srv = r.srv[p.to]; const txt = r.txt[p.to] || {};
        const host = (srv && r.a[srv.target]) || rinfo.address;
        const name = txt.fn || p.to.replace('.' + SERVICE, '').replace(/-[0-9a-f]{32}$/, '');
        const known = this.found.get(host);
        if (!known || known.name !== name) { this.found.set(host, { host, port: srv?.port || 8009, name, model: txt.md || '', at: Date.now() }); this.emit('changed'); }
        else known.at = Date.now();
      }
      for (const p of r.ptr.filter((x) => x.from === DWTV)) {
        const srv = r.srv[p.to];
        const host = (srv && r.a[srv.target]) || rinfo.address;
        const name = p.to.replace('.' + DWTV, '');
        const known = this.screens.get(host);
        if (!known || known.name !== name) { this.screens.set(host, { host, port: srv?.port || 47834, name, at: Date.now() }); this.emit('changed'); }
        else known.at = Date.now();
      }
    };
    const addrs = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
    for (const addr of addrs) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.on('message', handle); s.on('error', () => {});
      s.bind(0, addr, () => { try { s.setMulticastInterface(addr); } catch {} });
      this.mdns.push(s);
    }
    const m = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    m.on('message', handle); m.on('error', () => {});
    m.bind(5353, () => { for (const a of addrs) try { m.addMembership('224.0.0.251', a); } catch {} });
    this.mdns.push(m);
    const ask = () => {
      for (const s of this.mdns.slice(0, -1)) try { s.send(query(), 5353, '224.0.0.251'); s.send(query(DWTV), 5353, '224.0.0.251'); } catch {}
      for (const [h, t] of this.found) if (Date.now() - t.at > 60000 && h !== this.tv?.host) { this.found.delete(h); this.emit('changed'); }
      for (const [h, t] of this.screens) if (Date.now() - t.at > 60000) { this.screens.delete(h); this.emit('changed'); }
    };
    setTimeout(ask, 200);
    this.findTimer = setInterval(ask, 5000);
  }

  // ----- the TV connection -----
  send(dst, ns, payload) { if (this.sock) this.sock.write(encode('sender-0', dst, ns, payload)); }
  request(dst, ns, payload, ms = 10000) {
    const requestId = this.req++;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(requestId); reject(new Error('The TV didn’t answer')); }, ms);
      this.waiting.set(requestId, (m) => { clearTimeout(t); resolve(m); });
      this.send(dst, ns, { ...payload, requestId });
    });
  }

  async connect(host) {
    const tv = this.found.get(host) || { host, port: 8009, name: 'TV' };
    this.disconnect(true);
    const sock = await new Promise((resolve, reject) => {
      const s = tls.connect({ host: tv.host, port: tv.port, rejectUnauthorized: false }, () => resolve(s));
      s.once('error', reject);
      s.setTimeout(8000, () => { s.destroy(); reject(new Error('The TV didn’t answer. Is it on and on this Wi-Fi?')); });
    });
    sock.setTimeout(0);
    this.sock = sock; this.tv = { host: tv.host, name: tv.name };
    let buf = Buffer.alloc(0);
    sock.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 4) {
        const len = buf.readUInt32BE(0);
        if (buf.length < 4 + len) break;
        const m = decode(buf.subarray(4, 4 + len)); buf = buf.subarray(4 + len);
        this.onMessage(m);
      }
    });
    sock.on('error', () => {});
    sock.on('close', () => { if (this.sock === sock) { this.cleanup(); this.emit('closed'); this.emit('changed'); } });
    this.send('receiver-0', NS.conn, { type: 'CONNECT' });
    this.beat = setInterval(() => this.send('receiver-0', NS.beat, { type: 'PING' }), 5000);
    const st = await this.request('receiver-0', NS.recv, { type: 'LAUNCH', appId: RECEIVER }, 20000);
    const app = st.status?.applications?.find((a) => a.appId === RECEIVER);
    if (!app) throw new Error('The TV couldn’t open its player');
    this.transport = app.transportId; this.session = app.sessionId;
    this.send(this.transport, NS.conn, { type: 'CONNECT' });
    this.emit('changed');
    return this.list();
  }

  onMessage(m) {
    let p; try { p = JSON.parse(m.data); } catch { return; }
    if (m.ns === NS.beat && p.type === 'PING') return this.send(m.src, NS.beat, { type: 'PONG' });
    if (p.requestId && this.waiting.has(p.requestId)) { const w = this.waiting.get(p.requestId); this.waiting.delete(p.requestId); w(p); }
    if (m.ns === NS.recv && p.type === 'RECEIVER_STATUS') {
      // Another app (YouTube, the TV's home) took over the screen: our player is gone.
      const ours = p.status?.applications?.some((a) => a.sessionId === this.session);
      if (this.session && !ours) { this.session = null; this.transport = null; this.mediaSession = null; this.setState({ state: 'idle' }); }
    }
    if (m.ns === NS.media && p.type === 'MEDIA_STATUS') {
      const s = p.status?.[0];
      if (!s) return;
      this.mediaSession = s.mediaSessionId;
      this.setState({
        state: { PLAYING: 'playing', PAUSED: 'paused', BUFFERING: 'loading', IDLE: 'idle' }[s.playerState] || 'idle',
        ended: s.playerState === 'IDLE' && s.idleReason === 'FINISHED',
        error: s.playerState === 'IDLE' && s.idleReason === 'ERROR',
        pos: s.currentTime || 0, dur: s.media?.duration || this.state.dur || 0, id: this.current,
      });
    }
    if (m.ns === NS.media && (p.type === 'LOAD_FAILED' || p.type === 'LOAD_CANCELLED')) this.setState({ state: 'idle', error: true, id: this.current });
    if (m.ns === NS.conn && p.type === 'CLOSE' && m.src === this.transport) { this.session = null; this.transport = null; this.setState({ state: 'idle' }); }
  }

  setState(s) { this.state = { ...this.state, ended: false, error: false, ...s }; this.emit('state', this.state); }

  cleanup() {
    clearInterval(this.beat);
    for (const w of this.waiting.values()) try { w({}); } catch {}
    this.waiting.clear();
    this.sock = null; this.transport = null; this.session = null; this.mediaSession = null; this.state = { state: 'idle' };
  }

  disconnect(quiet) {
    const s = this.sock;
    if (!s) return;
    try { if (this.session) this.send('receiver-0', NS.recv, { type: 'STOP', sessionId: this.session, requestId: this.req++ }); } catch {}
    this.cleanup();
    setTimeout(() => { try { s.destroy(); } catch {} }, 300);
    if (!quiet) this.emit('changed');
  }

  // ----- files -----
  async add(files) {
    const { nativeImage } = require('electron');
    const out = [];
    for (const abs of files) {
      const mime = mimeOf(abs); const kind = kindOf(mime);
      if (!kind) continue;
      const it = { id: this.nextId++, abs, name: path.basename(abs), mime, kind };
      this.items.set(it.id, it);
      // A small picture for the list (Windows makes one for photos and videos).
      let thumb = null;
      if (kind !== 'music') try { thumb = (await nativeImage.createThumbnailFromPath(abs, { width: 240, height: 240 })).toDataURL(); } catch {}
      if (!thumb && kind === 'photo') try {
        const img = nativeImage.createFromPath(abs);
        if (!img.isEmpty()) { const { width, height } = img.getSize(); const k = 240 / Math.max(width, height); thumb = img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }).toDataURL(); }
      } catch {}
      out.push({ id: it.id, name: it.name, kind, thumb });
    }
    return out;
  }
  remove(id) { this.items.delete(id); this.scaled.delete(id); }

  lanIp() {
    const tvIp = this.tv?.host || '';
    const all = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal);
    // The address on the TV's network (same first three numbers), else the first one.
    return (all.find((a) => a.address.split('.').slice(0, 3).join('.') === tvIp.split('.').slice(0, 3).join('.')) || all[0])?.address;
  }

  startServer() {
    if (this.server) return;
    this.server = http.createServer((req, res) => this.serve(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} }));
    this.server.on('error', (e) => console.warn('[cast] server', e.message));
    this.server.listen(PORT);
  }

  async serve(req, res) {
    const m = req.url.match(/^\/c\/([0-9a-f]+)\/(\d+)/);
    const it = m && m[1] === this.token ? this.items.get(Number(m[2])) : null;
    if (!it || !['GET', 'HEAD'].includes(req.method)) { res.writeHead(404); return res.end(); }
    const cors = { 'Access-Control-Allow-Origin': '*' };
    if (it.kind === 'photo') {
      const jpg = await this.photo(it);
      if (!jpg) { res.writeHead(404); return res.end(); }
      res.writeHead(200, { ...cors, 'Content-Type': 'image/jpeg', 'Content-Length': jpg.length });
      return res.end(req.method === 'HEAD' ? undefined : jpg);
    }
    const st = await fsp.stat(it.abs);
    const headers = { ...cors, 'Content-Type': it.mime, 'Accept-Ranges': 'bytes' };
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    let start = 0, end = st.size - 1;
    if (range) {
      start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); return res.end(); }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
    } else res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end();
    const rs = fs.createReadStream(it.abs, { start, end, highWaterMark: 1 << 20 });
    rs.pipe(res); res.on('close', () => rs.destroy());
  }

  async photo(it) {
    if (this.scaled.has(it.id)) return this.scaled.get(it.id);
    const { nativeImage } = require('electron');
    let img = nativeImage.createFromPath(it.abs);
    if (img.isEmpty()) return null;
    const { width, height } = img.getSize();
    const k = 1920 / Math.max(width, height);
    if (k < 1) img = img.resize({ width: Math.round(width * k), height: Math.round(height * k), quality: 'best' });
    const jpg = img.toJPEG(88);
    this.scaled.set(it.id, jpg);
    if (this.scaled.size > 6) this.scaled.delete(this.scaled.keys().next().value);
    return jpg;
  }

  // ----- playing -----
  async show(id) {
    const it = this.items.get(id);
    if (!it) throw new Error('That file is gone');
    if (!this.sock) throw new Error('Pick a TV first');
    if (!this.transport) await this.connect(this.tv.host); // the TV went back home: open the player again
    this.startServer();
    const ip = this.lanIp();
    if (!ip) throw new Error('This PC isn’t on a network');
    const ext = it.kind === 'photo' ? 'jpg' : path.extname(it.name).slice(1) || 'mp4';
    const url = `http://${ip}:${PORT}/c/${this.token}/${id}.${ext}`;
    this.current = id;
    const contentType = it.kind === 'photo' ? 'image/jpeg' : it.mime === 'video/x-matroska' ? 'video/webm' : it.mime;
    const metadata = { metadataType: it.kind === 'photo' ? 4 : it.kind === 'music' ? 3 : 1, title: it.name };
    this.setState({ state: 'loading', id, pos: 0, dur: 0 });
    const r = await this.request(this.transport, NS.media, { type: 'LOAD', autoplay: true, currentTime: 0, media: { contentId: url, contentType, streamType: 'BUFFERED', metadata } }, 30000);
    if (r.type === 'LOAD_FAILED' || !r.type) throw new Error(`The TV couldn’t play ${it.name}`);
    return this.state;
  }

  control(action, value) {
    if (!this.transport) return;
    if (action === 'volume') return this.send('receiver-0', NS.recv, { type: 'SET_VOLUME', volume: { level: Math.max(0, Math.min(1, Number(value) || 0)) }, requestId: this.req++ });
    if (!this.mediaSession) return;
    const type = { play: 'PLAY', pause: 'PAUSE', stop: 'STOP', seek: 'SEEK', status: 'GET_STATUS' }[action];
    if (!type) return;
    this.send(this.transport, NS.media, { type, mediaSessionId: this.mediaSession, requestId: this.req++, ...(type === 'SEEK' ? { currentTime: Number(value) || 0 } : {}) });
  }

  stop() { this.find(false); this.disconnect(true); try { this.server?.close(); } catch {} this.server = null; }
}

module.exports = { CastHub, query, parse, DWTV };
