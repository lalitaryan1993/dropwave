// Settings of the floating PC monitor (electron/monitor.cjs). What is chosen here shows at once in the
// monitor itself, which is on the screen next to this page.
import { useEffect, useState } from 'react';
import { Activity, MousePointerClick, Move, Eraser, RotateCcw } from 'lucide-react';
import { api } from './lib.js';
import { Button } from './components.jsx';

const COLORS = [['mint', 'Mint', '#35d6a6'], ['violet', 'Violet', '#a998ff'], ['sky', 'Sky', '#4cc0f5'], ['amber', 'Amber', '#f2bd5b'], ['rose', 'Rose', '#ff8fa8'], ['plain', 'Plain', '#e6ecea']];
const SHOW = [['ram', 'RAM'], ['cpu', 'CPU'], ['net', 'Network speed'], ['gpu', 'Graphics (GPU)'], ['disk', 'Disk'], ['battery', 'Battery']];
const SHAPE = 'M16 1.5C16 1.5 3 15.5 3 24.2A13 12.6 0 0 0 29 24.2C29 15.5 16 1.5 16 1.5Z';

function Drop({ w, c, at = 0.6, children }) {
  const id = `dl${w}${at}`;
  return (
    <svg width={w} height={w * 1.19} viewBox="0 0 32 38" aria-hidden="true">
      <clipPath id={id}><path d={SHAPE} /></clipPath>
      <path d={SHAPE} fill="currentColor" opacity=".14" />
      <rect width="32" height="40" y={38 - 36 * at} fill={c} clipPath={`url(#${id})`} />{children}
    </svg>
  );
}

// Each design, drawn small in the colours picked.
function Sample({ look, c, light }) {
  const box = { background: light ? '#fbfdfc' : '#10201d', color: light ? '#12211d' : '#eef6f3', border: `1px solid ${light ? '#10282228' : '#ffffff1a'}` };
  const t = 'text-[10px] font-semibold tabular leading-none';
  if (look === 'bar') return <span style={box} className="flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3"><Drop w={16} c={c} /><span className={t}>62%</span><span className={`${t} opacity-60`}>CPU 8%</span></span>;
  if (look === 'strip') return <span style={box} className="flex items-center gap-1.5 rounded-[5px] px-1.5 py-1"><Drop w={8} c={c} /><span className={t}>62%</span><span className={`${t} opacity-60`}>8%</span><span className={t}>↓ 2.1 MB/s</span></span>;
  if (look === 'drop') return <span style={{ color: light ? '#12211d' : '#eef6f3' }} className="relative grid place-items-center"><svg width="44" height="52" viewBox="0 0 32 38"><path d={SHAPE} fill={box.background} stroke={c} /><clipPath id="dls"><path d={SHAPE} /></clipPath><rect width="32" height="40" y="16" fill={c} opacity=".42" clipPath="url(#dls)" /></svg><span className="absolute top-[26px] text-[12px] font-bold tabular">62%</span></span>;
  return (
    <span style={box} className="grid w-[86px] gap-1.5 rounded-[9px] p-2">
      <span className="flex items-center gap-1.5"><Drop w={15} c={c} at={0.62} /><span className="text-[12px] font-bold tabular leading-none">62%</span></span>
      <span className="h-[3px] rounded bg-current/15"><span className="block h-full w-1/3 rounded" style={{ background: c }} /></span>
      <svg viewBox="0 0 70 14" height="12"><path d="M0 12 10 9 20 11 30 4 40 8 50 2 60 7 70 5" fill="none" stroke={c} strokeWidth="1.6" strokeLinejoin="round" /></svg>
    </span>
  );
}
const LOOKS = [['bar', 'Bar'], ['card', 'Card'], ['drop', 'Drop'], ['strip', 'Thin strip']];

const Title = ({ children }) => <h3 className="mb-2.5 text-[13.5px] font-semibold">{children}</h3>;
function Choice({ value, options, onPick, label }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap rounded-xl border border-line bg-bg-2/50 p-0.5">
      {options.map(([v, l]) => (
        <button key={String(v)} role="radio" aria-checked={value === v} onClick={() => onPick(v)}
          className={`no-drag h-8 rounded-[10px] px-3 text-[12.5px] font-medium transition ${value === v ? 'bg-panel-solid text-fg shadow-sm' : 'text-muted hover:text-fg'}`}>{l}</button>
      ))}
    </div>
  );
}
function Switch({ on, set, label }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} onClick={() => set(!on)} className={`no-drag relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'grad-bg' : 'bg-[var(--line-strong)]'}`}>
      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200" style={{ transform: on ? 'translateX(20px)' : 'none' }} />
    </button>
  );
}
function Line({ label, hint, children }) {
  return (
    <div className="flex items-center justify-between gap-6 py-2.5">
      <div className="min-w-0"><div className="text-[13.5px] font-medium">{label}</div>{hint && <div className="mt-0.5 text-[12px] leading-snug text-muted">{hint}</div>}</div>
      {children}
    </div>
  );
}

