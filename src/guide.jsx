// The first-time guide: opens once after a new install, and any time from Settings or Ctrl+K.
// Language and name, the phone connected for real (live QR), how sending works, and a list of
// "I want to…" that opens the right tool.
import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Images, MonitorSmartphone, Store, FileSignature, FileStack, Megaphone, NotebookPen, ReceiptIndianRupee, Tv, Check, X, ArrowLeft, ArrowRight,
  MousePointerClick, FolderOpen, Share2, Command, PanelBottomClose, BookOpen, Loader2, File as FileIcon, Monitor, Smartphone,
} from 'lucide-react';
import { api } from './lib.js';
import { Button } from './components.jsx';
import { ToolIcon } from './hub.jsx';
import { WifiSwitch, DirectWifi } from './ownwifi.jsx';
import appIcon from '../build/icon.png';

const GOALS = [
  ['photos', Images, '#2f6bff', 'See my phone’s photos here', 'Photos'],
  ['phone', MonitorSmartphone, '#2f6bff', 'Use my phone from this PC', 'My phone'],
  ['tv', Tv, '#7a4dff', 'Control the TV', 'TV remote'],
  ['kit', FileStack, '#e5484d', 'Join, split or shrink a PDF', 'File tools'],
  ['exam', FileSignature, '#d4930b', 'Make a photo fit a form', 'Photo studio'],
  ['print', Store, '#d4930b', 'Print what customers send', 'Print shop'],
  ['ghar', Megaphone, '#c4562f', 'Call everyone at home', 'Intercom'],
  ['hisab', NotebookPen, '#c4562f', 'Keep the milk and maid register', 'Daily register'],
  ['bills', ReceiptIndianRupee, '#c4562f', 'Remember bills and recharges', 'Bills and recharges'],
];

