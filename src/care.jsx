// PC Care: where this PC's memory really goes, who started what, what starts with Windows, services, caches,
// and a way back for every change (electron/care.cjs, native/care).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Search, Ghost, Copy, Moon, Power, Cog, HardDrive, Eraser, Gauge, ChevronDown, X, Leaf, Loader2, ShieldCheck, Folder, File as FileIcon, FolderOpen, Trash2, ChevronRight, Cpu, Undo2, Check, ExternalLink, Wind } from 'lucide-react';
import { api, fmtSize, timeAgo } from './lib.js';
import { Button, Modal } from './components.jsx';
import './care.css';

const err = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const n0 = (n) => Math.round(n).toLocaleString('en-IN');
const WHY = {
  no: 'Nothing was changed: Windows needs your permission for this', gone: 'It isn’t running any more', open: 'It is asking you something first: look at its window', admin: 'It runs as administrator, so only you can close it',
  protected: 'This one keeps your PC safe, so DropWave leaves it alone', missing: 'A part of DropWave is missing. Install it again.', slow: 'It took too long. Try once more.', needed: 'Another service needs it right now', left: 'It started again by itself', used: 'It is in use, or too large for the Recycle Bin',
};
const why = (r) => WHY[r?.error] || 'That didn’t work';

/** The PC's memory as one long bar. What no program shows gets its own part, because that is where trouble hides. */
function Ribbon({ now }) {
  const m = now.mem, parts = [
    ['apps', 'Your apps', m.apps], ['win', 'Windows', m.windows], ['sq', 'Squeezed to save room', m.squeezed], ...(m.graphics ? [['gfx', 'Graphics', m.graphics]] : []), ['core', 'Shared parts and drivers', now.hidden - now.stuck], ...(now.stuck ? [['hid', 'Held by closed programs', now.stuck]] : []), ['free', 'Available', m.avail],
  ];
  return (
    <section className="pc-mem" aria-label="Memory">
      <div className="pc-mem-top">
        <p><b className="tabular">{fmtSize(m.avail)}</b><span>available of <i className="tabular">{fmtSize(m.total)}</i></span></p>
        <dl>
          <div><dt>Processor</dt><dd className="tabular">{Math.round(now.cpu)}%</dd></div>
          {now.gpu != null && <div><dt>Graphics</dt><dd className="tabular">{Math.round(now.gpu)}%</dd></div>}
          <div><dt>Programs running</dt><dd className="tabular">{n0(now.count)}</dd></div>
          <div><dt>Since the last restart</dt><dd>{now.up > 172800 ? <span>{`${Math.floor(now.up / 86400)} days`}</span> : now.up < 7200 ? <span>{`${Math.max(2, Math.round(now.up / 60))} minutes`}</span> : <span>{`${Math.round(now.up / 3600)} hours`}</span>}</dd></div>
        </dl>
      </div>
      <div className="pc-bar">{parts.map(([k, l, v]) => <span key={k} className={`pc-${k}`} style={{ flexGrow: Math.max(v / m.total, 0.004) }} title={l} />)}</div>
      <ul className="pc-key">{parts.map(([k, l, v]) => <li key={k}><i className={`pc-${k}`} /><span>{l}</span><b className="tabular">{fmtSize(v)}</b></li>)}</ul>
    </section>
  );
}

const icons = new Map();
function Icon({ id, name, fallback: F = Cog }) {
  const [src, setSrc] = useState(icons.get(id) || '');
  useEffect(() => { let on = true; if (!icons.has(id)) api.careIcon(id).then((s) => { icons.set(id, s); if (on) setSrc(s); }).catch(() => {}); else setSrc(icons.get(id)); return () => { on = false; }; }, [id]);
  return <span className="pc-ico">{src ? <img src={src} alt="" /> : name ? <b data-no-translate>{name[0].toUpperCase()}</b> : <F />}</span>;
}
function Switch({ on, busy, set, label }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => set(!on)} className={`pc-switch ${on ? 'on' : ''}`}>
      <span>{busy && <Loader2 className="animate-spin" />}</span>
    </button>
  );
}
const Name = ({ children }) => <b data-no-translate>{children}</b>;

