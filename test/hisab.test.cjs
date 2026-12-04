// Roz ka hisab: the daily register (milk, maid, newspaper, water) and its monthly bill.
const assert = require('node:assert/strict');
const H = require('../electron/web/hisab.js');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const at = (day) => new Date(day + 'T10:00:00').getTime();
const ids = () => { let n = 0; return () => `id${++n}`; };

function home(todayDay = '2026-11-20') {
  const nid = ids();
  const now = at(todayDay);
  let h = H.empty();
  const add = (service) => { const r = H.applyOp(h, { op: 'addService', service }, 'Mummy', now, nid); assert.ok(r.changed, r.error); h = r.h; };
  add({ name: 'Doodh', icon: 'milk', kind: 'daily', unit: 'L', usual: 1, step: 0.5, rate: 64, person: 'Ramesh doodhwala', start: '2026-11-01' });
  add({ name: 'Kaamwali', icon: 'maid', kind: 'monthly', rate: 3000, freeLeaves: 2, start: '2026-11-01', days: [1, 2, 3, 4, 5, 6] });
  add({ name: 'Akhbaar', icon: 'paper', kind: 'daily', unit: 'paper', rate: 7, start: '2026-11-01' });
  return { get h() { return h; }, set h(v) { h = v; }, now, nid, op: (o, t = now) => { const r = H.applyOp(h, o, 'Mummy', t, nid); assert.ok(!r.error, r.error); h = r.h; return r; } };
}

test('rupees are written the Indian way', () => {
  assert.equal(H.rupees(64), '₹64');
  assert.equal(H.rupees(1920), '₹1,920');
  assert.equal(H.rupees(123456.5), '₹1,23,456.50');
  assert.equal(H.rupees(10000000), '₹1,00,00,000');
  assert.equal(H.rupees(-250), '−₹250');
  assert.equal(H.unitText({ unit: 'L' }, 1.5, 'en'), '1.5 L');
  assert.equal(H.unitText({ unit: 'can' }, 2, 'en'), '2 cans');
  assert.equal(H.unitText({ unit: 'can' }, 2, 'hi'), '2 कैन');
});

test('milk: the usual litre every day until today, days that differ are marked', () => {
  const x = home();
  let b = H.bill(x.h, 'id1', '2026-11', x.now);
  assert.deepEqual([b.qty, b.came, b.amount], [20, 20, 1280], '20 days so far × 1 L × ₹64');
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-03', qty: 0 });
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-08', qty: 2 });
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-09', qty: 1.5 });
  b = H.bill(x.h, 'id1', '2026-11', x.now);
  assert.deepEqual([b.qty, b.came, b.missed, b.extra, b.amount], [20.5, 19, 1, 2, 1312]);
  // Marking the usual again clears the mark instead of keeping it.
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-08', qty: 1 });
  assert.equal(x.h.marks['2026-11-08'], undefined);
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-03', qty: null });
  assert.equal(H.bill(x.h, 'id1', '2026-11', x.now).qty, 20.5);
});

test('a day that hasn’t come yet can’t be marked, and doesn’t count', () => {
  const x = home();
  assert.match(H.applyOp(x.h, { op: 'mark', sid: 'id1', day: '2026-11-21', qty: 2 }, '', x.now).error, /hasn’t come/);
  const d = H.dayInfo(x.h, x.h.services[0], '2026-11-25', x.now);
  assert.deepEqual([d.future, d.qty], [true, 0]);
  // The whole month once it's over.
  assert.equal(H.bill(x.h, 'id1', '2026-11', at('2026-12-02')).qty, 30);
});

test('maid: leaves above the free ones are cut by the day; Sundays are off', () => {
  const x = home('2026-11-30');
  let b = H.bill(x.h, 'id2', '2026-11', x.now);
  assert.deepEqual([b.amount, b.leaves, b.present], [3000, 0, 25], 'November 2026 has 25 working days (Mon-Sat)');
  for (const d of ['2026-11-04', '2026-11-11', '2026-11-12', '2026-11-13']) x.op({ op: 'mark', sid: 'id2', day: d, qty: 0 });
  b = H.bill(x.h, 'id2', '2026-11', x.now);
  assert.deepEqual([b.leaves, b.cutDays, b.perDay, b.amount], [4, 2, 100, 2800]);
  // A Sunday isn't a working day, so it can't be a leave.
  x.op({ op: 'mark', sid: 'id2', day: '2026-11-01', qty: 0 });
  assert.equal(H.bill(x.h, 'id2', '2026-11', x.now).leaves, 4);
});

