// File tools, pictures group: compress (live size and quality preview), convert, resize many at
// once, take location and phone details out. Canvas only, on this PC.
import { useEffect, useRef, useState } from 'react';
import { ImageDown, Repeat2, Scaling, MapPinOff, MapPin, Smartphone, ShieldCheck, Loader2 } from 'lucide-react';
import { useTray, useJob, ToolLayout, FileRow, Label, Seg, Go, Dots, bytesOf, zipResult } from './kit.jsx';
import { open as openImage, encode, TYPES, extOf } from './kit/image.js';
import { inspect, strip } from './kit/meta.mjs';
import { bytes, saving, baseName, withExt } from './kit/util.mjs';

export function ImageTool(props) {
  const T = { 'img-compress': Compress, 'img-convert': Convert, 'img-resize': Resize, 'img-strip': Strip }[props.tool];
  return <T {...props} />;
}

/** Runs fn(item) → { name, data } over every picture; one file, or a ZIP when there are many. */
async function each(items, fn, step, zipName) {
  const files = [];
  let before = 0;
  for (let i = 0; i < items.length; i++) {
    step(items.length > 1 ? `Picture ${i + 1} of ${items.length}…` : 'Working…');
    files.push(await fn(items[i]));
    before += items[i].size;
  }
  const after = files.reduce((s, f) => s + f.data.length, 0);
  if (files.length === 1) return { ...files[0], before };
  return zipResult(files, zipName, { before, note: `${files.length} pictures in a ZIP · ${saving(before, after)} in all` });
}

const dataUrl = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });

/** Re-saves one picture with these settings. */
async function resave(file, o) {
  const bmp = await openImage(file);
  try { return await encode(bmp, o); } finally { bmp.close?.(); }
}
const keepType = (it) => (/png/.test(it.file.type) || /\.png$/i.test(it.name) ? 'image/png' : /webp/.test(it.file.type) ? 'image/webp' : 'image/jpeg');
const SIDES = [['0', 'Original'], ['2560', '2560'], ['1920', '1920'], ['1280', '1280']];

