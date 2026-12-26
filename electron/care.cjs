// PC Care: finds what really slows this PC down and puts it right, with a way back.
// The readings and the changes come from native/care (DropWaveCare.exe); clearing caches is done here.
// Rules it keeps: it says what it found with the real numbers, never a score or a warning to scare; it doesn't
// "clean the registry"; Windows, antivirus and drivers are left alone; every switch it changes can be put back.
const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs'), fsp = fs.promises, path = require('node:path'), os = require('node:os');

const MB = 1048576, GB = 1073741824, DAY = 864e5;

// ---- what can be cleared ----
// old: only what nothing has touched for this many days. busy: not while this program runs. later: it comes back by itself, but costs a download.
function places(env = process.env) {
  const local = env.LOCALAPPDATA || '', home = env.USERPROFILE || os.homedir();
  const browser = (id, name, dir, exe) => ({ id, name, busy: exe, browser: path.join(local, dir), kinds: ['Cache', 'Code Cache', 'GPUCache', 'DawnWebGPUCache', 'DawnGraphiteCache'] });
  return [
    { id: 'temp', name: 'Temporary files', dirs: [env.TEMP || path.join(local, 'Temp')], old: 3, on: true },
    { id: 'dumps', name: 'Crash reports', dirs: [path.join(local, 'CrashDumps'), path.join(local, 'Microsoft', 'Windows', 'WER', 'ReportArchive')], old: 3, on: true },
    { ...browser('chrome', 'Chrome cache', path.join('Google', 'Chrome', 'User Data'), 'chrome.exe'), on: true },
    { ...browser('edge', 'Edge cache', path.join('Microsoft', 'Edge', 'User Data'), 'msedge.exe'), on: true },
    { ...browser('brave', 'Brave cache', path.join('BraveSoftware', 'Brave-Browser', 'User Data'), 'brave.exe'), on: true },
    { id: 'npm', name: 'npm downloads', dirs: [path.join(local, 'npm-cache', '_cacache')], later: true },
    { id: 'pip', name: 'Python (pip) downloads', dirs: [path.join(local, 'pip', 'cache')], later: true },
    { id: 'gradle', name: 'Gradle downloads', dirs: [path.join(home, '.gradle', 'caches')], busy: 'java.exe', later: true },
    { id: 'electron', name: 'Electron downloads', dirs: [path.join(local, 'electron', 'Cache'), path.join(local, 'electron-builder', 'Cache')], later: true },
  ];
}

const list = (d) => fsp.readdir(d, { withFileTypes: true }).catch(() => []);
/** How big it is and when anything in it last changed. Links are never followed: what they point to is somebody else's. */
async function weigh(p, budget) {
  let st; try { st = await fsp.lstat(p); } catch { return { size: 0, at: Date.now() }; }
  if (st.isSymbolicLink()) return { size: 0, at: Date.now() };
  if (!st.isDirectory()) return { size: st.size, at: Math.max(st.mtimeMs, st.birthtimeMs) };
  let size = 0, at = st.mtimeMs;
  const all = await list(p);
  for (let i = 0; i < all.length; i += 16) {
    if (Date.now() > budget.end) { budget.cut = true; return { size, at: Date.now() }; } // not fully looked at: counts as in use
    for (const r of await Promise.all(all.slice(i, i + 16).map((e) => weigh(path.join(p, e.name), budget)))) { size += r.size; at = Math.max(at, r.at); }
  }
  return { size, at };
}
async function targets(place) {
  if (!place.browser) return place.dirs;
  const out = [];
  for (const e of await list(place.browser)) if (e.isDirectory() && /^(Default|Profile \d+|Guest Profile)$/.test(e.name)) for (const k of place.kinds) out.push(path.join(place.browser, e.name, k));
  return out;
}
/** The things in it that may go: [{path, size}]. */
async function loose(place, budget, now = Date.now()) {
  const out = [];
  for (const dir of await targets(place)) {
    const st = await fsp.lstat(dir).catch(() => null);
    if (!st?.isDirectory()) continue; // (a link in its place is left alone)
    for (const e of await list(dir)) {
      const p = path.join(dir, e.name), w = await weigh(p, budget);
      if (e.isSymbolicLink() || (place.old && now - w.at < place.old * DAY)) continue;
      if (w.size) out.push({ path: p, size: w.size });
    }
  }
  return out;
}
async function clear(place) {
  let freed = 0, kept = 0;
  for (const t of await loose(place, { end: Date.now() + 9e4 })) {
    try { await fsp.rm(t.path, { recursive: true, force: true, maxRetries: 0 }); freed += t.size; }
    catch { const left = (await weigh(t.path, { end: Date.now() + 5000 })).size; freed += Math.max(0, t.size - left); kept += left; } // something in it is open
  }
  return { freed, kept };
}

