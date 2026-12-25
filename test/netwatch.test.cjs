// The network changes while DropWave runs (Public -> Private, a firewall yes, another Wi-Fi): searching and
// receiving go on without a restart, and what is being sent is not broken.
//   node test/netwatch.test.cjs
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), http = require('node:http'), crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { NetWatch, windowsSays } = require('../electron/netwatch.cjs');
const { Engine } = require('../electron/engine.cjs'), { WebShare } = require('../electron/webshare.cjs'), { TvFinder } = require('../electron/ghar.cjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await wait(50)) if (await f()) return true; return false; };

(async () => {
  // ---- when to open again ----
  let says = 'Public', addr = 'Wi-Fi=192.168.1.5', bad = true, asked = 0; const did = [], told = [];
  const w = new NetWatch({ tick: 30, startFor: 200, addresses: () => addr, says: async () => { asked++; return says; }, trouble: () => bad, reopen: async (why) => { did.push(why); }, changed: () => told.push(1) });
  await w.start(); await wait(150); assert.deepEqual(did, [], 'nothing changed: nothing opened again');
  says = 'Private'; await wait(120); assert.deepEqual(did, ['windows']); assert.equal(told.length, 1, 'and the page is told');
  says = ''; await wait(100); says = 'Private'; await wait(100); assert.deepEqual(did, ['windows'], 'no answer from Windows is not a change');
  addr = ''; await wait(100); assert.deepEqual(did, ['windows'], 'the Wi-Fi went away: wait for the next');
  addr = 'Wi-Fi=10.0.0.7'; await wait(100); assert.deepEqual(did, ['windows', 'address']);
  addr = 'Local Area Connection* 2=192.168.137.1 Wi-Fi=10.0.0.7'; await wait(100); addr = 'Wi-Fi=10.0.0.7'; await wait(100); assert.deepEqual(did, ['windows', 'address', 'address'], 'a hotspot that goes off is no reason'); did.pop();
  bad = false; await wait(100); const n = asked; await wait(200); assert.equal(asked, n, 'all is well: Windows is not asked any more'); w.stop();
  console.log('ok  opens again when Windows or the address changes, and only then');
  if (process.platform === 'win32') { const a = await windowsSays(process.execPath); assert.ok(a.length > 20); assert.equal(await windowsSays(process.execPath), a, 'the same answer twice'); console.log('ok  Windows answers, without an administrator'); }

  // ---- two PCs; one goes deaf, as sockets from before the change do ----
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dwnet-')), big = path.join(root, 'big.bin'); fs.writeFileSync(big, crypto.randomBytes(150e6));
  const A = new Engine({ id: 'A', name: 'PC-A', saveDir: path.join(root, 'a'), port: 48201, discoveryPort: 48300 });
  const B = new Engine({ id: 'B', name: 'PC-B', saveDir: path.join(root, 'b'), port: 48202, discoveryPort: 48300, decide: async () => true });
  await A.start(); A.udp.removeAllListeners('message'); await B.start(); await wait(2600);
  assert.ok(!A.peerList().length, 'deaf: A finds nobody');
  await A.reopen(); assert.ok(await until(() => A.peerList().some((p) => p.id === 'B'), 4000), 'after opening again A finds B');
  console.log('ok  the other PC is found without a restart');

  const peer = A.peerList()[0]; const ended = new Promise((r) => A.on('transfer', (t) => { if (['completed', 'failed', 'cancelled'].includes(t.status)) r(t); }));
  let moving = false; A.on('transfer', (t) => { if ((t.sent ?? t.done ?? t.bytes ?? 0) > 0 || t.status === 'active') moving = true; });
  await A.sendPaths(peer, [big]); await until(() => moving && B.socks.size > 0, 5000);
  assert.ok(B.socks.size > 0, 'a file is on its way'); await Promise.all([A.reopen(), B.reopen()]);
  const t = await ended; assert.equal(t.status, 'completed', t.error); assert.ok(B.server.listening);
  const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex'); assert.equal(sha(path.join(root, 'b', 'big.bin')), sha(big));
  assert.equal((await A.probe('127.0.0.1', 48202)).name, 'PC-B'); await A.stop(); await B.stop();
  console.log('ok  a file on its way arrives whole, and new ones are taken');

  // ---- the phone's door ----
  const web = new WebShare({ me: () => ({ id: 'PC', name: 'PC' }), saveDir: () => root, pin: () => '123456', webRoot: path.join(__dirname, '..', 'electron', 'web'), port: 48210 });
  await web.start(); const login = await (await fetch('http://127.0.0.1:48210/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pin":"123456"}' })).json();
  let ended2 = false; const live = await new Promise((r) => http.get({ host: '127.0.0.1', port: 48210, path: '/api/events', headers: { 'X-DropWave-Key': login.key }, agent: false }, r)); live.on('data', () => {}); live.on('close', () => { ended2 = true; });
  assert.equal(live.statusCode, 200); for (let i = 0; i < 3; i++) await web.reopen(); await wait(200);
  assert.ok(!ended2, 'the phone stays connected'); assert.equal((await fetch('http://127.0.0.1:48210/api/hello')).status, 200); live.destroy(); await web.stop();
  await assert.rejects(fetch('http://127.0.0.1:48210/api/hello'), undefined, 'and it still closes');
  console.log('ok  a connected phone stays connected, and others can join');

  const f = new TvFinder(); f.ask = () => {}; f.reopen(); assert.equal(f.socks.length, 0, 'off stays off'); f.start(); const old = [...f.socks]; f.reopen(); assert.ok(f.socks.length && !f.socks.some((s) => old.includes(s))); f.stop();
  console.log('ok  TVs are searched with new sockets');
  fs.rmSync(root, { recursive: true, force: true }); console.log('\nAll network change tests passed'); process.exit(0);
})().catch((e) => { console.error('FAILED', e); process.exit(1); });
