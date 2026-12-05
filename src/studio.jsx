// Photo studio: edit a photo or a signature and get it at the exact size a passport, visa, exam,
// form or social app asks for. Crop with a frame you can drag by its corners and arms, turn, flip,
// straighten, light and colour, looks, sharpen, signature clean-up, a name-and-date strip and a
// print sheet of passport photos. All on this PC. Maths: src/studio/edit.js, sizes: src/studio/sizes.js.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ImagePlus, RotateCcw, RotateCw, FlipHorizontal2, FlipVertical2, Undo2, Redo2, Eye, RefreshCw, Crop, SlidersHorizontal, Sparkles,
  Download, Send, Printer, Loader2, CircleCheck, CircleAlert, Check, Info, Maximize,
} from 'lucide-react';
import { api } from './lib.js';
import { Button } from './components.jsx';
import { take as takeHandoff } from './kit/store.js';
import { BLANK, ADJ, LOOKS, source, finish, fitCrop, render, encode, printSheet, turnedSize, resizeCrop, zoomCrop, EX } from './studio/edit.js';
import { GROUPS, SIZES, sizeById, custom, ratioOf } from './studio/sizes.js';

const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const dataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const kbText = (s) => (s.max ? `${s.min ? `${s.min}–` : 'up to '}${s.max} KB` : '');
const safe = (s) => s.replace(/[<>:"/\\|?*·]/g, ' ').replace(/\s+/g, ' ').trim();

function Seg({ value, onChange, options, className = '' }) {
  return (
    <div className={`kit-seg flex rounded-xl p-1 ${className}`}>
      {options.map(([v, label, Icon]) => (
        <button key={v} onClick={() => onChange(v)} aria-pressed={value === v}
          className={`no-drag flex h-8 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[12.5px] font-semibold transition ${value === v ? 'on' : 'text-muted hover:text-fg'}`}>
          {Icon && <Icon className="h-3.5 w-3.5" />}{label}
        </button>
      ))}
    </div>
  );
}
function Chip({ on, onClick, children, title }) {
  return (
    <button onClick={onClick} title={title} aria-pressed={on}
      className={`no-drag h-8 rounded-lg border px-2.5 text-[12.5px] font-semibold transition-colors ${on ? 'border-accent bg-accent/12 text-accent' : 'border-line bg-raised text-muted hover:border-line-strong hover:text-fg'}`}>
      {children}
    </button>
  );
}
function Toggle({ on, onChange, label, hint, disabled }) {
  return (
    <button role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} className="no-drag flex w-full items-center gap-3 rounded-xl px-1 py-1.5 text-left disabled:opacity-45">
      <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{label}</span>{hint && <span className="block text-[11.5px] text-muted">{hint}</span>}</span>
      <span className={`relative h-[22px] w-[38px] shrink-0 rounded-full transition-colors ${on ? 'bg-accent' : 'bg-[var(--line-strong)]'}`}>
        <span className={`absolute top-[3px] h-4 w-4 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[19px]' : 'translate-x-[3px]'}`} />
      </span>
    </button>
  );
}
const Head = ({ children }) => <div className="text-[11px] font-bold uppercase tracking-[0.07em] text-faint">{children}</div>;
function Field({ label, value, onChange, suffix, w = 'w-[78px]' }) {
  return (
    <label className="flex flex-col gap-1 text-[11px] font-semibold text-faint">
      {label}
      <span className="flex items-center rounded-lg border border-line bg-[var(--bg)] focus-within:border-accent">
        <input value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, '').slice(0, 6))} inputMode="decimal"
          className={`no-drag h-8 ${w} bg-transparent px-2 text-[13px] font-semibold text-fg outline-none tabular`} />
        {suffix && <span className="pr-2 text-[11.5px] text-faint">{suffix}</span>}
      </span>
    </label>
  );
}