// ---- what it makes of the readings ----
const HELP = { postgresql: 'db', mysql: 'db', mariadb: 'db', mongodb: 'db', redis: 'db', mosquitto: 'mqtt', ultraview: 'remote', teamviewer: 'remote', anydesk: 'remote', rustdesk: 'remote', vnc: 'remote', hp: 'printer', epson: 'printer', canon: 'printer', brother: 'printer' };
const about = (s) => { const t = `${s.name} ${s.title} ${s.by}`.toLowerCase(); for (const k in HELP) if (k.length > 2 ? t.includes(k) : new RegExp(`\\b${k}`).test(t)) return HELP[k]; return ''; };

/** Memory that no program shows: the total in use, less the programs and what Windows squeezed together. */
const hidden = (m) => Math.max(0, m.total - m.avail - m.apps - m.windows - m.squeezed - (m.graphics || 0));

/** Of that, about how much a restart brings back. A third of the memory is normal there: what programs share, drivers, Windows itself (measured: 11.5 GB before a restart and 5.2 after, on a 16 GB PC). */
const stuck = (m) => Math.max(0, hidden(m) - m.total * 0.33);

/** What slows this PC down, the biggest first. Each has the numbers it rests on; `fix` is what the page can do about it. */
function findings({ now, startup, services, junk, disk, hot }) {
  const out = [], add = (id, weight, f) => out.push({ id, weight, ...f });
  if (now) {
    const m = now.mem;
    // Every closed program leaves tens of KB behind for as long as another one keeps its handle.
    if (now.dead > 5000) add('dead', 100, { size: stuck(m), count: now.dead, who: now.holders.filter((h) => h.x > now.dead / 2).map((h) => ({ name: h.n, by: h.by, count: h.x })), up: now.up, fix: 'restart' });
    if (now.search[0] > 12) add('search', 90, { count: now.search[0], size: now.search[1], fix: 'search' });
    for (const h of hot || []) add('hot:' + h.key, 85, { kind: 'hot', ...h, fix: 'show' });
    for (const a of now.apps) {
      if (a.sys || a.guard || a.self) continue;
      if (a.orphan && a.m > 60 * MB) add('left:' + a.k, 40 + a.m / GB, { kind: 'left', key: a.k, name: a.n, size: a.m, fix: 'close' });
      else if (!a.w && a.m > 300 * MB) add('back:' + a.k, 50 + a.m / GB, { kind: 'back', key: a.k, name: a.n, size: a.m, fix: 'close' });
      const twice = a.parts.filter((p) => p.copies > 1 && p.n !== a.n && p.m > 60 * MB && a.x > 1);
      const extra = twice.reduce((s, p) => s + p.m * (1 - 1 / p.copies), 0);
      if (extra > 200 * MB) add('twice:' + a.k, 45, { kind: 'twice', key: a.k, name: a.n, size: extra, parts: twice.map((p) => ({ name: p.n, copies: p.copies })), fix: 'show' });
    }
    if (m.commit > m.limit * 0.88 && !out.some((f) => f.weight >= 90)) add('full', 80, { used: m.commit, size: m.limit, fix: 'show' });
  }
  const on = (startup || []).filter((s) => s.on && !s.guard);
  if (on.length > 4) add('startup', 35, { count: on.length, size: on.reduce((s, x) => s + (x.m || 0), 0), fix: 'startup' });
  const free = (services || []).filter((s) => s.run && s.start !== 'manual');
  if (free.length) add('services', 30, { count: free.length, size: free.reduce((s, x) => s + x.m, 0), names: free.slice(0, 3).map((s) => s.title), fix: 'services' });
  if (disk && disk.free < disk.total * 0.1) add('disk', 60, { size: disk.free, total: disk.total, fix: 'space' });
  const waste = (junk || []).filter((j) => j.on && !j.busy).reduce((s, j) => s + j.size, 0);
  if (waste > 500 * MB) add('junk', 25, { size: waste, fix: 'clean' });
  return out.sort((a, b) => b.weight - a.weight);
}

