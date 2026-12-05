// Roz ka hisab: the daily register for milk, the maid, the newspaper, water cans and tuition.
// The register lives on this PC (hisab.json); the phones mark days from the doorstep. The month's
// bill prints on the PC's printer or saves as a PDF, in Hindi or English.
// Shared logic (bills, marks, rates): electron/web/hisab.js, the same on the phone.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Milk, SprayCan, Newspaper, Droplets, GraduationCap, ChefHat, Car, Receipt, Plus, Minus, ChevronLeft, ChevronRight, Printer,
  FileDown, Copy, Pencil, Trash2, Archive, X, Check, IndianRupee, Loader2, ShieldCheck, RotateCcw, MoreHorizontal, CalendarDays,
} from 'lucide-react';
import '../electron/web/hisab.js';
import { api } from './lib.js';
import { Button } from './components.jsx';
import { useAppLang } from './ghar.jsx';

const H = window.DWHisab;
const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
export const HISAB_ICON = {
  milk: [Milk, '#2f7fd8'], maid: [SprayCan, '#c4562f'], paper: [Newspaper, '#6b6259'], water: [Droplets, '#0891b2'],
  tuition: [GraduationCap, '#7c3aed'], cook: [ChefHat, '#d97706'], car: [Car, '#0d9488'], other: [Receipt, '#64748b'],
};
/** The app language now (the components that read it also call useAppLang, so they redraw). */
const AL = () => window.DWTranslate?.get?.() || 'en';
const ut = (svc, q) => H.unitText(svc, q, AL());
const WEEK_IDX = [1, 2, 3, 4, 5, 6, 0];
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** "November 2026" in the app's language. */
const mName = (m) => H.monthName(m, window.DWTranslate?.get?.() || 'en');

function useHisab() {
  const [h, setH] = useState(null);
  useEffect(() => {
    let live = true;
    api.hisabState?.().then((s) => live && setH(s.h)).catch(() => live && setH(H.empty()));
    const off = api.onHisab?.((m) => { if (m.type === 'state') setH(m.h); });
    return () => { live = false; off?.(); };
  }, []);
  return [h, setH];
}

