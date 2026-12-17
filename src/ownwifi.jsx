// No Wi-Fi around? This PC makes its own, and the phone joins it directly (electron/ownwifi.cjs).
import { useEffect, useState } from 'react';
import { Check, Loader2, Wifi, WifiOff, Router, AlertTriangle } from 'lucide-react';
import { api } from './lib.js';
import { Button } from './components.jsx';

export function useOwnWifi() {
  const [w, setW] = useState(null);
  useEffect(() => { api.ownWifi('state').then(setW).catch(() => setW({})); return api.onOwnWifi(setW); }, []);
  return [w, setW];
}

// Which of the two ways: the usual Wi-Fi, or straight to this PC.
export function WifiSwitch({ direct, onChange }) {
  return (
    <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-bg-2/60 p-1">
      {[[false, Router, 'Same Wi-Fi'], [true, WifiOff, 'No Wi-Fi here']].map(([v, Icon, label]) => (
        <button key={label} role="tab" aria-selected={direct === v} onClick={() => onChange(v)}
          className={`flex h-10 items-center justify-center gap-2 rounded-lg text-[13.5px] font-medium transition ${direct === v ? 'bg-panel-solid text-fg shadow-sm' : 'text-muted hover:text-fg'}`}>
          <Icon className="h-4 w-4" /> {label}
        </button>
      ))}
    </div>
  );
}

function Code({ n, title, note, qr, done }) {
  return (
    <div className="flex flex-col items-center text-center">
      <div className="relative rounded-2xl bg-white p-2.5">
        <img src={qr} alt={title} className={`h-[148px] w-[148px] transition ${done ? 'opacity-15' : ''}`} />
        {done && <span className="absolute inset-0 grid place-items-center"><span className="grid h-14 w-14 place-items-center rounded-full bg-good text-white"><Check className="h-7 w-7" strokeWidth={2.6} /></span></span>}
      </div>
      <div className="mt-3 text-[14px] font-semibold"><span className="text-accent">{n}.</span> <span>{title}</span></div>
      <p className="mt-0.5 max-w-[190px] text-[12.5px] leading-relaxed text-muted">{note}</p>
    </div>
  );
}

export function DirectWifi() {
  const [w, setW] = useOwnWifi();
  if (!w) return <div className="grid h-64 place-items-center"><Loader2 className="h-6 w-6 animate-spin text-faint" /></div>;
  if (!w.on) return (
    <div className="flex min-h-[270px] flex-col items-center justify-center text-center">
      <Wifi className="h-11 w-11 text-accent" strokeWidth={1.6} />
      <div className="mt-4 text-[16px] font-semibold">Connect the phone straight to this PC</div>
      <p className="mt-1.5 max-w-[350px] text-[13.5px] leading-relaxed text-muted">This PC makes its own Wi-Fi. No router, no internet and no mobile data needed.</p>
      {w.error && <p role="alert" className="mt-3 flex max-w-[360px] items-start gap-2 text-left text-[13px] text-bad"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{w.error}</span></p>}
      {w.sharing && !w.busy && <p className="mt-2 max-w-[360px] text-[12.5px] leading-relaxed text-muted">Phones using it now will lose that connection.</p>}
      <Button variant="primary" className="mt-5 !h-11 !px-5" disabled={w.busy} onClick={async () => setW(await api.ownWifi(w.sharing ? 'replace' : 'start'))}>
        {w.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />} {w.busy ? 'Starting…' : w.sharing ? 'Turn it off and continue' : w.error ? 'Try again' : 'Start this PC’s Wi-Fi'}
      </Button>
    </div>
  );
  return (
    <div>
      <div className="grid grid-cols-2 gap-4">
        <Code n={1} title="Join this PC’s Wi-Fi" note="In the DropWave app tap Scan the PC’s code. Or use the phone’s camera." qr={w.qrWifi} done={w.joined > 0 || w.connected > 0} />
        <Code n={2} title="Open DropWave" note="Only without the app. If the phone says there’s no internet, stay connected." qr={w.qrLink} done={w.connected > 0} />
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-3.5 text-[13px]">
        <div className="min-w-0 text-muted"><span>Wi-Fi</span> <b className="select-text text-fg" data-no-translate>{w.ssid}</b> <span className="mx-1 text-faint">·</span> <span>Password</span> <b className="select-text text-fg tabular" data-no-translate>{w.pass}</b></div>
        <Button onClick={async () => setW(await api.ownWifi('stop'))}>Turn off</Button>
      </div>
    </div>
  );
}

// While it is on, a quiet line at the top of every page, so it is never left on by accident.
export function OwnWifiBar({ onOpen }) {
  const [w] = useOwnWifi();
  if (!w?.on) return null;
  return (
    <div className="flex h-10 shrink-0 items-center gap-2.5 rounded-xl border border-accent/30 bg-accent/10 pl-3.5 pr-1.5 text-[13px]">
      <Wifi className="h-4 w-4 shrink-0 text-accent" />
      <span className="font-medium">This PC’s Wi-Fi is on</span>
      <span className="truncate text-muted" data-no-translate>{w.ssid}</span>
      {(w.connected || w.joined) > 0 && <span className="flex items-center gap-1 text-good"><Check className="h-3.5 w-3.5" /><span>Phone connected</span></span>}
      <span className="ml-auto flex gap-1"><Button className="!h-7" onClick={onOpen}>Show the codes</Button><Button className="!h-7" onClick={() => api.ownWifi('stop')}>Turn off</Button></span>
    </div>
  );
}
