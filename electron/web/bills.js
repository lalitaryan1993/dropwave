// Bills and recharges: electricity, mobile and DTH recharges, Wi-Fi, rent, EMIs, insurance, fees.
// Shared by the PC (Node and the React page) and the phone page. The list lives on the PC
// (bills.json); phones send small changes. Reminders come only from what the family adds here:
// DropWave never reads SMS or mail to find bills. Nothing leaves the home Wi-Fi.
//
// Model
//   bills: [{ id, name, kind, recharge, amount, repeat: 'month'|'days'|'year'|'once', every,
//             day, due: 'YYYY-MM-DD', remind, ref, person, archived }]
//     repeat 'month' = every `every` months on `day` (31 → the last day of shorter months)
//     repeat 'days'  = every `every` days (a 28-day or 84-day recharge)
//     repeat 'year'  = once a year on the same date; 'once' = a single date
//     due    = the next date it has to be paid or recharged by
//     remind = how many days before to start reminding (0 = on the day)
//   paid: [{ id, bid, due, amount, at, by }]   paying moves `due` on; undo puts it back
(function (root, make) {
  const m = make();
  if (root) root.DWBills = m;
  if (typeof module === 'object' && module.exports) module.exports = m;
})(typeof self !== 'undefined' ? self : this, function () {
  const KINDS = ['power', 'mobile', 'dth', 'internet', 'gas', 'water', 'rent', 'card', 'loan', 'insurance', 'school', 'other'];
  const REPEATS = ['month', 'days', 'year', 'once'];
  const MAX_BILLS = 40;
  const MAX_PAID = 1000;
  /** Reminders keep coming this many days after a missed date (then it just shows as late). */
  const LATE_DAYS = 7;

  /** Ready-made bills: one tap fills the form. */
  const TEMPLATES = [
    { kind: 'power', en: 'Electricity', hi: 'बिजली का बिल', repeat: 'month', every: 1, remind: 3 },
    { kind: 'mobile', en: 'Mobile recharge', hi: 'मोबाइल रिचार्ज', repeat: 'days', every: 28, remind: 2, recharge: true, amount: 349 },
    { kind: 'dth', en: 'DTH recharge', hi: 'DTH रिचार्ज', repeat: 'month', every: 1, remind: 2, recharge: true, amount: 300 },
    { kind: 'internet', en: 'Wi-Fi', hi: 'वाई-फ़ाई', repeat: 'month', every: 1, remind: 3, amount: 599 },
    { kind: 'gas', en: 'Gas cylinder', hi: 'गैस सिलेंडर', repeat: 'days', every: 45, remind: 3, amount: 850 },
    { kind: 'rent', en: 'Rent', hi: 'किराया', repeat: 'month', every: 1, remind: 2 },
    { kind: 'card', en: 'Credit card', hi: 'क्रेडिट कार्ड', repeat: 'month', every: 1, remind: 4 },
    { kind: 'loan', en: 'Loan EMI', hi: 'लोन की EMI', repeat: 'month', every: 1, remind: 3 },
    { kind: 'insurance', en: 'Insurance', hi: 'बीमा', repeat: 'year', every: 1, remind: 15 },
    { kind: 'school', en: 'School fees', hi: 'स्कूल फ़ीस', repeat: 'month', every: 3, remind: 7 },
    { kind: 'water', en: 'Water bill', hi: 'पानी का बिल', repeat: 'month', every: 1, remind: 3 },
  ];

  // ---------- languages ----------
  // Text the model writes (reminders, "every 28 days", "in 3 days") comes in these languages;
  // anything missing falls back to English. A new language = one more block here.
  const LANGS = [{ id: 'en', name: 'English' }, { id: 'hi', name: 'हिंदी' }];
  const TEXT = {
    en: {
      locale: 'en-IN',
      months: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
      week: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
      every: { month: (n) => (n === 1 ? 'Every month' : n === 3 ? 'Every 3 months' : n === 6 ? 'Every 6 months' : `Every ${n} months`), days: (n) => `Every ${n} days`, year: (n) => (n === 1 ? 'Every year' : `Every ${n} years`), once: () => 'Just once' },
      when: (d) => (d === 0 ? 'today' : d === 1 ? 'tomorrow' : d === -1 ? 'yesterday' : d > 0 ? `in ${d} days` : `${-d} days ago`),
      late: (d) => (d === 1 ? '1 day late' : `${d} days late`),
      alert: {
        bill: (d) => (d > 1 ? `due in ${d} days` : d === 1 ? 'due tomorrow' : d === 0 ? 'due today' : d === -1 ? 'was due yesterday' : `${-d} days late`),
        recharge: (d) => (d > 1 ? `ends in ${d} days` : d === 1 ? 'ends tomorrow' : d === 0 ? 'ends today' : d === -1 ? 'ended yesterday' : `ended ${-d} days ago`),
      },
      payHint: 'Open DropWave to mark it paid',
    },
    hi: {
      locale: 'hi-IN',
      months: ['जन', 'फ़र', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुल', 'अग', 'सित', 'अक्टू', 'नव', 'दिस'],
      week: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
      every: { month: (n) => (n === 1 ? 'हर महीने' : `हर ${n} महीने`), days: (n) => `हर ${n} दिन`, year: (n) => (n === 1 ? 'हर साल' : `हर ${n} साल`), once: () => 'बस एक बार' },
      when: (d) => (d === 0 ? 'आज' : d === 1 ? 'कल' : d === -1 ? 'कल था' : d > 0 ? `${d} दिन में` : `${-d} दिन पहले`),
      late: (d) => `${d} दिन देर`,
      alert: {
        bill: (d) => (d > 1 ? `${d} दिन में भरना है` : d === 1 ? 'कल भरना है' : d === 0 ? 'आज भरना है' : d === -1 ? 'कल भरना था' : `${-d} दिन देर हो गई`),
        recharge: (d) => (d > 1 ? `${d} दिन में ख़त्म` : d === 1 ? 'कल ख़त्म' : d === 0 ? 'आज ख़त्म' : d === -1 ? 'कल ख़त्म हो गया' : `${-d} दिन पहले ख़त्म`),
      },
      payHint: 'भर दिया? DropWave में बता दें',
    },
  };
  const langOf = (lang) => (TEXT[lang] ? lang : 'en');
  const tx = (lang) => ({ ...TEXT.en, ...TEXT[langOf(lang)] });
  /** A ready-made bill's name in a language (English when it has none). */
  const tplName = (t, lang) => t[langOf(lang)] || t.en;

  // ---------- dates (local, 'YYYY-MM-DD') ----------
  const two = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const today = (now) => ymd(now instanceof Date ? now : new Date(now || Date.now()));
  const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00')) && ymd(new Date(s + 'T00:00:00')) === s;
  const dateOf = (s) => new Date(s + 'T00:00:00');
  const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return ymd(d); };
  /** Whole days from a to b (b − a). */
  const between = (a, b) => Math.round((dateOf(b) - dateOf(a)) / 86400000);
  /** n months after s, on `day` (or the month's last day when it's shorter). */
  function addMonthsOn(s, n, day) {
    const d = dateOf(s);
    const y = d.getFullYear(), m = d.getMonth() + n;
    const last = new Date(y, m + 1, 0).getDate();
    return ymd(new Date(y, m, Math.min(day || d.getDate(), last)));
  }
  const dateText = (s, lang) => { const d = dateOf(s); return `${d.getDate()} ${tx(lang).months[d.getMonth()]}`; };
  const weekdayText = (s, lang) => tx(lang).week[dateOf(s).getDay()];

  // ---------- money ----------
  const round2 = (n) => Math.round(n * 100) / 100;
  const num = (v, min, max, dflt) => { const n = Number(v); return v !== '' && v != null && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  /** ₹ in the Indian way: 1,23,456 (paise only when there are some). */
  function rupees(n) {
    const neg = n < 0; n = Math.abs(round2(n));
    const [i, f] = n.toFixed(2).split('.');
    const last3 = i.slice(-3), rest = i.slice(0, -3);
    const s = (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
    return `${neg ? '−' : ''}₹${s}${f === '00' ? '' : '.' + f}`;
  }

  // ---------- cleaning ----------
  const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const isId = (s) => typeof s === 'string' && /^[a-z0-9]{2,24}$/i.test(s);
  const EVERY = { month: [1, 12, 1], days: [1, 365, 28], year: [1, 5, 1], once: [1, 1, 1] };

  /** A bill from a form (x) on top of what it was (prev). */
  function cleanBill(x, prev, t) {
    const b = { ...(prev || {}) };
    if ('name' in x || !prev) b.name = clip(x.name, 40);
    if (!b.name) return { error: 'Give it a name, like “Electricity”' };
    if ('kind' in x || !prev) b.kind = KINDS.includes(x.kind) ? x.kind : 'other';
    if ('recharge' in x || !prev) b.recharge = !!x.recharge;
    if ('amount' in x || !prev) {
      const a = num(x.amount, 0, 1e8, null);
      b.amount = a == null || a === 0 ? null : round2(a);
    }
    if ('repeat' in x || !prev) b.repeat = REPEATS.includes(x.repeat) ? x.repeat : 'month';
    if ('every' in x || !prev || 'repeat' in x) {
      const [lo, hi, d] = EVERY[b.repeat];
      b.every = Math.round(num(x.every ?? (prev?.repeat === b.repeat ? prev.every : null), lo, hi, d));
    }
    if ('due' in x || !prev) {
      if (!isDay(x.due)) return { error: 'Pick the date it’s due' };
      b.due = x.due;
      b.day = Number(x.due.slice(8));
    }
    if ('remind' in x || !prev) b.remind = Math.round(num(x.remind, 0, 30, 3));
    if ('ref' in x || !prev) b.ref = clip(x.ref, 40);
    if ('person' in x || !prev) b.person = clip(x.person, 40);
    if (!prev) b.archived = false;
    return { b };
  }

  function sanitize(h) {
    const out = { rev: Number.isFinite(+h?.rev) ? +h.rev : 0, bills: [], paid: [] };
    const seen = new Set();
    for (const x of Array.isArray(h?.bills) ? h.bills : []) {
      if (!x || !isId(x.id) || seen.has(x.id)) continue;
      const r = cleanBill(x, null);
      if (r.error) continue;
      seen.add(x.id);
      const day = Math.round(num(x.day, 1, 31, r.b.day));
      out.bills.push({ id: x.id, ...r.b, day, archived: !!x.archived });
    }
    for (const p of Array.isArray(h?.paid) ? h.paid : []) {
      if (!p || !isId(p.id) || !seen.has(p.bid) || !isDay(p.due)) continue;
      const amount = num(p.amount, 0, 1e8, null);
      out.paid.push({ id: p.id, bid: p.bid, due: p.due, amount: amount ? round2(amount) : null, at: +p.at || 0, by: clip(p.by, 40) });
    }
    out.paid = out.paid.slice(-MAX_PAID);
    return out;
  }
  const empty = () => ({ rev: 0, bills: [], paid: [] });

  // ---------- reading ----------
  const billOf = (h, id) => h.bills.find((b) => b.id === id);
  /** The date after `due` (null for a one-time bill). */
  function nextDue(b, due = b.due) {
    if (b.repeat === 'days') return addDays(due, b.every);
    if (b.repeat === 'month') return addMonthsOn(due, b.every, b.day);
    if (b.repeat === 'year') return addMonthsOn(due, 12 * b.every, b.day);
    return null;
  }
  /** Days left until it's due (negative = late). */
  const daysLeft = (b, now) => between(today(now), b.due);
  /** 'late' | 'today' | 'soon' (inside the reminder days) | 'later' | 'done' (one-time and paid, or put away). */
  function status(b, now) {
    if (b.archived || !b.due) return 'done';
    const d = daysLeft(b, now);
    return d < 0 ? 'late' : d === 0 ? 'today' : d <= Math.max(b.remind, 0) ? 'soon' : 'later';
  }
  const repeatText = (b, lang) => tx(lang).every[b.repeat](b.every);
  const whenText = (b, now, lang) => { const d = daysLeft(b, now); return d < 0 ? tx(lang).late(-d) : tx(lang).when(d); };
  /** "Electricity due in 3 days" — the line a reminder says. */
  const alertText = (b, d, lang) => `${b.name} ${tx(lang).alert[b.recharge ? 'recharge' : 'bill'](d)}`;
  const lastPaid = (h, bid) => { for (let i = h.paid.length - 1; i >= 0; i--) if (h.paid[i].bid === bid) return h.paid[i]; return null; };
  /** What to show for an amount: the bill's own, else the last one paid (bills that change, like electricity). */
  const expected = (h, b) => (b.amount != null ? b.amount : lastPaid(h, b.id)?.amount ?? null);

  /** The list in order: late first, then by date. Each: { b, status, days, amount }. */
  function upcoming(h, now) {
    return h.bills.filter((b) => !b.archived && b.due)
      .map((b) => ({ b, status: status(b, now), days: daysLeft(b, now), amount: expected(h, b) }))
      .sort((x, y) => x.days - y.days || x.b.name.localeCompare(y.b.name));
  }
  /** Totals for the top of the page. */
  function overview(h, now) {
    const t = today(now), month = t.slice(0, 7);
    const list = upcoming(h, now);
    const sum = (xs) => xs.reduce((a, x) => a + (x.amount || 0), 0);
    const late = list.filter((x) => x.status === 'late');
    const week = list.filter((x) => x.days >= 0 && x.days <= 7);
    const paidMonth = h.paid.filter((p) => today(p.at).slice(0, 7) === month);
    return {
      late: late.length, lateAmount: sum(late),
      week: week.length, weekAmount: sum(week),
      paidMonth: paidMonth.length, paidMonthAmount: paidMonth.reduce((a, p) => a + (p.amount || 0), 0),
      next: list[0] || null, count: list.length,
    };
  }
  /** Bills due on each date of a month: { 'YYYY-MM-DD': [bill] } (repeats worked out ahead). */
  function calendar(h, month) {
    const out = {};
    const end = `${month}-31`;
    for (const b of h.bills) {
      if (b.archived || !b.due) continue;
      let d = b.due, guard = 0;
      while (d && d <= end && guard++ < 400) {
        if (d.slice(0, 7) === month) (out[d] = out[d] || []).push(b);
        d = nextDue(b, d);
      }
    }
    for (const p of h.paid) if (p.due.slice(0, 7) === month) { const b = billOf(h, p.bid); if (b) (out[p.due] = out[p.due] || []).push({ ...b, paidOn: p.id }); }
    return out;
  }

  /**
   * The reminders to show, one a day for each bill, at `hour` o'clock: from `remind` days before
   * until it's paid (for up to LATE_DAYS after). Each: { key, at, bid, days, title, text }.
   * The PC shows them as desktop notifications; phones schedule them, so they come even away from home.
   */
  function alerts(h, now, { lang = 'en', hour = 9, ahead = 60 } = {}) {
    const t = today(now), last = addDays(t, ahead), out = [];
    for (const b of h.bills) {
      if (b.archived || !b.due) continue;
      const from = addDays(b.due, -Math.max(0, b.remind));
      const to = addDays(b.due, LATE_DAYS);
      for (let d = from < addDays(t, -1) ? addDays(t, -1) : from; d <= to && d <= last; d = addDays(d, 1)) {
        const at = dateOf(d); at.setHours(hour, 0, 0, 0);
        const days = between(d, b.due);
        const amount = expected(h, b);
        out.push({
          key: `${b.id}:${b.due}:${d}`, at: +at, bid: b.id, days,
          title: alertText(b, days, lang),
          text: [amount != null ? rupees(amount) : '', b.ref, b.person].filter(Boolean).join(' · ') || tx(lang).payHint,
        });
      }
    }
    return out.sort((a, b) => a.at - b.at);
  }

  // ---------- changes (the PC applies them; the page applies them first, to feel instant) ----------
  /**
   *  { op:'add', bill } / { op:'edit', id, bill } / { op:'archive', id, archived }
   *  { op:'remove', id } / { op:'restore', bill, paid }
   *  { op:'pay', id, amount }   records it and moves `due` to the next date
   *  { op:'unpay', id }         (a paid record) takes it back and puts `due` back
   */
  function applyOp(h, op, who = '', now = Date.now(), newId = () => Math.random().toString(36).slice(2, 12)) {
    const no = (error) => ({ h, changed: false, error });
    if (!op || typeof op !== 'object') return no('Nothing to change');
    const next = { ...h, bills: h.bills.slice(), paid: h.paid.slice() };
    const done = () => { next.rev = (h.rev || 0) + 1; return { h: next, changed: true }; };
    const gone = 'That bill isn’t on the list any more';
    switch (op.op) {
      case 'add': {
        if (h.bills.filter((b) => !b.archived).length >= MAX_BILLS) return no('That’s the most the list can keep');
        const r = cleanBill(op.bill || {}, null);
        if (r.error) return no(r.error);
        next.bills.push({ id: newId(), ...r.b });
        return done();
      }
      case 'edit': {
        const i = h.bills.findIndex((b) => b.id === op.id);
        if (i < 0) return no(gone);
        const r = cleanBill(op.bill || {}, h.bills[i]);
        if (r.error) return no(r.error);
        next.bills[i] = r.b;
        return done();
      }
      case 'archive': {
        const i = h.bills.findIndex((b) => b.id === op.id);
        if (i < 0) return no(gone);
        next.bills[i] = { ...h.bills[i], archived: op.archived !== false };
        return done();
      }
      case 'remove': {
        if (!billOf(h, op.id)) return no(gone);
        next.bills = h.bills.filter((b) => b.id !== op.id);
        next.paid = h.paid.filter((p) => p.bid !== op.id);
        return done();
      }
      case 'restore': {
        const b = op.bill;
        if (!b || !isId(b.id) || billOf(h, b.id)) return no('Can’t bring that back');
        const merged = sanitize({ bills: [b], paid: op.paid || [] });
        if (!merged.bills.length) return no('Can’t bring that back');
        next.bills.push(merged.bills[0]);
        next.paid = next.paid.concat(merged.paid);
        return done();
      }
      case 'pay': {
        const i = h.bills.findIndex((b) => b.id === op.id);
        if (i < 0) return no(gone);
        const b = h.bills[i];
        if (!b.due || b.archived) return no('That one is already done');
        const a = num(op.amount, 0, 1e8, null);
        next.paid.push({ id: newId(), bid: b.id, due: b.due, amount: a ? round2(a) : null, at: +now || Date.now(), by: clip(who, 40) });
        next.paid = next.paid.slice(-MAX_PAID);
        const n = nextDue(b);
        next.bills[i] = n ? { ...b, due: n } : { ...b, archived: true };
        return done();
      }
      case 'unpay': {
        const p = h.paid.find((x) => x.id === op.id);
        if (!p) return { h, changed: false };
        next.paid = h.paid.filter((x) => x.id !== op.id);
        const i = h.bills.findIndex((b) => b.id === p.bid);
        // Only the latest payment of a bill moves its date back (older ones are just history).
        if (i >= 0 && lastPaid(h, p.bid)?.id === p.id) next.bills[i] = { ...h.bills[i], due: p.due, archived: false };
        return done();
      }
      default: return no('Unknown change');
    }
  }

  /** Everything about one bill, for undo after remove. */
  function snapshot(h, id) {
    const bill = billOf(h, id);
    return bill ? { op: 'restore', bill, paid: h.paid.filter((p) => p.bid === id) } : null;
  }

  return {
    KINDS, REPEATS, TEMPLATES, MAX_BILLS, LATE_DAYS, LANGS, langOf, tplName, weekNames: (lang) => tx(lang).week,
    today, isDay, addDays, between, addMonthsOn, dateText, weekdayText, rupees, round2,
    empty, sanitize, nextDue, daysLeft, status, repeatText, whenText, alertText, lastPaid, expected,
    upcoming, overview, calendar, alerts, applyOp, snapshot,
  };
});
