// Home: DropWave as a set of everyday tools. A search that filters every tool, four quick actions,
// the tools in groups (phone on PC, send & share, TV, shop & paperwork, phone as remote, coming
// next), and on the right the phone at a glance: battery, its latest notifications, the print counter.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Gauge, LifeBuoy, Cctv,
  Search, HeartPulse, Bell, Images, MessageSquareText, Contact, LayoutGrid, FolderTree, MonitorSmartphone, AppWindow, Video, Camera, BellRing,
  Send, MessagesSquare, FolderOpen, History, Plus, Tv, Cast, Printer, Store, MousePointer2, Grid2x2Plus, Mic, Power,
  Heart, PartyPopper, FileSignature, Eraser, Megaphone, ListTodo, NotebookPen, QrCode, Smartphone, Upload, ChevronRight, Copy, Check, ShieldCheck, Stethoscope, Sparkles, RotateCw,
  ReceiptIndianRupee, Star, Bot,
} from 'lucide-react';
import { api, timeAgo } from './lib.js';
import { Avatar } from './components.jsx';
import { GharGlance } from './ghar.jsx';
import { HisabGlance } from './hisab.jsx';
import { BillsGlance } from './bills.jsx';
import { KIT_TOOLS, KIT_GROUPS } from './kit/tools.js';
import { DropAnything, openKit, useFavourites } from './kit.jsx';
import { PhoneArt, MediaCard, phoneActions, NotifRow, TimelineCard } from './home.jsx';
import { ControlsCard, CameraCard, MicCard } from './phonetools.jsx';
import { RecentCalls } from './phonecalls.jsx';

const err = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// Category colours: fixed hues so a tool is always the same colour, in every style and accent.
const HUE = { home: '#c4562f', phone: '#2f6bff', share: '#0ea37a', tv: '#7a4dff', work: '#d4930b', remote: '#e0663a', pc: '#0d9488', soon: '#c27a00', setup: '#64748b', kit: '#e5484d' };

