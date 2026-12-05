// File tools, PDF group: merge, pick / split pages, compress, rotate, pictures to PDF. All on this PC.
import { useEffect, useMemo, useState } from 'react';
import { Files, Scissors, FileDown, RotateCw, RotateCcw, FileImage, Check, Undo2 } from 'lucide-react';
import { Button } from './components.jsx';
import { useTray, useJob, ToolLayout, Label, Seg, Go, bytesOf, pagesText, zipResult } from './kit.jsx';
import * as P from './kit/pdf.mjs';
import { open as openImage, encode } from './kit/image.js';
import { parseRanges, chunks, baseName } from './kit/util.mjs';

export function PdfTool(props) {
  const T = { 'pdf-merge': Merge, 'pdf-pages': Pages, 'pdf-compress': Compress, 'pdf-rotate': Rotate, 'img-to-pdf': ImagesToPdf }[props.tool];
  return <T {...props} />;
}

/** A picture ready for a PDF page: PNGs as they are, the rest as an upright JPEG. */
async function pdfImage(file) {
  const bmp = await openImage(file);
  try {
    if (/png$/i.test(file.type) || /\.png$/i.test(file.name)) return { data: await bytesOf(file), type: 'png', w: bmp.width, h: bmp.height };
    const r = await encode(bmp, { type: 'image/jpeg', quality: 0.9, maxW: 3508, maxH: 3508 });
    return { data: r.data, type: 'jpg', w: r.w, h: r.h };
  } finally { bmp.close?.(); }
}