export function HisabView({ toast }) {
  useAppLang(); // redraw when the language changes
  const [h, setH] = useHisab();
  // In the first week the bill to settle is last month's, so start there.
  const [month, setMonth] = useState(() => (Number(H.today().slice(8)) <= 7 ? H.addMonths(H.monthOf(H.today()), -1) : H.monthOf(H.today())));
  const [sel, setSel] = useState(() => store.get('dw.hisab.sel', ''));
  const [form, setForm] = useState(null); // { template } | { edit: service }
  const [undo, setUndo] = useState(null);
  const now = Date.now();
  const thisMonth = H.monthOf(H.today());

  const op = async (o) => {
    try { setH(await api.hisabChange(o)); return true; } catch (e) { toast(clean(e), 'error'); return false; }
  };
  const active = h?.services.filter((s) => !s.archived) || [];
  const svc = active.find((s) => s.id === sel) || active[0];
  useEffect(() => { if (svc && svc.id !== sel) setSel(svc.id); }, [svc?.id]);
  const pick = (id) => { setSel(id); store.set('dw.hisab.sel', id); };
  const sum = useMemo(() => (h ? H.summary(h, month, now) : []), [h, month]);
  const running = month === thisMonth; // this month isn't over: only earlier months are "due"
  const dueOf = (s) => Math.max(0, running ? s.previous - Math.max(0, s.paid - s.amount) : s.total);
  const totals = sum.reduce((a, s) => ({ amount: a.amount + s.amount, paid: a.paid + s.paid, due: a.due + dueOf(s) }), { amount: 0, paid: 0, due: 0 });

  const remove = async (s) => {
    const snap = H.snapshot(h, s.id);
    if (await op({ op: 'removeService', id: s.id })) { setUndo(snap); setTimeout(() => setUndo((u) => (u === snap ? null : u)), 7000); }
  };

  if (!h) return <div className="grid h-full place-items-center text-muted"><Loader2 className="h-5 w-5 animate-spin" /></div>;

  return (
    <div className="hisab h-full overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-7 pb-10 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight">Daily register</h1>
            <p className="mt-0.5 text-[13px] text-muted">Milk, maid, newspaper and water: mark the days from any phone, print the month’s bill here.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 text-[12px] text-muted md:flex"><ShieldCheck className="h-3.5 w-3.5 text-good" /> Kept on this PC, no account</span>
            {active.length > 0 && <MonthPicker month={month} setMonth={setMonth} max={thisMonth} />}
          </div>
        </div>

        {active.length === 0 ? (
          <Start onPick={(t) => setForm({ template: t })} />
        ) : (
          <>
            <div className="mt-6 grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(230px,1fr))]">
              {sum.map((s) => <ServiceTab key={s.id} s={s} due={dueOf(s)} running={running} svc={active.find((x) => x.id === s.id)} on={svc?.id === s.id} onClick={() => pick(s.id)} />)}
              <div className="hisab-total flex flex-col justify-center rounded-2xl px-4 py-2.5">
                <div className="text-[10.5px] font-semibold uppercase tracking-[.08em] opacity-75">{`${mName(month)} · all`}</div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="hisab-num text-[20px] font-semibold">{H.rupees(totals.amount)}</span>
                  <span className="text-[12px] opacity-80">{totals.due > 0.5 ? `${H.rupees(totals.due)} ${running ? 'left from before' : 'to pay'}` : running ? 'so far' : 'All paid'}</span>
                </div>
              </div>
              <button onClick={() => setForm({ template: null })} className="no-drag hisab-add flex min-h-[64px] items-center justify-center gap-2 rounded-2xl text-[13px] font-medium text-muted hover:text-fg">
                <Plus className="h-4 w-4" /> Add milk, maid, paper…
              </button>
            </div>
            <div className="mt-4">
              {svc && <Ledger key={svc.id} h={h} svc={svc} month={month} now={now} op={op} toast={toast} onEdit={() => setForm({ edit: svc })} onRemove={() => remove(svc)} />}
            </div>
          </>
        )}
      </div>

      <AnimatePresence>
        {form && <ServiceForm key="f" h={h} init={form} onClose={() => setForm(null)} op={op} onAdded={(id) => pick(id)} />}
      </AnimatePresence>
      <AnimatePresence>
        {undo && (
          <motion.div initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 30, opacity: 0 }}
            className="fixed bottom-6 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-2xl bg-[#1c1917] px-4 py-2.5 text-[13px] text-white shadow-xl">
            {`Removed “${undo.service.name}”`}
            <button className="no-drag flex items-center gap-1 font-semibold text-[#fbbf24]" onClick={async () => { if (await op(undo)) { pick(undo.service.id); setUndo(null); } }}><RotateCcw className="h-3.5 w-3.5" /> Undo</button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MonthPicker({ month, setMonth, max }) {
  return (
    <div className="flex items-center rounded-xl border border-line bg-raised p-1">
      <button aria-label="Previous month" className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg" onClick={() => setMonth(H.addMonths(month, -1))}><ChevronLeft className="h-4 w-4" /></button>
      <span className="min-w-[128px] text-center text-[13px] font-semibold">{mName(month)}</span>
      <button aria-label="Next month" disabled={month >= max} className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg disabled:opacity-30" onClick={() => setMonth(H.addMonths(month, 1))}><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
}

function Start({ onPick }) {
  const lang = useAppLang();
  return (
    <section className="hisab-paper mt-6 overflow-hidden rounded-[22px] p-7">
      <div className="flex items-center gap-3">
        <span className="hisab-red grid h-10 w-10 place-items-center rounded-xl text-white"><CalendarDays className="h-5 w-5" /></span>
        <div>
          <div className="text-[16px] font-semibold">Start your register</div>
          <div className="text-[13px] text-muted">Pick what comes to your door. You can change the rate and days later.</div>
        </div>
      </div>
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {H.TEMPLATES.map((t) => {
          const [Icon, hue] = HISAB_ICON[t.icon];
          return (
            <button key={t.icon} onClick={() => onPick(t)} style={{ '--t': hue }} className="no-drag hisab-tpl relative overflow-hidden rounded-2xl p-4 text-left">
              <span className="hisab-ti grid h-10 w-10 place-items-center rounded-xl"><Icon className="h-5 w-5" /></span>
              <div className="mt-3 text-[15px] font-semibold">{H.tplName(t, lang)}</div>
              <div className="text-[12px] text-muted">{t.kind === 'daily' ? `${H.rupees(t.rate)} per ${t.unit === 'L' ? 'litre' : t.unit}` : `${H.rupees(t.rate)} a month`}</div>
            </button>
          );
        })}
        <button onClick={() => onPick(null)} className="no-drag hisab-add flex flex-col items-center justify-center gap-1 rounded-2xl p-4 text-[13px] text-muted hover:text-fg">
          <Plus className="h-5 w-5" /> Something else
        </button>
      </div>
    </section>
  );
}

function ServiceTab({ s, svc, on, onClick, due, running }) {
  const [Icon, hue] = HISAB_ICON[s.icon] || HISAB_ICON.other;
  const line = s.kind === 'daily' ? `${ut(svc, s.qty)} · ${H.rupees(s.amount)}` : `${plural(s.leaves, 'leave')} · ${H.rupees(s.amount)}`;
  return (
    <button onClick={onClick} style={{ '--t': hue }} aria-pressed={on} className={`no-drag hisab-tab relative flex items-center gap-3 rounded-2xl px-3.5 py-3 text-left ${on ? 'on' : ''}`}>
      <span className="hisab-ti grid h-10 w-10 shrink-0 place-items-center rounded-xl"><Icon className="h-[19px] w-[19px]" /></span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-semibold">{s.name}</span>
        <span className="hisab-num block truncate text-[12px] text-muted">{line}</span>
      </span>
      {due > 0.5 ? <span className="hisab-due rounded-full px-2 py-0.5 text-[11px] font-semibold">{`${H.rupees(due)} due`}</span>
        : !running && s.amount > 0 ? <span className="flex items-center gap-1 text-[11px] font-semibold text-good"><Check className="h-3.5 w-3.5" />Paid</span> : null}
    </button>
  );
}

function Ledger({ h, svc, month, now, op, toast, onEdit, onRemove }) {
  const b = useMemo(() => H.bill(h, svc.id, month, now), [h, svc, month]);
  const [Icon, hue] = HISAB_ICON[svc.icon] || HISAB_ICON.other;
  const appLang = useAppLang();
  // The bill comes in the app's language; with another language set, English is offered too.
  const billLangs = H.LANGS.filter((l) => l.id === 'en' || l.id === H.langOf(appLang));
  const [picked, setLang] = useState(() => store.get('dw.hisab.lang', null));
  const lang = billLangs.some((l) => l.id === picked) ? picked : H.langOf(appLang);
  const [busy, setBusy] = useState('');
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState(''); // the day whose qty popover is open
  const today = H.today();
  const lead = (H.weekday(`${month}-01`) + 6) % 7;
  // Separate pieces, so each one translates on its own.
  const rateBits = svc.kind === 'daily'
    ? [`${H.rupees(b.rate)} per ${svc.unit === 'L' ? 'litre' : svc.unit || 'unit'}`, svc.days.length < 7 ? `usually ${ut(svc, svc.usual)} on ${svc.days.length} days a week` : `usually ${ut(svc, svc.usual)} a day`]
    : [`${H.rupees(b.rate)} a month`, svc.freeLeaves >= 31 ? 'leaves aren’t cut' : `${plural(svc.freeLeaves, 'free leave')}, then ${H.rupees(b.perDay)} a day`];

  const tap = (d) => {
    if (d.future || !d.scheduled && svc.kind === 'monthly') return;
    if (svc.kind === 'monthly') return op({ op: 'mark', sid: svc.id, day: d.day, qty: d.qty ? 0 : 1 });
    setOpen(open === d.day ? '' : d.day);
  };
  const doPrint = async (kind) => {
    setBusy(kind);
    try {
      const r = kind === 'print' ? await api.hisabPrint({ sids: [svc.id], month, lang }) : await api.hisabPdf({ sids: [svc.id], month, lang });
      if (r?.error) toast(r.error, 'error'); else if (r?.ok && kind === 'pdf') toast('Bill saved as PDF');
    } catch (e) { toast(clean(e), 'error'); } finally { setBusy(''); }
  };
  const copy = () => { navigator.clipboard.writeText(H.billText(h, svc.id, month, now, lang)); toast('Bill copied. Paste it in WhatsApp.'); };

  return (
    <section className="hisab-paper @container relative overflow-hidden rounded-[22px]">
      <div className="hisab-band flex flex-wrap items-center gap-3 px-5 py-4" style={{ '--t': hue }}>
        <span className="grid h-11 w-11 place-items-center rounded-xl bg-white/15 text-white"><Icon className="h-[22px] w-[22px]" /></span>
        <div className="min-w-0 flex-1 text-white">
          <div className="truncate text-[17px] font-semibold">{svc.name}{svc.person && <span className="font-normal opacity-80">{` · ${svc.person}`}</span>}</div>
          <div className="truncate text-[12.5px] opacity-85">{rateBits.map((x, i) => <span key={i}>{i ? <span> · </span> : null}<span>{x}</span></span>)}</div>
        </div>
        <button onClick={onEdit} className="no-drag flex h-9 items-center gap-1.5 rounded-xl bg-white/15 px-3 text-[13px] font-medium text-white hover:bg-white/25"><Pencil className="h-3.5 w-3.5" /> Edit</button>
        <div className="relative">
          <button aria-label="More" onClick={() => setMenu(!menu)} className="no-drag grid h-9 w-9 place-items-center rounded-xl bg-white/15 text-white hover:bg-white/25"><MoreHorizontal className="h-4 w-4" /></button>
          {menu && (
            <div className="absolute right-0 top-11 z-20 w-56 rounded-xl border border-line bg-raised p-1 shadow-xl" onMouseLeave={() => setMenu(false)}>
              <button className="no-drag flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] hover:bg-[var(--line)]" onClick={() => { setMenu(false); op({ op: 'archive', id: svc.id }); }}><Archive className="h-4 w-4 text-muted" /> Stopped coming (hide)</button>
              <button className="no-drag flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13px] text-bad hover:bg-[var(--line)]" onClick={() => { setMenu(false); onRemove(); }}><Trash2 className="h-4 w-4" /> Remove with its history</button>
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-5 p-5 @[820px]:grid-cols-[1fr_290px]">
        <div>
          <div className="grid grid-cols-7 gap-1.5">
            {WEEK_IDX.map((d) => H.weekNames(AL())[d]).map((w, i) => <div key={i} className={`pb-1 text-center text-[11px] font-semibold uppercase tracking-[.06em] ${svc.days.includes(WEEK_IDX[i]) ? 'text-muted' : 'text-muted/50'}`}>{w}</div>)}
            {Array.from({ length: lead }, (_, i) => <div key={`e${i}`} />)}
            {b.days.map((d) => {
              const n = Number(d.day.slice(8));
              const off = d.future || d.before || !d.scheduled && d.qty === 0;
              const state = off ? 'off' : d.qty === 0 ? 'miss' : d.qty > d.usual && svc.kind === 'daily' ? 'more' : d.qty < d.usual && svc.kind === 'daily' ? 'less' : 'ok';
              const val = svc.kind === 'daily' ? (off ? '' : d.qty ? H.qtyText(d.qty) : '✕') : (off ? '' : d.qty ? '✓' : 'Leave');
              return (
                <div key={d.day} className="relative">
                  <button onClick={() => tap(d)} disabled={d.future} title={d.day}
                    className={`no-drag hisab-day ${state} ${d.day === today ? 'today' : ''} ${open === d.day ? 'open' : ''} flex h-[54px] w-full flex-col rounded-xl px-2 py-1.5 text-left`}>
                    <span className="text-[11px] font-medium opacity-60">{n}</span>
                    <span className="hisab-num mt-auto self-center text-[16px] font-semibold leading-none">{val}</span>
                  </button>
                  <AnimatePresence>
                    {open === d.day && <QtyPop svc={svc} d={d} onClose={() => setOpen('')} set={(qty) => op({ op: 'mark', sid: svc.id, day: d.day, qty })} />}
                  </AnimatePresence>
                </div>
              );
            })}
          </div>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-muted">
            {svc.kind === 'daily' ? <>
              <span>Click a day to change it</span>
              <span className="flex items-center gap-1.5"><i className="hisab-key miss" /> Didn’t come</span>
              <span className="flex items-center gap-1.5"><i className="hisab-key more" /> More than usual</span>
            </> : <>
              <span>Click a day to mark a leave</span>
              <span className="flex items-center gap-1.5"><i className="hisab-key miss" /> Leave</span>
            </>}
          </p>
        </div>

        <BillCard h={h} svc={svc} b={b} month={month} op={op} lang={lang} langs={billLangs} setLang={(l) => { setLang(l); store.set('dw.hisab.lang', l); }}
          busy={busy} onPrint={() => doPrint('print')} onPdf={() => doPrint('pdf')} onCopy={copy} />
      </div>
    </section>
  );
}

function QtyPop({ svc, d, set, onClose }) {
  const ref = useRef(null);
  const [q, setQ] = useState(d.qty);
  useEffect(() => {
    const off = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => document.addEventListener('mousedown', off), 0);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', off); document.removeEventListener('keydown', key); };
  }, []);
  const commit = (v) => { setQ(v); set(v); };
  const step = svc.step || 1;
  return (
    <motion.div ref={ref} initial={{ opacity: 0, y: -4, scale: .97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, scale: .97 }} transition={{ duration: .14 }}
      className="absolute left-1/2 top-[62px] z-30 w-[220px] -translate-x-1/2 rounded-2xl border border-line bg-raised p-3 shadow-[0_24px_48px_-20px_rgba(0,0,0,.45)]">
      <div className="text-[12px] font-medium text-muted">{new Date(d.day + 'T00:00:00').toLocaleDateString(`${H.langOf(window.DWTranslate?.get?.() || 'en')}-IN`, { weekday: 'long', day: 'numeric', month: 'short' })}</div>
      <div className="mt-2 flex items-center justify-between">
        <button aria-label="Less" onClick={() => commit(Math.max(0, H.round2(q - step)))} className="no-drag grid h-9 w-9 place-items-center rounded-xl border border-line hover:bg-[var(--line)]"><Minus className="h-4 w-4" /></button>
        <span className="hisab-num text-[22px] font-semibold">{ut(svc, q)}</span>
        <button aria-label="More" onClick={() => commit(H.round2(q + step))} className="no-drag grid h-9 w-9 place-items-center rounded-xl border border-line hover:bg-[var(--line)]"><Plus className="h-4 w-4" /></button>
      </div>
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        <button onClick={() => { commit(0); onClose(); }} className="no-drag h-8 rounded-lg bg-[color-mix(in_oklab,var(--bad)_12%,transparent)] text-[12px] font-semibold text-bad">Didn’t come</button>
        <button onClick={() => { set(null); onClose(); }} className="no-drag h-8 rounded-lg border border-line text-[12px] font-medium hover:bg-[var(--line)]">{`Usual (${H.qtyText(d.usual)})`}</button>
      </div>
    </motion.div>
  );
}

function BillCard({ h, svc, b, month, op, lang, langs, setLang, busy, onPrint, onPdf, onCopy }) {
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const toPay = Math.max(0, b.total);
  useEffect(() => { setAmount(''); setNote(''); }, [svc.id, month]);
  const pay = async (e) => {
    e.preventDefault();
    const a = Number(amount || toPay);
    if (await op({ op: 'pay', sid: svc.id, month, amount: a, note })) { setAmount(''); setNote(''); }
  };
  const rows = svc.kind === 'daily'
    ? [[`${ut(svc, b.qty)} × ${H.rupees(b.rate)}`, H.rupees(b.amount)], ...(b.missed ? [[`Didn’t come ${plural(b.missed, 'day')}`, '']] : [])]
    : [['Monthly', H.rupees(b.base)], [`${plural(b.leaves, 'leave')}${b.cutDays ? `, ${b.cutDays} cut` : ''}`, b.cutDays ? `−${H.rupees(b.cutDays * b.perDay)}` : '']];
  return (
    <div className="hisab-bill @container self-start rounded-2xl p-4">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-[.08em] text-muted">{`Bill · ${mName(month)}`}</span>
        {langs.length > 1 && <div role="radiogroup" aria-label="Bill language" className="flex rounded-lg border border-line p-0.5 text-[11.5px]">
          {langs.map(({ id, name: l }) => (
            <button key={id} role="radio" aria-checked={lang === id} onClick={() => setLang(id)} className={`no-drag h-6 rounded-md px-2 font-semibold ${lang === id ? 'bg-fg text-bg' : 'text-muted'}`}>{l}</button>
          ))}
        </div>}
      </div>
      <div className="grid gap-x-6 @[560px]:grid-cols-[1fr_260px]">
      <div>
      <div className="mt-3 space-y-1.5 text-[13px]">
        {rows.map(([a, v]) => <div key={a} className="flex justify-between gap-2"><span className="text-muted">{a}</span><span className="hisab-num">{v}</span></div>)}
        {b.payments.map((p) => (
          <div key={p.id} className="group flex items-center justify-between gap-2">
            <span className="truncate text-muted">{`Paid ${new Date(p.at).toLocaleDateString(`${H.langOf(window.DWTranslate?.get?.() || 'en')}-IN`, { day: 'numeric', month: 'short' })}${p.note ? ` · ${p.note}` : ''}`}</span>
            <span className="flex items-center gap-1">
              <button aria-label="Remove payment" onClick={() => op({ op: 'unpay', id: p.id })} className="no-drag hidden h-5 w-5 place-items-center rounded text-muted hover:text-bad group-hover:grid"><X className="h-3 w-3" /></button>
              <span className="hisab-num text-good">{`−${H.rupees(p.amount)}`}</span>
            </span>
          </div>
        ))}
        {b.previous !== 0 && <div className="flex justify-between gap-2"><span className="text-muted">{b.previous > 0 ? 'Earlier months due' : 'Paid extra before'}</span><span className="hisab-num">{H.rupees(b.previous)}</span></div>}
      </div>
      <div className="hisab-rule mt-3 flex items-baseline justify-between pt-3">
        <span className="text-[13px] font-semibold">To pay</span>
        <span className="hisab-num text-[26px] font-semibold tracking-tight">{H.rupees(toPay)}</span>
      </div>
      </div>
      <div className="flex flex-col justify-end">

      <form onSubmit={pay} className="mt-3 flex gap-1.5">
        <div className="relative flex-1">
          <IndianRupee className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
          <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} placeholder={toPay ? String(H.round2(toPay)) : 'Amount'} aria-label="Amount paid"
            className="no-drag h-9 w-full rounded-xl border border-line bg-raised pl-7 pr-2 text-[13px] outline-none focus:border-line-strong" />
        </div>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="UPI, cash…" aria-label="Note" maxLength={60}
          className="no-drag h-9 w-[84px] rounded-xl border border-line bg-raised px-2 text-[13px] outline-none focus:border-line-strong" />
        <Button variant="primary" className="hisab-ink !px-3" disabled={!toPay && !amount}><Check className="h-4 w-4" /> Paid</Button>
      </form>

      <div className="mt-3 grid grid-cols-3 gap-1.5">
        <Button variant="soft" className="!px-2" onClick={onPrint} disabled={!!busy}>{busy === 'print' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Print</Button>
        <Button variant="soft" className="!px-2" onClick={onPdf} disabled={!!busy}>{busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />} PDF</Button>
        <Button variant="soft" className="!px-2" onClick={onCopy}><Copy className="h-4 w-4" /> Copy</Button>
      </div>
      </div>
      </div>
    </div>
  );
}

const DAY_LETTERS = [[1, 'M'], [2, 'T'], [3, 'W'], [4, 'T'], [5, 'F'], [6, 'S'], [0, 'S']];

function ServiceForm({ h, init, onClose, op, onAdded }) {
  const lang = useAppLang();
  const edit = init.edit;
  const t = init.template;
  const [f, setF] = useState(() => edit
    ? { name: edit.name, person: edit.person || '', icon: edit.icon, kind: edit.kind, unit: edit.unit || 'L', usual: edit.usual ?? 1, step: edit.step ?? 1, rate: H.rateFor(edit, H.monthOf(H.today())), freeLeaves: edit.freeLeaves ?? 2, days: edit.days, start: edit.start, rateFrom: H.monthOf(H.today()) }
    : { name: t ? H.tplName(t, lang) : '', person: '', icon: t?.icon || 'other', kind: t?.kind || 'daily', unit: t?.unit || 'unit', usual: t?.usual ?? 1, step: t?.step ?? 1, rate: t?.rate ?? '', freeLeaves: t?.freeLeaves ?? 2, days: [0, 1, 2, 3, 4, 5, 6], start: `${H.monthOf(H.today())}-01` });
  const [err, setErr] = useState('');
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const useTemplate = (x) => setF((o) => ({ ...o, name: H.tplName(x, lang), icon: x.icon, kind: x.kind, unit: x.unit || o.unit, usual: x.usual ?? o.usual, step: x.step ?? o.step, rate: x.rate, freeLeaves: x.freeLeaves ?? o.freeLeaves }));
  const save = async (e) => {
    e.preventDefault(); setErr('');
    const service = { ...f, rate: Number(f.rate), usual: Number(f.usual), freeLeaves: Number(f.freeLeaves) };
    try {
      if (edit) {
        if (H.rateFor(edit, f.rateFrom) === service.rate) delete service.rate;
        await api.hisabChange({ op: 'editService', id: edit.id, service });
      } else {
        const r = await api.hisabChange({ op: 'addService', service });
        onAdded(r.services[r.services.length - 1].id);
      }
      onClose();
    } catch (e2) { setErr(clean(e2)); }
  };
  const months = [0, -1, -2, -3].map((n) => H.addMonths(H.monthOf(H.today()), n));
  const field = 'no-drag h-10 w-full rounded-xl border border-line bg-raised px-3 text-[14px] outline-none focus:border-line-strong';
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.form onSubmit={save} initial={{ y: 16, scale: .98 }} animate={{ y: 0, scale: 1 }} exit={{ y: 10, opacity: 0 }}
        className="hisab hisab-paper relative max-h-full w-[520px] overflow-y-auto rounded-[22px] p-6 shadow-2xl">
        <button type="button" aria-label="Close" onClick={onClose} className="no-drag absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)]"><X className="h-4 w-4" /></button>
        <h2 className="text-[18px] font-semibold">{edit ? `Edit ${edit.name}` : 'Add to the register'}</h2>
        {!edit && (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {H.TEMPLATES.map((x) => {
              const [Icon, hue] = HISAB_ICON[x.icon];
              return <button type="button" key={x.icon} onClick={() => useTemplate(x)} style={{ '--t': hue }} className={`no-drag hisab-chip flex h-8 items-center gap-1.5 rounded-full px-3 text-[12.5px] font-medium ${f.icon === x.icon && f.name === H.tplName(x, lang) ? 'on' : ''}`}><Icon className="h-3.5 w-3.5" />{H.tplName(x, lang)}</button>;
            })}
          </div>
        )}
        <div className="mt-4 grid grid-cols-2 gap-3">
          <label className="col-span-1 text-[12px] font-medium text-muted">Name<input className={`${field} mt-1 text-fg`} value={f.name} onChange={(e) => set('name', e.target.value)} placeholder="Milk" maxLength={40} autoFocus /></label>
          <label className="col-span-1 text-[12px] font-medium text-muted">Who brings it (optional)<input className={`${field} mt-1 text-fg`} value={f.person} onChange={(e) => set('person', e.target.value)} placeholder="Ramesh" maxLength={40} /></label>
        </div>
        {!edit && (
          <div className="mt-4 grid grid-cols-2 gap-2">
            {[['daily', 'Paid by quantity', 'Milk, paper, water cans'], ['monthly', 'Fixed every month', 'Maid, cook, tuition']].map(([k, a, s]) => (
              <button type="button" key={k} onClick={() => set('kind', k)} className={`no-drag hisab-kind rounded-xl px-3 py-2.5 text-left ${f.kind === k ? 'on' : ''}`}>
                <div className="text-[13px] font-semibold">{a}</div><div className="text-[11.5px] text-muted">{s}</div>
              </button>
            ))}
          </div>
        )}
        {f.kind === 'daily' ? (
          <div className="mt-4 grid grid-cols-3 gap-3">
            <label className="text-[12px] font-medium text-muted">Unit
              <select className={`${field} mt-1 text-fg`} value={f.unit} onChange={(e) => set('unit', e.target.value)}>
                {Object.entries(H.UNITS).map(([k, u]) => <option key={k} value={k}>{k === 'L' ? 'litre' : u.en}</option>)}
              </select>
            </label>
            <label className="text-[12px] font-medium text-muted">Usually a day<input inputMode="decimal" className={`${field} mt-1 text-fg`} value={f.usual} onChange={(e) => set('usual', e.target.value.replace(/[^\d.]/g, ''))} /></label>
            <label className="text-[12px] font-medium text-muted">{`Rate (₹ per ${f.unit === 'L' ? 'litre' : H.UNITS[f.unit]?.en})`}<input inputMode="decimal" className={`${field} mt-1 text-fg`} value={f.rate} onChange={(e) => set('rate', e.target.value.replace(/[^\d.]/g, ''))} placeholder="64" /></label>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-2 gap-3">
            <label className="text-[12px] font-medium text-muted">Amount a month (₹)<input inputMode="decimal" className={`${field} mt-1 text-fg`} value={f.rate} onChange={(e) => set('rate', e.target.value.replace(/[^\d.]/g, ''))} placeholder="3000" /></label>
            <label className="text-[12px] font-medium text-muted">Free leaves a month
              <select className={`${field} mt-1 text-fg`} value={f.freeLeaves} onChange={(e) => set('freeLeaves', Number(e.target.value))}>
                {[0, 1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}<option value={31}>Never cut</option>
              </select>
            </label>
          </div>
        )}
        {edit && (
          <label className="mt-3 block text-[12px] font-medium text-muted">New rate counts from
            <select className={`${field} mt-1 text-fg`} value={f.rateFrom} onChange={(e) => set('rateFrom', e.target.value)}>
              {months.map((m) => <option key={m} value={m}>{mName(m)}</option>)}
            </select>
          </label>
        )}
        <div className="mt-4">
          <div className="text-[12px] font-medium text-muted">{f.kind === 'daily' ? 'Comes on' : 'Works on'}</div>
          <div className="mt-1.5 flex gap-1.5">
            {DAY_LETTERS.map(([d, l]) => {
              const on = f.days.includes(d);
              return <button type="button" key={d} aria-pressed={on} aria-label={H.WEEK_EN[d]} onClick={() => set('days', on ? f.days.filter((x) => x !== d) : [...f.days, d])}
                className={`no-drag hisab-wd grid h-9 w-9 place-items-center rounded-full text-[13px] font-semibold ${on ? 'on' : ''}`}>{l}</button>;
            })}
          </div>
        </div>
        {!edit && (
          <label className="mt-4 block text-[12px] font-medium text-muted">Counting from<input type="date" className={`${field} mt-1 text-fg`} value={f.start} max={H.today()} onChange={(e) => set('start', e.target.value)} /></label>
        )}
        {err && <p className="mt-3 text-[13px] text-bad">{err}</p>}
        <div className="mt-6 flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" className="hisab-ink">{edit ? 'Save' : 'Add'}</Button>
        </div>
      </motion.form>
    </motion.div>
  );
}

/** Home's side card: what came today and what is due this month. */
export function HisabGlance({ onOpen }) {
  useAppLang();
  const [h] = useHisab();
  if (!h) return null;
  const active = h.services.filter((s) => !s.archived);
  const month = H.monthOf(H.today());
  const sum = H.summary(h, month, Date.now());
  const due = sum.reduce((a, s) => a + Math.max(0, s.previous - Math.max(0, s.paid - s.amount)), 0); // left from earlier months
  return (
    <button onClick={onOpen} className="hisab no-drag hisab-paper block w-full rounded-[20px] p-4 text-left transition-transform active:scale-[.99]">
      <div className="flex items-center gap-3">
        <span className="hisab-red grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white"><NotebookIcon /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold">Daily register</div>
          <div className="truncate text-[12px] text-muted">{active.length ? (due > 0.5 ? `${H.rupees(due)} left to pay from before` : `All paid up · ${H.rupees(sum.reduce((a, s) => a + s.amount, 0))} this month so far`) : 'Milk, maid, paper: start the register'}</div>
        </div>
        <span className="text-[12px] font-semibold" style={{ color: 'var(--h-red)' }}>Open</span>
      </div>
      {active.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {active.slice(0, 4).map((s) => {
            const [Icon, hue] = HISAB_ICON[s.icon] || HISAB_ICON.other;
            const d = H.dayInfo(h, s, H.today(), Date.now());
            const v = !d.scheduled && d.qty === 0 ? 'off' : s.kind === 'daily' ? (d.qty ? ut(s, d.qty) : 'didn’t come') : d.qty ? 'came' : 'leave';
            return <span key={s.id} style={{ '--t': hue }} className="hisab-chip flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[12px]"><Icon className="h-3.5 w-3.5" style={{ color: hue }} />{`${s.name} · ${v}`}</span>;
          })}
        </div>
      )}
    </button>
  );
}
const NotebookIcon = () => <CalendarDays className="h-[18px] w-[18px]" />;
