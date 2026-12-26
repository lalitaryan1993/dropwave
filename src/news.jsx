// "What's new" on the PC: once after an update, and any time from Settings or Ctrl+K.
// The lines themselves are in electron/web/news.js, shared with the phone.
import { Mic, Bot, Wifi, Zap, CirclePause, SlidersHorizontal, Activity, Sparkles, LifeBuoy, MonitorSmartphone, Radio, Video } from 'lucide-react';
import '../electron/web/news.js';
import { Button, Modal } from './components.jsx';
import { ToolIcon } from './hub.jsx';

const ICONS = { wifi: Wifi, bolt: Zap, pause: CirclePause, gear: SlidersHorizontal, chart: Activity, look: Sparkles, disc: LifeBuoy, screens: MonitorSmartphone, live: Radio, cam: Video, mic: Mic, bot: Bot, ring: LifeBuoy };
export const newsDue = (version, seen) => !!window.DWNews.due('pc', version, seen);
export const hasNews = (version) => !!window.DWNews.entry('pc', version);

export function WhatsNew({ version, onClose }) {
  const e = window.DWNews.entry('pc', version);
  if (!e) return null;
  return (
    <Modal onClose={onClose}>
      <div role="dialog" aria-label="What’s new">
        <h2 className="font-display text-[24px] font-semibold tracking-tight">What’s new</h2>
        <div className="mt-0.5 text-[13px] text-muted">{`Version ${e.version}`}</div>
        <div className="my-5 space-y-4">
          {e.items.map(([ic, hue, t, s]) => (
            <div key={t} className="flex gap-3.5">
              <ToolIcon Icon={ICONS[ic]} hue={hue} size={42} />
              <div className="min-w-0"><div className="text-[14.5px] font-semibold">{t}</div><p className="mt-0.5 text-[13px] leading-relaxed text-muted">{s}</p></div>
            </div>
          ))}
        </div>
        <Button variant="primary" className="!h-11 w-full justify-center !text-[14px]" autoFocus onClick={onClose}>Got it</Button>
      </div>
    </Modal>
  );
}
