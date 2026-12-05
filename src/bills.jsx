// Bills and recharges: electricity, mobile and DTH recharges, Wi-Fi, rent, EMIs, insurance, fees.
// The list lives on this PC (bills.json); every phone sees it and reminds on its own, even away
// from home. Reminders come only from what the family adds here: nothing reads SMS or mail.
// Shared logic (dates, repeats, reminders): electron/web/bills.js, the same on the phone.
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Zap, Smartphone, SatelliteDish, Wifi, Flame, Droplets, House, CreditCard, Landmark, Umbrella, GraduationCap, Receipt,
  Plus, ChevronLeft, ChevronRight, X, Check, Loader2, ShieldCheck, RotateCcw, Pencil, Trash2, BellRing, CalendarClock, Wallet, AlarmClock,
} from 'lucide-react';
import '../electron/web/bills.js';
import { api } from './lib.js';
import { Button } from './components.jsx';
import { useAppLang } from './ghar.jsx';

const B = window.DWBills;
const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
export const BILL_ICON = {
  power: [Zap, '#d97706'], mobile: [Smartphone, '#2563eb'], dth: [SatelliteDish, '#7c3aed'], internet: [Wifi, '#0891b2'],
  gas: [Flame, '#ea580c'], water: [Droplets, '#0284c7'], rent: [House, '#0f766e'], card: [CreditCard, '#be185d'],
  loan: [Landmark, '#4f46e5'], insurance: [Umbrella, '#059669'], school: [GraduationCap, '#9333ea'], other: [Receipt, '#64748b'],
};
const iconOf = (kind) => BILL_ICON[kind] || BILL_ICON.other;
/** The app language now (components that read it also call useAppLang, so they redraw). */
const AL = () => window.DWTranslate?.get?.() || 'en';
/** "December 2026" (or just "December") in the app's language. */
const monthTitle = (m, year = true) => { const [y, n] = m.split('-').map(Number); return new Date(y, n - 1, 1).toLocaleDateString(`${B.langOf(AL())}-IN`, year ? { month: 'long', year: 'numeric' } : { month: 'long' }); };
const addMonth = (m, n) => B.addMonthsOn(`${m}-01`, n, 1).slice(0, 7);

function useBills() {
  const [h, setH] = useState(null);
  useEffect(() => {
    let live = true;
    api.billsState?.().then((s) => live && setH(s.h)).catch(() => live && setH(B.empty()));
    const off = api.onBills?.((m) => { if (m.type === 'state') setH(m.h); });
    return () => { live = false; off?.(); };
  }, []);
  return [h, setH];
}

