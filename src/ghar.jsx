// Ghar (home): the house as one system.
//  - Intercom: "Khana tayyar hai" (or your own words, or a short voice clip) on every phone, PC and
//    DropWave TV at home at once, with a chime that tells food from the door.
//  - Family board: the shopping list, to-dos and notes, kept on this PC and edited from any phone;
//    the TV shows it big.
// The shared logic (phrases, board changes, chimes) is electron/web/ghar.js, the same on the phone.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  UtensilsCrossed, Coffee, ArrowDownToLine, ArrowUpToLine, DoorOpen, BellRing, PhoneCall, Milk, LogOut, House, BookOpen, Moon,
  Check, Clock, Mic, Square, Send, Play, Pause, Trash2, X, Megaphone, ShoppingBasket, ListTodo, StickyNote, Plus, Pin, Tv,
  Smartphone, Monitor, Copy, Loader2, RotateCcw, ShieldCheck, Sparkles,
} from 'lucide-react';
import '../electron/web/ghar.js';
import { api, timeAgo, hueFor } from './lib.js';
import { Button } from './components.jsx';

const G = window.DWGhar;

/** The app's language (Settings › Language), live. Hindi and later others come from translate.js. */
export function useAppLang() {
  const get = () => window.DWTranslate?.get?.() || 'en';
  const [lang, setLang] = useState(get);
  useEffect(() => {
    const mo = new MutationObserver(() => setLang(get()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['lang'] });
    return () => mo.disconnect();
  }, []);
  return lang;
}
const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
export const PHRASE_ICON = { food: UtensilsCrossed, chai: Coffee, down: ArrowDownToLine, up: ArrowUpToLine, door: DoorOpen, bell: BellRing, phone: PhoneCall, milk: Milk, out: LogOut, home: House, book: BookOpen, moon: Moon, ok: Check, clock: Clock };
const TONE_HUE = { food: '#e0663a', call: '#6d5dfc', alert: '#d4930b', calm: '#0ea37a' };
const LIST_META = { shop: { Icon: ShoppingBasket, hue: '#0ea37a', ph: 'Atta 5 kg, doodh, sabzi…' }, todo: { Icon: ListTodo, hue: '#6d5dfc', ph: 'Bijli ka bill bharna…' }, note: { Icon: StickyNote, hue: '#d4930b', ph: 'Wi-Fi password is on the fridge…' } };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Record up to 15 s from the microphone. Returns { rec, ms, start(), stop(), clip, clear() }. */
function useRecorder(toast) {
  const [rec, setRec] = useState(false);
  const [ms, setMs] = useState(0);
  const [clip, setClip] = useState(null); // { url (data:), ms }
  const r = useRef({});
  const stop = useCallback(() => { try { r.current.mr?.state === 'recording' && r.current.mr.stop(); } catch {} }, []);
  const start = useCallback(async () => {
    if (rec) return stop();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const mr = new MediaRecorder(stream, { mimeType: MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : undefined, audioBitsPerSecond: 32000 });
      const parts = []; const t0 = Date.now();
      mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        clearInterval(r.current.tick); clearTimeout(r.current.cap); setRec(false);
        const took = Date.now() - t0;
        if (took < 600) return toast('Hold on a little longer to record', 'error');
        const fr = new FileReader();
        fr.onload = () => setClip({ url: String(fr.result).replace(/^data:audio\/webm;codecs=opus;/, 'data:audio/webm;'), ms: Math.min(took, G.MAX_VOICE_MS) });
        fr.readAsDataURL(new Blob(parts, { type: mr.mimeType || 'audio/webm' }));
      };
      r.current = { mr, tick: setInterval(() => setMs(Date.now() - t0), 100), cap: setTimeout(() => mr.state === 'recording' && mr.stop(), G.MAX_VOICE_MS) };
      setClip(null); setMs(0); setRec(true);
      mr.start();
    } catch { toast('Couldn’t use the microphone. Check Windows Settings › Privacy › Microphone.', 'error'); }
  }, [rec, stop, toast]);
  useEffect(() => () => stop(), [stop]);
  return { rec, ms, start, stop, clip, clear: () => setClip(null) };
}