// ================================================================================================
export function Studio({ toast, phone, onConnect }) {
  // ---- the size ----
  const [sizeId, setSizeId] = useState(() => store.get('dw.studio.size', 'pp-35x45'));
  const [cust, setCust] = useState(() => store.get('dw.studio.custom', { w: '600', h: '600', unit: 'px', min: '', max: '', kind: 'photo' }));
  const s = sizeId === 'custom' ? custom(cust) : sizeById(sizeId) || SIZES[0];
  const group = sizeId === 'custom' ? 'custom' : s.group;
  const choose = (id) => { setSizeId(id); store.set('dw.studio.size', id); };
  const setC = (patch) => setCust((c) => { const n = { ...c, ...patch }; store.set('dw.studio.custom', n); return n; });
  const fixed = !!(s.w && s.h);
  const [fmt, setFmt] = useState('image/jpeg');
  const [maxSide, setMaxSide] = useState('0');
  const [limit, setLimit] = useState({ on: false, kb: '500' });

  // ---- the picture and the edit ----
  const [pic, setPic] = useState(null); // { img, name }
  const [ed, setEdRaw] = useState(BLANK);
  const hist = useRef({ list: [BLANK], i: 0 });
  const [, bump] = useState(0);
  const setEd = useCallback((f) => setEdRaw((e) => (typeof f === 'function' ? f(e) : f)), []);
  const [ink, setInk] = useState(false);
  const [strip, setStrip] = useState(() => ({ on: false, name: store.get('dw.exam.name', ''), date: EX.dateText() }));
  const [sheet, setSheet] = useState('off');
  const [tab, setTab] = useState('size');
  const [compare, setCompare] = useState(false);
  const [straight, setStraight] = useState(false);
  const [over, setOver] = useState(false);
  const fileRef = useRef(null);
  useEffect(() => { setInk(s.kind === 'sign'); }, [s.kind]);
  const stripOn = strip.on && fixed && s.kind !== 'sign' && s.group !== 'social';

  const open = useCallback(async (file) => {
    if (!file) return;
    if (!/^image\//.test(file.type) && !/\.(jpe?g|png|webp|bmp|gif)$/i.test(file.name || '')) { toast?.('Pick a picture (JPG, PNG or WebP)', 'error'); return; }
    try {
      const img = await EX.loadImage(file);
      setPic({ img, name: file.name || 'Pasted picture' });
      setEdRaw(BLANK); hist.current = { list: [BLANK], i: 0 }; bump((n) => n + 1);
    } catch { toast?.('This picture could not be opened here. HEIC photos: send them as JPG.', 'error'); }
  }, [toast]);
  // From Home's "Drop anything" box.
  useEffect(() => { const f = takeHandoff('exam')[0]; if (f) open(f); }, [open]);
  useEffect(() => {
    const onPaste = (e) => { const f = [...(e.clipboardData?.files || [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); open(f); } };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [open]);

  const T = pic ? turnedSize(pic.img, ed.rot) : null;
  const ratio = pic ? ratioOf(s, T, stripOn) : 0;
  // A new shape (size, quarter turn): the biggest crop of that shape, near where the old one was.
  useEffect(() => {
    if (!pic) return;
    setEd((e) => ({ ...e, crop: ratio ? fitCrop(T.w, T.h, ratio, e.crop) : e.crop || { x: 0, y: 0, w: 1, h: 1 } }));
  }, [pic, ratio, ed.rot]); // eslint-disable-line react-hooks/exhaustive-deps

  // Undo / redo: every pause in the editing is a step.
  useEffect(() => {
    const t = setTimeout(() => {
      const h = hist.current;
      if (JSON.stringify(ed) === JSON.stringify(h.list[h.i])) return;
      h.list = h.list.slice(0, h.i + 1).concat([ed]).slice(-80); h.i = h.list.length - 1; bump((n) => n + 1);
    }, 380);
    return () => clearTimeout(t);
  }, [ed]);
  const step = (d) => { const h = hist.current; const i = h.i + d; if (i < 0 || i >= h.list.length) return; h.i = i; setEdRaw(h.list[i]); bump((n) => n + 1); };
  useEffect(() => {
    const k = (e) => {
      if (!pic || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName)) return;
      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); step(e.shiftKey ? 1 : -1); }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') { e.preventDefault(); step(1); }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [pic]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---- the result ----
  const [out, setOut] = useState(null);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(null);
  const outCanvas = useRef(null);
  const sizeRule = s.max ? { min: s.min || 0, max: s.max } : limit.on && Number(limit.kb) > 0 ? { min: 0, max: Number(limit.kb) } : null;
  const type = sizeRule ? 'image/jpeg' : fmt;
  useEffect(() => {
    if (!pic || !ed.crop) { setOut(null); return undefined; }
    let live = true;
    setBusy(true);
    const t = setTimeout(async () => {
      try {
        const c = render(pic.img, ed, fixed ? { w: s.w, h: s.h } : { max: Number(maxSide) || 0 }, { ink: ink ? 0.6 : 0, strip: stripOn ? strip : null });
        const r = await encode(c, { type, size: sizeRule });
        const url = await dataUrl(new Blob([r.bytes], { type: r.type }));
        if (!live) return;
        outCanvas.current = c;
        setOut({ ...r, url, w: c.width, h: c.height, size: r.bytes.length });
        setSaved(null);
      } catch (e) { if (live) toast?.(clean(e), 'error'); } finally { if (live) setBusy(false); }
    }, 220);
    return () => { live = false; clearTimeout(t); };
  }, [pic, ed, s.w, s.h, s.min, s.max, fixed, maxSide, ink, stripOn, strip.name, strip.date, type, sizeRule?.max, sizeRule?.min]); // eslint-disable-line react-hooks/exhaustive-deps

  const baseName = () => (s.group === 'free' || s.group === 'social' ? `${(pic?.name || 'photo').replace(/\.[^.]+$/, '')} edited` : `${s.short ? `${s.short} ${s.kind === 'sign' ? 'signature' : 'photo'}` : s.group === 'id' ? `Photo ${s.name}` : 'Photo'}`);
  const fileName = () => `${safe(`${baseName()} ${out.w}x${out.h}`)}.${EXT[out.type]}`;
  const save = async () => {
    try { const p = await api.examSaveImage(fileName(), out.bytes); if (p) setSaved(p); } catch (e) { toast?.(clean(e), 'error'); }
  };
  const send = async () => {
    if (!phone) { toast?.('Connect a phone first'); onConnect?.(); return; }
    try { const p = saved || (await api.kitTemp(fileName(), out.bytes)); await api.sendPaths(phone.id, [p]); toast?.(`Sending to ${phone.name}…`); } catch (e) { toast?.(clean(e), 'error'); }
  };
  const sheetMm = s.mm || null;
  const sheetInfo = useMemo(() => (sheetMm && sheet !== 'off' && out ? printSheet(outCanvas.current, sheetMm, sheet) : null), [out, sheet, sheetMm]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveSheet = async () => {
    try {
      const r = await encode(sheetInfo.canvas, { type: 'image/jpeg', q: 0.95 });
      const p = await api.examSaveImage(safe(`${baseName()} print sheet ${sheet === 'a4' ? 'A4' : '4x6'}`) + '.jpg', r.bytes);
      if (p) setSaved(p);
    } catch (e) { toast?.(clean(e), 'error'); }
  };

  const drop = {
    onDragOver: (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); },
    onDrop: (e) => { e.preventDefault(); e.stopPropagation(); e.nativeEvent.dwHandled = true; setOver(false); open(e.dataTransfer.files[0]); },
  };
  const h = hist.current;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_344px]">
      {/* ---- left: the picture ---- */}
      <div {...drop} className={`relative self-start overflow-hidden rounded-2xl border bg-raised transition-colors lg:sticky lg:top-0 ${over ? 'border-accent' : 'border-line'}`}>
        <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { open(e.target.files[0]); e.target.value = ''; }} />
        {!pic ? (
          <div className="grid min-h-[560px] place-items-center p-8 text-center">
            <div>
              <div className={`mx-auto grid h-[76px] w-[76px] place-items-center rounded-[24px] transition-colors ${over ? 'bg-accent text-white' : 'studio-empty-i'}`}><ImagePlus className="h-8 w-8" /></div>
              <div className="mt-4 text-[17px] font-semibold">Drop a photo or a signature</div>
              <div className="mx-auto mt-1 max-w-[380px] text-[12.5px] text-muted">Crop, straighten and fix the light, then get it at the exact size a passport, visa, form or app asks for.</div>
              <Button variant="primary" className="mt-5 !h-10" onClick={() => fileRef.current?.click()}><ImagePlus className="h-4 w-4" /> Choose picture</Button>
              <div className="mt-3 text-[11.5px] text-faint">or paste one with Ctrl + V</div>
            </div>
          </div>
        ) : (
          <>
            <Stage pic={pic} ed={ed} setEd={setEd} ratio={ratio} compare={compare} ink={ink} straightening={straight} />
            <Toolbar ed={ed} setEd={setEd} setStraight={setStraight} canUndo={h.i > 0} canRedo={h.i < h.list.length - 1} onStep={step}
              onCompare={setCompare} onChange={() => fileRef.current?.click()} onReset={() => setEd({ ...BLANK, crop: ratio ? fitCrop(turnedSize(pic.img, 0).w, turnedSize(pic.img, 0).h, ratio) : null })} />
          </>
        )}
        {over && pic && <div className="pointer-events-none absolute inset-0 grid place-items-center bg-accent/10 text-[15px] font-semibold text-accent">Drop to use this picture</div>}
      </div>

      {/* ---- right: size, adjust, more, result ---- */}
      <div className="flex min-w-0 flex-col gap-4">
        <Seg value={tab} onChange={setTab} options={[['size', 'Size', Crop], ['adjust', 'Adjust', SlidersHorizontal], ['more', 'More', Sparkles]]} className="border border-line !bg-raised" />
        <AnimatePresence mode="wait" initial={false}>
          <motion.section key={tab} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}
            className="rounded-2xl border border-line bg-raised p-4">
            {tab === 'size' && (
              <SizePanel s={s} group={group} choose={choose} cust={cust} setC={setC} fmt={fmt} setFmt={setFmt} maxSide={maxSide} setMaxSide={setMaxSide}
                limit={limit} setLimit={setLimit} />
            )}
            {tab === 'adjust' && <AdjustPanel pic={pic} ed={ed} setEd={setEd} />}
            {tab === 'more' && (
              <div className="space-y-1">
                <Toggle on={ink} onChange={setInk} label="Clean up the paper" hint="White paper, dark even ink. Best for signatures and documents." />
                <Toggle on={stripOn} disabled={!fixed || s.kind === 'sign' || s.group === 'social'} onChange={(on) => setStrip((x) => ({ ...x, on }))} label="Name and date under the photo" hint="Some exam forms ask for it" />
                <AnimatePresence initial={false}>
                  {stripOn && (
                    <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                      <div className="flex gap-2 pb-2 pt-1">
                        <input value={strip.name} placeholder="Your name" maxLength={40} onChange={(e) => { const name = e.target.value; setStrip((x) => ({ ...x, name })); store.set('dw.exam.name', name); }} className="kit-input !h-9 min-w-0 flex-1" />
                        <input value={strip.date} maxLength={12} aria-label="Date" onChange={(e) => { const date = e.target.value; setStrip((x) => ({ ...x, date })); }} className="kit-input !h-9 !w-[112px] tabular" />
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
                <div className="border-t border-line pt-3">
                  <div className="mb-2 flex items-center gap-2 text-[13px] font-semibold"><Printer className="h-4 w-4 text-muted" />Print sheet</div>
                  <Seg value={sheetMm ? sheet : 'off'} onChange={setSheet} options={[['off', 'Off'], ['4x6', '4 × 6 in'], ['a4', 'A4']]} />
                  <p className="mt-2 text-[11.5px] text-muted">{sheetMm ? 'Many copies on one page for the photo shop or your printer, with cut lines. 300 dpi.' : 'Pick a passport, visa or exam photo size first.'}</p>
                </div>
              </div>
            )}
          </motion.section>
        </AnimatePresence>
        <ResultCard s={s} out={pic ? out : null} busy={busy && !!pic} saved={saved} onSave={save} onSend={send} phone={phone}
          sizeRule={sizeRule} sheet={sheetInfo} sheetKind={sheet} onSheet={saveSheet} />
      </div>
    </div>
  );
}

// ================================================================================================
// The picture with the crop frame
// ================================================================================================
const HANDLES = [
  ['nw', 'left-0 top-0 -translate-x-[3px] -translate-y-[3px] cursor-nwse-resize', 'corner'], ['ne', 'right-0 top-0 translate-x-[3px] -translate-y-[3px] cursor-nesw-resize rotate-90', 'corner'],
  ['se', 'right-0 bottom-0 translate-x-[3px] translate-y-[3px] cursor-nwse-resize rotate-180', 'corner'], ['sw', 'left-0 bottom-0 -translate-x-[3px] translate-y-[3px] cursor-nesw-resize -rotate-90', 'corner'],
  ['n', 'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2 cursor-ns-resize', 'h'], ['s', 'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2 cursor-ns-resize', 'h'],
  ['w', 'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize', 'v'], ['e', 'right-0 top-1/2 translate-x-1/2 -translate-y-1/2 cursor-ew-resize', 'v'],
];

function Stage({ pic, ed, setEd, ratio, compare, ink, straightening }) {
  const wrap = useRef(null);
  const cv = useRef(null);
  const [avail, setAvail] = useState({ w: 640, h: 520 });
  useEffect(() => {
    const el = wrap.current; if (!el) return undefined;
    const ro = new ResizeObserver(() => setAvail({ w: el.clientWidth - 48, h: Math.max(320, Math.min(560, window.innerHeight - 330)) }));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const T = turnedSize(pic.img, ed.rot);
  const k = Math.min(1, 1400 / Math.max(T.w, T.h));
  // The screen copy: turned / flipped / straightened (redrawn only when those change)…
  const base = useMemo(() => source(pic.img, { ...ed, crop: null }, k), [pic, ed.rot, ed.flipH, ed.flipV, ed.angle, k]); // eslint-disable-line react-hooks/exhaustive-deps
  // …then the light, colour and look on top, a frame at a time while sliders move.
  useEffect(() => {
    const c = cv.current; if (!c) return undefined;
    const id = requestAnimationFrame(() => {
      c.width = base.width; c.height = base.height;
      c.getContext('2d').drawImage(base, 0, 0);
      if (!compare) finish(c, ed, { ink: ink ? 0.6 : 0 });
    });
    return () => cancelAnimationFrame(id);
  }, [base, ed.adj, ed.look, compare, ink]); // eslint-disable-line react-hooks/exhaustive-deps
  const s = Math.min(avail.w / T.w, avail.h / T.h);
  const dw = Math.max(1, Math.round(T.w * s)), dh = Math.max(1, Math.round(T.h * s));
  const crop = ed.crop || { x: 0, y: 0, w: 1, h: 1 };
  const px = { x: crop.x * dw, y: crop.y * dh, w: crop.w * dw, h: crop.h * dh };
  const drag = useRef(null);
  const [active, setActive] = useState(false);
  const root = useRef(null);
  const set = (r) => setEd((e) => ({ ...e, crop: { x: r.x / dw, y: r.y / dh, w: r.w / dw, h: r.h / dh } }));
  const down = (mode) => (e) => {
    e.preventDefault(); e.stopPropagation();
    try { root.current.setPointerCapture(e.pointerId); } catch {}
    drag.current = { mode, x: e.clientX, y: e.clientY, c: px }; setActive(true);
  };
  const move = (e) => { const d = drag.current; if (!d) return; set(resizeCrop(d.c, d.mode, e.clientX - d.x, e.clientY - d.y, dw, dh, ratio)); };
  const up = () => { drag.current = null; setActive(false); };
  const wheel = (e) => set(zoomCrop(px, Math.pow(1.0012, e.deltaY), dw, dh));
  return (
    <div ref={wrap} className="studio-stage grid place-items-center p-6" onWheel={wheel}>
      <div ref={root} onPointerMove={move} onPointerUp={up} onPointerCancel={up} className="relative select-none" style={{ width: dw, height: dh }}>
        <canvas ref={cv} className="block h-full w-full rounded-[3px]" />
        <div className="absolute inset-0 overflow-hidden rounded-[3px]">
          <div onPointerDown={down('move')} onDoubleClick={() => set(zoomCrop({ ...px }, 99, dw, dh))}
            className="studio-crop absolute cursor-move" style={{ left: px.x, top: px.y, width: px.w, height: px.h }}>
            {(active || straightening) && (
              <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: `linear-gradient(to right, rgba(255,255,255,.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,.4) 1px, transparent 1px)`, backgroundSize: straightening ? `${px.w / 8}px ${px.h / 8}px` : `${px.w / 3}px ${px.h / 3}px`, backgroundPosition: '-1px -1px' }} />
            )}
          </div>
        </div>
        {/* the corners and arms sit outside the clipped layer so they're easy to grab */}
        <div className="pointer-events-none absolute" style={{ left: px.x, top: px.y, width: px.w, height: px.h }}>
          {HANDLES.map(([m, pos, kind]) => (
            <span key={m} onPointerDown={down(m)} aria-label={`Drag ${m}`} className={`pointer-events-auto absolute grid h-7 w-7 place-items-center ${pos}`} style={kind === 'corner' ? { transformOrigin: 'center' } : null}>
              {kind === 'corner' ? <span className="studio-corner" /> : <span className={`studio-arm ${kind === 'h' ? 'h-[5px] w-6' : 'h-6 w-[5px]'}`} />}
            </span>
          ))}
        </div>
        {active && <div className="pointer-events-none absolute -bottom-7 left-1/2 -translate-x-1/2 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white tabular">{`${Math.round(crop.w * T.w)} × ${Math.round(crop.h * T.h)}`}</div>}
      </div>
    </div>
  );
}

function Toolbar({ ed, setEd, setStraight, canUndo, canRedo, onStep, onCompare, onChange, onReset }) {
  const flip = (k) => setEd((e) => ({ ...e, [k]: !e[k], crop: e.crop && (k === 'flipH' ? { ...e.crop, x: 1 - e.crop.x - e.crop.w } : { ...e.crop, y: 1 - e.crop.y - e.crop.h }) }));
  const turn = (d) => setEd((e) => ({ ...e, rot: (e.rot + d + 360) % 360 }));
  const I = ({ title, onClick, disabled, children }) => (
    <button title={title} aria-label={title} onClick={onClick} disabled={disabled} className="no-drag grid h-9 w-9 place-items-center rounded-xl text-muted transition hover:bg-[var(--line)] hover:text-fg disabled:opacity-35">{children}</button>
  );
  return (
    <div className="flex flex-wrap items-center gap-1 border-t border-line px-3 py-2">
      <I title="Undo (Ctrl+Z)" onClick={() => onStep(-1)} disabled={!canUndo}><Undo2 className="h-[18px] w-[18px]" /></I>
      <I title="Redo (Ctrl+Y)" onClick={() => onStep(1)} disabled={!canRedo}><Redo2 className="h-[18px] w-[18px]" /></I>
      <span className="mx-1 h-5 w-px bg-[var(--line)]" />
      <I title="Turn left" onClick={() => turn(-90)}><RotateCcw className="h-[18px] w-[18px]" /></I>
      <I title="Turn right" onClick={() => turn(90)}><RotateCw className="h-[18px] w-[18px]" /></I>
      <I title="Flip left to right" onClick={() => flip('flipH')}><FlipHorizontal2 className="h-[18px] w-[18px]" /></I>
      <I title="Flip upside down" onClick={() => flip('flipV')}><FlipVertical2 className="h-[18px] w-[18px]" /></I>
      <span className="mx-1 h-5 w-px bg-[var(--line)]" />
      <label className="flex items-center gap-2 text-[12px] font-semibold text-muted" title="Straighten">
        <span>Straighten</span>
        <input type="range" min="-45" max="45" step="0.5" value={ed.angle} aria-label="Straighten"
          onPointerDown={() => setStraight(true)} onPointerUp={() => setStraight(false)}
          onChange={(e) => setEd((x) => ({ ...x, angle: Number(e.target.value) }))} onDoubleClick={() => setEd((x) => ({ ...x, angle: 0 }))}
          className="studio-straight w-[130px]" />
        <span className="w-[42px] text-fg tabular">{`${ed.angle > 0 ? '+' : ''}${ed.angle}°`}</span>
      </label>
      <span className="flex-1" />
      <button onPointerDown={() => onCompare(true)} onPointerUp={() => onCompare(false)} onPointerLeave={() => onCompare(false)}
        className="no-drag flex h-9 items-center gap-1.5 rounded-xl px-2.5 text-[12.5px] font-semibold text-muted hover:bg-[var(--line)] hover:text-fg" title="Hold to see the photo before the light and colour changes">
        <Eye className="h-4 w-4" /> Hold to compare
      </button>
      <Button variant="ghost" className="!h-9" onClick={onReset}><Maximize className="h-4 w-4" /> Reset</Button>
      <Button variant="ghost" className="!h-9" onClick={onChange}><RefreshCw className="h-4 w-4" /> Change</Button>
    </div>
  );
}

// ================================================================================================
// Panels
// ================================================================================================
function SizePanel({ s, group, choose, cust, setC, fmt, setFmt, maxSide, setMaxSide, limit, setLimit }) {
  const list = SIZES.filter((x) => x.group === group);
  const firstOf = (g) => SIZES.find((x) => x.group === g).id;
  const exams = EX.EXAMS;
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {GROUPS.map((g) => <Chip key={g.id} on={group === g.id} onClick={() => choose(store.get(`dw.studio.last.${g.id}`, firstOf(g.id)))}>{g.name}</Chip>)}
        <Chip on={group === 'custom'} onClick={() => choose('custom')}>Your size</Chip>
      </div>
      <div className="mt-4">
        {(group === 'id' || group === 'social') && (
          <div className="space-y-1">
            {list.map((x) => (
              <button key={x.id} onClick={() => { choose(x.id); store.set(`dw.studio.last.${group}`, x.id); }} aria-pressed={s.id === x.id}
                className={`no-drag studio-row flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left ${s.id === x.id ? 'on' : ''}`}>
                <span className="studio-shape shrink-0" style={{ width: 26 * Math.min(1, x.w / x.h), height: 26 * Math.min(1, x.h / x.w) }} />
                <span className="min-w-0 flex-1"><span className="block text-[13px] font-semibold">{x.name}</span><span className="block truncate text-[11.5px] text-muted">{x.where}</span></span>
                {s.id === x.id && <Check className="h-4 w-4 shrink-0 text-accent" />}
              </button>
            ))}
          </div>
        )}
        {group === 'exam' && (
          <>
            <Head>Exam or form</Head>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {exams.map((e) => (
                <Chip key={e.id} on={s.exam === e.id} title={e.full} onClick={() => { const id = `exam-${e.id}-${e.items.some((it) => it.kind === s.kind) ? s.kind : e.items[0].kind}`; choose(id); store.set('dw.studio.last.exam', id); }}>{e.name}</Chip>
              ))}
            </div>
            <div className="mt-3.5"><Head>What is it</Head></div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {exams.find((e) => e.id === s.exam).items.map((it) => (
                <Chip key={it.kind} on={s.kind === it.kind} onClick={() => { const id = `exam-${s.exam}-${it.kind}`; choose(id); store.set('dw.studio.last.exam', id); }}>{EX.KINDS[it.kind].label}</Chip>
              ))}
            </div>
          </>
        )}
        {group === 'free' && (
          <>
            <Head>Shape</Head>
            <div className="mt-2 flex flex-wrap gap-1.5">{list.map((x) => <Chip key={x.id} on={s.id === x.id} onClick={() => { choose(x.id); store.set('dw.studio.last.free', x.id); }}>{x.name}</Chip>)}</div>
            <div className="mt-3.5"><Head>Longest side</Head></div>
            <Seg className="mt-2" value={maxSide} onChange={setMaxSide} options={[['0', 'Full'], ['4096', '4096'], ['2048', '2048'], ['1080', '1080']]} />
          </>
        )}
        {group === 'custom' && (
          <div className="space-y-3">
            <Seg value={cust.unit} onChange={(unit) => setC({ unit })} options={[['px', 'Pixels'], ['mm', 'mm'], ['in', 'Inches']]} />
            <div className="flex items-end gap-2">
              <Field label="Width" value={cust.w} onChange={(w) => setC({ w })} suffix={cust.unit} />
              <span className="pb-2 text-faint">×</span>
              <Field label="Height" value={cust.h} onChange={(h) => setC({ h })} suffix={cust.unit} />
            </div>
            <div className="flex items-end gap-2">
              <Field label="Smallest file" value={cust.min} onChange={(min) => setC({ min })} suffix="KB" />
              <span className="pb-2 text-faint">–</span>
              <Field label="Biggest file" value={cust.max} onChange={(max) => setC({ max })} suffix="KB" />
            </div>
            <div className="flex gap-1.5">{['photo', 'sign'].map((k) => <Chip key={k} on={cust.kind === k} onClick={() => setC({ kind: k })}>{EX.KINDS[k].label}</Chip>)}</div>
          </div>
        )}
      </div>
      {!s.max && (
        <div className="mt-4 space-y-2 border-t border-line pt-3">
          <Seg value={limit.on ? 'image/jpeg' : fmt} onChange={(v) => { setFmt(v); if (v !== 'image/jpeg') setLimit((l) => ({ ...l, on: false })); }} options={[['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP']]} />
          <div className="flex items-center gap-2">
            <Toggle on={limit.on} onChange={(on) => { setLimit((l) => ({ ...l, on })); if (on) setFmt('image/jpeg'); }} label="Keep the file under" />
            <Field label="" value={limit.kb} onChange={(kb) => setLimit((l) => ({ ...l, kb }))} suffix="KB" w="w-[62px]" />
          </div>
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[var(--line)] px-3 py-2 text-[12.5px]">
        <span className="font-semibold tabular">{s.w ? `${s.w} × ${s.h} px` : s.ratio > 0 ? `Shape ${s.name}` : s.ratio === -1 ? 'Same shape as the photo' : 'Any shape'}</span>
        {s.max ? <><span className="text-faint">·</span><span className="font-semibold tabular">{kbText(s)}</span></> : null}
        {s.mm && <span className="ml-auto text-[11.5px] text-faint tabular">{s.cm || `${+s.mm.w.toFixed(1)} × ${+s.mm.h.toFixed(1)} mm`}</span>}
      </div>
      {(group === 'id' || group === 'exam') && <div className="mt-2 flex gap-1.5 text-[11.5px] leading-snug text-faint"><Info className="mt-px h-3.5 w-3.5 shrink-0" />Rules change. Check the latest official notice before you send it.</div>}
    </div>
  );
}

function AdjustPanel({ pic, ed, setEd }) {
  // Small previews of each look, from the current crop.
  const [thumbs, setThumbs] = useState({});
  useEffect(() => {
    if (!pic) return undefined;
    let stop = false;
    const id = setTimeout(() => {
      const t = turnedSize(pic.img, ed.rot);
      const base = source(pic.img, { ...ed, crop: null }, Math.min(1, 240 / Math.max(t.w, t.h)));
      const cr = ed.crop || { x: 0, y: 0, w: 1, h: 1 };
      const out = {};
      for (const l of LOOKS) {
        const c = document.createElement('canvas'); c.width = 64; c.height = 64;
        const g = c.getContext('2d'); const sw = cr.w * base.width, sh = cr.h * base.height, m = Math.min(sw, sh);
        g.drawImage(base, cr.x * base.width + (sw - m) / 2, cr.y * base.height + (sh - m) / 2, m, m, 0, 0, 64, 64);
        finish(c, { ...BLANK, look: l.id });
        out[l.id] = c.toDataURL('image/jpeg', 0.8);
      }
      if (!stop) setThumbs(out);
    }, 120);
    return () => { stop = true; clearTimeout(id); };
  }, [pic, ed.rot, ed.flipH, ed.flipV, ed.angle, ed.crop]); // eslint-disable-line react-hooks/exhaustive-deps
  const setA = (k, v) => setEd((e) => ({ ...e, adj: { ...e.adj, [k]: v } }));
  const changed = ed.look !== 'none' || Object.values(ed.adj).some(Boolean);
  return (
    <div>
      <Head>Looks</Head>
      <div className="mt-2 grid grid-cols-4 gap-2">
        {LOOKS.map((l) => (
          <button key={l.id} onClick={() => setEd((e) => ({ ...e, look: l.id }))} aria-pressed={ed.look === l.id} disabled={!pic}
            className={`no-drag studio-look flex flex-col items-center gap-1 rounded-xl p-1 ${ed.look === l.id ? 'on' : ''}`}>
            <span className="block h-[58px] w-full overflow-hidden rounded-lg bg-[var(--line)]">{thumbs[l.id] && <img src={thumbs[l.id]} alt="" className="h-full w-full object-cover" />}</span>
            <span className="w-full truncate text-center text-[11px] font-semibold">{l.name}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 flex items-center justify-between"><Head>Light and colour</Head>
        <button disabled={!changed} onClick={() => setEd((e) => ({ ...e, adj: BLANK.adj, look: 'none' }))} className="no-drag text-[12px] font-semibold text-accent disabled:opacity-40">Reset</button>
      </div>
      <div className="mt-2 space-y-2.5">
        {ADJ.map(([k, label, lo = -100, hi = 100]) => (
          <div key={k}>
            <div className="mb-0.5 flex items-center justify-between text-[12.5px]"><span className="font-medium">{label}</span><span className={`tabular ${ed.adj[k] ? 'text-fg' : 'text-faint'}`}>{ed.adj[k] > 0 && lo < 0 ? `+${ed.adj[k]}` : ed.adj[k]}</span></div>
            <input type="range" min={lo} max={hi} value={ed.adj[k]} disabled={!pic} aria-label={label}
              onChange={(e) => setA(k, Number(e.target.value))} onDoubleClick={() => setA(k, 0)}
              className={`studio-slider w-full ${lo < 0 ? 'mid' : ''}`} style={{ '--p': `${((ed.adj[k] - lo) / (hi - lo)) * 100}%` }} />
          </div>
        ))}
      </div>
      <p className="mt-3 text-[11.5px] text-faint">Double-click a slider to set it back to 0.</p>
    </div>
  );
}

function ResultCard({ s, out, busy, saved, onSave, onSend, phone, sizeRule, sheet, sheetKind, onSheet }) {
  const ok = out?.ok;
  return (
    <section className="rounded-2xl border border-line bg-raised p-4">
      <div className="flex items-center justify-between"><Head>Result</Head>{busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-faint" />}</div>
      <div className="mt-3 flex items-center gap-4">
        <div className="studio-result-pic relative grid h-[120px] w-[120px] shrink-0 place-items-center rounded-xl">
          {out?.url ? <img src={out.url} alt="Result" className="absolute inset-2 h-[calc(100%-16px)] w-[calc(100%-16px)] object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,.3)]" />
            : <ImagePlus className="h-7 w-7 text-faint" />}
        </div>
        <div className="min-w-0 flex-1">
          {out ? (
            <>
              <div className="flex items-baseline gap-1.5"><span className="text-[26px] font-semibold leading-none tabular">{EX.kb(out.size).replace(/ [KM]B$/, '')}</span><span className="text-[13px] font-semibold text-muted">{EX.kb(out.size).endsWith('MB') ? 'MB' : 'KB'}</span></div>
              <div className="mt-1 text-[12.5px] text-muted tabular">{`${out.w} × ${out.h} px · ${EXT[out.type].toUpperCase()}`}</div>
              {sizeRule && (
                <div className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-semibold ${ok ? 'bg-good/14 text-good' : 'bg-bad/12 text-bad'}`}>
                  {ok ? <CircleCheck className="h-3.5 w-3.5" /> : <CircleAlert className="h-3.5 w-3.5" />}
                  {ok ? `Fits ${kbText(sizeRule)}` : out.tooBig ? 'Too big for this size' : 'Does not fit'}
                </div>
              )}
            </>
          ) : <div className="text-[12.5px] text-muted">Pick a picture to see the result here.</div>}
        </div>
      </div>
      {out?.tooBig && <p className="mt-3 text-[12px] text-bad">{`Even the lowest quality is over ${sizeRule.max} KB at this size.`}</p>}
      {out?.padded && ok && <p className="mt-3 text-[11.5px] text-faint">{`The file was made a little bigger to reach ${sizeRule.min} KB. The picture is the same.`}</p>}
      <div className="mt-4 grid grid-cols-[1fr_auto] gap-2">
        <Button variant="primary" className="!h-10" disabled={!out?.bytes || busy} onClick={onSave}><Download className="h-4 w-4" /> {out ? `Save ${EXT[out.type].toUpperCase()}` : 'Save'}</Button>
        <Button variant="soft" className="!h-10" disabled={!out?.bytes || busy} onClick={onSend} title={phone ? `Send to ${phone.name}` : 'Send to phone'}><Send className="h-4 w-4" /> Phone</Button>
      </div>
      {sheet && sheet.count > 0 && (
        <Button variant="soft" className="mt-2 !h-10 w-full" disabled={busy} onClick={onSheet}><Printer className="h-4 w-4" /> {`Save print sheet · ${sheet.count} on ${sheetKind === 'a4' ? 'A4' : '4 × 6 in'}`}</Button>
      )}
      <AnimatePresence>
        {saved && (
          <motion.div initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mt-2.5 flex items-center gap-2 text-[12.5px]">
            <Check className="h-4 w-4 shrink-0 text-good" /><span className="min-w-0 flex-1 truncate text-muted" title={saved}>{`Saved ${saved.split(/[\\/]/).pop()}`}</span>
            <button className="no-drag font-semibold text-accent hover:underline" onClick={() => api.examShow(saved)}>Show in folder</button>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