// ---------- compress (with the live preview) ----------
function Compress({ toast, phone, onGo }) {
  const tray = useTray('img-compress', { accept: ['image'], toast });
  const job = useJob(toast);
  const [type, setType] = useState('image/jpeg');
  const [q, setQ] = useState(70);
  const [side, setSide] = useState('1920');
  const [cur, setCur] = useState(null);
  const [pv, setPv] = useState(null); // { before, after: url, size, w, h, busy }
  const [split, setSplit] = useState(50);
  const it = tray.items.find((x) => x.id === cur) || tray.items[0];
  useEffect(() => { job.setOut(null); }, [type, q, side, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const o = { type, quality: q / 100, maxW: Number(side), maxH: Number(side) };
  // The preview: the chosen picture saved with these settings, a moment after the last change.
  useEffect(() => {
    if (!it) { setPv(null); return undefined; }
    let stop = false;
    setPv((p) => (p && p.id === it.id ? { ...p, busy: true } : { id: it.id, busy: true }));
    const t = setTimeout(async () => {
      try {
        const r = await resave(it.file, o);
        if (stop) return;
        setPv({ id: it.id, after: await dataUrl(r.blob), size: r.data.length, w: r.w, h: r.h, busy: false });
      } catch (e) { if (!stop) { toast(e.message, 'error'); setPv(null); } }
    }, 220);
    return () => { stop = true; clearTimeout(t); };
  }, [it?.id, type, q, side]); // eslint-disable-line react-hooks/exhaustive-deps
  // The original for the compare view (blob: links don't load in the app's page, so data URLs).
  const [before, setBefore] = useState(null);
  useEffect(() => {
    setBefore(null);
    if (!it) return undefined;
    let stop = false;
    resave(it.file, { type: 'image/jpeg', quality: 0.95, maxW: 2000, maxH: 2000 }).then((r) => dataUrl(r.blob)).then((u) => !stop && setBefore(u)).catch(() => {});
    return () => { stop = true; };
  }, [it?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = () => job.run((step) => each(tray.items, async (x) => {
    const r = await resave(x.file, o);
    return { name: `${baseName(x.name)} (small).${extOf(type)}`, data: r.data };
  }, step, 'Photos (small).zip'));
  return (
    <ToolLayout tray={tray} accept={['image']} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop photos" dropHint="Move the slider and watch the size change before you save."
      list={tray.items.length > 0 && (
        <>
          {pv?.after && pv.id === it?.id && before && (
            <div className="kit-compare relative overflow-hidden rounded-2xl" style={{ '--s': `${split}%` }}>
              <img src={before} alt="Before" className="block max-h-[420px] w-full object-contain" />
              <img src={pv.after} alt="After" className="kit-after absolute inset-0 h-full w-full object-contain" />
              <span className="kit-split pointer-events-none absolute inset-y-0" />
              <input type="range" min={0} max={100} value={split} onChange={(e) => setSplit(Number(e.target.value))} aria-label="Compare before and after" className="kit-split-range absolute inset-0 h-full w-full cursor-ew-resize opacity-0" />
              <span className="kit-tag absolute left-3 top-3">{`Before · ${bytes(it.size)}`}</span>
              <span className="kit-tag absolute right-3 top-3">{pv.busy ? 'After · …' : `After · ${bytes(pv.size)}`}</span>
            </div>
          )}
          {!(pv?.after && pv.id === it?.id && before) && <div className="grid h-[260px] place-items-center"><Loader2 className="h-5 w-5 animate-spin text-muted" /></div>}
          <div className="mt-2 space-y-1">
            {tray.items.map((x, i) => (
              <div key={x.id} onClick={() => setCur(x.id)} className={`kit-pick cursor-default rounded-2xl ${x.id === it?.id ? 'on' : ''}`}>
                <FileRow it={x} i={i} count={tray.items.length} onRemove={tray.remove} note={x.id === it?.id && pv?.size && !pv.busy ? `${bytes(pv.size)} after · ${saving(x.size, pv.size)}` : null} />
              </div>
            ))}
          </div>
        </>
      )}
      side={(
        <>
          {pv?.size != null && it && (
            <div>
              <Label>This photo</Label>
              <div className="flex items-baseline gap-2">
                <span className="text-[22px] font-semibold tabular-nums tracking-tight">{bytes(pv.size)}</span>
                <span className={`text-[13px] font-semibold ${pv.size < it.size ? 'text-good' : 'text-warn'}`}>{saving(it.size, pv.size)}</span>
              </div>
              <Dots className="block text-[12px] text-muted" parts={[`was ${bytes(it.size)}`, `${pv.w} × ${pv.h}`]} />
            </div>
          )}
          <div>
            <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-muted"><span>Quality</span><span className="tabular-nums text-fg">{q}</span></div>
            <input type="range" min={30} max={95} value={q} onChange={(e) => setQ(Number(e.target.value))} className="kit-range w-full" aria-label="Quality" />
            <div className="mt-1 flex justify-between text-[11px] text-faint"><span>Smaller file</span><span>Sharper</span></div>
          </div>
          <div><Label>Longest side (pixels)</Label><Seg value={side} onChange={setSide} options={SIDES} /></div>
          <div><Label>Save as</Label><Seg value={type} onChange={setType} options={[['image/jpeg', 'JPG'], ['image/webp', 'WebP']]} /></div>
          <Go busy={job.busy} disabled={!tray.items.length} onClick={go} Icon={ImageDown}>{tray.items.length > 1 ? `Compress ${tray.items.length} photos` : 'Compress photo'}</Go>
        </>
      )} />
  );
}

// ---------- convert ----------
function Convert({ toast, phone, onGo }) {
  const tray = useTray('img-convert', { accept: ['image'], toast });
  const job = useJob(toast);
  const [to, setTo] = useState('jpg');
  const [q, setQ] = useState(90);
  useEffect(() => { job.setOut(null); }, [to, q, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = () => job.run((step) => each(tray.items, async (x) => {
    const r = await resave(x.file, { type: TYPES[to], quality: q / 100 });
    return { name: withExt(x.name, to), data: r.data };
  }, step, `Photos (${to.toUpperCase()}).zip`));
  return (
    <ToolLayout tray={tray} accept={['image']} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop photos" dropHint="PNG, JPG, WebP, GIF or BMP in. Pick what comes out."
      side={(
        <>
          <div>
            <Label>Change to</Label>
            <Seg value={to} onChange={setTo} options={[['jpg', 'JPG'], ['png', 'PNG'], ['webp', 'WebP']]} />
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              {{ jpg: 'Opens everywhere. Best for photos. See-through parts turn white.', png: 'No quality lost, keeps see-through parts. Bigger files.', webp: 'Small and sharp. Opens in browsers and newer apps.' }[to]}
            </p>
          </div>
          {to !== 'png' && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-muted"><span>Quality</span><span className="tabular-nums text-fg">{q}</span></div>
              <input type="range" min={40} max={100} value={q} onChange={(e) => setQ(Number(e.target.value))} className="kit-range w-full" aria-label="Quality" />
            </div>
          )}
          <Go busy={job.busy} disabled={!tray.items.length} onClick={go} Icon={Repeat2}>{`Convert to ${to.toUpperCase()}`}</Go>
        </>
      )} />
  );
}

// ---------- resize ----------
function Resize({ toast, phone, onGo }) {
  const tray = useTray('img-resize', { accept: ['image'], toast });
  const job = useJob(toast);
  const [by, setBy] = useState('side');
  const [side, setSide] = useState(1280);
  const [pct, setPct] = useState(50);
  useEffect(() => { job.setOut(null); }, [by, side, pct, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = () => job.run((step) => each(tray.items, async (x) => {
    const bmp = await openImage(x.file);
    try {
      const o = by === 'side' ? { maxW: side, maxH: side } : { w: Math.max(1, Math.round(bmp.width * pct / 100)), h: Math.max(1, Math.round(bmp.height * pct / 100)) };
      const type = keepType(x);
      const r = await encode(bmp, { ...o, type, quality: 0.88 });
      return { name: `${baseName(x.name)} (${r.w}x${r.h}).${extOf(type)}`, data: r.data };
    } finally { bmp.close?.(); }
  }, step, 'Photos (resized).zip'));
  return (
    <ToolLayout tray={tray} accept={['image']} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop photos" dropHint="Resize many at once. They come back together in a ZIP."
      side={(
        <>
          <div><Label>Resize by</Label><Seg value={by} onChange={setBy} options={[['side', 'Longest side'], ['pct', 'Percent']]} /></div>
          {by === 'side' ? (
            <div>
              <Label>Longest side (pixels)</Label>
              <div className="grid grid-cols-4 gap-1.5">
                {[3840, 1920, 1280, 800].map((v) => (
                  <button key={v} onClick={() => setSide(v)} className={`no-drag kit-chipbtn h-8 rounded-lg text-[12.5px] font-semibold tabular-nums ${side === v ? 'on' : ''}`}>{v}</button>
                ))}
              </div>
              <input type="number" min={16} max={10000} value={side} onChange={(e) => setSide(Math.max(16, Number(e.target.value) || 16))} className="kit-input mt-2 tabular-nums" aria-label="Longest side in pixels" />
              <p className="mt-1.5 text-[12px] text-muted">Smaller photos stay as they are, never stretched.</p>
            </div>
          ) : (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium text-muted"><span>Size</span><span className="tabular-nums text-fg">{`${pct}%`}</span></div>
              <input type="range" min={5} max={100} step={5} value={pct} onChange={(e) => setPct(Number(e.target.value))} className="kit-range w-full" aria-label="Percent" />
            </div>
          )}
          <Go busy={job.busy} disabled={!tray.items.length} onClick={go} Icon={Scaling}>{tray.items.length > 1 ? `Resize ${tray.items.length} photos` : 'Resize photo'}</Go>
        </>
      )} />
  );
}

// ---------- remove location ----------
function Strip({ toast, phone, onGo }) {
  const tray = useTray('img-strip', { accept: ['image'], toast });
  const job = useJob(toast);
  const [info, setInfo] = useState({}); // id → inspect()
  const seen = useRef(new Set());
  useEffect(() => {
    job.setOut(null);
    for (const x of tray.items) {
      if (seen.current.has(x.id)) continue;
      seen.current.add(x.id);
      bytesOf(x.file).then((b) => setInfo((m) => ({ ...m, [x.id]: inspect(b) }))).catch(() => {});
    }
  }, [tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const withGps = tray.items.filter((x) => info[x.id]?.gps).length;
  const go = () => job.run((step) => each(tray.items, async (x) => {
    const b = await bytesOf(x.file);
    const r = strip(b);
    if (!r.turned && !r.unsupported) return { name: x.name, data: r.data };
    // Turned by a tag, or a kind we can't cut: save it again upright, with nothing hidden in it.
    const type = keepType(x) === 'image/png' ? 'image/png' : 'image/jpeg';
    const e = await resave(x.file, { type, quality: 0.93 });
    return { name: withExt(x.name, extOf(type)), data: e.data };
  }, step, 'Photos (no location).zip').then((r) => {
    const n = tray.items.filter((x) => info[x.id]?.gps).length;
    return { ...r, before: undefined, note: [r.note && r.note.split(' · ')[0], n ? `location taken out of ${n === 1 ? '1 photo' : `${n} photos`}` : 'hidden details taken out'].filter(Boolean).join(' · ') };
  }));
  return (
    <ToolLayout tray={tray} accept={['image']} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop photos" dropHint="Phone photos can carry where they were taken. Take it out before you share."
      list={tray.items.length > 0 && (
        <div className="space-y-1">
          {tray.items.map((x, i) => {
            const m = info[x.id];
            const badge = !m ? null : m.gps ? <span className="kit-badge bad"><MapPin className="h-3 w-3" /> Location inside</span>
              : m.camera || m.date ? <span className="kit-badge warn"><Smartphone className="h-3 w-3" /> Phone details</span>
                : <span className="kit-badge good"><ShieldCheck className="h-3 w-3" /> Nothing hidden</span>;
            return <FileRow key={x.id} it={x} i={i} count={tray.items.length} onRemove={tray.remove} extra={badge}
              note={m && [m.camera, m.date].filter(Boolean).join(' · ')} />;
          })}
        </div>
      )}
      side={(
        <>
          <div>
            <Label>Found</Label>
            <div className="text-[22px] font-semibold tabular-nums tracking-tight">{withGps === 1 ? '1 with location' : `${withGps} with location`}</div>
            <div className="text-[12.5px] text-muted">The picture stays exactly the same. Only the hidden details go: place, phone, date.</div>
          </div>
          <Go busy={job.busy} disabled={!tray.items.length} onClick={go} Icon={MapPinOff}>Remove hidden details</Go>
        </>
      )} />
  );
}
