// "AI apps": lets an AI program on this PC (Claude, Cursor, VS Code…) use DropWave. The server is electron/mcp.cjs,
// what it may do is in electron/ai.cjs. Here: the switch, the setup to paste, the limits, and what was done.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Bot, Zap, Copy, Check, Eye, Hand, KeyRound, ShieldCheck, CircleCheck, CircleX, Loader2, Ban } from 'lucide-react';
import { api, timeAgo } from './lib.js';
import { Button, Modal } from './components.jsx';

const APPS = [
  { id: 'code', name: 'Claude Code', lang: 'PowerShell', steps: ['Copy this command.', 'Paste it in a terminal and press Enter.', 'Start Claude Code again.'] },
  { id: 'desktop', name: 'Claude Desktop', lang: 'claude_desktop_config.json', steps: ['In Claude, open Settings, Developer, Edit Config.', 'Paste this in the file. If it already has “mcpServers”, add only the “dropwave” part there.', 'Quit Claude fully and open it again.'] },
  { id: 'cursor', name: 'Cursor', lang: '.cursor\\mcp.json', steps: ['In Cursor, open Settings, MCP, and add a new server.', 'Paste this in the file that opens. If it already has “mcpServers”, add only the “dropwave” part there.', 'Switch “dropwave” on in the list.'] },
  { id: 'vscode', name: 'VS Code', lang: 'mcp.json', steps: ['Press Ctrl+Shift+P and choose “MCP: Open User Configuration”.', 'Paste this in the file. If it already has “servers”, add only the “dropwave” part there.', 'Press Start above “dropwave”.'] },
  { id: 'other', name: 'Another app', lang: 'Streamable HTTP', steps: ['Choose “Streamable HTTP” or “HTTP” as the kind of MCP server.', 'Enter this address and this header.'] },
];

function setupText(id, s, key) {
  const j = (o) => JSON.stringify(o, null, 2), auth = { Authorization: `Bearer ${key}` };
  if (id === 'code') return `claude mcp add --scope user --transport http dropwave ${s.url} --header "Authorization: Bearer ${key}"`;
  if (id === 'desktop') return j({ mcpServers: { dropwave: { command: 'cmd', args: ['/c', s.starter], env: { DROPWAVE_AI_KEY: key, ...(s.url.includes(':47829/') ? {} : { DROPWAVE_AI_URL: s.url }) } } } });
  if (id === 'cursor') return j({ mcpServers: { dropwave: { url: s.url, headers: auth } } });
  if (id === 'vscode') return j({ servers: { dropwave: { type: 'http', url: s.url, headers: auth } } });
  return `${s.url}\nAuthorization: Bearer ${key}`;
}

const TRY = ['Send the report in Downloads to my phone', 'Where is my phone? Ring it', 'Add milk and bread to the shopping list', 'Remind us about the electricity bill on the 15th'];

function Switch({ on, set, label, busy }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => set(!on)} className={`no-drag relative h-7 w-[52px] shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent ${on ? 'grad-bg' : 'bg-[var(--line-strong)]'}`}>
      <span className="absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-200" style={{ transform: on ? 'translateX(24px)' : 'none' }} />
    </button>
  );
}

function Panel({ title, hint, right, children }) {
  return (
    <section className="rounded-2xl border border-line bg-raised/60 p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0"><h2 className="text-[15px] font-semibold">{title}</h2>{hint && <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{hint}</p>}</div>
        {right}
      </div>
      {children}
    </section>
  );
}