/** Every tool on Home, in groups. `go` = a page in the app, `run` = an action. */
export function useTools({ phones, selected, printNew, onGo, onConnect, onAdd, onCheck, toast }) {
  const phone = phones[selected] || Object.values(phones)[0] || null;
  return useMemo(() => {
    const needPhone = (fn) => () => (phone ? fn(phone).catch?.((e) => toast(err(e), 'error')) : (toast('Connect the DropWave Android app first'), onConnect()));
    const onPhone = (where) => () => toast(`On your phone: DropWave › ${where}`);
    return [
      { id: 'home', name: 'Family', hue: HUE.home, tools: [
        { id: 'intercom', name: 'Intercom', Icon: Megaphone, go: 'ghar', keys: 'ghar announce khana tayyar sabko bolo family call everyone voice' },
        { id: 'board', name: 'Family board', Icon: ListTodo, go: 'ghar', keys: 'shopping list saman todo notes family tv board' },
        { id: 'homecam', name: 'Home camera', Icon: Cctv, go: 'homecam', keys: 'cctv camera security baby monitor pet dukaan shop old phone purana recording nigrani video' },
        { id: 'hisab', name: 'Daily register', Icon: NotebookPen, go: 'hisab', keys: 'hisab doodh milk maid kaamwali newspaper akhbaar water can tuition register bill month dairy' },
        { id: 'bills', name: 'Bills and recharges', Icon: ReceiptIndianRupee, go: 'bills', keys: 'bill bills recharge electricity bijli mobile jio airtel dth wifi rent kiraya emi loan insurance fees reminder due' },
      ] },
      { id: 'phone', name: 'Phone on PC', hi: 'फ़ोन, PC पर', hue: HUE.phone, tools: [
        { id: 'phone', name: 'My phone', Icon: Smartphone, go: 'phone', keys: 'home dashboard battery music notifications' },
        { id: 'photos', name: 'Photos', Icon: Images, go: 'photos', keys: 'gallery pictures videos backup' },
        { id: 'messages', name: 'Messages', Icon: MessageSquareText, go: 'messages', keys: 'sms text otp' },
        { id: 'contacts', name: 'Contacts', Icon: Contact, go: 'contacts', keys: 'call dial number' },
        { id: 'apps', name: 'Apps', Icon: LayoutGrid, go: 'apps', keys: 'apk install uninstall' },
        { id: 'files', name: 'Phone files', Icon: FolderTree, go: 'files', keys: 'storage folder' },
        { id: 'mirror', name: 'Phone screen', Icon: MonitorSmartphone, run: needPhone((p) => api.mirrorStart(p.id)), keys: 'mirror cast control' },
        { id: 'screen2', name: 'Second screen', Icon: AppWindow, run: () => api.screenOpen(phone?.name || ''), keys: 'extend extended monitor desktop display dex big screen mouse keyboard' },
        { id: 'broken', name: 'Broken-screen kit', Icon: LifeBuoy, go: 'broken', keys: 'broken cracked smashed dead black screen phone toot gaya tuta display recover rescue data unlock usb debugging' },
        { id: 'webcam', name: 'Webcam', Icon: Video, run: needPhone((p) => api.webcamStart(p.id, false)), keys: 'camera video call meet zoom' },
        { id: 'camera', name: 'Take photo', Icon: Camera, run: needPhone((p) => api.cameraTake(p.id, 'photo')), keys: 'camera scan picture document' },
        { id: 'find', name: phone?.ringing ? 'Stop ringing' : 'Find phone', Icon: BellRing, run: needPhone((p) => api.phoneCmd(p.id, { type: 'ring', on: !p.ringing })), keys: 'ring lost silent' },
      ] },
      { id: 'share', name: 'Send & share', hi: 'भेजें और शेयर', hue: HUE.share, tools: [
        { id: 'nearby', name: 'Send files', Icon: Send, go: 'nearby', keys: 'transfer share drop nearby devices' },
        { id: 'rescue', name: 'Storage rescue', Icon: Eraser, run: onPhone('Storage rescue'), keys: 'phone storage full space clean free backup whatsapp videos' },
        { id: 'chats', name: 'Chats', Icon: MessagesSquare, go: 'chats', keys: 'message text pc call' },
        { id: 'received', name: 'Received files', Icon: FolderOpen, run: () => api.openSaveDir(), keys: 'downloads folder' },
        { id: 'activity', name: 'Transfers', Icon: History, go: 'activity', keys: 'activity history sent received files viewer' },
        { id: 'add', name: 'Add a PC', Icon: Plus, run: onAdd, keys: 'ip address computer' },
        { id: 'collect', name: 'Event photos', Icon: PartyPopper, go: 'collect', keys: 'wedding shaadi birthday school office trip album guests event function party collect qr' },
      ] },
      { id: 'tv', name: 'TV', hi: 'टीवी', hue: HUE.tv, tools: [
        { id: 'tv', name: 'TV remote', Icon: Tv, run: () => { try { localStorage.setItem('dw_tv_tab', 'remote'); } catch {} onGo('tv'); }, keys: 'android google tv remote' },
        { id: 'cast', name: 'Show on TV', Icon: Cast, run: () => { try { localStorage.setItem('dw_tv_tab', 'cast'); } catch {} onGo('tv'); }, keys: 'cast photos video slideshow' },
      ] },
      { id: 'work', name: 'Shop & paperwork', hi: 'दुकान और कागज़', hue: HUE.work, tools: [
        { id: 'print', name: 'Print shop', Icon: Store, go: 'print', badge: printNew || null, keys: 'counter qr customers print xerox' },
        { id: 'printpc', name: 'Print from phone', Icon: Printer, run: onPhone('Print on PC'), keys: 'pdf printer' },
        { id: 'scan', name: 'Scan to PC', Icon: Upload, run: onPhone('Scan to PC'), keys: 'document scanner pdf' },
        { id: 'codes', name: 'Scan codes', Icon: QrCode, run: onPhone('Scan codes'), keys: 'qr barcode upi wifi' },
        { id: 'exam', name: 'Photo studio', Icon: FileSignature, go: 'exam', keys: 'photo editor edit crop straighten rotate flip brightness filter signature resize kb passport visa id photo print sheet ssc upsc ibps railway rrb pan exam pdf sign form sarkari naukri instagram profile' },
      ] },
      { id: 'remote', name: 'Phone as remote', hi: 'फ़ोन से रिमोट', hue: HUE.remote, tools: [
        { id: 'pad', name: 'Touchpad', Icon: MousePointer2, run: onPhone('Control PC'), keys: 'mouse keyboard' },
        { id: 'deck', name: 'Deck', Icon: Grid2x2Plus, run: onPhone('Deck'), keys: 'shortcuts media buttons' },
        { id: 'dictate', name: 'Dictate', Icon: Mic, run: onPhone('Dictate on PC'), keys: 'voice typing speech' },
        { id: 'power', name: 'Lock & wake', Icon: Power, run: onPhone('Lock PC, Sleep, Wake PC'), keys: 'sleep wake lock shutdown' },
      ] },
      { id: 'pc', name: 'This PC', hue: HUE.pc, tools: [
        { id: 'care', name: 'PC Care', Icon: HeartPulse, go: 'care', keys: 'slow fast speed up ram memory clean cleaner startup services junk cache temp boost hang optimise optimize saaf safai tez' },
        { id: 'monitor', name: 'PC monitor', Icon: Gauge, go: 'monitor', keys: 'ram memory cpu network speed internet task manager clean boost fast slow hang close apps widget floating' },
        { id: 'voice', name: 'Talk to DropWave', Icon: Mic, go: 'voice', keys: 'voice command speak mic hey hands free bolo awaaz alexa assistant' },
        { id: 'ai', name: 'AI apps', Icon: Bot, go: 'ai', keys: 'mcp claude cursor vs code chatgpt agent assistant connect ai' },
      ] },
      { id: 'kit', name: 'File tools', hue: HUE.kit, tools: KIT_TOOLS.map((t) => ({
        id: `kit-${t.id}`, kit: t.id, name: t.name, Icon: t.Icon, hue: KIT_GROUPS.find((g) => g.id === t.group).hue, run: () => openKit(onGo, t.id), keys: `${t.sub} ${t.keys}`,
      })) },
      { id: 'setup', name: 'Set up', hi: 'सेटअप', hue: HUE.setup, hidden: true, tools: [
        { id: 'connect', name: 'Connect phone or TV', Icon: QrCode, run: onConnect, keys: 'pair pin qr' },
        { id: 'check', name: 'Network check', Icon: Stethoscope, run: onCheck, keys: 'firewall fix doctor' },
      ] },
    ];
  }, [phone, printNew, onGo, onConnect, onAdd, onCheck, toast]);
}