const secs = (ms) => `0:${String(Math.min(15, Math.floor(ms / 1000))).padStart(2, '0')}`;

/** Plays a voice clip by id (asked from the hub) or data URL. */
function VoiceButton({ id, url, ms, small }) {
  const [on, setOn] = useState(false);
  const a = useRef(null);
  useEffect(() => () => a.current?.pause(), []);
  const play = async () => {
    if (on) { a.current?.pause(); return setOn(false); }
    const src = url || await api.gharVoice(id).catch(() => null);
    if (!src) return;
    a.current = new Audio(src);
    a.current.onended = () => setOn(false);
    a.current.play().then(() => setOn(true)).catch(() => setOn(false));
  };
  return (
    <button onClick={play} className={`no-drag inline-flex items-center gap-1.5 rounded-full border border-line bg-raised font-semibold text-fg hover:border-line-strong ${small ? 'h-7 px-2.5 text-[11.5px]' : 'h-8 px-3 text-[12.5px]'}`}>
      {on ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 fill-current" />}
      <span className="ghar-wave" aria-hidden="true">{[5, 9, 6, 11, 7, 4, 8].map((h, i) => <i key={i} style={{ height: h, animationDelay: `${i * 70}ms` }} className={on ? 'on' : ''} />)}</span>
      {ms ? <span className="tabular text-muted">{secs(ms)}</span> : null}
    </button>
  );
}

export function GharView({ toast }) {
  const [st, setSt] = useState(null);
  const appLang = useAppLang();
  // The language announcements go out in: the app's own; the choice only shows for other languages.
  const [picked, setLang] = useState(() => store.get('dw.ghar.lang', null));
  const sayLangs = G.LANGS.filter((l) => l.id === 'en' || l.id === appLang);
  const lang = sayLangs.some((l) => l.id === picked) ? picked : (G.LANGS.some((l) => l.id === appLang) ? appLang : 'en');
  const [sent, setSent] = useState(null); // { key, reached }
  const [busy, setBusy] = useState('');
  const [text, setText] = useState('');
  const rec = useRecorder(toast);

  const refresh = useCallback(() => api.gharState().then(setSt).catch(() => {}), []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 8000);
    const off = api.onGhar((m) => {
      if (m.type === 'board') setSt((s) => s && { ...s, board: m.board });
      if (m.type === 'log') setSt((s) => s && { ...s, log: m.log });
      if (m.type === 'tvs') setSt((s) => s && { ...s, tvs: m.tvs });
    });
    return () => { clearInterval(t); off(); };
  }, [refresh]);

  const reach = st ? st.phones.length + st.tvs.length + st.pcs.length : 0;
  const announce = async (key, body) => {
    setBusy(key);
    try {
      const r = await api.gharAnnounce({ lang, ...body });
      G.chime(body.phrase ? G.phrase(body.phrase).tone : 'call', 0.25);
      setSent({ key, reached: r.reached, at: Date.now() });
      setTimeout(() => setSent((s) => (s?.key === key ? null : s)), 3200);
      if (!r.reached) toast('Said here, but no other device is connected yet. Open DropWave on the phones and the TV.', 'error');
      refresh();
      return true;
    } catch (e) { toast(clean(e), 'error'); return false; } finally { setBusy(''); }
  };
  const sendCustom = async () => {
    if (!text.trim() && !rec.clip) return;
    if (await announce('custom', { text: text.trim(), voice: rec.clip?.url || null, voiceMs: rec.clip?.ms || 0 })) { setText(''); rec.clear(); }
  };

  const phrases = G.PHRASES.filter((p) => !p.reply);
  return (
    <div className="ghar h-full overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-7 pb-10 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight">Family</h1>
            <p className="mt-0.5 text-[13px] text-muted">Call everyone at home in one tap, and keep one shopping list for the whole family.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 text-[12px] text-muted md:flex"><ShieldCheck className="h-3.5 w-3.5 text-good" /> Only on your home Wi-Fi</span>
            {sayLangs.length > 1 && <div role="radiogroup" aria-label="Language on the screens" className="flex rounded-xl border border-line bg-raised p-1">
              {sayLangs.map(({ id, name: l }) => (
                <button key={id} role="radio" aria-checked={lang === id} onClick={() => { setLang(id); store.set('dw.ghar.lang', id); }}
                  className={`no-drag relative h-8 rounded-lg px-3 text-[12.5px] font-semibold transition-colors ${lang === id ? 'text-white' : 'text-muted hover:text-fg'}`}>
                  {lang === id && <motion.span layoutId="ghar-lang" className="ghar-ink absolute inset-0 rounded-lg" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <span className="relative">{l}</span>
                </button>
              ))}
            </div>}
          </div>
        </div>

        {/* ---------------- intercom ---------------- */}
        <section className="ghar-hero mt-6 overflow-hidden rounded-[22px]">
          <div className="flex flex-wrap items-center gap-3 px-5 pb-1 pt-4">
            <span className="ghar-ink grid h-9 w-9 place-items-center rounded-xl text-white"><Megaphone className="h-[18px] w-[18px]" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold">Intercom</div>
              <Reach st={st} />
            </div>
          </div>
          <div className="grid gap-4 p-5 pt-3 lg:grid-cols-[1fr_340px]">
            <div className="grid grid-cols-3 gap-2.5 xl:grid-cols-4">
              {phrases.map((p) => {
                const Icon = PHRASE_ICON[p.icon] || Megaphone;
                const done = sent?.key === p.id;
                return (
                  <button key={p.id} onClick={() => announce(p.id, { phrase: p.id })} disabled={!!busy}
                    className="ghar-phrase no-drag group relative flex min-h-[86px] flex-col items-start justify-between overflow-hidden rounded-2xl p-3 text-left" style={{ '--t': TONE_HUE[p.tone] }}>
                    <span className="flex w-full items-center justify-between">
                      <span className="ghar-pi grid h-8 w-8 place-items-center rounded-[10px]"><Icon className="h-4 w-4" strokeWidth={2.1} /></span>
                      {busy === p.id ? <Loader2 className="h-4 w-4 animate-spin text-muted" /> : done ? <span className="flex items-center gap-1 text-[11px] font-bold text-good"><Check className="h-3.5 w-3.5" />{sent.reached}</span> : null}
                    </span>
                    <span className="mt-2 block w-full">
                      <b className="block truncate text-[14.5px] font-semibold leading-tight">{G.say(p, lang)}</b>
                      {lang !== 'en' && <small className="block truncate text-[11.5px] text-muted">{p.en}</small>}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-3">
              <div className="ghar-card rounded-2xl p-3">
                <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.07em] text-faint">Your own words</div>
                <textarea value={text} onChange={(e) => setText(e.target.value.slice(0, G.MAX_TEXT))} rows={2}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendCustom(); } }}
                  placeholder="Dinner in 10 minutes…"
                  className="no-drag w-full resize-none rounded-xl border border-line bg-raised px-3 py-2 text-[14px] outline-none focus:border-[var(--g-ink)]" />
                <div className="mt-2 flex items-center gap-2">
                  {rec.rec ? (
                    <button onClick={rec.stop} className="no-drag flex h-9 items-center gap-2 rounded-xl bg-[var(--bad)] px-3 text-[12.5px] font-semibold text-white">
                      <span className="ghar-rec" /><Square className="h-3.5 w-3.5 fill-white" /> {secs(rec.ms)} / 0:15
                    </button>
                  ) : rec.clip ? (
                    <span className="flex items-center gap-1.5"><VoiceButton url={rec.clip.url} ms={rec.clip.ms} small /><button onClick={rec.clear} title="Remove the voice clip" className="no-drag grid h-7 w-7 place-items-center rounded-full text-muted hover:bg-[var(--line)] hover:text-fg"><Trash2 className="h-3.5 w-3.5" /></button></span>
                  ) : (
                    <Button variant="soft" onClick={rec.start} title="Record up to 15 seconds"><Mic className="h-4 w-4" /> Voice</Button>
                  )}
                  <span className="flex-1" />
                  <span className="text-[11px] tabular text-faint">{text.length}/{G.MAX_TEXT}</span>
                  <Button variant="primary" className="ghar-ink" onClick={sendCustom} disabled={(!text.trim() && !rec.clip) || rec.rec || !!busy}>
                    {busy === 'custom' ? <Loader2 className="h-4 w-4 animate-spin" /> : sent?.key === 'custom' ? <Check className="h-4 w-4" /> : <Send className="h-4 w-4" />} Announce
                  </Button>
                </div>
              </div>
              <Recent log={st?.log || []} />
            </div>
          </div>
        </section>

        {/* ---------------- family board ---------------- */}
        <Board st={st} setSt={setSt} toast={toast} />
      </div>
    </div>
  );
}

