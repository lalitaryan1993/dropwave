// Roz ka hisab: the daily register for milk, the maid, the newspaper, water cans and tuition.
// Shared by the PC (Node and the React page) and the phone page. The register lives on the PC
// (hisab.json); phones send small changes. Nothing leaves the home Wi-Fi.
//
// Model
//   services: [{ id, name, kind: 'daily'|'monthly', icon, unit, usual, step, days: [0..6],
//                rates: [{ from: 'YYYY-MM', rate }], freeLeaves, person, start: 'YYYY-MM-DD', archived }]
//     daily   = paid per unit (₹/L, ₹/can, ₹/paper); `usual` units come on each day in `days`.
//     monthly = a fixed amount a month (maid, cook, tuition); a day marked 0 is a leave, and leaves
//               above `freeLeaves` are cut at (amount / days in the month).
//   marks:    { 'YYYY-MM-DD': { [serviceId]: qty } }   only the days that differ from the usual
//   paid:     [{ id, sid, month: 'YYYY-MM', amount, at, by, note }]
(function (root, make) {
  const m = make();
  if (root) root.DWHisab = m;
  if (typeof module === 'object' && module.exports) module.exports = m;
})(typeof self !== 'undefined' ? self : this, function () {
  const KINDS = ['daily', 'monthly'];
  const ICONS = ['milk', 'maid', 'paper', 'water', 'tuition', 'cook', 'car', 'other'];
  const MAX_SERVICES = 20;
  const MAX_PAID = 2000;

  /** Ready-made services: one tap fills the form. */
  const TEMPLATES = [
    { icon: 'milk', hi: 'दूध', en: 'Milk', kind: 'daily', unit: 'L', usual: 1, step: 0.5, rate: 64 },
    { icon: 'maid', hi: 'कामवाली', en: 'Maid', kind: 'monthly', rate: 3000, freeLeaves: 2 },
    { icon: 'paper', hi: 'अख़बार', en: 'Newspaper', kind: 'daily', unit: 'paper', usual: 1, step: 1, rate: 7 },
    { icon: 'water', hi: 'पानी की कैन', en: 'Water can', kind: 'daily', unit: 'can', usual: 1, step: 1, rate: 30 },
    { icon: 'tuition', hi: 'ट्यूशन', en: 'Tuition', kind: 'monthly', rate: 1500, freeLeaves: 31 },
    { icon: 'cook', hi: 'खाना बनाने वाली', en: 'Cook', kind: 'monthly', rate: 4000, freeLeaves: 2 },
    { icon: 'car', hi: 'गाड़ी धुलाई', en: 'Car wash', kind: 'monthly', rate: 500, freeLeaves: 4 },
  ];
  // ---------- languages ----------
  // Bills and shared text come in these languages; anything missing falls back to English.
  // A new language = one more block here (and its strings in translate.js for the screens).
  const LANGS = [{ id: 'en', name: 'English' }, { id: 'hi', name: 'हिंदी' }];
  const TEXT = {
    en: {
      title: 'Daily register', total: 'Total', missed: 'Didn’t come', day: (n) => (n === 1 ? 'day' : 'days'), monthly: 'Monthly',
      leaves: 'Leaves', cut: 'cut', amount: 'Amount', paid: 'Paid', earlier: 'Earlier due', toPay: 'To pay', notCut: 'not cut', free: 'free',
      usual: 'Usual', came: 'came', leaveMark: 'L', leaveKey: 'L = leave', footer: 'Made with DropWave · no ads', locale: 'en-IN',
      months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
      week: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
    },
    hi: {
      title: 'रोज़ का हिसाब', total: 'कुल', missed: 'नहीं आया', day: () => 'दिन', monthly: 'महीने का',
      leaves: 'छुट्टी', cut: 'कटे', amount: 'बनता है', paid: 'दे दिए', earlier: 'पिछला बाकी', toPay: 'देना है', notCut: 'कटती नहीं', free: 'माफ़',
      usual: 'रोज़', came: 'आई', leaveMark: 'छु', leaveKey: 'छु = छुट्टी', footer: 'DropWave से बना · बिना विज्ञापन', locale: 'hi-IN',
      months: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
      week: ['रवि', 'सोम', 'मंगल', 'बुध', 'गुरु', 'शुक्र', 'शनि'],
    },
  };
  const langOf = (lang) => (TEXT[lang] ? lang : 'en');
  const tx = (lang) => ({ ...TEXT.en, ...TEXT[langOf(lang)] });
  /** A ready-made service's name in a language (English when it has none). */
  const tplName = (t, lang) => t[langOf(lang)] || t.en;

  const UNITS = { L: { en: 'L', hi: 'लीटर' }, can: { en: 'can', hi: 'कैन' }, paper: { en: 'paper', hi: 'अख़बार' }, kg: { en: 'kg', hi: 'किलो' }, unit: { en: 'unit', hi: 'नग' } };

  // ---------- dates (local, 'YYYY-MM-DD') ----------
  const two = (n) => String(n).padStart(2, '0');
  const ymd = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const today = (now) => ymd(now instanceof Date ? now : new Date(now || Date.now()));
  const isDay = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00'));
  const isMonth = (s) => typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
  const monthOf = (day) => day.slice(0, 7);
  const daysIn = (month) => { const [y, m] = month.split('-').map(Number); return new Date(y, m, 0).getDate(); };
  const weekday = (day) => new Date(day + 'T00:00:00').getDay();
  const addMonths = (month, n) => { const [y, m] = month.split('-').map(Number); const d = new Date(y, m - 1 + n, 1); return `${d.getFullYear()}-${two(d.getMonth() + 1)}`; };
  const monthDays = (month) => Array.from({ length: daysIn(month) }, (_, i) => `${month}-${two(i + 1)}`);
  const monthName = (month, lang) => { const [y, m] = month.split('-').map(Number); return `${tx(lang).months[m - 1]} ${y}`; };

  // ---------- money and numbers ----------
  const round2 = (n) => Math.round(n * 100) / 100;
  const num = (v, min, max, dflt) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : dflt; };
  /** ₹ in the Indian way: 1,23,456 (paise only when there are some). */
  function rupees(n) {
    const neg = n < 0; n = Math.abs(round2(n));
    const [i, f] = n.toFixed(2).split('.');
    const last3 = i.slice(-3), rest = i.slice(0, -3);
    const s = (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' : '') + last3;
    return `${neg ? '−' : ''}₹${s}${f === '00' ? '' : '.' + f}`;
  }
  const qtyText = (q) => (Number.isInteger(q) ? String(q) : String(round2(q)));
  const unitText = (svc, q, lang) => {
    const u = UNITS[svc.unit]; if (!u) return qtyText(q);
    if (langOf(lang) !== 'en' && u[langOf(lang)]) return `${qtyText(q)} ${u[langOf(lang)]}`;
    return `${qtyText(q)} ${u.en}${q !== 1 && svc.unit !== 'L' && svc.unit !== 'kg' ? 's' : ''}`;
  };

  // ---------- cleaning ----------
  const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const isId = (s) => typeof s === 'string' && /^[a-z0-9]{2,24}$/i.test(s);

  function cleanService(x, prev) {
    const s = { ...(prev || {}) };
    const kind = KINDS.includes(x.kind) ? x.kind : (s.kind || 'daily');
    s.kind = kind;
    if ('name' in x || !prev) s.name = clip(x.name, 40);
    if (!s.name) return { error: 'Give it a name, like “Doodh”' };
    if ('icon' in x || !prev) s.icon = ICONS.includes(x.icon) ? x.icon : 'other';
    if ('person' in x || !prev) s.person = clip(x.person, 40);
    if (kind === 'daily') {
      if ('unit' in x || !s.unit) s.unit = UNITS[x.unit] ? x.unit : (s.unit && UNITS[s.unit] ? s.unit : 'unit');
      if ('usual' in x || s.usual == null) s.usual = round2(num(x.usual, 0, 99, 1));
      if ('step' in x || s.step == null) s.step = round2(num(x.step, 0.25, 10, s.unit === 'L' ? 0.5 : 1));
      if ('days' in x || !s.days) {
        const d = Array.isArray(x.days) ? [...new Set(x.days.map(Number).filter((n) => n >= 0 && n <= 6))].sort() : [0, 1, 2, 3, 4, 5, 6];
        s.days = d;
      }
      delete s.freeLeaves;
    } else {
      if ('freeLeaves' in x || s.freeLeaves == null) s.freeLeaves = Math.round(num(x.freeLeaves, 0, 31, 2));
      if ('days' in x || !s.days) s.days = Array.isArray(x.days) ? [...new Set(x.days.map(Number).filter((n) => n >= 0 && n <= 6))].sort() : [0, 1, 2, 3, 4, 5, 6];
      delete s.unit; delete s.usual; delete s.step;
    }
    if (!s.days.length) return { error: 'Pick at least one day of the week' };
    if (!prev) s.start = isDay(x.start) ? x.start : null;
    else if ('start' in x && isDay(x.start)) s.start = x.start;
    return { s };
  }

  function sanitize(h) {
    const out = { rev: Number.isFinite(+h?.rev) ? +h.rev : 0, services: [], marks: {}, paid: [] };
    const seen = new Set();
    for (const x of Array.isArray(h?.services) ? h.services : []) {
      if (!x || !isId(x.id) || seen.has(x.id)) continue;
      const r = cleanService(x, null);
      if (r.error) continue;
      const rates = (Array.isArray(x.rates) ? x.rates : []).filter((r) => r && isMonth(r.from) && Number.isFinite(+r.rate) && +r.rate >= 0)
        .map((r) => ({ from: r.from, rate: round2(+r.rate) })).sort((a, b) => a.from.localeCompare(b.from));
      if (!rates.length) continue;
      seen.add(x.id);
      out.services.push({ id: x.id, ...r.s, start: isDay(x.start) ? x.start : `${rates[0].from}-01`, rates, archived: !!x.archived });
    }
    if (h?.marks && typeof h.marks === 'object') {
      for (const [day, row] of Object.entries(h.marks)) {
        if (!isDay(day) || !row || typeof row !== 'object') continue;
        const r = {};
        for (const [sid, q] of Object.entries(row)) if (seen.has(sid) && Number.isFinite(+q) && +q >= 0 && +q <= 99) r[sid] = round2(+q);
        if (Object.keys(r).length) out.marks[day] = r;
      }
    }
    for (const p of Array.isArray(h?.paid) ? h.paid : []) {
      if (!p || !isId(p.id) || !seen.has(p.sid) || !isMonth(p.month) || !(+p.amount > 0)) continue;
      out.paid.push({ id: p.id, sid: p.sid, month: p.month, amount: round2(+p.amount), at: +p.at || 0, by: clip(p.by, 40), note: clip(p.note, 60) });
    }
    out.paid = out.paid.slice(-MAX_PAID);
    return out;
  }
  const empty = () => ({ rev: 0, services: [], marks: {}, paid: [] });

  // ---------- reading the register ----------
  const svcOf = (h, sid) => h.services.find((s) => s.id === sid);
  /** The rate that applies in a month (the last change on or before it). */
  function rateFor(svc, month) {
    let r = svc.rates[0]?.rate || 0;
    for (const x of svc.rates) if (x.from <= month) r = x.rate;
    return r;
  }
  /** One day of one service: { qty, usual, scheduled, marked, future, before } */
  function dayInfo(h, svc, day, now) {
    const t = today(now);
    const scheduled = svc.days.includes(weekday(day));
    const usual = svc.kind === 'daily' ? (scheduled ? svc.usual : 0) : (scheduled ? 1 : 0);
    const m = h.marks[day]?.[svc.id];
    const before = !!svc.start && day < svc.start;
    const future = day > t;
    const qty = before || future ? 0 : (m != null ? m : usual);
    return { day, qty, usual, scheduled, marked: m != null, future, before };
  }

  /**
   * The bill for one service and month (days after today don't count yet).
   * daily:   { qty, days (came), missed, extra, rate, amount }
   * monthly: { leaves, freeLeaves, cutDays, perDay, rate, amount, present }
   * both:    { paid, due, previous (unpaid from earlier months), payments, days: [dayInfo] }
   */
  function bill(h, sid, month, now) {
    const svc = svcOf(h, sid);
    if (!svc) return null;
    const b = core(h, svc, month, now);
    b.previous = previousDue(h, svc, month, now);
    b.total = round2(b.due + b.previous);
    return b;
  }

  function core(h, svc, month, now) {
    const sid = svc.id;
    const rate = rateFor(svc, month);
    const days = monthDays(month).map((d) => dayInfo(h, svc, d, now));
    const live = days.filter((d) => !d.future && !d.before);
    const b = { sid, month, kind: svc.kind, rate, days };
    const t = today(now);
    const started = svc.start ? monthOf(svc.start) <= month : true;
    const begun = month <= monthOf(t) && started;
    if (svc.kind === 'daily') {
      b.qty = round2(live.reduce((a, d) => a + d.qty, 0));
      b.came = live.filter((d) => d.qty > 0).length;
      b.missed = live.filter((d) => d.scheduled && d.qty === 0).length;
      b.extra = live.filter((d) => d.qty > d.usual && d.usual > 0).length;
      b.amount = round2(b.qty * rate);
    } else {
      const n = daysIn(month);
      b.leaves = live.filter((d) => d.scheduled && d.qty === 0).length;
      b.present = live.filter((d) => d.scheduled && d.qty > 0).length;
      b.freeLeaves = svc.freeLeaves;
      b.cutDays = Math.max(0, b.leaves - svc.freeLeaves);
      b.perDay = round2(rate / n);
      // Part month: the first month counts from the start day.
      let base = rate;
      if (svc.start && monthOf(svc.start) === month) base = round2(rate * (n - Number(svc.start.slice(8)) + 1) / n);
      b.base = begun ? base : 0;
      b.amount = begun ? Math.max(0, round2(base - b.cutDays * b.perDay)) : 0;
    }
    b.payments = h.paid.filter((p) => p.sid === sid && p.month === month).sort((a, c) => a.at - c.at);
    b.paid = round2(b.payments.reduce((a, p) => a + p.amount, 0));
    b.due = round2(b.amount - b.paid);
    return b;
  }

  /** What is still unpaid from the months before this one (since the service started, 24 at most). */
  function previousDue(h, svc, month, now) {
    const first = svc.start ? monthOf(svc.start) : month;
    let sum = 0;
    for (let m = addMonths(month, -1), i = 0; m >= first && i < 24; m = addMonths(m, -1), i++) {
      const b = core(h, svc, m, now);
      sum += b.due;
    }
    return round2(sum);
  }

  /** A short summary for every active service in a month (for the list and the phone). */
  function summary(h, month, now) {
    return h.services.filter((s) => !s.archived).map((s) => {
      const b = bill(h, s.id, month, now);
      return { id: s.id, name: s.name, icon: s.icon, kind: s.kind, unit: s.unit, qty: b.qty, came: b.came, missed: b.missed, leaves: b.leaves,
        present: b.present, amount: b.amount, paid: b.paid, due: b.due, previous: b.previous, total: b.total, rate: b.rate };
    });
  }

  // ---------- changes ----------
  /**
   * Applies one change. Returns { h, changed, error }. op is one of:
   *  { op:'addService', service }           service = { name, kind, icon, unit, usual, step, days, rate, freeLeaves, person, start }
   *  { op:'editService', id, service }      rate here starts from `rateFrom` (a month; default this month)
   *  { op:'archive', id, archived }         hide or bring back
   *  { op:'removeService', id }             with its marks and payments
   *  { op:'restore', service, marks, paid } undo of removeService
   *  { op:'mark', sid, day, qty }           qty = null → back to the usual
   *  { op:'pay', sid, month, amount, note } / { op:'unpay', id }
   */
  function applyOp(h, op, who = '', now = Date.now(), newId = () => Math.random().toString(36).slice(2, 12)) {
    const no = (error) => ({ h, changed: false, error });
    if (!op || typeof op !== 'object') return no('Nothing to change');
    const t = today(now);
    const next = { ...h, services: h.services.slice(), marks: { ...h.marks }, paid: h.paid.slice() };
    const done = () => { next.rev = (h.rev || 0) + 1; return { h: next, changed: true }; };
    switch (op.op) {
      case 'addService': {
        if (h.services.filter((s) => !s.archived).length >= MAX_SERVICES) return no('That’s the most the register can keep');
        const x = op.service || {};
        const r = cleanService(x, null);
        if (r.error) return no(r.error);
        const rate = num(x.rate, 0, 1e6, NaN);
        if (!Number.isFinite(rate)) return no(r.s.kind === 'daily' ? 'Put the rate, like ₹64 a litre' : 'Put the amount for a month');
        const start = isDay(x.start) ? x.start : `${monthOf(t)}-01`;
        next.services.push({ id: newId(), ...r.s, start, rates: [{ from: monthOf(start), rate: round2(rate) }], archived: false });
        return done();
      }
      case 'editService': {
        const i = h.services.findIndex((s) => s.id === op.id);
        if (i < 0) return no('That one isn’t in the register any more');
        const prev = h.services[i];
        const x = op.service || {};
        const r = cleanService({ ...x, kind: prev.kind }, prev);
        if (r.error) return no(r.error);
        const s = { ...prev, ...r.s };
        if ('rate' in x) {
          const rate = num(x.rate, 0, 1e6, NaN);
          if (!Number.isFinite(rate)) return no('Put a rate');
          const from = isMonth(x.rateFrom) ? x.rateFrom : monthOf(t);
          if (rateFor(prev, from) !== round2(rate)) {
            s.rates = prev.rates.filter((q) => q.from !== from).concat({ from, rate: round2(rate) }).sort((a, b) => a.from.localeCompare(b.from));
            // A rate that starts before the first month moves the first one.
            if (s.rates[0].from > from) s.rates[0].from = from;
          }
        }
        next.services[i] = s;
        return done();
      }
      case 'archive': {
        const i = h.services.findIndex((s) => s.id === op.id);
        if (i < 0) return no('That one isn’t in the register any more');
        next.services[i] = { ...h.services[i], archived: op.archived !== false };
        return done();
      }
      case 'removeService': {
        if (!svcOf(h, op.id)) return no('That one isn’t in the register any more');
        next.services = h.services.filter((s) => s.id !== op.id);
        for (const [d, row] of Object.entries(next.marks)) if (op.id in row) { const r = { ...row }; delete r[op.id]; if (Object.keys(r).length) next.marks[d] = r; else delete next.marks[d]; }
        next.paid = h.paid.filter((p) => p.sid !== op.id);
        return done();
      }
      case 'restore': {
        const s = op.service;
        if (!s || !isId(s.id) || svcOf(h, s.id)) return no('Can’t bring that back');
        const merged = sanitize({ services: [s], marks: Object.fromEntries(Object.entries(op.marks || {}).map(([d, q]) => [d, { [s.id]: q }])), paid: op.paid || [] });
        if (!merged.services.length) return no('Can’t bring that back');
        next.services.push(merged.services[0]);
        for (const [d, row] of Object.entries(merged.marks)) next.marks[d] = { ...(next.marks[d] || {}), ...row };
        next.paid = next.paid.concat(merged.paid);
        return done();
      }
      case 'mark': {
        const svc = svcOf(h, op.sid);
        if (!svc) return no('That one isn’t in the register any more');
        if (!isDay(op.day)) return no('Pick a day');
        if (op.day > t) return no('That day hasn’t come yet');
        const row = { ...(h.marks[op.day] || {}) };
        const info = dayInfo(h, svc, op.day, now);
        if (op.qty == null || (svc.kind === 'daily' ? round2(+op.qty) === info.usual : (+op.qty > 0 ? 1 : 0) === info.usual)) {
          if (!(svc.id in row)) return { h, changed: false };
          delete row[svc.id];
        } else {
          const q = svc.kind === 'daily' ? round2(num(op.qty, 0, 99, NaN)) : (+op.qty > 0 ? 1 : 0);
          if (!Number.isFinite(q)) return no('Put a number');
          if (row[svc.id] === q) return { h, changed: false };
          row[svc.id] = q;
        }
        if (Object.keys(row).length) next.marks[op.day] = row; else delete next.marks[op.day];
        // Marking a day before the start moves the start back.
        if (svc.start && op.day < svc.start && op.qty != null) next.services = next.services.map((s) => (s.id === svc.id ? { ...s, start: op.day } : s));
        return done();
      }
      case 'pay': {
        const svc = svcOf(h, op.sid);
        if (!svc) return no('That one isn’t in the register any more');
        if (!isMonth(op.month)) return no('Pick a month');
        const amount = round2(num(op.amount, 0, 1e7, 0));
        if (!(amount > 0)) return no('Put the amount you paid');
        next.paid.push({ id: newId(), sid: svc.id, month: op.month, amount, at: +now || Date.now(), by: clip(who, 40), note: clip(op.note, 60) });
        next.paid = next.paid.slice(-MAX_PAID);
        return done();
      }
      case 'unpay': {
        if (!h.paid.some((p) => p.id === op.id)) return { h, changed: false };
        next.paid = h.paid.filter((p) => p.id !== op.id);
        return done();
      }
      default: return no('Unknown change');
    }
  }

  /** Everything about one service, for undo after removeService. */
  function snapshot(h, sid) {
    const service = svcOf(h, sid);
    if (!service) return null;
    const marks = {};
    for (const [d, row] of Object.entries(h.marks)) if (sid in row) marks[d] = row[sid];
    return { op: 'restore', service, marks, paid: h.paid.filter((p) => p.sid === sid) };
  }

  // ---------- sharing and printing ----------
  /** A WhatsApp-friendly text bill. */
  function billText(h, sid, month, now, lang) {
    const svc = svcOf(h, sid); const b = bill(h, sid, month, now);
    if (!svc || !b) return '';
    const T = tx(lang);
    const L = [`${svc.name}${svc.person ? ` · ${svc.person}` : ''} — ${monthName(month, lang)}`];
    if (svc.kind === 'daily') {
      L.push(`${T.total}: ${unitText(svc, b.qty, lang)} × ${rupees(b.rate)} = ${rupees(b.amount)}`);
      if (b.missed) L.push(`${T.missed}: ${b.missed} ${T.day(b.missed)} (${b.days.filter((d) => !d.future && !d.before && d.scheduled && d.qty === 0).map((d) => Number(d.day.slice(8))).join(', ')})`);
    } else {
      L.push(`${T.monthly}: ${rupees(b.base)}`);
      L.push(`${T.leaves}: ${b.leaves}${b.cutDays ? ` (${b.cutDays} × ${rupees(b.perDay)} ${T.cut})` : ''}`);
      L.push(`${T.amount}: ${rupees(b.amount)}`);
    }
    if (b.paid) L.push(`${T.paid}: ${rupees(b.paid)}`);
    if (b.previous) L.push(`${T.earlier}: ${rupees(b.previous)}`);
    L.push(`${T.toPay}: ${rupees(Math.max(0, b.total))}`);
    return L.join('\n');
  }

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const WEEK_EN = TEXT.en.week;

  /**
   * A printable A5 bill (one page per service) as a full HTML document. sids = which services.
   * Self-contained: no scripts, no network; prints in black and white just as well.
   */
  function billHtml(h, sids, month, now, { lang = 'en', home = '' } = {}) {
    const T = tx(lang);
    const week = T.week;
    const pages = sids.map((sid) => {
      const svc = svcOf(h, sid); const b = bill(h, sid, month, now);
      if (!svc || !b) return '';
      const lead = (weekday(`${month}-01`) + 6) % 7; // weeks start on Monday
      const cells = [];
      for (let i = 0; i < lead; i++) cells.push('<td class="o"></td>');
      for (const d of b.days) {
        const n = Number(d.day.slice(8));
        let v = '', cls = '';
        if (d.future || d.before) cls = 'o';
        else if (svc.kind === 'daily') { v = d.qty ? qtyText(d.qty) : '✕'; cls = d.qty === 0 ? (d.scheduled ? 'x' : 'o') : d.qty > d.usual ? 'p' : ''; }
        else { v = !d.scheduled ? '–' : d.qty ? '✓' : T.leaveMark; cls = !d.scheduled ? 'o' : d.qty ? '' : 'x'; }
        cells.push(`<td class="${cls}"><i>${n}</i><b>${esc(v)}</b></td>`);
      }
      while (cells.length % 7) cells.push('<td class="o"></td>');
      const rows = [];
      for (let i = 0; i < cells.length; i += 7) rows.push(`<tr>${cells.slice(i, i + 7).join('')}</tr>`);
      const heads = [1, 2, 3, 4, 5, 6, 0].map((i) => `<th>${week[i]}</th>`).join('');
      const lines = [];
      if (svc.kind === 'daily') {
        lines.push([T.total, `${unitText(svc, b.qty, lang)} × ${rupees(b.rate)}`, rupees(b.amount)]);
        if (b.missed) lines.push([T.missed, `${b.missed} ${T.day(b.missed)}`, '']);
      } else {
        lines.push([T.monthly, '', rupees(b.base)]);
        lines.push([T.leaves, `${b.leaves} (${b.freeLeaves >= 31 ? T.notCut : `${b.freeLeaves} ${T.free}`})`, b.cutDays ? `−${rupees(b.cutDays * b.perDay)}` : '']);
      }
      for (const p of b.payments) lines.push([T.paid, new Date(p.at).toLocaleDateString(T.locale, { day: 'numeric', month: 'long' }) + (p.note ? ` · ${p.note}` : ''), `−${rupees(p.amount)}`]);
      if (b.previous) lines.push([T.earlier, '', rupees(b.previous)]);
      return `<section class="pg">
  <header><div><h1>${esc(svc.name)}</h1><p>${esc(svc.person || '')}</p></div><div class="m"><b>${esc(monthName(month, lang))}</b><span>${esc(T.title)}${home ? ` · ${esc(home)}` : ''}</span></div></header>
  <table class="cal"><thead><tr>${heads}</tr></thead><tbody>${rows.join('')}</tbody></table>
  <p class="key">${svc.kind === 'daily' ? `${T.usual}: ${unitText(svc, svc.usual, lang)} · ✕ ${T.missed}` : `✓ ${T.came} · ${T.leaveKey}`}</p>
  <table class="sum">${lines.map(([a, m, v]) => `<tr><td>${esc(a)}</td><td>${esc(m)}</td><td>${esc(v)}</td></tr>`).join('')}
  <tr class="t"><td>${T.toPay}</td><td></td><td>${rupees(Math.max(0, b.total))}</td></tr></table>
  <footer>${T.footer}</footer>
</section>`;
    }).join('');
    return `<!doctype html><html lang="${langOf(lang)}"><meta charset="utf-8"><title>${esc(monthName(month, lang))}</title><style>
@page { size: A5; margin: 10mm }
* { box-sizing: border-box }
body { margin: 0; font: 11pt/1.35 "Segoe UI", "Nirmala UI", "Noto Sans Devanagari", system-ui, sans-serif; color: #1c1917 }
.pg { break-after: page; display: flex; flex-direction: column; min-height: 188mm }
.pg:last-child { break-after: auto }
header { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2.5pt solid #c4562f; padding-bottom: 3mm; margin-bottom: 4mm }
h1 { margin: 0; font-size: 20pt; letter-spacing: -.01em }
header p { margin: 1mm 0 0; color: #78716c }
.m { text-align: right } .m b { display: block; font-size: 13pt } .m span { color: #78716c; font-size: 9pt }
.cal { width: 100%; border-collapse: collapse; table-layout: fixed }
.cal th { font-size: 8pt; font-weight: 600; color: #78716c; padding: 1mm 0; text-transform: uppercase; letter-spacing: .04em }
.cal td { border: .5pt solid #d6d3d1; height: 12mm; vertical-align: top; padding: 1mm 1.4mm; position: relative }
.cal td i { font-style: normal; font-size: 7.5pt; color: #a8a29e }
.cal td b { display: block; text-align: center; font-size: 12pt; margin-top: .5mm }
.cal td.x b { color: #b42318 } .cal td.p b { color: #1f7a4d } .cal td.o { background: #fafaf9 } .cal td.o b { color: #d6d3d1 }
.key { font-size: 8pt; color: #78716c; margin: 1.5mm 0 4mm }
.sum { width: 100%; border-collapse: collapse; margin-top: auto }
.sum td { padding: 1.6mm 0; border-bottom: .5pt solid #e7e5e4 } .sum td:nth-child(2) { color: #78716c } .sum td:last-child { text-align: right; font-variant-numeric: tabular-nums }
.sum tr.t td { border-bottom: 0; border-top: 1.5pt solid #1c1917; font-weight: 700; font-size: 14pt; padding-top: 2.5mm }
footer { margin-top: 4mm; font-size: 7.5pt; color: #a8a29e; text-align: center }
</style><body>${pages}</body></html>`;
  }

  return {
    KINDS, ICONS, TEMPLATES, UNITS, MAX_SERVICES,
    LANGS, langOf, tplName, weekNames: (lang) => tx(lang).week, MONTHS_EN: TEXT.en.months, WEEK_EN,
    today, isDay, isMonth, monthOf, daysIn, weekday, addMonths, monthDays, monthName,
    rupees, qtyText, unitText, round2,
    empty, sanitize, rateFor, dayInfo, bill, summary, applyOp, snapshot, billText, billHtml,
  };
});