export function Guide({ me, settings, phones, peers, update, onGo, onClose }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(me?.name || '');
  const box = useRef(null);
  const last = 4;
  const saveName = () => { const n = name.trim(); if (n && n !== me?.name) update({ deviceName: n }); };
  const go = useCallback((to) => setStep(Math.max(0, Math.min(last, to))), []);
  useEffect(() => {
    const k = (e) => {
      if (e.key === 'Escape') onClose();
      else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowRight') setStep((s) => Math.min(last, s + 1));
      else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowLeft') setStep((s) => Math.max(0, s - 1));
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  useEffect(() => { box.current?.focus(); }, [step]);
  const phone = Object.values(phones)[0] || peers.find((p) => ['phone', 'tablet'].includes(p.kind));

  return (
    <motion.div className="fixed inset-x-0 bottom-0 top-11 z-40 grid place-items-center bg-bg p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.18 }}>
      <div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Guide" className="no-drag flex h-full max-h-[620px] w-full max-w-[860px] flex-col !outline-none">
        <div className="flex h-9 shrink-0 items-center justify-between">
          <div className="flex gap-1.5" aria-label={`Step ${step + 1} of ${last + 1}`}>
            {[0, 1, 2, 3, 4].map((i) => <button key={i} onClick={() => go(i)} aria-label={`Step ${i + 1}`} className={`h-1.5 rounded-full transition-all ${i === step ? 'w-8 bg-accent' : 'w-4 bg-[var(--line-strong)] hover:bg-faint'}`} />)}
          </div>
          <Button onClick={onClose}>{step === last ? 'Close' : 'Skip the guide'} <X className="h-4 w-4" /></Button>
        </div>

        <motion.div key={step} initial={{ opacity: 0, x: 14 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.22, ease: 'easeOut' }} className="flex min-h-0 flex-1 flex-col justify-center overflow-y-auto py-4">
          {step === 0 && <Hello name={name} setName={setName} saveName={saveName} lang={settings.language || 'en'} update={update} />}
          {step === 1 && <Connect phone={phone} />}
          {step === 2 && <Sending />}
          {step === 3 && <Goals onPick={(id) => { onClose(); onGo(id); }} />}
          {step === 4 && <Ready />}
        </motion.div>

        <div className="flex h-12 shrink-0 items-center justify-between">
          {step > 0 ? <Button onClick={() => go(step - 1)}><ArrowLeft className="h-4 w-4" /> Back</Button> : <span />}
          <Button variant="primary" className="!h-11 !px-6 !text-[14px]" onClick={() => { if (step === 0) saveName(); step === last ? onClose() : go(step + 1); }}>
            {step === last ? 'Start using DropWave Hub' : step === 1 && !phone ? 'Do this later' : 'Next'} {step < last && <ArrowRight className="h-4 w-4" />}
          </Button>
        </div>
      </div>
    </motion.div>
  );
}

const Title = ({ children, sub }) => (
  <div className="mb-7 text-center">
    <h1 className="font-display text-[30px] font-semibold leading-tight tracking-tight">{children}</h1>
    {sub && <p className="mx-auto mt-2 max-w-[540px] text-[14.5px] leading-relaxed text-muted">{sub}</p>}
  </div>
);

function Hello({ name, setName, saveName, lang, update }) {
  return (
    <div className="flex flex-col items-center">
      <img src={appIcon} alt="" className="mb-5 h-20 w-20" draggable={false} />
      <Title sub="Your phone, PC and TV work together here. This guide takes about a minute.">Welcome to DropWave Hub</Title>
      <div className="w-full max-w-[400px] space-y-5">
        <div>
          <div className="mb-2 text-[13px] font-semibold text-muted">Language</div>
          <div className="grid grid-cols-2 gap-2.5" data-no-translate>
            {[['en', 'English'], ['hi', 'हिन्दी']].map(([id, l]) => (
              <button key={id} onClick={() => update({ language: id })} aria-pressed={lang === id}
                className={`flex h-12 items-center justify-center gap-2 rounded-xl border text-[15px] font-medium transition ${lang === id ? 'border-accent bg-accent/10 text-fg' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}>
                {lang === id && <Check className="h-4 w-4 text-accent" />}{l}
              </button>
            ))}
          </div>
        </div>
        <label className="block">
          <span className="mb-2 block text-[13px] font-semibold text-muted">This PC’s name, as your other devices see it</span>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} maxLength={40}
            className="h-12 w-full rounded-xl border border-line bg-raised px-4 text-[15px] outline-none focus:border-accent" />
        </label>
      </div>
    </div>
  );
}

function Connect({ phone }) {
  const [info, setInfo] = useState(null);
  const [direct, setDirect] = useState(null);
  useEffect(() => { api.webQr().then(setInfo).catch(() => setInfo({})); }, []);
  if (phone) return (
    <div className="flex flex-col items-center">
      <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 380, damping: 22 }}
        className="mb-6 grid h-20 w-20 place-items-center rounded-full bg-good text-white"><Check className="h-10 w-10" strokeWidth={2.6} /></motion.div>
      <Title sub="It shows up by itself from now on, whenever both are on the same Wi-Fi.">Your phone is connected</Title>
      <div className="rounded-full border border-line bg-raised px-4 py-2 text-[14px] font-medium">{phone.name}</div>
    </div>
  );
  const way = direct ?? !!info?.offline;
  return (
    <>
      <Title>Connect your phone</Title>
      <div className="mx-auto -mt-2 mb-6 w-[340px]"><WifiSwitch direct={way} onChange={setDirect} /></div>
      {way ? <div className="mx-auto w-full max-w-[430px]"><DirectWifi /></div> : <div className="mx-auto flex items-center gap-10">
        <div className="grid h-[212px] w-[212px] shrink-0 place-items-center rounded-3xl bg-white p-4 text-[13px] text-black/60">
          {!info ? <Loader2 className="h-6 w-6 animate-spin" /> : info.enabled && info.qr ? <img src={info.qr} alt="QR code" className="h-full w-full" /> : 'No network'}
        </div>
        <ol className="max-w-[360px] space-y-4 text-[14.5px] leading-relaxed">
          {['With the phone on the same Wi-Fi, point its camera at this code', 'Open the link it shows', 'DropWave opens in the phone’s browser. That’s it.'].map((t, i) => (
            <li key={t} className="flex gap-3"><span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent/15 text-[13px] font-bold text-accent">{i + 1}</span><span className="pt-0.5">{t}</span></li>
          ))}
          <li className="border-t border-line pt-4 text-[13.5px] text-muted">On Android, the DropWave Hub app does more: photos, calls, notifications and the phone’s screen. In the app, tap Scan for PCs.</li>
          {info?.pin && <li className="text-[13.5px] text-muted"><span>If it asks for a PIN:</span> <b className="ml-1 text-[17px] tracking-[.16em] text-fg tabular">{info.pin}</b></li>}
        </ol>
      </div>}
    </>
  );
}

function Sending() {
  const ways = [
    [MousePointerClick, 'Drag a file onto a device', 'Open Send files and drop it on the phone, TV or PC.'],
    [FolderOpen, 'Or choose files', 'Click a device and pick as many as you like, whole folders too.'],
    [Share2, 'From the phone', 'In the gallery tap Share, then DropWave.'],
  ];
  return (
    <>
      <Title sub="Any size, at full quality. Pause when you like. If the Wi-Fi drops, it goes on from where it stopped.">Send anything, both ways</Title>
      <div className="relative mx-auto mb-9 flex h-24 w-[420px] items-center justify-between" aria-hidden="true">
        <div className="absolute inset-x-20 top-1/2 border-t-2 border-dashed border-line-strong" />
        <span className="z-10 grid h-20 w-20 place-items-center rounded-3xl border border-line bg-raised"><Monitor className="h-9 w-9 text-accent" strokeWidth={1.7} /></span>
        <motion.span className="absolute left-[86px] z-10 grid h-11 w-11 place-items-center rounded-xl bg-accent text-white"
          animate={{ x: [0, 204], opacity: [0, 1, 1, 0] }} transition={{ duration: 1.9, ease: 'easeInOut', repeat: Infinity, repeatType: 'reverse', repeatDelay: 0.5, times: [0, 0.15, 0.85, 1] }}><FileIcon className="h-5 w-5" /></motion.span>
        <span className="z-10 grid h-20 w-20 place-items-center rounded-3xl border border-line bg-raised"><Smartphone className="h-9 w-9 text-accent" strokeWidth={1.7} /></span>
      </div>
      <div className="grid grid-cols-3 gap-6">
        {ways.map(([Icon, t, s]) => <div key={t}><Icon className="mb-2.5 h-6 w-6 text-accent" strokeWidth={1.9} /><div className="text-[14.5px] font-semibold">{t}</div><p className="mt-1 text-[13.5px] leading-relaxed text-muted">{s}</p></div>)}
      </div>
    </>
  );
}

function Goals({ onPick }) {
  return (
    <>
      <Title sub="Pick one to open it now. Everything is on the Home screen too.">What would you like to do?</Title>
      <div className="grid grid-cols-3 gap-2.5">
        {GOALS.map(([id, Icon, hue, want, tool]) => (
          <button key={id} onClick={() => onPick(id)} className="flex min-h-[76px] items-center gap-3 rounded-2xl border border-line bg-raised/70 px-3.5 py-3 text-left transition hover:border-accent focus-visible:border-accent">
            <ToolIcon Icon={Icon} hue={hue} size={42} />
            <span className="min-w-0"><span className="block text-[14px] font-semibold leading-snug">{want}</span><span className="mt-0.5 block text-[12.5px] text-muted">{tool}</span></span>
          </button>
        ))}
      </div>
    </>
  );
}

function Ready() {
  const tips = [
    [Command, 'Ctrl + K finds everything', 'Type what you want: a tool, a device or a setting.'],
    [PanelBottomClose, 'Closing keeps it running', 'DropWave waits near the clock, so files can arrive any time. Right-click its icon to quit.'],
    [BookOpen, 'See this guide again', 'Settings › Show the guide.'],
  ];
  return (
    <>
      <Title sub="Three things worth knowing.">You’re all set</Title>
      <div className="mx-auto w-full max-w-[520px] divide-y divide-[var(--line)]">
        {tips.map(([Icon, t, s]) => <div key={t} className="flex gap-4 py-4"><Icon className="mt-0.5 h-6 w-6 shrink-0 text-accent" strokeWidth={1.9} /><div><div className="text-[15px] font-semibold">{t}</div><p className="mt-0.5 text-[13.5px] leading-relaxed text-muted">{s}</p></div></div>)}
      </div>
    </>
  );
}
