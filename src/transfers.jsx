// Transfers: everything sent and received, and the files that arrived on this PC with a
// built-in viewer (photos, videos with subtitles, music, PDFs, text and code).
import { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  ArrowUpRight, ArrowDownLeft, Trash2, Search, Image as ImageIcon, Film, Music, FileText, FileCode, File as FileIcon,
  FolderOpen, ExternalLink, Play, Inbox, ShieldCheck, LayoutGrid, List,
} from 'lucide-react';
import { api, fmtSize, timeAgo } from './lib.js';
import { TransferRow, Button } from './components.jsx';
import { fileUrl, kindOf, openViewer } from './viewer.js';

const KINDS = {
  image: { Icon: ImageIcon, hue: 205, label: 'Photos' },
  video: { Icon: Film, hue: 330, label: 'Videos' },
  audio: { Icon: Music, hue: 160, label: 'Music' },
  pdf: { Icon: FileText, hue: 8, label: 'PDF' },
  text: { Icon: FileCode, hue: 255, label: 'Text & code' },
  other: { Icon: FileIcon, hue: 30, label: 'Other' },
};
const FILTERS = [['all', 'All'], ['image', 'Photos'], ['video', 'Videos'], ['audio', 'Music'], ['doc', 'Documents'], ['other', 'Other']];
const inFilter = (k, f) => f === 'all' || k === f || (f === 'doc' && (k === 'pdf' || k === 'text'));
const PAGE = 60;

export function viewerOpts() {
  return {
    saveLabel: 'Show in folder',
    onDownload: (it) => api.showInFolder(it.path),
    note: (it) => `From ${it.from || 'a device'} · ${fmtSize(it.size)} · ${timeAgo(it.at)}`,
  };
}

// Open one received file: in the viewer when it can show it (with its neighbours, so
// arrows / swipe move through the list), otherwise in the PC's own app.
export function viewReceived(list, file) {
  const viewable = list.filter((f) => kindOf(f.name) !== 'other');
  const i = viewable.findIndex((f) => f.path === file.path);
  if (i < 0) { api.openPath(file.path); return; }
  const items = viewable.map((f) => ({ ...f, url: f.url || fileUrl(f.path) }));
  // In a window of its own, so it doesn't cover DropWave.
  if (api.viewerOpen) api.viewerOpen({ items, index: i }); else openViewer(items, i, viewerOpts());
}

export function useReceived(history) {
  const [files, setFiles] = useState(null);
  // Re-read when a transfer finishes (history changes); the list is checked against the disk.
  const key = history.filter((t) => t.direction === 'in' && t.status === 'completed').map((t) => t.id).join(',');
  useEffect(() => {
    let dead = false;
    api.receivedList?.().then((l) => { if (!dead) setFiles(l); }).catch(() => !dead && setFiles([]));
    return () => { dead = true; };
  }, [key]);
  return files;
}