export function BillsView({ toast }) {
  useAppLang();
  const [h, setH] = useBills();
  const [form, setForm] = useState(null); // { template } | { edit: bill }
  const [paying, setPaying] = useState(null); // a row from B.upcoming
  const [snack, setSnack] = useState(null); // { text, undo }
  const now = Date.now();

  const op = async (o) => {
    try { setH(await api.billsChange(o)); return true; } catch (e) { toast(clean(e), 'error'); return false; }
  };
  const showSnack = (s) => { setSnack(s); setTimeout(() => setSnack((x) => (x === s ? null : x)), 7000); };
  const list = useMemo(() => (h ? B.upcoming(h, now) : []), [h]);
  const ov = useMemo(() => (h ? B.overview(h, now) : null), [h]);

  if (!h) return <div className="grid h-full place-items-center text-muted"><Loader2 className="h-5 w-5 animate-spin" /></div>;

  const groups = [
    ['late', 'Late', list.filter((x) => x.status === 'late')],
    ['today', 'Due today', list.filter((x) => x.status === 'today')],
    ['soon', 'Coming up', list.filter((x) => x.status === 'soon' || (x.status === 'later' && x.days <= 7))],
    ['later', 'Later', list.filter((x) => x.status === 'later' && x.days > 7)],
  ].filter((g) => g[2].length);

  const pay = async (row, amount) => {
    if (!(await op({ op: 'pay', id: row.b.id, amount }))) return;
    setPaying(null);
    const next = B.nextDue(row.b);
    const fresh = await api.billsState();
    const rec = B.lastPaid(fresh.h, row.b.id);
    showSnack({ text: next ? `${row.b.name} paid · next on ${B.dateText(next, AL())}` : `${row.b.name} paid`, undo: rec && { op: 'unpay', id: rec.id } });
  };
  const remove = async (b) => {
    const snap = B.snapshot(h, b.id);
    if (await op({ op: 'remove', id: b.id })) { setForm(null); showSnack({ text: `Removed “${b.name}”`, undo: snap }); }
  };

  return (
    <div className="bills h-full overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-7 pb-10 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight">Bills and recharges</h1>
            <p className="mt-0.5 text-[13px] text-muted">Electricity, recharges, rent, EMIs: every phone at home reminds before the date.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 text-[12px] text-muted md:flex"><ShieldCheck className="h-3.5 w-3.5 text-good" /> Never reads your SMS</span>
            {list.length > 0 && <Button variant="primary" className="bills-ink" onClick={() => setForm({ template: null })}><Plus className="h-4 w-4" /> Add a bill</Button>}
          </div>
        </div>

        {list.length === 0 && !h.paid.length ? (
          <Start onPick={(t) => setForm({ template: t })} />
        ) : (
          <div className="@container mt-6">
            <div className="grid gap-3 @[620px]:grid-cols-3">
              <Stat tone="late" Icon={AlarmClock} label="Late" value={ov.late ? H$(ov.lateAmount, ov.late) : 'Nothing late'} sub={ov.late ? (ov.late === 1 ? '1 bill' : `${ov.late} bills`) : 'All on time'} />
              <Stat tone="soon" Icon={CalendarClock} label="Next 7 days" value={ov.week ? H$(ov.weekAmount, ov.week) : 'Nothing due'} sub={ov.week ? (ov.week === 1 ? '1 bill' : `${ov.week} bills`) : 'A quiet week'} />
              <Stat tone="paid" Icon={Wallet} label={`Paid in ${monthTitle(B.today().slice(0, 7), false)}`} value={B.rupees(ov.paidMonthAmount)} sub={ov.paidMonth === 1 ? '1 payment' : `${ov.paidMonth} payments`} />
            </div>

            <div className="mt-5 grid items-start gap-5 @[900px]:grid-cols-[1fr_330px]">
              <div className="min-w-0 space-y-5">
                {groups.map(([id, title, rows]) => (
                  <section key={id}>
                    <h2 className={`bills-h ${id} mb-2 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[.08em]`}>{title}<span className="bills-count">{rows.length}</span></h2>
                    <div className="space-y-2">
                      {rows.map((row) => <BillRow key={row.b.id} row={row} onPay={() => setPaying(row)} onEdit={() => setForm({ edit: row.b })} />)}
                    </div>
                  </section>
                ))}
                {list.length === 0 && (
                  <div className="bills-card rounded-2xl p-6 text-center text-[13px] text-muted">No bills waiting. Add one to get reminders.</div>
                )}
                <button onClick={() => setForm({ template: null })} className="no-drag bills-add flex h-14 w-full items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-muted hover:text-fg">
                  <Plus className="h-4 w-4" /> Add electricity, recharge, rent…
                </button>
              </div>
              <aside className="min-w-0 space-y-4">
                <MonthCard h={h} onPick={(b) => setForm({ edit: b })} />
                <Paid h={h} op={op} />
                <div className="bills-card flex gap-3 rounded-2xl p-4 text-[12.5px] text-muted">
                  <BellRing className="mt-0.5 h-4 w-4 shrink-0" style={{ color: 'var(--b-acc)' }} />
                  <span>Reminders come at 9 in the morning on this PC and on every phone with DropWave, even away from home Wi-Fi. They stop once someone marks the bill paid.</span>
                </div>
              </aside>
            </div>
          </div>
        )}
      </div>

      <AnimatePresence>
        {form && <BillForm key="f" init={form} onClose={() => setForm(null)} onRemove={remove} />}
      </AnimatePresence>
      <AnimatePresence>
        {paying && <PaySheet key="p" row={paying} h={h} onClose={() => setPaying(null)} onPay={(a) => pay(paying, a)} />}
      </AnimatePresence>
      <AnimatePresence>
        {snack && (
          <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
            className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#14201e] px-4 py-2.5 text-[13px] text-white shadow-xl">
            <Check className="h-4 w-4 text-[#5eead4]" />
            {snack.text}
            {snack.undo && <button className="no-drag flex items-center gap-1 font-semibold text-[#5eead4]" onClick={async () => { if (await op(snack.undo)) setSnack(null); }}><RotateCcw className="h-3.5 w-3.5" /> Undo</button>}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
/** "₹15,349" or, when some bills have no amount yet, just the count. */
const H$ = (amount, count) => (amount > 0 ? B.rupees(amount) : count === 1 ? '1 bill' : `${count} bills`);

function Stat({ tone, Icon, label, value, sub }) {
  return (
    <div className={`bills-stat ${tone} flex items-center gap-3 rounded-2xl px-4 py-3`}>
      <span className="bills-stat-i grid h-10 w-10 shrink-0 place-items-center rounded-xl"><Icon className="h-[18px] w-[18px]" /></span>
      <div className="min-w-0">
        <div className="text-[11.5px] font-medium text-muted">{label}</div>
        <div className="bills-num truncate text-[19px] font-semibold leading-tight">{value}</div>
        <div className="text-[11.5px] text-muted">{sub}</div>
      </div>
    </div>
  );
}

function BillRow({ row, onPay, onEdit }) {
  const lang = useAppLang();
  const { b, status, amount } = row;
  const [Icon, hue] = iconOf(b.kind);
  const d = new Date(b.due + 'T00:00:00');
  return (
    <div style={{ '--t': hue }} className={`bills-row ${status} group flex items-stretch overflow-hidden rounded-2xl`}>
      <div className="bills-stub flex w-[74px] shrink-0 flex-col items-center justify-center py-2">
        <span className="bills-num text-[22px] font-bold leading-none">{d.getDate()}</span>
        <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-wide">{`${B.dateText(b.due, lang).split(' ')[1]} · ${B.weekdayText(b.due, lang)}`}</span>
      </div>
      <button onClick={onEdit} className="no-drag flex min-w-0 flex-1 items-center gap-3 px-4 py-3 text-left">
        <span className="bills-ti grid h-10 w-10 shrink-0 place-items-center rounded-xl"><Icon className="h-[18px] w-[18px]" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="truncate text-[14.5px] font-semibold">{b.name}</span>
            {b.recharge && <span className="bills-tag shrink-0 rounded-md px-1.5 py-px text-[10.5px] font-semibold">Recharge</span>}
          </span>
          <span className="block truncate text-[12px] text-muted">{[B.repeatText(b, lang), b.ref, b.person].filter(Boolean).join(' · ')}</span>
        </span>
        <span className="hidden shrink-0 text-right sm:block">
          <span className="bills-num block text-[15px] font-semibold">{amount != null ? B.rupees(amount) : '—'}</span>
          <span className={`bills-when ${status} block text-[12px] font-medium`}>{B.whenText(b, Date.now(), lang)}</span>
        </span>
        <Pencil className="h-3.5 w-3.5 shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-100" />
      </button>
      <div className="flex shrink-0 items-center pr-3">
        <button onClick={onPay} className="no-drag bills-pay flex h-9 items-center gap-1.5 rounded-xl px-3.5 text-[13px] font-semibold">
          <Check className="h-4 w-4" /> {b.recharge ? 'Recharged' : 'Paid'}
        </button>
      </div>
    </div>
  );
}

function PaySheet({ row, h, onClose, onPay }) {
  const lang = useAppLang();
  const { b } = row;
  const [amount, setAmount] = useState(row.amount != null ? String(row.amount) : '');
  const [busy, setBusy] = useState(false);
  const [Icon, hue] = iconOf(b.kind);
  const next = B.nextDue(b);
  const last = B.lastPaid(h, b.id);
  const go = async (e) => { e.preventDefault(); setBusy(true); await onPay(amount === '' ? null : Number(amount)); setBusy(false); };
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.form onSubmit={go} initial={{ y: 16, scale: .98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, opacity: 0 }}
        className="bills bills-sheet relative w-[400px] rounded-[22px] p-6 shadow-2xl" style={{ '--t': hue }}>
        <button type="button" aria-label="Close" onClick={onClose} className="no-drag absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)]"><X className="h-4 w-4" /></button>
        <div className="flex items-center gap-3">
          <span className="bills-ti grid h-11 w-11 place-items-center rounded-xl"><Icon className="h-5 w-5" /></span>
          <div>
            <h2 className="text-[17px] font-semibold">{b.recharge ? `${b.name} done?` : `Paid ${b.name}?`}</h2>
            <div className="text-[12.5px] text-muted">{`Due ${B.dateText(b.due, lang)} · ${B.whenText(b, Date.now(), lang)}`}</div>
          </div>
        </div>
        <label className="mt-5 block text-[12px] font-medium text-muted">Amount paid
          <div className="bills-money mt-1 flex h-14 items-center rounded-2xl px-4">
            <span className="text-[22px] font-semibold text-muted">₹</span>
            <input autoFocus inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder="0"
              className="no-drag bills-num ml-1 w-full bg-transparent text-[26px] font-semibold text-fg outline-none" />
          </div>
        </label>
        {last && <div className="mt-2 text-[12px] text-muted">{`Last time: ${last.amount != null ? B.rupees(last.amount) : 'no amount'} on ${B.dateText(B.today(last.at), lang)}`}</div>}
        <div className="bills-next mt-4 flex items-center gap-2 rounded-xl px-3 py-2.5 text-[12.5px]">
          <CalendarClock className="h-4 w-4 shrink-0" />
          {next ? (b.recharge ? `Next recharge by ${B.dateText(next, lang)}` : `Next one due ${B.dateText(next, lang)}`) : 'A one-time bill: it moves to Paid recently'}
        </div>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
          <Button variant="primary" className="bills-ink" type="submit" disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} {b.recharge ? 'Mark recharged' : 'Mark paid'}</Button>
        </div>
      </motion.form>
    </motion.div>
  );
}

function MonthCard({ h, onPick }) {
  const lang = useAppLang();
  const [month, setMonth] = useState(() => B.today().slice(0, 7));
  const cal = useMemo(() => B.calendar(h, month), [h, month]);
  const [y, m] = month.split('-').map(Number);
  const first = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday first
  const days = new Date(y, m, 0).getDate();
  const t = B.today();
  const [hover, setHover] = useState(null);
  const wk = B.weekNames(lang);
  const week = [1, 2, 3, 4, 5, 6, 0].map((i) => wk[i]);
  const shown = hover || Object.keys(cal).sort().find((d) => d >= t) || null;
  return (
    <div className="bills-card rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <div className="text-[13.5px] font-semibold">{monthTitle(month)}</div>
        <div className="flex">
          <button aria-label="Previous month" className="no-drag grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg" onClick={() => setMonth(addMonth(month, -1))}><ChevronLeft className="h-4 w-4" /></button>
          <button aria-label="Next month" className="no-drag grid h-7 w-7 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg" onClick={() => setMonth(addMonth(month, 1))}><ChevronRight className="h-4 w-4" /></button>
        </div>
      </div>
      <div className="mt-2 grid grid-cols-7 gap-1 text-center">
        {week.map((w) => <div key={w} className="text-[10.5px] font-medium text-muted">{w}</div>)}
        {Array.from({ length: first }, (_, i) => <div key={`e${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const d = `${month}-${String(i + 1).padStart(2, '0')}`;
          const items = cal[d] || [];
          const open = items.filter((b) => !b.paidOn);
          return (
            <button key={d} onMouseEnter={() => items.length && setHover(d)} onClick={() => open[0] && onPick(open[0])}
              className={`no-drag bills-cd relative flex h-9 flex-col items-center justify-center rounded-lg text-[12px] ${d === t ? 'today' : ''} ${open.length ? (d < t ? 'late' : 'due') : items.length ? 'paid' : ''}`}>
              {i + 1}
              {items.length > 0 && <span className="absolute bottom-1 flex gap-0.5">{items.slice(0, 3).map((b, k) => <i key={k} className="bills-dot" style={{ background: iconOf(b.kind)[1], opacity: b.paidOn ? .45 : 1 }} />)}</span>}
            </button>
          );
        })}
      </div>
      {shown && cal[shown] && (
        <div className="mt-3 space-y-1.5 border-t border-line pt-3">
          <div className="text-[11.5px] font-medium text-muted">{`${B.dateText(shown, lang)} · ${B.weekdayText(shown, lang)}`}</div>
          {cal[shown].map((b, k) => {
            const [Icon, hue] = iconOf(b.kind);
            return <div key={k} className="flex items-center gap-2 text-[12.5px]"><Icon className="h-3.5 w-3.5" style={{ color: hue }} /><span className={`flex-1 truncate ${b.paidOn ? 'text-muted line-through' : ''}`}>{b.name}</span>{b.paidOn && <span className="text-[11px] font-medium text-good">Paid</span>}</div>;
          })}
        </div>
      )}
    </div>
  );
}

function Paid({ h, op }) {
  const lang = useAppLang();
  const recent = h.paid.slice(-6).reverse();
  if (!recent.length) return null;
  return (
    <div className="bills-card rounded-2xl p-4">
      <div className="text-[13.5px] font-semibold">Paid recently</div>
      <div className="mt-2 space-y-1">
        {recent.map((p) => {
          const b = h.bills.find((x) => x.id === p.bid);
          if (!b) return null;
          const [Icon, hue] = iconOf(b.kind);
          return (
            <div key={p.id} className="group flex items-center gap-2.5 rounded-lg py-1.5 text-[12.5px]">
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg" style={{ background: `color-mix(in oklab, ${hue} 14%, transparent)`, color: hue }}><Icon className="h-3.5 w-3.5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{b.name}</span>
                <span className="block truncate text-[11.5px] text-muted">{`${B.dateText(B.today(p.at), lang)}${p.by ? ` · ${p.by}` : ''}`}</span>
              </span>
              <span className="bills-num font-semibold">{p.amount != null ? B.rupees(p.amount) : '—'}</span>
              <button title="Undo" aria-label={`Undo ${b.name}`} onClick={() => op({ op: 'unpay', id: p.id })} className="no-drag grid h-7 w-7 place-items-center rounded-lg text-muted opacity-0 hover:bg-[var(--line)] hover:text-fg group-hover:opacity-100"><RotateCcw className="h-3.5 w-3.5" /></button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Start({ onPick }) {
  const lang = useAppLang();
  return (
    <div className="bills-hero mt-6 overflow-hidden rounded-[24px] p-7">
      <div className="max-w-[560px]">
        <div className="bills-hero-i grid h-12 w-12 place-items-center rounded-2xl"><BellRing className="h-6 w-6" /></div>
        <h2 className="mt-4 text-[20px] font-semibold tracking-tight">Never miss a bill or a recharge</h2>
        <p className="mt-1.5 text-[13.5px] text-muted">Add a bill once with its date. A few days before, this PC and every phone at home remind you, and the reminder stops when anyone marks it paid. DropWave never reads your SMS.</p>
      </div>
      <div className="mt-6 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(170px,1fr))]">
        {B.TEMPLATES.map((t) => {
          const [Icon, hue] = iconOf(t.kind);
          return (
            <button key={t.kind} onClick={() => onPick(t)} style={{ '--t': hue }} className="no-drag bills-tpl flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left">
              <span className="bills-ti grid h-9 w-9 shrink-0 place-items-center rounded-xl"><Icon className="h-[18px] w-[18px]" /></span>
              <span className="min-w-0">
                <span className="block truncate text-[13.5px] font-semibold">{B.tplName(t, lang)}</span>
                <span className="block truncate text-[11.5px] text-muted">{B.repeatText(t, lang)}</span>
              </span>
            </button>
          );
        })}
        <button onClick={() => onPick(null)} className="no-drag bills-add flex items-center justify-center gap-2 rounded-2xl px-3.5 py-3 text-[13px] font-medium text-muted hover:text-fg"><Plus className="h-4 w-4" /> Something else</button>
      </div>
    </div>
  );
}

const REMIND = [0, 1, 2, 3, 5, 7, 15];
const KIND_LABEL = { power: 'Electricity', mobile: 'Mobile', dth: 'DTH / TV', internet: 'Internet', gas: 'Gas', water: 'Water', rent: 'Rent', card: 'Credit card', loan: 'Loan', insurance: 'Insurance', school: 'School', other: 'Other' };
function BillForm({ init, onClose, onRemove }) {
  const lang = useAppLang();
  const edit = init.edit;
  const t0 = init.template;
  const fromTemplate = (t) => ({ name: t ? B.tplName(t, lang) : '', kind: t?.kind || 'other', amount: t?.amount ?? '', recharge: !!t?.recharge, repeat: t?.repeat || 'month', every: t?.every || 1, remind: t?.remind ?? 3 });
  const [f, setF] = useState(() => edit
    ? { name: edit.name, kind: edit.kind, amount: edit.amount ?? '', recharge: edit.recharge, repeat: edit.repeat, every: edit.every, remind: edit.remind, due: edit.due, ref: edit.ref || '', person: edit.person || '' }
    : { ...fromTemplate(t0), due: B.addDays(B.today(), 7), ref: '', person: '' });
  const [err, setErr] = useState('');
  const [sure, setSure] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const pickTemplate = (t) => setF((o) => ({ ...o, ...fromTemplate(t) }));
  const save = async (e) => {
    e.preventDefault(); setErr('');
    const bill = { ...f, amount: f.amount === '' ? null : Number(f.amount), every: Number(f.every) || 1 };
    try {
      await api.billsChange(edit ? { op: 'edit', id: edit.id, bill } : { op: 'add', bill });
      onClose();
    } catch (e2) { setErr(clean(e2)); }
  };
  const box = 'no-drag h-10 rounded-xl border border-line bg-raised px-3 text-[14px] text-fg outline-none focus:border-line-strong';
  const field = `${box} w-full`;
  const preview = { ...f, every: Number(f.every) || 1, day: Number(String(f.due).slice(8)) };
  const after = B.isDay(f.due) ? B.nextDue(preview, f.due) : null;
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.form onSubmit={save} initial={{ y: 16, scale: .98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, opacity: 0 }}
        className="bills bills-sheet relative max-h-full w-[560px] overflow-y-auto rounded-[22px] p-6 shadow-2xl">
        <button type="button" aria-label="Close" onClick={onClose} className="no-drag absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)]"><X className="h-4 w-4" /></button>
        <h2 className="text-[18px] font-semibold">{edit ? `Edit ${edit.name}` : 'Add a bill'}</h2>
        {!edit && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {B.TEMPLATES.map((x) => {
              const [Icon, hue] = iconOf(x.kind);
              return <button type="button" key={x.kind} onClick={() => pickTemplate(x)} style={{ '--t': hue }} className={`no-drag bills-chip flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${f.kind === x.kind && f.name === B.tplName(x, lang) ? 'on' : ''}`}><Icon className="h-3.5 w-3.5" />{B.tplName(x, lang)}</button>;
            })}
          </div>
        )}
        <div className="mt-4 grid grid-cols-[1fr_170px] gap-3">
          <label className="text-[12px] font-medium text-muted">Name<input className={`${field} mt-1`} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Electricity" maxLength={40} autoFocus={!edit} /></label>
          <label className="text-[12px] font-medium text-muted">Amount (optional)
            <input inputMode="decimal" className={`${field} mt-1`} value={f.amount} onChange={(e) => set('amount', e.target.value.replace(/[^\d.]/g, ''))} placeholder="Changes each time" />
          </label>
        </div>
        <div className="mt-3">
          <div className="text-[12px] font-medium text-muted">Type</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {B.KINDS.map((k) => {
              const [Icon, hue] = iconOf(k);
              return <button type="button" key={k} title={KIND_LABEL[k]} aria-label={KIND_LABEL[k]} onClick={() => set('kind', k)} style={{ '--t': hue }} className={`no-drag bills-kind grid h-9 w-9 place-items-center rounded-xl ${f.kind === k ? 'on' : ''}`}><Icon className="h-4 w-4" /></button>;
            })}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="text-[12px] font-medium text-muted">{f.recharge ? 'Plan ends on' : 'Next due date'}
            <input type="date" className={`${field} mt-1`} value={f.due} onChange={(e) => set('due', e.target.value)} />
          </label>
          <div className="text-[12px] font-medium text-muted">Repeats
            <div className="mt-1 flex gap-2">
              <select className={`${box} min-w-0 flex-1`} value={f.repeat} onChange={(e) => { const r = e.target.value; setF((x) => ({ ...x, repeat: r, every: r === 'days' ? 28 : 1 })); }}>
                <option value="month">Monthly</option>
                <option value="days">Every few days</option>
                <option value="year">Yearly</option>
                <option value="once">Just once</option>
              </select>
              {f.repeat !== 'once' && f.repeat !== 'year' && (
                <input aria-label={f.repeat === 'days' ? 'Days' : 'Months'} inputMode="numeric" className={`${box} w-[64px] shrink-0 text-center`} value={f.every} onChange={(e) => set('every', e.target.value.replace(/\D/g, '').slice(0, 3))} />
              )}
            </div>
          </div>
        </div>
        {f.repeat !== 'once' && <div className="mt-1.5 text-[12px] text-muted">{`${B.repeatText(preview, lang)}${after ? ` · next after that: ${B.dateText(after, lang)}` : ''}`}</div>}
        <div className="mt-4">
          <div className="text-[12px] font-medium text-muted">Remind</div>
          <div className="mt-1 flex flex-wrap gap-1.5">
            {REMIND.map((n) => (
              <button type="button" key={n} onClick={() => set('remind', n)} className={`no-drag bills-chip h-8 rounded-full px-3 text-[12.5px] font-medium ${Number(f.remind) === n ? 'on' : ''}`} style={{ '--t': 'var(--b-acc)' }}>
                {n === 0 ? 'On the day' : n === 1 ? '1 day before' : `${n} days before`}
              </button>
            ))}
          </div>
        </div>
        <label className="mt-4 flex cursor-pointer items-center gap-2.5 text-[13px]">
          <input type="checkbox" className="no-drag h-4 w-4 accent-[var(--b-acc)]" checked={f.recharge} onChange={(e) => set('recharge', e.target.checked)} />
          Prepaid recharge <span className="text-muted">(the reminder says “ends” instead of “due”)</span>
        </label>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="text-[12px] font-medium text-muted">Number or account (optional)<input className={`${field} mt-1`} value={f.ref} onChange={(e) => set('ref', e.target.value)} placeholder="98xxxxxx21, CA 1234" maxLength={40} /></label>
          <label className="text-[12px] font-medium text-muted">Who pays (optional)<input className={`${field} mt-1`} value={f.person} onChange={(e) => set('person', e.target.value)} placeholder="Papa" maxLength={40} /></label>
        </div>
        {err && <div className="mt-3 rounded-xl bg-[color-mix(in_oklab,var(--bad)_12%,transparent)] px-3 py-2 text-[12.5px] text-bad">{err}</div>}
        <div className="mt-6 flex items-center justify-between gap-2">
          {edit ? (
            sure
              ? <Button variant="danger" type="button" onClick={() => onRemove(edit)}><Trash2 className="h-4 w-4" /> Yes, remove it</Button>
              : <Button variant="ghost" type="button" onClick={() => setSure(true)}><Trash2 className="h-4 w-4" /> Remove</Button>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
            <Button variant="primary" className="bills-ink" type="submit"><Check className="h-4 w-4" /> {edit ? 'Save' : 'Add bill'}</Button>
          </div>
        </div>
      </motion.form>
    </motion.div>
  );
}

/** The card on Home: what's next. */
export function BillsGlance({ onOpen }) {
  const lang = useAppLang();
  const [h] = useBills();
  if (!h) return null;
  const list = B.upcoming(h, Date.now());
  const urgent = list.filter((x) => x.status !== 'later');
  const top = (urgent.length ? urgent : list).slice(0, 3);
  return (
    <button onClick={onOpen} className="bills no-drag bills-card block w-full rounded-[20px] p-4 text-left transition-transform active:scale-[.99]">
      <div className="flex items-center gap-3">
        <span className="bills-hero-i grid h-9 w-9 shrink-0 place-items-center rounded-xl"><BellRing className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">Bills and recharges</div>
          <div className="truncate text-[12px] text-muted">{!list.length ? 'Add electricity, recharges, rent: get reminded' : urgent.length ? (urgent.length === 1 ? '1 needs paying soon' : `${urgent.length} need paying soon`) : 'Nothing due this week'}</div>
        </div>
        <span className="text-[12px] font-semibold" style={{ color: 'var(--b-acc)' }}>Open</span>
      </div>
      {top.length > 0 && (
        <div className="mt-3 space-y-1">
          {top.map(({ b, status, amount }) => {
            const [Icon, hue] = iconOf(b.kind);
            return (
              <div key={b.id} className="flex items-center gap-2 text-[12.5px]">
                <Icon className="h-3.5 w-3.5 shrink-0" style={{ color: hue }} />
                <span className="min-w-0 flex-1 truncate">{b.name}</span>
                {amount != null && <span className="bills-num text-muted">{B.rupees(amount)}</span>}
                <span className={`bills-when ${status} w-[78px] shrink-0 text-right font-medium`}>{B.whenText(b, Date.now(), lang)}</span>
              </div>
            );
          })}
        </div>
      )}
    </button>
  );
}