// ---------- merge ----------
function Merge({ toast, phone, onGo }) {
  const tray = useTray('pdf-merge', { accept: ['pdf', 'image'], toast });
  const job = useJob(toast);
  useEffect(() => { job.setOut(null); }, [tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = tray.items.reduce((s, it) => s + (it.kind === 'pdf' ? it.pages || 0 : 1), 0);
  const go = () => job.run(async (step) => {
    const parts = [];
    for (let i = 0; i < tray.items.length; i++) {
      const it = tray.items[i];
      step(`Adding ${i + 1} of ${tray.items.length}: ${it.name}`);
      parts.push(it.kind === 'pdf' ? await bytesOf(it.file) : await P.imagesToPdf([await pdfImage(it.file)]));
    }
    step('Putting it together…');
    const data = await P.merge(parts);
    return { name: `${baseName(tray.items[0].name)} (merged).pdf`, data, note: pagesText(await P.pageCount(data)) };
  });
  return (
    <ToolLayout tray={tray} accept={['pdf', 'image']} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop PDFs and pictures" dropHint="They are joined in the order you see. Use the arrows to change it."
      side={(
        <>
          <div>
            <Label>In the new PDF</Label>
            <div className="text-[22px] font-semibold tabular-nums tracking-tight">{pagesText(total)}</div>
            <div className="text-[12.5px] text-muted">{tray.items.length === 1 ? 'From 1 file' : `From ${tray.items.length} files`}</div>
          </div>
          <Go busy={job.busy} disabled={tray.items.length < 2} onClick={go} Icon={Files}>Merge into one PDF</Go>
          {tray.items.length === 1 && <p className="text-[12px] text-muted">Add one more file to merge.</p>}
        </>
      )} />
  );
}

// ---------- page grid (pick and rotate) ----------
/** One PDF in the tray, read and drawn as page thumbnails. */
function usePdfPages(tray, toast) {
  const it = tray.items[0];
  const [doc, setDoc] = useState(null); // { bytes, count, thumbs: [] }
  useEffect(() => {
    setDoc(null);
    if (!it) return undefined;
    let stop = false, pdf = null;
    (async () => {
      try {
        const bytes = await bytesOf(it.file);
        const { openPdf, pageThumb } = await import('./kit/render.js');
        pdf = await openPdf(bytes);
        if (stop) return;
        setDoc({ bytes, count: pdf.numPages, thumbs: [] });
        for (let i = 0; i < Math.min(pdf.numPages, 400) && !stop; i++) {
          const t = await pageThumb(pdf, i, 150);
          if (!stop) setDoc((d) => d && { ...d, thumbs: Object.assign([...d.thumbs], { [i]: t }) });
        }
      } catch (e) { if (!stop) { toast(e.message, 'error'); tray.clear(); } }
      finally { pdf?.destroy(); }
    })();
    return () => { stop = true; };
  }, [it?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return doc;
}

function PageGrid({ doc, children }) {
  return (
    <div className="grid gap-3 p-2 [grid-template-columns:repeat(auto-fill,minmax(112px,1fr))]">
      {Array.from({ length: doc.count }, (_, i) => children(i, doc.thumbs[i]))}
    </div>
  );
}
function PageCard({ i, thumb, on, onClick, turn = 0, badge }) {
  return (
    <button onClick={onClick} aria-pressed={on} aria-label={`Page ${i + 1}`} className={`no-drag kit-page group relative flex flex-col items-center gap-1.5 rounded-2xl p-2 ${on ? 'on' : ''}`}>
      <span className="grid aspect-[3/4] w-full place-items-center overflow-hidden">
        {thumb ? <img src={thumb} alt="" className="max-h-full max-w-full rounded-md shadow-[0_1px_4px_rgba(0,0,0,.18)] transition-transform duration-200" style={{ transform: `rotate(${turn}deg)` }} />
          : <span className="h-[80%] w-[70%] animate-pulse rounded-md bg-[var(--line)]" />}
      </span>
      <span className="text-[11.5px] font-medium tabular-nums text-muted">{i + 1}</span>
      {badge}
    </button>
  );
}

/** [0,1,2,4] → "1-3, 5" */
function rangesText(sel) {
  const s = [...sel].sort((a, b) => a - b), out = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j > i ? `${s[i] + 1}-${s[j] + 1}` : `${s[i] + 1}`);
    i = j;
  }
  return out.join(', ');
}

// ---------- pick or split ----------
function Pages({ toast, phone, onGo }) {
  const tray = useTray('pdf-pages', { accept: ['pdf'], multiple: false, toast });
  const doc = usePdfPages(tray, toast);
  const job = useJob(toast);
  const [mode, setMode] = useState('keep');
  const [sel, setSel] = useState(new Set());
  const [text, setText] = useState('');
  const [every, setEvery] = useState(2);
  useEffect(() => { setSel(new Set()); setText(''); }, [doc?.count, tray.items[0]?.id]);
  useEffect(() => { job.setOut(null); }, [sel, mode, every, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (i) => setSel((cur) => { const s = new Set(cur); s.has(i) ? s.delete(i) : s.add(i); return s; });
  useEffect(() => { if (document.activeElement?.dataset?.ranges == null) setText(rangesText(sel)); }, [sel]);
  const typed = (v) => {
    setText(v);
    try { setSel(new Set(parseRanges(v, doc.count))); } catch { /* still typing */ }
  };
  const name = baseName(tray.items[0]?.name);
  const go = () => job.run(async (step) => {
    if (mode === 'keep') {
      const pages = [...sel].sort((a, b) => a - b);
      return { name: `${name} (pages ${rangesText(sel)}).pdf`, data: await P.pick(doc.bytes, pages), note: pagesText(pages.length) };
    }
    const groups = chunks(doc.count, mode === 'each' ? 1 : Math.max(1, every));
    const files = [];
    for (let k = 0; k < groups.length; k++) {
      step(`Making ${k + 1} of ${groups.length}…`);
      const g = groups[k];
      files.push({ name: `${name} ${g.length > 1 ? `p${g[0] + 1}-${g[g.length - 1] + 1}` : `p${g[0] + 1}`}.pdf`, data: await P.pick(doc.bytes, g) });
    }
    return zipResult(files, `${name} (split).zip`);
  });
  const parts = doc ? (mode === 'each' ? doc.count : Math.ceil(doc.count / Math.max(1, every))) : 0;
  return (
    <ToolLayout tray={tray} accept={['pdf']} multiple={false} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop a PDF" dropHint="See every page, then keep the ones you want or split it."
      list={doc && (
        <>
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{tray.items[0].name}<span className="ml-2 text-[12px] font-normal text-muted">{pagesText(doc.count)}</span></div>
            {mode === 'keep' && (
              <>
                <Button variant="ghost" onClick={() => { const s = new Set(Array.from({ length: doc.count }, (_, i) => i)); setSel(s); setText(rangesText(s)); }}>Select all</Button>
                <Button variant="ghost" onClick={() => { setSel(new Set()); setText(''); }}>Clear</Button>
              </>
            )}
          </div>
          <PageGrid doc={doc}>
            {(i, t) => {
              const g = mode === 'keep' ? null : Math.floor(i / (mode === 'each' ? 1 : Math.max(1, every)));
              return <PageCard key={i} i={i} thumb={t} on={mode === 'keep' && sel.has(i)} onClick={() => mode === 'keep' && toggle(i)}
                badge={mode === 'keep' ? (sel.has(i) && <span className="kit-tick absolute right-2.5 top-2.5 grid h-5 w-5 place-items-center rounded-full"><Check className="h-3 w-3" /></span>)
                  : <span className="kit-part absolute left-2.5 top-2.5 rounded-md px-1.5 text-[10.5px] font-bold tabular-nums" style={{ '--n': g % 6 }}>{`File ${g + 1}`}</span>} />;
            }}
          </PageGrid>
        </>
      )}
      side={(
        <>
          <div>
            <Label>What to make</Label>
            <Seg value={mode} onChange={setMode} options={[['keep', 'Keep pages'], ['each', 'Every page'], ['every', 'Every N']]} />
          </div>
          {mode === 'keep' && (
            <div>
              <Label>Pages to keep</Label>
              <input value={text} onChange={(e) => typed(e.target.value)} data-ranges="" placeholder="e.g. 1-3, 5, 8-" className="kit-input" disabled={!doc} />
              <p className="mt-1.5 text-[12px] text-muted">Tap pages, or type numbers. They come out in page order.</p>
            </div>
          )}
          {mode === 'every' && (
            <div>
              <Label>Pages in each file</Label>
              <input type="number" min={1} max={doc?.count || 999} value={every} onChange={(e) => setEvery(Math.max(1, Number(e.target.value) || 1))} className="kit-input tabular-nums" />
            </div>
          )}
          {mode !== 'keep' && doc && <p className="text-[12.5px] text-muted">{`${parts} PDFs, saved together in a ZIP.`}</p>}
          <Go busy={job.busy} disabled={!doc || (mode === 'keep' && !sel.size)} onClick={go} Icon={Scissors}>
            {mode === 'keep' ? (sel.size ? `Make PDF of ${pagesText(sel.size)}` : 'Pick some pages') : 'Split the PDF'}
          </Go>
        </>
      )} />
  );
}

// ---------- rotate ----------
function Rotate({ toast, phone, onGo }) {
  const tray = useTray('pdf-rotate', { accept: ['pdf'], multiple: false, toast });
  const doc = usePdfPages(tray, toast);
  const job = useJob(toast);
  const [turns, setTurns] = useState({}); // page → 90 | 180 | 270
  useEffect(() => { setTurns({}); }, [doc?.count, tray.items[0]?.id]);
  useEffect(() => { job.setOut(null); }, [turns, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const turnOne = (i, d = 90) => setTurns((t) => ({ ...t, [i]: (((t[i] || 0) + d) % 360 + 360) % 360 }));
  const turnAll = (d) => setTurns((t) => Object.fromEntries(Array.from({ length: doc.count }, (_, i) => [i, (((t[i] || 0) + d) % 360 + 360) % 360])));
  const changed = Object.values(turns).filter(Boolean).length;
  const go = () => job.run(async () => {
    let data = doc.bytes;
    for (const a of [90, 180, 270]) {
      const pages = Object.entries(turns).filter(([, v]) => v === a).map(([k]) => Number(k));
      if (pages.length) data = await P.rotate(data, a, pages);
    }
    return { name: `${baseName(tray.items[0].name)} (rotated).pdf`, data, note: changed === 1 ? '1 page turned' : `${changed} pages turned` };
  });
  return (
    <ToolLayout tray={tray} accept={['pdf']} multiple={false} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop a PDF" dropHint="Tap a page to turn it. Sideways scans come out upright."
      list={doc && (
        <>
          <div className="flex items-center gap-1 px-2 pt-1">
            <div className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{tray.items[0].name}<span className="ml-2 text-[12px] font-normal text-muted">{pagesText(doc.count)}</span></div>
            <Button variant="ghost" onClick={() => turnAll(-90)}><RotateCcw className="h-4 w-4" /> All left</Button>
            <Button variant="ghost" onClick={() => turnAll(90)}><RotateCw className="h-4 w-4" /> All right</Button>
            {changed > 0 && <Button variant="ghost" onClick={() => setTurns({})}><Undo2 className="h-4 w-4" /> Reset</Button>}
          </div>
          <PageGrid doc={doc}>
            {(i, t) => <PageCard key={i} i={i} thumb={t} turn={turns[i] || 0} on={!!turns[i]} onClick={() => turnOne(i)}
              badge={<span className="kit-turn absolute right-2.5 top-2.5 grid h-6 w-6 place-items-center rounded-full opacity-0 group-hover:opacity-100"><RotateCw className="h-3.5 w-3.5" /></span>} />}
          </PageGrid>
        </>
      )}
      side={(
        <>
          <div>
            <Label>Turned</Label>
            <div className="text-[22px] font-semibold tabular-nums tracking-tight">{changed === 1 ? '1 page' : `${changed} pages`}</div>
            <div className="text-[12.5px] text-muted">Each tap turns a page a quarter to the right.</div>
          </div>
          <Go busy={job.busy} disabled={!doc || !changed} onClick={go} Icon={RotateCw}>Save turned PDF</Go>
        </>
      )} />
  );
}

// ---------- compress ----------
const STRONG = { clear: { dpi: 150, quality: 0.74 }, small: { dpi: 110, quality: 0.6 } };
function Compress({ toast, phone, onGo }) {
  const tray = useTray('pdf-compress', { accept: ['pdf'], multiple: false, toast });
  const job = useJob(toast);
  const [mode, setMode] = useState('strong');
  const [level, setLevel] = useState('clear');
  useEffect(() => { job.setOut(null); }, [mode, level, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const it = tray.items[0];
  const go = () => job.run(async (step) => {
    const bytes = await bytesOf(it.file);
    let data;
    if (mode === 'light') data = await P.tidy(bytes);
    else {
      const { pagesAsJpeg } = await import('./kit/render.js');
      const pics = await pagesAsJpeg(bytes, { ...STRONG[level], onPage: (d, n) => step(`Page ${d} of ${n}…`) });
      step('Putting it together…');
      data = await P.imagesToPdf(pics);
    }
    const name = `${baseName(it.name)} (small).pdf`;
    if (data.length >= bytes.length) return { name, data: bytes, before: bytes.length, note: 'Already as small as it gets: kept as it was' };
    return { name, data, before: bytes.length };
  });
  return (
    <ToolLayout tray={tray} accept={['pdf']} multiple={false} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop a PDF" dropHint="For email and form uploads that ask for a smaller file."
      side={(
        <>
          <div>
            <Label>How small</Label>
            <Seg value={mode} onChange={setMode} options={[['strong', 'Smaller'], ['light', 'Keep text']]} />
            <p className="mt-2 text-[12px] leading-relaxed text-muted">
              {mode === 'strong' ? 'Best for scans and photos. Pages are saved again as pictures, so text can’t be selected afterwards.' : 'Keeps text sharp and selectable. Saves a little, not a lot.'}
            </p>
          </div>
          {mode === 'strong' && (
            <div>
              <Label>Quality</Label>
              <Seg value={level} onChange={setLevel} options={[['clear', 'Sharp'], ['small', 'Smallest']]} />
            </div>
          )}
          <Go busy={job.busy} disabled={!it} onClick={go} Icon={FileDown}>Compress PDF</Go>
        </>
      )} />
  );
}

// ---------- pictures to PDF ----------
function ImagesToPdf({ toast, phone, onGo }) {
  const tray = useTray('img-to-pdf', { accept: ['image'], toast });
  const job = useJob(toast);
  const [paper, setPaper] = useState('A4');
  const [margin, setMargin] = useState('small');
  useEffect(() => { job.setOut(null); }, [paper, margin, tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = () => job.run(async (step) => {
    const pics = [];
    for (let i = 0; i < tray.items.length; i++) { step(`Picture ${i + 1} of ${tray.items.length}…`); pics.push(await pdfImage(tray.items[i].file)); }
    const data = await P.imagesToPdf(pics, { paper, margin: { none: 0, small: 14, normal: 36 }[margin] });
    return { name: `${baseName(tray.items[0].name)}.pdf`, data, note: pagesText(pics.length) };
  });
  const shown = useMemo(() => tray.items.slice(0, 3), [tray.items]);
  return (
    <ToolLayout tray={tray} accept={['image']} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop photos or scans" dropHint="Each picture becomes a page, in this order."
      side={(
        <>
          <div>
            <Label>Page size</Label>
            <Seg value={paper} onChange={setPaper} options={[['A4', 'A4'], ['Letter', 'Letter'], ['fit', 'Same as photo']]} />
          </div>
          {paper !== 'fit' && (
            <div>
              <Label>White border</Label>
              <Seg value={margin} onChange={setMargin} options={[['none', 'None'], ['small', 'Small'], ['normal', 'Normal']]} />
            </div>
          )}
          {shown.length > 0 && paper !== 'fit' && (
            <div className="flex gap-2">
              {shown.map((it) => (
                <span key={it.id} className="kit-sheet grid aspect-[1/1.414] flex-1 place-items-center bg-white" style={{ padding: { none: 0, small: 4, normal: 9 }[margin] }}>
                  {it.thumb && <img src={it.thumb} alt="" className="max-h-full max-w-full" />}
                </span>
              ))}
            </div>
          )}
          <Go busy={job.busy} disabled={!tray.items.length} onClick={go} Icon={FileImage}>{tray.items.length > 1 ? `Make a ${tray.items.length}-page PDF` : 'Make PDF'}</Go>
        </>
      )} />
  );
}