/** A tool's icon in its tinted square. */
export function ToolIcon({ Icon, hue, size = 46, soon, className = '' }) {
  return (
    <span style={{ '--h': hue, width: size, height: size }}
      className={`tool-ic grid shrink-0 place-items-center rounded-[15px] ${soon ? 'soon' : ''} ${className}`}>
      <Icon className="h-[21px] w-[21px]" strokeWidth={1.9} />
    </span>
  );
}

function Tile({ t, hue, soon, onOpen }) {
  return (
    <button onClick={() => onOpen(t)} title={t.name}
      className="no-drag group relative flex flex-col items-center gap-2 rounded-2xl px-1 py-2 text-center outline-none transition hover:bg-[var(--line)] focus-visible:bg-[var(--line)]">
      <span className="relative transition-transform duration-150 group-hover:-translate-y-0.5 group-active:scale-95">
        <ToolIcon Icon={t.Icon} hue={t.hue || hue} soon={soon} />
        {t.badge && <span className="absolute -right-1.5 -top-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-bad px-1 text-[10.5px] font-bold text-white tabular">{t.badge}</span>}
      </span>
      <span className="line-clamp-2 text-[12px] font-medium leading-tight text-fg/85">{t.name}</span>
    </button>
  );
}

function Group({ g, cols, onOpen }) {
  return (
    <section style={{ '--h': g.hue }} className="hue-card flex h-full flex-col rounded-[20px] border border-line bg-raised/70 px-3.5 pb-3 pt-3.5">
      <h2 className="mb-1.5 flex items-center gap-2 px-1 text-[13px] font-semibold">
        <span className="h-2 w-2 rounded-[3px]" style={{ background: g.hue }} />
        {g.name}
        {g.soon && <span className="rounded-md bg-[color-mix(in_srgb,var(--warn)_16%,transparent)] px-1.5 py-px text-[9.5px] font-bold tracking-[0.06em] text-warn">COMING</span>}
      </h2>
      <div className="grid flex-1 content-start gap-x-1 gap-y-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
        {g.tools.map((t) => <Tile key={t.id} t={t} hue={g.hue} soon={g.soon} onOpen={onOpen} />)}
      </div>
    </section>
  );
}

