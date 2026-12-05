// Exam forms: (1) a photo or signature at exactly the pixels and KB an exam's form asks for, with
// presets (SSC, UPSC, IBPS, Railway…), crop, turn, ink clean-up and a "name and date" strip, and
// (2) sign a PDF: mark the spot on the page, sign with a finger on the phone (or the mouse), save a
// signed copy next to the original. Everything stays on this PC; the shared maths is in
// electron/web/exam.js (the phone page uses the same code).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileSignature, ImagePlus, RotateCcw, RotateCw, ZoomIn, Download, CircleCheck, CircleAlert, Smartphone, PenLine, FileText,
  ShieldCheck, Loader2, X, FolderOpen, Eraser, Undo2, Info, ChevronLeft, ChevronRight, Maximize, MousePointer2, Check, ExternalLink, RefreshCw,
} from 'lucide-react';
import * as pdfjs from 'pdfjs-dist';
import { take as takeHandoff } from './kit/store.js';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import '../electron/web/exam.js';
import { api, fmtSize } from './lib.js';
import { Button } from './components.jsx';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const EX = window.DWExam;
const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const range = (p) => `${p.min ? `${p.min}–` : 'up to '}${p.max} KB`;

export function ExamView({ toast, onConnect }) {
  const [tab, setTab] = useState(() => store.get('dw.exam.tab', 'photo'));
  const pick = (t) => { setTab(t); store.set('dw.exam.tab', t); };
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1120px] px-7 pb-10 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight">Exam forms</h1>
            <p className="mt-0.5 text-[13px] text-muted">Photo and signature at the exact size each form asks for. Sign PDFs with your finger on the phone.</p>
          </div>
          <div className="flex items-center gap-3">
            <span className="hidden items-center gap-1.5 text-[12px] text-muted md:flex"><ShieldCheck className="h-3.5 w-3.5 text-good" /> Stays on this PC</span>
            <div role="tablist" className="flex rounded-xl border border-line bg-raised p-1">
              {[['photo', 'Photo & signature', ImagePlus], ['pdf', 'Sign a PDF', FileSignature]].map(([id, label, Icon]) => (
                <button key={id} role="tab" aria-selected={tab === id} onClick={() => pick(id)}
                  className={`no-drag relative flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold transition-colors ${tab === id ? 'text-white' : 'text-muted hover:text-fg'}`}>
                  {tab === id && <motion.span layoutId="exam-tab" className="grad-bg absolute inset-0 rounded-lg shadow-[0_6px_18px_-8px_var(--glow)]" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                  <Icon className="relative h-4 w-4" /><span className="relative">{label}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="mt-6">{tab === 'photo' ? <Resizer toast={toast} /> : <SignPdf toast={toast} onConnect={onConnect} />}</div>
      </div>
    </div>
  );
}

// ================================================================================================
// Photo & signature
// ================================================================================================

function Chip({ on, onClick, children, title }) {
  return (
    <button onClick={onClick} title={title} aria-pressed={on}
      className={`no-drag h-8 rounded-lg border px-2.5 text-[12.5px] font-semibold transition-colors ${on ? 'border-accent bg-accent/12 text-accent' : 'border-line bg-raised text-muted hover:border-line-strong hover:text-fg'}`}>
      {children}
    </button>
  );
}

function Toggle({ on, onChange, label, hint }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => onChange(!on)} className="no-drag flex w-full items-center gap-3 rounded-xl px-1 py-1.5 text-left">
      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{label}</span>{hint && <span className="block text-[11.5px] text-muted">{hint}</span>}</span>
      <span className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-[var(--line-strong)]'}`}>
        <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[19px]' : 'translate-x-[3px]'}`} />
      </span>
    </button>
  );
}

function NumField({ label, value, onChange, suffix, w = 'w-[74px]' }) {
  return (
    <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-faint">
      {label}
      <span className="flex items-center rounded-lg border border-line bg-raised focus-within:border-accent">
        <input value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, '').slice(0, 4))} inputMode="numeric"
          className={`no-drag h-8 ${w} bg-transparent px-2 text-[13px] font-semibold normal-case tracking-normal text-fg outline-none tabular`} />
        {suffix && <span className="pr-2 text-[11.5px] normal-case tracking-normal text-faint">{suffix}</span>}
      </span>
    </label>
  );
}

