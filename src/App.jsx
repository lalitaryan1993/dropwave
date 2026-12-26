import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Gauge,
  LifeBuoy, HeartPulse, Cctv, Bot, Mic, Radar as RadarIcon, History, Settings as SettingsIcon, FolderOpen, Plus, Trash2, Sun, Moon, MonitorSmartphone,
  ShieldCheck, X, Pencil, Check, ArrowUpRight, ArrowDownLeft, Inbox, UploadCloud, QrCode, RefreshCw,
  Stethoscope, Loader2, Info, AlertTriangle, Sparkles, RotateCw, MessagesSquare, House, Command, BellRing,
  Send, FolderUp, ClipboardCopy, Phone, Video, MessageSquare, Smartphone, Palette, Download, Images, MessageSquareText, FolderTree,
  Contact, LayoutGrid, Camera, Usb, Wifi, Globe2, Tv, ExternalLink, Printer, PartyPopper, FileSignature, Megaphone, NotebookPen,
  ReceiptIndianRupee, Wrench, BookOpen,
} from 'lucide-react';
import { TvView } from './tv.jsx';
import { PrintShopView, printChime } from './printshop.jsx';
import { CollectView } from './collect.jsx';
import { ExamView } from './exam.jsx';
import { GharView, GharAnnounceLayer } from './ghar.jsx';
import { HisabView } from './hisab.jsx';
import { Guide } from './guide.jsx';
import { WhatsNew, hasNews, newsDue } from './news.jsx';
import { OwnWifiBar } from './ownwifi.jsx';
import { PageGuard } from './guard.jsx';
import { MonitorView, MonitorSettings } from './monitor.jsx';
import { AiView, AiAsk } from './ai.jsx';
import { VoiceView, VoicePill } from './voice.jsx';
import { BrokenView } from './broken.jsx';
import { HomeCamView } from './homecam.jsx';
import { CareView } from './care.jsx';
import { BillsView } from './bills.jsx';
import { KitView, openKit } from './kit.jsx';
import { KIT_TOOLS } from './kit/tools.js';
import { api, fmtSize } from './lib.js';
import appIcon from '../electron/web/icon-192.png';
import { Avatar, Button, DeviceCard, Radar, TransferRow, IncomingModal, AddDeviceModal, PhoneModal, SendToModal, Toasts } from './components.jsx';
import { Orbit } from './orbit.jsx';
import { ChatsView } from './chat.jsx';
import { useCalls, CallLayer } from './call.jsx';
import { Home, usePhones, RemoteAskModal, RemotePill } from './home.jsx';
import { CommandPalette } from './palette.jsx';
import { PhotosView } from './photos.jsx';
import { MessagesView } from './messages.jsx';
import { FilesView } from './files.jsx';
import { ContactsView } from './contacts.jsx';
import { AppsView } from './apps.jsx';
import { CallBanner } from './phonecalls.jsx';
import { Hub, useTools, ToolIcon, countUse } from './hub.jsx';
import { TransfersView } from './transfers.jsx';

// DropWave's page in the Microsoft Store (the Store copy updates from there).
const STORE_URL = 'https://apps.microsoft.com/detail/9MT1LJ95VB1H';

const cleanErr = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');

// Accent colour themes (Settings > Appearance)
const ACCENTS = [
  ['wave', 'Wave', '#6d5dfc', '#19b5d8'],
  ['ocean', 'Ocean', '#0a84ff', '#14c8b4'],
  ['sunset', 'Sunset', '#f2555a', '#f7a325'],
  ['forest', 'Forest', '#16a34a', '#84cc16'],
  ['graphite', 'Graphite', '#3f4656', '#8a94a8'],
];

// Looks (Settings > Appearance > Style). Each works in light and dark; preview = [light bg, dark bg, card].
const STYLES = [
  ['aurora', 'Glass', 'See-through cards over soft light', ['#f5f6fa', '#0b0d14', '#6d5dfc']],
  ['frost', 'Frost', 'See-through, over your Windows backdrop', ['#dfe6f2', '#1c2230', '#8fb3e8']],
  ['petal', 'Petal', 'Soft and colourful', ['#fff3f4', '#170c13', '#e5486e']],
  ['ink', 'Ink', 'Black on paper, no glow', ['#f3f0e8', '#121212', '#1d1b16']],
  ['dots', 'Dots', 'Warm, with a dot grid', ['#fbf6ec', '#13110d', '#e08a00']],
];

function useTheme(theme, accent, style) {
  useEffect(() => { document.documentElement.dataset.accent = accent || 'wave'; }, [accent]);
  useEffect(() => { document.documentElement.dataset.style = style || 'aurora'; }, [style]);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && mq.matches));
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);
}

