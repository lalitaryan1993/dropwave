// "Talk to DropWave": the page for spoken commands, and the small sign that it is listening.
// The hearing and the doing are in electron/voice.cjs; the microphone is in electron/orb.html.
import { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, ShieldCheck, CircleCheck, CircleX, ExternalLink, Bot, Volume2, X, Headphones, Download, Trash2, Cpu, Puzzle } from 'lucide-react';
import { api, timeAgo } from './lib.js';
import { Button } from './components.jsx';

const useVoice = () => {
  const [v, setV] = useState(null);
  useEffect(() => { api.voiceState().then(setV).catch(() => {}); return api.onVoice(setV); }, []);
  return [v, setV];
};

function Switch({ on, set, label, busy }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} disabled={busy} onClick={() => set(!on)} className={`no-drag relative h-7 w-[52px] shrink-0 rounded-full transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 ${on ? 'grad-bg' : 'bg-[var(--line-strong)]'}`}>
      <span className="absolute left-0.5 top-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform duration-200" style={{ transform: on ? 'translateX(24px)' : 'none' }} />
    </button>
  );
}

const SAYS = {
  off: ['Not listening', 'Turn it on, then talk from anywhere in the room.'],
  starting: ['Getting ready', 'This takes a few seconds.'],
  listening: ['Say “DropWave”', 'and then what you want, in one go.'],
  armed: ['Yes?', 'Say what you want now.'],
  working: ['On it', ''],
  speaking: ['Answering', ''],
  ready: ['Press the button and talk', 'The microphone is off until you press it.'],
  thinking: ['Claude is thinking', 'A few seconds.'],
};
const ERRORS = {
  mic: ['No microphone was found', 'Plug one in, or turn it on in Windows settings.', 'mic'],
  denied: ['Windows does not let DropWave use the microphone', 'Turn on “Let desktop apps access your microphone” in Windows settings.', 'denied'],
  download: ['The download stopped', 'Check the internet, then turn this on again. It goes on from the file it stopped at.', ''],
  start: ['The listener did not start', 'Turn it off and on again. The PC may be short of memory.', ''],
};

/** The microphone, with a ring that follows how loud it is. */
function Orb({ status, on }) {
  const ring = useRef(null), live = on && status !== 'off' && status !== 'starting';
  useEffect(() => (live ? api.onVoiceLevel((n) => { if (ring.current) ring.current.style.transform = `scale(${1 + Math.min(1, n / 60) * 0.42})`; }) : undefined), [live]);
  const hot = ['armed', 'working', 'speaking', 'thinking'].includes(status);
  return (
    <button disabled={!live} onClick={() => api.voicePress()} aria-label="Talk now" title={live ? 'Talk now' : undefined} className="no-drag relative grid h-[104px] w-[104px] shrink-0 place-items-center rounded-full focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
      <span ref={ring} className={`absolute inset-[14px] rounded-full transition-transform duration-150 ease-out will-change-transform ${live ? 'bg-accent/20' : 'bg-transparent'}`} />
      <span className={`relative grid h-[68px] w-[68px] place-items-center rounded-full transition ${live ? `grad-bg text-white ${hot ? 'shadow-[0_0_0_6px_var(--glow)]' : ''}` : 'bg-[var(--line)] text-muted'}`}>{on ? <Mic className="h-7 w-7" /> : <MicOff className="h-7 w-7" />}</span>
    </button>
  );
}

const mb = (n) => Math.round(n / 1e6);
const SELECT = 'no-drag h-9 min-w-0 max-w-[300px] rounded-lg border border-line bg-raised px-2 text-[13px] outline-none focus:border-accent';
const VOICES = [[0, 'Woman 1'], [1, 'Woman 2'], [2, 'Woman 3'], [5, 'Man 1'], [6, 'Man 2'], [7, 'Man 3']];

