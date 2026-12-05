// Bills and recharges: due dates, repeats, paying, undo, reminders and the PC hub.
const assert = require('node:assert/strict');
const B = require('../electron/web/bills.js');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const at = (day, hour = 10) => { const d = new Date(day + 'T00:00:00'); d.setHours(hour); return d.getTime(); };
const ids = () => { let n = 0; return () => `id${++n}`; };

function home(day = '2026-12-04') {
  const nid = ids();
  const now = at(day);
  let h = B.empty();
  const op = (o, t = now, who = 'Mummy') => { const r = B.applyOp(h, o, who, t, nid); assert.ok(!r.error, r.error); h = r.h; return r; };
  op({ op: 'add', bill: { name: 'Electricity', kind: 'power', repeat: 'month', due: '2026-12-06', remind: 3, ref: 'BESCOM 1234' } });
  op({ op: 'add', bill: { name: 'Jio recharge', kind: 'mobile', recharge: true, amount: 349, repeat: 'days', every: 28, due: '2026-12-04', remind: 2 } });
  op({ op: 'add', bill: { name: 'Rent', kind: 'rent', amount: 15000, repeat: 'month', due: '2026-12-01', remind: 2, person: 'Sharma ji' } });
  op({ op: 'add', bill: { name: 'Car insurance', kind: 'insurance', amount: 8200, repeat: 'year', due: '2027-03-15', remind: 15 } });
  return { get h() { return h; }, set h(v) { h = v; }, now, nid, op, id: (name) => h.bills.find((b) => b.name === name).id };
}

test('dates: months keep their day, short months use their last day', () => {
  assert.equal(B.addMonthsOn('2026-01-31', 1, 31), '2026-02-28');
  assert.equal(B.addMonthsOn('2026-02-28', 1, 31), '2026-03-31');
  assert.equal(B.addMonthsOn('2027-11-30', 3, 30), '2028-02-29');
  assert.equal(B.addDays('2026-12-30', 28), '2027-01-27');
  assert.equal(B.between('2026-12-04', '2026-12-06'), 2);
  assert.equal(B.isDay('2026-02-30'), false);
  assert.equal(B.rupees(15000), '₹15,000');
});

test('the list: late first, then by date, with the right status', () => {
  const t = home();
  const list = B.upcoming(t.h, t.now);
  assert.deepEqual(list.map((x) => x.b.name), ['Rent', 'Jio recharge', 'Electricity', 'Car insurance']);
  assert.deepEqual(list.map((x) => x.status), ['late', 'today', 'soon', 'later']);
  assert.deepEqual(list.map((x) => x.days), [-3, 0, 2, 101]);
  assert.equal(B.whenText(list[0].b, t.now, 'en'), '3 days late');
  assert.equal(B.whenText(list[2].b, t.now, 'en'), 'in 2 days');
  assert.equal(B.whenText(list[2].b, t.now, 'hi'), '2 दिन में');
  assert.equal(B.repeatText(list[1].b, 'en'), 'Every 28 days');
  assert.equal(B.repeatText(list[3].b, 'hi'), 'हर साल');
  const o = B.overview(t.h, t.now);
  assert.equal(o.late, 1); assert.equal(o.lateAmount, 15000);
  assert.equal(o.week, 2); assert.equal(o.weekAmount, 349, 'electricity has no amount yet');
  assert.equal(o.next.b.name, 'Rent');
});

test('paying moves the date on, and undo puts it back', () => {
  const t = home();
  const rent = t.id('Rent');
  t.op({ op: 'pay', id: rent, amount: 15000 }, t.now, 'Papa');
  assert.equal(t.h.bills.find((b) => b.id === rent).due, '2027-01-01');
  assert.equal(t.h.paid[0].by, 'Papa'); assert.equal(t.h.paid[0].due, '2026-12-01');
  const jio = t.id('Jio recharge');
  t.op({ op: 'pay', id: jio, amount: 349 });
  t.op({ op: 'pay', id: jio, amount: 399 }); // paid ahead twice
  assert.equal(t.h.bills.find((b) => b.id === jio).due, '2027-01-29');
  const [first, second] = t.h.paid.filter((p) => p.bid === jio);
  t.op({ op: 'unpay', id: first.id }); // an older payment: history only, the date stays
  assert.equal(t.h.bills.find((b) => b.id === jio).due, '2027-01-29');
  t.op({ op: 'unpay', id: second.id });
  assert.equal(t.h.bills.find((b) => b.id === jio).due, '2027-01-01');
  assert.equal(B.overview(t.h, t.now).paidMonthAmount, 15000);
});