export default function App() {
  const [state, setState] = useState(null);
  const [peers, setPeers] = useState([]);
  const [active, setActive] = useState({}); // id -> transfer
  const [history, setHistory] = useState([]);
  const [pending, setPending] = useState([]);
  const [view, setView] = useState('home');
  const [homePhone, setHomePhone] = useState(null);
  const [palette, setPalette] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [showPhone, setShowPhone] = useState(false);
  const [news, setNews] = useState(false); // "What's new" opened by hand
  const [guide, setGuide] = useState(null); // null: only if it was never shown
  const [checkSignal, setCheckSignal] = useState(0); // bump to open Settings and run the network check
  const [update, setUpdate] = useState({ state: 'idle' });
  useEffect(() => {
    api.updateState().then(setUpdate);
    return api.onUpdate((u) => setUpdate((prev) => ({ ...prev, ...u })));
  }, []);
  // Chats
  const [chatList, setChatList] = useState([]);
  const [chatPeer, setChatPeer] = useState(null);
  const where = useRef({ view: 'home', chatPeer: null });
  const openChatWith = useCallback((id) => { setChatPeer(id); setView('chats'); }, []);
  const [toSend, setToSend] = useState(null); // paths from Explorer's "Send with DropWave"
  useEffect(() => {
    api.pendingSend().then((p) => p?.length && setToSend(p));
    return api.onSendRequest((p) => p?.length && setToSend(p));
  }, []);
  // New files to send: their window must not open behind "Connect a phone" (its own link to that window still works).
  useEffect(() => { if (toSend) setShowPhone(false); }, [toSend]);
  const [toasts, setToasts] = useState([]);

  const toast = useCallback((text, kind = 'ok') => {
    const id = Math.random().toString(36).slice(2);
    setToasts((t) => [...t, { id, text, kind }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);
  // Rows outside App (e.g. a transfer's Retry) report errors through this event.
  useEffect(() => {
    const f = (e) => toast(String(e.detail || ''), 'error');
    window.addEventListener('dw-toast', f);
    return () => window.removeEventListener('dw-toast', f);
  }, [toast]);
  const { call, calls, start: startCall } = useCalls(toast);
  const { phones, timeline, asks, remote } = usePhones();
  const [printNew, setPrintNew] = useState(0); // Print shop: jobs waiting to be printed
  useEffect(() => {
    const count = (p) => setPrintNew(p.jobs.filter((j) => j.status === 'new').length);
    api.printState?.().then(count).catch(() => {});
    const offs = [api.onPrint?.((p) => { count(p); if (p.fresh) printChime(); }), api.onPrintOpen?.(() => setView('print')), api.onCollectOpen?.(() => setView('collect'))];
    return () => offs.forEach((f) => f?.());
  }, []);
  useEffect(() => {
    const offs = [
      api.onClipIn(({ peer }) => toast(`Copied from ${peer.name}: paste it anywhere`)),
      api.onOtpCopied?.(({ peer, code }) => toast(`Code ${code} from ${peer.name} is copied. Paste it with Ctrl+V (cleared in a minute)`)),
      api.onOpenHome((id) => { setHomePhone(id); setView('phone'); }),
      api.onPhoneError((e) => toast(e.error, 'error')),
      // Camera: the photo goes to the clipboard too, ready for Ctrl+V.
      api.onCamera((d) => {
        if (d.state !== 'done' || !d.path) return;
        if (d.video) toast('Video saved from the phone');
        else api.cameraCopy(d.path).then((ok) => toast(ok ? 'Photo saved and copied: paste it with Ctrl+V' : 'Photo saved'));
      }),
    ];
    // Ctrl+K (or Ctrl+Alt+Space): command palette
    const key = (e) => {
      if ((e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'k') || (e.ctrlKey && e.altKey && e.code === 'Space')) { e.preventDefault(); setPalette((v) => !v); }
    };
    window.addEventListener('keydown', key);
    return () => { offs.forEach((f) => f()); window.removeEventListener('keydown', key); };
  }, [toast]);

  useEffect(() => {
    api.getState().then((s) => {
      setState(s); setPeers(s.peers); setHistory(s.history); setPending(s.pending);
      setActive(Object.fromEntries(s.transfers.map((t) => [t.id, t])));
    });
    const offs = [
      api.onState((s) => setState(s)),
      api.onPeers(setPeers),
      api.onIncoming((r) => setPending((p) => [...p.filter((x) => x.id !== r.id), r])),
      api.onRequestClosed((id) => setPending((p) => p.filter((x) => x.id !== id))),
      api.onTransfer((t) => {
        const done = ['completed', 'failed', 'rejected', 'cancelled'].includes(t.status);
        setActive((a) => {
          const n = { ...a };
          if (done) delete n[t.id]; else n[t.id] = t;
          return n;
        });
        if (done) {
          setHistory((h) => [t, ...h.filter((x) => x.id !== t.id)]);
          if (t.status === 'failed' && t.direction === 'out') toast(t.error || 'Transfer failed', 'error');
          if (t.status === 'rejected' && t.direction === 'out') toast(`${t.to.name} declined the files`, 'error');
        }
      }),
    ];
    return () => offs.forEach((f) => f());
  }, [toast]);

  useTheme(state?.settings.theme || 'system', state?.settings.accent, state?.settings.style);

  // Chat list + "message arrived" toast when that conversation isn't on screen.
  where.current = { view, chatPeer };
  useEffect(() => {
    const refresh = () => api.chatList().then(setChatList);
    refresh();
    const offs = [
      api.onChat((e) => {
        refresh();
        const w = where.current;
        if (!e.update && e.message.dir === 'in' && !(w.view === 'chats' && w.chatPeer === e.peerId)) {
          toast(`💬 ${e.peer.name}: ${e.message.text.length > 60 ? `${e.message.text.slice(0, 57)}…` : e.message.text}`);
        }
      }),
      api.onChatRead(refresh),
      api.onOpenChat(openChatWith),
      api.onOpenView?.((v) => [...TOOL_PAGES, 'home', 'phone', 'chats', 'activity', 'settings'].includes(v) && setView(v)) || (() => {}),
    ];
    return () => offs.forEach((f) => f());
  }, [toast, openChatWith]);

  // Window-wide drag tracking so every card can show its drop state.
  // No enter/leave counting: it drifts (elements re-render under the cursor, card drops never
  // reached the window) and left the overlay stuck. Instead `dragover`, which Chromium fires
  // every ~50 ms while a drag is over the window, keeps the state alive, and a short watchdog
  // ends it once the drag has left or finished.
  useEffect(() => {
    const isFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
    let timer;
    const stop = () => { clearTimeout(timer); setDragging(false); };
    const over = (e) => {
      if (!isFiles(e)) return;
      e.preventDefault(); // lets a drop land anywhere (never navigates the window)
      e.dataTransfer.dropEffect = 'copy';
      setDragging(true);
      clearTimeout(timer);
      timer = setTimeout(stop, 350);
    };
    const leave = (e) => { if (!e.relatedTarget) stop(); }; // left the window
    const drop = (e) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      stop();
      if (e.dwHandled) return; // a device card already took it
      // Dropped somewhere other than a device: let the user pick one (or connect one).
      // An array, not the FileList: a FileList arrives empty on the other side of the preload bridge.
      const paths = api.pathsFromFiles([...e.dataTransfer.files]);
      if (paths.length) setToSend(paths);
      else if (e.dataTransfer.files.length) toast('Could not read the dropped items', 'error');
    };
    window.addEventListener('dragenter', over);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('dragend', stop);
    window.addEventListener('blur', stop);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('dragenter', over);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', stop);
      window.removeEventListener('blur', stop);
    };
  }, [toast]);

  // Pages that take dropped files themselves keep them; elsewhere a drag opens Send.
  useEffect(() => { if (dragging && !['nearby', 'home', 'kit', 'exam'].includes(view)) setView('nearby'); }, [dragging, view]);

  const sendPaths = async (peer, paths) => {
    try { await api.sendPaths(peer.id, paths); } catch (e) { toast(cleanErr(e), 'error'); }
  };
  const pick = async (peer, kind) => {
    try { await api.pickAndSend(peer.id, kind); } catch (e) { toast(cleanErr(e), 'error'); }
  };
  const respond = (id, accept, trust) => {
    setPending((p) => p.filter((x) => x.id !== id));
    api.respond(id, accept, trust);
  };
  const updateSettings = async (patch) => setState(await api.updateSettings(patch));

  // Everything the command palette can do, rebuilt as devices come and go.
  const commands = useMemo(() => {
    if (!state) return [];
    const go = (id, title, Icon, hint) => ({ id: `go-${id}`, title, hint, Icon, group: 'Go to', run: () => setView(id) });
    const list = [
      go('home', 'Home', House, 'All your tools'),
      go('phone', 'My phone', Smartphone, 'Your phone: notifications, battery, music'),
      go('photos', 'Photos', Images, 'The phone’s photos and videos'),
      go('messages', 'Messages', MessageSquareText, 'The phone’s SMS: read and reply'),
      go('files', 'Phone files', FolderTree, 'Browse the phone’s storage'),
      go('contacts', 'Contacts', Contact, 'Call or text from the phone’s contacts'),
      go('apps', 'Apps', LayoutGrid, 'The phone’s apps: open, info, APK'),
      go('nearby', 'Nearby devices', RadarIcon, 'Send files by drag and drop'),
      go('print', 'Print shop', Printer, 'Counter QR: customers send files to print'),
      go('collect', 'Event photos', PartyPopper, 'Guests scan a QR and send photos in full quality'),
      go('exam', 'Photo studio: crop, edit, passport and form sizes', FileSignature, 'Crop, straighten, fix the light; passport, visa, exam and social sizes; sign a PDF'),
      go('ghar', 'Family: intercom and family board', Megaphone, '“Food is ready” on every screen; one shopping list for the family'),
      go('hisab', 'Daily register: milk, maid, newspaper', NotebookPen, 'Mark the days from the phone, print the month’s bill here'),
      go('bills', 'Bills and recharges: reminders', ReceiptIndianRupee, 'Electricity, recharges, rent, EMIs: reminded before the date'),
      go('homecam', 'Home camera: an old phone watches a room', Cctv, 'Watch it live here; recordings are kept on this PC, no cloud'),
      go('broken', 'Broken-screen kit: open a phone with a dead screen', LifeBuoy, 'Unlock it from here and copy everything to this PC'),
      go('voice', 'Talk to DropWave: voice commands', Mic, 'Say “DropWave, find my phone”, without touching anything'),
      go('ai', 'AI apps: let Claude, Cursor or VS Code use DropWave', Bot, 'Off until you turn it on; asks you before it sends or changes anything'),
      go('care', 'PC Care: memory, start-up, services, clean up', HeartPulse, 'See what really slows this PC down, and put it right'),
      go('monitor', 'PC monitor: RAM, network speed, apps', Gauge, 'A small window on your desktop; close heavy apps from it'),
      go('kit', 'File tools: PDF, photos, ZIP, QR', Wrench, 'Merge and compress PDFs, shrink photos, make QR codes, all offline'),
      ...KIT_TOOLS.map((t) => ({ id: `kit-${t.id}`, title: t.name, hint: t.sub, Icon: t.Icon, group: 'File tools', keywords: t.keys, run: () => openKit(setView, t.id) })),
      go('chats', 'Chats', MessagesSquare),
      go('activity', 'Transfers', History, 'Sent, received, and received files with a viewer'),
      go('settings', 'Settings', SettingsIcon),
      { id: 'connect', title: 'Connect a phone or TV', hint: 'QR code and PIN', Icon: QrCode, group: 'Actions', run: () => setShowPhone(true) },
      { id: 'add-ip', title: 'Add a PC by IP address', Icon: Plus, group: 'Actions', run: () => setShowAdd(true) },
      { id: 'received', title: 'Open received files', hint: state.settings.saveDir, Icon: FolderOpen, group: 'Actions', run: () => api.openSaveDir() },
      { id: 'check', title: 'Network check', hint: 'Find and fix why a device can’t be seen', Icon: Stethoscope, group: 'Actions', keywords: 'firewall doctor fix', run: () => { setView('settings'); setCheckSignal((n) => n + 1); } },
      { id: 'theme', title: document.documentElement.classList.contains('dark') ? 'Switch to light mode' : 'Switch to dark mode', Icon: Moon, group: 'Appearance', keywords: 'theme dark light',
        run: () => updateSettings({ theme: document.documentElement.classList.contains('dark') ? 'light' : 'dark' }) },
      { id: 'news', title: 'What’s new', hint: 'What changed in this version', Icon: Sparkles, group: 'Actions', keywords: 'update changes version naya', run: () => setNews(true) },
      { id: 'guide', title: 'Show the guide', hint: 'What DropWave can do, in a minute', Icon: BookOpen, group: 'Actions', keywords: 'help tour welcome start first how madad', run: () => setGuide(true) },
      { id: 'lang-hi', title: 'हिन्दी में दिखाएँ (Hindi)', Icon: Palette, group: 'Appearance', keywords: 'language hindi bhasha', run: () => updateSettings({ language: 'hi' }) },
      { id: 'lang-en', title: 'Show in English', Icon: Palette, group: 'Appearance', keywords: 'language english', run: () => updateSettings({ language: 'en' }) },
      ...STYLES.map(([id, name, hint]) => ({ id: `style-${id}`, title: `${name} style`, hint, Icon: Palette, group: 'Appearance', keywords: 'theme look design style', run: () => updateSettings({ style: id }) })),
      ...ACCENTS.map(([id, name]) => ({ id: `accent-${id}`, title: `${name} colours`, Icon: Palette, group: 'Appearance', keywords: 'theme accent color', run: () => updateSettings({ accent: id }) })),
      { id: 'update', title: 'Check for updates', Icon: Download, group: 'Actions', run: () => api.checkUpdate().then((u) => { setUpdate(u); if (u?.store) api.openLink(STORE_URL); }) },
    ];
    for (const p of peers) {
      const g = p.name;
      list.push(
        { id: `send-${p.id}`, title: `Send files to ${p.name}`, Icon: Send, group: g, run: () => pick(p, 'files') },
        { id: `folder-${p.id}`, title: `Send a folder to ${p.name}`, Icon: FolderUp, group: g, run: () => pick(p, 'folder') },
        { id: `clip-${p.id}`, title: `Send clipboard to ${p.name}`, hint: 'What you copied on this PC', Icon: ClipboardCopy, group: g, keywords: 'paste copy',
          run: async () => { const t = await api.readClipboard(); if (!t) return toast('The clipboard is empty', 'error'); try { await api.sendText(p.id, t); toast(`Sent to ${p.name}`); } catch (e) { toast(cleanErr(e), 'error'); } } },
        { id: `chat-${p.id}`, title: `Message ${p.name}`, Icon: MessageSquare, group: g, keywords: 'chat text', run: () => openChatWith(p.id) },
        { id: `call-${p.id}`, title: `Call ${p.name}`, Icon: Phone, group: g, keywords: 'voice', run: () => startCall(p, 'audio') },
        { id: `video-${p.id}`, title: `Video call ${p.name}`, Icon: Video, group: g, run: () => startCall(p, 'video') },
      );
    }
    for (const ph of Object.values(phones)) {
      list.push(
        { id: `ring-${ph.id}`, title: ph.ringing ? `Stop ringing ${ph.name}` : `Find ${ph.name}`, hint: 'Rings the phone, even on silent', Icon: BellRing, group: ph.name, keywords: 'find phone ring lost',
          run: () => api.phoneCmd(ph.id, { type: 'ring', on: !ph.ringing }).catch((e) => toast(cleanErr(e), 'error')) },
        { id: `mirror-${ph.id}`, title: `Show ${ph.name}’s screen`, hint: 'See and control the phone in a window', Icon: MonitorSmartphone, group: ph.name, keywords: 'mirror cast screen',
          run: () => api.mirrorStart(ph.id).catch((e) => toast(cleanErr(e), 'error')) },
        { id: `screen2-${ph.id}`, title: `Second screen for ${ph.name}`, hint: 'Phone apps on this monitor while the phone stays free', Icon: MonitorSmartphone, group: ph.name, keywords: 'extend extended monitor desktop display dex second',
          run: () => api.screenOpen(ph.name).catch((e) => toast(cleanErr(e), 'error')) },
        { id: `photo-${ph.id}`, title: `Take a photo with ${ph.name}`, hint: 'Lands on this PC and in the clipboard', Icon: Camera, group: ph.name, keywords: 'camera scan picture continuity',
          run: () => api.cameraTake(ph.id, 'photo').catch((e) => toast(cleanErr(e), 'error')) },
        { id: `webcam-${ph.id}`, title: `Use ${ph.name} as a webcam`, hint: 'Live camera in a window, front or back', Icon: Camera, group: ph.name, keywords: 'webcam camera video call live',
          run: () => api.webcamStart(ph.id, false).catch((e) => toast(cleanErr(e), 'error')) },
        { id: `phone-${ph.id}`, title: `Open ${ph.name}`, hint: 'Notifications, battery and music', Icon: Smartphone, group: ph.name, run: () => { setHomePhone(ph.id); setView('phone'); } },
      );
    }
    return list;
  }, [state, peers, phones]); // eslint-disable-line react-hooks/exhaustive-deps

  const openConnect = useCallback(() => setShowPhone(true), []);
  const openAdd = useCallback(() => setShowAdd(true), []);
  const openCheck = useCallback(() => { setView('settings'); setCheckSignal((n) => n + 1); }, []);
  const groups = useTools({ phones, selected: homePhone, printNew, onGo: setView, onConnect: openConnect, onAdd: openAdd, onCheck: openCheck, toast });
  // The tool pages opened lately, for the rail (most recent first).
  const [recent, setRecent] = useState(() => { try { return JSON.parse(localStorage.getItem('dw_recent_tools')) || ['print', 'photos', 'nearby', 'tv']; } catch { return ['print', 'photos', 'nearby', 'tv']; } });
  useEffect(() => {
    if (!TOOL_PAGES.includes(view)) return;
    setRecent((r) => {
      const n = [view, ...r.filter((x) => x !== view)].slice(0, 4);
      try { localStorage.setItem('dw_recent_tools', JSON.stringify(n)); } catch {}
      return n;
    });
  }, [view]);
  const openTool = (t) => { countUse(t.id); if (t.go) setView(t.go); else t.run?.(); };

  if (!state) return <div className="aurora h-full" />;

  const activeList = Object.values(active).sort((a, b) => b.startedAt - a.startedAt);
  const busyPeers = new Set(activeList.map((t) => (t.direction === 'out' ? t.to.id : t.from.id)));
  const notifCount = Object.values(phones).reduce((a, p) => a + (p.notifs?.length || 0), 0);
  const nav = [
    { id: 'home', label: 'Home', Icon: House },
    { id: 'phone', label: 'My phone', Icon: Smartphone, badge: notifCount || null },
    { id: 'chats', label: 'Chats', Icon: MessagesSquare, badge: chatList.reduce((a, c) => a + (c.unread || 0), 0) || null },
    { id: 'activity', label: 'Transfers', Icon: History, badge: activeList.length || null },
  ];
  // Each tool page's icon and colour, from Home's groups.
  const toolOf = {};
  for (const g of groups) for (const t of g.tools) if (t.go && !toolOf[t.go]) toolOf[t.go] = { ...t, hue: g.hue };
  toolOf.tv = { ...groups.find((g) => g.id === 'tv').tools[0], hue: groups.find((g) => g.id === 'tv').hue };
  toolOf.kit = { id: 'kit', name: 'File tools', Icon: Wrench, go: 'kit', hue: '#e5484d' };
  const recentTools = recent.filter((id) => toolOf[id]).slice(0, 4);

  return (
    <div className="aurora flex h-full flex-col">
      {/* title bar */}
      <header className="drag flex h-11 shrink-0 items-center gap-2.5 pl-[31px] pr-[150px]">
        <Logo />
        <span className="font-display text-[14px] font-semibold tracking-tight">DropWave Hub</span>
        <span className="ml-2 rounded-md border border-line px-1.5 py-px text-[10.5px] text-faint">v{state.version}</span>
        <span className="ml-auto" />
        <VoicePill onOpen={() => setView('voice')} />
        <RemotePill remote={remote} />
        <button onClick={() => setPalette(true)}
          className="no-drag flex h-8 w-[260px] items-center gap-2 rounded-xl border border-line bg-raised/60 px-3 text-[12.5px] text-faint transition hover:border-line-strong hover:text-muted max-[900px]:w-auto">
          <Command className="h-3.5 w-3.5" /> <span className="flex-1 text-left max-[900px]:hidden">Search commands…</span>
          <kbd className="rounded-md border border-line px-1.5 font-sans text-[10.5px]">Ctrl K</kbd>
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* rail */}
        <aside className="flex w-[84px] shrink-0 flex-col items-center pb-3">
          <nav className="mt-1 flex flex-col items-center gap-1">
            {nav.map(({ id, label, Icon, badge }) => (
              <RailButton key={id} on={view === id} label={label} badge={badge} onClick={() => setView(id)}>
                <Icon className="h-[20px] w-[20px]" />
              </RailButton>
            ))}
          </nav>
          {recentTools.length > 0 && (
            <>
              <div className="mb-2 mt-3 h-px w-8 bg-[var(--line-strong)]" />
              <div className="mb-1.5 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-faint">Recent</div>
              <div className="flex flex-col items-center gap-2">
                {recentTools.map((id) => {
                  const t = toolOf[id];
                  const badge = id === 'print' ? printNew : id === 'nearby' ? peers.length : 0;
                  return (
                    <button key={id} onClick={() => setView(id)} title={t.name}
                      className={`no-drag relative rounded-[15px] p-[3px] transition ${view === id ? 'shadow-[0_0_0_2px_var(--accent)]' : 'hover:-translate-y-px'}`}>
                      <ToolIcon Icon={t.Icon} hue={t.hue} size={38} className="!rounded-[12px]" />
                      {badge > 0 && <span className="absolute -right-1 -top-1 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white tabular">{badge}</span>}
                    </button>
                  );
                })}
              </div>
            </>
          )}
          <div className="mt-auto flex flex-col items-center gap-1">
            {(update.state === 'ready' || update.state === 'downloading') && (
              <RailButton label={update.state === 'ready' ? 'Update' : `${update.percent || 0}%`} onClick={() => update.state === 'ready' && api.installUpdate()}>
                <Sparkles className="h-[20px] w-[20px] text-accent" />
              </RailButton>
            )}
            <RailButton on={view === 'settings'} label="Settings" onClick={() => setView('settings')}>
              <SettingsIcon className="h-[20px] w-[20px]" />
            </RailButton>
          </div>
        </aside>

        {/* main */}
        <main className="flex min-w-0 flex-1 flex-col gap-2 pb-3 pr-3">
          <OwnWifiBar onOpen={openConnect} />
          <NetBanner onMore={() => { setView('settings'); setCheckSignal((n) => n + 1); }} />
          <div className="glass relative min-h-0 flex-1 overflow-hidden rounded-[22px]">
            <AnimatePresence mode="wait">
              <motion.div
                key={view}
                initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
                transition={{ duration: 0.18 }}
                className="h-full"
               data-view={view}>
                <PageGuard name={view}>
                {view === 'home' && (
                  <Hub me={state.me} phones={phones} peers={peers} timeline={timeline} history={history} selected={homePhone} onSelect={setHomePhone} onPick={pick} onCall={startCall} groups={groups} onOpen={openTool} onGo={setView}
                    onConnect={openConnect} onPalette={() => setPalette(true)} printNew={printNew}
                    update={update.state === 'ready' || update.state === 'downloading' ? update : null} toast={toast} />
                )}
                {view === 'phone' && (
                  <Home
                    phones={phones} peers={peers} timeline={timeline} history={history}
                    selected={homePhone} onSelect={setHomePhone}
                    onConnect={() => setShowPhone(true)} onPick={pick} onText={(p) => openChatWith(p.id)} onCall={startCall}
                    onSeeAll={() => setView('activity')} toast={toast}
                  />
                )}
                {view === 'photos' && <PhotosView phones={phones} selected={homePhone} onSelect={setHomePhone} toast={toast} />}
                {view === 'messages' && <MessagesView phones={phones} selected={homePhone} onSelect={setHomePhone} toast={toast} />}
                {view === 'files' && <FilesView phones={phones} selected={homePhone} onSelect={setHomePhone} toast={toast} />}
                {view === 'contacts' && (
                  <ContactsView phones={phones} selected={homePhone} onSelect={setHomePhone} toast={toast}
                    onMessage={(n) => { const ph = phones[homePhone] || Object.values(phones)[0]; if (!ph) return; setView('messages'); api.smsOpen(ph.id, null, n).catch((e) => toast(cleanErr(e), 'error')); }} />
                )}
                {view === 'tv' && <TvView toast={toast} />}
                {view === 'print' && <PrintShopView toast={toast} />}
                {view === 'collect' && <CollectView toast={toast} />}
                {view === 'homecam' && <HomeCamView toast={toast} />}
                {view === 'broken' && <BrokenView settings={state.settings} update={updateSettings} toast={toast} />}
                {view === 'care' && <CareView toast={toast} />}
                {view === 'monitor' && <MonitorView settings={state.settings} />}
                {view === 'ai' && <AiView />}
                {view === 'voice' && <VoiceView language={state.settings.language} onAi={() => setView('ai')} />}
                {view === 'exam' && <ExamView toast={toast} onConnect={openConnect} phone={phones[homePhone] || Object.values(phones)[0] || null} />}
                {view === 'ghar' && <GharView toast={toast} />}
                {view === 'hisab' && <HisabView toast={toast} />}
                {view === 'bills' && <BillsView toast={toast} />}
                {view === 'kit' && <KitView toast={toast} phone={phones[homePhone] || Object.values(phones)[0] || null} onGo={setView} />}
                {view === 'apps' && <AppsView phones={phones} selected={homePhone} onSelect={setHomePhone} toast={toast} />}
                {view === 'nearby' && (
                  <Nearby
                    me={state.me} peers={peers} dragging={dragging} busyPeers={busyPeers}
                    activeList={activeList} recent={history.slice(0, 4)}
                    onDropPaths={sendPaths} onPick={pick} onAdd={() => setShowAdd(true)} onPhone={() => setShowPhone(true)} onSeeAll={() => setView('activity')}
                    onCheck={() => { setView('settings'); setCheckSignal((n) => n + 1); }}
                    onText={(p) => openChatWith(p.id)}
                    onCall={startCall}
                  />
                )}
                {view === 'chats' && <ChatsView peers={peers} list={chatList} selected={chatPeer} onSelect={setChatPeer} />}
                {view === 'activity' && <TransfersView activeList={activeList} history={history} onClear={async () => setHistory(await api.clearHistory())} onSend={() => setView('nearby')} />}
                {view === 'settings' && <Settings onAi={() => setView('ai')} peers={peers} state={state} update={updateSettings} chooseDir={async () => setState(await api.chooseSaveDir())} checkSignal={checkSignal} appUpdate={update} setAppUpdate={setUpdate} onNews={() => setNews(true)} onGuide={() => setGuide(true)} />}
                </PageGuard>
              </motion.div>
            </AnimatePresence>
          </div>
        </main>
      </div>

      <AnimatePresence>
        {pending[0] && <IncomingModal key={pending[0].id} req={pending[0]} onRespond={respond} />}
        {showAdd && <AddDeviceModal onClose={() => setShowAdd(false)} onAdded={(p) => toast(`Connected to ${p.name}`)} />}
        {toSend && !pending[0] && (
          <SendToModal
            key="send-to" paths={toSend} peers={peers}
            onSend={async (peer) => { const p = toSend; setToSend(null); api.pendingSendDone(); await sendPaths(peer, p); setView('nearby'); }}
            onClose={() => { setToSend(null); api.pendingSendDone(); }}
            onPhone={() => setShowPhone(true)}
          />
        )}
        <AiAsk key="ai-ask" />
        {asks[0] && !pending[0] && <RemoteAskModal key={`ask-${asks[0].id}`} ask={asks[0]} />}
        {palette && <CommandPalette key="palette" commands={commands} onClose={() => setPalette(false)} />}
        {!pending[0] && !toSend && !(guide ?? !state.settings.guideDone) && (news || newsDue(state.version, state.settings.newsSeen)) && <WhatsNew key="news" version={state.version} onClose={() => { setNews(false); updateSettings({ newsSeen: state.version }); }} />}
        {(guide ?? !state.settings.guideDone) && !pending[0] && <Guide key="guide" me={state.me} settings={state.settings} phones={phones} peers={peers} update={updateSettings} onGo={setView} onClose={() => { setGuide(false); if (!state.settings.guideDone) updateSettings({ guideDone: true }); }} />}
        {showPhone && <PhoneModal onClose={() => setShowPhone(false)} onOpenSettings={() => { setShowPhone(false); setView('settings'); }} />}
      </AnimatePresence>
      <CallLayer call={call} calls={calls} />
      <CallBanner phones={phones} />
      <GharAnnounceLayer />
      <Toasts toasts={toasts} dismiss={(id) => setToasts((t) => t.filter((x) => x.id !== id))} />
    </div>
  );
}