function Resizer({ toast }) {
  const [presetId, setPresetId] = useState(() => store.get('dw.exam.preset', 'ssc-photo'));
  const [cust, setCust] = useState(() => store.get('dw.exam.custom', { w: '300', h: '400', min: '20', max: '50', kind: 'photo' }));
  const p = presetId === 'custom' ? EX.custom(cust) : EX.preset(presetId) || EX.PRESETS[0];
  const examId = presetId === 'custom' ? 'custom' : p.exam;
  const exam = EX.EXAMS.find((e) => e.id === examId);
  const choose = (id) => { setPresetId(id); store.set('dw.exam.preset', id); };
  const setC = (patch) => setCust((c) => { const n = { ...c, ...patch }; store.set('dw.exam.custom', n); return n; });

  const [src, setSrc] = useState(null); // { img, name, w, h }
  const [rot, setRot] = useState(0);
  const [view, setView] = useState({ zoom: 1, cx: 0.5, cy: 0.5 });
  const [cleanOn, setCleanOn] = useState(p.kind !== 'photo');
  const [strip, setStrip] = useState(() => ({ on: false, name: store.get('dw.exam.name', ''), date: EX.dateText() }));
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const [over, setOver] = useState(false);
  const fileRef = useRef(null);

  useEffect(() => { setCleanOn(p.kind !== 'photo'); }, [p.kind]);

  const open = useCallback(async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|bmp|gif)$/i.test(file.name || '')) return toast?.('Pick a picture (JPG or PNG)', 'error');
    try {
      const img = await EX.loadImage(file);
      const s = EX.sizeOf(img);
      setSrc({ img, name: file.name || 'Pasted picture', ...s });
      setRot(0); setView({ zoom: 1, cx: 0.5, cy: 0.5 }); setSaved(null);
    } catch { toast?.('This picture could not be opened here. Save it as JPG first.', 'error'); }
  }, [toast]);

  // A photo dropped on Home's "Drop anything" box with "Exam photo size".
  useEffect(() => { const f = takeHandoff('exam')[0]; if (f) open(f); }, [open]);

  // Paste a picture (Ctrl+V) anywhere on the page.
  useEffect(() => {
    const onPaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); open(f); } };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open]);

  const turned = useMemo(() => (src ? EX.turned(src.img, rot) : null), [src, rot]);
  const tsize = turned ? EX.sizeOf(turned) : null;
  const effH = strip.on && p.kind === 'photo' ? p.h - EX.stripHeight(p.h) : p.h;

  // The result, a moment after the last change.
  useEffect(() => {
    if (!turned) { setOut(null); return; }
    let live = true;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const c = EX.render(turned, p, { view, clean: cleanOn ? 0.6 : 0, strip: strip.on && p.kind === 'photo' ? { name: strip.name, date: strip.date } : null });
        const r = await EX.exportFit(c, p);
        if (!live) return;
        // A data URL: blob: links don't load in the app's page (it's opened from a file).
        const url = await new Promise((res, rej) => { const f = new FileReader(); f.onload = () => res(f.result); f.onerror = rej; f.readAsDataURL(r.blob); });
        if (!live) return;
        setOut({ ...r, url, size: r.bytes.length });
        setSaved(null);
      } catch (e) { if (live) toast?.(clean(e), 'error'); } finally { if (live) setBusy(false); }
    }, 140);
    return () => { live = false; clearTimeout(t); };
  }, [turned, p.w, p.h, p.min, p.max, p.kind, view, cleanOn, strip.on, strip.name, strip.date]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    if (!out?.bytes) return;
    try { const path = await api.examSaveImage(EX.fileName(p), out.bytes); if (path) setSaved(path); } catch (e) { toast?.(clean(e), 'error'); }
  };

  const drop = {
    onDragOver: (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => { e.preventDefault(); e.stopPropagation(); e.nativeEvent.dwHandled = true; setOver(false); open(e.dataTransfer.files[0]); },
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      {/* ---- left: the picture ---- */}
      <div {...drop} className={`relative min-h-[540px] self-start overflow-hidden lg:sticky lg:top-0 rounded-2xl border bg-raised transition-colors ${over ? 'border-accent' : 'border-line'}`}>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { open(e.target.files[0]); e.target.value = ''; }} />
        {!src ? (
          <div className="grid h-full min-h-[540px] place-items-center p-8 text-center">
            <div>
              <div className={`mx-auto grid h-[72px] w-[72px] place-items-center rounded-[22px] border-2 border-dashed transition-colors ${over ? 'border-accent text-accent' : 'border-line-strong text-faint'}`}><ImagePlus className="h-8 w-8" /></div>
              <div className="mt-4 text-[16px] font-semibold">Drop a photo or signature here</div>
              <div className="mx-auto mt-1 max-w-[340px] text-[12.5px] text-muted">A phone photo is fine. Sign on white paper with a dark pen, then take a photo in good light.</div>
              <div className="mt-5 flex justify-center gap-2">
                <Button variant="primary" onClick={() => fileRef.current?.click()}><ImagePlus className="h-4 w-4" /> Choose picture</Button>
              </div>
              <div className="mt-3 text-[11.5px] text-faint">or paste one with Ctrl + V</div>
            </div>
          </div>
        ) : (
          <div className="flex h-full flex-col">
            <Stage turned={turned} tsize={tsize} p={p} effH={effH} view={view} setView={setView} />
            <div className="flex flex-wrap items-center gap-2 border-t border-line px-3 py-2.5">
              <Button variant="soft" className="!h-8" onClick={() => setRot((r) => (r + 270) % 360)} title="Turn left"><RotateCcw className="h-4 w-4" /></Button>
              <Button variant="soft" className="!h-8" onClick={() => setRot((r) => (r + 90) % 360)} title="Turn right"><RotateCw className="h-4 w-4" /></Button>
              <span className="mx-1 h-5 w-px bg-[var(--line)]" />
              <ZoomIn className="h-4 w-4 text-faint" />
              <input type="range" min="1" max="5" step="0.01" value={view.zoom} aria-label="Zoom"
                onChange={(e) => setView((v) => ({ ...v, zoom: Number(e.target.value) }))} className="no-drag w-[150px] accent-[var(--accent)]" />
              <Button variant="ghost" className="!h-8" onClick={() => setView({ zoom: 1, cx: 0.5, cy: 0.5 })}><Maximize className="h-4 w-4" /> Fit</Button>
              <span className="flex-1" />
              <span className="hidden truncate text-[12px] text-faint xl:inline" title={src.name}>{src.name} · {src.w} × {src.h}</span>
              <Button variant="ghost" className="!h-8" onClick={() => fileRef.current?.click()}><RefreshCw className="h-4 w-4" /> Change</Button>
            </div>
          </div>
        )}
        {over && src && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-accent/10 text-[15px] font-semibold text-accent">Drop to use this picture</div>}
      </div>

      {/* ---- right: exam, size, result ---- */}
      <div className="flex flex-col gap-4">
        <section className="rounded-2xl border border-line bg-raised p-4">
          <div className="text-[11px] font-bold uppercase tracking-[0.07em] text-faint">Exam or form</div>
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {EX.EXAMS.map((e) => (
              <Chip key={e.id} on={examId === e.id} title={e.full}
                onClick={() => choose(e.items.some((it) => it.kind === p.kind) ? `${e.id}-${p.kind}` : `${e.id}-${e.items[0].kind}`)}>{e.name}</Chip>
            ))}
            <Chip on={examId === 'custom'} onClick={() => choose('custom')}>Custom</Chip>
          </div>
          {examId !== 'custom' ? (
            <>
              <div className="mt-4 text-[11px] font-bold uppercase tracking-[0.07em] text-faint">What is it</div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {exam.items.map((it) => <Chip key={it.kind} on={p.kind === it.kind} onClick={() => choose(`${exam.id}-${it.kind}`)}>{EX.KINDS[it.kind].label}</Chip>)}
              </div>
            </>
          ) : (
            <div className="mt-4 space-y-3">
              <div className="flex gap-1.5">{['photo', 'sign'].map((k) => <Chip key={k} on={cust.kind === k} onClick={() => setC({ kind: k })}>{EX.KINDS[k].label}</Chip>)}</div>
              <div className="flex flex-wrap items-end gap-2">
                <NumField label="Width" value={cust.w} onChange={(v) => setC({ w: v })} suffix="px" />
                <span className="pb-2 text-faint">×</span>
                <NumField label="Height" value={cust.h} onChange={(v) => setC({ h: v })} suffix="px" />
              </div>
              <div className="flex flex-wrap items-end gap-2">
                <NumField label="Min size" value={cust.min} onChange={(v) => setC({ min: v })} suffix="KB" />
                <span className="pb-2 text-faint">–</span>
                <NumField label="Max size" value={cust.max} onChange={(v) => setC({ max: v })} suffix="KB" />
              </div>
            </div>
          )}
          <div className="mt-4 flex items-center gap-2 rounded-xl bg-[var(--line)] px-3 py-2 text-[12.5px]">
            <span className="font-semibold tabular">{p.w} × {p.h} px</span><span className="text-faint">·</span><span className="font-semibold tabular">{range(p)}</span><span className="text-faint">·</span><span className="text-muted">JPG</span>
            {p.cm && <span className="ml-auto text-[11.5px] text-faint">{p.cm}</span>}
          </div>
          {examId !== 'custom' && <div className="mt-2 flex gap-1.5 text-[11.5px] leading-snug text-faint"><Info className="mt-px h-3.5 w-3.5 shrink-0" />{EX.NOTICE}</div>}
        </section>

        <section className="rounded-2xl border border-line bg-raised px-4 py-3">
          <Toggle on={cleanOn} onChange={setCleanOn} label="Clean up the paper" hint="White background, darker ink. Best for signatures." />
          {p.kind === 'photo' && (
            <>
              <Toggle on={strip.on} onChange={(on) => setStrip((s) => ({ ...s, on }))} label="Name and date under the photo" hint="Some forms ask for it" />
              <AnimatePresence initial={false}>
                {strip.on && (
                  <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="flex gap-2 pb-1 pt-2">
                      <input value={strip.name} placeholder="Your name" maxLength={40} onChange={(e) => { const name = e.target.value; setStrip((s) => ({ ...s, name })); store.set('dw.exam.name', name); }}
                        className="no-drag h-9 min-w-0 flex-1 rounded-lg border border-line bg-[var(--bg)] px-2.5 text-[13px] outline-none focus:border-accent" />
                      <input value={strip.date} maxLength={12} onChange={(e) => { const date = e.target.value; setStrip((s) => ({ ...s, date })); }} aria-label="Date"
                        className="no-drag h-9 w-[110px] rounded-lg border border-line bg-[var(--bg)] px-2.5 text-[13px] outline-none tabular focus:border-accent" />
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </>
          )}
        </section>

        <Result p={p} out={src ? out : null} busy={busy && !!src} saved={saved} onSave={save} />
      </div>
    </div>
  );
}

/** The photo with the crop frame over it. Drag the frame to move it, scroll to zoom. */
function Stage({ turned, tsize, p, effH, view, setView }) {
  const cv = useRef(null);
  const box = useRef(null);
  const drag = useRef(null);
  // A light copy of the photo for the screen (the full one is used for the result).
  useEffect(() => {
    const c = cv.current; if (!c || !turned) return;
    const k = Math.min(1, 1600 / Math.max(tsize.w, tsize.h));
    c.width = Math.round(tsize.w * k); c.height = Math.round(tsize.h * k);
    const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(turned, 0, 0, c.width, c.height);
  }, [turned, tsize?.w, tsize?.h]);
  const r = EX.cropRect(tsize.w, tsize.h, p.w, effH, view);
  const pct = (a, b) => `${(a / b) * 100}%`;
  const scale = () => tsize.w / (box.current?.clientWidth || tsize.w);
  const onDown = (e) => { e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, v: view }; };
  const onMove = (e) => {
    const d = drag.current; if (!d) return;
    const k = scale();
    setView(EX.pan(tsize.w, tsize.h, p.w, effH, d.v, (e.clientX - d.x) * k, (e.clientY - d.y) * k));
  };
  const onUp = () => { drag.current = null; };
  const onWheel = (e) => setView((v) => ({ ...v, zoom: Math.max(1, Math.min(5, v.zoom * Math.pow(1.0015, -e.deltaY))) }));
  return (
    <div className="grid flex-1 place-items-center bg-[repeating-conic-gradient(var(--line)_0_25%,transparent_0_50%)] bg-[length:18px_18px] p-5" onWheel={onWheel}>
      <div ref={box} className="relative max-h-[430px] max-w-full overflow-hidden rounded-md shadow-[0_10px_30px_-12px_rgba(0,0,0,.45)]" style={{ aspectRatio: `${tsize.w} / ${tsize.h}`, height: tsize.h >= tsize.w ? 430 : 'auto', width: tsize.h >= tsize.w ? 'auto' : '100%' }}>
        <canvas ref={cv} className="block h-full w-full" />
        <div onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
          className="absolute cursor-move rounded-[3px] outline outline-2 outline-white shadow-[0_0_0_9999px_rgba(8,10,18,.58)]"
          style={{ left: pct(r.x, tsize.w), top: pct(r.y, tsize.h), width: pct(r.w, tsize.w), height: pct(r.h, tsize.h) }}>
          <span className="pointer-events-none absolute inset-y-0 left-1/3 w-px bg-white/35" /><span className="pointer-events-none absolute inset-y-0 left-2/3 w-px bg-white/35" />
          <span className="pointer-events-none absolute inset-x-0 top-1/3 h-px bg-white/35" /><span className="pointer-events-none absolute inset-x-0 top-2/3 h-px bg-white/35" />
          {['-left-1 -top-1 border-l-[3px] border-t-[3px]', '-right-1 -top-1 border-r-[3px] border-t-[3px]', '-left-1 -bottom-1 border-l-[3px] border-b-[3px]', '-right-1 -bottom-1 border-r-[3px] border-b-[3px]'].map((c) => (
            <span key={c} className={`pointer-events-none absolute h-4 w-4 border-white ${c}`} />
          ))}
        </div>
      </div>
    </div>
  );
}

function Result({ p, out, busy, saved, onSave }) {
  const ok = out?.ok;
  return (
    <section className="rounded-2xl border border-line bg-raised p-4">
      <div className="flex items-center justify-between">
        <div className="text-[11px] font-bold uppercase tracking-[0.07em] text-faint">Result</div>
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" />}
      </div>
      <div className="mt-3 flex items-center gap-4">
        <div className="relative grid h-[116px] w-[116px] shrink-0 place-items-center rounded-xl bg-[var(--line)]">
          {out?.url ? <img src={out.url} alt="Result" className="absolute inset-2 h-[calc(100%-16px)] w-[calc(100%-16px)] object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,.3)]" />
            : <FileText className="h-7 w-7 text-faint" />}
        </div>
        <div className="min-w-0 flex-1">
          {out ? (
            <>
              <div className="flex items-baseline gap-1.5"><span className="text-[26px] font-semibold leading-none tabular">{EX.kb(out.size).replace(' KB', '')}</span><span className="text-[13px] font-semibold text-muted">{EX.kb(out.size).endsWith('MB') ? '' : 'KB'}</span></div>
              <div className="mt-1 text-[12.5px] text-muted tabular">{p.w} × {p.h} px · JPG</div>
              <div className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${ok ? 'bg-good/14 text-good' : 'bg-bad/12 text-bad'}`}>
                {ok ? <CircleCheck className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
                {ok ? `Fits ${range(p)}` : out.tooBig ? 'Too big for this size' : 'Does not fit'}
              </div>
            </>
          ) : <div className="text-[12.5px] text-muted">Pick a picture to see its size here.</div>}
        </div>
      </div>
      {out?.tooBig && <p className="mt-3 text-[12px] text-bad">Even the lowest quality is over {p.max} KB at {p.w} × {p.h}. Check the size in the notice.</p>}
      {out?.padded && ok && <p className="mt-3 text-[11.5px] text-faint">The file was made a little bigger to reach {p.min} KB. The picture is the same.</p>}
      <Button variant="primary" className="mt-4 !h-10 w-full" disabled={!out?.bytes || busy} onClick={onSave}><Download className="h-4 w-4" /> Save JPG</Button>
      <AnimatePresence>
        {saved && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-2.5 flex items-center gap-2 text-[12.5px]">
            <Check className="h-4 w-4 shrink-0 text-good" /><span className="min-w-0 flex-1 truncate text-muted" title={saved}>Saved {saved.split(/[\\/]/).pop()}</span>
            <button className="no-drag font-semibold text-accent hover:underline" onClick={() => api.examShow(saved)}>Show in folder</button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

// ================================================================================================
// Sign a PDF
// ================================================================================================

const DEFAULT_BOX = { x: 0.56, y: 0.8, w: 0.32 }; // bottom right, where most forms want it
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function SignPdf({ toast, onConnect }) {
  const [pdf, setPdf] = useState(null); // { id, name, size, doc, n }
  const [loading, setLoading] = useState(false);
  const [pageNo, setPageNo] = useState(0);
  const [thumbs, setThumbs] = useState([]);
  const [aspect, setAspect] = useState(0.707); // page width / height in the view
  const [box, setBox] = useState(null); // { page, x, y, w, h } fractions
  const [sig, setSig] = useState(null); // { url, w, h, from }
  const [phones, setPhones] = useState([]);
  const [phoneId, setPhoneId] = useState(() => store.get('dw.exam.phone', ''));
  const [ask, setAsk] = useState(null); // { id, state, name }
  const [pad, setPad] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(null);
  const [over, setOver] = useState(false);

  // Connected phones, kept fresh while this page is open.
  useEffect(() => {
    let live = true;
    const load = () => api.examPhones().then((l) => live && setPhones(l)).catch(() => {});
    load();
    const t = setInterval(load, 3000);
    return () => { live = false; clearInterval(t); };
  }, []);
  const phone = phones.find((x) => x.id === phoneId) || phones[0] || null;

  // The phone's answer.
  const askRef = useRef(null);
  askRef.current = ask;
  useEffect(() => api.onExamSign((m) => {
    const a = askRef.current;
    if (!a || a.id !== m.id) return;
    if (m.state === 'drawing') return setAsk({ ...a, state: 'drawing' });
    setAsk(null);
    if (m.state === 'done') { setSig({ url: m.png, w: m.w, h: m.h, from: m.from }); setSaved(null); toast?.(`Signature from ${m.from}`); }
    else if (m.state === 'cancelled') toast?.(`${m.from || 'The phone'} closed the signing pad`, 'error');
    else toast?.(m.error || 'Something went wrong', 'error');
  }), [toast]);
  useEffect(() => () => { api.examSignCancel?.(); }, []);

  // Keep the box's shape the signature's shape.
  const pxAspect = sig ? sig.w / sig.h : 3;
  const fitBox = useCallback((b, a = aspect, r = pxAspect) => {
    const w = clamp(b.w, 0.06, 0.95);
    const h = clamp((w * a) / r, 0.02, 0.9);
    return { ...b, w, h, x: clamp(b.x, 0, 1 - w), y: clamp(b.y, 0, 1 - h) };
  }, [aspect, pxAspect]);
  useEffect(() => { setBox((b) => (b ? fitBox(b) : b)); }, [sig, aspect]); // eslint-disable-line react-hooks/exhaustive-deps

  // A PDF dropped on Home's "Drop anything" box with "Sign this PDF".
  useEffect(() => { const p = takeHandoff('exam-sign')[0]; if (p) openPdf(p); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const openPdf = async (given) => {
    setLoading(true);
    try {
      const r = await api.examPickPdf(given);
      if (!r) return;
      const doc = await pdfjs.getDocument({ data: r.bytes, isEvalSupported: false }).promise;
      setPdf({ id: r.id, name: r.name, size: r.size, doc, n: doc.numPages });
      setPageNo(0); setSaved(null); setThumbs([]);
      setBox(null);
    } catch (e) {
      toast?.(/password/i.test(String(e?.message || e)) ? 'This PDF is locked with a password' : clean(e), 'error');
    } finally { setLoading(false); }
  };

  // Small pictures of every page (up to 80).
  useEffect(() => {
    if (!pdf) return;
    let live = true;
    (async () => {
      const list = [];
      for (let i = 1; i <= Math.min(pdf.n, 80) && live; i++) {
        const page = await pdf.doc.getPage(i);
        const v1 = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: 180 / v1.width });
        const c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
        await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise;
        list.push(c.toDataURL('image/jpeg', 0.7));
        if (live) setThumbs([...list]);
      }
    })().catch(() => {});
    return () => { live = false; };
  }, [pdf]);

  const ask4 = async () => {
    if (!phone) return;
    setSaved(null);
    try {
      const shape = box ? (box.w * aspect) / box.h : 3;
      const id = await api.examSignAsk(phone.id, { doc: pdf?.name || '', shape });
      setAsk({ id, state: 'waiting', name: phone.name });
      store.set('dw.exam.phone', phone.id);
    } catch (e) { toast?.(clean(e), 'error'); }
  };
  const cancelAsk = () => { api.examSignCancel(); setAsk(null); };

  const save = async (saveAs = false) => {
    if (!pdf || !sig || !box) return;
    setSaving(true);
    try {
      const path = await api.examSaveSigned(pdf.id, sig.url, { page: box.page, x: box.x, y: box.y, w: box.w, h: box.h }, saveAs);
      if (path) setSaved(path);
    } catch (e) { toast?.(clean(e), 'error'); } finally { setSaving(false); }
  };

  if (import.meta.env.DEV) window.__dwExamOpenPdf = openPdf; // screenshot scripts
  const drop = {
    onDragOver: (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => {
      e.preventDefault(); e.stopPropagation(); e.nativeEvent.dwHandled = true; setOver(false);
      const f = [...e.dataTransfer.files].find((x) => /\.pdf$/i.test(x.name));
      if (!f) return toast?.('Drop a PDF file', 'error');
      const path = api.pathsFromFiles([f])[0];
      if (path) openPdf(path);
    },
  };

  if (!pdf) {
    return (
      <div {...drop} className={`rounded-2xl border bg-raised p-8 transition-colors ${over ? 'border-accent bg-accent/5' : 'border-line'}`}>
        <div className="mx-auto max-w-[760px] text-center">
          <div className={`mx-auto grid h-[72px] w-[72px] place-items-center rounded-[22px] border-2 border-dashed ${over ? 'border-accent text-accent' : 'border-line-strong text-faint'}`}><FileSignature className="h-8 w-8" /></div>
          <div className="mt-4 text-[16px] font-semibold">Drop a PDF here to sign it</div>
          <div className="mt-1 text-[12.5px] text-muted">A form, an affidavit, a letter. The original stays as it is; you get a signed copy next to it.</div>
          <Button variant="primary" className="mt-5 !h-10" disabled={loading} onClick={() => openPdf()}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />} Choose PDF
          </Button>
          <div className="mt-8 grid gap-3 text-left sm:grid-cols-3">
            {[[FileText, '1. Pick the PDF', 'Any PDF on this PC.'], [MousePointer2, '2. Mark the spot', 'Click on the page where the signature goes.'], [Smartphone, '3. Sign on the phone', 'Your phone shows a signing pad. Sign with your finger.']].map(([Icon, t, d]) => (
              <div key={t} className="rounded-xl border border-line bg-[var(--bg)] p-3.5">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-accent/12 text-accent"><Icon className="h-[18px] w-[18px]" /></span>
                <div className="mt-2.5 text-[13px] font-semibold">{t}</div>
                <div className="mt-0.5 text-[12px] text-muted">{d}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const placed = box && box.page === pageNo;
  return (
    <div {...drop} className="grid gap-5 lg:grid-cols-[96px_minmax(0,1fr)_320px]">
      {/* pages */}
      <div className="hidden max-h-[640px] flex-col gap-2 overflow-y-auto pr-1 lg:flex">
        {Array.from({ length: Math.min(pdf.n, 80) }, (_, i) => (
          <button key={i} onClick={() => setPageNo(i)} aria-label={`Page ${i + 1}`}
            className={`no-drag relative shrink-0 overflow-hidden rounded-lg border-2 bg-white transition ${pageNo === i ? 'border-accent shadow-[0_4px_14px_-6px_var(--glow)]' : 'border-transparent opacity-80 hover:opacity-100'}`}>
            {thumbs[i] ? <img src={thumbs[i]} alt="" className="block w-full" /> : <span className="block aspect-[0.707] w-full bg-[var(--line)]" />}
            <span className="absolute bottom-1 left-1 rounded bg-black/55 px-1 text-[10px] font-bold text-white">{i + 1}</span>
            {box?.page === i && <span className="absolute right-1 top-1 grid h-4 w-4 place-items-center rounded-full bg-accent text-white"><PenLine className="h-2.5 w-2.5" /></span>}
          </button>
        ))}
      </div>

      {/* the page */}
      <div className="min-w-0">
        <div className="mb-2.5 flex items-center gap-2">
          <Button variant="soft" className="!h-8 !px-2" disabled={pageNo === 0} onClick={() => setPageNo((n) => n - 1)} aria-label="Previous page"><ChevronLeft className="h-4 w-4" /></Button>
          <span className="text-[12.5px] font-semibold tabular">Page {pageNo + 1} of {pdf.n}</span>
          <Button variant="soft" className="!h-8 !px-2" disabled={pageNo >= pdf.n - 1} onClick={() => setPageNo((n) => n + 1)} aria-label="Next page"><ChevronRight className="h-4 w-4" /></Button>
          <span className="flex-1" />
          <span className="flex items-center gap-1.5 text-[12px] text-muted"><MousePointer2 className="h-3.5 w-3.5" />{placed ? 'Drag the box to move it, the corner to resize' : 'Click where the signature goes'}</span>
        </div>
        <Page doc={pdf.doc} n={pageNo} onAspect={setAspect} box={placed ? box : null} sig={sig}
          onPlace={(x, y) => setBox(fitBox({ page: pageNo, x: x - (box?.w || DEFAULT_BOX.w) / 2, y: y - 0.04, w: box?.w || DEFAULT_BOX.w }))}
          onBox={(b) => setBox(fitBox({ ...b, page: pageNo }))} />
      </div>

      {/* signature + save */}
      <div className="flex flex-col gap-4">
        <section className="flex items-center gap-3 rounded-2xl border border-line bg-raised p-3.5">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-bad/10 text-bad"><FileText className="h-5 w-5" /></span>
          <div className="min-w-0 flex-1"><div className="truncate text-[13.5px] font-semibold" title={pdf.name}>{pdf.name}</div><div className="text-[12px] text-muted">{pdf.n} {pdf.n === 1 ? 'page' : 'pages'} · {fmtSize(pdf.size)}</div></div>
          <Button variant="ghost" className="!h-8" onClick={() => openPdf()}>Change</Button>
        </section>

        <section className="rounded-2xl border border-line bg-raised p-4">
          <div className="text-[11px] font-bold uppercase tracking-[0.07em] text-faint">Signature</div>
          {sig ? (
            <div className="mt-3 grid h-[96px] place-items-center rounded-xl border border-line bg-white p-2">
              <img src={sig.url} alt="Your signature" className="max-h-full max-w-full" />
            </div>
          ) : null}
          {sig?.from && <div className="mt-1.5 text-[11.5px] text-faint">From {sig.from}</div>}

          <AnimatePresence mode="wait">
            {ask ? (
              <motion.div key="ask" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3 rounded-xl border border-accent/40 bg-accent/8 p-3.5">
                <div className="flex items-center gap-3">
                  <span className="relative grid h-10 w-10 place-items-center rounded-xl bg-accent text-white">
                    <Smartphone className="h-5 w-5" /><span className="absolute inset-0 animate-ping rounded-xl bg-accent/40" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold">{ask.state === 'drawing' ? 'Signing on the phone…' : `Sign on ${ask.name}`}</div>
                    <div className="text-[12px] text-muted">{ask.state === 'drawing' ? 'Tap Send on the phone when done' : 'The signing pad is opening on the phone'}</div>
                  </div>
                </div>
                <Button variant="ghost" className="mt-2 !h-8 w-full" onClick={cancelAsk}><X className="h-4 w-4" /> Cancel</Button>
              </motion.div>
            ) : (
              <motion.div key="how" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="mt-3 space-y-2">
                {phones.length ? (
                  <>
                    {phones.length > 1 && (
                      <select value={phone?.id || ''} onChange={(e) => setPhoneId(e.target.value)} aria-label="Phone"
                        className="no-drag h-9 w-full rounded-lg border border-line bg-[var(--bg)] px-2 text-[13px] outline-none focus:border-accent">
                        {phones.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                    )}
                    <Button variant="primary" className="!h-10 w-full" onClick={ask4}><Smartphone className="h-4 w-4" /> {sig ? 'Sign again on' : 'Sign on'} {phones.length > 1 ? 'the phone' : phone.name}</Button>
                  </>
                ) : (
                  <div className="rounded-xl bg-[var(--line)] p-3 text-[12.5px] text-muted">
                    No phone connected. Open DropWave on your phone (same Wi-Fi), or <button className="no-drag font-semibold text-accent hover:underline" onClick={onConnect}>connect a phone</button>.
                  </div>
                )}
                <Button variant="soft" className="!h-9 w-full" onClick={() => setPad(true)}><PenLine className="h-4 w-4" /> Draw with the mouse</Button>
              </motion.div>
            )}
          </AnimatePresence>
        </section>

        <section className="rounded-2xl border border-line bg-raised p-4">
          <div className="space-y-1.5 text-[12.5px]">
            {[[!!box, box ? `Spot marked on page ${box.page + 1}` : 'Mark the spot on a page'], [!!sig, sig ? 'Signature ready' : 'Add your signature']].map(([d, t]) => (
              <div key={t} className={`flex items-center gap-2 ${d ? 'text-fg' : 'text-muted'}`}>
                <span className={`grid h-[18px] w-[18px] place-items-center rounded-full ${d ? 'bg-good text-white' : 'border-[1.5px] border-line-strong'}`}>{d && <Check className="h-3 w-3" strokeWidth={3} />}</span>{t}
              </div>
            ))}
          </div>
          <Button variant="primary" className="mt-4 !h-10 w-full" disabled={!sig || !box || saving} onClick={() => save(false)}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Save signed copy
          </Button>
          <button className="no-drag mt-2 w-full text-center text-[12px] font-semibold text-muted hover:text-fg disabled:opacity-40" disabled={!sig || !box || saving} onClick={() => save(true)}>Save as…</button>
          <AnimatePresence>
            {saved && (
              <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-3 rounded-xl bg-good/10 p-3">
                <div className="flex items-center gap-2 text-[12.5px] font-semibold text-good"><CircleCheck className="h-4 w-4" /> Saved</div>
                <div className="mt-0.5 truncate text-[12px] text-muted" title={saved}>{saved.split(/[\\/]/).pop()}</div>
                <div className="mt-2 flex gap-2">
                  <Button variant="soft" className="!h-8 flex-1" onClick={() => api.examOpenFile(saved)}><ExternalLink className="h-3.5 w-3.5" /> Open</Button>
                  <Button variant="soft" className="!h-8 flex-1" onClick={() => api.examShow(saved)}><FolderOpen className="h-3.5 w-3.5" /> Folder</Button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </section>
      </div>

      <AnimatePresence>{pad && <DrawPad onClose={() => setPad(false)} onDone={(s) => { setSig({ ...s, from: '' }); setPad(false); setSaved(null); }} />}</AnimatePresence>
    </div>
  );
}

/** One page, as big as fits, with the signature box. */
function Page({ doc, n, onAspect, box, sig, onPlace, onBox }) {
  const wrap = useRef(null);
  const cv = useRef(null);
  const [ready, setReady] = useState(false);
  const drag = useRef(null);
  useEffect(() => {
    let live = true, task = null;
    setReady(false);
    (async () => {
      const page = await doc.getPage(n + 1);
      const v1 = page.getViewport({ scale: 1 });
      onAspect(v1.width / v1.height);
      const cssW = Math.min(wrap.current?.clientWidth || 700, 760, (Math.max(420, window.innerHeight - 370)) * (v1.width / v1.height));
      const scale = (cssW * Math.min(2, window.devicePixelRatio || 1)) / v1.width;
      const vp = page.getViewport({ scale });
      const c = cv.current; if (!c || !live) return;
      c.width = vp.width; c.height = vp.height;
      task = page.render({ canvasContext: c.getContext('2d'), viewport: vp });
      await task.promise;
      if (live) setReady(true);
    })().catch(() => {});
    return () => { live = false; try { task?.cancel(); } catch {} };
  }, [doc, n]); // eslint-disable-line react-hooks/exhaustive-deps

  const frac = (e) => { const r = cv.current.getBoundingClientRect(); return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height]; };
  const start = (e, mode) => { e.preventDefault(); e.stopPropagation(); e.currentTarget.setPointerCapture(e.pointerId); const [x, y] = frac(e); drag.current = { mode, x, y, b: box }; };
  const move = (e) => {
    const d = drag.current; if (!d) return;
    const [x, y] = frac(e);
    if (d.mode === 'move') onBox({ ...d.b, x: d.b.x + x - d.x, y: d.b.y + y - d.y });
    else onBox({ ...d.b, w: Math.max(0.06, d.b.w + x - d.x) });
  };
  const end = () => { drag.current = null; };
  return (
    <div ref={wrap} className="grid place-items-center rounded-2xl border border-line bg-[var(--line)] p-4">
      <div className="relative w-fit max-w-full cursor-crosshair overflow-hidden bg-white shadow-[0_12px_36px_-14px_rgba(0,0,0,.5)]"
        onPointerDown={(e) => { if (e.target === cv.current) { const [x, y] = frac(e); onPlace(x, y); } }}>
        <canvas ref={cv} className={`block h-auto max-w-full transition-opacity ${ready ? 'opacity-100' : 'opacity-0'}`} style={{ maxHeight: 'max(420px, calc(100vh - 370px))', width: 'auto' }} />
        {!ready && <div className="absolute inset-0 grid place-items-center"><Loader2 className="h-6 w-6 animate-spin text-faint" /></div>}
        {box && (
          <div onPointerDown={(e) => start(e, 'move')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
            className="absolute cursor-move rounded-[4px] border-2 border-dashed border-accent bg-accent/8"
            style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}>
            {sig ? <img src={sig.url} alt="" draggable={false} className="pointer-events-none h-full w-full object-contain" />
              : <span className="pointer-events-none grid h-full w-full place-items-center text-[11px] font-bold uppercase tracking-[0.06em] text-accent">Sign here</span>}
            <span onPointerDown={(e) => start(e, 'size')} onPointerMove={move} onPointerUp={end} onPointerCancel={end}
              className="absolute -bottom-[7px] -right-[7px] h-3.5 w-3.5 cursor-nwse-resize rounded-full border-2 border-white bg-accent shadow" aria-label="Resize" />
          </div>
        )}
      </div>
    </div>
  );
}

/** Sign with the mouse (or a pen tablet) when no phone is around. */
function DrawPad({ onClose, onDone }) {
  const cv = useRef(null);
  const pad = useRef(null);
  const [empty, setEmpty] = useState(true);
  const [ink, setInk] = useState('#14215c');
  useEffect(() => {
    pad.current = EX.signPad(cv.current, { color: ink, width: 2.4, onChange: () => setEmpty(pad.current.empty()) });
    const r = () => pad.current?.resize();
    window.addEventListener('resize', r);
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => { pad.current?.destroy(); window.removeEventListener('resize', r); window.removeEventListener('keydown', k); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <motion.div className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-6 backdrop-blur-sm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <motion.div initial={{ y: 16, scale: 0.97 }} animate={{ y: 0, scale: 1 }} exit={{ y: 8, scale: 0.98 }} className="w-full max-w-[680px] rounded-3xl border border-line-strong bg-panel-solid p-5 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><div className="text-[16px] font-semibold">Draw your signature</div><div className="text-[12.5px] text-muted">Use the mouse, a touchpad or a pen. A phone gives a more natural signature.</div></div>
          <button className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg" onClick={onClose} aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <div className="relative mt-4 overflow-hidden rounded-2xl border border-line bg-white">
          <canvas ref={cv} className="block h-[240px] w-full cursor-crosshair" />
          <div className="pointer-events-none absolute inset-x-10 bottom-14 border-b-2 border-dashed border-slate-300" />
          <span className="pointer-events-none absolute bottom-[60px] left-6 text-[18px] text-slate-300">×</span>
          {empty && <div className="pointer-events-none absolute inset-0 grid place-items-center text-[14px] text-slate-400">Sign above the line</div>}
        </div>
        <div className="mt-4 flex items-center gap-2">
          {[['#14215c', 'Blue'], ['#111111', 'Black']].map(([c, n]) => (
            <button key={c} onClick={() => { setInk(c); pad.current?.setColor(c); }} aria-label={`${n} ink`} aria-pressed={ink === c}
              className={`no-drag grid h-8 w-8 place-items-center rounded-full border-2 ${ink === c ? 'border-accent' : 'border-transparent'}`}><span className="h-5 w-5 rounded-full" style={{ background: c }} /></button>
          ))}
          <span className="mx-1 h-5 w-px bg-[var(--line)]" />
          <Button variant="ghost" className="!h-8" disabled={empty} onClick={() => pad.current?.undo()}><Undo2 className="h-4 w-4" /> Undo</Button>
          <Button variant="ghost" className="!h-8" disabled={empty} onClick={() => pad.current?.clear()}><Eraser className="h-4 w-4" /> Clear</Button>
          <span className="flex-1" />
          <Button variant="primary" disabled={empty} onClick={() => { const s = pad.current?.toPng(); if (s) onDone(s); }}><Check className="h-4 w-4" /> Use this signature</Button>
        </div>
      </motion.div>
    </motion.div>
  );
}