test('a service that starts mid-month bills from its first day', () => {
  const x = home();
  x.op({ op: 'addService', service: { name: 'Cook', kind: 'monthly', rate: 3000, freeLeaves: 2, start: '2026-11-16' } });
  const b = H.bill(x.h, 'id4', '2026-11', x.now);
  assert.equal(b.base, 1500, '15 of 30 days');
  assert.equal(H.bill(x.h, 'id4', '2026-10', x.now).amount, 0);
  x.op({ op: 'addService', service: { name: 'Paani', kind: 'daily', unit: 'can', usual: 1, rate: 30, start: '2026-11-18' } });
  assert.equal(H.bill(x.h, 'id5', '2026-11', x.now).qty, 3, '18, 19, 20');
});

test('rate changes apply from their month; older months keep the old rate', () => {
  const x = home('2026-12-10');
  x.op({ op: 'editService', id: 'id1', service: { rate: 68 } }); // from this month (December)
  assert.equal(H.bill(x.h, 'id1', '2026-11', x.now).rate, 64);
  assert.equal(H.bill(x.h, 'id1', '2026-12', x.now).rate, 68);
  assert.equal(H.bill(x.h, 'id1', '2026-12', x.now).amount, 680);
  x.op({ op: 'editService', id: 'id1', service: { rate: 66, rateFrom: '2026-11' } });
  assert.deepEqual(x.h.services[0].rates, [{ from: '2026-11', rate: 66 }, { from: '2026-12', rate: 68 }]);
});

test('payments, what is still due, and what is left from earlier months', () => {
  const x = home('2026-12-05');
  x.op({ op: 'pay', sid: 'id1', month: '2026-11', amount: 1500, note: 'UPI' });
  let nov = H.bill(x.h, 'id1', '2026-11', x.now);
  assert.deepEqual([nov.amount, nov.paid, nov.due], [1920, 1500, 420]);
  const dec = H.bill(x.h, 'id1', '2026-12', x.now);
  assert.deepEqual([dec.amount, dec.previous, dec.total], [320, 420, 740]);
  const pid = x.h.paid[0].id;
  assert.equal(x.h.paid[0].by, 'Mummy');
  x.op({ op: 'unpay', id: pid });
  assert.equal(H.bill(x.h, 'id1', '2026-11', x.now).paid, 0);
  assert.match(H.applyOp(x.h, { op: 'pay', sid: 'id1', month: '2026-11', amount: 0 }).error, /amount/);
});

test('remove with undo brings back the marks and payments', () => {
  const x = home();
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-03', qty: 0 });
  x.op({ op: 'mark', sid: 'id3', day: '2026-11-03', qty: 0 });
  x.op({ op: 'pay', sid: 'id1', month: '2026-11', amount: 500 });
  const before = H.bill(x.h, 'id1', '2026-11', x.now);
  const snap = H.snapshot(x.h, 'id1');
  x.op({ op: 'removeService', id: 'id1' });
  assert.equal(x.h.services.length, 2);
  assert.deepEqual(x.h.marks['2026-11-03'], { id3: 0 }, 'the newspaper mark stays');
  assert.equal(x.h.paid.length, 0);
  x.op(snap);
  const after = H.bill(x.h, 'id1', '2026-11', x.now);
  assert.deepEqual([after.qty, after.paid, after.amount], [before.qty, before.paid, before.amount]);
});