export function MonitorSettings({ settings }) {
  const [m, setM] = useState(settings.monitor || {});
  useEffect(() => { if (settings.monitor) setM(settings.monitor); }, [settings.monitor]);
  const set = (patch) => { setM((o) => ({ ...o, ...patch, show: { ...o.show, ...patch.show } })); api.monitorSet(patch).then(setM); };
  const show = m.show || {}, only = Object.values(show).filter(Boolean).length === 1;
  const color = COLORS.find(([id]) => id === m.color)?.[2] || '#35d6a6';
  const light = m.theme === 'light' || (m.theme === 'auto' && !document.documentElement.classList.contains('dark'));

  return (
    <div>
      <Line label="Show the PC monitor" hint="A small window that stays on top, wherever you drag it">
        <Switch label="Show the PC monitor" on={!!m.on} set={(on) => set({ on })} />
      </Line>
      {!m.on ? (
        <ul className="mt-2 grid gap-3 text-[13px] leading-relaxed text-muted sm:grid-cols-3">
          {[[Activity, 'RAM, processor and network speed, always in sight'], [MousePointerClick, 'Click it to see which app uses what, and close it there'], [Eraser, 'Free up RAM that apps hold but don’t use']].map(([Icon, t]) => (
            <li key={t} className="flex gap-2.5"><Icon className="mt-0.5 h-4 w-4 shrink-0 text-accent" /><span>{t}</span></li>
          ))}
        </ul>
      ) : (
        <>
          <p className="mb-5 flex items-center gap-2 text-[12.5px] text-muted"><Move className="h-4 w-4 shrink-0 text-accent" /> It’s on your screen now. Drag it where you like; click it for the apps.</p>

          <Title>Design</Title>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {LOOKS.map(([id, l]) => (
              <button key={id} onClick={() => set({ look: id })} aria-pressed={m.look === id}
                className={`no-drag overflow-hidden rounded-2xl border transition ${m.look === id ? 'border-accent shadow-[0_0_0_3px_var(--glow)]' : 'border-line hover:border-line-strong'}`}>
                <span data-no-translate className="grid h-[84px] place-items-center bg-bg-2"><Sample look={id} c={color} light={light} /></span>
                <span className={`block px-3 py-2 text-left text-[12.5px] font-semibold ${m.look === id ? 'text-accent' : ''}`}>{l}</span>
              </button>
            ))}
          </div>

          <div className="mt-5 flex flex-wrap items-end gap-x-8 gap-y-4">
            <div><Title>Background</Title><Choice label="Background" value={m.theme} onPick={(theme) => set({ theme })} options={[['dark', 'Dark'], ['light', 'Light'], ['auto', 'Like DropWave']]} /></div>
            <div><Title>Size</Title><Choice label="Size" value={m.size} onPick={(size) => set({ size })} options={[[0.9, 'Small'], [1, 'Normal'], [1.2, 'Large'], [1.4, 'Extra large']]} /></div>
            <div>
              <Title>Colour</Title>
              <div role="radiogroup" aria-label="Colour" className="flex h-9 items-center gap-2">
                {COLORS.map(([id, l, c]) => (
                  <button key={id} role="radio" aria-checked={m.color === id} title={l} aria-label={l} onClick={() => set({ color: id })}
                    className={`no-drag h-7 w-7 rounded-full border border-line-strong transition ${m.color === id ? 'shadow-[0_0_0_2px_var(--panel-solid),0_0_0_4px_var(--accent)]' : 'hover:scale-110'}`} style={{ background: c }} />
                ))}
              </div>
            </div>
            <label className="block min-w-[190px] flex-1">
              <span className="mb-2.5 flex justify-between text-[13.5px] font-semibold"><span>See-through</span><span className="tabular text-muted">{100 - m.opacity}%</span></span>
              <input type="range" min="0" max="60" step="5" value={100 - m.opacity} onChange={(e) => set({ opacity: 100 - Number(e.target.value) })} className="no-drag h-6 w-full accent-[var(--accent)]" />
            </label>
          </div>

          <div className="mt-6"><Title>What it shows</Title>
            <div className="flex flex-wrap gap-2">
              {SHOW.map(([k, l]) => (
                <button key={k} role="checkbox" aria-checked={!!show[k]} disabled={show[k] && only} onClick={() => set({ show: { [k]: !show[k] } })}
                  className={`no-drag h-9 rounded-xl border px-3.5 text-[13px] font-medium transition ${show[k] ? 'border-accent bg-accent/10 text-fg' : 'border-line text-muted hover:border-line-strong'}`}>{l}</button>
              ))}
            </div>
          </div>

          <div className="mt-5 divide-y divide-line border-t border-line">
            <Line label="Always on top" hint="It stays in front of other windows"><Switch label="Always on top" on={!!m.top} set={(top) => set({ top })} /></Line>
            <Line label="Hide during full screen" hint="Out of the way in games, films and presentations"><Switch label="Hide during full screen" on={!!m.hideFull} set={(hideFull) => set({ hideFull })} /></Line>
            <Line label="Lock its place" hint="So it isn’t moved by accident"><Switch label="Lock its place" on={!!m.lock} set={(lock) => set({ lock })} /></Line>
            <Line label="Update every" hint="Slower uses a little less of the PC"><Choice label="Update every" value={m.rate} onPick={(rate) => set({ rate })} options={[[1, '1 second'], [2, '2 seconds'], [5, '5 seconds']]} /></Line>
            <Line label="Lost it?" hint="Puts it back in the top right corner of the main screen"><Button variant="soft" className="shrink-0 whitespace-nowrap" onClick={() => set({ pos: null })}><RotateCcw className="h-4 w-4" /> Bring it back</Button></Line>
          </div>
        </>
      )}
    </div>
  );
}

/** The tool's own page, from Home. */
export function MonitorView({ settings }) {
  return (
    <div className="h-full overflow-auto p-7">
      <h1 className="font-display text-[26px] font-semibold tracking-tight">PC monitor</h1>
      <p className="mt-1 text-[13px] text-muted">What is using this PC, always in sight, and closed with a click</p>
      <section className="mt-6 max-w-[760px] rounded-2xl border border-line bg-raised/60 p-5"><MonitorSettings settings={settings} /></section>
    </div>
  );
}
