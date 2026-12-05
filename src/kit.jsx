// File tools: PDF, pictures and everyday helpers that run on this PC, offline, nothing uploaded.
// This file is the page (a rail of tools, one open at a time), the pieces every tool shares (a
// file tray, a drop area, the result card with Save / Send to phone) and Home's "Drop anything" box.
// The tools themselves: kit-pdf.jsx, kit-image.jsx, kit-util.jsx. Logic: src/kit/*.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ShieldCheck, Star, X, Upload, Loader2, Check, FolderOpen, Send, Download, ArrowUp, ArrowDown, FileText, FileArchive, File as FileIcon,
  Film, Music, Image as ImageIcon, Sparkles, Clock, ClipboardPaste, Trash2,
} from 'lucide-react';
import { api } from './lib.js';
import { Button } from './components.jsx';
import { KIT_GROUPS, KIT_TOOLS, kitTool, DROP_ACTIONS } from './kit/tools.js';
import * as S from './kit/store.js';
import { kindOf, suggest, bytes, saving } from './kit/util.mjs';
import { thumb as imgThumb } from './kit/image.js';
import { PdfTool } from './kit-pdf.jsx';
import { ImageTool } from './kit-image.jsx';
import { ZipTool, UnzipTool, QrTool, UnitsTool, CountTool } from './kit-util.jsx';

export const clean = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const ls = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
const hueOf = (t) => KIT_GROUPS.find((g) => g.id === t.group)?.hue || '#6366f1';
export const useFavourites = () => useSyncExternalStore(S.subscribe, () => JSON.stringify(S.favourites()));
const useRecent = () => JSON.parse(useSyncExternalStore(S.subscribe, () => JSON.stringify(S.recent())));

/** Opens the File tools page on one tool (from Home, the palette, the drop box). */
export function openKit(onGo, id) { ls.set('dw.kit.tool', id); window.dispatchEvent(new CustomEvent('dw-kit-tool', { detail: id })); onGo('kit'); }

// ---------- the page ----------
export function KitView({ toast, phone, onGo }) {
  const [tool, setTool] = useState(() => (kitTool(ls.get('dw.kit.tool', '')) ? ls.get('dw.kit.tool', '') : 'pdf-merge'));
  const fav = JSON.parse(useFavourites());
  useEffect(() => {
    const f = (e) => setTool(e.detail);
    window.addEventListener('dw-kit-tool', f);
    return () => window.removeEventListener('dw-kit-tool', f);
  }, []);
  const pick = (id) => { setTool(id); ls.set('dw.kit.tool', id); };
  const t = kitTool(tool);
  const ctx = { toast, phone, onGo };
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[1180px] px-7 pb-10 pt-7">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-[22px] font-semibold tracking-tight">File tools</h1>
            <p className="mt-0.5 text-[13px] text-muted">PDFs, photos, ZIPs and QR codes. Everything runs on this PC: nothing is uploaded.</p>
          </div>
          <span className="flex items-center gap-1.5 text-[12px] text-muted"><ShieldCheck className="h-3.5 w-3.5 text-good" /> Works offline, no ads</span>
        </div>
        <div className="mt-6 grid items-start gap-5 [grid-template-columns:228px_minmax(0,1fr)]">
          <nav className="kit-rail sticky top-0 rounded-[20px] border border-line bg-raised p-2">
            {KIT_GROUPS.map((g) => (
              <div key={g.id} className="mb-1">
                <div className="flex items-center gap-2 px-2.5 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[.08em] text-faint">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: g.hue }} />{g.name}
                </div>
                {KIT_TOOLS.filter((x) => x.group === g.id).map((x) => (
                  <button key={x.id} data-tool={x.id} onClick={() => pick(x.id)} style={{ "--h": g.hue }}
                    className={`no-drag kit-item group flex w-full items-center gap-2.5 rounded-xl px-2 py-1.5 text-left text-[13px] ${tool === x.id ? 'on' : ''}`}>
                    <span className="kit-ic grid h-7 w-7 shrink-0 place-items-center rounded-lg"><x.Icon className="h-[15px] w-[15px]" /></span>
                    <span className="min-w-0 flex-1 truncate font-medium">{x.name}</span>
                    {fav.includes(x.id) && <Star className="h-3 w-3 shrink-0 fill-current text-warn" />}
                  </button>
                ))}
              </div>
            ))}
          </nav>
          <AnimatePresence mode="wait">
            <motion.section key={tool} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.14 }} className="@container min-w-0">
              <div className="mb-4 flex items-center gap-3">
                <span className="kit-big grid h-12 w-12 shrink-0 place-items-center rounded-2xl" style={{ '--h': hueOf(t) }}><t.Icon className="h-[22px] w-[22px]" /></span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[18px] font-semibold tracking-tight">{t.name}</h2>
                  <p className="text-[12.5px] text-muted">{t.sub}</p>
                </div>
                <FavButton id={t.id} />
              </div>
              {t.group === 'pdf' ? <PdfTool key={tool} tool={tool} {...ctx} />
                : t.group === 'img' ? <ImageTool key={tool} tool={tool} {...ctx} />
                  : tool === 'zip' ? <ZipTool {...ctx} />
                    : tool === 'unzip' ? <UnzipTool {...ctx} />
                      : tool === 'qr' ? <QrTool {...ctx} />
                        : tool === 'units' ? <UnitsTool {...ctx} />
                          : <CountTool {...ctx} />}
            </motion.section>
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