export function TransfersView({ activeList, history, onClear, onSend }) {
  const [tab, setTab] = useState('files');
  const files = useReceived(history);
  const sent = history.filter((t) => t.direction === 'out' && t.status === 'completed').reduce((a, t) => a + t.total, 0);
  const recv = history.filter((t) => t.direction === 'in' && t.status === 'completed').reduce((a, t) => a + t.total, 0);
  const verified = history.filter((t) => t.status === 'completed' && t.verified).length;

  const onView = (t) => {
    if (!files) return;
    const top = (t.savedTo || []).map((p) => p.toLowerCase());
    const mine = files.filter((f) => f.tid === t.id || top.some((p) => f.path.toLowerCase().startsWith(p)));
    if (mine.length) viewReceived(files, mine[0]); else api.showInFolder(t.savedTo[0]);
  };

  return (
    <div className="h-full overflow-auto p-7">
      <div className="flex items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[26px] font-semibold tracking-tight">Transfers</h1>
          <p className="mt-1 text-[13px] text-muted">Everything you've sent and received, and the files that came in</p>
        </div>
        <div className="flex gap-2">
          <Button variant="soft" onClick={() => api.openSaveDir()}><FolderOpen className="h-4 w-4" /> Open folder</Button>
          {onSend && <Button variant="primary" onClick={onSend}><ArrowUpRight className="h-4 w-4" /> Send files</Button>}
        </div>
      </div>

      <div className="mt-6 grid grid-cols-3 gap-4">
        <Stat Icon={ArrowUpRight} label="Sent" value={fmtSize(sent)} color="var(--accent)" />
        <Stat Icon={ArrowDownLeft} label="Received" value={fmtSize(recv)} color="var(--accent-2)" />
        <Stat Icon={ShieldCheck} label="Checked with SHA-256" value={String(verified)} sub={verified === 1 ? 'transfer' : 'transfers'} color="var(--good)" />
      </div>

      {activeList.length > 0 && (
        <section className="mt-7">
          <div className="mb-2.5 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-wider text-faint">
            <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" /><span className="relative inline-flex h-2 w-2 rounded-full bg-accent" /></span>
            In progress · {activeList.length}
          </div>
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {activeList.map((t) => <TransferRow key={t.id} t={t} />)}
            </AnimatePresence>
          </div>
        </section>
      )}

      <div className="mt-7 flex items-center justify-between gap-3">
        <Seg value={tab} onChange={setTab} id="xfer-tab" items={[['files', `Received files${files?.length ? ` · ${files.length}` : ''}`], ['history', 'History']]} />
        {tab === 'history' && history.length > 0 && <Button variant="danger" onClick={onClear}><Trash2 className="h-4 w-4" /> Clear history</Button>}
      </div>

      {tab === 'files'
        ? <ReceivedFiles files={files} />
        : <History history={history} onView={onView} />}
    </div>
  );
}

function History({ history, onView }) {
  const [filter, setFilter] = useState('all');
  const list = history.filter((t) => filter === 'all' || t.direction === filter);
  return (
    <div className="mt-4">
      <Seg value={filter} onChange={setFilter} id="hist-filter" small items={[['all', 'All'], ['out', 'Sent'], ['in', 'Received']]} />
      <div className="mt-3 space-y-2.5">
        <AnimatePresence initial={false}>
          {list.map((t) => <TransferRow key={t.id} t={t} onView={onView} />)}
        </AnimatePresence>
        {list.length === 0 && <Empty title="Nothing here yet" sub="Files you send and receive will show up here." />}
      </div>
    </div>
  );
}

