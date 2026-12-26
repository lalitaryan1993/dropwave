// PC Care: what it finds, what it clears, what it refuses, and the way back. Real helper (build/care), but only
// programs, files and one start-up entry made here are touched. Nothing asks for administrator rights.
//   node test/care.test.cjs
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawn, execFileSync, execFile } = require('node:child_process');
const assert = require('node:assert/strict');
if (process.platform !== 'win32') { console.log('skipped: Windows only'); process.exit(0); }
const ROOT = path.join(__dirname, '..'), exe = path.join(ROOT, 'build', 'care', 'DropWaveCare.exe');
const { createCare, findings, stuck, loose, clear, places, about, kindOf, mayBin } = require(path.join(ROOT, 'electron', 'care.cjs'));
if (!fs.existsSync(exe)) execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-care.cjs')], { stdio: 'inherit' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dwcare-')), kids = [], RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run', NAME = 'DropWave Care Test';
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), G = 1073741824, M = 1048576;
const until = async (what, fn, ms = 30000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(200)) { const v = await fn(); if (v) return v; } throw new Error('waited too long for: ' + what); };
const helper = (...a) => new Promise((res) => execFile(exe, a, { env: { ...process.env, DWCARE_TEST: '1' }, encoding: 'utf8', windowsHide: true, timeout: 60000 }, (_e, out) => res(JSON.parse(out.trim().split(/\r?\n/).pop() || '{}'))));
const old = (p, days = 9) => { const t = new Date(Date.now() - days * 864e5); fs.utimesSync(p, t, t); };
const file = (p, n = 1000) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, Buffer.alloc(n)); return p; };