const TOOL_PAGES = ['photos', 'messages', 'contacts', 'apps', 'files', 'nearby', 'tv', 'print', 'collect', 'exam', 'ghar', 'hisab', 'bills', 'care', 'monitor', 'ai', 'voice', 'broken', 'homecam', 'kit'];

function RailButton({ on, label, badge, onClick, children }) {
  return (
    <button onClick={onClick}
      className={`no-drag relative flex w-[68px] flex-col items-center gap-1 rounded-2xl py-2 text-[10.5px] font-semibold transition-colors ${on ? 'text-accent' : 'text-muted hover:bg-[var(--line)] hover:text-fg'}`}>
      {on && <motion.span layoutId="nav-pill" className="absolute inset-0 rounded-2xl bg-accent/12" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
      <span className="relative">{children}
        {badge && <span className="absolute -right-2.5 -top-1.5 grid h-[17px] min-w-[17px] place-items-center rounded-full bg-accent px-1 text-[10px] font-bold text-white tabular">{badge}</span>}
      </span>
      <span className="relative max-w-full truncate px-1">{label}</span>
    </button>
  );
}

function Logo() {
  return <img src={appIcon} alt="" width="22" height="22" className="rounded-[6px]" draggable={false} />;
}

function SectionTitle({ title, sub, right }) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-[26px] font-semibold tracking-tight">{title}</h1>
        {sub && <p className="mt-1 text-[13px] text-muted">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

// ---------- Nearby ----------

function Nearby({ me, peers, dragging, busyPeers, activeList, recent, onDropPaths, onPick, onAdd, onPhone, onSeeAll, onCheck, onText, onCall }) {
  // Computers first, then phones/TVs; alphabetical inside each group.
  const sorted = useMemo(() => [...peers].sort((a, b) => Number(!!a.web) - Number(!!b.web) || a.name.localeCompare(b.name)), [peers]);
  const [look, setLook] = useState(() => { try { return localStorage.getItem('dw_nearby_look') || 'orbit'; } catch { return 'orbit'; } });
  const pickLook = (v) => { setLook(v); try { localStorage.setItem('dw_nearby_look', v); } catch {} };
  return (
    <div className="flex h-full">
      <section className="relative min-w-0 flex-1 overflow-auto p-7">
        {sorted.length === 0 ? (
          <Radar me={me} onAdd={onAdd} onPhone={onPhone} onCheck={onCheck} />
        ) : (
          <>
            <SectionTitle
              title="Nearby devices"
              sub={dragging ? 'Drop on a device to send' : 'Drag files or folders onto a device to send them'}
              right={
                <div className="flex gap-2">
                  <div className="flex rounded-xl border border-line p-0.5">
                    <button onClick={() => pickLook('orbit')} title="Orbit" className={`no-drag grid h-8 w-8 place-items-center rounded-lg ${look === 'orbit' ? 'bg-raised text-fg shadow-sm' : 'text-muted'}`}><Globe2 className="h-4 w-4" /></button>
                    <button onClick={() => pickLook('grid')} title="Cards" className={`no-drag grid h-8 w-8 place-items-center rounded-lg ${look === 'grid' ? 'bg-raised text-fg shadow-sm' : 'text-muted'}`}><LayoutGrid className="h-4 w-4" /></button>
                  </div>
                  <Button variant="soft" className="whitespace-nowrap" onClick={onPhone}><QrCode className="h-4 w-4" /> Phone or TV</Button>
                  <Button variant="ghost" className="whitespace-nowrap" onClick={onAdd}><Plus className="h-4 w-4" /> Add by IP</Button>
                </div>
              }
            />
            {look === 'orbit' ? (
              <div className="mt-2 h-[calc(100%-64px)]">
                <Orbit me={me} peers={sorted} dragging={dragging} busyPeers={busyPeers} onDropPaths={onDropPaths} onPick={onPick} onText={onText} onCall={onCall} />
              </div>
            ) : (
            <motion.div layout className="mt-6 grid gap-4 [grid-template-columns:repeat(auto-fill,minmax(250px,1fr))]">
              <AnimatePresence>
                {sorted.map((p) => (
                  <DeviceCard key={p.id} peer={p} dragging={dragging} busy={busyPeers.has(p.id)} onDropPaths={onDropPaths} onPick={onPick} onText={onText} onCall={onCall} />
                ))}
              </AnimatePresence>
            </motion.div>
            )}
          </>
        )}

        <AnimatePresence>
          {dragging && sorted.length === 0 && (
            <motion.div
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-4 grid place-items-center rounded-3xl border-2 border-dashed border-line-strong bg-bg/70 backdrop-blur-sm"
            >
              <div className="text-center">
                <UploadCloud className="mx-auto h-10 w-10 text-faint" />
                <div className="mt-3 font-display text-[17px] font-semibold">Drop to send</div>
                <div className="mt-1 text-[13px] text-muted">No devices nearby yet. Drop here, then connect a phone or open DropWave on another PC.</div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>

      <aside className="flex w-[330px] shrink-0 flex-col border-l border-line">
        <div className="flex items-center justify-between px-5 pb-3 pt-6">
          <div className="font-display text-[15px] font-semibold">Transfers</div>
          <button onClick={onSeeAll} className="no-drag text-[12px] text-muted hover:text-fg">See all</button>
        </div>
        <div className="min-h-0 flex-1 space-y-2.5 overflow-auto px-4 pb-4">
          <AnimatePresence initial={false}>
            {activeList.map((t) => <TransferRow key={t.id} t={t} compact />)}
          </AnimatePresence>
          {activeList.length > 0 && recent.length > 0 && <div className="px-1 pt-3 text-[11px] font-semibold uppercase tracking-wider text-faint">Recent</div>}
          <AnimatePresence initial={false}>
            {recent.map((t) => <TransferRow key={t.id} t={t} compact />)}
          </AnimatePresence>
          {activeList.length === 0 && recent.length === 0 && (
            <div className="grid place-items-center px-6 pt-16 text-center">
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-[var(--line)]"><Inbox className="h-6 w-6 text-faint" /></div>
              <div className="mt-3 text-[13px] font-medium">No transfers yet</div>
              <div className="mt-1 text-[12px] text-faint">Files you send and receive will show up here.</div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}

// On a new PC the usual reason phones and PCs can't find it is Windows itself: a Wi-Fi marked
// "Public" (Windows' default for a new network) or a firewall block. Checked on its own at start
// and when the window comes back, so nobody has to find the check in Settings.
function NetBanner({ onMore }) {
  const [issue, setIssue] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [fixing, setFixing] = useState(false);
  const [note, setNote] = useState('');
  const [done, setDone] = useState(false); // fixed: say so, so nobody restarts DropWave to be sure
  const had = useRef(false);
  const last = useRef(0);
  const show = useCallback((checks) => {
    const bad = checks.find((c) => !c.ok && !c.info && c.fix && ['profile', 'firewall'].includes(c.id)) || null;
    setIssue(bad); setDone(!bad && had.current); had.current = !!bad;
  }, []);
  useEffect(() => { if (!done) return undefined; const t = setTimeout(() => setDone(false), 8000); return () => clearTimeout(t); }, [done]);
  useEffect(() => api.onNetChecks(show), [show]);
  const check = useCallback(async () => {
    if (Date.now() - last.current < 60000) return; // the check starts PowerShell: not on every focus
    last.current = Date.now();
    try {
      show(await api.runChecks());
    } catch {}
  }, [show]);
  useEffect(() => {
    const t = setTimeout(check, 2500);
    const onFocus = () => check();
    window.addEventListener('focus', onFocus);
    return () => { clearTimeout(t); window.removeEventListener('focus', onFocus); };
  }, [check]);
  const fix = async () => {
    setFixing(true); setNote('');
    try {
      const r = await api.fixCheck(issue.id);
      show(r.checks);
      if (!r.ran) setNote('Click "Yes" when Windows asks for permission.');
    } catch {} finally { setFixing(false); }
  };
  return (
    <AnimatePresence mode="wait">
      {done && !issue && (
        <motion.div key="done" role="status" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
          className="flex items-center gap-3 rounded-2xl border px-4 py-2.5"
          style={{ borderColor: 'color-mix(in oklab, var(--good) 45%, transparent)', background: 'color-mix(in oklab, var(--good) 12%, var(--raised))' }}>
          <Check className="h-4 w-4 shrink-0 text-good" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">Phones and other PCs can reach this PC now</div>
            <div className="truncate text-[11.5px] text-muted">Looking for your devices. No restart needed.</div>
          </div>
        </motion.div>
      )}
      {issue && !hidden && (
        <motion.div key="issue" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}
          className="flex items-center gap-3 rounded-2xl border px-4 py-2.5"
          style={{ borderColor: 'color-mix(in oklab, var(--warn) 45%, transparent)', background: 'color-mix(in oklab, var(--warn) 12%, var(--raised))' }}>
          <AlertTriangle className="h-4 w-4 shrink-0 text-warn" />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium">{`Phones and other PCs can’t reach this PC: ${issue.title}`}</div>
            <div className="truncate text-[11.5px] text-muted">{note || issue.detail}</div>
          </div>
          <button onClick={onMore} className="shrink-0 text-[12px] font-medium text-accent hover:underline">Details</button>
          <Button variant="primary" className="h-8 shrink-0" onClick={fix} disabled={fixing}>
            {fixing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} {issue.fix}
          </Button>
          <button onClick={() => setHidden(true)} aria-label="Hide" className="shrink-0 rounded-lg p-1 text-faint hover:text-fg"><X className="h-4 w-4" /></button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ---------- Settings ----------

function NetworkCheck({ signal }) {
  const [checks, setChecks] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fixing, setFixing] = useState(null);
  const [note, setNote] = useState('');
  const ref = useRef(null);
  const run = useCallback(async () => {
    setBusy(true); setNote('');
    try { setChecks(await api.runChecks()); } finally { setBusy(false); }
  }, []);
  useEffect(() => {
    if (!signal) return;
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    run();
  }, [signal, run]);
  const fix = async (id) => {
    setFixing(id); setNote('');
    try {
      const r = await api.fixCheck(id);
      setChecks(r.checks);
      if (!r.ran) setNote('The fix needs administrator permission. Click "Yes" when Windows asks.');
    } finally { setFixing(null); }
  };
  const problems = checks?.filter((c) => !c.ok && !c.info).length || 0;

  return (
    <section ref={ref} className="rounded-2xl border border-line bg-raised/60 p-5">
      <div className="mb-4 flex items-center justify-between">
        <div className="text-[11.5px] font-semibold uppercase tracking-wider text-faint">Network check</div>
        <Button variant="soft" onClick={run} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Stethoscope className="h-4 w-4" />} {checks ? 'Check again' : 'Run check'}
        </Button>
      </div>
      {!checks && !busy && <div className="text-[13px] text-muted">Can’t see your other devices? This finds the usual causes (Public network, firewall) and fixes them in one click.</div>}
      {busy && !checks && <div className="text-[13px] text-muted">Checking network, firewall and ports…</div>}
      {checks && (
        <div className="space-y-2">
          {checks.map((c) => (
            <div key={c.id} className="flex items-start gap-3 rounded-xl border border-line px-3.5 py-3">
              <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full"
                style={{ background: c.ok ? 'color-mix(in oklab, var(--good) 18%, transparent)' : c.info ? 'var(--line)' : 'color-mix(in oklab, var(--warn) 20%, transparent)' }}>
                {c.ok ? <Check className="h-3 w-3 text-good" /> : c.info ? <Info className="h-3 w-3 text-faint" /> : <AlertTriangle className="h-3 w-3 text-warn" />}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13.5px] font-medium">{c.title}</div>
                {c.detail && <div className="mt-0.5 text-[12px] text-faint">{c.detail}</div>}
              </div>
              {c.fix && (
                <Button variant="primary" className="h-8 shrink-0" onClick={() => fix(c.id)} disabled={!!fixing}>
                  {fixing === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />} {c.fix}
                </Button>
              )}
            </div>
          ))}
          <div className="pt-1 text-[12px] text-faint">
            {note || (problems ? `${problems} problem(s) found. Fixes ask for administrator permission.` : 'Everything looks good on this PC. If a device is still missing, run this check on that device too.')}
          </div>
        </div>
      )}
    </section>
  );
}

function UpdatesCard({ version, appUpdate, setAppUpdate }) {
  const [busy, setBusy] = useState(false);
  const u = appUpdate || {};
  const status = {
    checking: 'Checking for updates…',
    downloading: `Downloading version ${u.version || ''}… ${u.percent || 0}%`,
    ready: `Version ${u.version} is downloaded and installs on restart.`,
    latest: 'You have the latest version.',
    error: `Couldn’t check for updates${u.error ? `: ${u.error}` : ''}.`,
  }[u.state] || (u.store ? 'The Microsoft Store keeps DropWave up to date.'
    : u.supported === false ? 'Updates are checked automatically in the installed app.' : 'DropWave checks for updates automatically.');
  const check = async () => { setBusy(true); try { setAppUpdate(await api.checkUpdate()); } finally { setBusy(false); } };
  return (
    <Card title="Updates">
      <Row label={`DropWave ${version}`} hint={status}>
        {u.store
          ? <Button variant="soft" onClick={() => api.openLink(STORE_URL)}><ExternalLink className="h-4 w-4" /> Open in Microsoft Store</Button>
          : u.state === 'ready'
          ? <Button variant="primary" onClick={() => api.installUpdate()}><RotateCw className="h-4 w-4" /> Restart to update</Button>
          : <Button variant="soft" onClick={check} disabled={busy || u.state === 'checking' || u.state === 'downloading'}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Check for updates
            </Button>}
      </Row>
    </Card>
  );
}

function Settings({ peers = [], state, update, chooseDir, checkSignal, appUpdate, setAppUpdate, onGuide, onNews, onAi }) {
  const s = state.settings;
  const [name, setName] = useState(s.deviceName);
  const [editing, setEditing] = useState(false);
  const saveName = () => { setEditing(false); if (name.trim() && name !== s.deviceName) update({ deviceName: name }); else setName(s.deviceName); };

  return (
    <div className="h-full overflow-auto p-7">
      <SectionTitle title="Settings" sub="Personalise how DropWave works on this computer" />

      <div className="mt-6 max-w-[720px] space-y-4">
        <Card title="This device">
          <div className="flex items-center gap-4">
            <Avatar id={state.me.id} name={editing ? name : s.deviceName} size={56} />
            <div className="min-w-0 flex-1">
              {editing ? (
                <form onSubmit={(e) => { e.preventDefault(); saveName(); }} className="flex gap-2">
                  <input autoFocus value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onBlur={saveName}
                    className="h-10 flex-1 rounded-xl border border-line-strong bg-bg-2 px-3 text-[14px] outline-none focus:border-accent" />
                  <Button type="submit" variant="primary"><Check className="h-4 w-4" /></Button>
                </form>
              ) : (
                <div className="flex items-center gap-2">
                  <div className="truncate font-display text-[17px] font-semibold">{s.deviceName}</div>
                  <button onClick={() => setEditing(true)} className="grid h-7 w-7 place-items-center rounded-lg text-faint hover:bg-[var(--line)] hover:text-fg" title="Rename"><Pencil className="h-3.5 w-3.5" /></button>
                </div>
              )}
              <div className="mt-1 text-[12.5px] text-faint tabular">
                IP {state.me.ips.join(', ') || '—'} · port {state.me.port}
              </div>
            </div>
          </div>
          <Row label="Security code" hint="Transfers between PCs are end-to-end encrypted. Compare this code with the other PC to be sure you're talking to the right device.">
            <span className="shrink-0 whitespace-nowrap rounded-lg border border-line bg-bg-2/60 px-3 py-1.5 font-mono text-[13px] tracking-wider tabular">{state.me.fingerprint || '—'}</span>
          </Row>
          <Row label="Forget remembered devices" hint="Use this if a device shows a security warning because DropWave was reinstalled on it.">
            <Button variant="soft" onClick={async () => { await api.forgetKeys(); }}><ShieldCheck className="h-4 w-4" /> Forget</Button>
          </Row>
        </Card>

        <NetworkCheck signal={checkSignal} />

        <UpdatesCard version={state.version} appUpdate={appUpdate} setAppUpdate={setAppUpdate} />

        <FlowCard pcs={peers.filter((p) => p.port && !p.web)} />

        <Card title="Phones & TVs">
          <Row label="Allow phones, tablets and TVs" hint="They connect from their web browser using a QR code or PIN">
            <Toggle on={s.webEnabled} set={(v) => update({ webEnabled: v })} />
          </Row>
          {s.webEnabled && (
            <Row label="Connection PIN" hint={state.web.error || (state.web.primary ? `Open ${state.web.primary.replace('http://', '')} on the phone` : 'Not connected to a network')}>
              <div className="flex items-center gap-2">
                <span className="rounded-lg border border-line bg-bg-2/60 px-3 py-1.5 font-display text-[16px] font-semibold tracking-[.18em] tabular">{s.webPin}</span>
                <Button variant="ghost" onClick={() => api.resetPin()} title="New PIN (disconnects phones)"><RefreshCw className="h-4 w-4" /></Button>
              </div>
            </Row>
          )}
          {s.webEnabled && <UsbRows on={!!s.usb} set={(v) => update({ usb: v })} />}
        </Card>

        <Card title="Phone (Android app)">
          <Row label="Clipboard sync" hint="Copy on the phone, paste on this PC, and the other way round">
            <Toggle on={s.clipSync !== false} set={(v) => update({ clipSync: v })} />
          </Row>
          <Row label="Phone notifications on this PC" hint="New notifications from the phone pop up here while DropWave isn’t in front">
            <Toggle on={s.phoneNotifs !== false} set={(v) => update({ phoneNotifs: v })} />
          </Row>
          <Row label="Copy one-time codes by themselves" hint="When an OTP arrives on the phone it’s copied here, ready for Ctrl+V, and cleared again after a minute">
            <Toggle on={s.otpAutoCopy !== false} set={(v) => update({ otpAutoCopy: v })} />
          </Row>
          <Row label="Tell me when the phone is charged" hint="Most phones last longer when they aren’t kept at 100%.">
            <select value={s.batteryFull ?? 80} onChange={(e) => update({ batteryFull: Number(e.target.value) })} className="no-drag h-9 min-w-28 rounded-lg border border-line bg-raised px-2 outline-none focus:border-accent">
              <option value={0}>Off</option>{[80, 85, 90, 100].map((n) => <option key={n} value={n}>{n}%</option>)}
            </select>
          </Row>
          <Row label="Tell me when the phone battery is low" hint="A reminder to plug it in">
            <select value={s.batteryLow ?? 15} onChange={(e) => update({ batteryLow: Number(e.target.value) })} className="no-drag h-9 min-w-28 rounded-lg border border-line bg-raised px-2 outline-none focus:border-accent">
              <option value={0}>Off</option>{[10, 15, 20].map((n) => <option key={n} value={n}>{n}%</option>)}
            </select>
          </Row>
          {(s.remoteAllowed || []).length === 0 ? (
            <div className="flex items-center gap-2 text-[12.5px] text-faint"><ShieldCheck className="h-4 w-4" /> No phone may use this PC’s mouse and keyboard. Each phone asks first.</div>
          ) : (
            <div className="space-y-1.5">
              <div className="text-[12px] text-faint">Always allowed to use this PC’s mouse and keyboard:</div>
              {s.remoteAllowed.map((d) => (
                <div key={d.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                  <Avatar id={d.id} name={d.name} size={28} />
                  <span className="flex-1 text-[13px]">{d.name}</span>
                  <button onClick={() => api.remoteRevoke(d.id)} className="grid h-7 w-7 place-items-center rounded-lg text-faint hover:bg-[var(--line)] hover:text-bad" title="Remove"><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Received files">
          <Row label="Save to" hint={s.saveDir}>
            <Button variant="soft" onClick={chooseDir}><FolderOpen className="h-4 w-4" /> Change</Button>
          </Row>
        </Card>

        <Card title="Appearance">
          <div className="grid grid-cols-3 gap-2.5">
            {[['light', 'Light', Sun], ['dark', 'Dark', Moon], ['system', 'System', MonitorSmartphone]].map(([id, l, Icon]) => (
              <button key={id} onClick={() => update({ theme: id })}
                className={`flex h-20 flex-col items-center justify-center gap-2 rounded-2xl border text-[13px] font-medium transition ${s.theme === id ? 'border-accent bg-accent/10 text-fg shadow-[0_0_0_3px_var(--glow)]' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}>
                <Icon className="h-5 w-5" /> {l}
              </button>
            ))}
          </div>
          <div className="pt-1 text-[12px] font-semibold text-muted">Language</div>
          <div className="flex gap-2.5" data-no-translate>
            {[['en', 'English'], ['hi', 'हिन्दी']].map(([id, l]) => (
              <button key={id} onClick={() => update({ language: id })}
                className={`h-10 rounded-xl border px-4 text-[13px] font-medium transition ${(s.language || 'en') === id ? 'border-accent bg-accent/10 text-fg shadow-[0_0_0_3px_var(--glow)]' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}>{l}</button>
            ))}
          </div>
          <div className="pt-1 text-[12px] font-semibold text-muted">Style</div>
          <div className="grid gap-2.5 [grid-template-columns:repeat(auto-fill,minmax(150px,1fr))]">
            {STYLES.map(([id, l, hint, [lb, db, card]]) => {
              const on = (s.style || 'aurora') === id;
              return (
                <button key={id} onClick={() => update({ style: id })} title={hint}
                  className={`overflow-hidden rounded-2xl border text-left transition ${on ? 'border-accent shadow-[0_0_0_3px_var(--glow)]' : 'border-line hover:border-line-strong'}`}>
                  <span className="relative flex h-[68px]" style={id === 'dots' ? { background: `radial-gradient(circle at 1px 1px, #c9a25a55 1.2px, transparent 1.6px) 0 0/10px 10px, ${lb}` } : { background: lb }}>
                    <span className="absolute inset-y-0 right-0 w-1/2" style={{ background: id === 'frost' ? 'linear-gradient(135deg,#2a3346cc,#151a26cc)' : db }} />
                    <span className="absolute left-3 top-3 h-5 w-16 rounded-md shadow-sm" style={{ background: id === 'frost' ? '#ffffff99' : id === 'ink' ? '#fffdf8' : '#ffffffd9', border: id === 'ink' ? '1px solid #1d1b1655' : 'none' }} />
                    <span className="absolute bottom-3 left-3 h-3 w-10 rounded-full" style={{ background: card }} />
                    <span className="absolute right-3 top-3 h-5 w-14 rounded-md" style={{ background: id === 'ink' ? '#202020' : '#ffffff1f', border: id === 'ink' ? '1px solid #ffffff44' : 'none' }} />
                    <span className="absolute bottom-3 right-3 h-3 w-8 rounded-full" style={{ background: card, opacity: 0.85 }} />
                  </span>
                  <span className="block px-3 py-2">
                    <span className={`block text-[13px] font-semibold ${on ? 'text-accent' : ''}`}>{l}</span>
                    <span className="block truncate text-[11.5px] text-faint">{id === 'frost' && !state.me.mica ? 'Needs Windows 11 (plain colour here)' : hint}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <div className="pt-1 text-[12px] font-semibold text-muted">Accent colour</div>
          <div className="flex flex-wrap gap-2.5">
            {ACCENTS.map(([id, l, a, b]) => {
              const on = (s.accent || 'wave') === id;
              return (
                <button key={id} onClick={() => update({ accent: id })} title={l}
                  className={`flex h-10 items-center gap-2 rounded-xl border pl-1.5 pr-3 text-[12.5px] font-medium transition ${on ? 'border-accent bg-accent/10 text-fg shadow-[0_0_0_3px_var(--glow)]' : 'border-line text-muted hover:border-line-strong hover:text-fg'}`}>
                  <span className="h-7 w-7 rounded-lg" style={{ background: `linear-gradient(135deg, ${a}, ${b})` }} /> {l}
                </button>
              );
            })}
          </div>
        </Card>

        <Card title="PC monitor"><MonitorSettings settings={s} /></Card>

        <Card title="Behaviour">
          {hasNews(state.version) && <Row label="What’s new" hint="What changed in this version">
            <Button variant="soft" onClick={onNews}><Sparkles className="h-4 w-4" /> Open</Button>
          </Row>}
          <Row label="Show the guide" hint="What DropWave can do, in a minute">
            <Button variant="soft" onClick={onGuide}><BookOpen className="h-4 w-4" /> Open</Button>
          </Row>
          <Row label="AI apps" hint="Let Claude, Cursor or VS Code on this PC use DropWave">
            <Button variant="soft" onClick={onAi}><Bot className="h-4 w-4" /> Open</Button>
          </Row>
          <Row label="Developer" hint="Lalit Aryan makes DropWave Hub">
            <Button variant="soft" onClick={() => api.openLink('https://lalitaryan.com/')}><ExternalLink className="h-4 w-4" /> lalitaryan.com</Button>
          </Row>
          <Row label="Start with Windows" hint="Run quietly in the tray so others can always send to you">
            <Toggle on={s.autoStart} set={(v) => update({ autoStart: v })} />
          </Row>
          <Row label="Keep running when closed" hint="Closing the window hides DropWave to the system tray">
            <Toggle on={s.closeToTray} set={(v) => update({ closeToTray: v })} />
          </Row>
          <Row label="Notifications" hint="Show a Windows notification for incoming files">
            <Toggle on={s.notifications} set={(v) => update({ notifications: v })} />
          </Row>
        </Card>

        <Card title="Trusted devices">
          <Row label="Auto-accept from trusted devices" hint="Files from these devices are saved without asking">
            <Toggle on={s.autoAcceptTrusted} set={(v) => update({ autoAcceptTrusted: v })} />
          </Row>
          {s.trusted.length === 0 ? (
            <div className="flex items-center gap-2 pt-2 text-[12.5px] text-faint"><ShieldCheck className="h-4 w-4" /> No trusted devices. Tick "Always accept" when receiving files to add one.</div>
          ) : (
            <div className="space-y-1.5 pt-2">
              {s.trusted.map((d) => (
                <div key={d.id} className="flex items-center gap-3 rounded-xl border border-line px-3 py-2">
                  <Avatar id={d.id} name={d.name} size={28} />
                  <span className="flex-1 text-[13px]">{d.name}</span>
                  <button onClick={() => update({ trusted: s.trusted.filter((x) => x.id !== d.id) })} className="grid h-7 w-7 place-items-center rounded-lg text-faint hover:bg-[var(--line)] hover:text-bad" title="Remove"><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

// One mouse and keyboard for two PCs: pick the other PC and which side of this screen it stands on.
function FlowCard({ pcs }) {
  const [st, setSt] = useState(null);
  useEffect(() => { api.flowGet?.().then(setSt); return api.onFlow?.((s) => setSt((o) => ({ ...o, ...s }))); }, []);
  if (!st || !api.flowSet) return null;
  const c = st.config || { on: false, side: 'right' };
  const set = async (patch) => setSt(await api.flowSet(patch));
  const peer = pcs.find((p) => p.id === c.peer);
  const allowed = Object.entries(st.allowed || {});
  const status = !st.helper ? { t: 'The mouse helper (dwkvm.exe) is missing from this copy of DropWave.', cls: 'text-bad' }
    : st.mode === 'controlling' ? { t: `Your mouse is on ${st.peer?.name}. Move it back, or press Ctrl+Alt+Home.`, cls: 'text-accent' }
    : st.mode === 'controlled' ? { t: `${st.peer?.name} is using this screen.`, cls: 'text-accent' }
    : st.connected ? { t: `Connected to ${st.peer?.name}. Push the pointer off the ${st.edge || c.side} edge of this screen.`, cls: 'text-good' }
    : c.on ? { t: peer ? `Connecting to ${peer.name}… (DropWave must be open there)` : 'Waiting for the other PC to appear on this network…', cls: 'text-muted' } : null;
  return (
    <Card title="One mouse, two PCs">
      <Row label="Use this mouse and keyboard on another PC" hint="Push the pointer off the edge of this screen and it carries on on the other PC; the keyboard follows, and what you copy comes along (text and pictures).">
        <Toggle on={!!c.on} set={(v) => set({ on: v, peer: c.peer || pcs[0]?.id || '' })} />
      </Row>
      {c.on && (
        <div className="space-y-3 rounded-xl border border-line bg-bg-2/40 px-3 py-3 text-[12.5px]">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted">The other PC</span>
            <select value={c.peer} onChange={(e) => set({ peer: e.target.value })} className="no-drag h-9 min-w-44 rounded-lg border border-line bg-raised px-2 outline-none focus:border-accent">
              {!peer && <option value={c.peer}>{c.peer ? 'Not on the network right now' : 'Pick a PC'}</option>}
              {pcs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <span className="text-muted">is on the</span>
            <div className="flex rounded-lg border border-line p-0.5">
              {['left', 'right'].map((s) => (
                <button key={s} onClick={() => set({ side: s })} className={`no-drag h-8 rounded-md px-3 capitalize ${c.side === s ? 'bg-raised font-semibold shadow-sm' : 'text-muted'}`}>{s}</button>
              ))}
            </div>
            <span className="text-muted">of this screen</span>
          </div>
          {status && <div className={status.cls}>{status.t}</div>}
          {st.lastCopy && <div className="text-muted">Last copy: {st.lastCopy.what} {st.lastCopy.dir === 'out' ? `sent to ${st.peer?.name || 'the other PC'}` : `received from ${st.peer?.name || 'the other PC'}`} at {new Date(st.lastCopy.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>}
          <div className="text-faint">The other PC asks once before it lets this mouse in. Ctrl+Alt+Home always brings the mouse back here.</div>
        </div>
      )}
      {allowed.length > 0 && (
        <Row label="PCs that may use this screen" hint="These PCs can move their mouse onto this PC after you allowed them.">
          <div className="flex flex-wrap gap-2">
            {allowed.map(([id, name]) => (
              <Button key={id} variant="soft" onClick={async () => { const a = await api.flowForget(id); setSt((o) => ({ ...o, allowed: a })); }} title="Remove">{typeof name === 'string' ? name : 'PC'} <X className="h-3.5 w-3.5" /></Button>
            ))}
          </div>
        </Row>
      )}
    </Card>
  );
}

function Card({ title, children }) {
  return (
    <section className="rounded-2xl border border-line bg-raised/60 p-5">
      <div className="mb-4 text-[11.5px] font-semibold uppercase tracking-wider text-faint">{title}</div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

// USB cable: adb reverse makes the phone's 127.0.0.1 reach this PC, for when Wi-Fi is slow or missing.
export function UsbRows({ on, set }) {
  const [st, setSt] = useState(null);
  const [code, setCode] = useState('');
  const [addr, setAddr] = useState('');
  const [typeAddr, setTypeAddr] = useState(false);
  const [pairing, setPairing] = useState(null); // null | 'busy' | { ok, error }
  useEffect(() => { api.usbStatus?.().then(setSt); return api.onUsb?.(setSt); }, []);
  const ready = (st?.devices || []).filter((d) => d.state === 'device' && d.reversed);
  const unauthorized = (st?.devices || []).some((d) => d.state === 'unauthorized');
  const pair = async () => {
    setPairing('busy');
    const r = await api.usbPair(code, typeAddr ? addr : '').catch((e) => ({ ok: false, error: String(e.message || e) }));
    setPairing(r);
    if (r.ok) setCode('');
  };
  return (
    <>
      <Row label="Connect over USB or Wireless debugging" hint="Also works when the Wi-Fi link is slow, and lets phone apps open in their own windows here. Uses Android’s developer options.">
        <Toggle on={on} set={set} />
      </Row>
      {on && st && (
        <div className="space-y-2.5 rounded-xl border border-line bg-bg-2/40 px-3 py-2.5 text-[12.5px]">
          {!st.adb ? (
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1 text-muted">This needs Google’s free adb tool (Android platform-tools, about 7 MB).</span>
              <Button variant="soft" disabled={st.downloading} onClick={() => api.usbDownload()}>
                {st.downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} {st.downloading ? 'Downloading…' : 'Download adb'}
              </Button>
            </div>
          ) : (
            <>
              {ready.map((d) => (
                <div key={d.serial} className="flex items-center gap-2 text-good">
                  {d.wireless ? <Wifi className="h-4 w-4" /> : <Usb className="h-4 w-4" />} {d.model || d.serial}: connected {d.wireless ? 'without a cable (Wireless debugging)' : 'over USB'}.
                </div>
              ))}
              {unauthorized && <div className="flex items-center gap-2 text-warn"><AlertTriangle className="h-4 w-4" /> On the phone, tap <b className="font-semibold">Allow</b> on “Allow USB debugging?”.</div>}
              {!ready.length && !unauthorized && (
                <div className="text-muted"><b className="font-semibold text-fg">With a cable:</b> plug in the phone. First time: Settings › About phone › tap <b className="font-semibold">Build number</b> 7 times, then Developer options › <b className="font-semibold">USB debugging</b> on.</div>
              )}
              {!ready.some((d) => d.wireless) && (
                <div className="space-y-2 border-t border-line pt-2.5">
                  <div className="text-muted"><b className="font-semibold text-fg">Without a cable</b> (same Wi-Fi, once): on the phone open Developer options › <b className="font-semibold">Wireless debugging</b> › turn it on › <b className="font-semibold">Pair device with pairing code</b>, then type the 6-digit code here.</div>
                  {st.pairable?.length > 0 && <div className="text-good">Found {st.pairable[0].name.replace(/^adb-/, '').replace(/-.*$/, '')} waiting to pair.</div>}
                  <div className="flex flex-wrap items-center gap-2">
                    <input value={code} onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))} placeholder="Pairing code" inputMode="numeric"
                      className="no-drag h-9 w-36 rounded-lg border border-line bg-raised px-3 font-mono tracking-[.2em] outline-none focus:border-accent" />
                    {typeAddr && <input value={addr} onChange={(e) => setAddr(e.target.value.trim())} placeholder="192.168.1.16:37099"
                      className="no-drag h-9 w-48 rounded-lg border border-line bg-raised px-3 font-mono outline-none focus:border-accent" />}
                    <Button variant="soft" disabled={code.length !== 6 || pairing === 'busy'} onClick={pair}>
                      {pairing === 'busy' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Wifi className="h-4 w-4" />} Pair
                    </Button>
                    {!typeAddr && <button className="no-drag text-[12px] text-accent" onClick={() => setTypeAddr(true)}>Type the address</button>}
                  </div>
                  {pairing && pairing !== 'busy' && (pairing.ok
                    ? <div className="text-good">Paired. DropWave now reconnects by itself whenever Wireless debugging is on.</div>
                    : <div className="text-bad">{pairing.error}</div>)}
                </div>
              )}
            </>
          )}
          {st.error && <div className="text-bad">{st.error}</div>}
        </div>
      )}
    </>
  );
}

function Row({ label, hint, children }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <div className="min-w-0">
        <div className="text-[13.5px] font-medium">{label}</div>
        {hint && <div className="mt-0.5 truncate text-[12px] text-faint" title={hint}>{hint}</div>}
      </div>
      {children}
    </div>
  );
}

function Toggle({ on, set }) {
  return (
    <button role="switch" aria-checked={on} onClick={() => set(!on)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${on ? 'grad-bg' : 'bg-[var(--line-strong)]'}`}>
      <motion.span layout transition={{ type: 'spring', stiffness: 600, damping: 35 }}
        className="absolute top-0.5 h-5 w-5 rounded-full bg-white shadow" style={{ left: on ? 22 : 2 }} />
    </button>
  );
}