function Reach({ st }) {
  if (!st) return <div className="text-[12px] text-muted">Looking for devices…</div>;
  const bits = [[Smartphone, st.phones.length, 'phone'], [Tv, st.tvs.length, 'TV'], [Monitor, st.pcs.length, 'other PC']].filter(([, n]) => n);
  if (!bits.length) return <div className="text-[12px] text-muted">Only this PC for now. Open DropWave on the phones and the TV to hear it there.</div>;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted">
      <span>Goes to</span>
      {bits.map(([Icon, n, l]) => <span key={l} className="inline-flex items-center gap-1 font-semibold text-fg"><Icon className="h-3.5 w-3.5 text-muted" />{plural(n, l)}</span>)}
    </div>
  );
}

function Recent({ log }) {
  const appLang = useAppLang();
  if (!log.length) {
    return (
      <div className="ghar-card flex flex-1 flex-col items-center justify-center rounded-2xl p-4 text-center">
        <Sparkles className="mb-1.5 h-5 w-5 text-[var(--g-turmeric)]" />
        <div className="text-[13px] font-semibold">Nothing said yet</div>
        <div className="text-[12px] text-muted">Tap “Food is ready” and every screen at home hears it.</div>
      </div>
    );
  }
  return (
    <div className="ghar-card flex-1 rounded-2xl p-3">
      <div className="mb-1.5 text-[11px] font-bold uppercase tracking-[0.07em] text-faint">Just said</div>
      <ul className="flex max-h-[168px] flex-col gap-1 overflow-y-auto pr-1">
        {log.slice(0, 8).map((x) => (
          <li key={x.id} className="flex items-center gap-2.5 rounded-xl px-1.5 py-1">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[11.5px] font-bold text-white" style={{ background: `hsl(${hueFor(x.from.name)} 55% 50%)` }}>{(x.from.name || '?')[0].toUpperCase()}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{(x.phrase && G.phrase(x.phrase) ? G.say(G.phrase(x.phrase), appLang) : x.text) || 'Voice message'}</div>
              <div className="truncate text-[11px] text-muted">{x.from.name} · {timeAgo(x.at)}</div>
            </div>
            {x.voice && <VoiceButton id={x.id} ms={x.voiceMs} small />}
          </li>
        ))}
      </ul>
    </div>
  );
}