// ---- what was found ----
const LOOK = { hot: Cpu, restored: Check, dead: Ghost, search: Search, back: Moon, left: Moon, twice: Copy, full: Gauge, startup: Power, services: Cog, disk: HardDrive, junk: Eraser };
const LABEL = { restart: 'Restart', search: 'Fix it', close: 'Close it', show: 'Show it', startup: 'Choose', services: 'Choose', clean: 'Clean up', space: 'Show it' };
function words(f) {
  const kind = f.kind || f.id;
  if (kind === 'dead') {
    const who = [...new Set(f.who.map((w) => w.by.replace(/\.$/, '')).filter(Boolean))][0];
    return { t: 'Closed programs are still taking up memory', d: <>
      <p><span>{`${n0(f.count)} programs have been closed, but something still holds on to them, so Windows can’t free their memory.`}</span> {who && <span>{`It looks like ${who}.`}</span>}</p>
      <p><span>{`This built up over ${Math.max(2, Math.round(f.up / 3600))} hours.`}</span> <span>Only a restart frees it. Shut down may not, because Windows keeps part of itself for a faster start.</span></p>
      {who && <p>If it fills up again, update that program or tell its makers.</p>}</> };
  }
  if (kind === 'hot') return { t: <><Name>{f.name}</Name> <span>keeps the processor busy</span></>, d: <p><span>{`It has used about ${f.cpu}% of the whole processor for the last half minute.`}</span> {f.part && f.part !== f.name && <span data-no-translate>{f.part}</span>}</p> };
  if (kind === 'restored') return { t: 'The restart worked', d: <p>This much memory is free for your apps again.</p> };
  if (kind === 'search') return { t: 'Windows Search is stuck', d: <p><span>{`${n0(f.count)} copies of its helper are running. One to three is normal.`}</span> <span>DropWave can restart it. Your files aren’t touched.</span></p> };
  if (kind === 'left') return { t: <><Name>{f.name}</Name> <span>was left running</span></>, d: <p>The app that started it is closed. It may start again when that app needs it.</p> };
  if (kind === 'back') return { t: <><Name>{f.name}</Name> <span>is open without a window</span></>, d: <p>It works in the background. Close it if you don’t need it now.</p> };
  if (kind === 'twice') return { t: <><Name>{f.name}</Name> <span>runs the same helpers more than once</span></>, d: <p data-no-translate>{f.parts.map((p) => `${p.name} ×${p.copies}`).join(', ')}</p> };
  if (kind === 'full') return { t: 'Nearly all memory is promised to programs', d: <p>When it runs out, apps start to close or fail. Close the largest ones you don’t need.</p> };
  if (kind === 'startup') return { t: <span>{`${f.count} programs start with Windows`}</span>, d: <p>Turn off the ones you don’t need every day. You can still open them yourself.</p> };
  if (kind === 'services') return { t: <span>{`${f.count} services from other companies always run`}</span>, d: <p data-no-translate>{f.names.join(', ')}</p> };
  if (kind === 'disk') return { t: 'The Windows drive is almost full', d: <p>Windows needs free space there when memory runs short.</p> };
  return { t: 'Files that can go', d: <p>Caches, crash reports and temporary files that nothing has used for days.</p> };
}
function Found({ list, busy, act }) {
  if (!list.length) return <div className="pc-calm"><Check /><b>Nothing is slowing this PC down right now</b><p>DropWave keeps looking while this page is open.</p></div>;
  return (
    <ol className="pc-found">
      {list.map((f) => {
        const I = LOOK[f.kind || f.id] || Gauge, w = words(f);
        return (
          <li key={f.id} data-find={f.id.split(':')[0]}>
            <I aria-hidden="true" />
            <div><h3>{w.t}</h3>{w.d}</div>
            <span className="pc-size"><b className="tabular">{f.kind === 'hot' ? `${f.cpu}%` : f.size > 0 ? fmtSize(f.size) : ''}</b>{f.id === 'dead' && <small>about</small>}{f.id === 'disk' && <small>still free</small>}{f.id === 'full' && <small>limit</small>}</span>
            {LABEL[f.fix] ? <Button variant={['restart', 'search', 'close'].includes(f.fix) ? 'primary' : 'soft'} disabled={!!busy} onClick={() => act(f)}>{busy === f.id && <Loader2 className="h-4 w-4 animate-spin" />}{LABEL[f.fix]}</Button> : <span />}
          </li>
        );
      })}
    </ol>
  );
}

