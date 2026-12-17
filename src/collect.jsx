// Wedding / function photos: guests scan one QR and send their photos and videos in full quality to this PC.
// Each guest's files land in their own folder, and they show up here as they arrive. Guests can only send.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  PartyPopper, QrCode, Monitor, Download, FolderOpen, Power, Loader2, Wifi, Router, TriangleAlert, Image as ImageIcon, Play, Tv,
  CalendarDays, HardDrive, PackageOpen, FileArchive, Copy, Check, Pencil, Plus, ChevronDown, ShieldCheck, UserRound, Send, X, RefreshCw,
} from 'lucide-react';
import { api, fmtSize, timeAgo, hueFor } from './lib.js';
import { Button } from './components.jsx';

const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const initialsOf = (n = '') => { const p = String(n).replace(/['’]s\b.*/i, '').split(/\s*(?:&|and|weds|\+|,)\s*/i).filter(Boolean); return p.length > 1 ? `${p[0][0]} & ${p[1][0]}` : String(n).trim().slice(0, 2); };
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const thumbCache = new Map();
function Thumb({ f, fresh }) {
  const [src, setSrc] = useState(thumbCache.get(f.id) || null);
  useEffect(() => {
    if (thumbCache.has(f.id)) return setSrc(thumbCache.get(f.id));
    let live = true;
    api.collectThumb(f.id).then((u) => { thumbCache.set(f.id, u); if (live) setSrc(u); }).catch(() => {});
    return () => { live = false; };
  }, [f.id]);
  return (
    <button onClick={() => api.collectOpen({ file: f.id })} title={`${f.name} · ${fmtSize(f.size)}`}
      className={`no-drag group relative aspect-square overflow-hidden rounded-[10px] bg-[var(--line)] ${fresh ? 'wed-new' : ''}`}>
      {src ? <img src={src} alt="" className="h-full w-full object-cover transition group-hover:scale-[1.04]" />
        : <span className="grid h-full w-full place-items-center text-faint">{f.video ? <Play className="h-5 w-5" /> : <ImageIcon className="h-5 w-5" />}</span>}
      {f.video && <span className="absolute bottom-1 left-1.5 flex items-center gap-0.5 text-[10.5px] font-bold text-white [text-shadow:0_1px_3px_#000]"><Play className="h-3 w-3 fill-white" />{fmtSize(f.size)}</span>}
    </button>
  );
}

function Stat({ n, label }) {
  return (
    <div className="wed-card rounded-2xl px-3.5 py-2.5">
      <div className="text-[24px] font-semibold leading-tight tabular" style={{ color: 'var(--w-ink)' }}>{n}</div>
      <div className="wed-soft text-[10.5px] font-bold uppercase tracking-[0.07em]">{label}</div>
    </div>
  );
}

function Arch({ ev, className = '' }) {
  return (
    <div className={`wed-arch wed-serif grid shrink-0 place-items-center text-white ${className}`} style={ev.coverUrl ? { backgroundImage: `url(${ev.coverUrl})` } : undefined}>
      {!ev.coverUrl && (ev.name ? <span className="text-[30px] font-semibold">{initialsOf(ev.name)}</span> : <PartyPopper className="h-10 w-10 opacity-90" />)}
    </div>
  );
}

function Arriving({ p }) {
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const finished = p.status === 'completed';
  return (
    <motion.div layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }}
      className="flex items-center gap-3 rounded-2xl border px-3.5 py-2.5" style={{ background: 'color-mix(in oklab, var(--w-gold) 9%, var(--w-chip))', borderColor: 'color-mix(in oklab, var(--w-gold) 35%, transparent)' }}>
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-[13px] font-bold text-white" style={{ background: `hsl(${hueFor(p.cid || p.id)} 60% 52%)` }}>{(p.guest || 'G')[0].toUpperCase()}</span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px]"><b>{p.guest || 'A guest'}</b> {finished ? 'sent' : 'is sending'} {plural(p.count, 'file')}</div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full" style={{ background: 'color-mix(in oklab, var(--w-gold) 20%, transparent)' }}>
          <motion.i className="block h-full rounded-full" style={{ background: finished ? 'var(--good)' : 'linear-gradient(90deg,var(--w-gold),var(--w-saffron))' }} animate={{ width: `${finished ? 100 : pct}%` }} />
        </div>
      </div>
      <div className="wed-soft shrink-0 text-right text-[12px] tabular">
        {finished ? <span className="font-semibold text-good">Done</span> : p.waiting ? <span className="text-warn">Wi-Fi dropped, waiting…</span> : `${fmtSize(p.done)} of ${fmtSize(p.total)}`}
        <div>{p.received} / {p.count}</div>
      </div>
    </motion.div>
  );
}

function GuestGroup({ g, fresh }) {
  const [all, setAll] = useState(false);
  const shown = all ? g.files : g.files.slice(0, 16);
  return (
    <motion.section layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="mb-5">
      <div className="mb-2 flex items-center gap-2.5">
        <span className="grid h-7 w-7 place-items-center rounded-full text-[12px] font-bold text-white" style={{ background: `hsl(${hueFor(g.id)} 55% 50%)` }}>{(g.name || 'G')[0].toUpperCase()}</span>
        <b className="text-[14.5px]">{g.name}</b>
        <span className="wed-soft truncate text-[12.5px]">· {[g.photos && plural(g.photos, 'photo'), g.videos && plural(g.videos, 'video')].filter(Boolean).join(' · ')} · {fmtSize(g.bytes)} · {timeAgo(g.last)}</span>
        <span className="flex-1" />
        <button className="no-drag flex items-center gap-1 text-[12px] font-semibold text-muted hover:text-fg" onClick={() => api.collectOpen({ guest: g.id })}><FolderOpen className="h-3.5 w-3.5" /> {g.folder}</button>
      </div>
      <div className="grid grid-cols-8 gap-1.5">
        {shown.map((f) => <Thumb key={f.id} f={f} fresh={fresh.has(f.id)} />)}
        {!all && g.files.length > 16 && (
          <button className="no-drag grid aspect-square place-items-center rounded-[10px] border border-dashed border-line-strong text-[13px] font-semibold text-muted hover:text-fg" onClick={() => setAll(true)}>+{g.files.length - 16}</button>
        )}
      </div>
    </motion.section>
  );
}

function Menu({ label, Icon, items, primary }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => { if (!open) return; const off = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); }; addEventListener('mousedown', off); return () => removeEventListener('mousedown', off); }, [open]);
  return (
    <div ref={ref} className="relative">
      <Button variant={primary ? 'primary' : 'soft'} className={primary ? 'wed-gold !bg-none' : ''} onClick={() => setOpen((o) => !o)}><Icon className="h-4 w-4" /> {label} <ChevronDown className="h-3.5 w-3.5" /></Button>
      <AnimatePresence>
        {open && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="absolute left-0 top-11 z-20 w-[290px] rounded-2xl border border-line bg-[var(--panel-solid,var(--raised))] p-1.5 shadow-xl">
            {items.map(([I, title, text, fn]) => (
              <button key={title} className="no-drag flex w-full items-start gap-2.5 rounded-xl px-2.5 py-2 text-left hover:bg-[var(--line)]" onClick={() => { setOpen(false); fn(); }}>
                <I className="mt-0.5 h-4 w-4 shrink-0 text-accent" /><span><span className="block text-[13px] font-semibold">{title}</span><span className="block text-[11.5px] text-muted">{text}</span></span>
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------- first screen: make an event ----------
function Setup({ s, run, busy }) {
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [dir, setDir] = useState('');
  const [cover, setCover] = useState(null);
  const folder = dir || `${s.defaultDir}\\${name.replace(/[<>:"|?*\\/]/g, '_').trim() || '…'}`;
  const ev = { name: name.trim(), coverUrl: cover?.url };
  return (
    <div className="mx-auto max-w-[920px] px-7 pb-10 pt-7">
      <h1 className="font-display text-[22px] font-semibold tracking-tight">Event photos</h1>
      <p className="mt-0.5 text-[13px] text-muted">Guests scan one QR and send their photos and videos to this PC in full quality. No app, no internet, no WhatsApp blur.</p>
      <p className="mt-1 text-[13px] text-muted">For weddings, birthdays, school and office functions, trips and pujas.</p>
      <div className="wed mt-5 overflow-hidden rounded-[22px] wed-hero">
        <div className="wed-toran" /><div className="wed-toran2" />
        <div className="grid gap-7 p-7 sm:grid-cols-[180px_1fr]">
          <div className="grid justify-items-center gap-2.5">
            <Arch ev={ev} className="h-[200px] w-[164px]" />
            <button className="no-drag flex items-center gap-1.5 text-[12.5px] font-semibold wed-maroon hover:underline" onClick={() => api.collectPickCover().then((c) => c && setCover(c))}>
              <ImageIcon className="h-3.5 w-3.5" /> {cover ? 'Change cover photo' : 'Add a cover photo'}
            </button>
            {cover && <button className="no-drag text-[11.5px] text-faint hover:text-fg" onClick={() => setCover(null)}>Remove</button>}
          </div>
          <div className="min-w-0">
            <label className="block text-[12px] font-semibold uppercase tracking-[0.06em] wed-soft">Event name</label>
            <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Riya’s birthday" style={{ outline: 'none', color: 'var(--w-maroon)' }}
              className="wed-serif no-drag mt-1.5 h-14 w-full rounded-2xl border border-[var(--w-line)] bg-[var(--w-chip)] px-4 text-[26px] font-semibold placeholder:text-[color-mix(in_oklab,var(--w-soft)_55%,transparent)] focus:border-[var(--w-gold)]" />
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block text-[12px] font-semibold uppercase tracking-[0.06em] wed-soft">Date (optional)
                <div className="relative mt-1.5"><CalendarDays className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-faint" />
                  <input value={date} onChange={(e) => setDate(e.target.value)} maxLength={40} placeholder="Sat, 12 December" style={{ outline: 'none' }}
                    className="no-drag h-11 w-full rounded-xl border border-[var(--w-line)] bg-[var(--w-chip)] pl-9 pr-3 text-[14px] normal-case tracking-normal text-fg focus:border-[var(--w-gold)]" /></div>
              </label>
              <div className="text-[12px] font-semibold uppercase tracking-[0.06em] wed-soft">Save photos in
                <button className="no-drag mt-1.5 flex h-11 w-full items-center gap-2 rounded-xl border border-[var(--w-line)] bg-[var(--w-chip)] px-3 text-left text-[13px] font-normal normal-case tracking-normal text-fg hover:border-[var(--w-gold)]"
                  onClick={() => api.collectPickDir().then((d) => d && setDir(d))} title={folder}>
                  <FolderOpen className="h-4 w-4 shrink-0 text-faint" /><span className="min-w-0 flex-1 truncate">{folder}</span><span className="text-[12px] font-semibold wed-maroon">Change</span>
                </button>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <Button variant="primary" className="wed-btn !bg-none !h-11 !px-5 text-[14.5px]" disabled={!name.trim() || busy === 'create'}
                onClick={() => run('create', () => api.collectCreate({ name, date, dir, cover: cover?.path }))}>
                {busy === 'create' ? <Loader2 className="h-4 w-4 animate-spin" /> : <PartyPopper className="h-4 w-4" />} Start collecting
              </Button>
              <span className="text-[12px] wed-soft">Each guest gets their own folder. The same QR works all day, even after a restart.</span>
            </div>
          </div>
        </div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {[[QrCode, 'Show the QR', 'On a table card, a poster, or big on a TV. The venue has no Wi-Fi? Use this PC’s own.'],
          [UserRound, 'Guests send', 'Any phone, no app. They pick photos and videos and tap Send. Big videos resume if the Wi-Fi drops.'],
          [PackageOpen, 'You keep everything', 'Sorted by guest, duplicates skipped. Play a slideshow, then copy it all or save one ZIP.']].map(([I, t, d], i) => (
          <div key={t} className="rounded-2xl border border-line bg-raised p-4">
            <div className="flex items-center gap-2.5"><span className="grid h-8 w-8 place-items-center rounded-xl text-[13px] font-extrabold text-white" style={{ background: '#7a1f2b' }}>{i + 1}</span><I className="h-[18px] w-[18px] text-[#d35400]" /></div>
            <div className="mt-2.5 text-[14px] font-semibold">{t}</div><div className="mt-1 text-[12.5px] leading-relaxed text-muted">{d}</div>
          </div>
        ))}
      </div>
      {!!s.events.length && <PastEvents s={s} run={run} />}
    </div>
  );
}

function PastEvents({ s, run }) {
  return (
    <div className="mt-7">
      <h2 className="font-display text-[15px] font-semibold">Earlier events</h2>
      <div className="mt-2.5 divide-y divide-[var(--line)] rounded-2xl border border-line bg-raised">
        {s.events.map((e) => (
          <button key={e.id} className="no-drag flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-[var(--line)]" onClick={() => run('switch', () => api.collectSwitch(e.id))}>
            <PartyPopper className="h-4 w-4 text-[#d35400]" /><span className="wed-serif text-[15px] font-semibold">{e.name}</span>
            <span className="text-[12px] text-faint">{e.date || new Date(e.created).toLocaleDateString()} · {plural(e.photos, 'photo')} · {plural(e.videos, 'video')} · {plural(e.guests, 'guest')} · {fmtSize(e.bytes)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- the venue's Wi-Fi or this PC's own ----------
function WifiCard({ s, run, busy, toast }) {
  const w = s.wifi, hs = w.hotspot || {};
  const own = w.mode === 'own';
  const [ask, setAsk] = useState(false);
  return (
    <div className="wed-card rounded-[18px] p-4">
      <div className="text-[11px] font-bold uppercase tracking-[0.07em] wed-soft">Venue Wi-Fi</div>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        {[['router', Router, 'Venue’s Wi-Fi'], ['own', Wifi, 'This PC’s Wi-Fi']].map(([m, I, t]) => (
          <button key={m} aria-pressed={w.mode === m} onClick={() => (m === 'own' ? !own && setAsk(true) : own && run('wifi', () => api.collectWifi({ mode: 'router' })))}
            className={`no-drag flex items-center gap-1.5 rounded-xl border px-2.5 py-2 text-[12.5px] font-semibold ${w.mode === m ? 'border-[var(--w-gold)] bg-[color-mix(in_oklab,var(--w-gold)_12%,transparent)]' : 'border-line text-muted hover:text-fg'}`}><I className="h-4 w-4" />{t}</button>
        ))}
      </div>
      {ask && (
        <div className="mt-2.5 rounded-xl border border-warn/40 bg-warn/10 p-3 text-[12px] leading-snug">
          <div className="flex gap-2"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" /><span>DropWave turns on Windows <b>Mobile hotspot</b> and <b>changes its name and password</b> to the event’s. Phones on it also use this PC’s internet. Good for venues with no router.</span></div>
          <div className="mt-2 flex gap-1.5"><Button variant="primary" className="!h-8" disabled={busy === 'wifi'} onClick={() => { setAsk(false); run('wifi', () => api.collectWifi({ mode: 'own' })); }}>Use this PC’s Wi-Fi</Button><Button variant="ghost" className="!h-8" onClick={() => setAsk(false)}>Cancel</Button></div>
        </div>
      )}
      {own ? (
        <div className="mt-2.5 text-[12.5px] leading-snug">
          <div className="font-semibold">“{w.ssid}” · <span className="font-mono">{w.pass}</span></div>
          <div className="mt-1 flex items-center gap-1.5">
            {hs.busy ? <span className="flex items-center gap-1.5 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Switching…</span>
              : hs.on ? <span className="font-semibold text-good">On · {plural(hs.clients, 'phone')} joined</span>
                : <><span className="text-muted">Off</span>{s.event?.open && <button className="no-drag ml-1 font-semibold text-accent hover:underline" onClick={() => run('hs', () => api.collectHotspot(true))}>Turn on</button>}</>}
          </div>
          {hs.message && !hs.busy && !hs.on && <div className="mt-1 text-[11.5px] text-warn">{hs.message}</div>}
          <div className="mt-2 flex flex-wrap gap-1.5">
            <Button variant="soft" className="!h-8 !text-[12px]" onClick={() => run('bigwifi', () => api.collectBigQr('wifi'))}><Monitor className="h-3.5 w-3.5" /> Wi-Fi QR on screen</Button>
            <Button variant="soft" className="!h-8 !text-[12px]" onClick={() => run('wcard', async () => { const r = await api.collectPoster('wifi'); if (r?.ok) toast?.('Wi-Fi card saved'); })}><Download className="h-3.5 w-3.5" /> Wi-Fi card</Button>
          </div>
          <div className="mt-2 text-[11.5px] text-faint">The Wi-Fi QR is on its own card, never next to the photo QR, so a camera can’t pick the wrong one.</div>
        </div>
      ) : (
        <div className="mt-2.5 text-[12px] leading-snug text-muted">Guests join the venue’s Wi-Fi, then scan. They reach this PC at <b className="text-fg">{s.address.now}</b>.</div>
      )}
    </div>
  );
}

function EditEvent({ ev, run, onClose }) {
  const [name, setName] = useState(ev.name);
  const [date, setDate] = useState(ev.date || '');
  return (
    <div className="wed-card mt-3 rounded-[18px] p-4">
      <div className="text-[11px] font-bold uppercase tracking-[0.07em] wed-soft">Event</div>
      <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} style={{ outline: 'none' }} className="wed-serif no-drag mt-2 h-10 w-full rounded-xl border border-line bg-[var(--bg)] px-3 text-[16px] font-semibold focus:border-[var(--w-gold)]" />
      <input value={date} onChange={(e) => setDate(e.target.value)} maxLength={40} placeholder="Date (optional)" style={{ outline: 'none' }} className="no-drag mt-2 h-9 w-full rounded-xl border border-line bg-[var(--bg)] px-3 text-[13px] focus:border-[var(--w-gold)]" />
      <div className="mt-2 flex flex-wrap gap-1.5">
        <Button variant="primary" className="!h-8" onClick={() => run('edit', async () => { await api.collectUpdate({ name, date }); onClose(); })}><Check className="h-3.5 w-3.5" /> Save</Button>
        <Button variant="soft" className="!h-8" onClick={() => run('cover', async () => { const c = await api.collectPickCover(); if (c) await api.collectUpdate({ cover: c.path }); })}><ImageIcon className="h-3.5 w-3.5" /> Cover photo</Button>
        <Button variant="ghost" className="!h-8" onClick={onClose}>Cancel</Button>
      </div>
    </div>
  );
}

// ---------- the event ----------
function EventView({ s, run, busy, toast }) {
  const ev = s.event;
  const [edit, setEdit] = useState(false);
  const [copied, setCopied] = useState(false);
  const [fresh, setFresh] = useState(() => new Set());
  const seenRef = useRef(null);
  // Photos that arrived while this page is open get a marigold ring for a little while.
  useEffect(() => {
    const ids = ev.guestList.flatMap((g) => g.files.map((f) => f.id));
    if (!seenRef.current) { seenRef.current = new Set(ids); return; }
    const neu = ids.filter((id) => !seenRef.current.has(id));
    neu.forEach((id) => seenRef.current.add(id));
    if (!neu.length) return;
    setFresh((f) => new Set([...f, ...neu]));
    const t = setTimeout(() => setFresh((f) => { const n = new Set(f); neu.forEach((id) => n.delete(id)); return n; }), 20000);
    return () => clearTimeout(t);
  }, [ev.guestList]);
  const own = s.wifi.mode === 'own';
  const copy = async () => { try { await navigator.clipboard.writeText(ev.url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} };
  const exp = s.exporting;
  const fits = ev.free != null ? Math.floor(ev.free / (4.5 * 1048576)) : null;

  return (
    <div className="wed mx-auto max-w-[1120px] px-7 pb-10 pt-6">
      <div className="overflow-hidden rounded-[22px] wed-hero">
        <div className="wed-toran" /><div className="wed-toran2" />
        <div className="flex flex-wrap items-center gap-6 px-7 pb-6 pt-3">
          <Arch ev={ev} className="h-[150px] w-[124px]" />
          <div className="min-w-[260px] flex-1">
            <h1 className="wed-serif wed-maroon text-[36px] font-semibold leading-tight">{ev.name}</h1>
            <div className="wed-soft mt-1 truncate text-[13.5px]">{ev.date ? `${ev.date} · ` : ''}Saved in {ev.dir}</div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {ev.open
                ? <span className="wed-card inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold text-good"><span className="h-2 w-2 rounded-full bg-good shadow-[0_0_0_4px_color-mix(in_oklab,var(--good)_20%,transparent)]" /> Collecting · guests can send now</span>
                : <span className="wed-card inline-flex items-center gap-2 rounded-full px-3 py-1 text-[13px] font-semibold text-muted"><span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" /> Paused · the QR doesn’t work</span>}
              <button className="no-drag flex items-center gap-1 text-[12.5px] font-semibold wed-soft hover:text-fg" onClick={() => setEdit((e) => !e)}><Pencil className="h-3.5 w-3.5" /> Edit</button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:w-[300px]">
            <Stat n={ev.photos} label="Photos" /><Stat n={ev.videos} label="Videos" />
            <Stat n={ev.guestList.length} label="Guests" /><Stat n={fmtSize(ev.bytes)} label="Received" />
          </div>
        </div>
      </div>

      {s.address.moved && (
        <div className="mt-4 flex flex-wrap items-center gap-3 rounded-2xl border border-warn/45 bg-warn/10 p-4">
          <TriangleAlert className="h-5 w-5 shrink-0 text-warn" />
          <div className="min-w-[220px] flex-1"><div className="text-[14px] font-semibold">The printed QR stopped working</div>
            <div className="text-[12.5px] text-muted">This PC’s address changed ({s.address.poster} → {s.address.now}). Save new cards, or use this PC’s own Wi-Fi so it never changes.</div></div>
          <Button variant="primary" onClick={() => run('card', async () => { const r = await api.collectPoster('card'); if (r?.ok) toast?.('New table card saved'); })}><Download className="h-4 w-4" /> Save new card</Button>
        </div>
      )}

      <div className="mt-5 grid gap-6 lg:grid-cols-[1fr_300px]">
        <div className="min-w-0">
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" className="wed-btn !bg-none" onClick={() => run('show', () => api.collectSlideshow())}><Tv className="h-4 w-4" /> Slideshow on TV</Button>
            <Button variant="soft" onClick={() => api.collectOpen({})}><FolderOpen className="h-4 w-4" /> Open folder</Button>
            <Menu primary label="Save everything" Icon={PackageOpen} items={[
              [Copy, 'Copy to a folder or pen drive', 'Every guest’s folder, full quality', () => run('export', async () => { const r = await api.collectExport(false); if (r?.ok) toast?.(`Copied ${plural(r.files, 'file')}`); })],
              [FileArchive, 'One ZIP file', 'Easy to share on a drive or a hard disk', () => run('export', async () => { const r = await api.collectExport(true); if (r?.ok) toast?.(`ZIP saved · ${plural(r.files, 'file')}`); })],
            ]} />
            <Menu label="Poster & table card" Icon={Download} items={[
              [Download, 'Poster (A4)', 'For the entrance or the stage', () => run('poster', async () => { const r = await api.collectPoster('poster'); if (r?.ok) toast?.('Poster saved'); })],
              [Download, 'Table card', 'Small, one for each table', () => run('card', async () => { const r = await api.collectPoster('card'); if (r?.ok) toast?.('Table card saved'); })],
            ]} />
          </div>

          {exp && (
            <div className="wed-card mt-3 flex items-center gap-3 rounded-2xl px-4 py-3 text-[13px]">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              <div className="min-w-0 flex-1">{exp.kind === 'zip' ? 'Making the ZIP…' : 'Copying everything…'} <span className="text-muted tabular">{fmtSize(exp.done)} of {fmtSize(exp.total)}</span>
                <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[var(--line)]"><i className="block h-full rounded-full bg-[var(--w-gold)]" style={{ width: `${exp.total ? (exp.done / exp.total) * 100 : 0}%` }} /></div></div>
              <Button variant="ghost" className="!h-8" onClick={() => api.collectCancelExport()}><X className="h-4 w-4" /> Stop</Button>
            </div>
          )}

          <div className="mt-4 space-y-2"><AnimatePresence initial={false}>{s.arriving.map((p) => <Arriving key={p.id} p={p} />)}</AnimatePresence></div>

          <div className="mt-4">
            {ev.guestList.map((g) => <GuestGroup key={g.id} g={g} fresh={fresh} />)}
            {!ev.guestList.length && !s.arriving.length && (
              <div className="grid place-items-center rounded-[22px] border border-dashed border-line-strong px-6 py-14 text-center">
                <PartyPopper className="h-8 w-8 text-[#d35400]" />
                <div className="wed-serif wed-maroon mt-3 text-[22px] font-semibold">{ev.open ? 'Waiting for the first photos…' : 'Start collecting to let guests send'}</div>
                <div className="mt-1 max-w-[440px] text-[13px] text-muted">Put the table card on each table or show the QR big on a screen. Photos show up here, sorted by guest, the moment they arrive.</div>
              </div>
            )}
          </div>
          {ev.dups > 0 && <div className="mt-1 flex items-center gap-1.5 text-[12px] text-faint"><RefreshCw className="h-3.5 w-3.5" /> {plural(ev.dups, 'duplicate photo')} skipped</div>}
        </div>

        <aside className="space-y-3">
          <div className="wed-card rounded-[18px] p-4 text-center">
            {own && <span className="inline-flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2.5 text-[12px] font-bold wed-maroon" style={{ background: 'color-mix(in oklab, var(--w-maroon) 12%, transparent)' }}><span className="grid h-5 w-5 place-items-center rounded-full bg-[#7a1f2b] text-[11px] text-white">2</span> Send photos</span>}
            {ev.open ? (
              <>
                <div className="mx-auto mt-2 w-[170px] rounded-2xl bg-white p-2 shadow-[0_0_0_1px_var(--w-line)]">{ev.qr ? <img src={ev.qr} alt="QR code guests scan to send photos" className="h-[154px] w-[154px]" /> : <Loader2 className="m-auto h-6 w-6 animate-spin text-black/40" />}</div>
                <div className="mt-2.5 text-[15px] font-bold">Guests scan to send</div>
                <div className="text-[12px] wed-soft">No app · full quality · their own folder</div>
                <div className="mt-2.5 flex items-center gap-1.5">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-[var(--bg)] px-2 py-1.5 text-left text-[11px] text-muted" title={ev.url}>{ev.url}</code>
                  <Button variant="soft" className="!h-8 !px-2.5" title="Copy link" onClick={copy}>{copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4" />}</Button>
                </div>
                <div className="mt-2.5 flex justify-center gap-1.5">
                  <Button variant="soft" className="!h-8 !text-[12px]" onClick={() => run('big', () => api.collectBigQr('send'))}><Monitor className="h-3.5 w-3.5" /> Big QR on screen</Button>
                  <Button variant="danger" className="!h-8 !text-[12px]" onClick={() => run('stop', () => api.collectStop())}><Power className="h-3.5 w-3.5" /> Pause</Button>
                </div>
              </>
            ) : (
              <div className="py-3">
                <QrCode className="mx-auto h-10 w-10 text-faint" />
                <div className="mt-2 text-[13px] text-muted">{s.webOn ? 'The QR is paused. Guests can’t send.' : 'Turn on “Phones & TVs” in Settings first.'}</div>
                <Button variant="primary" className="wed-btn !bg-none mt-3" disabled={busy === 'start' || !s.webOn} onClick={() => run('start', () => api.collectStart())}>{busy === 'start' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />} Start collecting</Button>
              </div>
            )}
          </div>
          <WifiCard s={s} run={run} busy={busy} toast={toast} />
          <div className="wed-card rounded-[18px] p-4">
            <div className="text-[11px] font-bold uppercase tracking-[0.07em] wed-soft">Disk</div>
            <div className="mt-1.5 flex items-center gap-2 text-[12.5px]"><HardDrive className="h-4 w-4 text-faint" />
              {ev.free == null ? <span className="text-muted">Unknown</span> : <span><b>{fmtSize(ev.free)} free</b> <span className="text-muted">· room for about {fits.toLocaleString()} photos</span></span>}</div>
          </div>
          {edit && <EditEvent ev={ev} run={run} onClose={() => setEdit(false)} />}
          <div className="flex flex-col gap-1.5 px-1 pt-1 text-[12px]">
            <button className="no-drag flex items-center gap-1.5 text-muted hover:text-fg" onClick={() => run('close', () => api.collectClose())}><Plus className="h-3.5 w-3.5" /> New event</button>
            <span className="flex items-center gap-1.5 text-faint"><ShieldCheck className="h-3.5 w-3.5" /> Guests can only send. Nobody can browse or download through the QR.</span>
          </div>
        </aside>
      </div>
      {!!s.events.length && <PastEvents s={s} run={run} />}
    </div>
  );
}

export function CollectView({ toast }) {
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => {
    api.collectState().then(setS).catch(() => {});
    const off = api.onCollect(setS);
    return () => off();
  }, []);
  const run = async (what, fn) => { setBusy(what); try { const r = await fn(); if (r && r.event !== undefined && r.events) setS(r); } catch (e) { toast?.(clean(e), 'error'); } finally { setBusy(''); } };
  if (!s) return <div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-faint" /></div>;
  return <div className="h-full overflow-y-auto">{s.event ? <EventView s={s} run={run} busy={busy} toast={toast} /> : <Setup s={s} run={run} busy={busy} />}</div>;
}