// ================================================================================================
// Family board
// ================================================================================================

function Board({ st, setSt, toast }) {
  const [undo, setUndo] = useState(null); // the last removed item
  const op = async (o) => {
    try { const board = await api.gharBoard(o); setSt((s) => s && { ...s, board }); return true; } catch (e) { toast(clean(e), 'error'); return false; }
  };
  const remove = async (it) => { if (await op({ op: 'remove', id: it.id })) { setUndo(it); setTimeout(() => setUndo((u) => (u?.id === it.id ? null : u)), 6000); } };
  const board = st?.board || G.emptyBoard();
  const copy = () => { navigator.clipboard.writeText(G.asText(board, 'shop', 'Shopping list')); toast('Shopping list copied. Paste it in WhatsApp.'); };
  return (
    <section className="mt-6">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="ghar-leaf grid h-9 w-9 place-items-center rounded-xl text-white"><ListTodo className="h-[18px] w-[18px]" /></span>
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold">Family board</div>
          <div className="text-[12px] text-muted">Everyone at home can add and tick from their phone. The TV shows it big.{st?.tvs?.length ? ` On ${plural(st.tvs.length, 'TV')} now.` : ''}</div>
        </div>
        <AnimatePresence>
          {undo && (
            <motion.div initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="flex items-center gap-2 rounded-xl border border-line bg-raised px-3 py-1.5 text-[12.5px]">
              Removed “<b className="max-w-[160px] truncate">{undo.text}</b>”
              <button className="no-drag flex items-center gap-1 font-semibold text-accent" onClick={() => { op({ op: 'restore', item: undo }); setUndo(null); }}><RotateCcw className="h-3.5 w-3.5" /> Undo</button>
            </motion.div>
          )}
        </AnimatePresence>
        <Button variant="soft" onClick={copy}><Copy className="h-4 w-4" /> Copy shopping list</Button>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {Object.keys(G.LISTS).map((k) => <ListCard key={k} k={k} board={board} op={op} remove={remove} />)}
      </div>
    </section>
  );
}

