// Bills and recharges, the PC side. The list (bills.json) lives on this PC; the PC page and the
// phones send small changes, the PC applies them and sends the whole list to everyone. Phones
// schedule their own reminders from it (so they come away from home too); the PC shows the same
// reminders as desktop notifications. Nothing reads SMS or mail, and nothing goes to the internet.
const crypto = require('node:crypto');
const B = require('./web/bills.js');

/** A reminder older than this when the PC first sees it is skipped (the next day's one will come). */
const STALE_MS = 18 * 3600e3;

function setupBills({ web, push, notify, settings, load, save, onOpen }) {
  let h = B.sanitize(load('bills.json', B.empty()));
  // Reminders already shown on this PC: { key: shownAt }.
  let seen = load('bills-seen.json', {});
  if (!seen || typeof seen !== 'object') seen = {};
  let saveTimer = null;
  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => save('bills.json', h), 250); };
  const me = () => settings().deviceName || 'PC';
  const clients = () => web()?.clientList() || [];
  const state = () => ({ h, pc: me() });

  function change(op, who) {
    const r = B.applyOp(h, op, who, Date.now(), () => crypto.randomBytes(6).toString('hex'));
    if (r.error) throw new Error(r.error);
    if (r.changed) {
      h = r.h;
      persist();
      const w = web();
      // The reminders go along for a phone whose page is asleep: its app sets the alarms itself.
      const alerts = B.alerts(h, Date.now(), { lang: B.langOf(settings().language) });
      for (const c of clients()) w?.sendPhone(c.id, { type: 'bills-state', h, alerts });
      push('bills', { type: 'state', h });
    }
    return h;
  }

  /** Shows the reminders that are due now (one per bill: the newest). Returns what it showed. */
  function remind(now = Date.now()) {
    const lang = B.langOf(settings().language);
    const due = B.alerts(h, now, { lang, ahead: 1 }).filter((a) => a.at <= now && a.at > now - STALE_MS && !seen[a.key]);
    const newest = new Map();
    for (const a of due) newest.set(a.bid, a);
    const shown = [...newest.values()];
    for (const a of due) seen[a.key] = now;
    for (const a of shown) notify(`🧾 ${a.title}`, a.text, () => onOpen?.());
    if (due.length) {
      // Forget keys older than two weeks.
      for (const [k, t] of Object.entries(seen)) if (now - t > 14 * 86400e3) delete seen[k];
      save('bills-seen.json', seen);
    }
    return shown;
  }

  // ---- from a phone (POST /api/phone {type:'bills'}) ----
  function onPhone(m) {
    const d = m?.data && typeof m.data === 'object' ? m.data : {};
    const from = { id: m.from.id, name: m.from.name };
    const reply = (x) => web()?.sendPhone(from.id, { type: 'bills-reply', rid: String(d.rid || ''), ...x });
    try {
      if (d.op === 'state') reply({ ok: true, h, pc: me() });
      else if (d.op === 'change') reply({ ok: true, h: change(d.change, from.name) });
      else reply({ ok: false, error: 'This PC’s DropWave needs an update for that' });
    } catch (e) { reply({ ok: false, error: e.message, h }); }
  }

  let timer = null;
  function register() {
    const { ipcMain } = require('electron');
    ipcMain.handle('bills:state', () => state());
    ipcMain.handle('bills:change', (_e, op) => change(op, me()));
    // Look a little after start, then every ten minutes (cheap: a few dates compared).
    setTimeout(() => remind(), 20e3).unref?.();
    timer = setInterval(() => remind(), 10 * 60e3);
    timer.unref?.();
  }

  return { register, onPhone, change, state, remind, stop: () => clearInterval(timer) };
}

module.exports = { setupBills };