test('bad input is refused; a damaged file is cleaned on load', () => {
  const x = home();
  for (const [op, re] of [
    [{ op: 'addService', service: { name: '', kind: 'daily', rate: 5 } }, /name/],
    [{ op: 'addService', service: { name: 'X', kind: 'daily' } }, /rate/],
    [{ op: 'addService', service: { name: 'X', kind: 'daily', rate: 5, days: [] } }, /day/],
    [{ op: 'mark', sid: 'nope', day: '2026-11-01', qty: 1 }, /isn’t/],
    [{ op: 'mark', sid: 'id1', day: 'yesterday', qty: 1 }, /day/],
    [{ op: 'hack' }, /Unknown/],
  ]) assert.match(H.applyOp(x.h, op, '', x.now).error, re);
  const s = H.sanitize({
    services: [x.h.services[0], { ...x.h.services[0] }, { id: 'zz99', name: 'No rate', kind: 'daily', rates: [] }, { id: '../x', name: 'Bad', rates: [{ from: '2026-11', rate: 1 }] }],
    marks: { '2026-11-02': { id1: 0, ghost: 3 }, 'nonsense': { id1: 1 }, '2026-11-03': { id1: -4 } },
    paid: [{ id: 'p1', sid: 'id1', month: '2026-11', amount: 100 }, { id: 'p2', sid: 'id1', month: '2026-13', amount: 100 }, { id: 'p3', sid: 'ghost', month: '2026-11', amount: 5 }],
  });
  assert.deepEqual(s.services.map((v) => v.id), ['id1']);
  assert.deepEqual(s.marks, { '2026-11-02': { id1: 0 } });
  assert.deepEqual(s.paid.map((p) => p.id), ['p1']);
  assert.deepEqual(H.sanitize(null), H.empty());
});

test('the text bill reads well in English and Hindi', () => {
  const x = home('2026-12-01');
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-03', qty: 0 });
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-17', qty: 0 });
  x.op({ op: 'pay', sid: 'id1', month: '2026-11', amount: 1000 });
  assert.equal(H.billText(x.h, 'id1', '2026-11', x.now, 'en'),
    'Doodh · Ramesh doodhwala — November 2026\nTotal: 28 L × ₹64 = ₹1,792\nDidn’t come: 2 days (3, 17)\nPaid: ₹1,000\nTo pay: ₹792');
  assert.match(H.billText(x.h, 'id1', '2026-11', x.now, 'hi'), /नवंबर 2026[\s\S]*कुल: 28 लीटर[\s\S]*देना है: ₹792/);
  assert.match(H.billText(x.h, 'id2', '2026-11', x.now, 'en'), /Monthly: ₹3,000\nLeaves: 0\nAmount: ₹3,000/);
});

test('the printable bill: one page per service, a calendar and the total, nothing external', () => {
  const x = home('2026-12-01');
  x.op({ op: 'mark', sid: 'id1', day: '2026-11-03', qty: 0 });
  x.h = { ...x.h, services: x.h.services.map((s) => (s.id === 'id1' ? { ...s, person: '<script>alert(1)</script>' } : s)) };
  const html = H.billHtml(x.h, ['id1', 'id2'], '2026-11', x.now, { lang: 'en', home: 'Sharma ji' });
  assert.equal((html.match(/<section class="pg">/g) || []).length, 2);
  assert.ok(!/<script/i.test(html), 'names are escaped');
  assert.ok(!/https?:|src=/.test(html), 'no network');
  assert.match(html, /November 2026/);
  assert.match(html, /To pay<\/td><td><\/td><td>₹1,856/);
  assert.equal((html.match(/<td class="x">/g) || []).length >= 1, true);
  // November 2026 starts on a Sunday: six empty cells before it when weeks start on Monday.
  assert.match(html, /<tbody><tr>(<td class="o"><\/td>){6}<td/);
  assert.match(H.billHtml(x.h, ['id2'], '2026-11', x.now, { lang: 'hi' }), /lang="hi"[\s\S]*कामवाली|Kaamwali/);
});

test('languages: English by default, Hindi when asked, English for a language not added yet', () => {
  const x = home('2026-12-01');
  assert.equal(H.billText(x.h, 'id3', '2026-11', x.now, 'ta'), H.billText(x.h, 'id3', '2026-11', x.now, 'en'));
  assert.match(H.billHtml(x.h, ['id1'], '2026-11', x.now, { lang: 'ta' }), /lang="en"[\s\S]*Daily register/);
  assert.match(H.billHtml(x.h, ['id1'], '2026-11', x.now, { lang: 'hi' }), /रोज़ का हिसाब[\s\S]*सोम/);
  assert.equal(H.tplName(H.TEMPLATES[0], 'en'), 'Milk');
  assert.equal(H.tplName(H.TEMPLATES[0], 'hi'), 'दूध');
  assert.equal(H.tplName(H.TEMPLATES[0], 'ta'), 'Milk');
  assert.ok(H.TEMPLATES.every((t) => t.en && t.hi && !('name' in t)));
});