// What this PC itself can do. Rows, not tiles: these names alone do not say what you get.
const PC_SUB = { care: 'What slows this PC down, and how to fix it', monitor: 'RAM, network speed and heavy apps, always in sight', voice: 'Say it, and your phone or TV does it', ai: 'Let Claude, Cursor or VS Code use DropWave', check: 'Phone or TV not showing up? Find out why' };
function PcCard({ tools, hue, onOpen }) {
  const [voice, setVoice] = useState(null);
  useEffect(() => { api.voiceState().then(setVoice).catch(() => {}); return api.onVoice(setVoice); }, []);
  const tag = (id) => (id !== 'voice' || !voice ? null : !voice.pack.asr ? 'Extra module' : voice.on ? 'On' : null);
  return (
    <section data-pc style={{ '--h': hue }} className="hue-card rounded-[20px] border border-line bg-raised/70 px-2 pb-2 pt-3.5">
      <h2 className="mb-1 flex items-center gap-2 px-2.5 text-[13px] font-semibold"><span className="h-2 w-2 rounded-[3px]" style={{ background: hue }} />This PC</h2>
      <div className="grid gap-x-2 gap-y-0.5 [grid-template-columns:repeat(2,minmax(0,1fr))] max-[760px]:[grid-template-columns:minmax(0,1fr)] [&>:first-child:nth-last-child(odd)]:col-span-full">{tools.map((t) => (
        <button key={t.id} onClick={() => onOpen(t)} className="no-drag flex w-full items-center gap-3 rounded-2xl p-2 text-left outline-none transition hover:bg-[var(--line)] focus-visible:bg-[var(--line)]">
          <ToolIcon Icon={t.Icon} hue={hue} size={40} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2 text-[13px] font-semibold"><span className="truncate">{t.name}</span>{tag(t.id) && <span className={`shrink-0 rounded-md px-1.5 py-px text-[10.5px] font-semibold ${tag(t.id) === 'On' ? 'bg-good/15 text-good' : 'bg-[var(--line)] text-muted'}`}>{tag(t.id)}</span>}</span>
            <span className="block text-[11.5px] leading-snug text-muted">{PC_SUB[t.id]}</span>
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-faint" />
        </button>
      ))}</div>
    </section>
  );
}

