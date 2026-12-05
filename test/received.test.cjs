// Tests for electron/received.cjs: the "Received files" list and what dwfile:// may serve.
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listReceived, isReceived, serveFile, fileUrl } = require('../electron/received.cjs');

let failed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-recv-'));
const trip = path.join(dir, 'Trip');
fs.mkdirSync(path.join(trip, 'day 2'), { recursive: true });
fs.writeFileSync(path.join(trip, 'a.png'), 'A');
fs.writeFileSync(path.join(trip, 'day 2', 'b.jpg'), 'BB');
fs.writeFileSync(path.join(trip, 'half.bin.dwpart'), 'x');
const note = path.join(dir, 'note.txt');
fs.writeFileSync(note, '0123456789');
const secret = path.join(dir, 'secret.txt');
fs.writeFileSync(secret, 'not received');

const history = [
  { id: 't1', direction: 'in', status: 'completed', from: { name: 'Pixel 8' }, finishedAt: 2000, savedTo: [trip] },
  { id: 't2', direction: 'in', status: 'completed', from: { name: 'iPhone' }, finishedAt: 1000, savedTo: [note, path.join(dir, 'gone.txt')] },
  { id: 't3', direction: 'in', status: 'failed', savedTo: [secret] },
  { id: 't4', direction: 'out', status: 'completed', savedTo: [secret] },
];

test('lists received files, newest transfer first, folders walked, partials skipped', () => {
  const l = listReceived(history);
  assert.deepStrictEqual(l.map((f) => f.rel), ['Trip/a.png', 'Trip/day 2/b.jpg', 'note.txt']);
  assert.strictEqual(l[0].from, 'Pixel 8');
  assert.strictEqual(l[2].size, 10);
  assert.strictEqual(l[2].tid, 't2');
});

test('only completed incoming paths are allowed', () => {
  assert.ok(isReceived(history, path.join(trip, 'day 2', 'b.jpg')));
  assert.ok(isReceived(history, note));
  assert.ok(!isReceived(history, secret));
  assert.ok(!isReceived(history, dir));
  assert.ok(!isReceived(history, trip + '-other' + path.sep + 'x'));
  assert.ok(!isReceived(history, path.join(trip, '..', 'secret.txt')));
});

test('fileUrl round-trips the path', () => {
  const u = new URL(fileUrl(path.join(trip, 'day 2', 'b.jpg')));
  assert.strictEqual(decodeURIComponent(u.pathname.slice(1)), path.join(trip, 'day 2', 'b.jpg'));
});

const req = (range) => ({ method: 'GET', headers: new Headers(range ? { range } : {}) });

test('serves a whole file', async () => {
  const r = serveFile(note, req());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.strictEqual(await r.text(), '0123456789');
});

test('serves byte ranges (video seeking)', async () => {
  let r = serveFile(note, req('bytes=2-5'));
  assert.strictEqual(r.status, 206);
  assert.strictEqual(r.headers.get('content-range'), 'bytes 2-5/10');
  assert.strictEqual(await r.text(), '2345');
  r = serveFile(note, req('bytes=7-'));
  assert.strictEqual(await r.text(), '789');
  r = serveFile(note, req('bytes=-3'));
  assert.strictEqual(await r.text(), '789');
  r = serveFile(note, req('bytes=20-'));
  assert.strictEqual(r.status, 416);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); console.log('  ok  ' + name); }
    catch (e) { failed++; console.log('FAIL  ' + name + '\n      ' + (e && e.message)); }
  }
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `\n${failed} received test(s) failed` : '\nreceived: all tests passed');
  process.exit(failed ? 1 : 0);
})();