// ---- memory ----
function Memory({ now, open, setOpen, act, gentle, busy }) {
  const [q, setQ] = useState(''), [by, setBy] = useState('m'), top = by === 'm' ? Math.max(...now.apps.map((a) => a.m), 1) : 100;
  const apps = now.apps.filter((a) => !q || `${a.n} ${a.parts.map((p) => p.n).join(' ')}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b[by] - a[by] || b.m - a.m);
  return (
    <>
      <div className="pc-tools">
        <label className="pc-search"><Search /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a program" aria-label="Find a program" /></label>
        <span className="pc-two" role="radiogroup" aria-label="Sort by">{[['m', 'Memory'], ['c', 'Processor'], ['g', 'Graphics']].map(([k, l]) => <button key={k} role="radio" aria-checked={by === k} onClick={() => setBy(k)}>{l}</button>)}</span>
        <Button variant="soft" disabled={!!busy} onClick={() => act('trim')} title="Idle programs give back memory they hold but don’t use. They may take a moment to wake up.">{busy === 'trim' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wind className="h-4 w-4" />}Free idle memory</Button>
      </div>
      <p className="pc-lead">What each app has asked for, with the part Windows moved out of RAM to save room.</p>
      <div className="pc-app pc-heads" aria-hidden="true"><span /><span /><span /><span>Processor</span><span>Graphics</span><span>Memory</span><span /></div>
      <ul className="pc-apps">
        {apps.map((a) => {
          const isOpen = open === a.k, mine = !a.sys && !a.guard && !a.self;
          return (
            <li key={a.k} className={isOpen ? 'open' : ''}>
              <button className="pc-app" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? '' : a.k)}>
                <Icon id={a.k} name={a.k === 'windows' ? '' : a.n} />
                <span className="pc-nm"><b data-no-translate>{a.n}</b><small>{a.guard ? <span>Keeps this PC safe</span> : a.k === 'windows' ? <span>Part of Windows</span> : a.self ? <span>This app</span> : a.sys ? <span>A service</span> : a.orphan ? <span>Its starter is closed</span> : a.w ? <span>Open now</span> : <span>In the background</span>}{gentle[a.k] && <span className="pc-leaf"><Leaf />Gentle</span>}</small></span>
                <span className="pc-meter"><i style={{ transform: `scaleX(${Math.min(1, a[by] / top)})` }} /></span>
                <span className="pc-num tabular">{a.c >= 0.5 ? `${Math.round(a.c)}%` : ''}</span>
                <span className="pc-num tabular">{a.g >= 0.5 ? `${Math.round(a.g)}%` : ''}</span>
                <span className="pc-num pc-big tabular">{fmtSize(a.m)}</span>
                <ChevronDown className="pc-chev" />
              </button>
              {isOpen && (
                <div className="pc-parts">
                  <p>{a.x > 1 ? <span>{`${a.x} programs, all part of it:`}</span> : <span>One program.</span>} <span>{`${fmtSize(a.r)} of it is in RAM now.`}</span> {a.gm > 5e7 && <span>{`Graphics holds ${fmtSize(a.gm)} more.`}</span>}</p>
                  <ul>
                    {a.parts.map((p) => (
                      <li key={p.n}>
                        <span data-no-translate>{p.n}</span>
                        {p.copies > 1 && a.k !== 'windows' ? <em>{`runs ${p.copies} times`}</em> : <em />}
                        <b className="tabular">{fmtSize(p.m)}</b>
                        {mine && a.parts.length > 1 && p.n !== a.n ? <button aria-label={`Close ${p.n}`} title="Close" onClick={() => act('close', a, p)}><X /></button> : <i />}
                      </li>
                    ))}
                  </ul>
                  {mine && <div className="pc-acts">
                    <Button variant="soft" onClick={() => act('close', a)}><X className="h-4 w-4" />Close it</Button>
                    <Button variant="soft" onClick={() => act('gentle', a)} title="Windows gives it less of the processor until you close it or turn this off"><Leaf className="h-4 w-4" />{gentle[a.k] ? 'Back to normal' : 'Run it gently'}</Button>
                  </div>}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

// ---- start-up, services, clean-up, changes ----
const Wait = ({ children }) => <p className="pc-wait"><Loader2 className="animate-spin" />{children}</p>;
function Startup({ data, set, busy }) {
  if (!data) return <Wait>Looking at what starts with Windows</Wait>;
  if (data.store) return <div className="pc-calm"><Power /><b>Windows keeps this list for the Store version</b><p>Open it there and turn off what you don’t need.</p><Button variant="primary" onClick={() => api.careSettings('startup')}><ExternalLink className="h-4 w-4" />Open Windows settings</Button></div>;
  const row = (s) => (
    <li key={s.id}>
      <Icon id={s.id} name={s.title} fallback={Power} />
      <span className="pc-nm"><b data-no-translate>{s.title}</b><small>{s.missing ? <span>The program is gone; this entry does nothing</span> : s.by ? <span data-no-translate>{s.by}</span> : <span>From the Microsoft Store</span>}{s.admin && !s.guard && <span>Windows will ask for permission</span>}</small></span>
      <span className="pc-num pc-big tabular">{s.m ? fmtSize(s.m) : ''}</span>
      {s.guard ? <span className="pc-safe"><ShieldCheck />{s.guard === 1 ? <span>Security</span> : <span>Driver</span>}</span> : <Switch on={s.on} busy={busy === s.id} label={s.title} set={(on) => set(s, on)} />}
    </li>
  );
  return <><p className="pc-lead">Off means it doesn’t open by itself. The app stays installed, and the size is what it uses right now.</p><ul className="pc-list">{data.items.map(row)}</ul></>;
}
const ABOUT = { db: 'A database, for people who write software', mqtt: 'Passes messages between smart home gadgets', remote: 'Lets someone control this PC from far away', printer: 'Help for a printer or this PC’s maker' };
function Services({ data, set, busy }) {
  if (!data) return <Wait>Looking at the services</Wait>;
  return (
    <>
      <p className="pc-lead"><span>Services run even when no app is open.</span> <span>{`${data.security + data.drivers} security and driver services are left out on purpose, and so are Windows’ own.`}</span></p>
      <ul className="pc-list">
        {data.items.map((s) => (
          <li key={s.name}>
            <Icon id={`svc|${s.name}`} />
            <span className="pc-nm"><b data-no-translate>{s.title}</b><small>{s.about ? <span>{ABOUT[s.about]}</span> : <span data-no-translate>{s.by || s.name}</span>}<span>{s.run ? 'Running' : 'Not running'}</span></small></span>
            <span className="pc-num pc-big tabular">{s.m ? fmtSize(s.m) : ''}</span>
            <span className="pc-two" role="radiogroup" aria-label={s.title}>
              {[['auto', 'Always on'], ['manual', 'When needed']].map(([v, l]) => {
                const on = (s.start === 'manual') === (v === 'manual');
                return <button key={v} role="radio" aria-checked={on} disabled={!!busy} onClick={() => !on && set(s, v)}>{busy === s.name && !on ? <Loader2 className="animate-spin" /> : l}</button>;
              })}
            </span>
          </li>
        ))}
      </ul>
    </>
  );
}
const CLEAN = { temp: 'Nothing has touched them for 3 days', dumps: 'Left by apps that crashed', chrome: 'Pictures and pages kept for speed. Passwords, history and sign-ins stay.', edge: 'Pictures and pages kept for speed. Passwords, history and sign-ins stay.', brave: 'Pictures and pages kept for speed. Passwords, history and sign-ins stay.', bin: 'Files you deleted. Emptying it removes them for good.' };
function Clean({ data, pick, setPick, run, busy }) {
  if (!data) return <Wait>Measuring. A few seconds.</Wait>;
  const sum = data.items.filter((j) => pick[j.id] && !j.busy).reduce((s, j) => s + j.size, 0);
  return (
    <>
      {data.disk && <p className="pc-lead">{`${fmtSize(data.disk.free)} free of ${fmtSize(data.disk.total)}`}</p>}
      {!data.items.length ? <div className="pc-calm"><Check /><b>Nothing to clean up</b></div> : (
        <ul className="pc-list pc-clean">
          {data.items.map((j) => (
            <li key={j.id} className={j.busy ? 'off' : ''}>
              <label>
                <input type="checkbox" checked={!!pick[j.id] && !j.busy} disabled={!!j.busy || !!busy} onChange={(e) => setPick({ ...pick, [j.id]: e.target.checked })} />
                <span className="pc-nm"><b>{j.name}</b><small><span>{j.busy ? 'Close the program first' : j.later ? 'For developers. Downloaded again when needed.' : CLEAN[j.id]}</span></small></span>
                <span className="pc-num pc-big tabular">{fmtSize(j.size)}</span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="pc-foot">
        <Button variant="primary" className="big" disabled={!sum || !!busy} onClick={run}>{busy === 'clean' && <Loader2 className="h-4 w-4 animate-spin" />}<span>{sum ? `Clear ${fmtSize(sum)}` : 'Choose what to clear'}</span></Button>
        <button className="pc-link" onClick={() => api.careSettings('storage')}>Windows updates and large files: open Windows storage <ExternalLink /></button>
      </div>
    </>
  );
}
const KIND = { win: 'Part of Windows: leave it', swap: 'Windows’ own memory file. It shrinks after a restart.', app: 'Installed programs', data: 'Data of your apps', again: 'Made again when needed', bin: 'Recycle Bin', mine: '' };
const ago = (t) => { const m = Math.floor((Date.now() - t) / 2629e6); return t > 0 && m >= 2 ? (m >= 24 ? `Not changed for ${Math.floor(m / 12)} years` : `Not changed for ${m} months`) : ''; };
/** Where the space on a drive went: folder by folder, or the largest single files. */
function Space({ scan, ver, askBin, busy, toast, go }) {
  const [drives, setDrives] = useState([]), [parts, setParts] = useState([]), [view, setView] = useState('folders'), [d, setD] = useState(null);
  useEffect(() => { api.careDrives().then(setDrives); }, [ver]);
  useEffect(() => { let on = true; (view === 'folders' ? api.careFolder(parts) : api.careLargest()).then((r) => { if (!on) return; if (r.none && parts.length) setParts([]); setD(r); }); return () => { on = false; }; }, [parts, view, ver, scan === null]);
  const start = (root) => { setParts([]); setD(null); api.careSpace(root).then((r) => { if (!r.ok) toast(why(r), 'error'); else go(); }); };
  if (scan) return <div className="pc-calm"><Loader2 className="animate-spin" /><b className="tabular">{fmtSize(scan.bytes)}</b><p>{`${n0(scan.files)} files counted. A full drive takes a minute or two.`}</p><Button variant="soft" onClick={() => api.careSpaceStop().then(() => go(true))}>Stop</Button></div>;
  if (!d || d.none) return (
    <div className="pc-drives">
      <p className="pc-lead">DropWave adds up every folder on the drive. It reads names and sizes only, and nothing leaves this PC.</p>
      <ul className="pc-list">{drives.map((x) => <li key={x.root}><span className="pc-ico"><HardDrive /></span><span className="pc-nm"><b data-no-translate>{x.root}</b><small><span>{`${fmtSize(x.free)} free of ${fmtSize(x.total)}`}</span></small><span className="pc-meter"><i style={{ transform: `scaleX(${1 - x.free / x.total})` }} /></span></span><span /><Button variant="primary" onClick={() => start(x.root)}>See what fills it</Button></li>)}</ul>
    </div>
  );
  const top = Math.max(d.items[0]?.size || 1, 1);
  return (
    <>
      <div className="pc-tools">
        <nav className="pc-crumb" aria-label="Folder">
          <button data-no-translate onClick={() => setParts([])}>{d.root}</button>
          {view === 'folders' && parts.map((p, i) => <span key={i}><ChevronRight /><button data-no-translate onClick={() => setParts(parts.slice(0, i + 1))}>{p}</button></span>)}
          {view === 'folders' && <b className="tabular">{fmtSize(d.size)}</b>}
        </nav>
        <span className="pc-two" role="radiogroup" aria-label="Show">{[['folders', 'Folders'], ['files', 'My largest files']].map(([k, l]) => <button key={k} role="radio" aria-checked={view === k} onClick={() => { setD(null); setView(k); }}>{l}</button>)}</span>
        <Button variant="soft" onClick={() => start(d.root)}><RotateCcw className="h-4 w-4" />Look again</Button>
      </div>
      <ul className="pc-space">
        {d.items.map((x) => {
          const name = <><span className="pc-ico">{x.dir ? <Folder /> : <FileIcon />}</span>
            <span className="pc-nm"><b data-no-translate title={[d.root, ...x.parts].join('\\')}>{x.name}</b><small>{KIND[x.kind] && <span>{KIND[x.kind]}</span>}{x.dir && x.files > 0 && <span>{`${n0(x.files)} files`}</span>}{x.kind === 'mine' && ago(x.changed) && <span>{ago(x.changed)}</span>}</small></span>
            <span className="pc-meter"><i className={`k-${x.kind}`} style={{ transform: `scaleX(${x.size / top})` }} /></span>
            <span className="pc-num pc-big tabular">{fmtSize(x.size)}</span></>;
          return (
            <li key={x.parts.join('\\')}>
              {x.more ? <button className="pc-row" onClick={() => setParts(x.parts)}>{name}</button> : <div className="pc-row">{name}</div>}
              <span className="pc-do">
                <button title="Show in folder" aria-label={`Show in folder: ${x.name}`} onClick={() => api.careShow(x.parts)}><FolderOpen /></button>
                {x.bin ? <button title="Move to Recycle Bin" aria-label={`Move to Recycle Bin: ${x.name}`} disabled={!!busy} onClick={() => askBin(x)}><Trash2 /></button> : <i />}
              </span>
            </li>
          );
        })}
      </ul>
      {d.rest > 5e7 && <p className="pc-lead">{`Smaller things here: ${fmtSize(d.rest)}`}</p>}
      {view === 'files' && !d.items.length && <div className="pc-calm"><Check /><b>No large files of yours here</b></div>}
      {view === 'folders' && !parts.length && <button className="pc-link" onClick={() => api.careSettings('apps')}>Remove programs you don’t use: open Windows settings <ExternalLink /></button>}
    </>
  );
}
function Changes({ log, undo, busy }) {
  if (!log.length) return <div className="pc-calm"><Undo2 /><b>No changes yet</b><p>Everything you switch here is listed, and can be put back.</p></div>;
  const say = (e) => (e.kind === 'restart' ? <span>{e.after ? (e.before.hidden > e.after.hidden ? `${fmtSize(e.before.hidden - e.after.hidden)} came back` : 'No memory came back') : 'Not restarted yet'}</span> : e.kind === 'bin' ? <span>{`${fmtSize(e.size)} moved to the Recycle Bin`}</span> : e.kind === 'clean' ? <span>{`Cleared ${fmtSize(e.size)}`}</span> : e.kind === 'startup' ? <span>{e.to ? 'Starts with Windows again' : 'No longer starts with Windows'}</span> : <span>{e.to === 'manual' ? 'Runs only when needed' : 'Always on'}</span>);
  return (
    <ul className="pc-list">
      {log.map((e) => (
        <li key={e.id}><span className="pc-nm"><b data-no-translate={e.name ? '' : undefined}>{e.name || (e.kind === 'restart' ? 'Restart' : 'Clean up')}</b><small>{say(e)}<span>{timeAgo(e.at)}</span></small></span>
          <span className="pc-num" />{['clean', 'restart', 'bin'].includes(e.kind) ? <span /> : e.undone ? <span className="pc-safe"><Check /><span>Put back</span></span> : <Button variant="soft" disabled={!!busy} onClick={() => undo(e)}>{busy === e.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}Put it back</Button>}</li>
      ))}
    </ul>
  );
}

const TABS = [['found', 'Overview'], ['memory', 'Apps'], ['startup', 'Start-up'], ['services', 'Services'], ['space', 'Space'], ['clean', 'Clean up'], ['log', 'Past changes']];
export function CareView({ toast }) {
  const [now, setNow] = useState(null), [found, setFound] = useState([]), [tab, setTab] = useState('found'), [error, setError] = useState('');
  const [start, setStart] = useState(null), [svc, setSvc] = useState(null), [junk, setJunk] = useState(null), [log, setLog] = useState([]), [pick, setPick] = useState({});
  const [open, setOpen] = useState(''), [busy, setBusy] = useState(''), [gentle, setGentle] = useState({}), [ask, setAsk] = useState(null), [scan, setScan] = useState(null), [ver, setVer] = useState(0);
  const alive = useRef(true), first = useRef(false);

  const loadStart = useCallback(() => api.careStartup().then((r) => { if (!alive.current) return; if (r.error) toast(why(r), 'error'); setStart(r); if (r.findings) setFound(r.findings); }), [toast]);
  const loadSvc = useCallback(() => api.careServices().then((r) => { if (!alive.current) return; if (r.error) toast(why(r), 'error'); setSvc(r); if (r.findings) setFound(r.findings); }), [toast]);
  const loadJunk = useCallback(() => api.careJunk().then((r) => { if (!alive.current) return; setJunk(r); setPick((p) => Object.fromEntries(r.items.map((j) => [j.id, p[j.id] ?? j.on]))); setFound(r.findings); }), []);
  const loadLog = useCallback(() => api.careState().then((s) => { if (alive.current) setLog(s.log); }), []);

  useEffect(() => {
    alive.current = true;
    const off = api.onCare((m) => {
      if (m.stopped) return setError('stopped');
      if (m.scan) return setScan(m.scan);
      if ('scanned' in m) { setScan(null); return setVer((v) => v + 1); }
      setNow(m.now); setFound(m.findings);
      if (!first.current) { first.current = true; loadStart().then(loadSvc).then(loadJunk).catch(() => {}); } // one after the other: a slow PC shouldn't get slower from this page
    });
    const look = () => api.careWatch(!document.hidden).then((r) => { if (!r.ok && r.error) setError(r.error); }).catch((e) => setError(err(e)));
    look(); loadLog(); document.addEventListener('visibilitychange', look);
    return () => { alive.current = false; off?.(); document.removeEventListener('visibilitychange', look); api.careWatch(false); };
  }, [loadStart, loadSvc, loadJunk, loadLog]);

  const during = async (id, fn) => { setBusy(id); try { await fn(); } catch (e) { toast(err(e), 'error'); } finally { if (alive.current) setBusy(''); } };
  const close = (a, part, id) => during(id || a.k, async () => {
    const r = await api.careProgram('close', a.k, part?.n || '');
    if (r.ok) toast('Closed'); else toast(why(r), r.error === 'open' ? 'info' : 'error');
  });
  const act = (what, a, part) => {
    if (what === 'trim') return during('trim', async () => { const r = await api.careTrim(); toast(r.freed > 20 << 20 ? `${fmtSize(r.freed)} given back` : 'Nothing idle was holding memory'); });
    if (what === 'gentle') return during(a.k, async () => { const on = !gentle[a.k], r = await api.careProgram(on ? 'gentle' : 'normal', a.k, ''); if (r.ok) setGentle((g) => ({ ...g, [a.k]: on })); else toast(why(r), 'error'); });
    setAsk({ a, part });
  };
  const fix = (f) => {
    if (f.fix === 'restart') return setAsk({ restart: true });
    if (f.fix === 'search') return during(f.id, async () => { const r = await api.careSearch(); toast(r.ok ? 'Windows Search is working again' : why(r), r.ok ? undefined : 'error'); });
    if (f.fix === 'close') return setAsk({ a: { k: f.key, n: f.name, w: false }, id: f.id });
    if (f.fix === 'show') { setTab('memory'); setOpen(f.key || ''); return; }
    setTab(f.fix);
  };
  const setOn = (s, on) => during(s.id, async () => { const r = await api.careSetStartup(s.id, on); if (!r.ok) return toast(why(r), r.error === 'no' ? 'info' : 'error'); setStart((d) => ({ ...d, items: d.items.map((x) => (x.id === s.id ? { ...x, on } : x)) })); loadLog(); });
  const setService = (s, to) => during(s.name, async () => { const r = await api.careSetService(s.name, to); if (!r.ok) return toast(why(r), r.error === 'no' ? 'info' : 'error'); await loadSvc(); loadLog(); });
  const undo = (e) => during(e.id, async () => { const r = await api.careUndo(e.id); if (!r.ok) return toast(why(r), 'error'); await loadLog(); (e.kind === 'startup' ? loadStart : loadSvc)(); });
  const restart = () => during('restart', async () => { const r = await api.careRestart(); if (!r.ok) toast(why(r), 'error'); loadLog(); });
  const toBin = (x) => during('bin', async () => { const r = await api.careToBin(x.parts); if (r.ok) toast(`${fmtSize(r.size)} moved to the Recycle Bin`); else toast(why(r), 'error'); setVer((v) => v + 1); loadLog(); });
  const doClean = () => during('clean', async () => {
    setAsk(null); const r = await api.careClean(Object.keys(pick).filter((k) => pick[k]));
    toast(r.freed ? `${fmtSize(r.freed)} cleared` : 'Those files are in use right now'); await loadJunk(); loadLog();
  });
  const counts = useMemo(() => ({ found: found.length, startup: start?.items.filter((s) => s.on && !s.guard).length, services: svc?.items.filter((s) => s.run).length }), [found, start, svc]);

  return (
    <div className="pc h-full overflow-auto">
      <header><h1>PC Care</h1><p>See what really slows this PC down, and put it right</p></header>
      {error ? <div className="pc-calm"><Gauge /><b>{WHY[error] || 'The readings stopped'}</b><Button variant="primary" onClick={() => { setError(''); api.careWatch(true); }}><RotateCcw className="h-4 w-4" />Try again</Button></div>
        : !now ? <Wait>Reading this PC’s memory</Wait> : (
          <>
            <Ribbon now={now} />
            <nav className="pc-tabs" role="tablist">
              {TABS.map(([id, l]) => <button key={id} role="tab" aria-selected={tab === id} data-tab={id} onClick={() => setTab(id)}><span>{l}</span>{counts[id] > 0 && <i className="tabular">{counts[id]}</i>}</button>)}
            </nav>
            <div className="pc-body" role="tabpanel">
              {tab === 'found' && <Found list={found} busy={busy} act={fix} />}
              {tab === 'memory' && <Memory now={now} open={open} setOpen={setOpen} act={act} gentle={gentle} busy={busy} />}
              {tab === 'startup' && <Startup data={start} set={setOn} busy={busy} />}
              {tab === 'services' && <Services data={svc} set={setService} busy={busy} />}
              {tab === 'space' && <Space scan={scan} ver={ver} busy={busy} toast={toast} go={(stop) => setScan(stop ? null : { files: 0, bytes: 0 })} askBin={(x) => setAsk({ bin: x })} />}
              {tab === 'clean' && <Clean data={junk} pick={pick} setPick={setPick} busy={busy} run={() => setAsk({ clean: true })} />}
              {tab === 'log' && <Changes log={log} undo={undo} busy={busy} />}
            </div>
          </>
        )}
      {ask && (
        <Modal onClose={() => setAsk(null)}>
          <div className="pc-ask" role="alertdialog">
            <h2>{ask.bin ? <span>Move this to the Recycle Bin?</span> : ask.restart ? <span>Restart this PC now?</span> : ask.clean ? <span>Clear these files for good?</span> : <><span>Close this program?</span></>}</h2>
            {ask.bin ? <><p data-no-translate className="pc-ask-n">{ask.bin.name}</p><p>You can bring it back from there. The space comes free only when you empty the Recycle Bin.</p></> : ask.restart ? <p>Save your work first. All apps close, and an app with unsaved work can still stop the restart. Open this page afterwards to see how much memory came back.</p> : ask.clean ? <p>{pick.bin ? 'The Recycle Bin is included. What is in it can’t be brought back.' : 'They are caches and leftovers. They don’t go to the Recycle Bin.'}</p> : <>
              <p data-no-translate className="pc-ask-n">{ask.part ? ask.part.n : ask.a.n}</p>
              <p>{ask.a.w && !ask.part ? 'Its windows close as if you pressed the X, so it can ask you to save.' : 'It has no window, so it stops at once. Something it was doing in the background may be cut short.'}</p></>}
            <div><Button variant="soft" onClick={() => setAsk(null)}>Cancel</Button>
              <Button variant="primary" onClick={() => { const x = ask; setAsk(null); if (x.bin) toBin(x.bin); else if (x.restart) restart(); else if (x.clean) doClean(); else close(x.a, x.part, x.id); }}>{ask.bin ? 'Move it' : ask.restart ? 'Restart now' : ask.clean ? 'Clear them' : 'Close it'}</Button></div>
          </div>
        </Modal>
      )}
    </div>
  );
}