function ListCard({ k, board, op, remove }) {
  const meta = LIST_META[k];
  const L = G.LISTS[k];
  const items = G.view(board, k);
  const [text, setText] = useState('');
  const [qty, setQty] = useState('');
  const open = items.filter((x) => !x.done).length;
  const doneN = items.length - open;
  const add = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    if (await op({ op: 'add', list: k, text, qty })) { setText(''); setQty(''); }
  };
  return (
    <div className="ghar-list flex min-h-[300px] flex-col rounded-[20px]" style={{ '--t': meta.hue }}>
      <div className="flex items-center gap-2.5 px-4 pb-2 pt-3.5">
        <span className="ghar-li grid h-8 w-8 place-items-center rounded-[10px]"><meta.Icon className="h-4 w-4" strokeWidth={2.1} /></span>
        <div className="min-w-0 flex-1">
          <b className="block text-[14px] font-semibold leading-tight">{L.en}</b>
        </div>
        <span className="rounded-full px-2 py-0.5 text-[11.5px] font-bold tabular" style={{ background: 'color-mix(in oklab, var(--t) 14%, transparent)', color: 'var(--t)' }}>{open}</span>
      </div>
      <form onSubmit={add} className="mx-3 flex items-center gap-1.5 rounded-xl border border-line bg-raised p-1 pl-3 focus-within:border-[var(--t)]">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={meta.ph} maxLength={200} className="no-drag h-8 min-w-0 flex-1 bg-transparent text-[13px] outline-none" />
        {k === 'shop' && <input value={qty} onChange={(e) => setQty(e.target.value)} placeholder="Qty" maxLength={24} aria-label="Quantity" className="no-drag h-8 w-[54px] rounded-lg bg-[var(--line)] px-2 text-center text-[12.5px] outline-none" />}
        <button type="submit" disabled={!text.trim()} aria-label={`Add to ${L.en}`} className="no-drag grid h-8 w-8 place-items-center rounded-lg text-white disabled:opacity-40" style={{ background: 'var(--t)' }}><Plus className="h-4 w-4" /></button>
      </form>
      <ul className="mt-2 flex flex-1 flex-col gap-0.5 px-2 pb-2">
        <AnimatePresence initial={false}>
          {items.map((it) => (
            <motion.li key={it.id} layout initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.16 }}
              className="group flex items-start gap-2.5 rounded-xl px-2 py-1.5 hover:bg-[var(--line)]">
              <button onClick={() => op({ op: 'toggle', id: it.id })} role="checkbox" aria-checked={it.done} aria-label={it.text}
                className={`no-drag mt-0.5 grid h-[19px] w-[19px] shrink-0 place-items-center rounded-md border-2 transition-colors ${it.done ? 'border-[var(--t)] bg-[var(--t)] text-white' : 'border-line-strong'}`}>
                {it.done && <Check className="h-3 w-3" strokeWidth={3} />}
              </button>
              <div className="min-w-0 flex-1">
                <div className={`break-words text-[13.5px] leading-snug ${it.done ? 'text-faint line-through' : ''}`}>
                  {it.pin && <Pin className="mr-1 inline h-3 w-3 -rotate-45 text-[var(--t)]" />}{it.text}{it.qty && <span className="ml-1.5 rounded-md bg-[var(--line)] px-1.5 py-px text-[11.5px] font-semibold text-muted">{it.qty}</span>}
                </div>
                <div className="text-[10.5px] text-faint">{it.done ? `✓ ${it.doneBy || ''} · ${timeAgo(it.doneAt)}` : `${it.by || ''} · ${timeAgo(it.at)}`}</div>
              </div>
              <span className="flex shrink-0 opacity-0 transition-opacity group-hover:opacity-100">
                {k === 'note' && <button onClick={() => op({ op: 'pin', id: it.id })} title={it.pin ? 'Unpin' : 'Pin to the top'} className="no-drag grid h-7 w-7 place-items-center rounded-lg text-muted hover:text-fg"><Pin className="h-3.5 w-3.5" /></button>}
                <button onClick={() => remove(it)} title="Remove" className="no-drag grid h-7 w-7 place-items-center rounded-lg text-muted hover:text-bad"><X className="h-3.5 w-3.5" /></button>
              </span>
            </motion.li>
          ))}
        </AnimatePresence>
        {!items.length && <li className="m-auto max-w-[220px] py-6 text-center text-[12.5px] text-faint">{k === 'shop' ? 'Nothing to buy. Add what’s running low and anyone going out sees it.' : k === 'todo' ? 'No chores yet.' : 'Notes for the whole family.'}</li>}
      </ul>
      {doneN > 0 && (
        <button onClick={() => op({ op: 'clearDone', list: k })} className="no-drag mx-3 mb-3 flex h-8 items-center justify-center gap-1.5 rounded-xl border border-dashed border-line-strong text-[12px] font-semibold text-muted hover:text-fg">
          <Trash2 className="h-3.5 w-3.5" /> {`Clear ${doneN} done`}
        </button>
      )}
    </div>
  );
}

