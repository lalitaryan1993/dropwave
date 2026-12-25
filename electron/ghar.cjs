// "Ghar" (home) tools, the PC side. The PC is the hub of the house:
//  - Intercom: an announcement from this PC, a phone or another PC goes to every DropWave screen at
//    home at once: the phones and browsers connected here, the other DropWave PCs, and DropWave TVs.
//  - Family board: the shopping list, to-dos and notes live here (ghar.json); phones and the PC send
//    small changes, the PC applies them and sends the whole board to everyone, TVs included.
// Everything stays on the home Wi-Fi. Nothing is sent to the internet.
const dgram = require('node:dgram');
const http = require('node:http');
const os = require('node:os');
const crypto = require('node:crypto');
const G = require('./web/ghar.js');
const { query, parse, DWTV } = require('./cast.cjs');

const LOG_MAX = 30; // recent announcements kept (text only; voice clips for the last few, in memory)
const VOICE_KEEP = 5;
const TV_PORT = 47834;

/** POST JSON to a DropWave TV. Resolves true when it answered 200. */
function postTv(tv, path, body, ms = 5000) {
  return new Promise((resolve) => {
    const data = Buffer.from(JSON.stringify(body));
    const req = http.request({ host: tv.host, port: tv.port || TV_PORT, path, method: 'POST', timeout: ms,
      headers: { 'Content-Type': 'application/json', 'Content-Length': data.length } }, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end(data);
  });
}

/** DropWave TVs on the Wi-Fi ("_dwtv._tcp"), asked for every 30 s. */
class TvFinder {
  constructor(onChange) { this.tvs = new Map(); this.socks = []; this.onChange = onChange; this.timer = null; }
  start() {
    if (this.socks.length) return;
    const handle = (msg, rinfo) => {
      let r; try { r = parse(msg); } catch { return; }
      for (const p of r.ptr.filter((x) => x.from === DWTV)) {
        const srv = r.srv[p.to];
        const host = (srv && r.a[srv.target]) || rinfo.address;
        const name = p.to.replace('.' + DWTV, '');
        const known = this.tvs.get(host);
        this.tvs.set(host, { host, port: srv?.port || TV_PORT, name, at: Date.now() });
        if (!known || known.name !== name) this.onChange?.(this.list(), host);
      }
    };
    const addrs = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
    for (const addr of addrs) {
      const s = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      s.on('message', handle); s.on('error', () => {});
      s.bind(0, addr, () => { try { s.setMulticastInterface(addr); } catch {} });
      this.socks.push(s);
    }
    const m = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    m.on('message', handle); m.on('error', () => {});
    m.bind(5353, () => { for (const a of addrs) try { m.addMembership('224.0.0.251', a); } catch {} });
    this.socks.push(m);
    setTimeout(() => this.ask(), 300);
    this.timer = setInterval(() => this.ask(), 30000);
  }
  ask() {
    for (const s of this.socks.slice(0, -1)) try { s.send(query(DWTV), 5353, '224.0.0.251'); } catch {}
    let gone = false;
    for (const [h, t] of this.tvs) if (Date.now() - t.at > 150000) { this.tvs.delete(h); gone = true; }
    if (gone) this.onChange?.(this.list());
  }
  list() { return [...this.tvs.values()].sort((a, b) => a.name.localeCompare(b.name)); }
  /** The network changed: search on the cards there are now. */
  reopen() { if (this.socks.length) { this.stop(); this.start(); } }
  stop() { clearInterval(this.timer); for (const s of this.socks) try { s.close(); } catch {} this.socks = []; }
}

function setupGhar({ web, engine, push, notify, settings, load, save, focused }) {
  const data = load('ghar.json', { board: G.emptyBoard(), log: [] });
  let board = G.sanitizeBoard(data.board);
  let log = (Array.isArray(data.log) ? data.log : []).slice(0, LOG_MAX).map((x) => ({ ...x, voice: null }));
  const voices = new Map(); // announcement id -> voice data URL (last few only)
  let saveTimer = null;
  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => save('ghar.json', { board, log: log.map(({ voice, ...x }) => x) }), 250); };
  const me = () => ({ id: settings().deviceId, name: settings().deviceName || 'PC', kind: 'computer' });

  // ---- TVs ----
  let tvBoardTimer = null;
  const tvs = new TvFinder((list, fresh) => {
    push('ghar', { type: 'tvs', tvs: list });
    if (fresh) { const t = list.find((x) => x.host === fresh); if (t) postTv(t, '/ghar/board', tvBoard()); }
  });
  const tvBoard = () => ({ board, pc: me().name, at: Date.now() });
  const boardToTvs = () => { clearTimeout(tvBoardTimer); tvBoardTimer = setTimeout(() => { for (const t of tvs.list()) postTv(t, '/ghar/board', tvBoard()); }, 400); };

  // ---- phones and browsers connected here ----
  const clients = () => web()?.clientList() || [];

  function stateFor() {
    const pcs = engine()?.peerList().filter((p) => !p.outdated && p.ip).map((p) => ({ id: p.id, name: p.name })) || [];
    return { board, log: log.map((x) => ({ ...x, voice: voices.has(x.id) })), tvs: tvs.list(), pcs,
      phones: clients().map((c) => ({ id: c.id, name: c.name, kind: c.kind })), me: me().name };
  }

  // ---- intercom ----
  /**
   * Sends an announcement everywhere. from = { id, name, kind } of who said it; relayed = it came
   * from another PC (don't pass it on to PCs again). Returns { id, reached } (devices it went to).
   */
  async function announce(input, from, { relayed = false } = {}) {
    const r = G.cleanAnnounce(input);
    if (!r.ok) throw new Error(r.error);
    const a = { id: String(input?.id || '').match(/^[a-f0-9]{16}$/) ? input.id : crypto.randomBytes(8).toString('hex'),
      ...r.a, from: { id: String(from.id || ''), name: String(from.name || 'Someone').slice(0, 40), kind: from.kind || 'phone' }, at: Date.now() };
    if (log.some((x) => x.id === a.id)) return { id: a.id, reached: 0 }; // already heard (loops between PCs)
    const { voice, ...meta } = a;
    log = [{ ...meta, voice: null }, ...log].slice(0, LOG_MAX);
    if (voice) { voices.set(a.id, voice); for (const k of [...voices.keys()].slice(0, -VOICE_KEEP)) voices.delete(k); }
    persist();
    let reached = 0;
    // This PC (unless this PC said it).
    if (from.id !== me().id) {
      push('ghar', { type: 'announce', a });
      if (!focused()) notify(`📢 ${a.from.name}`, a.text || 'Voice message');
      reached++;
    }
    push('ghar', { type: 'log', log: stateFor().log });
    // Phones and browsers (not the one who said it).
    const w = web();
    for (const c of clients()) if (c.id !== from.id && w?.sendPhone(c.id, { type: 'ghar-announce', a })) reached++;
    // DropWave TVs.
    const tvList = tvs.list();
    tvs.ask();
    const tvBody = { id: a.id, from: a.from.name, text: a.text, alt: a.alt, tone: a.tone, voice: a.voice, at: a.at };
    const tvOk = await Promise.all(tvList.map((t) => postTv(t, '/ghar/announce', tvBody)));
    reached += tvOk.filter(Boolean).length;
    // Other DropWave PCs at home.
    if (!relayed && engine()) {
      const peers = engine().peerList().filter((p) => !p.outdated && p.ip);
      const ok = await Promise.all(peers.map((p) => engine().sendGhar(p, { type: 'announce', a }, 6000).then(() => true, () => false)));
      reached += ok.filter(Boolean).length;
    }
    return { id: a.id, reached };
  }

  // ---- board ----
  function change(op, who) {
    const r = G.applyOp(board, op, who, Date.now(), () => crypto.randomBytes(6).toString('hex'));
    if (r.error) throw new Error(r.error);
    if (r.changed) {
      board = r.board;
      persist();
      const w = web();
      for (const c of clients()) w?.sendPhone(c.id, { type: 'ghar-board', board });
      push('ghar', { type: 'board', board });
      boardToTvs();
    }
    return board;
  }

  // ---- from a phone (POST /api/phone {type:'ghar'}) ----
  async function onPhone(m) {
    const d = m?.data && typeof m.data === 'object' ? m.data : {};
    const from = { id: m.from.id, name: m.from.name, kind: m.from.kind };
    const reply = (x) => web()?.sendPhone(from.id, { type: 'ghar-reply', rid: String(d.rid || ''), ...x });
    try {
      if (d.op === 'announce') reply({ ok: true, ...(await announce(d, from)) });
      else if (d.op === 'state') reply({ ok: true, board, log: stateFor().log, tvs: tvs.list().length, pc: me().name });
      else if (d.op === 'board') reply({ ok: true, board: change(d.change, from.name) });
      else if (d.op === 'voice') reply({ ok: true, id: d.id, voice: voices.get(String(d.id)) || null });
      else reply({ ok: false, error: 'This PC’s DropWave needs an update for that' });
    } catch (e) { reply({ ok: false, error: e.message, board }); }
  }

  // ---- from another PC ----
  function onPeer({ from, msg }) {
    if (msg?.type === 'announce' && msg.a) announce(msg.a, { id: `pc:${from.id}`, name: msg.a.from?.name || from.name, kind: 'computer' }, { relayed: true }).catch(() => {});
  }

  function register() {
    const { ipcMain } = require('electron');
    ipcMain.handle('ghar:state', () => stateFor());
    ipcMain.handle('ghar:announce', (_e, input) => announce(input, me()));
    ipcMain.handle('ghar:board', (_e, op) => change(op, me().name));
    ipcMain.handle('ghar:voice', (_e, id) => voices.get(String(id)) || null);
    ipcMain.handle('ghar:findTvs', () => { tvs.ask(); return tvs.list(); });
  }

  return { register, onPhone, onPeer, start: () => tvs.start(), stop: () => tvs.stop(), reopen: () => tvs.reopen(), announce, change, state: stateFor, tvs };
}

module.exports = { setupGhar, TvFinder, postTv };
