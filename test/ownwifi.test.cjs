// The PC's own Wi-Fi: starting, stopping and failing (with a fake helper, no radio needed), and the app's
// login over it with the Wi-Fi password instead of the PIN.
//   node test/ownwifi.test.cjs --real   also turns on this PC's real Wi-Fi for a few seconds
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { createOwnWifi, newWifi } = require('../electron/ownwifi.cjs');
const { WebShare } = require('../electron/webshare.cjs');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dropwave-wifi-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ok = (t) => console.log('ok  ' + t);

// A stand-in for DropWaveWifi.exe: node runs the "name" as a script, so the name is the script's path.
const fake = (body) => { const f = path.join(dir, `f${Math.random().toString(36).slice(2)}.js`); fs.writeFileSync(f, `process.stdin.resume(); process.stdin.on('end', () => process.exit(0));\n${body}`); return f; };
const make = (script, exe = process.execPath) => { const seen = []; const w = createOwnWifi({ exe, wifi: () => ({ ssid: script, pass: 'abcdefgh23' }), clients: () => 0, onChange: (s) => seen.push(s) }); return { w, seen }; };

(async () => {
  for (let i = 0; i < 50; i++) { const n = newWifi(); assert.match(n.ssid, /^DropWave-\d{4}$/); assert.match(n.pass, /^[a-hjkmnp-z2-9]{10}$/); }
  const busy = Object.values(os.networkInterfaces()).flat().some((a) => a.address.startsWith('192.168.137.'));
  if (!busy) {
    const a = make(fake(`console.log('started 192.168.137.1'); setTimeout(() => console.log('joined 1'), 150); setTimeout(() => console.log('left 0'), 400);`));
    const [s1, s2] = await Promise.all([a.w.start(), a.w.start()]);
    assert.ok(s1.on && s2.on && s1.ip === '192.168.137.1');
    await wait(280); assert.equal(a.w.state().joined, 1);
    await wait(300); assert.equal(a.w.state().joined, 0);
    a.w.stop(); assert.equal(a.w.state().on, false); ok('starts once, counts phones, stops');

    const b = make(fake(`console.log('error RadioNotAvailable');`)); const sb = await b.w.start();
    assert.equal(sb.on, false); assert.match(sb.error, /Turn on Wi-Fi/); ok('Wi-Fi switched off: says so');
    const c = make(fake(`console.log('started 192.168.137.1'); setTimeout(() => process.exit(1), 200);`));
    assert.ok((await c.w.start()).on); await wait(700); assert.equal(c.w.state().on, false); assert.ok(c.w.state().error); ok('helper gone: shown as off, with a reason');
  }
  {
    // The Mobile hotspot is on: start() says so; replace() turns it off and goes on. Busy all the way, so that
    // Print shop and Event photos leave the hotspot alone meanwhile.
    const real = os.networkInterfaces; let sharing = true;
    os.networkInterfaces = () => (sharing ? { h: [{ family: 'IPv4', address: '192.168.137.1' }] } : {});
    const r = make(fake(`console.log('started 192.168.137.1');`));
    const s1 = await r.w.start(); assert.equal(s1.on, false); assert.equal(s1.sharing, true);
    r.seen.length = 0;
    const going = r.w.replace(async () => { setTimeout(() => { sharing = false; }, 400); });
    assert.equal(r.w.state().busy, true);
    const s2 = await going; assert.ok(s2.on && !s2.sharing); assert.ok(r.seen.slice(0, -1).every((x) => x.busy));
    r.w.stop(); sharing = true;
    const s3 = await make(fake('')).w.replace(async () => { throw new Error('no'); }); assert.equal(s3.sharing, true); assert.equal(s3.busy, false);
    os.networkInterfaces = real; ok('Mobile hotspot on: says so, turns it off when asked, and says so again if it stays on');
  }
  const d = make('x', path.join(dir, 'none.exe')); assert.match((await d.w.start()).error, /missing/i); ok('helper missing: says so');

  // Login with the Wi-Fi password: only over that Wi-Fi's own address, and guessing is limited.
  let own = { ip: '127.0.0.1', pass: 'abcdefgh23' };
  const web = new WebShare({ me: () => ({ id: 'pc', name: 'PC' }), saveDir: () => dir, pin: () => '123456', webRoot: path.join(__dirname, '..', 'electron', 'web'), port: 48917, decide: async () => ({ accept: true }), ownWifi: () => own });
  await web.start();
  const login = (body) => fetch('http://127.0.0.1:48917/api/login', { method: 'POST', body: JSON.stringify(body) });
  assert.ok((await (await login({ wifi: 'abcdefgh23' })).json()).key); ok('right Wi-Fi password: connected without a PIN');
  own = { ip: '192.168.137.1', pass: 'abcdefgh23' }; assert.equal((await login({ wifi: 'abcdefgh23' })).status, 401); ok('the same password over another network: refused');
  own = { ip: '', pass: '' }; assert.equal((await login({ wifi: '' })).status, 401); ok('empty password with the Wi-Fi off: refused');
  for (let i = 0; i < 3; i++) await login({ wifi: 'wrong' });
  assert.equal((await login({ wifi: 'wrong' })).status, 429); ok('guessing is stopped');
  await web.stop();

  if (process.argv.includes('--real')) {
    const w = createOwnWifi({ exe: path.join(__dirname, '..', 'build', 'ownwifi', 'DropWaveWifi.exe'), wifi: newWifi, clients: () => 0, onChange: () => {} });
    const t = Date.now(), s = await w.start(); assert.ok(s.on, s.error); ok(`real Wi-Fi ${s.ssid} on ${s.ip} in ${Date.now() - t} ms`);
    w.stop(); await wait(2500); assert.ok(!Object.values(os.networkInterfaces()).flat().some((a) => a.address === s.ip)); ok('and off again');
  }
  console.log('\nAll own Wi-Fi checks passed'); await wait(500); process.exit(0); // fetch's sockets close first, or Node trips over them on Windows
})().catch((e) => { console.error(e); process.exit(1); });
