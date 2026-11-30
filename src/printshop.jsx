// Print shop: a counter QR any phone can scan to send PDFs and photos for printing (no app, no PIN),
// and the queue of jobs the customers sent. Customer files stay private: nothing is browsable.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Printer, QrCode, Monitor, Download, Copy, Check, FolderOpen, Trash2, FileText, Power, Loader2, Undo2, ScanLine, UserRound, ShieldCheck,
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

      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <Button variant="primary" disabled={busy === 'print'} onClick={() => onAction(job, 'print')}>
          {busy === 'print' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />} Print
        </Button>
        <Button variant="soft" onClick={() => onAction(job, 'folder')}><FolderOpen className="h-4 w-4" /> Open folder</Button>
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

  const act = async (job, action) => {
    setJobBusy((b) => ({ ...b, [job.id]: action }));
    try { await api.printJob(job.id, action); if (action === 'delete') toast?.('Deleted the customer’s files'); } catch (e) { fail(e); }
    setJobBusy((b) => ({ ...b, [job.id]: '' }));
  };

  const on = !!s?.counter.on;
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

        {/* counter */}
        <div className="mt-5 overflow-hidden rounded-2xl border border-line bg-raised">
          {!on ? (
            <div className="flex flex-wrap items-center gap-4 p-5">
              <span className="grad-bg grid h-12 w-12 place-items-center rounded-2xl text-white shadow-[0_10px_24px_-10px_var(--glow)]"><QrCode className="h-6 w-6" /></span>
              <div className="min-w-[200px] flex-1">
                <div className="text-[15px] font-semibold">Counter QR is off</div>
                <div className="text-[12.5px] text-muted">Start it to let customers send files. Stop it any time and the link stops working.</div>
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
                <div className="flex items-center gap-2 text-[12px] font-semibold text-good"><span className="h-2 w-2 rounded-full bg-good shadow-[0_0_8px_var(--good)]" /> Counter is open</div>
                <div className="mt-1 font-display text-[20px] font-semibold tracking-tight">{s.counter.name}</div>
                <div className="mt-0.5 text-[13px] text-muted">Customers scan this with their phone camera. Same Wi-Fi, no app.</div>
                <div className="mt-3 flex items-center gap-1.5">
                  <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-[var(--bg)] px-2.5 py-1.5 text-[11.5px] text-muted" title={s.counter.url}>{s.counter.url}</code>
                  <Button variant="soft" className="!h-8 !px-2.5" title="Copy link" onClick={copy}>{copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4" />}</Button>
                </div>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  <Button variant="primary" onClick={() => run('second', () => api.printSecond())}><Monitor className="h-4 w-4" /> Show on second screen</Button>
                  <Button variant="soft" disabled={busy === 'poster'} onClick={() => run('poster', async () => { const r = await api.printPoster(); if (r?.ok) toast?.('Poster saved'); })}>
                    {busy === 'poster' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Save as poster (PNG)
                  </Button>
                  <Button variant="danger" onClick={() => run('stop', () => api.printStop())}><Power className="h-4 w-4" /> Stop counter</Button>
                </div>
              </div>
            </div>
          )}
        </div>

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