export function Hub({ me, phones, peers, timeline, history, selected, onSelect, onPick, onCall, groups, onOpen, onGo, onConnect, onPalette, printNew, update, toast }) {
  const [q, setQ] = useState('');
  const input = useRef(null);
  const phone = phones[selected] || Object.values(phones)[0] || null;
  const devices = Object.keys(phones).length + peers.filter((p) => !phones[p.id]).length;

  const found = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!s) return null;
    return groups.flatMap((g) => g.tools.filter((t) => `${t.name} ${g.name} ${t.keys || ''}`.toLowerCase().includes(s)).map((t) => ({ t, g })));
  }, [q, groups]);
  const byId = Object.fromEntries(groups.map((g) => [g.id, g]));
  const fav = JSON.parse(useFavourites());
  const favTools = (byId.kit?.tools || []).filter((t) => fav.includes(t.kit));

  const [use] = useState(usedNow); // read once, so nothing moves while you look at it
  const most = groups.flatMap((g) => g.tools.map((t) => ({ ...t, hue: t.hue || g.hue })))
    .filter((t) => use[t.id] > 1.5 && !fav.includes(t.kit) && !(phone && ON_STAGE.includes(t.id))).sort((a, b) => use[b.id] - use[a.id]).slice(0, 8);

  const ring = () => (phone ? api.phoneCmd(phone.id, { type: 'ring', on: !phone.ringing }).catch((e) => toast(err(e), 'error')) : onConnect());
  const quick = [
    { Icon: Send, title: 'Send files', sub: 'Drop on any device', run: () => onGo('nearby') },
    { Icon: MonitorSmartphone, title: 'Phone screen', sub: 'See and control it', run: () => (phone ? api.mirrorStart(phone.id).catch((e) => toast(err(e), 'error')) : onConnect()) },
    { Icon: BellRing, title: phone?.ringing ? 'Stop ringing' : 'Find my phone', sub: 'Rings even on silent', run: ring },
    { Icon: QrCode, title: 'Connect', sub: 'A phone or a TV', run: onConnect },
  ];

  return (
    <div className="h-full overflow-auto px-7 pb-7 pt-6">
      {/* greeting + search */}
      <div className="flex flex-wrap items-center gap-4">
        <div className="min-w-0 flex-1">
          <h1 className="font-display text-[26px] font-semibold tracking-tight">{greeting()}</h1>
          <p className="mt-0.5 text-[13px] text-muted">
            <span>{devices ? `${devices} ${devices === 1 ? 'device' : 'devices'} on this Wi-Fi` : 'No devices yet'}</span> · <span>Nothing leaves your network</span>
          </p>
        </div>
        <label className="no-drag flex h-11 w-[min(420px,100%)] items-center gap-2.5 rounded-[14px] border border-line bg-raised px-3.5 text-[13.5px] shadow-sm transition focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--glow)]">
          <Search className="h-[18px] w-[18px] shrink-0 text-faint" />
          <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search tools…"
            onKeyDown={(e) => {
              if (e.key === 'Escape') setQ('');
              if (e.key === 'Enter' && found?.[0]) { onOpen(found[0].t); setQ(''); }
            }}
            className="min-w-0 flex-1 bg-transparent text-fg outline-none placeholder:text-faint" />
          <button onClick={onPalette} title="All commands" className="rounded-md border border-line px-1.5 text-[10.5px] text-faint hover:text-fg">Ctrl K</button>
        </label>
      </div>

      {phone && <PhoneStage phone={phone} phones={phones} onSelect={onSelect} onPick={onPick} onCall={onCall} onOpen={() => onGo('phone')} toast={toast} />}

      {/* quick actions, until a phone is here */}
      {!phone && <div className="hub-band relative mt-5 grid grid-cols-4 gap-2 overflow-hidden rounded-[22px] p-3 max-[980px]:grid-cols-2">
        {quick.map(({ Icon, title, sub, run }) => (
          <button key={title} onClick={run}
            className="no-drag relative z-[1] flex items-center gap-3 rounded-2xl p-2.5 text-left transition hover:bg-white/[0.07] active:scale-[0.98]">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-white/[0.08] text-[#7ff0d2]"><Icon className="h-[21px] w-[21px]" /></span>
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-semibold text-white">{title}</span>
              <span className="block truncate text-[11.5px] text-[#aab0d6]">{sub}</span>
            </span>
          </button>
        ))}
      </div>}

      <DropAnything phone={phone} onGo={onGo} onConnect={onConnect} toast={toast} />

      <div className="mt-4 grid gap-4 [grid-template-columns:minmax(0,1fr)_300px] max-[1120px]:[grid-template-columns:minmax(0,1fr)]">
        {/* tools */}
        {found ? (
          <section className="self-start rounded-[20px] border border-line bg-raised/70 p-3.5">
            <h2 className="mb-1.5 px-1 text-[13px] font-semibold">{found.length ? `${found.length} found` : 'No tool found'}</h2>
            {found.length ? (
              <div className="grid gap-1 [grid-template-columns:repeat(auto-fill,minmax(96px,1fr))]">
                {found.map(({ t, g }) => <Tile key={`${g.id}-${t.id}`} t={t} hue={g.hue} soon={g.soon} onOpen={(x) => { onOpen(x); setQ(''); }} />)}
              </div>
            ) : (
              <p className="px-1 pb-2 text-[13px] text-muted">Try “print”, “OTP”, “TV” or “photo”. Press Ctrl K for every command.</p>
            )}
          </section>
        ) : (
          <motion.div initial="a" animate="b" variants={{ b: { transition: { staggerChildren: 0.035 } } }}
            className="grid content-start gap-3.5 [grid-template-columns:repeat(2,minmax(0,1fr))] max-[760px]:[grid-template-columns:minmax(0,1fr)]">
            {most.length > 2 && (
              <motion.section data-most variants={{ a: { opacity: 0, y: 6 }, b: { opacity: 1, y: 0 } }} className="col-span-2 rounded-[20px] border border-line bg-raised/70 px-3.5 pb-3 pt-3.5 max-[760px]:col-span-1">
                <h2 className="mb-1.5 flex items-center gap-2 px-1 text-[13px] font-semibold"><Sparkles className="h-3.5 w-3.5 text-accent" />Used most</h2>
                <div className="grid gap-x-1 gap-y-3 [grid-template-columns:repeat(8,minmax(0,1fr))] max-[760px]:[grid-template-columns:repeat(4,minmax(0,1fr))]">
                  {most.map((t) => <Tile key={t.id} t={t} hue={t.hue} onOpen={onOpen} />)}
                </div>
              </motion.section>
            )}
            {favTools.length > 0 && (
              <motion.section variants={{ a: { opacity: 0, y: 6 }, b: { opacity: 1, y: 0 } }} className="col-span-2 rounded-[20px] border border-line bg-raised/70 px-3.5 pb-3 pt-3.5 max-[760px]:col-span-1">
                <h2 className="mb-1.5 flex items-center gap-2 px-1 text-[13px] font-semibold"><Star className="h-3.5 w-3.5 fill-current text-warn" />Favourites</h2>
                <div className="grid gap-x-1 gap-y-3 [grid-template-columns:repeat(auto-fill,minmax(96px,1fr))]">
                  {favTools.map((t) => <Tile key={t.id} t={t} hue={t.hue} onOpen={onOpen} />)}
                </div>
              </motion.section>
            )}
            {[
              [byId.phone, 5, 'col-span-1 row-span-2 max-[760px]:row-span-1'],
              [byId.share, 5, ''],
              [byId.work, 5, ''],
              [byId.tv, 2, 'col-span-2 max-[760px]:col-span-1'],
              [byId.pc, 2, 'col-span-2 max-[760px]:col-span-1'],
              [byId.kit, 7, 'col-span-2 max-[760px]:col-span-1'],
            ].map(([g, cols, cls]) => (
              <motion.div key={g.id} className={cls} variants={{ a: { opacity: 0, y: 6 }, b: { opacity: 1, y: 0 } }}>
                {g.id === 'tv' ? (
                  <div className="grid h-full gap-3.5 [grid-template-columns:minmax(0,2fr)_minmax(0,3fr)]">
                    <Group g={g} cols={2} onOpen={onOpen} />
                    <Group g={byId.home} cols={4} onOpen={onOpen} />
                  </div>
                ) : g.id === 'phone' ? (
                  <div className="flex h-full flex-col gap-3.5">
                    <div className="flex-1"><Group g={phone ? { ...g, tools: g.tools.filter((t) => !ON_STAGE.includes(t.id)) } : g} cols={phone ? 4 : cols} onOpen={onOpen} /></div>
                    <Group g={byId.remote} cols={4} onOpen={onOpen} />
                  </div>
                ) : g.id === 'pc' ? <PcCard tools={[...byId.pc.tools, byId.setup.tools.find((t) => t.id === 'check')]} hue={byId.pc.hue} onOpen={onOpen} /> : <Group g={g} cols={cols} onOpen={onOpen} />}
              </motion.div>
            ))}
            {phone && <motion.div className="min-w-0" variants={{ a: { opacity: 0, y: 6 }, b: { opacity: 1, y: 0 } }}><MicCard phone={phone} /></motion.div>}
            {phone && <motion.div className="min-w-0" variants={{ a: { opacity: 0, y: 6 }, b: { opacity: 1, y: 0 } }}><RecentCalls phone={phone} /></motion.div>}
          </motion.div>
        )}

        {/* at a glance */}
        <aside className="min-w-0 space-y-3.5">
          {update && <UpdateCard update={update} />}
          {!phone && <ConnectCard onConnect={onConnect} />}
          {phone && <ControlsCard phone={phone} toast={toast} />}
          {phone && <CameraCard phone={phone} toast={toast} />}
          {phone && <LatestNotifs phone={phone} onAll={() => onGo('phone')} toast={toast} />}
          {(history.length > 0 || timeline.length > 0) && <TimelineCard timeline={timeline} history={history} onSeeAll={() => onGo('activity')} max={4} />}
          <GharGlance onOpen={() => onGo('ghar')} toast={toast} />
          <HisabGlance onOpen={() => onGo('hisab')} />
          <BillsGlance onOpen={() => onGo('bills')} />
          {printNew > 0 && (
            <button onClick={() => onGo('print')} className="no-drag hub-band flex w-full items-center gap-3 overflow-hidden rounded-[20px] p-4 text-left">
              <span className="relative z-[1] grid h-10 w-10 place-items-center rounded-[13px] bg-white/10 text-[#ffd27a]"><Store className="h-5 w-5" /></span>
              <span className="relative z-[1] min-w-0 flex-1">
                <span className="block text-[13.5px] font-semibold text-white">Print shop</span>
                <span className="block text-[12px] text-[#aab0d6]">{printNew} {printNew === 1 ? 'file' : 'files'} waiting to print</span>
              </span>
              <ChevronRight className="relative z-[1] h-4 w-4 text-[#aab0d6]" />
            </button>
          )}
          <div className="flex items-center gap-3 rounded-[20px] border border-line bg-raised/70 p-3">
            <Avatar id={me.id} name={me.name} size={34} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13px] font-semibold">{me.name}</div>
              <div className="flex items-center gap-1.5 truncate text-[11.5px] text-faint tabular">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-good shadow-[0_0_8px_var(--good)]" />{me.ips[0] || 'Offline'}
              </div>
            </div>
            <span className="text-[11px] text-faint">This PC</span>
          </div>
        </aside>
      </div>
    </div>
  );
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good evening' : h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