(async () => {
  // ---- what it makes of the readings ----
  const app = (n, m, more) => ({ k: n, n, p: `C:\\x\\${n}.exe`, m, r: 0, c: 0, x: 1, parts: [{ n, m, copies: 1, ids: ['1:1'] }], ...more });
  const mem = { total: 16 * G, avail: 0.7 * G, commit: 45 * G, limit: 52 * G, apps: 1.5 * G, windows: 0.5 * G, squeezed: 1.6 * G };
  const now = { t: 's', cpu: 5, mem, count: 600, dead: 196000, up: 9e4, holders: [{ n: 'av.exe', by: 'AV Ltd', x: 393000 }, { n: 'other.exe', by: 'Other', x: 26000 }], search: [260, G], apps: [
    app('Big', G, {}), app('Seen', 2 * G, { w: 1 }), app('Guard', G, { guard: 1 }), app('Windows', G, { sys: 1 }), app('Me', G, { self: 1 }), app('worker', 160 * M, { orphan: 1 }),
    app('Host', 3 * G, { w: 1, x: 9, parts: [{ n: 'Host', m: G, copies: 1 }, { n: 'plug', m: 600 * M, copies: 2 }] })] };
  let f = findings({ now, startup: [], services: [], junk: [] });
  assert.deepEqual(f.map((x) => x.id), ['dead', 'search', 'back:Big', 'twice:Host', 'left:worker']); // never antivirus, Windows, this app, or what is open
  assert.deepEqual(f[0].who.map((w) => w.name), ['av.exe']); assert.equal(f[0].size, stuck(mem)); assert.ok(f[0].size > 6 * G && f[0].size < 7 * G); // not all of the hidden part: Windows needs some of it itself
  assert.equal(f[3].size, 300 * M);
  assert.deepEqual(findings({ now: { ...now, dead: 300, search: [2, M], apps: [], mem: { ...mem, commit: 9 * G } } }), []); // a healthy PC: nothing to say
  assert.deepEqual([about({ name: 'postgresql-x64-18', title: '', by: '' }), about({ name: 'hpqcaslwmiex', title: '', by: '' }), about({ name: 'x', title: 'Graph Paper', by: '' })], ['db', 'printer', '']);
  assert.equal(findings({ now: { ...now, dead: 0, search: [1, M], apps: [] }, hot: [{ key: 'x', name: 'X', cpu: 40 }] })[0].id, 'hot:x');
  const H = 'C:\\Users\\Me', K = (p) => kindOf(p, H), B = (p, isFile) => mayBin(p, H, isFile);
  assert.deepEqual(['C:\\pagefile.sys', 'C:\\Windows\\Temp', 'C:\\Program Files\\X', H + '\\AppData\\Local\\X', H + '\\code\\a\\node_modules', H + '\\Downloads\\film.mkv', 'C:\\$Recycle.Bin'].map(K), ['swap', 'win', 'app', 'data', 'again', 'mine', 'bin']);
  for (const p of ['C:\\Users', H, H + '\\Documents', H + '\\AppData\\Local\\X', H + '\\.ssh\\id', H + '\\OneDrive\\a\\b', 'C:\\Windows\\System32', 'C:\\Program Files\\X', 'C:\\xampp\\mysql\\data', 'C:\\Users\\Other\\a.mkv', H + '\\Downloads\\..\\AppData\\x']) assert.equal(B(p, false), false, p);
  assert.ok(B(H + '\\Downloads\\film.mkv', true) && B(H + '\\Downloads\\old', false) && B('D:\\films\\a.mkv', true)); assert.equal(B('D:', false), false);
  console.log('ok  findings');

  // ---- clearing: old things only, never through a link ----
  const T = path.join(tmp, 'Temp'), mine = path.join(tmp, 'mine'); file(path.join(mine, 'keep.txt'));
  old(file(path.join(T, 'old.log'))); file(path.join(T, 'new.log'));
  const mixed = file(path.join(T, 'mixed', 'a', 'old.bin')); old(mixed); file(path.join(T, 'mixed', 'a', 'fresh.bin')); old(path.join(T, 'mixed', 'a')); old(path.join(T, 'mixed'));
  old(file(path.join(T, 'gone', 'b', 'old.bin'), 5000)); fs.symlinkSync(mine, path.join(T, 'gone', 'link'), 'junction'); fs.symlinkSync(mine, path.join(T, 'link'), 'junction');
  // (a file's own creation time counts as use, so these are made to look old by moving the clock on)
  const later = Date.now() + 4 * 864e5, place = { dirs: [T], old: 3 };
  assert.deepEqual((await loose(place, { end: Date.now() + 5000 })).map((x) => path.basename(x.path)), []); // made just now
  assert.ok((await loose(place, { end: Date.now() + 5000 }, later)).every((x) => path.basename(x.path) !== 'link'));
  assert.ok(!(await loose(place, { end: Date.now() - 1 }, later)).some((x) => /mixed|gone/.test(x.path))); // out of time: what wasn't looked at stays
  const r = await clear({ dirs: [T] }); assert.ok(r.freed >= 8000, JSON.stringify(r));
  assert.ok(fs.existsSync(path.join(mine, 'keep.txt')), 'followed a link'); assert.deepEqual(fs.readdirSync(T), ['link']);
  const prof = path.join(tmp, 'Google', 'Chrome', 'User Data', 'Default');
  for (const x of ['Cache/Cache_Data/f_1', 'Code Cache/js/1', 'Login Data', 'History', 'Network/Cookies', 'Local Storage/leveldb/1', 'Extensions/a/1']) file(path.join(prof, x));
  const chrome = places({ LOCALAPPDATA: tmp, USERPROFILE: tmp, TEMP: T }).find((p) => p.id === 'chrome'); await clear(chrome);
  for (const x of ['Login Data', 'History', 'Network/Cookies', 'Local Storage/leveldb/1', 'Extensions/a/1']) assert.ok(fs.existsSync(path.join(prof, x)), x);
  assert.deepEqual([fs.readdirSync(path.join(prof, 'Cache')), fs.readdirSync(path.join(prof, 'Code Cache'))], [[], []]);
  console.log('ok  clearing leaves new files, links, passwords, history and cookies alone');

  // ---- switches and the way back, with a stand-in for the helper ----
  const calls = []; let yes = true;
  const care = createCare({ file: path.join(tmp, 'care.json'), push() {}, run: async (a) => {
    calls.push(a.join(' '));
    if (a[0] === 'startup') return { items: [{ kind: 'Run', name: 'A', title: 'A', path: 'C:\\x\\Big.exe', on: true }, { kind: 'MRun', name: 'AV', title: 'AV', path: '', on: true, guard: 1 }, { kind: 'MRun', name: 'B', title: 'B', path: '', on: true }] };
    if (a[0] === 'services') return { items: [{ name: 'db', title: 'Db', by: '', path: '', run: true, start: 'delayed', m: 5, needs: '' }, { name: 'base', title: 'Base', by: '', path: '', run: true, start: 'auto', m: 5, needs: 'Db' }] };
    return yes ? { ok: true } : { ok: false, error: 'no' };
  } });
  care._seen(now);
  assert.equal((await care.startup()).items.find((s) => s.name === 'A').m, G); await care.services();
  assert.equal((await care.setStartup('MRun|AV', false)).error, 'protected');
  assert.equal((await care.setService('base', 'manual')).error, 'needed');
  assert.equal((await care.setService('db', 'disabled')).ok, false);
  yes = false; assert.equal((await care.setStartup('MRun|B', false)).error, 'no'); assert.equal(care.log().length, 0); yes = true;
  await care.setStartup('MRun|B', false); assert.equal(calls.at(-1), 'elevate set MRun 0 B');
  await care.setStartup('Run|A', false); assert.equal(calls.at(-1), 'set Run 0 A');
  await care.setService('db', 'manual'); assert.equal(calls.at(-1), 'elevate service db manual');
  assert.ok((await care.undo(care.log()[0].id)).ok); assert.equal(calls.at(-1), 'elevate service db delayed'); // back to what it was, not just "on"
  assert.equal((await care.undo(care.log()[0].id)).ok, false); // once
  await care.undo(care.log()[1].id); assert.equal(calls.at(-1), 'set Run 1 A');
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'care.json'), 'utf8')).length, 3);
  for (const k of ['Guard', 'Windows', 'Me', 'nobody']) assert.equal((await care.program('close', k)).error, 'gone', k);
  await care.program('close', 'Big'); assert.equal(calls.at(-1), 'close 1:1');
  assert.ok(!JSON.stringify(care.state().now).includes('ids'));
  console.log('ok  switches, refusals, undo');

  // the restart (a stand-in: this PC isn't restarted), and what came back after it
  let asked = 0; const file2 = path.join(tmp, 'care2.json'), again = (ok) => createCare({ file: file2, push() {}, run: async () => ({}), restart: async () => { asked++; return { ok }; } });
  const no = again(false); no._seen(now); assert.equal((await no.restart()).ok, false); assert.equal(no.log().length, 0);
  const a1 = again(true); a1._seen(now); assert.ok((await a1.restart()).ok); assert.equal(asked, 2); a1._seen({ ...now, up: now.up + 5 }); assert.equal(a1.log()[0].after, undefined); // still the same run of Windows
  const a2 = again(true), e = a2.log()[0]; e.at -= 6e5; a2._seen({ ...now, up: 300, dead: 40, mem: { ...mem, avail: 9.7 * G } });
  assert.equal(a2.state().findings[0].id, 'restored'); assert.equal(Math.round(a2.state().findings[0].size / G), 9); assert.ok(!a2.state().findings.some((x) => x.id === 'dead'));
  console.log('ok  restart, and what it gave back');

  // ---- where the space went: real sizes, links not counted twice ----
  const S = path.join(tmp, 'space'); fs.mkdirSync(path.join(S, 'a', 'b'), { recursive: true }); const big = (p, n) => { const h = fs.openSync(p, 'w'); fs.writeSync(h, Buffer.alloc(n)); fs.closeSync(h); };
  big(path.join(S, 'a', 'b', 'film.bin'), 60 * M); big(path.join(S, 'a', 'small.bin'), 3 * M); big(path.join(S, 'top.bin'), 55 * M); fs.symlinkSync(path.join(S, 'a'), path.join(S, 'link'), 'junction');
  const tree = await new Promise((res) => { const p = spawn(exe, ['space', S], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); let t = ''; p.stdout.on('data', (d) => { t += d; }); p.on('close', () => res(JSON.parse(t.trim().split(/\r?\n/).pop()).tree)); });
  assert.deepEqual([tree.s, tree.f, tree.c.map((c) => [c.n, c.s])], [118 * M, 3, [['a', 63 * M], ['top.bin', 55 * M]]]); assert.deepEqual(tree.c[0].c[0].c.map((c) => c.n), ['film.bin']);
  console.log('ok  space');

  // ---- the real helper ----
  const js = path.join(tmp, 'dw-care-dummy.js'); fs.writeFileSync(js, 'setInterval(() => {}, 1e6)');
  const kid = spawn(process.execPath, [js, '--token=SECRET123'], { stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }); kids.push(kid);
  let state = null, raw = ''; const w = spawn(exe, ['watch', '0'], { env: { ...process.env, DWCARE_TEST: '1' }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true }); kids.push(w);
  w.stdout.setEncoding('utf8'); let buf = ''; w.stdout.on('data', (d) => { buf += d; const l = buf.split(/\r?\n/); buf = l.pop(); if (l.length) { raw = l.at(-1); state = JSON.parse(raw); } });
  const id = await until('the dummy', () => state?.apps.flatMap((a) => a.parts).flatMap((p) => p.ids || []).find((i) => i.startsWith(kid.pid + ':')));
  assert.ok(!raw.includes('SECRET123'), 'a command line got out');
  const gpu = await until('graphics', () => state.gpu != null && state, 40000).catch(() => null); if (gpu) assert.ok(gpu.gpu >= 0 && gpu.gpu <= 100 && gpu.apps.every((a) => a.g <= 100)); else console.log('    (no graphics counters here)');
  const m = state.mem; assert.ok(m.total > G && m.avail > 0 && m.avail < m.total && m.commit < m.limit && m.apps + m.windows < m.total);
  assert.ok(state.apps.find((a) => a.k === 'windows')?.sys); assert.ok(!state.apps.some((a) => !a.sys && !a.p && !a.k.startsWith('run:')), 'a program without a path must count as Windows');
  assert.equal(state.apps.find((a) => /^(dwm|csrss|winlogon|lsass)/i.test(a.n)), undefined);
  assert.ok(state.apps.filter((a) => a.sys || a.guard).every((a) => a.parts.every((p) => !p.ids)));
  const sys = execFileSync('powershell', ['-NoProfile', '-Command', "$p=(Get-Process explorer)[0]; \"$($p.Id):$($p.StartTime.ToFileTimeUtc())\""], { encoding: 'utf8' }).trim();
  assert.equal((await helper('close', sys)).error, 'gone'); // Windows' own: refused by the helper itself
  assert.equal((await helper('close', `${kid.pid}:12345`)).error, 'gone'); // the number now belongs to another program
  assert.equal(kid.exitCode, null);
  assert.equal((await helper('gentle', '1', id)).ok, true);
  const end = await helper('close', id); assert.deepEqual([end.ok, end.closed], [true, 1]); await until('it to close', () => kid.exitCode !== null || kid.signalCode !== null, 5000);
  w.stdin.end(); await until('the readings to stop with the page', () => w.exitCode !== null, 9000);
  console.log('ok  live readings, close, gentle');

  execFileSync('reg', ['add', RUN, '/v', NAME, '/d', `"${process.execPath}"`, '/f'], { stdio: 'ignore' });
  const mineOn = async () => (await helper('startup')).items.find((s) => s.name === NAME)?.on;
  assert.equal(await mineOn(), true); assert.equal((await helper('set', 'Run', '0', NAME)).ok, true); assert.equal(await mineOn(), false);
  assert.equal((await helper('set', 'Run', '1', NAME)).ok, true); assert.equal(await mineOn(), true);
  assert.equal((await helper('set', 'Run', '0', 'not there')).error, 'gone'); assert.equal((await helper('set', 'MRun', '0', 'x')).error, 'admin');
  const sv = await helper('services'); assert.ok(Array.isArray(sv.items)); assert.ok(!sv.items.some((s) => /quick heal|defender|\\windows\\/i.test(s.title + s.path)));
  console.log('ok  start-up entry off and on, services listed');
  console.log('\nPC Care passed');
})().then(() => 0, (e) => { console.error('FAILED', e); return 1; }).then((code) => {
  for (const k of kids) try { k.kill(); } catch {}
  for (const k of [RUN, 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\StartupApproved\\Run']) try { execFileSync('reg', ['delete', k, '/v', NAME, '/f'], { stdio: 'ignore' }); } catch {}
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); process.exit(code);
});