function Setup({ s }) {
  const [id, setId] = useState('code'), [copied, setCopied] = useState(false);
  const app = APPS.find((a) => a.id === id), timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  const copy = async () => { await api.writeClipboard(setupText(id, s, s.key)); setCopied(true); clearTimeout(timer.current); timer.current = setTimeout(() => setCopied(false), 1800); };
  return (
    <Panel title="Connect your AI app" hint="Do this once for each app.">
      <div role="tablist" className="mt-4 flex flex-wrap gap-1.5">
        {APPS.map((a) => (
          <button key={a.id} role="tab" aria-selected={a.id === id} onClick={() => { setId(a.id); setCopied(false); }}
            className={`h-9 rounded-xl border px-3.5 text-[13px] font-medium transition ${a.id === id ? 'border-accent bg-accent/10 text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}>{a.name}</button>
        ))}
      </div>
      <ol className="mt-4 space-y-1.5">
        {app.steps.map((t, i) => <li key={t} className="flex gap-2.5 text-[13px] leading-snug"><span className="tabular w-4 shrink-0 font-semibold text-accent">{i + 1}</span><span>{t}</span></li>)}
      </ol>
      <div className="mt-4 overflow-hidden rounded-xl border border-line bg-bg-2/70">
        <div className="flex items-center justify-between gap-3 border-b border-line py-1.5 pl-3.5 pr-1.5">
          <span className="truncate text-[12px] text-faint" data-no-translate>{app.lang}</span>
          <Button variant="soft" onClick={copy} aria-live="polite">{copied ? <Check className="h-4 w-4 text-good" /> : <Copy className="h-4 w-4" />} {copied ? 'Copied' : 'Copy'}</Button>
        </div>
        <pre data-no-translate className="ai-code selectable overflow-x-auto whitespace-pre-wrap break-all px-3.5 py-3 font-mono text-[12px] leading-relaxed">{setupText(id, s, `dw_${'•'.repeat(12)}`)}</pre>
      </div>
      <p className="mt-2.5 text-[12px] text-muted">The key is hidden here and copied in full. Don’t share it.</p>
    </Panel>
  );
}

function List({ Icon, title, hint, items }) {
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-2 text-[13px] font-semibold"><Icon className="h-4 w-4 text-accent" /> {title}</div>
      <p className="mt-0.5 text-[12px] text-muted">{hint}</p>
      <ul className="mt-2.5 space-y-1.5">{items.map((t) => <li key={t} className="text-[13px] leading-snug">{t}</li>)}</ul>
    </div>
  );
}

const STATES = { done: ['Done', CircleCheck, 'text-good'], failed: ['Didn’t work', CircleX, 'text-bad'], declined: ['Not allowed', Ban, 'text-muted'], asking: ['Waiting for you', Hand, 'text-accent'], running: ['Working', Loader2, 'text-muted'] };

export function AiView() {
  const [s, setS] = useState(null), [busy, setBusy] = useState(false), [fresh, setFresh] = useState(false), [sure, setSure] = useState(false);
  useEffect(() => { api.aiState().then(setS).catch(() => {}); return api.onAi((n) => setS((o) => ({ ...o, ...n }))); }, []);
  if (!s) return null;
  const set = async (p) => { setBusy(true); try { setS(await api.aiSet(p)); } finally { setBusy(false); } };
  const tools = s.tools.filter((t) => s.personal || !t.personal), names = (ask) => tools.filter((t) => t.ask === ask).map((t) => t.title);
  return (
    <div className="ai-page h-full overflow-auto p-7">
      <h1 className="font-display text-[26px] font-semibold tracking-tight">AI apps</h1>
      <p className="mt-1 max-w-[62ch] text-[13px] text-muted">Let an AI app on this PC, like Claude, Cursor or VS Code, use DropWave for you. You ask it in your own words, and it sends, finds and adds things here.</p>

      <div className="mt-6 max-w-[820px] space-y-4">
        <section className={`rounded-2xl border p-5 transition-colors ${s.on ? 'border-accent/50 bg-accent/[.07]' : 'border-line bg-raised/60'}`}>
          <div className="flex items-center gap-4">
            <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl transition ${s.on ? 'grad-bg text-white' : 'bg-[var(--line)] text-muted'}`}><Bot className="h-6 w-6" /></span>
            <div className="min-w-0 flex-1">
              <div className="text-[15px] font-semibold">{s.on ? 'AI apps can use DropWave' : 'AI apps can’t use DropWave'}</div>
              <div className="mt-0.5 text-[12.5px] leading-snug text-muted">{s.on ? (s.full ? 'Full permission is on: they work without asking you.' : 'Only apps on this PC that have your key.') : 'Turn this on to get the setup for your AI app.'}</div>
            </div>
            <Switch on={s.on} busy={busy} set={(on) => set({ on })} label="Let AI apps use DropWave" />
          </div>
          {s.error && <p role="alert" className="mt-3 text-[13px] text-bad">{s.error}</p>}
          <div className="mt-4 border-t border-line pt-3.5">
            <div className="text-[12.5px] text-muted">Then ask your AI app things like</div>
            <div className="mt-2 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">{TRY.map((t) => <div key={t} className="text-[13px] leading-snug">“<span>{t}</span>”</div>)}</div>
          </div>
        </section>

        {s.on && <Setup s={s} />}

        <Panel title="What it can do">
          <div className="mt-4 grid gap-6 sm:grid-cols-2">
            <List Icon={Eye} title="Without asking" hint="It only looks." items={names(false)} />
            {s.full ? <List Icon={Zap} title="Also without asking" hint="Full permission is on." items={names(true)} />
              : <List Icon={Hand} title="Asks you first" hint="You see exactly what, and to whom." items={names(true)} />}
          </div>
          <div className="mt-5 border-t border-line pt-4">
            <div className="flex items-center justify-between gap-6">
              <div><div className="text-[13.5px] font-medium">Full permission</div><div className="mt-0.5 max-w-[60ch] text-[12px] leading-snug text-muted">The AI does everything in this list as soon as you say it. Nothing to press on the PC, so you can use it from across the room.</div></div>
              <Switch on={s.full} busy={busy} set={(on) => { setSure(on && !sure); if (!on) set({ full: false }); }} label="Full permission" />
            </div>
            {sure && !s.full && (
              <div role="alert" className="mt-3 rounded-xl border border-accent/50 bg-accent/[.07] p-3.5">
                <p className="max-w-[66ch] text-[12.5px] leading-snug"><span>An AI can misunderstand you, or be misled by a message or file it reads.</span> <span>With this on, it can send your files to connected devices without asking you. If the switch below is on too, it can also send SMS from your phone.</span></p>
                <div className="mt-3 flex gap-2"><Button variant="primary" disabled={busy} onClick={async () => { await set({ full: true }); setSure(false); }}>Give full permission</Button><Button variant="soft" onClick={() => setSure(false)}>Keep asking me</Button></div>
              </div>
            )}
          </div>
          <div className="mt-4 flex items-center justify-between gap-6 border-t border-line pt-4">
            <div><div className="text-[13.5px] font-medium">Messages, phone files and family lists</div><div className="mt-0.5 max-w-[60ch] text-[12px] leading-snug text-muted">Lets the AI read notifications, SMS, phone file names, bills and family lists. Most AI apps send what they read to their company’s servers.</div></div>
            <Switch on={s.personal} busy={busy} set={(personal) => set({ personal })} label="Messages, phone files and family lists" />
          </div>
          <div className="mt-4 flex gap-2.5 rounded-xl bg-bg-2/70 p-3 text-[12.5px] leading-snug text-muted"><ShieldCheck className="mt-px h-4 w-4 shrink-0 text-good" /><span>Never possible for an AI app: controlling this PC or the phone’s screen, opening the phone’s lock, deleting files, or changing settings. Messages that look like one-time codes are hidden.</span></div>
        </Panel>

        {(s.on || s.log.length > 0) && <Panel title="What AI apps did" hint="Since DropWave was opened."
          right={<Button variant="ghost" disabled={busy || !s.on} onClick={async () => { await set({ newKey: true }); setFresh(true); }} title="Apps connected before stop working until you set them up again"><KeyRound className="h-4 w-4" /> Make a new key</Button>}>
          {fresh && <p role="status" className="mt-3 text-[12.5px] text-muted">New key made. Set up your AI apps again with the new text above.</p>}
          {s.log.length === 0 ? <p className="mt-4 text-[13px] text-faint">Nothing yet.</p> : (
            <ul className="mt-3 divide-y divide-line">{s.log.slice(0, 12).map((r) => { const [t, Icon, c] = STATES[r.state] || STATES.failed; return (
              <li key={r.id} className="flex items-center gap-3 py-2.5 text-[13px]">
                <Icon className={`h-4 w-4 shrink-0 ${c} ${r.state === 'running' ? 'animate-spin' : ''}`} /><span className="min-w-0 flex-1 truncate font-medium">{r.title}</span>
                <span className="max-w-[180px] truncate text-[12px] text-muted" data-no-translate>{r.client}</span><span className={`text-[12px] ${c}`}>{t}</span><span className="tabular w-20 text-right text-[12px] text-faint">{timeAgo(r.at)}</span>
              </li>); })}</ul>
          )}
        </Panel>}
      </div>
    </div>
  );
}

/** The question before an AI app sends, copies or changes something. No answer means no. */
export function AiAsk() {
  const [a, setA] = useState(null), [left, setLeft] = useState(0), no = useRef(null);
  useEffect(() => { api.aiState().then((s) => setA(s.ask)).catch(() => {}); return api.onAiAsk(setA); }, []);
  useEffect(() => {
    if (!a) return undefined;
    const tick = () => setLeft(Math.max(0, Math.ceil((a.until - Date.now()) / 1000)));
    tick(); no.current?.focus(); const t = setInterval(tick, 500); return () => clearInterval(t);
  }, [a?.id]);
  // A click meant for something else, just as this comes up, must not allow anything.
  const shown = useRef(0); useEffect(() => { shown.current = Date.now(); }, [a?.id]);
  const answer = (v) => { if (v && Date.now() - shown.current < 700) return; const { id } = a; setA(null); api.aiAnswer(id, v); };
  return (
    <AnimatePresence>
      {a && (
        <Modal key={a.id} onClose={() => answer(false)}>
          <div className="ai-ask flex items-center gap-3" role="alertdialog" aria-label={a.title}>
            <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl grad-bg text-white shadow-[0_10px_26px_-10px_var(--glow)]"><Bot className="h-6 w-6" /></span>
            <div className="min-w-0">
              <div className="font-display text-[18px] font-semibold leading-tight">{`${a.title}?`}</div>
              <div className="mt-0.5 flex gap-1 text-[12.5px] text-muted"><span>Asked by</span> <span className="truncate" data-no-translate>{a.client}</span></div>
            </div>
          </div>
          {a.to && <div className="mt-4 flex items-baseline gap-2 text-[13px]"><span className="text-muted">Device</span><b className="min-w-0 break-words" data-no-translate>{a.to}</b></div>}
          <div data-no-translate className={`${a.to ? 'mt-2' : 'mt-4'} max-h-[220px] space-y-1.5 overflow-auto rounded-xl border border-line bg-bg-2/60 p-3 text-[13px] leading-snug`}>
            {a.lines.map((l, i) => <div key={i} className="whitespace-pre-wrap break-words">{l}</div>)}
          </div>
          {a.lines.length > 3 && <p className="mt-2 text-[12px] text-muted">{`${a.lines.length} in all`}</p>}
          <p className="mt-3 text-[12.5px] text-muted">{`Allow this only if you asked for it. It is refused by itself in ${left} s.`}</p>
          <div className={`mt-5 grid gap-2 ${a.always ? 'grid-cols-2' : 'grid-cols-3'}`}>
            <button ref={no} onClick={() => answer(false)} className="no-drag inline-flex h-10 items-center justify-center rounded-xl border border-line bg-raised px-3 text-[13px] font-medium hover:border-line-strong focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">Don’t allow</button>
            {!a.always && <Button variant="soft" className="h-10" onClick={() => answer('ten')} title="This same thing on this same device, for 10 minutes">For 10 minutes</Button>}
            <Button variant="primary" className="h-10" onClick={() => answer(true)}>Allow once</Button>
          </div>
        </Modal>
      )}
    </AnimatePresence>
  );
}