export function FavButton({ id, small }) {
  const on = JSON.parse(useFavourites()).includes(id);
  return (
    <button onClick={(e) => { e.stopPropagation(); S.toggleFavourite(id); }} aria-pressed={on} title={on ? 'Remove from favourites' : 'Add to favourites on Home'}
      className={`no-drag flex shrink-0 items-center gap-1.5 rounded-xl border px-2.5 text-[12px] font-medium transition ${small ? 'h-7' : 'h-9'} ${on ? 'border-[color-mix(in_srgb,var(--warn)_45%,transparent)] bg-[color-mix(in_srgb,var(--warn)_12%,transparent)] text-warn' : 'border-line text-muted hover:text-fg'}`}>
      <Star className={`h-3.5 w-3.5 ${on ? 'fill-current' : ''}`} />{!small && (on ? 'Favourite' : 'Add to Home')}
    </button>
  );
}

// ---------- files in a tool ----------
let nextId = 1;
const KIND_ICON = { pdf: FileText, zip: FileArchive, video: Film, audio: Music, image: ImageIcon, text: FileText, doc: FileText, other: FileIcon };

/**
 * The files a tool works on. accept: kinds it takes (null = all). Picks up files handed over from
 * Home on first use and remembers them in Recent files.
 */
export function useTray(tool, { accept = null, multiple = true, toast } = {}) {
  const [items, setItems] = useState([]);
  const add = useCallback(async (files) => {
    const list = [...files].filter(Boolean);
    const ok = list.filter((f) => !accept || accept.includes(kindOf(f.name, f.type)));
    if (ok.length < list.length) toast?.(`${list.length - ok.length === 1 ? 'One file was' : `${list.length - ok.length} files were`} skipped: this tool doesn’t take ${list.length - ok.length === 1 ? 'that kind' : 'those kinds'}`, 'error');
    if (!ok.length) return;
    const paths = ok.map(pathOf);
    const fresh = ok.map((f, i) => ({ id: nextId++, file: f, name: f.name || 'Pasted', size: f.size, kind: kindOf(f.name, f.type), path: paths[i] || null, thumb: null }));
    setItems((x) => (multiple ? [...x, ...fresh] : fresh.slice(0, 1)));
    for (const it of fresh) thumbOf(it).then((p) => p && setItems((x) => x.map((y) => (y.id === it.id ? { ...y, ...p } : y))));
    remember(fresh);
  }, [accept, multiple, toast]);
  useEffect(() => { const f = S.take(tool); if (f.length) add(f); }, [tool]); // eslint-disable-line react-hooks/exhaustive-deps
  const remove = (id) => setItems((x) => x.filter((y) => y.id !== id));
  const move = (id, d) => setItems((x) => { const i = x.findIndex((y) => y.id === id), j = i + d; if (j < 0 || j >= x.length) return x; const c = x.slice(); [c[i], c[j]] = [c[j], c[i]]; return c; });
  const setThumb = (id, t) => setItems((x) => x.map((y) => (y.id === id ? { ...y, thumb: t } : y)));
  return { items, add, remove, move, clear: () => setItems([]), setThumb };
}

/** A card picture for a file: the photo itself, or a PDF's first page (and its page count). */
async function thumbOf(it) {
  try {
    if (it.kind === 'image') return { thumb: await imgThumb(it.file) };
    if (it.kind === 'pdf') { const { pdfThumb } = await import('./kit/render.js'); const r = await pdfThumb(it.file); return { thumb: r.thumb, pages: r.pages }; }
  } catch { if (it.kind === 'pdf') return { broken: true }; }
  return null;
}