// How often each tool was opened on this PC (older use counts less): the ones used most come first on Home.
const usedNow = () => { try { return JSON.parse(localStorage.getItem('dw_used') || '{}') || {}; } catch { return {}; } };
export function countUse(id) {
  const u = usedNow();
  for (const k in u) u[k] = Math.round(u[k] * 97) / 100;
  u[id] = (u[id] || 0) + 1;
  try { localStorage.setItem('dw_used', JSON.stringify(u)); } catch { /* private storage off */ }
}

// Already big buttons on the stage, so not again in the group below it.
const ON_STAGE = ['mirror', 'screen2', 'camera', 'find'];

// The phone, on top of Home: how it is, everything you do with it most, and what it's playing.
function PhoneStage({ phone, phones, onSelect, onPick, onCall, onOpen, toast }) {
  const s = phone.status || {}, all = Object.values(phones);
  const actions = [
    ...phoneActions({ phone, onPick, onCall, toast }),
    { Icon: Camera, label: 'Take photo', onClick: () => api.cameraTake(phone.id, 'photo').catch((e) => toast(err(e), 'error')) },
  ];
  return (
    <section className="hub-band stage relative mt-5 overflow-hidden rounded-[26px] p-4">
      <div className="relative z-[1] grid items-center gap-5 [grid-template-columns:200px_minmax(0,1fr)_270px] max-[1080px]:[grid-template-columns:190px_minmax(0,1fr)]">
        <button onClick={onOpen} title="Open My phone" className="no-drag flex min-w-0 items-center gap-4 rounded-2xl p-1.5 text-left transition hover:bg-white/[0.05]">
          <PhoneArt battery={s.battery} charging={s.charging} small />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-display text-[17px] font-semibold leading-tight">{phone.name}</span>
            <span className="mt-1.5 flex items-center gap-1.5 text-[11.5px] text-muted"><span className="h-1.5 w-1.5 rounded-full bg-good" />Connected</span>
            <span className="mt-1 flex items-center gap-1.5 text-[11.5px] text-muted"><ShieldCheck className="h-3 w-3 text-good" />Encrypted</span>
          </span>
        </button>
        <div>
          {all.length > 1 && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              {all.map((p) => (
                <button key={p.id} onClick={() => onSelect(p.id)} className={`no-drag h-7 rounded-full px-3 text-[12px] font-medium transition ${p.id === phone.id ? 'bg-white/15 text-white' : 'text-muted hover:text-white'}`}>{p.name}</button>
              ))}
            </div>
          )}
          <div className="grid grid-cols-4 gap-1.5">
            {actions.map(({ Icon, label, sub, onClick, on }) => (
              <button key={label} onClick={onClick} title={sub || label}
                className="no-drag group flex min-w-0 flex-col items-center gap-2 rounded-2xl px-1 py-2.5 transition hover:bg-white/[0.07] active:scale-[.97]">
                <span className={`grid h-11 w-11 place-items-center rounded-[15px] transition-transform duration-150 group-hover:-translate-y-0.5 ${on ? 'bg-[#7ff0d2] text-[#12142e]' : 'bg-white/[0.09] text-[#7ff0d2]'}`}>
                  <Icon className={`h-[21px] w-[21px] ${on ? 'animate-pulse' : ''}`} />
                </span>
                <span className="w-full truncate text-center text-[12px] font-medium text-white">{label}</span>
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-0 max-[1080px]:col-span-2"><MediaCard phone={phone} /></div>
      </div>
    </section>
  );
}

function LatestNotifs({ phone, onAll, toast }) {
  const list = (phone.notifs || []).slice(0, 4);
  return (
    <section data-notifs className="rounded-[20px] border border-line bg-raised/70 p-3">
      <div className="mb-2 flex items-center justify-between px-1">
        <h3 className="text-[13px] font-semibold">From your phone</h3>
        <button onClick={onAll} className="no-drag text-[11.5px] font-medium text-accent hover:underline">See all</button>
      </div>
      {!list.length ? (
        <p className="px-1 py-2 text-[12.5px] text-muted">{phone.status?.notifAccess === false ? 'Turn on notification access on the phone' : 'No notifications. You’re all caught up.'}</p>
      ) : <div className="space-y-2"><AnimatePresence initial={false}>{list.map((n) => <NotifRow key={n.key} phone={phone} n={n} toast={toast} />)}</AnimatePresence></div>}
    </section>
  );
}

function ConnectCard({ onConnect }) {
  return (
    <section className="relative overflow-hidden rounded-[20px] border border-line bg-raised/70 p-4">
      <ToolIcon Icon={Smartphone} hue={HUE.phone} size={42} />
      <div className="mt-3 text-[14.5px] font-semibold">Bring your phone here</div>
      <p className="mt-1 text-[12.5px] text-muted">Install DropWave on Android and scan the code. Notifications, photos, calls and SMS show up on this PC.</p>
      <button onClick={onConnect} className="no-drag mt-3.5 flex h-9 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[13px] font-semibold text-white transition hover:brightness-110">
        <QrCode className="h-4 w-4" /> Connect phone
      </button>
    </section>
  );
}

function UpdateCard({ update }) {
  return (
    <section className="rounded-[20px] border border-accent/40 bg-accent/10 p-3.5">
      <div className="flex items-center gap-2 text-[12.5px] font-semibold">
        <Sparkles className="h-4 w-4 text-accent" />
        {update.state === 'ready' ? `DropWave ${update.version} is ready` : `Downloading update… ${update.percent || 0}%`}
      </div>
      {update.state === 'ready' && (
        <button onClick={() => api.installUpdate()} className="no-drag mt-2.5 flex h-8 w-full items-center justify-center gap-2 rounded-xl bg-accent text-[12.5px] font-semibold text-white">
          <RotateCw className="h-3.5 w-3.5" /> Restart to update
        </button>
      )}
    </section>
  );
}