// ================================================================================================
// An announcement arriving on this PC (shown over any page)
// ================================================================================================

export function GharAnnounceLayer() {
  const appLang = useAppLang();
  const [a, setA] = useState(null);
  const [replied, setReplied] = useState('');
  const audio = useRef(null);
  const timer = useRef(null);
  const close = useCallback(() => { setA(null); audio.current?.pause(); clearTimeout(timer.current); }, []);
  useEffect(() => api.onGhar?.((m) => {
    if (m.type !== 'announce') return;
    const x = m.a;
    setA(x); setReplied('');
    audio.current?.pause();
    const took = G.chime(x.tone, 0.6);
    if (x.voice) setTimeout(() => { audio.current = new Audio(x.voice); audio.current.play().catch(() => {}); }, took || 400);
    clearTimeout(timer.current);
    timer.current = setTimeout(close, Math.max(30000, (x.voiceMs || 0) + 20000));
  }), [close]);
  useEffect(() => { if (!a) return; const k = (e) => e.key === 'Escape' && close(); addEventListener('keydown', k); return () => removeEventListener('keydown', k); }, [a, close]);
  const reply = async (p) => {
    setReplied(p.id);
    try { await api.gharAnnounce({ phrase: p.id, lang: G.pageLang() }); setTimeout(close, 900); } catch { setReplied(''); }
  };
  const Icon = (a && PHRASE_ICON[G.phrase(a.phrase)?.icon]) || Megaphone;
  // A ready-made phrase shows in this PC's language, whatever language it was sent in.
  const known = a && G.phrase(a.phrase);
  const main = known ? G.say(known, appLang) : a?.text;
  const sub = known ? (appLang !== 'en' ? known.en : '') : a?.alt;
  return (
    <AnimatePresence>
      {a && (
        <motion.div key={a.id} className="fixed inset-0 z-[80] grid place-items-center bg-[rgba(10,8,6,.42)] backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
          <motion.div role="alertdialog" aria-label={`${a.from.name}: ${a.text}`} onClick={(e) => e.stopPropagation()}
            initial={{ scale: 0.92, y: 16 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.96, opacity: 0 }} transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="ghar ghar-pop relative w-[min(520px,92vw)] overflow-hidden rounded-[28px] p-7 text-center" style={{ '--t': TONE_HUE[a.tone] || TONE_HUE.call }}>
            <button onClick={close} aria-label="Close" className="no-drag absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full text-muted hover:bg-[var(--line)]"><X className="h-4 w-4" /></button>
            <div className="ghar-ring mx-auto grid h-20 w-20 place-items-center rounded-full text-white"><Icon className="h-9 w-9" strokeWidth={2} /></div>
            <div className="mt-4 text-[13px] font-semibold text-muted">{a.from.name} <span className="font-normal">· {a.from.kind === 'computer' ? 'PC' : 'phone'}</span></div>
            <div className="mt-1 font-display text-[34px] font-bold leading-tight tracking-tight">{main || 'Voice message'}</div>
            {sub && <div className="mt-1 text-[15px] text-muted">{sub}</div>}
            {a.voice && <div className="mt-4 flex justify-center"><VoiceButton url={a.voice} ms={a.voiceMs} /></div>}
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {G.PHRASES.filter((p) => p.reply).map((p) => (
                <button key={p.id} onClick={() => reply(p)} disabled={!!replied}
                  className={`no-drag flex h-10 items-center gap-1.5 rounded-full border px-4 text-[13.5px] font-semibold transition ${replied === p.id ? 'border-transparent bg-[var(--good)] text-white' : 'border-line bg-raised hover:border-line-strong'}`}>
                  {replied === p.id && <Check className="h-4 w-4" />}{G.say(p, appLang)}
                </button>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ================================================================================================
// Home's "at a glance" card: three announcements in one click, and what's on the shopping list
// ================================================================================================

export function GharGlance({ onOpen, toast }) {
  const appLang = useAppLang();
  const [st, setSt] = useState(null);
  const [sent, setSent] = useState('');
  useEffect(() => {
    api.gharState?.().then(setSt).catch(() => {});
    return api.onGhar?.((m) => { if (m.type === 'board') setSt((s) => s && { ...s, board: m.board }); });
  }, []);
  const say = async (p) => {
    try { const r = await api.gharAnnounce({ phrase: p.id, lang: G.pageLang() }); G.chime(p.tone, 0.25); setSent(p.id); setTimeout(() => setSent(''), 2400); if (!r.reached) toast('No other device is connected yet. Open DropWave on the phones and the TV.', 'error'); } catch (e) { toast(clean(e), 'error'); }
  };
  const shop = st ? G.view(st.board, 'shop').filter((x) => !x.done) : [];
  return (
    <section className="ghar ghar-hero overflow-hidden rounded-[20px] p-3.5">
      <button onClick={onOpen} className="no-drag flex w-full items-center gap-2.5 text-left">
        <span className="ghar-ink grid h-9 w-9 place-items-center rounded-xl text-white"><Megaphone className="h-[18px] w-[18px]" /></span>
        <span className="min-w-0 flex-1"><b className="block text-[14px] font-semibold leading-tight">Family</b><small className="block text-[11.5px] text-muted">Tell everyone at home</small></span>
        <span className="text-[11.5px] font-semibold text-[var(--g-ink)]">Open</span>
      </button>
      <div className="mt-3 grid grid-cols-3 gap-1.5">
        {['food', 'chai', 'down'].map((id) => {
          const p = G.phrase(id); const Icon = PHRASE_ICON[p.icon];
          return (
            <button key={id} onClick={() => say(p)} title={p.en}
              className="ghar-phrase no-drag relative flex flex-col items-center gap-1 overflow-hidden rounded-xl px-1 py-2 text-center" style={{ '--t': TONE_HUE[p.tone] }}>
              <span className="ghar-pi grid h-7 w-7 place-items-center rounded-lg">{sent === id ? <Check className="h-3.5 w-3.5" /> : <Icon className="h-3.5 w-3.5" />}</span>
              <span className="w-full truncate text-[11.5px] font-semibold">{G.say(p, appLang)}</span>
            </button>
          );
        })}
      </div>
      <button onClick={onOpen} className="no-drag mt-2.5 flex w-full items-center gap-2.5 rounded-xl border border-[var(--g-line)] bg-raised px-3 py-2 text-left">
        <ShoppingBasket className="h-4 w-4 shrink-0 text-[var(--g-leaf)]" />
        <span className="min-w-0 flex-1 truncate text-[12.5px]">{shop.length ? <><b>{`${shop.length} to buy`}</b> <span className="text-muted">· {shop.slice(0, 4).map((x) => x.text).join(', ')}</span></> : <span className="text-muted">Shopping list is empty</span>}</span>
      </button>
    </section>
  );
}