test('electricity (no fixed amount) remembers the last amount paid', () => {
  const t = home();
  const e = t.id('Electricity');
  assert.equal(B.expected(t.h, t.h.bills.find((b) => b.id === e)), null);
  t.op({ op: 'pay', id: e, amount: 1240 });
  assert.equal(B.expected(t.h, t.h.bills.find((b) => b.id === e)), 1240);
  assert.equal(t.h.bills.find((b) => b.id === e).due, '2027-01-06');
});

test('a one-time bill is done once paid, and comes back on undo', () => {
  const t = home();
  t.op({ op: 'add', bill: { name: 'Property tax', kind: 'other', amount: 4300, repeat: 'once', due: '2026-12-20' } });
  const id = t.id('Property tax');
  t.op({ op: 'pay', id, amount: 4300 });
  assert.equal(t.h.bills.find((b) => b.id === id).archived, true);
  assert.equal(B.status(t.h.bills.find((b) => b.id === id), t.now), 'done');
  assert.ok(!B.upcoming(t.h, t.now).some((x) => x.b.id === id));
  assert.match(B.applyOp(t.h, { op: 'pay', id }, '', t.now).error, /already done/);
  t.op({ op: 'unpay', id: t.h.paid.at(-1).id });
  assert.equal(t.h.bills.find((b) => b.id === id).archived, false);
});

test('edits: a new date sets the day of the month; bad input is refused', () => {
  const t = home();
  const e = t.id('Electricity');
  t.op({ op: 'edit', id: e, bill: { due: '2026-12-31', amount: '1500', repeat: 'month', every: 2 } });
  const b = t.h.bills.find((x) => x.id === e);
  assert.equal(b.day, 31); assert.equal(b.amount, 1500); assert.equal(b.every, 2);
  assert.equal(B.nextDue(b), '2027-02-28');
  assert.equal(B.nextDue(b, '2027-02-28'), '2027-04-30');
  assert.equal(b.ref, 'BESCOM 1234', 'untouched fields stay');
  assert.match(B.applyOp(t.h, { op: 'add', bill: { name: '', due: '2026-12-01' } }).error, /name/);
  assert.match(B.applyOp(t.h, { op: 'add', bill: { name: 'X', due: 'soon' } }).error, /date/);
  assert.match(B.applyOp(t.h, { op: 'pay', id: 'nope' }).error, /isn’t on the list/);
  t.op({ op: 'edit', id: e, bill: { repeat: 'days' } });
  assert.equal(t.h.bills.find((x) => x.id === e).every, 28, 'a new kind of repeat gets its usual gap');
});

test('remove and undo bring the bill back with its history', () => {
  const t = home();
  const rent = t.id('Rent');
  t.op({ op: 'pay', id: rent, amount: 15000 });
  const snap = B.snapshot(t.h, rent);
  t.op({ op: 'remove', id: rent });
  assert.ok(!t.h.bills.some((b) => b.id === rent)); assert.equal(t.h.paid.length, 0);
  t.op(snap);
  assert.equal(t.h.bills.find((b) => b.id === rent).due, '2027-01-01');
  assert.equal(t.h.paid.length, 1);
});

test('reminders: one a day from the reminder days until paid, in the family’s language', () => {
  const t = home();
  const all = B.alerts(t.h, t.now, { ahead: 10 });
  const e = all.filter((a) => a.bid === t.id('Electricity'));
  // Due 6 Dec, remind 3 days before: from 3 Dec (yesterday is the earliest kept) to 13 Dec (7 days late).
  assert.deepEqual(e.map((a) => a.days), [3, 2, 1, 0, -1, -2, -3, -4, -5, -6, -7]);
  assert.equal(new Date(e[0].at).getHours(), 9);
  assert.equal(e.find((a) => a.days === 0).title, 'Electricity due today');
  assert.equal(e[1].text, 'BESCOM 1234');
  const j = all.find((a) => a.bid === t.id('Jio recharge') && a.days === 0);
  assert.equal(j.title, 'Jio recharge ends today'); assert.equal(j.text, '₹349');
  const hi = B.alerts(t.h, t.now, { ahead: 10, lang: 'hi' }).find((a) => a.bid === t.id('Rent') && a.days === -4);
  assert.equal(hi.title, 'Rent 4 दिन देर हो गई');
  assert.equal(hi.text, '₹15,000 · Sharma ji');
  assert.ok(!all.some((a) => a.bid === t.id('Car insurance')), 'far away: nothing yet');
  t.op({ op: 'pay', id: t.id('Electricity'), amount: 1200 });
  assert.ok(!B.alerts(t.h, t.now, { ahead: 10 }).some((a) => a.bid === t.id('Electricity')), 'paid: quiet till next month');
  assert.equal(B.alertText({ name: 'Wi-Fi', recharge: false }, 5, 'hi'), 'Wi-Fi 5 दिन में भरना है');
});

