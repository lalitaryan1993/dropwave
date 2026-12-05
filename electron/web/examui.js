// Phone page: "Photo studio" (exam and form photos, documents, signing).
//  - Photo & signature: exact pixels and KB per exam (presets in exam.js), crop with a finger, turn,
//    clean up the paper, name and date strip. Save to the phone, send to the PC, or keep it.
//  - My documents (DropWave app only): Aadhaar, marksheets… kept encrypted on this phone, opened with
//    the fingerprint (or the phone's screen lock). Never sent anywhere unless the user sends one.
//  - The signing pad the PC asks for ("Sign a PDF" on the PC): sign with a finger, it goes back to the PC.
// Uses window.DW_PAGE = { api, myId, toast, pcName(), sendToPc(files) } set up by index.html.
// Exposes window.DWExamUI = { open(where?), command(c) }.
(function () {
  const X = window.DWExam;
  const P = () => window.DW_PAGE || {};
  const DW = window.Capacitor?.Plugins?.DropWave || null;
  const APP = !!DW;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const post = (path, body) => P().api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: P().myId, ...body }) });
  const toast = (m) => (P().toast ? P().toast(m) : console.log(m));
  const errOf = (e) => String(e?.message || e || 'Something went wrong');

  const IC = {
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    chev: '<path d="m9 18 6-6-6-6"/>',
    img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    cam: '<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
    lock: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    finger: '<path d="M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4"/><path d="M14 13.12c0 2.38 0 6.38-1 8.88"/><path d="M17.29 21.02c.12-.6.43-2.3.5-3.02"/><path d="M2 12a10 10 0 0 1 18-6"/><path d="M2 16h.01"/><path d="M21.8 16c.2-2 .131-5.354 0-6"/><path d="M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2"/><path d="M8.65 22c.21-.66.45-1.32.57-2"/><path d="M9 6.8a6 6 0 0 1 9 5.2v2"/>',
    pen: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    pc: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
    ok: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3"/>',
    warn: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>',
    turn: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
    save: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
    send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    doc: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    edit: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
    open: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
    undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-1"/>',
    eraser: '<path d="m7 21-4.3-4.3a1 1 0 0 1 0-1.4l9.6-9.6a1 1 0 0 1 1.4 0l5.6 5.6a1 1 0 0 1 0 1.4L13 21"/><path d="M22 21H7M5 11l9 9"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>',
    text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    keep: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/><path d="M12 15v2"/>',
  };

  // ---- styles ------------------------------------------------------------------------------------
  const css = document.createElement('style');
  css.textContent = `
  .dwx { position:fixed; inset:0; z-index:91; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2);
    font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; -webkit-tap-highlight-color:transparent; animation:dwxIn .22s cubic-bezier(.2,.8,.2,1); }
  @keyframes dwxIn { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
  @keyframes dwxPop { from { opacity:0; transform:scale(.96); } to { opacity:1; transform:none; } }
  @media (prefers-reduced-motion:reduce) { .dwx, .dwx * { animation:none !important; transition:none !important; } }
  .dwx * { box-sizing:border-box; }
  .dwx svg { width:22px; height:22px; flex:0 0 auto; }
  .dwx button, .dwx input { font:inherit; color:inherit; }
  .dwx button { cursor:pointer; }
  .dwx-hd { display:flex; align-items:center; gap:8px; padding:calc(10px + env(safe-area-inset-top)) 12px 8px; }
  .dwx-hd h2 { flex:1; margin:0; font-size:19px; font-weight:750; letter-spacing:-.01em; text-transform:none; color:inherit; }
  .dwx-ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; border:0; background:var(--raised,#1a1d27); }
  .dwx-ib:active, .dwx-big:active, .dwx-row:active, .dwx-btn:active, .dwx-chip:active, .dwx-doc:active { transform:scale(.97); }
  .dwx-bd { flex:1; overflow-y:auto; padding:4px 16px calc(24px + env(safe-area-inset-bottom)); -webkit-overflow-scrolling:touch; }
  .dwx-big { display:flex; align-items:center; gap:14px; width:100%; min-height:72px; padding:14px 16px; margin:0 0 10px; border-radius:20px; text-align:left;
    border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:680; font-size:16px; }
  .dwx-big small { display:block; font-weight:450; font-size:13px; color:var(--faint,#8b90a0); margin-top:1px; }
  .dwx-big .dwx-bi { width:46px; height:46px; border-radius:14px; display:grid; place-items:center; background:color-mix(in srgb,var(--accent,#6d5dfc) 14%,transparent); color:var(--accent,#6d5dfc); }
  .dwx-big > span:nth-child(2) { flex:1; min-width:0; }
  .dwx-big > svg:last-child { color:var(--faint,#8b90a0); width:18px; height:18px; }
  .dwx-big.dwx-pri { border:0; color:#fff; background:linear-gradient(120deg,var(--accent,#6d5dfc),var(--accent2,#19b5d8)); box-shadow:0 14px 30px -14px var(--glow,#6d5dfc88); }
  .dwx-big.dwx-pri small { color:#ffffffd0; } .dwx-big.dwx-pri .dwx-bi { background:#ffffff26; color:#fff; } .dwx-big.dwx-pri > svg:last-child { color:#ffffffb0; }
  .dwx-big.dwx-off { opacity:.62; }
  .dwx-tag { display:inline-block; margin-left:6px; padding:1px 7px; border-radius:6px; font-size:10.5px; font-weight:800; letter-spacing:.05em; vertical-align:2px; background:color-mix(in srgb,var(--accent,#6d5dfc) 16%,transparent); color:var(--accent,#6d5dfc); }
  .dwx-note { display:flex; gap:10px; align-items:flex-start; margin:14px 2px 0; padding:11px 13px; border-radius:14px; font-size:13.5px; color:var(--muted,#a0a6bd); background:color-mix(in srgb,var(--good,#3ddc97) 10%,transparent); }
  .dwx-note svg { width:19px; height:19px; color:var(--good,#3ddc97); margin-top:1px; }
  .dwx-sec { margin:18px 2px 8px; font-size:12px; font-weight:750; letter-spacing:.06em; text-transform:uppercase; color:var(--faint,#8b90a0); }
  .dwx-chips { display:flex; gap:7px; overflow-x:auto; padding:2px 16px 4px; margin:0 -16px; scrollbar-width:none; }
  .dwx-chips::-webkit-scrollbar { display:none; }
  .dwx-chip { flex:0 0 auto; min-height:38px; padding:0 14px; border-radius:12px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:650; font-size:14px; color:var(--muted,#a0a6bd); }
  .dwx-chip[aria-pressed=true] { border-color:var(--accent,#6d5dfc); color:var(--accent,#6d5dfc); background:color-mix(in srgb,var(--accent,#6d5dfc) 13%,transparent); }
  .dwx-spec { display:flex; align-items:center; gap:8px; flex-wrap:wrap; margin:10px 0 0; padding:9px 12px; border-radius:12px; background:var(--line,#ffffff14); font-size:13.5px; }
  .dwx-spec b { font-variant-numeric:tabular-nums; } .dwx-spec i { font-style:normal; color:var(--faint,#8b90a0); } .dwx-spec .dwx-cm { margin-left:auto; font-size:12px; color:var(--faint,#8b90a0); }
  .dwx-fine { margin:6px 2px 0; font-size:12px; color:var(--faint,#8b90a0); }
  .dwx-cust { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px; }
  .dwx-cust label { display:flex; flex-direction:column; gap:4px; font-size:11.5px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--faint,#8b90a0); }
  .dwx-cust input, .dwx-field { width:100%; min-height:44px; padding:0 12px; border-radius:12px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-size:16px; font-weight:600; outline:none; }
  .dwx-cust input:focus, .dwx-field:focus { border-color:var(--accent,#6d5dfc); }
  .dwx-pick { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:16px; }
  .dwx-pick .dwx-big { flex-direction:column; align-items:flex-start; min-height:118px; margin:0; }
  .dwx-stage { position:relative; margin:14px -16px 0; height:min(52vh,430px); display:grid; place-items:center; overflow:hidden; touch-action:none;
    background:repeating-conic-gradient(var(--line,#ffffff10) 0 25%,transparent 0 50%) 0 0/18px 18px; }
  .dwx-stage .dwx-pic { position:relative; overflow:hidden; max-width:calc(100% - 28px); max-height:calc(100% - 28px); border-radius:6px; box-shadow:0 10px 30px -12px #0008; }
  .dwx-stage canvas { display:block; width:100%; height:100%; }
  .dwx-crop { position:absolute; outline:2px solid #fff; box-shadow:0 0 0 9999px rgba(8,10,18,.58); border-radius:2px; }
  .dwx-crop::before, .dwx-crop::after { content:''; position:absolute; inset:0; pointer-events:none;
    background:linear-gradient(90deg,transparent 33.2%,#ffffff55 33.3%,#ffffff55 33.6%,transparent 33.7%,transparent 66.4%,#ffffff55 66.5%,#ffffff55 66.8%,transparent 66.9%); }
  .dwx-crop::after { transform:none; background:linear-gradient(180deg,transparent 33.2%,#ffffff55 33.3%,#ffffff55 33.6%,transparent 33.7%,transparent 66.4%,#ffffff55 66.5%,#ffffff55 66.8%,transparent 66.9%); }
  .dwx-tools { display:flex; align-items:center; gap:8px; margin:12px 0 0; }
  .dwx-tools input[type=range] { flex:1; accent-color:var(--accent,#6d5dfc); }
  .dwx-sw { display:flex; align-items:center; gap:12px; width:100%; min-height:56px; padding:8px 14px; margin:8px 0 0; border-radius:16px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); text-align:left; }
  .dwx-sw .dwx-t { flex:1; } .dwx-sw .dwx-t b { display:block; font-weight:650; } .dwx-sw .dwx-t small { color:var(--faint,#8b90a0); font-size:12.5px; }
  .dwx-tg { position:relative; width:50px; height:30px; border-radius:15px; background:var(--line2,#ffffff2e); transition:background .2s; flex:0 0 auto; }
  .dwx-tg::after { content:''; position:absolute; top:3px; left:3px; width:24px; height:24px; border-radius:50%; background:#fff; transition:transform .2s; box-shadow:0 1px 3px #0005; }
  .dwx-sw[aria-checked=true] .dwx-tg { background:var(--accent,#6d5dfc); } .dwx-sw[aria-checked=true] .dwx-tg::after { transform:translateX(20px); }
  .dwx-strip { display:grid; grid-template-columns:1fr 128px; gap:8px; margin-top:8px; }
  .dwx-foot { padding:10px 14px calc(12px + env(safe-area-inset-bottom)); border-top:1px solid var(--line,#ffffff1f); background:var(--panel,#161a27f2); backdrop-filter:blur(14px); }
  .dwx-res { display:flex; align-items:center; gap:12px; }
  .dwx-res .dwx-th { width:52px; height:52px; border-radius:10px; background:var(--line,#ffffff14); display:grid; place-items:center; overflow:hidden; flex:0 0 auto; }
  .dwx-res .dwx-th img { max-width:100%; max-height:100%; }
  .dwx-res .dwx-kb { font-size:22px; font-weight:750; font-variant-numeric:tabular-nums; line-height:1.1; } .dwx-res .dwx-kb small { font-size:13px; font-weight:650; color:var(--muted,#a0a6bd); margin-left:3px; }
  .dwx-res .dwx-px { font-size:12.5px; color:var(--faint,#8b90a0); font-variant-numeric:tabular-nums; }
  .dwx-fit { display:inline-flex; align-items:center; gap:5px; padding:5px 10px; border-radius:99px; font-size:12.5px; font-weight:700; margin-left:auto; white-space:nowrap; }
  .dwx-fit svg { width:15px; height:15px; }
  .dwx-fit.ok { background:color-mix(in srgb,var(--good,#3ddc97) 16%,transparent); color:var(--good,#3ddc97); }
  .dwx-fit.bad { background:color-mix(in srgb,var(--bad,#ff6369) 15%,transparent); color:var(--bad,#ff6369); }
  .dwx-acts { display:grid; grid-template-columns:repeat(var(--n,3),1fr); gap:8px; margin-top:10px; }
  .dwx-btn { display:flex; align-items:center; justify-content:center; gap:7px; min-height:48px; padding:0 10px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:650; font-size:14.5px; }
  .dwx-btn svg { width:19px; height:19px; }
  .dwx-btn.dwx-pri { border:0; color:#fff; background:linear-gradient(120deg,var(--accent,#6d5dfc),var(--accent2,#19b5d8)); }
  .dwx-btn.dwx-danger { color:var(--bad,#ff6369); }
  .dwx-btn:disabled { opacity:.45; }
  /* My documents */
  .dwx-lock { display:flex; flex-direction:column; align-items:center; text-align:center; padding:28px 12px 8px; }
  .dwx-lock .dwx-fp { position:relative; width:112px; height:112px; border-radius:36px; display:grid; place-items:center; color:#fff;
    background:linear-gradient(140deg,var(--accent,#6d5dfc),var(--accent2,#19b5d8)); box-shadow:0 20px 44px -18px var(--glow,#6d5dfc99); }
  .dwx-lock .dwx-fp svg { width:56px; height:56px; stroke-width:1.6; }
  .dwx-lock .dwx-fp::after { content:''; position:absolute; inset:-8px; border-radius:42px; border:2px solid color-mix(in srgb,var(--accent,#6d5dfc) 40%,transparent); animation:dwxRing 2.4s ease-out infinite; }
  @keyframes dwxRing { from { opacity:.9; transform:scale(.94); } to { opacity:0; transform:scale(1.12); } }
  .dwx-lock h3 { margin:22px 0 4px; font-size:20px; font-weight:750; text-transform:none; letter-spacing:-.01em; color:inherit; }
  .dwx-lock p { margin:0 0 20px; color:var(--muted,#a0a6bd); font-size:14.5px; max-width:320px; }
  .dwx-lock .dwx-btn { width:100%; max-width:320px; min-height:54px; font-size:16px; }
  .dwx-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .dwx-doc { position:relative; display:flex; flex-direction:column; border-radius:18px; overflow:hidden; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); text-align:left; padding:0; }
  .dwx-doc .dwx-dt { aspect-ratio:4/3; display:grid; place-items:center; background:var(--line,#ffffff10); overflow:hidden; }
  .dwx-doc .dwx-dt img { width:100%; height:100%; object-fit:cover; }
  .dwx-doc .dwx-dt svg { width:34px; height:34px; color:var(--faint,#8b90a0); }
  .dwx-doc .dwx-dt .dwx-pdf { display:flex; flex-direction:column; align-items:center; gap:4px; color:#e5484d; font-weight:800; font-size:12px; letter-spacing:.06em; }
  .dwx-doc .dwx-dt .dwx-pdf svg { color:#e5484d; }
  .dwx-doc .dwx-dn { padding:9px 11px 11px; } .dwx-doc .dwx-dn b { display:block; font-size:14.5px; font-weight:650; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dwx-doc .dwx-dn small { color:var(--faint,#8b90a0); font-size:12px; }
  .dwx-add { border-style:dashed; align-items:center; justify-content:center; min-height:170px; gap:8px; color:var(--accent,#6d5dfc); font-weight:700; background:transparent; }
  .dwx-add svg { width:28px; height:28px; }
  .dwx-view { display:grid; place-items:center; min-height:46vh; margin:6px -16px 0; padding:14px; background:var(--line,#ffffff0d); }
  .dwx-view img { max-width:100%; max-height:62vh; border-radius:8px; box-shadow:0 12px 30px -14px #000a; }
  .dwx-sheet { position:fixed; inset:0; z-index:95; display:flex; flex-direction:column; justify-content:flex-end; background:#0008; animation:dwxIn .18s ease; }
  .dwx-sheet > div { padding:18px 16px calc(18px + env(safe-area-inset-bottom)); border-radius:24px 24px 0 0; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2); }
  .dwx-sheet h3 { margin:0 0 12px; font-size:18px; font-weight:750; text-transform:none; color:inherit; letter-spacing:-.01em; }
  .dwx-sheet .dwx-chips { flex-wrap:wrap; overflow:visible; margin:10px 0 14px; padding:0; }
  /* signing pad */
  .dwx-sign { z-index:99; background:var(--bg,#0e1016); }
  .dwx-sign .dwx-sbd { flex:1; display:flex; flex-direction:column; padding:0 16px calc(12px + env(safe-area-inset-bottom)); min-height:0; }
  .dwx-sign .dwx-who { font-size:13.5px; color:var(--muted,#a0a6bd); margin:-4px 0 10px 4px; }
  .dwx-sign .dwx-pad { position:relative; flex:1; min-height:160px; display:grid; place-items:center; }
  .dwx-sign .dwx-paper { position:relative; width:100%; max-height:100%; border-radius:18px; background:#fff; box-shadow:0 14px 40px -18px #000c; overflow:hidden; animation:dwxPop .25s ease; }
  .dwx-sign .dwx-paper canvas { position:absolute; inset:0; width:100%; height:100%; }
  .dwx-sign .dwx-line { position:absolute; left:7%; right:7%; bottom:24%; border-bottom:2px dashed #c8ccd8; pointer-events:none; }
  .dwx-sign .dwx-xmark { position:absolute; left:3%; bottom:25%; color:#c0c4cf; font-size:22px; pointer-events:none; }
  .dwx-sign .dwx-hint { position:absolute; inset:0; display:grid; place-items:center; color:#9aa0ad; font-size:16px; pointer-events:none; transition:opacity .2s; }
  .dwx-sign .dwx-sbar { display:flex; align-items:center; gap:8px; margin-top:12px; }
  .dwx-sign .dwx-ink { width:40px; height:40px; border-radius:50%; border:2px solid transparent; display:grid; place-items:center; background:none; padding:0; }
  .dwx-sign .dwx-ink[aria-pressed=true] { border-color:var(--accent,#6d5dfc); } .dwx-sign .dwx-ink i { width:24px; height:24px; border-radius:50%; display:block; box-shadow:0 0 0 2px #ffffff40; }
  .dwx-sign .dwx-tip { text-align:center; font-size:13px; color:var(--faint,#8b90a0); margin-top:10px; }
  .dwx-sign .dwx-sbar .dwx-btn { min-height:46px; }
  .dwx-sign .dwx-sbar .dwx-send { flex:1; }
  @media (orientation:landscape) and (max-height:520px) { .dwx-sign .dwx-hd { padding-top:6px; padding-bottom:4px; } .dwx-sign .dwx-who { display:none; } }
  `;
  document.head.appendChild(css);

  // ---- shell ------------------------------------------------------------------------------------
  let el = null, prevBack = null;
  let st = null; // { screen, ... }
  const SCREENS = { home: 'Photo studio', resize: 'Photo & signature', docs: 'My documents', doc: '' };

  function open(where = 'home') {
    if (!el) {
      el = document.createElement('div');
      el.className = 'dwx';
      el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Photo studio');
      document.body.appendChild(el);
      prevBack = window.dwBack;
      window.dwBack = () => (el ? back() : (prevBack ? prevBack() : false));
      el.addEventListener('click', onClick);
      el.addEventListener('change', onChange);
      el.addEventListener('input', onInput);
      st = { screen: 'home', r: rState(), docs: { unlocked: false, items: [], busy: false } };
    }
    go(where);
  }
  function close() {
    if (!el) return;
    lockDocs(true);
    el.remove(); el = null;
    window.dwBack = prevBack; prevBack = null;
    if (st?.r?.out?.url) URL.revokeObjectURL(st.r.out.url);
    st = null;
  }
  function back() {
    if (document.querySelector('.dwx-sheet')) { document.querySelector('.dwx-sheet').remove(); return true; }
    if (!el) return false;
    if (st.screen === 'doc') return go('docs'), true;
    if (st.screen !== 'home') return go('home'), true;
    close(); return true;
  }
  function go(screen) { st.screen = screen; render(); el.querySelector('.dwx-bd')?.scrollTo(0, 0); }

  function render() {
    if (!el) return;
    const s = st.screen;
    const title = s === 'doc' ? (st.docs.cur?.name || 'Document') : SCREENS[s];
    const right = s === 'docs' && st.docs.unlocked ? `<button class="dwx-ib" data-act="lock" aria-label="Lock">${I(IC.lock)}</button>` : '';
    let html = `<div class="dwx-hd"><button class="dwx-ib" data-act="back" aria-label="${s === 'home' ? 'Close' : 'Back'}">${I(s === 'home' ? IC.x : IC.back)}</button><h2>${esc(title)}</h2>${right}</div>`;
    if (s === 'home') html += homeHtml();
    else if (s === 'resize') html += resizeHtml();
    else if (s === 'docs') html += docsHtml();
    else if (s === 'doc') html += docHtml();
    el.innerHTML = html;
    if (s === 'resize') mountStage();
  }

  // ---- home -------------------------------------------------------------------------------------
  function homeHtml() {
    return `<div class="dwx-bd">
      <button class="dwx-big dwx-pri" data-act="go" data-to="resize"><span class="dwx-bi">${I(IC.img)}</span><span>Photo &amp; signature<small>Exact size and KB for SSC, UPSC, IBPS, Railway, PAN…</small></span>${I(IC.chev)}</button>
      <button class="dwx-big${APP ? '' : ' dwx-off'}" data-act="go" data-to="docs"><span class="dwx-bi">${I(IC.finger)}</span><span>My documents<small>${APP ? 'Aadhaar, marksheets, certificates. Opens with your fingerprint.' : 'In the DropWave app for Android'}</small></span>${I(IC.chev)}</button>
      <button class="dwx-big" data-act="signinfo"><span class="dwx-bi">${I(IC.pen)}</span><span>Sign a PDF on the PC<small>On the PC: Photo studio › Sign a PDF. This phone becomes the signing pad.</small></span>${I(IC.chev)}</button>
      <div class="dwx-note">${I(IC.shield)}<span>Everything stays on this phone. Nothing is uploaded; a file leaves only when you send it.</span></div>
    </div>`;
  }

  // ---- photo & signature -----------------------------------------------------------------------
  function rState() {
    return {
      presetId: store.get('dw_exam_preset', 'ssc-photo'),
      cust: store.get('dw_exam_custom', { w: '300', h: '400', min: '20', max: '50', kind: 'photo' }),
      src: null, turned: null, rot: 0, view: { zoom: 1, cx: 0.5, cy: 0.5 },
      clean: null, strip: { on: false, name: store.get('dw_exam_name', ''), date: X.dateText() },
      out: null, busy: false,
    };
  }
  const R = () => st.r;
  const presetOf = (r) => (r.presetId === 'custom' ? X.custom(r.cust) : X.preset(r.presetId) || X.PRESETS[0]);
  const cleanOn = (r, p) => (r.clean == null ? p.kind !== 'photo' : r.clean);
  const range = (p) => `${p.min ? `${p.min}–` : 'up to '}${p.max} KB`;

  function resizeHtml() {
    const r = R(), p = presetOf(r);
    const examId = r.presetId === 'custom' ? 'custom' : p.exam;
    const exam = X.EXAMS.find((e) => e.id === examId);
    let h = '<div class="dwx-bd">';
    h += `<div class="dwx-chips" role="group" aria-label="Exam">${X.EXAMS.map((e) => `<button class="dwx-chip" data-act="exam" data-id="${e.id}" aria-pressed="${examId === e.id}">${esc(e.name)}</button>`).join('')}<button class="dwx-chip" data-act="exam" data-id="custom" aria-pressed="${examId === 'custom'}">Custom</button></div>`;
    if (exam) h += `<div class="dwx-chips" role="group" aria-label="What is it" style="margin-top:6px">${exam.items.map((it) => `<button class="dwx-chip" data-act="kind" data-id="${exam.id}-${it.kind}" aria-pressed="${p.kind === it.kind}">${esc(X.KINDS[it.kind].label)}</button>`).join('')}</div>`;
    else {
      h += `<div class="dwx-chips" style="margin-top:6px">${['photo', 'sign'].map((k) => `<button class="dwx-chip" data-act="ckind" data-k="${k}" aria-pressed="${r.cust.kind === k}">${X.KINDS[k].label}</button>`).join('')}</div>
        <div class="dwx-cust">
          <label>Width (px)<input inputmode="numeric" data-c="w" value="${esc(r.cust.w)}"></label><label>Height (px)<input inputmode="numeric" data-c="h" value="${esc(r.cust.h)}"></label>
          <label>Min (KB)<input inputmode="numeric" data-c="min" value="${esc(r.cust.min)}"></label><label>Max (KB)<input inputmode="numeric" data-c="max" value="${esc(r.cust.max)}"></label>
        </div>`;
    }
    h += `<div class="dwx-spec"><b>${p.w} × ${p.h} px</b><i>·</i><b>${range(p)}</b><i>·</i><span>JPG</span>${p.cm ? `<span class="dwx-cm">${esc(p.cm)}</span>` : ''}</div>`;
    if (exam) h += `<div class="dwx-fine">${esc(X.NOTICE)}</div>`;
    if (!r.src) {
      h += `<div class="dwx-pick">
        <label class="dwx-big dwx-pri"><span class="dwx-bi">${I(IC.cam)}</span><span>Take a photo<small>${p.kind === 'photo' ? 'Plain light wall behind you' : 'White paper, dark pen'}</small></span><input type="file" accept="image/*" capture="${p.kind === 'photo' ? 'user' : 'environment'}" data-pick hidden></label>
        <label class="dwx-big"><span class="dwx-bi">${I(IC.img)}</span><span>From gallery<small>Any photo</small></span><input type="file" accept="image/*" data-pick hidden></label>
      </div>`;
      h += '</div>';
      return h;
    }
    h += `<div class="dwx-stage" data-stage><div class="dwx-pic"><canvas></canvas><div class="dwx-crop"></div></div></div>
      <div class="dwx-tools">
        <button class="dwx-ib" data-act="rot" aria-label="Turn">${I(IC.turn)}</button>
        <input type="range" min="1" max="5" step="0.01" value="${r.view.zoom}" data-zoom aria-label="Zoom">
        <label class="dwx-ib" aria-label="Change picture">${I(IC.img)}<input type="file" accept="image/*" data-pick hidden></label>
      </div>
      <button class="dwx-sw" role="switch" aria-checked="${cleanOn(r, p)}" data-act="clean"><span class="dwx-t"><b>Clean up the paper</b><small>White background, darker ink</small></span><span class="dwx-tg"></span></button>`;
    if (p.kind === 'photo') {
      h += `<button class="dwx-sw" role="switch" aria-checked="${r.strip.on}" data-act="strip"><span class="dwx-t"><b>Name and date under the photo</b><small>Some forms ask for it</small></span><span class="dwx-tg"></span></button>`;
      if (r.strip.on) h += `<div class="dwx-strip"><input class="dwx-field" data-strip="name" placeholder="Your name" maxlength="40" value="${esc(r.strip.name)}"><input class="dwx-field" data-strip="date" maxlength="12" value="${esc(r.strip.date)}" aria-label="Date"></div>`;
    }
    h += '</div>';
    h += `<div class="dwx-foot" data-foot>${footHtml()}</div>`;
    return h;
  }

  function footHtml() {
    const r = R(), p = presetOf(r), o = r.out;
    const n = APP ? 3 : 2;
    const res = o
      ? `<div class="dwx-th"><img src="${o.url}" alt=""></div><div><div class="dwx-kb">${esc(X.kb(o.size).replace(/ KB$/, ''))}<small>${X.kb(o.size).endsWith('MB') ? '' : 'KB'}</small></div><div class="dwx-px">${p.w} × ${p.h} px</div></div>
         <span class="dwx-fit ${o.ok ? 'ok' : 'bad'}">${I(o.ok ? IC.ok : IC.warn)}${o.ok ? `Fits ${esc(range(p))}` : o.tooBig ? 'Too big' : 'Does not fit'}</span>`
      : `<div class="dwx-th"></div><div class="dwx-px">${r.busy ? 'Making it…' : ''}</div>`;
    return `<div class="dwx-res">${res}</div>
      <div class="dwx-acts" style="--n:${n}">
        <button class="dwx-btn dwx-pri" data-act="rsave" ${o ? '' : 'disabled'}>${I(IC.save)}Save</button>
        <button class="dwx-btn" data-act="rpc" ${o ? '' : 'disabled'}>${I(IC.send)}To PC</button>
        ${APP ? `<button class="dwx-btn" data-act="rkeep" ${o ? '' : 'disabled'}>${I(IC.keep)}Keep</button>` : ''}
      </div>`;
  }
  const redrawFoot = () => { const f = el?.querySelector('[data-foot]'); if (f) f.innerHTML = footHtml(); };

  async function pickImage(file) {
    if (!file) return;
    const r = R();
    try {
      r.src = await X.loadImage(file);
      r.rot = 0; r.view = { zoom: 1, cx: 0.5, cy: 0.5 }; r.turned = r.src;
      render(); update();
    } catch { toast('This picture could not be opened. Try a JPG.'); }
  }

  // The crop stage: a light copy of the photo with the crop frame; drag to move, pinch to zoom.
  function mountStage() {
    const r = R(); if (!r.src) return;
    const stage = el.querySelector('[data-stage]'); if (!stage) return;
    const pic = stage.querySelector('.dwx-pic'), cv = pic.querySelector('canvas');
    const t = X.sizeOf(r.turned);
    const k = Math.min(1, 1400 / Math.max(t.w, t.h));
    cv.width = Math.round(t.w * k); cv.height = Math.round(t.h * k);
    cv.getContext('2d').drawImage(r.turned, 0, 0, cv.width, cv.height);
    // Fit the picture box inside the stage keeping its shape.
    const sw = stage.clientWidth - 28, sh = stage.clientHeight - 28;
    const s = Math.min(sw / t.w, sh / t.h);
    pic.style.width = `${t.w * s}px`; pic.style.height = `${t.h * s}px`;
    placeCrop();
    const pts = new Map();
    let start = null;
    stage.onpointerdown = (e) => {
      stage.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      start = { view: { ...R().view }, pts: new Map([...pts].map(([id, q]) => [id, { ...q }])) };
    };
    stage.onpointermove = (e) => {
      if (!pts.has(e.pointerId) || !start) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const rr = R(), p = presetOf(rr), ts = X.sizeOf(rr.turned), effH = effHOf(rr, p);
      const scale = ts.w / pic.clientWidth;
      const ids = [...start.pts.keys()].filter((id) => pts.has(id));
      if (ids.length >= 2) {
        const d = (m) => Math.hypot(m.get(ids[0]).x - m.get(ids[1]).x, m.get(ids[0]).y - m.get(ids[1]).y);
        rr.view = { ...start.view, zoom: Math.max(1, Math.min(5, start.view.zoom * (d(pts) / Math.max(10, d(start.pts))))) };
      } else if (ids.length === 1) {
        const a = start.pts.get(ids[0]), b = pts.get(ids[0]);
        rr.view = X.pan(ts.w, ts.h, p.w, effH, start.view, (b.x - a.x) * scale, (b.y - a.y) * scale);
      }
      placeCrop();
      const z = el.querySelector('[data-zoom]'); if (z) z.value = rr.view.zoom;
      update();
    };
    const up = (e) => { pts.delete(e.pointerId); start = pts.size ? { view: { ...R().view }, pts: new Map([...pts].map(([id, q]) => [id, { ...q }])) } : null; };
    stage.onpointerup = up; stage.onpointercancel = up;
  }
  const effHOf = (r, p) => (r.strip.on && p.kind === 'photo' ? p.h - X.stripHeight(p.h) : p.h);
  function placeCrop() {
    const r = R(), p = presetOf(r), t = X.sizeOf(r.turned);
    const c = X.cropRect(t.w, t.h, p.w, effHOf(r, p), r.view);
    const box = el?.querySelector('.dwx-crop'); if (!box) return;
    Object.assign(box.style, { left: `${(c.x / t.w) * 100}%`, top: `${(c.y / t.h) * 100}%`, width: `${(c.w / t.w) * 100}%`, height: `${(c.h / t.h) * 100}%` });
  }

  let updT = 0, updN = 0;
  function update() {
    clearTimeout(updT);
    const r = R(); if (!r.src) return;
    r.busy = true;
    updT = setTimeout(async () => {
      const n = ++updN;
      const p = presetOf(r);
      try {
        const c = X.render(r.turned, p, { view: r.view, clean: cleanOn(r, p) ? 0.6 : 0, strip: r.strip.on && p.kind === 'photo' ? { name: r.strip.name, date: r.strip.date } : null });
        const o = await X.exportFit(c, p);
        if (n !== updN || !st) return;
        if (r.out?.url) URL.revokeObjectURL(r.out.url);
        r.out = { ...o, url: URL.createObjectURL(o.blob), size: o.bytes.length, name: X.fileName(p) };
      } catch (e) { toast(errOf(e)); }
      r.busy = false;
      redrawFoot();
    }, 160);
  }

  const b64 = (bytes) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (s) => { const bin = atob(s); const out = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i); return out; };

  async function saveOut() {
    const o = R().out; if (!o) return;
    if (APP && DW.examSave) {
      try { const r = await DW.examSave({ name: o.name, data: b64(o.bytes) }); toast(`Saved to ${r?.folder || 'Pictures/DropWave'}`); } catch (e) { toast(errOf(e)); }
      return;
    }
    const a = document.createElement('a'); a.href = o.url; a.download = o.name; document.body.appendChild(a); a.click(); a.remove();
  }
  async function sendOut() {
    const o = R().out; if (!o) return;
    if (!P().sendToPc) return toast('Connect to a PC first');
    P().sendToPc([new File([o.blob], o.name, { type: 'image/jpeg' })]);
  }

  // ---- My documents (DropWave app) --------------------------------------------------------------
  const D = () => st.docs;
  let idleT = 0;
  const LOCK_AFTER = 3 * 60 * 1000;
  const touchIdle = () => { clearTimeout(idleT); if (D()?.unlocked) idleT = setTimeout(() => lockDocs(), LOCK_AFTER); };
  function lockDocs(quiet) {
    if (!st?.docs?.unlocked) return;
    st.docs = { unlocked: false, items: [], busy: false };
    DW?.docsLock?.().catch(() => {});
    clearTimeout(idleT);
    if (!quiet && el && (st.screen === 'docs' || st.screen === 'doc')) { st.screen = 'docs'; render(); }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) lockDocs(); });

  function docsHtml() {
    const d = D();
    if (!APP) {
      return `<div class="dwx-bd"><div class="dwx-lock"><div class="dwx-fp">${I(IC.finger)}</div><h3>In the DropWave app</h3>
        <p>My documents keeps your Aadhaar, marksheets and certificates locked on your phone. It needs the DropWave app for Android.</p></div></div>`;
    }
    if (!d.unlocked) {
      return `<div class="dwx-bd"><div class="dwx-lock"><div class="dwx-fp">${I(IC.finger)}</div><h3>My documents</h3>
        <p>Aadhaar, PAN, marksheets and certificates, ready for any form. Kept encrypted on this phone; they open only with your fingerprint or screen lock.</p>
        <button class="dwx-btn dwx-pri" data-act="unlock" ${d.busy ? 'disabled' : ''}>${I(IC.finger)}Unlock</button></div>
        <div class="dwx-note">${I(IC.shield)}<span>Never uploaded. A document leaves this phone only when you send or share it.</span></div></div>`;
    }
    const cards = d.items.map((it) => `<button class="dwx-doc" data-act="doc" data-id="${esc(it.id)}">
      <span class="dwx-dt">${it.thumb ? `<img src="${esc(it.thumb)}" alt="">` : /pdf/.test(it.type) ? `<span class="dwx-pdf">${I(IC.doc)}PDF</span>` : I(IC.doc)}</span>
      <span class="dwx-dn"><b>${esc(it.name)}</b><small>${esc(X.kb(it.size))}</small></span></button>`).join('');
    return `<div class="dwx-bd">
      ${d.items.length ? '' : '<div class="dwx-fine" style="margin:0 2px 12px;font-size:14px">Add your documents once, then send them to any form in seconds.</div>'}
      <div class="dwx-grid">${cards}
        <label class="dwx-doc dwx-add">${I(IC.plus)}<span>Add a document</span><input type="file" accept="image/*,application/pdf" data-adddoc hidden></label>
      </div>
      <div class="dwx-note">${I(IC.shield)}<span>Locked again when you leave the app or after 3 minutes.</span></div>
    </div>`;
  }

  function docHtml() {
    const d = D(), it = d.cur;
    if (!it) return '<div class="dwx-bd"></div>';
    const img = /^image\//.test(it.type);
    return `<div class="dwx-bd">
      <div class="dwx-view">${img ? (d.curUrl ? `<img src="${d.curUrl}" alt="${esc(it.name)}">` : '<span class="dwx-fine">Opening…</span>') : `<div class="dwx-lock" style="padding:10px"><div class="dwx-fp" style="background:#e5484d;box-shadow:none">${I(IC.doc)}</div><h3 style="margin-top:16px">${esc(it.name)}</h3><p>PDF · ${esc(X.kb(it.size))}</p></div>`}</div>
      <div class="dwx-acts" style="--n:2;margin-top:14px">
        <button class="dwx-btn dwx-pri" data-act="dpc">${I(IC.send)}Send to PC</button>
        <button class="dwx-btn" data-act="dshare">${I(IC.share)}Share</button>
        ${img ? '' : `<button class="dwx-btn" data-act="dopen">${I(IC.open)}Open</button>`}
        <button class="dwx-btn" data-act="dren">${I(IC.edit)}Rename</button>
        <button class="dwx-btn dwx-danger" data-act="ddel">${I(IC.trash)}Delete</button>
      </div></div>`;
  }

  async function unlock() {
    const d = D();
    d.busy = true; render();
    try {
      await DW.docsUnlock({ title: 'My documents', subtitle: 'Unlock to see your documents' });
      const r = await DW.docsList();
      st.docs = { unlocked: true, items: r.items || [], busy: false };
      touchIdle();
    } catch (e) {
      d.busy = false;
      const m = errOf(e);
      if (!/cancel/i.test(m)) toast(/lock/i.test(m) && /set/i.test(m) ? 'Set a screen lock (fingerprint or PIN) in Settings first' : m);
    }
    render();
  }

  const SUGGEST = ['Aadhaar', 'PAN card', '10th marksheet', '12th marksheet', 'Graduation', 'Caste certificate', 'Domicile', 'Income certificate', 'Photo', 'Signature'];
  function askName(title, initial, okText) {
    return new Promise((resolve) => {
      const sh = document.createElement('div');
      sh.className = 'dwx-sheet';
      sh.innerHTML = `<div role="dialog" aria-label="${esc(title)}"><h3>${esc(title)}</h3>
        <input class="dwx-field" maxlength="60" value="${esc(initial)}" placeholder="Name" aria-label="Name">
        <div class="dwx-chips">${SUGGEST.map((s) => `<button class="dwx-chip" data-s="${esc(s)}">${esc(s)}</button>`).join('')}</div>
        <div class="dwx-acts" style="--n:2"><button class="dwx-btn" data-no>Cancel</button><button class="dwx-btn dwx-pri" data-yes>${esc(okText)}</button></div></div>`;
      document.body.appendChild(sh);
      const inp = sh.querySelector('input');
      const done = (v) => { sh.remove(); resolve(v); };
      sh.addEventListener('click', (e) => {
        const s = e.target.closest('[data-s]');
        if (s) { inp.value = s.textContent.trim(); return; }
        if (e.target === sh || e.target.closest('[data-no]')) return done(null);
        if (e.target.closest('[data-yes]')) return done(inp.value.trim() || initial || 'Document');
      });
      setTimeout(() => inp.focus(), 50);
    });
  }

  async function thumbOf(file) {
    if (!/^image\//.test(file.type)) return '';
    try {
      const img = await X.loadImage(file), s = X.sizeOf(img);
      const k = 360 / Math.max(s.w, s.h);
      const c = document.createElement('canvas'); c.width = Math.round(s.w * Math.min(1, k)); c.height = Math.round(s.h * Math.min(1, k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.72);
    } catch { return ''; }
  }

  async function addDoc(file, name) {
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return toast('That file is too big (over 25 MB)');
    const base = (name || file.name || 'Document').replace(/\.[a-z0-9]{2,4}$/i, '');
    const nm = name || await askName('Name this document', base, 'Save');
    if (!nm) return;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const r = await DW.docsAdd({ name: nm, type: file.type || 'application/octet-stream', data: b64(bytes), thumb: await thumbOf(file) });
      D().items = [r.item, ...D().items.filter((x) => x.id !== r.item.id)];
      toast(`Saved “${nm}” in My documents`);
      touchIdle();
      if (st.screen === 'docs') render();
    } catch (e) { handleDocErr(e); }
  }
  function handleDocErr(e) {
    const m = errOf(e);
    if (/locked/i.test(m)) { lockDocs(); toast('Locked. Unlock again.'); } else toast(m);
  }
  async function docFile(it) {
    const r = await DW.docsGet({ id: it.id });
    const ext = /pdf/.test(it.type) ? '.pdf' : /png/.test(it.type) ? '.png' : /jpe?g/.test(it.type) ? '.jpg' : '';
    return new File([unb64(r.data)], it.name.replace(/[\\/:*?"<>|]/g, '_') + (ext && !it.name.toLowerCase().endsWith(ext) ? ext : ''), { type: it.type });
  }
  async function openDoc(id) {
    const d = D(), it = d.items.find((x) => x.id === id); if (!it) return;
    if (d.curUrl) URL.revokeObjectURL(d.curUrl);
    d.cur = it; d.curUrl = null;
    go('doc');
    touchIdle();
    if (/^image\//.test(it.type)) {
      try { const f = await docFile(it); if (D().cur === it) { D().curUrl = URL.createObjectURL(f); render(); } } catch (e) { handleDocErr(e); }
    }
  }

  // ---- events -----------------------------------------------------------------------------------
  async function onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !el) return;
    touchIdle();
    const a = b.dataset.act, r = st.r;
    if (a === 'back') return back();
    if (a === 'go') return go(b.dataset.to);
    if (a === 'signinfo') return toast(`On ${P().pcName?.() || 'the PC'}: Photo studio › Sign a PDF. Pick the PDF and press “Sign on phone”.`);
    if (a === 'exam') {
      const id = b.dataset.id;
      if (id === 'custom') r.presetId = 'custom';
      else { const ex = X.EXAMS.find((x) => x.id === id), cur = presetOf(r); r.presetId = `${id}-${ex.items.some((it) => it.kind === cur.kind) ? cur.kind : ex.items[0].kind}`; }
      store.set('dw_exam_preset', r.presetId); r.clean = null;
      render(); return update();
    }
    if (a === 'kind') { r.presetId = b.dataset.id; store.set('dw_exam_preset', r.presetId); r.clean = null; render(); return update(); }
    if (a === 'ckind') { r.cust = { ...r.cust, kind: b.dataset.k }; store.set('dw_exam_custom', r.cust); r.clean = null; render(); return update(); }
    if (a === 'rot') { r.rot = (r.rot + 90) % 360; r.turned = X.turned(r.src, r.rot); r.view = { zoom: 1, cx: 0.5, cy: 0.5 }; render(); return update(); }
    if (a === 'clean') { r.clean = !cleanOn(r, presetOf(r)); b.setAttribute('aria-checked', String(r.clean)); return update(); }
    if (a === 'strip') { r.strip.on = !r.strip.on; render(); return update(); }
    if (a === 'rsave') return saveOut();
    if (a === 'rpc') return sendOut();
    if (a === 'rkeep') {
      const o = r.out; if (!o) return;
      if (!D().unlocked) { go('docs'); await unlock(); if (!D().unlocked) return; }
      const p = presetOf(r);
      await addDoc(new File([o.blob], o.name, { type: 'image/jpeg' }), `${p.examName} ${p.label.toLowerCase()}`);
      return;
    }
    if (a === 'unlock') return unlock();
    if (a === 'lock') return lockDocs();
    if (a === 'doc') return openDoc(b.dataset.id);
    const it = D().cur;
    if (!it) return;
    try {
      if (a === 'dpc') { if (!P().sendToPc) return toast('Connect to a PC first'); P().sendToPc([await docFile(it)]); }
      else if (a === 'dshare') await DW.docsShare({ id: it.id });
      else if (a === 'dopen') await DW.docsOpen({ id: it.id });
      else if (a === 'dren') {
        const nm = await askName('Rename', it.name, 'Rename'); if (!nm) return;
        await DW.docsRename({ id: it.id, name: nm }); it.name = nm; render();
      } else if (a === 'ddel') {
        if (!confirm(`Delete “${it.name}” from this phone? This can’t be undone.`)) return;
        await DW.docsDelete({ id: it.id });
        D().items = D().items.filter((x) => x.id !== it.id); D().cur = null;
        toast('Deleted'); go('docs');
      }
    } catch (e2) { handleDocErr(e2); }
  }
  function onChange(e) {
    const t = e.target;
    if (t.matches('[data-pick]')) { pickImage(t.files[0]); t.value = ''; }
    if (t.matches('[data-adddoc]')) { addDoc(t.files[0]); t.value = ''; }
  }
  function onInput(e) {
    const t = e.target, r = st?.r; if (!r) return;
    touchIdle();
    if (t.matches('[data-zoom]')) { r.view = { ...r.view, zoom: Number(t.value) }; placeCrop(); return update(); }
    if (t.dataset.c) {
      r.cust = { ...r.cust, [t.dataset.c]: t.value.replace(/[^\d]/g, '').slice(0, 4) }; store.set('dw_exam_custom', r.cust);
      const p = presetOf(r); const spec = el.querySelector('.dwx-spec'); if (spec) spec.querySelector('b').textContent = `${p.w} × ${p.h} px`;
      if (spec) spec.querySelectorAll('b')[1].textContent = range(p);
      placeCrop(); return update();
    }
    if (t.dataset.strip) { r.strip[t.dataset.strip] = t.value; if (t.dataset.strip === 'name') store.set('dw_exam_name', t.value); return update(); }
  }

  // Back from the scanner app / camera may arrive as a shared file: nothing to do here.

  // ---- the signing pad the PC asks for ----------------------------------------------------------
  let sign = null; // { id, el, pad, prevBack }
  function signOpen(c) {
    signClose(true);
    const id = String(c.id || '');
    const shape = Math.max(1.6, Math.min(8, Number(c.shape) || 3));
    const pc = P().pcName?.() || 'your PC';
    const s = document.createElement('div');
    s.className = 'dwx dwx-sign';
    s.setAttribute('role', 'dialog'); s.setAttribute('aria-label', 'Sign');
    s.innerHTML = `<div class="dwx-hd"><button class="dwx-ib" data-x aria-label="Cancel">${I(IC.x)}</button><h2>Sign for ${esc(pc)}</h2></div>
      <div class="dwx-sbd">
        ${c.doc ? `<div class="dwx-who">${I(IC.doc).replace('<svg ', '<svg style="width:15px;height:15px;vertical-align:-3px;margin-right:4px" ')}${esc(c.doc)}</div>` : ''}
        <div class="dwx-pad"><div class="dwx-paper"><canvas></canvas><div class="dwx-line"></div><span class="dwx-xmark">×</span><div class="dwx-hint">Sign here with your finger</div></div></div>
        <div class="dwx-tip">Turn the phone sideways for more room</div>
        <div class="dwx-sbar">
          <button class="dwx-ink" data-ink="#14215c" aria-pressed="true" aria-label="Blue ink"><i style="background:#14215c"></i></button>
          <button class="dwx-ink" data-ink="#111111" aria-pressed="false" aria-label="Black ink"><i style="background:#111"></i></button>
          <button class="dwx-btn" data-undo aria-label="Undo" disabled>${I(IC.undo)}</button>
          <button class="dwx-btn" data-clear aria-label="Clear" disabled>${I(IC.eraser)}</button>
          <button class="dwx-btn dwx-pri dwx-send" data-send disabled>${I(IC.send)}Send to PC</button>
        </div>
      </div>`;
    document.body.appendChild(s);
    // Landscape and full screen in the app: more room to sign.
    window.DW_APP?.setImmersive?.(true);
    const paper = s.querySelector('.dwx-paper'), cv = paper.querySelector('canvas');
    const size = () => {
      const box = s.querySelector('.dwx-pad');
      const w = box.clientWidth, h = box.clientHeight;
      // Upright phone: a taller pad (the signature is cropped to the ink anyway, and the PC fits its box to it).
      const k = w < h ? Math.min(shape, 1.7) : shape;
      const pw = Math.min(w, h * k);
      paper.style.width = `${pw}px`; paper.style.height = `${Math.min(h, pw / k)}px`;
      const tip = s.querySelector('.dwx-tip'); if (tip) tip.style.display = w < h && !window.DW_APP ? '' : 'none';
      sign?.pad?.resize();
    };
    const state = () => {
      const empty = sign.pad.empty();
      s.querySelector('[data-send]').disabled = empty; s.querySelector('[data-undo]').disabled = empty; s.querySelector('[data-clear]').disabled = empty;
      s.querySelector('.dwx-hint').style.opacity = empty ? '1' : '0';
    };
    sign = { id, el: s, prevBack: window.dwBack, onResize: () => setTimeout(size, 60) };
    size();
    sign.pad = X.signPad(cv, { color: '#14215c', width: 3, onChange: state });
    window.addEventListener('resize', sign.onResize);
    window.dwBack = () => { signCancel(); return true; };
    s.addEventListener('click', (e) => {
      const ink = e.target.closest('[data-ink]');
      if (ink) { s.querySelectorAll('[data-ink]').forEach((x) => x.setAttribute('aria-pressed', String(x === ink))); sign.pad.setColor(ink.dataset.ink); return; }
      if (e.target.closest('[data-undo]')) return sign.pad.undo();
      if (e.target.closest('[data-clear]')) return sign.pad.clear();
      if (e.target.closest('[data-x]')) return signCancel();
      if (e.target.closest('[data-send]')) return signSend();
    });
    post('/api/phone', { type: 'sign', data: { id, opened: true } }).catch(() => {});
    if (DW && document.hidden) DW.openFor?.({ action: 'sign', title: `${pc} wants your signature`, text: 'Tap to sign' }).catch(() => {});
    try { navigator.vibrate?.(30); } catch {}
  }
  function signClose(quiet) {
    if (!sign) return;
    window.removeEventListener('resize', sign.onResize);
    sign.pad?.destroy();
    sign.el.remove();
    window.dwBack = sign.prevBack;
    sign = null;
    window.DW_APP?.setImmersive?.(false);
    void quiet;
  }
  function signCancel() {
    if (!sign) return;
    post('/api/phone', { type: 'sign', data: { id: sign.id, cancel: true } }).catch(() => {});
    signClose();
  }
  async function signSend() {
    if (!sign || sign.pad.empty()) return;
    const png = sign.pad.toPng(3);
    const btn = sign.el.querySelector('[data-send]'); btn.disabled = true; btn.lastChild.textContent = 'Sending…';
    try {
      const r = await post('/api/phone', { type: 'sign', data: { id: sign.id, png: png.url, w: png.w, h: png.h } });
      if (r && r.ok === false) throw new Error('Not sent');
      signClose();
      toast(`Signature sent to ${P().pcName?.() || 'the PC'}`);
    } catch {
      btn.disabled = false; btn.lastChild.textContent = 'Send to PC';
      toast('Couldn’t send. Is the PC still on?');
    }
  }

  /** PC commands for this module. Returns true when handled. */
  function command(c) {
    if (!c || typeof c !== 'object') return false;
    if (c.type === 'sign-ask') { signOpen(c); return true; }
    if (c.type === 'sign-cancel') { if (sign && sign.id === String(c.id)) { signClose(); toast('The PC cancelled the signature'); } return true; }
    return false;
  }

  window.DWExamUI = { open, command };
})();
