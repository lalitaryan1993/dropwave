/* The first-time guide on the phone: language, connecting to the PC, and "I want to…" that opens the
   right tool. Opens once by itself on a new phone; again from Settings › Show the guide.
     DWGuide.open({ connect, goals, onLang })
       connect  function: adds the "connect your PC" step, whose button runs it (the app's start screen)
       goals    [[icon, colour, want, tool, run]]
     DWGuide.seen()  true once it was shown on this phone */
(function () {
  const KEY = 'dw_guide';
  const P = {
    send: '<path d="M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3"/>',
    phones: '<rect x="2" y="5" width="7" height="14" rx="2"/><rect x="15" y="5" width="7" height="14" rx="2"/><path d="M11 9.5q1 2.5 0 5"/>',
    tv: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
    cast: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M10 8.5v5l4-2.5z"/>',
    scan: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2M7 12h10"/>',
    photo: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-4.5-4.5L6 21"/>',
    music: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    print: '<path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8" rx="1"/>',
    mouse: '<rect x="6" y="3" width="12" height="18" rx="6"/><path d="M12 7v4"/>',
    home: '<path d="m3 11 9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    bill: '<path d="M5 2v20l2.5-1.5L10 22l2-1.5 2 1.5 2.5-1.5L19 22V2zM9 8h6M9 12h6"/>',
    chev: '<path d="m9 6 6 6-6 6"/>',
  };
  const svg = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${P[k]}</svg>`;
  const CSS = `
  .dwgd { position:fixed; inset:0; z-index:200; display:flex; flex-direction:column; background:var(--bg); color:var(--fg); padding:max(14px,env(safe-area-inset-top)) 20px calc(18px + env(safe-area-inset-bottom)); }
  .dwgd button { font:inherit; color:inherit; background:none; border:0; cursor:pointer; }
  .dwgd svg { fill:none; stroke:currentColor; stroke-width:2; stroke-linecap:round; stroke-linejoin:round; }
  .dwgd-top { display:flex; align-items:center; justify-content:space-between; min-height:48px; }
  .dwgd-dots { display:flex; gap:6px; } .dwgd-dots i { width:16px; height:6px; border-radius:3px; background:var(--line2); transition:width .2s; } .dwgd-dots i.on { width:32px; background:var(--accent); }
  .dwgd-skip { min-height:48px; padding:0 4px 0 16px !important; color:var(--muted) !important; font-size:14.5px !important; font-weight:600 !important; }
  .dwgd-body { flex:1; min-height:0; overflow:hidden auto; display:flex; flex-direction:column; width:100%; max-width:520px; margin:0 auto; }
  .dwgd-in { margin:auto 0; padding:12px 0; animation:dwgd .24s ease-out; } @keyframes dwgd { from { transform:translateX(14px); } }
  @media (prefers-reduced-motion: reduce) { .dwgd-in { animation:none; } }
  .dwgd h1 { margin:0; font-size:28px; line-height:1.2; font-weight:800; letter-spacing:-.025em; text-wrap:balance; }
  .dwgd p { margin:8px 0 0; font-size:15.5px; line-height:1.5; color:var(--muted); }
  .dwgd-logo { width:76px; height:76px; border-radius:22px; display:block; margin-bottom:22px; }
  .dwgd-l { margin:28px 0 8px; font-size:13.5px; font-weight:700; color:var(--muted); }
  .dwgd-lang { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .dwgd-lang button { height:56px; border-radius:16px; border:1.5px solid var(--line2); background:var(--raised); font-size:17px; font-weight:650; }
  .dwgd-lang button.on { border-color:var(--accent); background:color-mix(in oklab,var(--accent) 12%,var(--raised)); }
  .dwgd ol { list-style:none; margin:26px 0 0; padding:0; counter-reset:n; }
  .dwgd li { display:flex; gap:14px; padding:13px 0; font-size:16px; line-height:1.45; } .dwgd li + li { border-top:1px solid var(--line); }
  .dwgd li::before { counter-increment:n; content:counter(n); flex:none; width:30px; height:30px; border-radius:50%; display:grid; place-items:center; font-size:14.5px; font-weight:800; color:var(--accent); background:color-mix(in oklab,var(--accent) 15%,transparent); }
  .dwgd-goals { margin-top:18px; }
  .dwgd-goal { width:100%; display:flex; align-items:center; gap:14px; min-height:64px; padding:8px 2px !important; text-align:left; } .dwgd-goal + .dwgd-goal { border-top:1px solid var(--line) !important; }
  .dwgd-goal:active { opacity:.6; }
  .dwgd-goal > svg:first-child { flex:none; box-sizing:border-box; width:46px; height:46px; padding:11px; border-radius:15px; color:var(--t); background:color-mix(in oklab,var(--t) 14%,transparent); }
  .dwgd-goal span { flex:1; min-width:0; } .dwgd-goal b { display:block; font-size:15.5px; font-weight:680; line-height:1.3; } .dwgd-goal small { display:block; margin-top:2px; font-size:13.5px; color:var(--muted); }
  .dwgd-goal > svg:last-child { width:18px; height:18px; color:var(--faint); flex:none; }
  .dwgd-foot { display:flex; gap:10px; width:100%; max-width:520px; margin:0 auto; padding-top:12px; }
  .dwgd-foot button { height:54px; border-radius:16px; font-size:16px; font-weight:700; } .dwgd-foot .b { padding:0 20px; color:var(--muted); } .dwgd-foot .n { flex:1; color:#fff; background:linear-gradient(120deg,var(--accent),var(--accent2)); }
  html[data-style="ink"] .dwgd-foot .n { color:var(--bg); }
  .dwgd :focus-visible { outline:3px solid var(--accent); outline-offset:2px; }`;

  const lang = () => { try { return localStorage.getItem('dw_lang') || 'en'; } catch { return 'en'; } };
  const setLang = (l) => { try { localStorage.setItem('dw_lang', l); } catch { /* private mode */ } window.DWTranslate?.set(l); };

  function open({ connect = null, goals = [], onLang } = {}) {
    if (document.querySelector('.dwgd')) return;
    if (!document.getElementById('dwgd-css')) { const s = document.createElement('style'); s.id = 'dwgd-css'; s.textContent = CSS; document.head.appendChild(s); }
    const steps = ['hello', ...(connect ? ['connect'] : []), 'goals'];
    let at = 0;
    const back = document.activeElement;
    const root = document.createElement('div');
    root.className = 'dwgd'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-modal', 'true'); root.setAttribute('aria-label', 'Guide');
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.body.appendChild(root);
    const key = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    function close() {
      try { localStorage.setItem(KEY, '1'); } catch { /* private mode */ }
      document.removeEventListener('keydown', key);
      document.body.style.overflow = overflow;
      root.remove(); back?.focus?.();
    }
    const page = {
      hello: () => `<img class="dwgd-logo" src="icon-192.png" alt=""><h1>Welcome to DropWave Hub</h1><p>Your phone, PC and TV work together here. No account, and nothing goes to the internet.</p>
        <div class="dwgd-l">Language</div><div class="dwgd-lang" data-no-translate>${[['en', 'English'], ['hi', 'हिन्दी']].map(([k, t]) => `<button data-lang="${k}" aria-pressed="${lang() === k}" class="${lang() === k ? 'on' : ''}">${t}</button>`).join('')}</div>`,
      connect: () => `<h1>Connect your PC</h1><p>Once is enough. After that the phone finds the PC by itself.</p>
        <ol><li><span>Open DropWave Hub on your PC</span></li><li><span>Put the phone and the PC on the same Wi-Fi</span></li><li><span>Tap Scan for PCs, pick yours and type the PIN the PC shows</span></li></ol>`,
      goals: () => `<h1>What would you like to do?</h1><p>Tap one to open it now.</p><div class="dwgd-goals">${goals.map(([ic, tone, want, tool], i) => `<button class="dwgd-goal" data-goal="${i}" style="--t:${tone}">${svg(ic)}<span><b>${want}</b><small>${tool}</small></span>${svg('chev')}</button>`).join('')}</div>`,
    };
    function draw() {
      const s = steps[at], end = at === steps.length - 1;
      root.innerHTML = `<div class="dwgd-top"><div class="dwgd-dots" aria-label="Step ${at + 1} of ${steps.length}">${steps.map((_, i) => `<i class="${i === at ? 'on' : ''}"></i>`).join('')}</div><button class="dwgd-skip">${end ? 'Close' : 'Skip'}</button></div>
        <div class="dwgd-body"><div class="dwgd-in">${page[s]()}</div></div>
        <div class="dwgd-foot">${at ? '<button class="b">Back</button>' : ''}<button class="n">${s === 'connect' ? 'Scan for PCs' : end ? 'Done' : 'Next'}</button></div>`;
      root.querySelector('.dwgd-skip').onclick = () => (s === 'connect' ? go(1) : close());
      root.querySelector('.b')?.addEventListener('click', () => go(-1));
      root.querySelector('.n').onclick = () => { if (s === 'connect') { close(); connect(); } else if (end) close(); else go(1); };
      root.querySelectorAll('[data-lang]').forEach((b) => (b.onclick = () => { setLang(b.dataset.lang); onLang?.(b.dataset.lang); draw(); }));
      root.querySelectorAll('[data-goal]').forEach((b) => (b.onclick = () => { close(); goals[+b.dataset.goal][4](); }));
    }
    function go(d) { at = Math.max(0, Math.min(steps.length - 1, at + d)); draw(); root.querySelector('.n').focus({ preventScroll: true }); }
    draw();
  }

  window.DWGuide = { open, seen: () => { try { return localStorage.getItem(KEY) === '1'; } catch { return true; } } };
})();