/** Where a dropped or chosen file is on this PC (null for pasted ones). */
const pathOf = (f) => { try { return api.pathsFromFiles?.([f])?.[0] || null; } catch { return null; } };

export const bytesOf = async (file) => new Uint8Array(await file.arrayBuffer());
export const pagesText = (n) => (n === 1 ? '1 page' : `${n} pages`);

/** A tool's work: busy, a progress line, the result (or a plain error in a toast). */
export function useJob(toast) {
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState(null);
  const [step, setStep] = useState('');
  const run = async (fn) => {
    setBusy(true); setOut(null);
    try { setOut(await fn(setStep)); } catch (e) { toast(clean(e), 'error'); } finally { setBusy(false); setStep(''); }
  };
  return { busy, out, setOut, step, run };
}

/** Many results → one ZIP for the Result card. */
export async function zipResult(files, name, extra = {}) {
  const { makeZip } = await import('./kit/zip.mjs');
  return { name, data: await makeZip(files), note: `${files.length} files in a ZIP`, ...extra };
}

/**
 * The usual tool layout: the files on the left (a big drop area when there are none), the settings
 * and the main button on the right, the result under both.
 */
export function ToolLayout({ tray, accept, multiple = true, dropTitle, dropHint, list, side, job, phone, toast, onGo }) {
  const empty = !tray.items.length;
  return (
    <>
      <div className="grid items-start gap-4 @3xl:[grid-template-columns:minmax(0,1fr)_300px]">
        <div className="min-w-0">
          {empty ? <DropArea onFiles={tray.add} accept={accept} multiple={multiple} title={dropTitle} hint={dropHint} />
            : (
              <div className="rounded-[20px] border border-line bg-raised p-2">
                {list || (
                  <div className="space-y-1">
                    {tray.items.map((it, i) => (
                      <FileRow key={it.id} it={it} i={i} count={tray.items.length} onRemove={tray.remove} onMove={multiple ? tray.move : null}
                        note={it.broken ? 'Can’t be opened' : it.pages ? pagesText(it.pages) : null} />
                    ))}
                  </div>
                )}
                {multiple && <div className="mt-2"><DropArea compact onFiles={tray.add} accept={accept} title="Add more" hint="Drop here, or paste with Ctrl+V" /></div>}
                {!multiple && <div className="flex justify-end px-2 pb-1 pt-2"><Button variant="ghost" onClick={tray.clear}><X className="h-4 w-4" /> Pick another file</Button></div>}
              </div>
            )}
        </div>
        <Card className={`space-y-4 @3xl:sticky @3xl:top-0 ${empty ? 'opacity-60' : ''}`}>{side}</Card>
      </div>
      {job.busy && job.step && <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" />{job.step}</div>}
      <Result out={job.out} phone={phone} toast={toast} onConnect={() => onGo('nearby')} />
    </>
  );
}

/** Into Recent files: names, sizes, small thumbnails, and the path when there is one. */
async function remember(items) {
  const rows = [];
  for (const it of items) {
    let t = null;
    if (it.kind === 'image') { try { t = await imgThumb(it.file, 72); } catch {} }
    rows.push({ name: it.name, size: it.size, kind: it.kind, path: it.path, thumb: t });
  }
  S.remember(rows);
}

/** Paste (Ctrl+V) files into whatever is open. */
export function usePaste(onFiles, on = true) {
  useEffect(() => {
    if (!on) return undefined;
    const f = (e) => {
      if (/^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName) || document.activeElement?.isContentEditable) return;
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); onFiles(files); }
    };
    window.addEventListener('paste', f);
    return () => window.removeEventListener('paste', f);
  }, [onFiles, on]);
}

