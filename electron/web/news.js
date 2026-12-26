/* "What's new": a few plain lines about each version, shown once after an update and again from Settings.
   One list for the phone (window.DWNews.open) and the PC app (src/news.jsx). It ships inside the app, so it needs no internet.
   A release with something to tell gets an entry here (newest first, at most 4 lines for each); one without simply shows nothing.
     DWNews.entry(kind, version)            the newest entry that version has: { version, items: [[icon, colour, title, text]] } or null
     DWNews.due(kind, version, seen)        that entry, if it is newer than the version last seen
     DWNews.auto({ version, fresh })        phone: shows it once; fresh = first time on this phone, so nothing is "new"
     DWNews.open(version), close(), isOpen() */
(function () {
  const LIST = [
    { version: '1.18.0',
      phone: [
        ['cam', '#e5304a', 'Home camera', 'An old phone watches a room, also with its screen off. Your PC keeps the recordings.'],
        ['live', '#0ea5e9', 'Long videos, screen off', 'Record for hours with the screen dark. It lands in this phone’s gallery.'],
      ],
      pc: [
        ['cam', '#e5304a', 'Home camera', 'Turn an old phone into a camera for a room: live here, with recordings on this PC.'],
        ['look', '#0ea37a', 'Zoom and follow people', 'Zoom, look around and save views. The phone finds people by itself, without the internet.'],
        ['screens', '#0ea5e9', 'Files into phone apps', 'Put a file from this PC straight into a phone app on the second screen.'],
        ['wifi', '#6d5dfc', 'Devices come back', 'Changed the Wi-Fi? Phones and TVs are found again without a restart.'],
      ] },
    { version: '1.17.4',
      phone: [
        ['screens', '#0ea5e9', 'Second screen scrolls', 'Phone apps in the window on the PC now scroll with the mouse wheel and no longer flicker.'],
      ],
      pc: [
        ['mic', '#0d9488', 'Talk to DropWave (beta)', 'Say it in Hindi or English, hands free. An extra module: install it only if you want it.'],
        ['bot', '#6d5dfc', 'AI apps', 'Let Claude, Cursor or VS Code use DropWave on this PC. Off until you turn it on.'],
        ['ring', '#2f6bff', 'Broken-screen kit (beta)', 'A phone with a dead screen: use it from here with a mouse, and copy its files out.'],
        ['look', '#0ea37a', 'More on Home', 'Reply to notifications, see what moved between devices, and find every PC tool.'],
      ] },
    { version: '1.17.2',
      phone: [
        ['look', '#6d5dfc', 'A new glass look', 'The tools you use most come first on Home, and Send to another phone is right there.'],
        ['disc', '#0ea37a', 'Storage rescue', 'Copy big videos and chat media to the PC, check every copy, then free the space.'],
        ['live', '#e5304a', 'Go live (beta)', 'Stream the camera or a game to YouTube, Twitch and others. Needs the internet.'],
        ['screens', '#0ea5e9', 'Second screen', 'Your phone’s apps on the PC, while the phone stays free. Open it from the PC.'],
      ],
      pc: [
        ['look', '#6d5dfc', 'A new glass look', 'Your phone’s controls, music and calls are now on Home, with the tools you use most.'],
        ['screens', '#0ea5e9', 'Second screen', 'Your phone’s apps in a window here, with mouse and keyboard, while the phone stays free.'],
        ['disc', '#0ea37a', 'Storage rescue', 'The phone copies big videos here, checks every copy, then frees its space.'],
      ] },
    { version: '1.17.1',
      phone: [
        ['wifi', '#0ea37a', 'Send without a router', 'The PC makes its own Wi-Fi. Scan its code and send, no internet needed.'],
        ['bolt', '#6d5dfc', 'Faster transfers', 'Phone and PC now pick the quickest way between them by themselves.'],
        ['pause', '#0ea5e9', 'Pause and go on', 'Stop a big file from the phone or the PC, then go on from the same place.'],
        ['gear', '#e0663a', 'Settings without a PC', 'Updates, privacy, look and language now open from the gear on the start screen.'],
      ],
      pc: [
        ['wifi', '#0ea37a', 'Send without a router', 'This PC can make its own Wi-Fi for the phone. Open Connect a phone, then No Wi-Fi here.'],
        ['bolt', '#6d5dfc', 'Faster transfers', 'Phone and PC now pick the quickest way between them by themselves.'],
        ['pause', '#0ea5e9', 'Pause and go on', 'Stop a big file from the phone or the PC, then go on from the same place.'],
        ['chart', '#d4930b', 'PC monitor', 'Memory, processor and network speed in a small window on top. Turn it on from PC monitor on Home.'],
      ] },
  ];
  const num = (v) => String(v || '').split('.').map((x) => parseInt(x, 10) || 0);
  const cmp = (a, b) => { const x = num(a), y = num(b); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
  const entry = (kind, version) => { const e = LIST.find((l) => l[kind]?.length && cmp(l.version, version) <= 0); return e ? { version: e.version, items: e[kind] } : null; };
  const due = (kind, version, seen) => { const e = entry(kind, version); return e && cmp(e.version, seen) > 0 ? e : null; };

  // ---------- the phone's card ----------
  const KEY = 'dw_news';
  const P = {
    wifi: '<path d="M5 12.6a10 10 0 0 1 14 0M8.5 16.1a5 5 0 0 1 7 0M2 8.8a15 15 0 0 1 20 0M12 20h.01"/>',
    bolt: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    pause: '<circle cx="12" cy="12" r="9"/><path d="M10 9v6M14 9v6"/>',
    gear: '<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>',
    look: '<path d="m12 3 1.9 5.1L19 10l-5.100 1.900L12 17l-1.900-5.100L5 10l5.100-1.900z"/><path d="M19 16v4M17 18h4"/>',
    disc: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="m4.900 4.900 4.300 4.300M14.800 14.800l4.300 4.300M14.800 9.200l4.300-4.300M4.900 19.100l4.300-4.300"/>',
    live: '<path d="M7.800 16.200a6 6 0 0 1 0-8.400M16.200 7.800a6 6 0 0 1 0 8.400M4.900 19.100a10 10 0 0 1 0-14.200M19.100 4.900a10 10 0 0 1 0 14.200"/><circle cx="12" cy="12" r="2"/>',
    screens: '<rect x="2" y="3" width="14" height="11" rx="2"/><path d="M6 18h4"/><rect x="14" y="9" width="8" height="12" rx="2"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/>',
    bot: '<rect x="3" y="8" width="18" height="12" rx="3"/><path d="M12 4v4M8.500 13v2M15.500 13v2"/>',
    ring: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.500"/><path d="m5.700 5.700 3.800 3.800M14.500 14.500l3.800 3.800M14.500 9.500l3.800-3.800M5.700 18.300l3.800-3.800"/>',
    cam: '<path d="m22 8-6 4 6 4z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    chart: '<path d="M3 12h4l3 8 4-16 3 8h4"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[k]}</svg>`;
  const CSS = `
  .dwn { position:fixed; inset:0; z-index:180; display:flex; align-items:flex-end; justify-content:center; background:rgba(4,6,12,.55); animation:dwnF .2s ease-out; }
  .dwn-c { width:100%; max-width:560px; max-height:92%; display:flex; flex-direction:column; padding:26px 22px calc(20px + env(safe-area-inset-bottom)); border-radius:28px 28px 0 0; color:var(--fg); background:var(--bg); border-top:1px solid var(--line2); animation:dwnU .34s cubic-bezier(.2,.85,.25,1); }
  @keyframes dwnF { from { opacity:0; } } @keyframes dwnU { from { transform:translateY(40%); } }
  @media (prefers-reduced-motion: reduce) { .dwn, .dwn-c { animation:none; } }
  .dwn h2 { margin:0; font-size:25px; line-height:1.2; font-weight:800; letter-spacing:-.025em; text-transform:none; color:var(--fg); }
  .dwn .v { margin-top:4px; font-size:13.5px; color:var(--muted); }
  .dwn ul { list-style:none; margin:16px 0 20px; padding:0; overflow:hidden auto; }
  .dwn li { display:flex; gap:14px; padding:11px 0; }
  .dwn svg { fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; flex:none; box-sizing:border-box; width:44px; height:44px; padding:11px; border-radius:15px; color:var(--t); background:color-mix(in oklab,var(--t) 15%,transparent); }
  .dwn b { display:block; font-size:15.5px; font-weight:700; line-height:1.3; } .dwn small { display:block; margin-top:3px; font-size:13.5px; line-height:1.45; color:var(--muted); }
  .dwn button { font:inherit; border:0; cursor:pointer; height:54px; flex:none; border-radius:16px; font-size:16px; font-weight:700; color:#fff; background:linear-gradient(120deg,var(--accent),var(--accent2)); }
  html[data-style="ink"] .dwn button { color:var(--bg); } .dwn button:focus-visible { outline:3px solid var(--accent); outline-offset:2px; }`;
  const seen = () => { try { return localStorage.getItem(KEY) || ''; } catch { return '999'; } };
  const mark = (v) => { try { localStorage.setItem(KEY, v); } catch { /* private mode */ } };
  let root = null, shown = '', back = null;
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() {
    if (!root) return;
    if (cmp(shown, seen()) > 0) mark(shown);
    document.removeEventListener('keydown', onKey);
    root.remove(); root = null; back?.focus?.();
  }
  function open(version) {
    const e = entry('phone', version);
    if (root || !e) return false;
    if (!document.getElementById('dwn-css')) { const s = document.createElement('style'); s.id = 'dwn-css'; s.textContent = CSS; document.head.appendChild(s); }
    back = document.activeElement; shown = e.version;
    root = document.createElement('div');
    root.className = 'dwn'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'What’s new');
    root.innerHTML = `<div class="dwn-c"><h2>What’s new</h2><div class="v">Version ${e.version}</div>
      <ul>${e.items.map(([ic, t, h, p]) => `<li style="--t:${t}">${svg(ic)}<span><b>${h}</b><small>${p}</small></span></li>`).join('')}</ul><button>Got it</button></div>`;
    root.addEventListener('click', (x) => { if (x.target === root) close(); });
    root.querySelector('button').onclick = close;
    document.addEventListener('keydown', onKey);
    document.body.appendChild(root);
    root.querySelector('button').focus({ preventScroll: true });
    return true;
  }
  function auto({ version, fresh }) {
    if (!version) return false;
    if (fresh) { if (!seen()) mark(version); return false; }
    return due('phone', version, seen()) ? open(version) : false;
  }
  window.DWNews = { entry, due, open, close, auto, isOpen: () => !!root };
})();