function ReceivedFiles({ files }) {
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [layout, setLayout] = useState(() => localStorage.getItem('dw-recv-layout') || 'grid');
  const [shown, setShown] = useState(PAGE);
  const withKind = useMemo(() => (files || []).map((f) => ({ ...f, kind: kindOf(f.name) })), [files]);
  const counts = useMemo(() => {
    const c = {};
    for (const f of withKind) for (const [id] of FILTERS) if (inFilter(f.kind, id)) c[id] = (c[id] || 0) + 1;
    return c;
  }, [withKind]);
  const needle = q.trim().toLowerCase();
  const list = withKind.filter((f) => inFilter(f.kind, filter) && (!needle || f.rel.toLowerCase().includes(needle) || f.from.toLowerCase().includes(needle)));
  useEffect(() => setShown(PAGE), [filter, needle]);
  const setL = (l) => { setLayout(l); localStorage.setItem('dw-recv-layout', l); };

  if (files === null) return <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">{Array.from({ length: 8 }, (_, i) => <div key={i} className="aspect-[4/3.6] animate-pulse rounded-2xl bg-[var(--line)]" />)}</div>;
  if (!files.length) return <Empty title="No received files yet" sub="Files sent to this PC from phones and other PCs show up here, ready to open." />;

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.filter(([id]) => id === 'all' || counts[id]).map(([id, l]) => (
            <button key={id} onClick={() => setFilter(id)}
              className={`h-8 rounded-full border px-3 text-[12.5px] font-medium transition ${filter === id ? 'border-transparent bg-fg text-bg' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}>
              {l} <span className={`tabular ${filter === id ? 'opacity-70' : 'text-faint'}`}>{counts[id] || 0}</span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-2">
          <label className="flex h-8 w-56 items-center gap-2 rounded-xl border border-line bg-raised/60 px-3 text-[12.5px] focus-within:border-accent">
            <Search className="h-3.5 w-3.5 shrink-0 text-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or device" className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint" />
          </label>
          <div className="flex rounded-xl border border-line p-0.5">
            {[['grid', LayoutGrid], ['list', List]].map(([id, I]) => (
              <button key={id} onClick={() => setL(id)} title={id === 'grid' ? 'Grid' : 'List'} className={`grid h-7 w-7 place-items-center rounded-lg ${layout === id ? 'bg-raised text-fg shadow-sm' : 'text-faint hover:text-fg'}`}><I className="h-3.5 w-3.5" /></button>
            ))}
          </div>
        </div>
      </div>

      {list.length === 0 ? <Empty title="No matches" sub="Try another filter or search." /> : layout === 'grid' ? (
        <div className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
          {list.slice(0, shown).map((f) => <Tile key={f.path} f={f} onOpen={() => viewReceived(list, f)} />)}
        </div>
      ) : (
        <div className="mt-4 overflow-hidden rounded-2xl border border-line">
          {list.slice(0, shown).map((f, i) => <RowItem key={f.path} f={f} first={i === 0} onOpen={() => viewReceived(list, f)} />)}
        </div>
      )}
      {list.length > shown && (
        <div className="mt-4 text-center"><Button variant="soft" onClick={() => setShown((n) => n + PAGE)}>Show more · {list.length - shown} left</Button></div>
      )}
    </div>
  );
}

function Thumb({ f, className = '' }) {
  const [bad, setBad] = useState(false);
  const k = KINDS[f.kind] || KINDS.other;
  if (f.kind === 'image' && !bad) {
    return <img src={fileUrl(f.path)} alt="" loading="lazy" decoding="async" onError={() => setBad(true)} className={`h-full w-full object-cover ${className}`} />;
  }
  if (f.kind === 'video' && !bad) {
    return <video src={`${fileUrl(f.path)}#t=1`} preload="metadata" muted playsInline onError={() => setBad(true)} className={`h-full w-full object-cover ${className}`} />;
  }
  const ext = (/\.([a-z0-9]{1,5})$/i.exec(f.name)?.[1] || '').toUpperCase();
  return (
    <div className={`grid h-full w-full place-items-center ${className}`} style={{ background: `linear-gradient(150deg, hsl(${k.hue} 70% 60% / .16), hsl(${k.hue + 30} 70% 50% / .06))` }}>
      <div className="flex flex-col items-center gap-1.5">
        <k.Icon className="h-8 w-8" style={{ color: `hsl(${k.hue} 65% 55%)` }} strokeWidth={1.6} />
        {ext && <span className="rounded-md px-1.5 text-[10.5px] font-bold tracking-wider" style={{ color: `hsl(${k.hue} 60% 50%)`, background: `hsl(${k.hue} 70% 60% / .14)` }}>{ext}</span>}
      </div>
    </div>
  );
}

function Tile({ f, onOpen }) {
  const media = f.kind === 'video';
  return (
    <div className="group relative overflow-hidden rounded-2xl border border-line bg-raised/70 transition hover:-translate-y-0.5 hover:border-line-strong hover:shadow-lg">
      <button onClick={onOpen} className="block w-full text-left" title={f.rel}>
        <div className="relative aspect-[4/3] overflow-hidden bg-[var(--line)]">
          <Thumb f={f} className="transition duration-300 group-hover:scale-[1.03]" />
          {media && (
            <span className="absolute inset-0 grid place-items-center">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-black/45 text-white backdrop-blur-sm transition group-hover:scale-110"><Play className="ml-0.5 h-4 w-4 fill-current" /></span>
            </span>
          )}
        </div>
        <div className="px-3 pb-2.5 pt-2">
          <div className="truncate text-[12.5px] font-medium">{f.name}</div>
          <div className="mt-0.5 truncate text-[11.5px] text-faint">{fmtSize(f.size)} · {f.from || timeAgo(f.at)}</div>
        </div>
      </button>
      <div className="absolute right-2 top-2 flex gap-1 opacity-0 transition group-hover:opacity-100">
        <TileBtn title="Open with the PC's app" onClick={() => api.openPath(f.path)}><ExternalLink className="h-3.5 w-3.5" /></TileBtn>
        <TileBtn title="Show in folder" onClick={() => api.showInFolder(f.path)}><FolderOpen className="h-3.5 w-3.5" /></TileBtn>
      </div>
    </div>
  );
}

function TileBtn({ children, ...rest }) {
  return <button {...rest} className="grid h-7 w-7 place-items-center rounded-lg bg-black/50 text-white backdrop-blur-md transition hover:bg-black/70">{children}</button>;
}

function RowItem({ f, first, onOpen }) {
  return (
    <div className={`group flex items-center gap-3 bg-raised/50 px-3 py-2 transition hover:bg-raised ${first ? '' : 'border-t border-line'}`}>
      <button onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[var(--line)]"><Thumb f={f} /></div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium" title={f.rel}>{f.rel}</div>
          <div className="truncate text-[11.5px] text-faint">{f.from ? `from ${f.from} · ` : ''}{timeAgo(f.at)}</div>
        </div>
      </button>
      <span className="w-20 shrink-0 text-right text-[12px] tabular text-faint">{fmtSize(f.size)}</span>
      <div className="flex shrink-0 gap-1 opacity-0 transition group-hover:opacity-100">
        <button onClick={() => api.openPath(f.path)} title="Open with the PC's app" className="grid h-8 w-8 place-items-center rounded-lg text-faint hover:bg-[var(--line)] hover:text-fg"><ExternalLink className="h-4 w-4" /></button>
        <button onClick={() => api.showInFolder(f.path)} title="Show in folder" className="grid h-8 w-8 place-items-center rounded-lg text-faint hover:bg-[var(--line)] hover:text-fg"><FolderOpen className="h-4 w-4" /></button>
      </div>
    </div>
  );
}

function Seg({ value, onChange, items, id, small = false }) {
  return (
    <div className="inline-flex rounded-xl border border-line bg-bg-2/60 p-1">
      {items.map(([k, l]) => (
        <button key={k} onClick={() => onChange(k)} className={`relative rounded-lg px-4 font-medium ${small ? 'h-7 text-[12px]' : 'h-8 text-[12.5px]'} ${value === k ? 'text-fg' : 'text-muted hover:text-fg'}`}>
          {value === k && <motion.span layoutId={id} className="absolute inset-0 rounded-lg bg-raised shadow-sm" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
          <span className="relative">{l}</span>
        </button>
      ))}
    </div>
  );
}

function Empty({ title, sub }) {
  return (
    <div className="grid place-items-center py-16 text-center">
      <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--line)]"><Inbox className="h-6 w-6 text-faint" /></div>
      <div className="mt-3 text-[13.5px] font-medium">{title}</div>
      <div className="mt-1 max-w-[320px] text-[12.5px] text-faint">{sub}</div>
    </div>
  );
}

function Stat({ Icon, label, value, sub, color }) {
  return (
    <div className="relative overflow-hidden rounded-2xl border border-line bg-raised/70 p-5">
      <div className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full blur-2xl" style={{ background: color, opacity: 0.18 }} />
      <div className="flex items-center gap-2 text-[12.5px] font-medium text-muted"><Icon className="h-4 w-4" style={{ color }} /> {label}</div>
      <div className="mt-2 font-display text-[28px] font-semibold tracking-tight tabular">{value}{sub && <span className="ml-1.5 text-[13px] font-medium text-faint">{sub}</span>}</div>
    </div>
  );
}