test('summary lists active services; archived ones are kept but hidden', () => {
  const x = home();
  x.op({ op: 'archive', id: 'id3' });
  const s = H.summary(x.h, '2026-11', x.now);
  assert.deepEqual(s.map((v) => v.name), ['Doodh', 'Kaamwali']);
  assert.equal(s[0].amount, 1280);
  x.op({ op: 'archive', id: 'id3', archived: false });
  assert.equal(H.summary(x.h, '2026-11', x.now).length, 3);
});

test('a long history stays fast', () => {
  const x = home('2026-11-20');
  x.h = { ...x.h, services: x.h.services.map((s) => ({ ...s, start: '2024-11-01', rates: [{ from: '2024-11', rate: s.rates[0].rate }] })) };
  const t = Date.now();
  for (let i = 0; i < 20; i++) H.summary(x.h, '2026-11', x.now);
  assert.ok(Date.now() - t < 1500, `took ${Date.now() - t} ms`);
});

test('the PC hub: a phone’s change is saved and sent to every phone and the PC page', async () => {
  const { setupHisab } = require('../electron/hisab.cjs');
  const saved = {}; const sent = []; const pushed = [];
  const web = { clientList: () => [{ id: 'mummy', name: 'Mummy’s phone' }, { id: 'papa', name: 'Papa’s phone' }], sendPhone: (id, c) => { sent.push([id, c]); return true; } };
  const hub = setupHisab({ web: () => web, push: (ch, m) => pushed.push([ch, m]), settings: () => ({ deviceName: 'Home PC' }),
    load: (n, d) => saved[n] || d, save: (n, v) => { saved[n] = JSON.parse(JSON.stringify(v)); }, docsDir: () => require('node:os').tmpdir() });
  await hub.onPhone({ from: { id: 'mummy', name: 'Mummy’s phone' }, data: { op: 'change', rid: 'a1', change: { op: 'addService', service: { name: 'Milk', kind: 'daily', unit: 'L', usual: 1, rate: 64 } } } });
  const r = sent.find(([id, c]) => id === 'mummy' && c.rid === 'a1')[1];
  assert.equal(r.ok, true); assert.equal(r.h.services[0].name, 'Milk');
  assert.ok(sent.some(([id, c]) => id === 'papa' && c.type === 'hisab-state'), 'the other phone hears it');
  assert.ok(pushed.some(([ch, m]) => ch === 'hisab' && m.type === 'state'), 'the PC page hears it');
  const sid = r.h.services[0].id;
  await hub.onPhone({ from: { id: 'papa', name: 'Papa’s phone' }, data: { op: 'change', rid: 'a2', change: { op: 'pay', sid, month: H.monthOf(H.today()), amount: 100 } } });
  assert.equal(sent.find(([, c]) => c.rid === 'a2')[1].h.paid[0].by, 'Papa’s phone');
  await hub.onPhone({ from: { id: 'papa', name: 'Papa’s phone' }, data: { op: 'change', rid: 'a3', change: { op: 'mark', sid, day: '2999-01-01', qty: 1 } } });
  const bad = sent.find(([, c]) => c.rid === 'a3')[1];
  assert.equal(bad.ok, false); assert.match(bad.error, /hasn’t come/);
  await hub.onPhone({ from: { id: 'papa', name: 'Papa’s phone' }, data: { op: 'pdf', rid: 'a4', sids: ['nope'], month: '2026-11' } });
  assert.match(sent.find(([, c]) => c.rid === 'a4')[1].error, /Nothing to print/);
  await new Promise((res) => setTimeout(res, 350));
  assert.equal(saved['hisab.json'].services[0].name, 'Milk');
  assert.equal(hub.state().pc, 'Home PC');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}\n`, e); process.exitCode = 1; }
  }
  console.log(`hisab: ${passed}/${tests.length} passed`);
})();