/** How loud it is, so you can see that this is the microphone that hears you. */
function Meter() {
  const bar = useRef(null);
  useEffect(() => api.onVoiceLevel((n) => { if (bar.current) bar.current.style.transform = `scaleX(${Math.min(1, n / 80)})`; }), []);
  return <span className="block h-1.5 w-full overflow-hidden rounded-full bg-[var(--line)]" aria-hidden="true"><span ref={bar} className="block h-full origin-left rounded-full bg-accent transition-transform duration-100 ease-out" style={{ transform: 'scaleX(0)' }} /></span>;
}

function Getting({ g, label }) {
  return (
    <div className="mt-3"><div className="flex items-center justify-between gap-3 text-[12.5px] text-muted"><span>{label}</span><span className="tabular" data-no-translate>{mb(g.done)} / {mb(g.total)} MB</span></div>
      <div className="mt-1.5 flex items-center gap-2"><span role="progressbar" aria-label={label} aria-valuenow={Math.round(g.done / g.total * 100)} className="block h-1.5 flex-1 overflow-hidden rounded-full bg-[var(--line)]"><span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${g.done / g.total * 100}%` }} /></span>
        <button onClick={() => api.voiceCancel()} aria-label="Stop the download" title="Stop the download" className="no-drag grid h-8 w-8 place-items-center rounded-lg text-muted hover:bg-[var(--line)] hover:text-fg"><X className="h-4 w-4" /></button></div></div>
  );
}

const FIT = {
  good: ['This PC can run it well', 'text-good'], slow: ['This PC can run it, but answers may be slow', 'text-warn'], no: ['This PC is likely too slow for it', 'text-bad'],
};
/** How this PC stands: what is inside it, and once it has run, how long one sentence really took. */
function Fit({ f }) {
  const [text, color] = FIT[f.ok];
  return (
    <div className="flex items-start gap-2.5 text-[13px]"><Cpu className={`mt-0.5 h-4 w-4 shrink-0 ${color}`} />
      <div><div className="font-medium">{text}</div><div className="mt-0.5 text-[12.5px] text-muted">{f.ms ? <><span>Time to understand one sentence:</span> <span className="tabular" data-no-translate>{(f.ms / 1000).toFixed(1)} s</span></> : <><span data-no-translate>{f.ram} GB RAM ({f.free} GB free) · {f.cores} CPU</span></>}</div></div></div>
  );
}

/** Before it is on this PC: what it is, what it costs, and whether this PC is up to it. */
function Install({ v, got }) {
  return (
    <section className="rounded-2xl border border-line bg-raised/60 p-6">
      <div className="flex items-start gap-4"><span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent"><Puzzle className="h-6 w-6" /></span>
        <div className="min-w-0"><h2 className="font-display text-[19px] font-semibold leading-tight">Voice is an extra module</h2><p className="mt-1 max-w-[60ch] text-[13px] leading-snug text-muted">Not everybody needs it, so it is not on your PC yet. Without it, DropWave stays as light as before.</p></div></div>
      <div className="mt-5 grid gap-4 border-t border-line pt-5 sm:grid-cols-2">
        <Fit f={v.fit} />
        <div className="flex items-start gap-2.5 text-[13px]"><Download className="mt-0.5 h-4 w-4 shrink-0 text-muted" /><div><div className="font-medium">103 MB from the internet, once</div><div className="mt-0.5 text-[12.5px] text-muted">While it is on it uses about 400 MB of memory. You can remove it any time.</div></div></div>
      </div>
      {v.error === 'download' && <p className="mt-4 text-[13px] text-bad">The download stopped. Check the internet and press Install again.</p>}
      {got?.what === 'asr' ? <Getting g={got} label="Installing the voice module" /> : <div className="mt-5"><Button variant={v.fit.ok === 'no' ? 'soft' : 'primary'} onClick={() => api.voiceSet({ on: true })}><Download className="h-4 w-4" /> {v.fit.ok === 'no' ? 'Install anyway' : 'Install'}</Button></div>}
    </section>
  );
}

export function VoiceView({ language, onAi }) {
  const [v, setV] = useVoice(), [busy, setBusy] = useState(false), hindi = language === 'hi', [hinglish, setHinglish] = useState(false), [sureOff, setSureOff] = useState(false);
  if (!v) return null;
  const set = async (p) => { setBusy(true); try { setV(await api.voiceSet(p)); } finally { setBusy(false); } };
  const got = v.pack.getting, first = !v.pack.asr, [title, sub] = v.voiceNow && v.status === 'listening' ? ['Hearing you', 'It answers when you stop talking.'] : SAYS[v.status] || SAYS.off, headset = /bluetooth|buds|airpods|head(set|phone)|hands-?free|earphone/i.test(v.micNow), bad = v.on && ERRORS[v.error], word = hindi ? 'ड्रॉपवेव' : 'DropWave';
  return (
    <div className="voice-page h-full overflow-auto p-7">
      <h1 className="font-display text-[26px] font-semibold tracking-tight">Talk to DropWave</h1>
      <p className="mt-1 max-w-[62ch] text-[13px] text-muted">Say what you want from across the room. No phone or keyboard in your hand.</p>

      <div className="mt-6 max-w-[820px] space-y-4">
        {first && <Install v={v} got={got} />}
        {!first && <section className={`rounded-2xl border p-5 transition-colors ${v.on && !bad ? 'border-accent/50 bg-accent/[.07]' : 'border-line bg-raised/60'}`}>
          <div className="flex items-center gap-5">
            <Orb status={v.status} on={v.on} />
            <div className="min-w-0 flex-1" aria-live="polite">
              <div className="font-display text-[21px] font-semibold leading-tight">{bad ? bad[0] : title}</div>
              <div className="mt-1 text-[13px] leading-snug text-muted">{bad ? bad[1] : sub}</div>
              {bad && bad[2] && <Button variant="soft" className="mt-3" onClick={() => api.voiceHelp(bad[2])}><ExternalLink className="h-4 w-4" /> Open Windows settings</Button>}
            </div>
            <Switch on={v.on} busy={busy} set={(on) => set({ on })} label="Listen for DropWave" />
          </div>
          <div className="mt-4 flex gap-2.5 border-t border-line pt-3.5 text-[12.5px] leading-snug text-muted"><ShieldCheck className="mt-px h-4 w-4 shrink-0 text-good" /><span>{v.ask && v.canAsk ? 'Heard on this PC. Nothing is recorded. Only what it can’t work out itself goes to Claude, as text.' : 'Heard on this PC, without the internet. Nothing you say is recorded, saved or sent.'}</span></div>
        </section>}

        <section className="rounded-2xl border border-line bg-raised/60 p-5">
          <div className="flex items-start justify-between gap-4">
            <div><h2 className="text-[15px] font-semibold">What you can say</h2><p className="mt-0.5 text-[12.5px] text-muted">Start with “DropWave”. These are examples: say it in your own words, like you would to a person.</p></div>
            {!hindi && <Button variant="soft" aria-pressed={hinglish} onClick={() => setHinglish(!hinglish)}>{hinglish ? 'Show in English' : 'Show in Hindi'}</Button>}
          </div>
          <ul className="mt-4 grid gap-x-8 gap-y-2.5 sm:grid-cols-2" data-no-translate>
            {v.commands.map((c) => <li key={c[0]} className="text-[13.5px] leading-snug"><span className="text-faint">{word},</span> {hindi ? c[1] : hinglish ? c[2] : c[0]}</li>)}
          </ul>
        </section>

        {!first && <section className="rounded-2xl border border-line bg-raised/60 p-5">
          <div className="flex items-center justify-between gap-6">
            <div className="min-w-0"><h2 className="text-[15px] font-semibold">Microphone</h2><p className="mt-1 text-[12.5px] leading-snug text-muted">The PC’s own microphone hears the whole room. Earbuds hear only the person wearing them.</p></div>
            <select aria-label="Microphone" value={v.mic} disabled={busy} onChange={(e) => set({ mic: e.target.value })} className={SELECT}>
              <option value="">Automatic</option>{[...new Set([...v.mics, ...(v.mic ? [v.mic] : [])])].map((m) => <option key={m} value={m} data-no-translate>{m}</option>)}
            </select>
          </div>
          {v.on && v.micNow && <div className="mt-3 space-y-2"><div className="flex items-center gap-2 text-[12.5px] text-muted">{headset ? <Headphones className="h-4 w-4 shrink-0" /> : <Mic className="h-4 w-4 shrink-0" />}<span className="truncate" data-no-translate>{v.micNow}</span></div><Meter />{headset && <p className="text-[12.5px] text-muted">This is a headset: talk close to it, or choose another microphone.</p>}</div>}
          <div className="mt-4 flex items-center justify-between gap-6 border-t border-line pt-4">
            <div><h3 className="text-[13.5px] font-medium">Always listen for “DropWave”</h3><p className="mt-0.5 max-w-[62ch] text-[12.5px] leading-snug text-muted">Off: the microphone opens only when you press the floating button.</p></div>
            <Switch on={v.wake} busy={busy} set={(wake) => set({ wake })} label="Always listen for “DropWave”" />
          </div>
        </section>}

        {!first && <section className="rounded-2xl border border-line bg-raised/60 p-5">
          <div className="flex items-center justify-between gap-6">
            <div><h2 className="flex items-center gap-2 text-[15px] font-semibold"><Volume2 className="h-4 w-4 text-accent" /> <span>Voice of the answers</span></h2><p className="mt-1 max-w-[62ch] text-[12.5px] leading-snug text-muted">{v.pack.tts ? 'A natural voice in Hindi and English, made on this PC. Choose one to hear it.' : 'A natural voice in Hindi and English: 145 MB, once. Until then Windows’ own voice answers.'}</p></div>
            {v.pack.tts || v.voice < 0 ? <select aria-label="Voice of the answers" value={v.voice} disabled={busy || !v.on} onChange={(e) => set({ voice: Number(e.target.value) })} className={SELECT}>{VOICES.map(([n, name]) => <option key={n} value={n}>{name}</option>)}<option value={-1}>No voice, only show</option></select>
              : !got && <Button variant="soft" onClick={() => api.voiceGet('tts')}>Get the natural voice</Button>}
          </div>
          {got?.what === 'tts' && <Getting g={got} label="Getting the natural voice" />}
        </section>}

        {!first && <section className="flex items-center justify-between gap-6 rounded-2xl border border-line bg-raised/60 p-5">
          <div><h2 className="text-[15px] font-semibold">Floating button</h2><p className="mt-1 max-w-[62ch] text-[12.5px] leading-snug text-muted">A small button at the edge of the screen while DropWave listens. Press it instead of saying “DropWave”. Drag it anywhere.</p></div>
          <Switch on={v.orb || !v.wake} busy={busy || !v.wake} set={(orb) => set({ orb })} label="Floating button" />
        </section>}

        {!first && <section className="rounded-2xl border border-line bg-raised/60 p-5">
          <div className="flex items-center justify-between gap-6">
            <div><h2 className="flex items-center gap-2 text-[15px] font-semibold"><Bot className="h-4 w-4 text-accent" /> <span>Claude helps it understand</span> <span className="rounded-md bg-[var(--line)] px-1.5 py-0.5 text-[11px] font-medium text-muted">needs internet</span></h2>
              <p className="mt-1 max-w-[62ch] text-[12.5px] leading-snug text-muted"><span>Talk the way you like, or ask a question. What DropWave can’t work out itself, Claude does, in a few seconds.</span> <span>Only those words go to Claude, as text. It uses your Claude plan.</span></p></div>
            <Switch on={v.ask && v.canAsk} busy={busy || !v.canAsk} set={(ask) => set({ ask })} label="Claude helps it understand" />
          </div>
          {!v.canAsk ? <p className="mt-3 text-[12.5px] text-muted">Claude Code is not on this PC, so this can’t be turned on.</p>
            : !v.aiOn && <div className="mt-3 flex flex-wrap items-center gap-3 text-[12.5px] text-muted"><span>With AI apps on too, it can also look up your files and devices.</span><Button variant="soft" onClick={onAi}>Open AI apps</Button></div>}
        </section>}

        {!first && v.on && <section className="rounded-2xl border border-line bg-raised/60 p-5">
          <div className="flex items-start justify-between gap-6"><div><h2 className="text-[15px] font-semibold">What it heard</h2><p className="mt-0.5 text-[12.5px] text-muted">Only since DropWave was opened. Not saved.</p></div>
            <Button variant="soft" aria-pressed={v.showAll} onClick={() => api.voiceSet({ showAll: !v.showAll }).then(setV)}>{v.showAll ? 'Show commands only' : 'Show all it hears'}</Button></div>
          {v.showAll && <ul className="mt-3 divide-y divide-line rounded-xl border border-line px-3.5">{v.all.length ? v.all.map((r) => (
            <li key={r.id} className="flex items-baseline justify-between gap-4 py-2 text-[12.5px]"><span className={r.mine ? 'font-medium' : 'text-muted'} data-no-translate>{r.text || '…'}</span><span className="flex shrink-0 gap-2 text-faint"><span>{r.mine ? 'for DropWave' : 'no “DropWave” in it'}</span><span className="tabular" data-no-translate>{(r.ms / 1000).toFixed(1)} s</span></span></li>)) : <li className="py-3 text-[12.5px] text-muted">Say something. It shows up here, with how long it took.</li>}</ul>}
          <ul className="mt-3 divide-y divide-line">{v.log.slice(0, 8).map((r) => (
            <li key={r.id} className="flex items-start gap-3 py-2.5 text-[13px]">{r.ok ? <CircleCheck className="mt-0.5 h-4 w-4 shrink-0 text-good" /> : <CircleX className="mt-0.5 h-4 w-4 shrink-0 text-bad" />}
              <div className="min-w-0 flex-1" data-no-translate><div className="font-medium">{r.said}</div><div className="mt-0.5 text-muted">{r.reply}</div></div><span className="tabular text-[12px] text-faint">{timeAgo(r.at)}</span></li>))}</ul>
        </section>}

        {!first && <section className="flex items-center justify-between gap-6 rounded-2xl border border-line bg-raised/60 p-5">
          <Fit f={v.fit} />
          <Button variant="soft" onClick={async () => { if (sureOff) { setSureOff(false); await api.voiceRemove(); } else { setSureOff(true); setTimeout(() => setSureOff(false), 4000); } }}><Trash2 className="h-4 w-4" /> {sureOff ? 'Press again to remove' : 'Remove the module'}</Button>
        </section>}
      </div>
    </div>
  );
}

/** Always in sight while the microphone is on. */
export function VoicePill({ onOpen }) {
  const [v] = useVoice();
  if (!v?.on || v.status === 'off') return null;
  const hot = !['listening', 'starting', 'ready'].includes(v.status);
  return (
    <button onClick={onOpen} title={v.status === 'ready' ? 'Talk to DropWave' : 'Talk to DropWave: the microphone is on'} className={`voice-pill no-drag inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[12px] font-medium transition ${hot ? 'border-accent bg-accent/15 text-fg' : 'border-line bg-raised/70 text-muted hover:border-line-strong hover:text-fg'}`}>
      <Mic className="h-3.5 w-3.5 text-accent" /> {hot ? (SAYS[v.status] || SAYS.off)[0] : v.status === 'ready' ? 'Press to talk' : v.status === 'starting' ? 'Getting ready' : 'Listening'}
    </button>
  );
}
