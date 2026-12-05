// File tools, everyday group: make / open a ZIP, QR codes (text, Wi-Fi, UPI), unit converter, word counter.
import { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import { FolderArchive, FolderOpen, Download, Lock, Folder, File as FileIcon, ArrowLeftRight, Copy, Check, Loader2, Eraser } from 'lucide-react';
import { api } from './lib.js';
import { Button } from './components.jsx';
import { useTray, useJob, ToolLayout, Card, Label, Seg, Go, Result, Dots, bytesOf, clean } from './kit.jsx';
import { makeZip, readZip, safePath } from './kit/zip.mjs';
import { bytes, wifiQr, upiQr, UNITS, convert, niceNumber, countText, baseName } from './kit/util.mjs';

// ---------- make a ZIP ----------
export function ZipTool({ toast, phone, onGo }) {
  const tray = useTray('zip', { toast });
  const job = useJob(toast);
  const [name, setName] = useState('');
  useEffect(() => { job.setOut(null); }, [tray.items]); // eslint-disable-line react-hooks/exhaustive-deps
  const auto = tray.items.length === 1 ? baseName(tray.items[0].name) : 'Files';
  const total = tray.items.reduce((s, x) => s + x.size, 0);
  const go = () => job.run(async (step) => {
    const files = [];
    for (const x of tray.items) files.push({ name: x.name, data: await bytesOf(x.file), date: new Date(x.file.lastModified || Date.now()) });
    const data = await makeZip(files, { onProgress: (d, n) => step(`Packing ${d} of ${n}…`) });
    return { name: `${(name.trim() || auto).replace(/[\\/:*?"<>|]/g, '_')}.zip`, data, before: total, note: tray.items.length === 1 ? '1 file' : `${tray.items.length} files` };
  });
  return (
    <ToolLayout tray={tray} job={job} phone={phone} toast={toast} onGo={onGo}
      dropTitle="Drop files to pack" dropHint="Any kind. Photos and videos are already packed, so they don’t shrink much."
      side={(
        <>
          <div>
            <Label>Name</Label>
            <div className="relative"><input value={name} onChange={(e) => setName(e.target.value)} placeholder={auto} className="kit-input pr-12" /><span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[12.5px] text-faint">.zip</span></div>
          </div>
          <div className="text-[12.5px] text-muted">{tray.items.length ? <Dots parts={[tray.items.length === 1 ? '1 file' : `${tray.items.length} files`, bytes(total)]} /> : 'No files yet'}</div>
          <Go busy={job.busy} disabled={!tray.items.length} onClick={go} Icon={FolderArchive}>Make ZIP</Go>
        </>
      )} />
  );
}

// ---------- open a ZIP ----------
export function UnzipTool({ toast, phone, onGo }) {
  const tray = useTray('unzip', { accept: ['zip'], multiple: false, toast });
  const [list, setList] = useState(null);
  const [busy, setBusy] = useState('');
  const job = useJob(toast);
  const it = tray.items[0];
  useEffect(() => {
    setList(null); job.setOut(null);
    if (!it) return;
    bytesOf(it.file).then((b) => setList(readZip(b))).catch((e) => { toast(clean(e), 'error'); tray.clear(); });
  }, [it?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const files = (list || []).filter((e) => !e.dir);
  const total = files.reduce((s, e) => s + e.size, 0);
  const all = async () => {
    setBusy('all');
    try {
      const out = [];
      for (const e of files) { if (!e.locked) out.push({ name: safePath(e.name), data: await e.read() }); }
      const r = await api.kitSaveAll(out, baseName(it.name));
      if (r) { toast(`${r.count === 1 ? '1 file' : `${r.count} files`} saved`); api.kitShow(r.dir); }
    } catch (e) { toast(clean(e), 'error'); } finally { setBusy(''); }
  };
  const one = (e) => job.run(async () => ({ name: e.name.split('/').pop(), data: await e.read() }));
  return (
    <>
      <ToolLayout tray={tray} accept={['zip']} multiple={false} job={{ busy: false }} phone={phone} toast={toast} onGo={onGo}
        dropTitle="Drop a ZIP" dropHint="See what’s inside, then take out one file or all of them."
        list={list && (
          <>
            <div className="flex items-center gap-3 px-2 pb-1 pt-1">
              <div className="min-w-0 flex-1 truncate text-[13.5px] font-medium">{it.name}</div>
              <Dots className="text-[12px] text-muted" parts={[files.length === 1 ? '1 file' : `${files.length} files`, `${bytes(total)} unpacked`]} />
            </div>
            <div className="max-h-[460px] space-y-0.5 overflow-y-auto">
              {list.filter((e) => !e.dir).map((e) => (
                <div key={e.name} className="kit-zrow group flex items-center gap-3 rounded-xl px-2 py-1.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[var(--line)] text-muted">{e.locked ? <Lock className="h-4 w-4" /> : <FileIcon className="h-4 w-4" />}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-medium">{e.name.split('/').pop()}</div>
                    {e.name.includes('/') && <div className="flex items-center gap-1 truncate text-[11.5px] text-faint"><Folder className="h-3 w-3" />{e.name.split('/').slice(0, -1).join(' / ')}</div>}
                  </div>
                  <span className="text-[12px] tabular-nums text-muted">{bytes(e.size)}</span>
                  {!e.locked && <Button variant="ghost" className="opacity-0 group-hover:opacity-100" onClick={() => one(e)}>Take out</Button>}
                </div>
              ))}
            </div>
          </>
        )}
        side={(
          <>
            <div>
              <Label>Inside</Label>
              <div className="text-[22px] font-semibold tabular-nums tracking-tight">{files.length === 1 ? '1 file' : `${files.length} files`}</div>
              {list && files.some((e) => e.locked) && <div className="text-[12.5px] text-warn">Some files are locked with a password and are skipped.</div>}
            </div>
            <Go busy={busy === 'all'} disabled={!files.length} onClick={all} Icon={FolderOpen}>Take out all</Go>
            <p className="text-[12px] text-muted">You pick a folder. Folders inside the ZIP are kept.</p>
          </>
        )} />
      {job.busy && <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted"><Loader2 className="h-3.5 w-3.5 animate-spin" />Taking out…</div>}
      <Result out={job.out} phone={phone} toast={toast} onConnect={() => onGo('nearby')} />
    </>
  );
}

// ---------- QR code ----------
/** The PNG inside a data URL (fetch() can't read data: links in the app's page). */
const pngBytes = (u) => Uint8Array.from(atob(u.slice(u.indexOf(',') + 1)), (c) => c.charCodeAt(0));
const field = 'kit-input';
export function QrTool({ toast, phone, onGo }) {
  const [kind, setKind] = useState('text');
  const [text, setText] = useState('');
  const [wifi, setWifi] = useState({ ssid: '', password: '', security: 'WPA', hidden: false });
  const [upi, setUpi] = useState({ pa: '', pn: '', amount: '', note: '' });
  const [img, setImg] = useState(null);
  const [out, setOut] = useState(null);
  const [copied, setCopied] = useState(false);
  const payload = useMemo(() => {
    try {
      if (kind === 'text') return { text: text.trim() };
      if (kind === 'wifi') return { text: wifi.ssid.trim() ? wifiQr(wifi) : '' };
      return { text: upi.pa.trim() ? upiQr(upi) : '' };
    } catch (e) { return { text: '', error: e.message }; }
  }, [kind, text, wifi, upi]);
  useEffect(() => {
    setOut(null);
    if (!payload.text) { setImg(null); return; }
    QRCode.toDataURL(payload.text, { errorCorrectionLevel: 'M', margin: 2, width: 720, color: { dark: '#111827', light: '#ffffff' } })
      .then(setImg).catch(() => setImg(null));
  }, [payload.text]);
  const label = kind === 'wifi' ? wifi.ssid.trim() : kind === 'upi' ? (upi.pn.trim() || upi.pa.trim()) : 'QR code';
  const fileOf = () => ({ name: `${(kind === 'text' ? 'QR code' : `QR ${label}`).replace(/[\\/:*?"<>|@]/g, '_')}.png`, data: pngBytes(img) });
  const copy = async () => {
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': new Blob([pngBytes(img)], { type: 'image/png' }) })]); setCopied(true); setTimeout(() => setCopied(false), 1400); }
    catch { toast('Could not copy the picture', 'error'); }
  };
  const W = (k) => (e) => setWifi((w) => ({ ...w, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const U = (k) => (e) => setUpi((u) => ({ ...u, [k]: e.target.value }));
  return (
    <>
      <div className="grid items-start gap-4 @3xl:[grid-template-columns:minmax(0,1fr)_320px]">
        <Card className="space-y-4">
          <Seg value={kind} onChange={setKind} options={[['text', 'Text or link'], ['wifi', 'Wi-Fi'], ['upi', 'UPI payment']]} />
          {kind === 'text' && (
            <div><Label>Text or link</Label><textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="https://… or any text" className={`${field} !h-auto resize-none py-2.5`} /></div>
          )}
          {kind === 'wifi' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>Wi-Fi name</Label><input value={wifi.ssid} onChange={W('ssid')} placeholder="Home WiFi" className={field} /></div>
              <div><Label>Password</Label><input value={wifi.password} onChange={W('password')} placeholder="Leave empty if open" className={field} /></div>
              <div><Label>Security</Label><Seg value={wifi.security} onChange={(v) => setWifi((w) => ({ ...w, security: v }))} options={[['WPA', 'WPA / WPA2'], ['WEP', 'WEP'], ['nopass', 'Open']]} /></div>
              <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" checked={wifi.hidden} onChange={W('hidden')} className="kit-check" /> Hidden network</label>
              <p className="text-[12px] text-muted sm:col-span-2">Guests point their camera at it and join. Print it and stick it near the router.</p>
            </div>
          )}
          {kind === 'upi' && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div><Label>UPI ID</Label><input value={upi.pa} onChange={U('pa')} placeholder="name@okbank" className={field} /></div>
              <div><Label>Name shown</Label><input value={upi.pn} onChange={U('pn')} placeholder="Sharma General Store" className={field} /></div>
              <div><Label>Amount (₹, optional)</Label><input value={upi.amount} onChange={U('amount')} inputMode="decimal" placeholder="Any amount" className={`${field} tabular-nums`} /></div>
              <div><Label>Note (optional)</Label><input value={upi.note} onChange={U('note')} placeholder="Milk, December" className={field} /></div>
              <p className="text-[12px] text-muted sm:col-span-2">Any UPI app can scan it and pay you. Made on this PC: no account, no fees.</p>
            </div>
          )}
          {payload.error && <p className="text-[12.5px] font-medium text-bad">{payload.error}</p>}
        </Card>
        <Card className="@3xl:sticky @3xl:top-0">
          <div className="kit-qr mx-auto grid aspect-square w-full max-w-[260px] place-items-center overflow-hidden rounded-2xl bg-white">
            {img ? <img src={img} alt="QR code" className="h-full w-full" /> : <span className="px-6 text-center text-[12.5px] text-[#6b7280]">The QR code shows here as you type</span>}
          </div>
          {img && kind !== 'text' && <div className="mt-2 truncate text-center text-[13px] font-semibold">{label}</div>}
          <div className="mt-3 grid grid-cols-2 gap-2">
            <Button variant="primary" disabled={!img} onClick={() => setOut(fileOf())}><Download className="h-4 w-4" /> Get PNG</Button>
            <Button variant="soft" disabled={!img} onClick={copy}>{copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}</Button>
          </div>
        </Card>
      </div>
      <Result out={out} phone={phone} toast={toast} onConnect={() => onGo('nearby')} />
    </>
  );
}

// ---------- units ----------
const GROUP_NAMES = { length: 'Length', weight: 'Weight', area: 'Area / land', volume: 'Volume', temperature: 'Temperature', speed: 'Speed', data: 'Data' };
const FIRST = { length: ['ft', 'm'], weight: ['kg', 'lb'], area: ['gaj²', 'ft²'], volume: ['L', 'ml'], temperature: ['°C', '°F'], speed: ['km/h', 'mph'], data: ['GB', 'MB'] };
export function UnitsTool() {
  const [group, setGroup] = useState('length');
  const [from, setFrom] = useState('ft');
  const [to, setTo] = useState('m');
  const [value, setValue] = useState('1');
  const pickGroup = (g) => { setGroup(g); setFrom(FIRST[g][0]); setTo(FIRST[g][1]); };
  const units = Object.keys(UNITS[group].units);
  const result = value.trim() === '' ? NaN : convert(value, from, to, group);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5">
        {Object.keys(UNITS).map((g) => <button key={g} onClick={() => pickGroup(g)} className={`no-drag kit-chipbtn h-9 rounded-xl px-3.5 text-[13px] font-semibold ${group === g ? 'on' : ''}`}>{GROUP_NAMES[g]}</button>)}
      </div>
      <Card>
        <div className="grid items-end gap-3 [grid-template-columns:1fr_auto_1fr]">
          <div>
            <Label>From</Label>
            <div className="kit-unit flex overflow-hidden rounded-2xl">
              <input value={value} onChange={(e) => setValue(e.target.value)} inputMode="decimal" aria-label="Value" className="min-w-0 flex-1 bg-transparent px-4 text-[24px] font-semibold tabular-nums outline-none" />
              <select value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From unit" className="kit-sel">{units.map((u) => <option key={u}>{u}</option>)}</select>
            </div>
          </div>
          <button aria-label="Swap" onClick={() => { setFrom(to); setTo(from); if (Number.isFinite(result)) setValue(String(Number(result.toPrecision(10)))); }} className="no-drag mb-3 grid h-10 w-10 place-items-center rounded-full border border-line text-muted hover:text-fg"><ArrowLeftRight className="h-4 w-4" /></button>
          <div>
            <Label>Into</Label>
            <div className="kit-unit on flex overflow-hidden rounded-2xl">
              <output className="min-w-0 flex-1 truncate px-4 text-[24px] font-semibold leading-[60px] tabular-nums">{niceNumber(result)}</output>
              <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="To unit" className="kit-sel">{units.map((u) => <option key={u}>{u}</option>)}</select>
            </div>
          </div>
        </div>
      </Card>
      <Card>
        <Label>{`${value || 0} ${from} is`}</Label>
        <div className="grid gap-x-6 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
          {units.filter((u) => u !== from).map((u) => (
            <button key={u} onClick={() => setTo(u)} className={`no-drag flex items-baseline gap-1.5 rounded-lg px-2 py-1.5 text-left hover:bg-[var(--line)] ${u === to ? 'text-accent' : ''}`}>
              <span className="truncate text-[14px] font-semibold tabular-nums">{niceNumber(value.trim() === '' ? NaN : convert(value, from, u, group))}</span>
              <span className="shrink-0 text-[12.5px] text-muted">{u}</span>
            </button>
          ))}
        </div>
        {group === 'area' && <p className="mt-2 text-[12px] text-faint">Bigha is different in every state. Here 1 bigha = 2,529 m² (27,225 ft²), as in much of North India.</p>}
      </Card>
    </div>
  );
}

// ---------- word counter ----------
export function CountTool() {
  const [text, setText] = useState(() => { try { return localStorage.getItem('dw.kit.count') || ''; } catch { return ''; } });
  useEffect(() => { try { localStorage.setItem('dw.kit.count', text); } catch {} }, [text]);
  const c = countText(text);
  const mins = c.minutes < 1 ? (c.words ? 'Under a minute' : '0 min') : `${Math.round(c.minutes)} min`;
  const tiles = [['Words', c.words], ['Characters', c.chars], ['Without spaces', c.noSpace], ['Sentences', c.sentences], ['Paragraphs', c.paragraphs], ['Reading time', mins]];
  return (
    <div className="grid items-start gap-4 @3xl:[grid-template-columns:minmax(0,1fr)_300px]">
      <Card className="!p-0">
        <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Type or paste text here. Hindi works too." className="block min-h-[380px] w-full resize-y rounded-[20px] bg-transparent p-5 text-[14.5px] leading-relaxed outline-none" />
        <div className="flex items-center justify-between border-t border-line px-4 py-2 text-[12px] text-muted">
          <span>{`${c.lines === 1 ? '1 line' : `${c.lines} lines`}`}</span>
          <Button variant="ghost" disabled={!text} onClick={() => setText('')}><Eraser className="h-4 w-4" /> Clear</Button>
        </div>
      </Card>
      <div className="grid grid-cols-2 gap-2 @3xl:sticky @3xl:top-0">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded-2xl border border-line bg-raised p-3">
            <div className="text-[22px] font-semibold tabular-nums tracking-tight">{typeof v === 'number' ? niceNumber(v) : v}</div>
            <div className="text-[12px] text-muted">{k}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