/** The big "drop or choose" area a tool shows before it has files. */
export function DropArea({ onFiles, accept, multiple = true, title, hint, Icon = Upload, compact }) {
  const [over, setOver] = useState(false);
  const input = useRef(null);
  usePaste(onFiles);
  const ext = { pdf: '.pdf', image: 'image/*', zip: '.zip' };
  return (
    <div
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); e.nativeEvent.dwHandled = true; setOver(false); onFiles([...e.dataTransfer.files]); }}
      className={`kit-drop flex items-center rounded-[20px] transition-colors ${over ? 'over' : ''} ${compact ? 'gap-3 px-4 py-3' : 'flex-col justify-center px-6 py-10 text-center'}`}>
      <span className={`kit-drop-i grid shrink-0 place-items-center rounded-2xl ${compact ? 'h-10 w-10' : 'h-14 w-14'}`}><Icon className={compact ? 'h-5 w-5' : 'h-6 w-6'} /></span>
      <div className={compact ? 'min-w-0 flex-1' : 'mt-3'}>
        <div className={`${compact ? 'text-[13px]' : 'text-[15px]'} font-semibold`}>{title || (multiple ? 'Drop files here' : 'Drop a file here')}</div>
        {hint && <div className="mt-0.5 text-[12.5px] text-muted">{hint}</div>}
      </div>
      <Button variant={compact ? 'soft' : 'primary'} className={compact ? '' : 'mt-4 !h-10'} onClick={() => input.current?.click()}>
        <FolderOpen className="h-4 w-4" /> {compact ? 'Add more' : 'Choose files'}
      </Button>
      <input ref={input} type="file" hidden multiple={multiple} accept={accept?.map((k) => ext[k] || '').filter(Boolean).join(',') || undefined}
        onChange={(e) => { onFiles([...e.target.files]); e.target.value = ''; }} />
    </div>
  );
}

/** A file in a tool's list. */
export function FileRow({ it, i, count, onRemove, onMove, extra, note }) {
  const Icon = KIND_ICON[it.kind] || FileIcon;
  return (
    <motion.div layout initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} className="kit-file group flex items-center gap-3 rounded-2xl p-2 pr-3">
      <span className="kit-thumb grid h-12 w-12 shrink-0 place-items-center overflow-hidden rounded-xl">
        {it.thumb ? <img src={it.thumb} alt="" className="h-full w-full object-cover" /> : <Icon className="h-5 w-5" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{it.name}</div>
        <Dots className="block truncate text-[12px] text-muted" parts={[bytes(it.size), note]} />
      </div>
      {extra}
      {onMove && count > 1 && (
        <span className="flex opacity-60 group-hover:opacity-100">
          <button aria-label="Move up" disabled={i === 0} onClick={() => onMove(it.id, -1)} className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg disabled:opacity-30"><ArrowUp className="h-4 w-4" /></button>
          <button aria-label="Move down" disabled={i === count - 1} onClick={() => onMove(it.id, 1)} className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg disabled:opacity-30"><ArrowDown className="h-4 w-4" /></button>
        </span>
      )}
      {onRemove && <button aria-label={`Remove ${it.name}`} onClick={() => onRemove(it.id)} className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg"><X className="h-4 w-4" /></button>}
    </motion.div>
  );
}

/** Short facts joined by dots, each its own text (so translate.js can turn each one into Hindi). */
export function Dots({ parts, className = '' }) {
  const list = parts.filter(Boolean).flatMap((p) => String(p).split(' · '));
  return <span className={className}>{list.map((p, i) => <span key={i}>{i > 0 && <span aria-hidden> · </span>}<span>{p}</span></span>)}</span>;
}

/** A card around a tool's settings. */
export const Card = ({ children, className = '' }) => <div className={`rounded-[20px] border border-line bg-raised p-4 ${className}`}>{children}</div>;
export const Label = ({ children }) => <div className="mb-1.5 text-[12px] font-medium text-muted">{children}</div>;
/** Segmented buttons: options [[value, label]] */
export function Seg({ value, onChange, options, className = '' }) {
  return (
    <div className={`kit-seg flex rounded-xl p-1 ${className}`}>
      {options.map(([v, label]) => (
        <button key={v} onClick={() => onChange(v)} aria-pressed={value === v}
          className={`no-drag h-8 flex-1 whitespace-nowrap rounded-lg px-3 text-[12.5px] font-semibold transition ${value === v ? 'on' : 'text-muted hover:text-fg'}`}>{label}</button>
      ))}
    </div>
  );
}

/**
 * What a tool made: { name, data, before?, note? } (or several: files[] → offered as a ZIP by the tool).
 * Save (Downloads by default), Send to the phone, then Show in folder.
 */
export function Result({ out, phone, toast, onConnect }) {
  const [saved, setSaved] = useState(null);
  const [busy, setBusy] = useState('');
  useEffect(() => { setSaved(null); }, [out]);
  if (!out) return null;
  const save = async () => {
    setBusy('save');
    try { const p = await api.kitSave(out.name, out.data); if (p) { setSaved(p); S.remember([{ name: out.name, size: out.data.length, kind: kindOf(out.name), path: p, thumb: out.thumb || null }]); } }
    catch (e) { toast(clean(e), 'error'); } finally { setBusy(''); }
  };
  const send = async () => {
    if (!phone) { toast('Connect a phone first'); onConnect?.(); return; }
    setBusy('send');
    try { const p = saved || (await api.kitTemp(out.name, out.data)); await api.sendPaths(phone.id, [p]); toast(`Sending to ${phone.name}…`); }
    catch (e) { toast(clean(e), 'error'); } finally { setBusy(''); }
  };
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="kit-result mt-4 flex flex-wrap items-center gap-3 rounded-[20px] p-4">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-white/15 text-white"><Sparkles className="h-5 w-5" /></span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-semibold text-white">{out.name}</div>
        <Dots className="block text-[12.5px] text-white/75" parts={[out.before ? `${bytes(out.before)} → ${bytes(out.data.length)}` : bytes(out.data.length), out.before && saving(out.before, out.data.length), out.note]} />
      </div>
      {saved ? (
        <button onClick={() => api.kitShow(saved)} className="no-drag kit-rbtn flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold"><FolderOpen className="h-4 w-4" /> Show in folder</button>
      ) : (
        <button onClick={save} disabled={!!busy} className="no-drag kit-rbtn solid flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold">
          {busy === 'save' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Save
        </button>
      )}
      <button onClick={send} disabled={!!busy} className="no-drag kit-rbtn flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-semibold">
        {busy === 'send' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} {phone ? `Send to ${phone.name}` : 'Send to phone'}
      </button>
    </motion.div>
  );
}

/** The main button of a tool (with a spinner while it works). */
export function Go({ busy, disabled, onClick, children, Icon = Check }) {
  return (
    <Button variant="primary" className="!h-11 w-full !px-5 !text-[14px]" disabled={busy || disabled} onClick={onClick}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />} {children}
    </Button>
  );
}