// ---- what takes the space on a drive ----
// kind: win = Windows' own, leave it; app = an installed program; data = an app's own data; again = comes back by itself when needed; mine = the person's files
const AGAIN = /^(node_modules|_cacache|npm-cache|\.npm|\.gradle|\.m2|\.cache|pip|huggingface|ms-playwright|puppeteer|__pycache__|cache|code cache|gpucache|cacheddata|cachestorage|shadercache|deno|bun|yarn|pnpm-store|electron-builder|\.nuget|\.cargo|temp|tmp)$/i;
function kindOf(p, home) {
  const l = p.toLowerCase().replace(/\//g, '\\'), h = home.toLowerCase(), rest = l.slice(3), first = rest.split('\\')[0];
  if (/^(pagefile|hiberfil|swapfile)\.sys$/.test(rest)) return 'swap';
  if (/^(windows|\$|system volume|recovery|boot|efi|perflogs|msocache|config\.msi)/.test(first) || /^(bootmgr|dumpstack)/.test(first)) return first.startsWith('$recycle') ? 'bin' : 'win';
  if (/^program files/.test(first)) return 'app';
  if (l.split('\\').some((x) => AGAIN.test(x))) return 'again';
  if (first === 'programdata' || l.startsWith(h + '\\appdata') || /\\\.[^\\]+/.test(l.slice(h.length)) && l.startsWith(h)) return 'data';
  return 'mine';
}
/** May this go to the Recycle Bin from here? A person's own file or folder, never a main folder, an app, Windows, or what the cloud would then delete everywhere. */
function mayBin(p, home, isFile) {
  const l = path.win32.normalize(p).toLowerCase(), h = home.toLowerCase();
  if (kindOf(p, home) !== 'mine' || /\\(onedrive|google drive|my drive|dropbox|icloud)/.test(l)) return false;
  return l.startsWith(h + '\\') ? l.slice(h.length + 1).split('\\').length > 1 || isFile : l[0] !== h[0] && l.length > 3; // (outside their own folder on the Windows drive there may be servers and databases: those are only shown)
}

/** @param o {exe, file (its memory of changes), store (the Store build: Windows keeps its registry apart), push(channel, data), env, run (tests)} */
function createCare(o) {
  let child = null, last = null, junkBusy = null;
  let log = []; try { const v = JSON.parse(fs.readFileSync(o.file, 'utf8')); if (Array.isArray(v)) log = v; } catch {}
  const keep = () => { try { fs.writeFileSync(o.file, JSON.stringify(log.slice(0, 200))); } catch {} };
  const note = (e) => { log.unshift({ id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), ...e }); keep(); };
  const cache = { startup: [], services: [], junk: [] };

  const run = o.run || ((args, ms = 40000) => new Promise((resolve) => {
    if (!fs.existsSync(o.exe)) return resolve({ ok: false, error: 'missing' });
    execFile(o.exe, args, { windowsHide: true, timeout: ms, maxBuffer: 16 * MB, encoding: 'utf8' }, (e, out) => {
      try { resolve(JSON.parse(String(out).trim().split(/\r?\n/).pop())); } catch { resolve({ ok: false, error: e?.killed ? 'slow' : 'failed' }); }
    });
  }));

  // ---- live readings, only while the page is open ----
  function watch(on) {
    if (!on) { child?.stdin.end(); child = null; return { ok: true }; }
    if (child) return { ok: true };
    if (!fs.existsSync(o.exe)) return { ok: false, error: 'missing' };
    const c = child = spawn(o.exe, ['watch', String(process.pid)], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    let buf = ''; c.stdin.on('error', () => {}); c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      if (c !== child) return;
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } last = m; settle(m); heat(m); o.push('care', { now: slim(m), findings: found() }); }
    });
    const gone = () => { if (child === c) { child = null; o.push('care', { stopped: true }); } };
    c.on('error', gone); c.on('exit', gone);
    return { ok: true };
  }
  const bootOf = (m) => Date.now() - m.up * 1000;
  /** After the restart it asked for: what really came back. */
  function settle(m) {
    const e = log.find((x) => x.kind === 'restart'); if (!e || e.after || m.up < 120 || bootOf(m) < e.at) return;
    e.after = { hidden: hidden(m.mem), dead: m.dead, avail: m.mem.avail, at: Date.now() }; keep();
  }
  /** Restarts Windows the polite way: without /f and with no delay, so programs with unsaved work can still stop it. */
  async function restart() {
    if (!last) return { ok: false, error: 'failed' };
    note({ kind: 'restart', name: '', before: { hidden: hidden(last.mem), dead: last.dead, avail: last.mem.avail } });
    const r = await (o.restart || (() => new Promise((res) => execFile('shutdown.exe', ['/r', '/t', '0'], { windowsHide: true }, (e) => res({ ok: !e, error: e ? 'failed' : undefined })))))();
    if (!r.ok) { log.shift(); keep(); }
    return r;
  }
  // ---- where the space went ----
  let scan = null, map = null; const home = () => (o.env || process.env).USERPROFILE || os.homedir();
  function space(drive) {
    if (!/^[A-Z]:$/i.test(drive || '')) return { ok: false };
    if (scan) return { ok: true };
    if (!fs.existsSync(o.exe)) return { ok: false, error: 'missing' };
    const c = scan = spawn(o.exe, ['space', drive + '\\'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); let buf = '';
    c.stdin.on('error', () => {}); c.stdout.setEncoding('utf8');
    c.stdout.on('data', (d) => {
      buf += d; const lines = buf.split(/\r?\n/); buf = lines.pop();
      for (const l of lines) { let m; try { m = JSON.parse(l); } catch { continue; } if (m.t === 'p') o.push('care', { scan: { files: m.files, bytes: m.bytes } }); if (m.t === 'done') { map = { root: drive.toUpperCase(), at: Date.now(), tree: m.tree, shut: m.shut }; } }
    });
    const end = () => { if (scan !== c) return; scan = null; o.push('care', { scanned: !!map && map.root === drive.toUpperCase() }); };
    c.on('error', end); c.on('close', end);
    return { ok: true };
  }
  const stopSpace = () => { const c = scan; scan = null; c?.stdin.end(); return { ok: true }; };
  const node = (parts) => parts.reduce((n, x) => n?.c?.find((y) => y.n === x), map?.tree);
  const full = (parts) => [map.root, ...parts].join('\\');
  const row = (n, parts) => { const p = full(parts); return { name: n.n, size: n.s, files: n.f, changed: n.t * 1000, dir: !!n.c, more: !!n.c?.length, kind: kindOf(p, home()), bin: mayBin(p, home(), !n.c), parts }; };
  /** One folder's large contents; what is too small to list is `rest`. */
  function folder(parts) {
    const n = map && node(parts); if (!n?.c) return { none: true, busy: !!scan };
    const items = n.c.map((x) => row(x, [...parts, x.n])).sort((a, b) => b.size - a.size);
    return { root: map.root, at: map.at, parts, size: n.s, items, rest: Math.max(0, n.s - items.reduce((s, x) => s + x.size, 0)), shut: map.shut, disk: disk(map.root) };
  }
  /** The largest single files that are the person's own. */
  function largest() {
    if (!map) return { none: true, busy: !!scan }; const out = [];
    (function go(n, parts) { for (const x of n.c) x.c ? go(x, [...parts, x.n]) : out.push([x, [...parts, x.n]]); })(map.tree, []);
    return { root: map.root, items: out.map(([n, p]) => row(n, p)).filter((x) => x.kind === 'mine').sort((a, b) => b.size - a.size).slice(0, 100) };
  }
  const pathOfParts = (parts) => (Array.isArray(parts) && node(parts) ? full(parts) : '');
  async function toBin(parts) {
    const p = pathOfParts(parts), n = p && node(parts); if (!n || !parts.length || !mayBin(p, home(), !n.c)) return { ok: false, error: 'protected' };
    try { await o.trash(p); } catch { return { ok: false, error: 'used' }; }
    for (let i = parts.length - 1; i >= 0; i--) node(parts.slice(0, i)).s -= n.s;
    const up = node(parts.slice(0, -1)); up.c = up.c.filter((x) => x !== n);
    note({ kind: 'bin', name: n.n, size: n.s });
    return { ok: true, size: n.s };
  }

  // An app that keeps the processor busy, not one that did for a moment.
  const beat = new Map();
  function heat(m) {
    for (const a of m.apps) { const b = beat.get(a.k) || []; b.push(a.c); if (b.length > 8) b.shift(); beat.set(a.k, b); }
    for (const k of beat.keys()) if (!m.apps.some((a) => a.k === k)) beat.delete(k);
  }
  const hot = () => (last ? last.apps.filter((a) => !a.self).map((a) => { const b = beat.get(a.k) || []; return { key: a.k, name: a.n, part: [...a.parts].sort((x, y) => y.c - x.c)[0]?.n || '', cpu: b.length >= 6 ? Math.round(b.reduce((s, x) => s + x, 0) / b.length) : 0, sys: !!(a.sys || a.guard) }; }).filter((x) => x.cpu >= 25) : []);
  const slim = (m) => m && ({ ...m, hidden: hidden(m.mem), stuck: m.dead > 5000 ? stuck(m.mem) : 0, apps: m.apps.map((a) => ({ ...a, parts: a.parts.map(({ ids: _i, ...p }) => p) })) }); // (the page asks by name; the numbers of programs stay here)
  function found() {
    const e = log.find((x) => x.kind === 'restart' && x.after && Date.now() - x.after.at < DAY && x.before.hidden - x.after.hidden > 200 * MB);
    return [...(e ? [{ id: 'restored', size: e.before.hidden - e.after.hidden }] : []), ...findings({ now: last, ...cache, disk: disk(), hot: hot() })];
  }
  function disk(root) { try { const s = fs.statfsSync(root ? root + '\\' : process.env.SystemDrive ? process.env.SystemDrive + '\\' : '/'); return { free: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return null; } }

  // ---- lists ----
  async function startup() {
    const r = await run(['startup']); if (!r.items) return { error: r.error || 'failed', items: [] };
    const under = (dir, p) => dir && p.toLowerCase().startsWith(dir.toLowerCase());
    cache.startup = r.items.map((s) => {
      const a = (last?.apps || []).filter((x) => !x.sys && x.p && (s.path ? x.p.toLowerCase() === s.path.toLowerCase() : under(s.home, x.p)));
      return { ...s, id: `${s.kind}|${s.name}`, admin: s.kind[0] === 'M', m: a.reduce((t, x) => t + x.m, 0), running: a.length > 0 };
    }).sort((a, b) => !!a.guard - !!b.guard || b.on - a.on || b.m - a.m || a.title.localeCompare(b.title));
    return { items: cache.startup, store: !!o.store, findings: found() };
  }
  async function services() {
    const r = await run(['services']); if (!r.items) return { error: r.error || 'failed', items: [] };
    cache.services = r.items.map((s) => ({ ...s, about: about(s) })).sort((a, b) => b.run - a.run || b.m - a.m);
    return { ...r, items: cache.services, findings: found() };
  }
  const running = (exe) => !!last?.apps.some((a) => a.p.toLowerCase().endsWith('\\' + exe));
  function junk() {
    return (junkBusy ||= (async () => {
      const out = [];
      for (const p of places(o.env)) {
        const budget = { end: Date.now() + 25000 }, t = await loose(p, budget);
        const size = t.reduce((s, x) => s + x.size, 0);
        if (size > MB) out.push({ id: p.id, name: p.name, size, on: !!p.on, later: !!p.later, busy: p.busy && running(p.busy) ? p.busy : '', old: p.old || 0, more: !!budget.cut });
      }
      const bin = await run(['bin']); if (bin.items > 0) out.push({ id: 'bin', name: 'Recycle Bin', size: bin.size, items: bin.items, on: false });
      cache.junk = out;
      return { items: out, disk: disk(), findings: found() };
    })().finally(() => { junkBusy = null; }));
  }

  // ---- changes ----
  const app = (key) => last?.apps.find((a) => a.k === key && !a.sys && !a.guard && !a.self);
  const idsOf = (key, part) => (app(key)?.parts || []).filter((p) => !part || p.n === part).flatMap((p) => p.ids || []);
  async function program(what, key, part) {
    const ids = idsOf(String(key), part && String(part)); if (!ids.length) return { ok: false, error: 'gone' };
    if (what === 'close') return run(['close', ...ids.slice(0, 400)]);
    if (what === 'gentle' || what === 'normal') return run(['gentle', what === 'gentle' ? '1' : '0', ...ids.slice(0, 400)]);
    return { ok: false };
  }
  async function setStartup(id, on, quiet) {
    const s = cache.startup.find((x) => x.id === id) || (await startup(), cache.startup.find((x) => x.id === id));
    if (!s) return { ok: false, error: 'gone' };
    if (s.guard === 1 && !on) return { ok: false, error: 'protected' };
    if (o.store) return { ok: false, error: 'windows' }; // the page opens Windows' own list instead
    const args = ['set', s.kind, on ? '1' : '0', s.name], r = await run(s.admin ? ['elevate', ...args] : args, 120000);
    if (r.ok) { s.on = !!on; if (!quiet) note({ kind: 'startup', key: id, name: s.title, from: !on, to: !!on }); }
    return r;
  }
  async function setService(name, to, quiet) {
    if (!['manual', 'auto', 'delayed'].includes(to)) return { ok: false };
    const s = cache.services.find((x) => x.name === name) || (quiet ? { name, title: name, start: '' } : null); if (!s) return { ok: false, error: 'gone' };
    if (to === 'manual' && s.needs) return { ok: false, error: 'needed', by: s.needs };
    const r = await run(['elevate', 'service', name, to], 120000);
    if (r.ok) { if (!quiet) note({ kind: 'service', key: name, name: s.title, from: s.start, to }); s.start = to; s.run = to !== 'manual'; if (!s.run) s.m = 0; }
    return r;
  }
  async function undo(id) {
    const e = log.find((x) => x.id === id); if (!e || e.undone) return { ok: false, error: 'gone' };
    const r = e.kind === 'startup' ? await setStartup(e.key, e.from, true) : e.kind === 'service' ? await setService(e.key, e.from, true) : { ok: false };
    if (r.ok) { e.undone = Date.now(); keep(); }
    return r;
  }
  async function clean(ids) {
    let freed = 0, kept = 0; const skipped = [];
    for (const p of places(o.env)) {
      if (!ids.includes(p.id)) continue;
      if (p.busy && running(p.busy)) { skipped.push(p.id); continue; }
      const r = await clear(p); freed += r.freed; kept += r.kept;
    }
    if (ids.includes('bin')) { const b = await run(['bin']); const r = await run(['emptybin'], 120000); if (r.ok) freed += b.size || 0; else skipped.push('bin'); }
    if (freed) note({ kind: 'clean', name: '', size: freed });
    return { ok: true, freed, kept, skipped };
  }

  return {
    watch, startup, services, junk, program, setStartup, setService, undo, clean, restart, space, stopSpace, folder, largest, toBin, pathOfParts,
    drives: () => 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((d) => ({ root: d + ':', ...disk(d + ':') })).filter((d) => d.total),
    trim: () => run(['trim']), search: () => run(['elevate', 'search'], 120000),
    state: () => ({ now: slim(last), findings: found(), log, disk: disk(), store: !!o.store }), log: () => log,
    /** The program behind something shown on the page, for its picture. */
    pathOf: (id) => id.startsWith('svc|') ? cache.services.find((s) => 'svc|' + s.name === id)?.path : cache.startup.find((s) => s.id === id)?.path || last?.apps.find((a) => a.k === id)?.p || '',
    stop: () => { stopSpace(); watch(false); }, _seen: (m) => { last = m; settle(m); },
  };
}

module.exports = { createCare, findings, hidden, stuck, places, loose, clear, weigh, about, kindOf, mayBin };