test('the calendar shows repeats ahead and what was paid', () => {
  const t = home();
  t.op({ op: 'pay', id: t.id('Rent'), amount: 15000 });
  const cal = B.calendar(t.h, '2027-01');
  assert.deepEqual(cal['2027-01-01'].map((b) => b.name), ['Jio recharge', 'Rent']);
  assert.deepEqual(cal['2027-01-29'].map((b) => b.name), ['Jio recharge']);
  assert.deepEqual(cal['2027-01-06'].map((b) => b.name), ['Electricity']);
  const dec = B.calendar(t.h, '2026-12');
  assert.ok(dec['2026-12-01'].some((b) => b.name === 'Rent' && b.paidOn), 'the paid one shows on its date');
});

test('sanitize drops junk and keeps good bills', () => {
  const h = B.sanitize({ bills: [{ id: 'ok1', name: 'Wi-Fi', kind: 'internet', repeat: 'month', due: '2026-12-10', day: 10, amount: 599 }, { id: 'x', name: 'bad id', due: '2026-12-10' }, { id: 'ok2', name: '', due: '2026-12-10' }, { id: 'ok3', name: 'No date' }],
    paid: [{ id: 'p1', bid: 'ok1', due: '2026-11-10', amount: 599, at: 1 }, { id: 'p2', bid: 'gone', due: '2026-11-10' }] });
  assert.deepEqual(h.bills.map((b) => b.id), ['ok1']);
  assert.equal(h.paid.length, 1);
  assert.equal(h.bills[0].remind, 3);
});

test('templates have a name in every language', () => {
  for (const t of B.TEMPLATES) for (const l of B.LANGS) assert.ok(B.tplName(t, l.id), `${t.kind} ${l.id}`);
  assert.equal(B.tplName(B.TEMPLATES[0], 'fr'), 'Electricity');
});

test('the PC hub: phones change the list, everyone hears it, reminders show once', async () => {
  const { setupBills } = require('../electron/bills.cjs');
  const saved = {}; const sent = []; const pushed = []; const notes = [];
  const web = { clientList: () => [{ id: 'mummy', name: 'Mummy’s phone' }, { id: 'papa', name: 'Papa’s phone' }], sendPhone: (id, c) => { sent.push([id, c]); return true; } };
  const hub = setupBills({ web: () => web, push: (ch, m) => pushed.push([ch, m]), notify: (t, b) => notes.push([t, b]), settings: () => ({ deviceName: 'Home PC', language: 'en' }),
    load: (n, d) => saved[n] || d, save: (n, v) => { saved[n] = JSON.parse(JSON.stringify(v)); } });
  const due = B.today();
  hub.onPhone({ from: { id: 'mummy', name: 'Mummy’s phone' }, data: { op: 'change', rid: 'a1', change: { op: 'add', bill: { name: 'Electricity', kind: 'power', due, amount: 1200 } } } });
  const r = sent.find(([id, c]) => id === 'mummy' && c.rid === 'a1')[1];
  assert.equal(r.ok, true); assert.equal(r.h.bills[0].name, 'Electricity');
  const st = sent.find(([id, c]) => id === 'papa' && c.type === 'bills-state');
  assert.ok(st, 'the other phone hears it');
  assert.ok(st[1].alerts.some((a) => a.title === 'Electricity due today'), 'with its reminders, for a phone whose page is asleep');
  assert.ok(pushed.some(([ch, m]) => ch === 'bills' && m.type === 'state'), 'the PC page hears it');
  hub.onPhone({ from: { id: 'papa', name: 'Papa’s phone' }, data: { op: 'change', rid: 'a2', change: { op: 'pay', id: 'nope' } } });
  assert.equal(sent.find(([, c]) => c.rid === 'a2')[1].ok, false);
  const nine = new Date(); nine.setHours(9, 30, 0, 0);
  const shown = hub.remind(+nine);
  assert.equal(shown.length, 1); assert.equal(notes[0][0], '🧾 Electricity due today'); assert.equal(notes[0][1], '₹1,200');
  assert.equal(hub.remind(+nine + 60e3).length, 0, 'not twice');
  hub.onPhone({ from: { id: 'papa', name: 'Papa’s phone' }, data: { op: 'change', rid: 'a3', change: { op: 'pay', id: r.h.bills[0].id, amount: 1200 } } });
  assert.equal(sent.find(([, c]) => c.rid === 'a3')[1].h.paid[0].by, 'Papa’s phone');
  await new Promise((res) => setTimeout(res, 350));
  assert.equal(saved['bills.json'].bills[0].name, 'Electricity');
  assert.equal(hub.state().pc, 'Home PC');
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}\n`, e); process.exitCode = 1; }
  }
  console.log(`bills: ${passed}/${tests.length} passed`);
})();