// ---------- Home: "Drop anything" ----------
const ACTION_ORDER = (ids) => ids.map((id) => (kitTool(id) ? { id, name: kitTool(id).name, Icon: kitTool(id).Icon, hue: hueOf(kitTool(id)) } : { id, ...DROP_ACTIONS[id], hue: '#10b981' }));

export function DropAnything({ phone, onGo, onConnect, toast }) {
  const [files, setFiles] = useState([]); // [{ file, path, thumb }]
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState('');
  const input = useRef(null);
  const rec = useRecent();
  const add = useCallback(async (list) => {
    list = [...list].filter(Boolean);
    if (!list.length) return;
    const paths = list.map(pathOf);
    const rows = list.map((f, i) => ({ id: nextId++, file: f, name: f.name || 'Pasted', size: f.size, kind: kindOf(f.name, f.type), path: paths[i] || null, thumb: null }));
    setFiles((x) => [...x, ...rows].slice(0, 200));
    for (const r of rows) thumbOf(r).then((p) => p && setFiles((x) => x.map((y) => (y.id === r.id ? { ...y, ...p } : y))));
    remember(rows);
  }, []);
  usePaste(add);
  const actions = useMemo(() => ACTION_ORDER(suggest(files.map((f) => ({ name: f.name, type: f.file.type })))), [files]);

  const run = async (id) => {
    const list = files.map((f) => f.file);
    if (id === 'send') {
      if (!phone) { toast('Connect a phone first'); onConnect(); return; }
      setBusy('send');
      try {
        const paths = [];
        for (const f of files) paths.push(f.path || (await api.kitTemp(f.name, new Uint8Array(await f.file.arrayBuffer()))));
        await api.sendPaths(phone.id, paths);
        toast(`Sending ${paths.length === 1 ? files[0].name : `${paths.length} files`} to ${phone.name}…`);
        setFiles([]);
      } catch (e) { toast(clean(e), 'error'); } finally { setBusy(''); }
      return;
    }
    if (id === 'exam') { S.handTo('exam', list); ls.set('dw.exam.tab', 'photo'); onGo('exam'); return; }
    if (id === 'pdf-sign') {
      if (!files[0].path) { toast('Save the PDF on this PC first, then drop it here'); return; }
      S.handTo('exam-sign', [files[0].path]); ls.set('dw.exam.tab', 'pdf'); onGo('exam'); return;
    }
    S.handTo(id, list);
    openKit(onGo, id);
  };
  const openRecent = async (r) => {
    if (!r.path) { toast('Only the name was kept for that one. Drop it again.'); return; }
    try { const x = await api.kitRead(r.path); add([new File([x.data], x.name)]); } catch (e) { toast(clean(e), 'error'); S.forget(r.key); }
  };

  return (
    <div
      onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.stopPropagation(); setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setOver(false); }}
      onDrop={(e) => { e.preventDefault(); e.stopPropagation(); e.nativeEvent.dwHandled = true; setOver(false); add([...e.dataTransfer.files]); }}
      className={`kit-any relative mt-4 overflow-hidden rounded-[22px] transition-colors ${over ? 'over' : ''}`}>
      <AnimatePresence mode="wait" initial={false}>
        {!files.length ? (
          <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="flex flex-wrap items-center gap-4 p-4">
            <span className="kit-any-i grid h-14 w-14 shrink-0 place-items-center rounded-[18px]"><Upload className="h-6 w-6" /></span>
            <div className="min-w-[220px] flex-1">
              <div className="text-[15px] font-semibold">{over ? 'Let go to see what you can do' : 'Drop anything here'}</div>
              <div className="mt-0.5 text-[12.5px] text-muted">A photo, a PDF, a ZIP… DropWave offers what you can do with it. Or paste with Ctrl+V.</div>
            </div>
            {rec.length > 0 && (
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="mr-1 hidden items-center gap-1 text-[11.5px] font-medium text-faint xl:flex"><Clock className="h-3.5 w-3.5" /> Recent</span>
                {rec.slice(0, 5).map((r) => {
                  const Icon = KIND_ICON[r.kind] || FileIcon;
                  return (
                    <button key={r.key} title={r.name} onClick={() => openRecent(r)} className="no-drag kit-recent grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl">
                      {r.thumb ? <img src={r.thumb} alt={r.name} className="h-full w-full object-cover" /> : <Icon className="h-[18px] w-[18px]" />}
                    </button>
                  );
                })}
              </div>
            )}
            <Button variant="soft" onClick={() => input.current?.click()}><FolderOpen className="h-4 w-4" /> Choose</Button>
            <button title="All file tools" onClick={() => onGo('kit')} data-kit-all="" className="no-drag text-[12.5px] font-semibold text-accent hover:underline">All tools</button>
          </motion.div>
        ) : (
          <motion.div key="files" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="p-4">
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1">
                {files.map((f) => {
                  const Icon = KIND_ICON[f.kind] || FileIcon;
                  return (
                    <span key={f.id} className="kit-chip flex h-11 max-w-[230px] shrink-0 items-center gap-2 rounded-xl pl-1 pr-1.5">
                      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden rounded-lg bg-[var(--line)]">{f.thumb ? <img src={f.thumb} alt="" className="h-full w-full object-cover" /> : <Icon className="h-4 w-4 text-muted" />}</span>
                      <span className="min-w-0"><span className="block truncate text-[12.5px] font-medium">{f.name}</span><span className="block text-[11px] text-faint">{bytes(f.size)}</span></span>
                      <button aria-label={`Remove ${f.name}`} onClick={() => setFiles((x) => x.filter((y) => y.id !== f.id))} className="no-drag grid h-6 w-6 place-items-center rounded-md text-faint hover:bg-[var(--line)] hover:text-fg"><X className="h-3.5 w-3.5" /></button>
                    </span>
                  );
                })}
              </div>
              <button onClick={() => setFiles([])} className="no-drag flex h-9 shrink-0 items-center gap-1.5 rounded-xl px-3 text-[12.5px] font-medium text-muted hover:bg-[var(--line)] hover:text-fg"><Trash2 className="h-3.5 w-3.5" /> Clear</button>
            </div>
            <div className="mt-3 grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(168px,1fr))]">
              {actions.map((a) => (
                <button key={a.id} onClick={() => run(a.id)} disabled={!!busy} style={{ '--h': a.hue }}
                  className={`no-drag kit-act flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-left ${a.id === 'send' ? 'first' : ''}`}>
                  <span className="kit-ic grid h-9 w-9 shrink-0 place-items-center rounded-xl">{busy === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <a.Icon className="h-[17px] w-[17px]" />}</span>
                  <span className="min-w-0 truncate text-[13px] font-semibold">{a.id === 'send' && phone ? `Send to ${phone.name}` : a.name}</span>
                </button>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      <input ref={input} type="file" hidden multiple onChange={(e) => { add([...e.target.files]); e.target.value = ''; }} />
      {over && <div className="pointer-events-none absolute inset-0 grid place-items-center"><span className="hidden"><ClipboardPaste /></span></div>}
    </div>
  );
}
