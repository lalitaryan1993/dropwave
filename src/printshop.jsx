// Print shop: a counter QR any phone can scan to send PDFs and photos for printing (no app, no PIN),
// and the queue of jobs the customers sent. Customer files stay private: nothing is browsable.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Printer, QrCode, Monitor, Download, Copy, Check, FolderOpen, Trash2, FileText, Power, Loader2, Undo2, ScanLine, UserRound, ShieldCheck,
  Wifi, Router, TriangleAlert, RefreshCw, ChevronDown, Pin, ExternalLink, Send, X,
} from 'lucide-react';
import { api, fmtSize, timeAgo } from './lib.js';
import { Avatar, Button } from './components.jsx';

const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// A soft two-note chime when a customer's files arrive (the Windows notification is separate).
let audio = null;
export function printChime() {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    const t0 = audio.currentTime;
    [[880, 0], [1318, 0.11]].forEach(([f, d]) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + d);
      g.gain.exponentialRampToValueAtTime(0.07, t0 + d + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.38);
      o.connect(g).connect(audio.destination);
      o.start(t0 + d); o.stop(t0 + d + 0.4);
    });
  } catch {}
}

const thumbCache = new Map();
function Thumb({ job, i }) {
  const f = job.files[i];
  const key = `${job.id}:${i}`;
  const [src, setSrc] = useState(thumbCache.get(key) || null);
  useEffect(() => {
    if (thumbCache.has(key)) return setSrc(thumbCache.get(key));
    let live = true;
    api.printThumb(job.id, i).then((u) => { thumbCache.set(key, u); if (live) setSrc(u); }).catch(() => {});
    return () => { live = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const pdf = /\.pdf$/i.test(f.name);
  return (
    <div title={`${f.name} · ${fmtSize(f.size)}`} className="flex w-[72px] shrink-0 flex-col items-center gap-1">
      <div className="grid h-[64px] w-[64px] place-items-center overflow-hidden rounded-xl border border-line bg-[var(--line)] text-muted">
        {src ? <img src={src} alt="" className="h-full w-full object-cover" />
          : pdf ? <span className="grid place-items-center gap-0.5 text-bad"><FileText className="h-6 w-6" /><span className="text-[9.5px] font-extrabold tracking-wide">PDF</span></span>
            : <span className="text-[10px] font-extrabold uppercase">{f.name.split('.').pop().slice(0, 4)}</span>}
      </div>
      <div className="w-full truncate text-center text-[10.5px] text-faint">{f.name}</div>
    </div>
  );
}

function Chip({ children, tone }) {
  const t = tone === 'accent' ? 'border-accent/40 bg-accent/10 text-accent' : tone === 'good' ? 'border-good/40 bg-[color-mix(in_oklab,var(--good)_12%,transparent)] text-good' : 'border-line bg-raised text-muted';
  return <span className={`inline-flex h-6 items-center gap-1 rounded-full border px-2.5 text-[11.5px] font-semibold ${t}`}>{children}</span>;
}

function JobCard({ job, onAction, busy }) {
  const o = job.options || {};
  const printed = job.status === 'printed';
  const [confirm, setConfirm] = useState(false);
  useEffect(() => { if (!confirm) return; const t = setTimeout(() => setConfirm(false), 4000); return () => clearTimeout(t); }, [confirm]);
  const total = job.files.reduce((a, f) => a + f.size, 0);
  return (
    <motion.div layout initial={{ opacity: 0, y: 10 }} animate={{ opacity: printed ? 0.72 : 1, y: 0 }} exit={{ opacity: 0, scale: 0.97 }} transition={{ duration: 0.2 }}
      className={`rounded-2xl border bg-raised p-4 ${printed ? 'border-line' : 'border-accent/35 shadow-[0_10px_30px_-18px_var(--glow)]'}`}>
      <div className="flex items-start gap-3">
        <Avatar id={job.id} name={job.guest} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate text-[15px] font-semibold">{job.guest}</span>
            {printed ? <Chip tone="good"><Check className="h-3 w-3" /> Printed</Chip> : <Chip tone="accent">New</Chip>}
          </div>
          <div className="text-[12px] text-faint">{timeAgo(job.at)} · {job.files.length} file{job.files.length === 1 ? '' : 's'} · {fmtSize(total)}</div>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5">
          <Chip>{o.copies || 1} {(o.copies || 1) === 1 ? 'copy' : 'copies'}</Chip>
          <Chip>
            <i className={`inline-block h-2.5 w-2.5 rounded-full ${o.color === false ? 'border border-line-strong bg-[linear-gradient(90deg,#111_50%,#fff_50%)]' : 'bg-[conic-gradient(#ff5d5d,#ffd24d,#4ddc7a,#4dc3ff,#9a6bff,#ff5d5d)]'}`} />
            {o.color === false ? 'Black & white' : 'Colour'}
          </Chip>
        </div>
      </div>

      <div className="mt-3 flex gap-2.5 overflow-x-auto pb-1">
        {job.files.slice(0, 12).map((_, i) => <Thumb key={i} job={job} i={i} />)}
        {job.files.length > 12 && <div className="grid h-[64px] w-[64px] shrink-0 place-items-center rounded-xl border border-dashed border-line-strong text-[12px] font-semibold text-muted">+{job.files.length - 12}</div>}
      </div>

      {o.note && <div className="mt-2.5 rounded-xl border border-line bg-[var(--line)] px-3 py-2 text-[12.5px] leading-snug text-muted">“{o.note}”</div>}

      {!!job.gives?.length && (
        <div className="mt-2.5 rounded-xl border border-accent/30 bg-accent/[.06] px-3 py-2">
          <div className="mb-1.5 flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-accent"><Send className="h-3.5 w-3.5" /> Sent to {job.guest}</div>
          <ul className="space-y-1">
            {job.gives.map((f) => (
              <li key={f.id} className="flex items-center gap-2 text-[12.5px]">
                <FileText className="h-3.5 w-3.5 shrink-0 text-faint" />
                <span className="min-w-0 flex-1 truncate" title={f.name}>{f.name}</span>
                <span className="text-faint tabular">{fmtSize(f.size)}</span>
                {f.gotAt
                  ? <span className="flex items-center gap-1 font-semibold text-good"><Check className="h-3.5 w-3.5" /> Downloaded</span>
                  : <span className="text-muted">Waiting for their phone</span>}
                <button className="no-drag grid h-6 w-6 place-items-center rounded-md text-faint hover:bg-[var(--line)] hover:text-bad" title="Take back this file" aria-label={`Take back ${f.name}`}
                  onClick={() => onAction(job, 'ungive', f.id)}><X className="h-3.5 w-3.5" /></button>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button variant="primary" disabled={busy === 'print'} onClick={() => onAction(job, 'print')}>
          {busy === 'print' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Print
        </Button>
        <Button variant="soft" onClick={() => onAction(job, 'folder')}><FolderOpen className="h-4 w-4" /> Open folder</Button>
        {job.cid && (
          <Button variant="soft" disabled={busy === 'give'} title={`Send a scan, photo, PDF or bill to ${job.guest}'s phone`} onClick={() => onAction(job, 'give')}>
            {busy === 'give' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Send file to {job.guest.split(' ')[0]}
          </Button>
        )}
        <Button variant="soft" onClick={() => onAction(job, printed ? 'new' : 'printed')}>
          {printed ? <><Undo2 className="h-4 w-4" /> Mark as new</> : <><Check className="h-4 w-4" /> Mark printed</>}
        </Button>
        <span className="flex-1" />
        {confirm
          ? <Button variant="danger" className="!bg-[color-mix(in_oklab,var(--bad)_12%,transparent)]" onClick={() => onAction(job, 'delete')}><Trash2 className="h-4 w-4" /> Delete these files?</Button>
          : <Button variant="danger" title="Delete this job and its files" onClick={() => setConfirm(true)}><Trash2 className="h-4 w-4" /> Delete</Button>}
      </div>
    </motion.div>
  );
}

function Switch({ on, set, label }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)}
      className={`no-drag relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'grad-bg' : 'bg-[var(--line-strong)]'}`}>
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow" style={{ left: on ? 22 : 2 }} />
    </button>
  );
}

// Router steps to keep this PC's address fixed ("address reservation"). Every router names it a little
// differently, so the words to look for are listed.
function AddressGuide({ a }) {
  const code = 'rounded bg-[var(--line)] px-1.5 py-0.5 text-[11.5px] text-fg';
  const steps = [
    <>Open your router’s page{a.router ? <> (usually <a href={`http://${a.router}`} target="_blank" rel="noreferrer" className="font-semibold text-accent hover:underline">{a.router}<ExternalLink className="ml-0.5 inline h-3 w-3" /></a>)</> : null}. Its user name and password are often on a sticker under the router.</>,
    <>Find <b>DHCP</b>, then <b>Address reservation</b>. Some routers call it <i>Static lease</i>, <i>IP &amp; MAC binding</i> or <i>Reserved IP</i>.</>,
    <>Add this PC: {a.mac ? <>MAC <code className={code}>{a.mac}</code> and </> : null}address <code className={code}>{a.lan || a.now}</code>. Save.</>,
  ];
  return (
    <ol className="mt-3 space-y-2">
      {steps.map((t, i) => (
        <li key={i} className="flex gap-2.5 text-[12.5px] leading-relaxed text-muted">
          <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent/15 text-[11px] font-bold text-accent">{i + 1}</span><span>{t}</span>
        </li>
      ))}
      <li className="pl-[30px] text-[12px] text-faint">After this the router always gives this PC the same address, so the poster keeps working.</li>
    </ol>
  );
}

function ZoneTag({ n, label, where }) {
  return (
    <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px]">
      <span className="flex items-center gap-1.5 rounded-full bg-accent/12 py-0.5 pl-0.5 pr-2.5 font-semibold text-accent">
        <span className="grad-bg grid h-5 w-5 place-items-center rounded-full text-[11px] font-extrabold text-white">{n}</span>{label}
      </span>
      <span className="text-faint">{where}</span>
    </div>
  );
}

// Zone 1: the "join this PC's Wi-Fi" QR, on its own poster and its own screen, so it is never
// next to the Send files QR (a camera seeing both may open the wrong one).
function WifiZone({ s, hs, run, busy, toast }) {
  const w = s.wifi;
  return (
    <div className="mt-5 flex flex-wrap items-center gap-6 rounded-2xl border border-line bg-raised p-5">
      <div className="rounded-2xl bg-white p-2.5 shadow-[0_18px_40px_-20px_var(--glow)]">
        {w.qr ? <img src={w.qr} alt="QR code to join this PC's Wi-Fi" className="h-[210px] w-[210px]" /> : <div className="grid h-[210px] w-[210px] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-black/40" /></div>}
      </div>
      <div className="min-w-[240px] flex-1">
        <ZoneTag n={1} label="Wi-Fi zone" where="Put this at the door or on the wall" />
        <div className="font-display text-[20px] font-semibold tracking-tight">Join “{w.ssid}”</div>
        <div className="mt-0.5 text-[13px] text-muted">Customers scan this and tap Join. Phones remember it, so next time they skip this step.</div>
        <div className="mt-2.5 flex flex-wrap gap-x-5 gap-y-1 text-[12.5px]">
          <span className="text-faint">Wi-Fi name <b className="font-semibold text-fg">{w.ssid}</b></span>
          <span className="text-faint">Password <b className="font-mono font-semibold text-fg">{w.pass}</b></span>
        </div>
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5 rounded-xl border border-line bg-[var(--bg)] px-3 py-2 text-[12.5px]">
          <Wifi className={`h-4 w-4 ${hs.on ? 'text-good' : 'text-faint'}`} />
          {hs.busy ? <span className="flex items-center gap-1.5 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Starting this PC’s Wi-Fi…</span>
            : hs.on ? <span className="font-semibold text-good">Wi-Fi is on · {hs.clients} phone{hs.clients === 1 ? '' : 's'} joined</span>
              : <span className="text-muted">This PC’s Wi-Fi is off</span>}
          <span className="flex-1" />
          {!hs.busy && !hs.on && <Button variant="primary" className="!h-8" disabled={busy === 'hs'} onClick={() => run('hs', () => api.printHotspot(true))}><Power className="h-4 w-4" /> Start Wi-Fi</Button>}
          {hs.message && !hs.busy && !hs.on && <div className="flex w-full gap-2 text-[12px] leading-snug text-warn"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />{hs.message}</div>}
        </div>
        <div className="mt-3 flex flex-wrap gap-1.5">
          <Button variant="primary" onClick={() => run('second', () => api.printSecond('wifi'))}><Monitor className="h-4 w-4" /> Show on second screen</Button>
          <Button variant="soft" disabled={busy === 'wposter'} onClick={() => run('wposter', async () => { const r = await api.printPoster('wifi'); if (r?.ok) toast?.('Wi-Fi poster saved'); })}>
            {busy === 'wposter' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Save Wi-Fi poster
          </Button>
        </div>
      </div>
    </div>
  );
}

function WifiOption({ active, onPick, Icon, title, text, tag }) {
  return (
    <button onClick={onPick} aria-pressed={active}
      className={`no-drag flex flex-1 items-start gap-3 rounded-2xl border p-3.5 text-left transition ${active ? 'border-accent bg-accent/[.07] shadow-[0_10px_30px_-20px_var(--glow)]' : 'border-line hover:border-line-strong'}`}>
      <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${active ? 'grad-bg text-white' : 'bg-[var(--line)] text-muted'}`}><Icon className="h-[18px] w-[18px]" /></span>
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] font-semibold">{title}{tag && <span className="rounded-full bg-[color-mix(in_oklab,var(--good)_15%,transparent)] px-2 py-px text-[10.5px] font-semibold text-good">{tag}</span>}</span>
        <span className="mt-0.5 block text-[12px] leading-snug text-muted">{text}</span>
      </span>
    </button>
  );
}

// How customers' phones reach this PC: the shop's router, or this PC's own Wi-Fi (Mobile hotspot).
function ConnectCard({ s, run, busy, toast }) {
  const w = s.wifi, a = s.address, hs = w.hotspot || {};
  const own = w.mode === 'own';
  const [ssid, setSsid] = useState(w.ssid);
  const [pass, setPass] = useState(w.pass);
  const [guide, setGuide] = useState(false);
  useEffect(() => { setSsid(w.ssid); setPass(w.pass); }, [w.ssid, w.pass]);
  const dirty = own && (ssid !== w.ssid || pass !== w.pass);
  const pick = (mode) => mode !== w.mode && run('wifi', () => api.printWifi({ mode }));

  const status = hs.busy ? <span className="flex items-center gap-1.5 text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Switching…</span>
    : hs.on ? <span className="flex items-center gap-1.5 font-semibold text-good"><span className="h-2 w-2 rounded-full bg-good shadow-[0_0_8px_var(--good)]" /> On · {hs.clients} phone{hs.clients === 1 ? '' : 's'} joined</span>
      : s.counter.on ? <span className="flex items-center gap-1.5 text-muted"><span className="h-2 w-2 rounded-full bg-[var(--line-strong)]" /> Off</span>
        : <span className="text-faint">Turns on with the counter</span>;

  return (
    <div className="mt-4 rounded-2xl border border-line bg-raised p-5">
      <div className="text-[14px] font-semibold">How customers’ phones reach this PC</div>
      <div className="mt-0.5 text-[12.5px] text-muted">Choose once. The QR stays the same, so you print the poster only once.</div>
      <div className="mt-3.5 flex flex-col gap-2.5 sm:flex-row">
        <WifiOption active={own} onPick={() => pick('own')} Icon={Wifi} title="This PC’s own Wi-Fi" tag="Poster never changes" text="DropWave turns on Windows Mobile hotspot. Your router password stays private." />
        <WifiOption active={!own} onPick={() => pick('router')} Icon={Router} title="Your shop’s Wi-Fi" text="Customers join your router. Keep this PC’s address fixed once in the router." />
      </div>

      {own ? (
        <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <label className="block text-[12px] text-muted">Wi-Fi name
            <input value={ssid} onChange={(e) => setSsid(e.target.value)} maxLength={32} style={{ outline: 'none' }}
              className="no-drag mt-1 h-9 w-full rounded-xl border border-line bg-[var(--bg)] px-3 text-[13px] text-fg focus:border-accent" /></label>
          <label className="block text-[12px] text-muted">Password
            <input value={pass} onChange={(e) => setPass(e.target.value)} maxLength={63} style={{ outline: 'none' }} spellCheck={false}
              className="no-drag mt-1 h-9 w-full rounded-xl border border-line bg-[var(--bg)] px-3 font-mono text-[13px] text-fg focus:border-accent" /></label>
          <Button variant={dirty ? 'primary' : 'soft'} disabled={!dirty || busy === 'wifi'} onClick={() => run('wifi', async () => { await api.printWifi({ mode: 'own', ssid, pass }); toast?.('Wi-Fi saved. Save the poster again.'); })}>
            {busy === 'wifi' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />} Save
          </Button>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[12.5px] sm:col-span-3">
            {status}
            {s.counter.on && !hs.busy && (hs.on
              ? <button className="no-drag text-[12px] font-semibold text-muted hover:text-fg" onClick={() => run('hs', () => api.printHotspot(false))}>Turn off</button>
              : <button className="no-drag text-[12px] font-semibold text-accent hover:underline" onClick={() => run('hs', () => api.printHotspot(true))}>Turn on now</button>)}
            <span className="text-faint">On this Wi-Fi, phones always reach this PC at <b className="font-semibold text-muted">{a.now}</b></span>
          </div>
          {hs.message && !hs.busy && <div className="flex gap-2 rounded-xl border border-warn/40 bg-warn/10 px-3 py-2 text-[12.5px] leading-snug text-fg sm:col-span-3"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" />{hs.message}</div>}
          <div className="text-[11.5px] leading-snug text-faint sm:col-span-3">Phones on this Wi-Fi also use this PC’s internet. After changing the name or password, save the poster again.</div>
        </div>
      ) : (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-muted">
            <span>Customers reach this PC at <b className="font-semibold text-fg">{a.now}</b></span>
            <button className="no-drag flex items-center gap-1 font-semibold text-accent hover:underline" onClick={() => setGuide((g) => !g)} aria-expanded={guide}>
              <Pin className="h-3.5 w-3.5" /> Keep this address fixed <ChevronDown className={`h-3.5 w-3.5 transition-transform ${guide ? 'rotate-180' : ''}`} />
            </button>
          </div>
          <AnimatePresence initial={false}>
            {guide && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden"><AddressGuide a={a} /></motion.div>}
          </AnimatePresence>
          <div className="mt-2 text-[11.5px] text-faint">If the address ever changes, DropWave tells you here and on the PC, and you can save a new poster in one click.</div>
        </div>
      )}
    </div>
  );
}

function Steps() {
  const steps = [
    [QrCode, 'Show the QR', 'Start the counter, then show the QR on a second screen or print the poster.'],
    [UserRound, 'Customer scans', 'Any phone on your Wi-Fi: no app, no PIN. They type their name and pick files, copies and colour.'],
    [Printer, 'You print', 'Their job appears here. Press Print, then call them by name.'],
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      {steps.map(([Icon, title, text], i) => (
        <div key={title} className="rounded-2xl border border-line bg-raised p-4">
          <div className="flex items-center gap-2.5">
            <span className="grad-bg grid h-8 w-8 place-items-center rounded-xl text-[13px] font-extrabold text-white">{i + 1}</span>
            <Icon className="h-[18px] w-[18px] text-accent" />
          </div>
          <div className="mt-2.5 text-[14px] font-semibold">{title}</div>
          <div className="mt-1 text-[12.5px] leading-relaxed text-muted">{text}</div>
        </div>
      ))}
    </div>
  );
}

export function PrintShopView({ toast }) {
  const [s, setS] = useState(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [jobBusy, setJobBusy] = useState({});
  const [copied, setCopied] = useState(false);
  const [relink, setRelink] = useState(false);
  // QR codes and Wi-Fi settings: folded away by default once the counter runs (remembered on this PC).
  const [setup, setSetup] = useState(() => { try { return localStorage.getItem('dw.print.setup') === '1'; } catch { return false; } });
  const toggleSetup = (v) => { setSetup(v); try { localStorage.setItem('dw.print.setup', v ? '1' : '0'); } catch {} };
  useEffect(() => { if (!relink) return; const t = setTimeout(() => setRelink(false), 5000); return () => clearTimeout(t); }, [relink]);
  const [, tick] = useState(0);
  const named = useRef(false);

  useEffect(() => {
    api.printState().then(setS).catch(() => {});
    const off = api.onPrint(setS);
    const t = setInterval(() => tick((n) => n + 1), 30000);
    return () => { off(); clearInterval(t); };
  }, []);
  useEffect(() => { if (s && !named.current) { named.current = true; setName(s.counter.name || ''); } }, [s]);

  const fail = (e) => toast?.(clean(e), 'error');
  const run = async (what, fn) => { setBusy(what); try { await fn(); } catch (e) { fail(e); } finally { setBusy(''); } };

  const act = async (job, action, fileId) => {
    setJobBusy((b) => ({ ...b, [job.id]: action }));
    try {
      if (action === 'give') { const r = await api.printGive(job.id); if (r?.ok) toast?.(`Sent. It shows on ${job.guest}’s phone while their page is open.`); }
      else if (action === 'ungive') await api.printUngive(job.id, fileId);
      else { await api.printJob(job.id, action); if (action === 'delete') toast?.('Deleted the customer’s files'); }
    } catch (e) { fail(e); }
    setJobBusy((b) => ({ ...b, [job.id]: '' }));
  };

  const on = !!s?.counter.on;
  const ownWifi = s?.wifi?.mode === 'own';
  const hs = s?.wifi?.hotspot || {};
  const jobs = s?.jobs || [];
  const fresh = useMemo(() => jobs.filter((j) => j.status === 'new').length, [jobs]);
  const copy = async () => { try { await navigator.clipboard.writeText(s.counter.url); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch {} };

  if (!s) return <div className="grid h-full place-items-center"><Loader2 className="h-6 w-6 animate-spin text-faint" /></div>;

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[900px] px-7 pb-10 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight">Print shop</h1>
            <p className="mt-0.5 text-[13px] text-muted">Customers send files from their own phone. You print them here.</p>
          </div>
          <label className="flex items-center gap-2 text-[12.5px] text-muted">
            Delete customer files after
            <select value={s.keepDays} onChange={(e) => api.updateSettings({ printKeepDays: Number(e.target.value) }).then(() => api.printState().then(setS))}
              className="no-drag h-9 rounded-lg border border-line bg-raised px-2 text-fg outline-none focus:border-accent">
              <option value={1}>1 day</option><option value={7}>7 days</option><option value={0}>Never</option>
            </select>
          </label>
        </div>

        {s.address.moved && (
          <div className="mt-5 flex flex-wrap items-center gap-3 rounded-2xl border border-warn/45 bg-warn/10 p-4">
            <TriangleAlert className="h-5 w-5 shrink-0 text-warn" />
            <div className="min-w-[220px] flex-1">
              <div className="text-[14px] font-semibold">The poster QR stopped working</div>
              <div className="text-[12.5px] text-muted">The router gave this PC a new address ({s.address.poster} → {s.address.now}). Save a new poster, then keep the address fixed so it doesn’t happen again.</div>
            </div>
            <Button variant="primary" disabled={busy === 'poster'} onClick={() => run('poster', async () => { const r = await api.printPoster(); if (r?.ok) toast?.('New poster saved'); })}>
              {busy === 'poster' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Save new poster
            </Button>
          </div>
        )}

        {/* Once the counter is open, the QR codes and Wi-Fi settings fold away: day to day it's the print jobs that matter. */}
        {on && (
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border border-line bg-raised px-4 py-3">
            <span className="flex items-center gap-2 text-[13px] font-semibold text-good"><span className="h-2 w-2 rounded-full bg-good shadow-[0_0_8px_var(--good)]" /> Counter is open</span>
            <span className="truncate text-[13px] font-semibold">{s.counter.name}</span>
            <span className="flex items-center gap-1.5 text-[12.5px] text-muted">
              {ownWifi
                ? <><Wifi className={`h-3.5 w-3.5 ${hs.on ? 'text-good' : 'text-warn'}`} />{hs.busy ? 'Starting Wi-Fi…' : hs.on ? `Wi-Fi “${s.wifi.ssid}” on · ${hs.clients} phone${hs.clients === 1 ? '' : 's'}` : 'This PC’s Wi-Fi is off'}</>
                : <><Router className="h-3.5 w-3.5" /> Shop’s Wi-Fi · {s.address.now}</>}
            </span>
            <span className="flex-1" />
            {ownWifi && !hs.on && !hs.busy && <Button variant="primary" className="!h-8" disabled={busy === 'hs'} onClick={() => run('hs', () => api.printHotspot(true))}><Power className="h-4 w-4" /> Start Wi-Fi</Button>}
            <Button variant={setup ? 'soft' : 'ghost'} className="!h-8" aria-expanded={setup} onClick={() => toggleSetup(!setup)}>
              <QrCode className="h-4 w-4" /> QR codes &amp; Wi-Fi <ChevronDown className={`h-4 w-4 transition-transform ${setup ? 'rotate-180' : ''}`} />
            </Button>
          </div>
        )}

        <AnimatePresence initial={false}>
        {(!on || setup) && (
        <motion.div key="setup" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.22 }} className="overflow-hidden">
        {/* counter (the Send files zone) */}
        <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-raised">
          {!on ? (
            <div className="flex flex-wrap items-center gap-4 p-5">
              <span className="grad-bg grid h-12 w-12 place-items-center rounded-2xl text-white shadow-[0_10px_24px_-10px_var(--glow)]"><QrCode className="h-6 w-6" /></span>
              <div className="min-w-[200px] flex-1">
                <div className="text-[15px] font-semibold">Counter QR is off</div>
                <div className="text-[12.5px] text-muted">Start it to let customers send files. Stop it and the QR stops working; start it again and the same QR works again.</div>
              </div>
              <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder="Shop name (shown to customers)" style={{ outline: 'none' }}
                onKeyDown={(e) => e.key === 'Enter' && run('start', () => api.printStart(name))}
                className="no-drag h-9 w-[230px] rounded-xl border border-line bg-[var(--bg)] px-3 text-[13px] placeholder:text-faint focus:border-accent" />
              <Button variant="primary" disabled={busy === 'start'} onClick={() => run('start', () => api.printStart(name))}>
                {busy === 'start' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Power className="h-4 w-4" />} Start counter
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-6 p-5">
              <div className="rounded-2xl bg-white p-2.5 shadow-[0_18px_40px_-20px_var(--glow)]">
                {s.counter.qr ? <img src={s.counter.qr} alt="QR code to send files" className="h-[210px] w-[210px]" /> : <div className="grid h-[210px] w-[210px] place-items-center"><Loader2 className="h-6 w-6 animate-spin text-black/40" /></div>}
              </div>
              <div className="min-w-[240px] flex-1">
                {ownWifi && <ZoneTag n={2} label="Send files zone" where="Put this at the counter" />}
                <div className="font-display text-[20px] font-semibold tracking-tight">{s.counter.name}</div>
                <div className="mt-0.5 text-[13px] text-muted">{ownWifi ? 'After joining the Wi-Fi, customers scan this to send their files. No app.' : 'Customers scan this with their phone camera. Same Wi-Fi, no app.'}</div>
                {ownWifi ? null : (
                  <button className="no-drag mt-2.5 flex w-full items-center gap-2.5 rounded-xl border border-dashed border-accent/45 bg-accent/[.06] px-3 py-2 text-left text-[12.5px] transition hover:bg-accent/10"
                    disabled={busy === 'wifi'} onClick={() => run('wifi', () => api.printWifi({ mode: 'own' }))}>
                    {busy === 'wifi' ? <Loader2 className="h-4 w-4 animate-spin text-accent" /> : <Wifi className="h-4 w-4 text-accent" />}
                    <span className="flex-1 text-muted"><b className="font-semibold text-fg">Use this PC’s own Wi-Fi</b> · adds a “join Wi-Fi” QR, and the poster never changes</span>
                    <span className="font-semibold text-accent">Start</span>
                  </button>
                )}
                <div className="mt-3 flex items-center gap-1.5">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-[var(--bg)] px-2.5 py-1.5 text-[11.5px] text-muted" title={s.counter.url}>{s.counter.url}</code>
                  <Button variant="soft" className="!h-8 !px-2.5" title="Copy link" onClick={copy}>{copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4" />}</Button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Button variant="primary" onClick={() => run('second', () => api.printSecond('send'))}><Monitor className="h-4 w-4" /> Show on second screen</Button>
                  <Button variant="soft" disabled={busy === 'poster'} onClick={() => run('poster', async () => { const r = await api.printPoster('send'); if (r?.ok) toast?.('Send files poster saved'); })}>
                    {busy === 'poster' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} {ownWifi ? 'Save Send files poster' : 'Save as poster (PNG)'}
                  </Button>
                  <Button variant="danger" onClick={() => run('stop', () => api.printStop())}><Power className="h-4 w-4" /> Stop counter</Button>
                </div>
              </div>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-line bg-[color-mix(in_oklab,var(--line)_45%,transparent)] px-5 py-3 text-[12.5px]">
            <span className="flex items-center gap-2 text-muted"><ShieldCheck className="h-4 w-4 text-good" /> Same QR every time, even after a restart</span>
            <span className="flex items-center gap-2.5 text-muted">
              <Switch on={s.autoStart} label="Open DropWave when this PC starts" set={(v) => api.updateSettings({ autoStart: v }).then(() => api.printState().then(setS))} />
              Open DropWave when this PC starts
            </span>
            <span className="flex-1" />
            {relink
              ? <button className="no-drag flex items-center gap-1.5 font-semibold text-bad" onClick={() => { setRelink(false); run('relink', () => api.printNewLink()); }}><RefreshCw className="h-3.5 w-3.5" /> Old posters will stop working. Make a new QR?</button>
              : <button className="no-drag flex items-center gap-1.5 text-faint hover:text-fg" title="Make a new QR if someone misuses this one" onClick={() => setRelink(true)}><RefreshCw className="h-3.5 w-3.5" /> New QR</button>}
          </div>
        </div>

        <ConnectCard s={s} run={run} busy={busy} toast={toast} />

        {/* The Wi-Fi QR sits below the Wi-Fi settings, far from the Send files QR, so a camera never sees both. */}
        {on && ownWifi && <WifiZone s={s} hs={hs} run={run} busy={busy} toast={toast} />}
        </motion.div>
        )}
        </AnimatePresence>

        {/* jobs */}
        <div className="mt-7 flex items-center gap-2">
          <h2 className="font-display text-[16px] font-semibold tracking-tight">Print jobs</h2>
          {fresh > 0 && <span className="rounded-full bg-accent/15 px-2 text-[11px] font-semibold text-accent tabular">{fresh} new</span>}
        </div>
        <div className="mt-3 space-y-3">
          <AnimatePresence initial={false}>
            {jobs.map((j) => <JobCard key={j.id} job={j} onAction={act} busy={jobBusy[j.id]} />)}
          </AnimatePresence>
          {!jobs.length && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 rounded-2xl border border-dashed border-line-strong px-4 py-3 text-[13px] text-muted">
                <ScanLine className="h-4 w-4 text-faint" /> {on ? 'Waiting for the first customer…' : 'No jobs yet.'} Files they send will appear here.
              </div>
              <Steps />
              <div className="flex items-center gap-2 text-[12px] text-faint"><ShieldCheck className="h-4 w-4" /> Customers can only send. Nobody can browse or download files through the QR.</div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
