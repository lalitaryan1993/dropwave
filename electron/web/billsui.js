// Phone page: "Bills and recharges" (electricity, mobile and DTH recharges, Wi-Fi, rent, EMIs).
//  - The list, late first: tap a bill to mark it paid (the date moves on) or edit it.
//  - Reminders: this phone schedules them itself (native alarm), so they come at 9 in the morning
//    even away from home Wi-Fi, and stop once anyone marks the bill paid.
// DropWave never reads SMS or mail for this: bills come only from what the family adds.
// The list lives on the PC (bills.json). Shared logic: bills.js (window.DWBills).
// Uses window.DW_PAGE = { api, myId, toast, pcName() }. Exposes window.DWBillsUI = { open(), command(c), sync() }.
(function () {
  const B = window.DWBills;
  const P = () => window.DW_PAGE || {};
  const DW = window.Capacitor?.Plugins?.DropWave || null;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const toast = (m) => (P().toast ? P().toast(m) : console.log(m));
  const IC = {
    back: '<path d="m15 18-6-6 6-6"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', ok: '<path d="M20 6 9 17l-5-5"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    undo: '<path d="M3 7v6h6"/><path d="M21 17a9 9 0 0 0-15-6.7L3 13"/>', edit: '<path d="M12 20h9"/><path d="M16.4 3.6a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/>',
    trash: '<path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.94 1.94 0 0 0 3.4 0M4 2C2.8 3.7 2 5.7 2 8M22 8c0-2.3-.8-4.3-2-6"/>',
    shield: '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/>',
    power: '<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>',
    mobile: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
    dth: '<path d="M4 10a7.31 7.31 0 0 0 10 10Z"/><path d="m9 15 3-3M17 13a6 6 0 0 0-6-6M21 13A10 10 0 0 0 11 3"/>',
    internet: '<path d="M12 20h.01M2 8.82a15 15 0 0 1 20 0M5 12.86a10 10 0 0 1 14 0M8.5 16.43a5 5 0 0 1 7 0"/>',
    gas: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z"/>',
    water: '<path d="M7 16.3c2.2 0 4-1.8 4-4 0-1.2-.6-2.3-1.8-3.3S7.1 6.5 7 5.3c-.2 1.2-1 2.6-2.2 3.7S3 11.1 3 12.3c0 2.2 1.8 4 4 4zM12.6 6.6A11 11 0 0 0 14 3c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.9 5"/>',
    rent: '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .7-1.5l7-6a2 2 0 0 1 2.6 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    card: '<rect width="20" height="14" x="2" y="5" rx="2"/><path d="M2 10h20"/>',
    loan: '<path d="M10 18v-7M11.12 2.2a2 2 0 0 1 1.76 0l7.87 3.84c.57.28.37 1.14-.26 1.14H3.51c-.63 0-.83-.86-.26-1.14zM14 18v-7M18 18v-7M3 22h18M6 18v-7"/>',
    insurance: '<path d="M22 12a10.06 10.06 1 0 0-20 0Z"/><path d="M12 12v8a2 2 0 0 0 4 0M12 2v1"/>',
    school: '<path d="M21.4 10.9a1 1 0 0 0 0-1.8L12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    other: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"/>',
  };
  const HUE = { power: '#d97706', mobile: '#2563eb', dth: '#7c3aed', internet: '#0891b2', gas: '#ea580c', water: '#0284c7', rent: '#0f766e', card: '#be185d', loan: '#4f46e5', insurance: '#059669', school: '#9333ea', other: '#64748b' };
  const KIND_LABEL = { power: 'Electricity', mobile: 'Mobile', dth: 'DTH / TV', internet: 'Internet', gas: 'Gas', water: 'Water', rent: 'Rent', card: 'Credit card', loan: 'Loan', insurance: 'Insurance', school: 'School', other: 'Other' };
  const icon = (k) => I(IC[k] || IC.other);

  const css = document.createElement('style');
  css.textContent = `
  .dwb { position:fixed; inset:0; z-index:90; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2);
    --ba:#2dd4bf; --ba1:#0f766e; --ba2:#14b8a6; --bl:#fb923c; --bs:#fbbf24; --bp:#4ade80;
    font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; -webkit-tap-highlight-color:transparent; animation:dwbIn .22s cubic-bezier(.2,.8,.2,1); }
  @media (prefers-color-scheme:light) { .dwb { --ba:#0f766e; --bl:#c2410c; --bs:#b45309; --bp:#15803d; } }
  html.light .dwb { --ba:#0f766e; --bl:#c2410c; --bs:#b45309; --bp:#15803d; }
  @keyframes dwbIn { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
  @media (prefers-reduced-motion:reduce) { .dwb, .dwb * { animation:none !important; transition:none !important; } }
  .dwb * { box-sizing:border-box; }
  .dwb-away { display:flex; align-items:center; gap:10px; margin:0 0 12px; padding:10px 14px; border-radius:14px; font-size:13.5px; line-height:1.4; color:var(--muted,#a0a6bd); background:var(--raised,#1a1d27); border:1px solid var(--line,#ffffff1f); }
  .dwb-away i { flex:none; width:9px; height:9px; border-radius:50%; background:#f59e0b; }
  .dwb svg { width:22px; height:22px; flex:0 0 auto; }
  .dwb button, .dwb input, .dwb select { font:inherit; color:inherit; cursor:pointer; }
  .dwb-hd { display:flex; align-items:center; gap:8px; padding:calc(10px + env(safe-area-inset-top)) 12px 6px; }
  .dwb-hd h2 { flex:1; margin:0; font-size:19px; font-weight:750; letter-spacing:-.01em; text-transform:none; color:inherit; }
  .dwb-ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; border:0; background:var(--raised,#1a1d27); }
  .dwb-ib.pri { background:linear-gradient(135deg,var(--ba1),var(--ba2)); color:#fff; }
  .dwb-bd { flex:1; overflow-y:auto; padding:8px 16px calc(28px + env(safe-area-inset-bottom)); -webkit-overflow-scrolling:touch; }
  .dwb-hero { border-radius:22px; padding:16px; color:#fff; background:radial-gradient(120% 120% at 100% 0%,#ffffff22,transparent 55%),linear-gradient(135deg,#0f766e,#0d9488); box-shadow:0 14px 30px -18px #0f766e; }
  .dwb-hero.late { background:radial-gradient(120% 120% at 100% 0%,#ffffff22,transparent 55%),linear-gradient(135deg,#9a3412,#ea580c); box-shadow:0 14px 30px -18px #c2410c; }
  .dwb-hero small { display:block; font-size:12.5px; opacity:.85; font-weight:600; letter-spacing:.02em; }
  .dwb-hero b { display:block; font-size:21px; font-weight:780; letter-spacing:-.01em; margin-top:2px; }
  .dwb-hero .amt { font-size:30px; font-weight:800; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
  .dwb-hero .row { display:flex; align-items:flex-end; justify-content:space-between; gap:10px; }
  .dwb-hero .go { min-height:44px; padding:0 16px; border-radius:14px; border:0; background:#fff; color:#0f2b28; font-weight:750; display:inline-flex; align-items:center; gap:6px; }
  .dwb-hero.late .go { color:#7c2d12; }
  .dwb-hero .go svg { width:18px; height:18px; }
  .dwb-mini { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-top:10px; }
  .dwb-mini div { border-radius:16px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:10px 12px; }
  .dwb-mini small { display:block; font-size:12px; color:var(--faint,#8b90a0); font-weight:600; }
  .dwb-mini b { font-size:17px; font-weight:780; font-variant-numeric:tabular-nums; }
  .dwb-mini .l b { color:var(--bl); }
  .dwb-sec { display:flex; align-items:center; gap:7px; margin:20px 2px 8px; font-size:12px; font-weight:750; letter-spacing:.06em; text-transform:uppercase; color:var(--faint,#8b90a0); }
  .dwb-sec.late { color:var(--bl); } .dwb-sec.today { color:var(--bs); }
  .dwb-sec i { font-style:normal; min-width:18px; height:18px; padding:0 5px; border-radius:9px; background:var(--line,#ffffff1a); color:var(--fg,#e9ebf2); display:inline-grid; place-items:center; font-size:11px; letter-spacing:0; }
  .dwb-row { --s:var(--faint,#8b90a0); width:100%; display:flex; align-items:stretch; margin-bottom:8px; border-radius:18px; overflow:hidden; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:0; text-align:left; }
  .dwb-row:active { transform:scale(.99); }
  .dwb-row.late { --s:var(--bl); border-color:color-mix(in srgb,var(--bl) 40%,transparent); }
  .dwb-row.today { --s:var(--bs); border-color:color-mix(in srgb,var(--bs) 40%,transparent); }
  .dwb-row.soon { --s:var(--bs); }
  .dwb-row.later { --s:var(--fg,#e9ebf2); }
  .dwb-stub { width:60px; flex:0 0 auto; display:flex; flex-direction:column; align-items:center; justify-content:center; color:var(--s); background:color-mix(in srgb,var(--s) 10%,transparent); border-right:2px dotted color-mix(in srgb,var(--s) 35%,transparent); }
  .dwb-row.later .dwb-stub { background:color-mix(in srgb,var(--s) 5%,transparent); border-right-color:var(--line,#ffffff1f); }
  .dwb-stub b { font-size:21px; font-weight:800; line-height:1; font-variant-numeric:tabular-nums; }
  .dwb-stub small { font-size:10.5px; font-weight:750; text-transform:uppercase; margin-top:3px; }
  .dwb-mid { flex:1; min-width:0; display:flex; align-items:center; gap:10px; padding:12px 12px 12px 12px; }
  .dwb-ic { width:38px; height:38px; flex:0 0 auto; border-radius:12px; display:grid; place-items:center; color:var(--t); background:color-mix(in srgb,var(--t) 16%,transparent); }
  @media (prefers-color-scheme:dark) { .dwb-ic { color:color-mix(in srgb,var(--t) 65%,white); background:color-mix(in srgb,var(--t) 24%,transparent); } }
  html.light .dwb-ic { color:var(--t); background:color-mix(in srgb,var(--t) 16%,transparent); }
  .dwb-ic svg { width:19px; height:19px; }
  .dwb-mid .t { flex:1; min-width:0; }
  .dwb-mid b { display:block; font-weight:700; font-size:15.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dwb-mid small { display:block; font-size:12.5px; color:var(--faint,#8b90a0); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dwb-mid .r { text-align:right; flex:0 0 auto; }
  .dwb-mid .r b { font-size:15px; font-variant-numeric:tabular-nums; }
  .dwb-mid .r small { color:var(--s); font-weight:650; }
  .dwb-row.later .r small { color:var(--faint,#8b90a0); }
  .dwb-tag { display:inline-block; margin-left:6px; padding:1px 6px; border-radius:6px; font-size:10.5px; font-weight:700; vertical-align:2px; color:#7aa2ff; background:#2563eb22; }
  html.light .dwb-tag { color:#1d4ed8; }
  .dwb-card { border-radius:18px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:6px 12px; }
  .dwb-paid { display:flex; align-items:center; gap:10px; padding:8px 0; border-top:1px solid var(--line,#ffffff10); }
  .dwb-paid:first-child { border-top:0; }
  .dwb-paid .t { flex:1; min-width:0; } .dwb-paid b { display:block; font-size:14.5px; font-weight:680; }
  .dwb-paid small { display:block; font-size:12px; color:var(--faint,#8b90a0); }
  .dwb-paid .a { font-weight:700; font-variant-numeric:tabular-nums; }
  .dwb-paid button { width:40px; height:40px; border-radius:12px; border:0; background:none; color:var(--faint,#8b90a0); display:grid; place-items:center; }
  .dwb-paid button svg { width:18px; height:18px; }
  .dwb-paid .dwb-ic { width:32px; height:32px; border-radius:10px; } .dwb-paid .dwb-ic svg { width:16px; height:16px; }
  .dwb-note { display:flex; gap:10px; margin-top:16px; padding:12px 14px; border-radius:16px; background:color-mix(in srgb,var(--ba) 10%,transparent); color:var(--muted,#a0a6bd); font-size:13px; }
  .dwb-note svg { width:18px; height:18px; color:var(--ba); margin-top:1px; }
  .dwb-empty { margin-top:8px; padding:22px 18px; border-radius:22px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); }
  .dwb-empty .bi { width:48px; height:48px; border-radius:16px; display:grid; place-items:center; color:#fff; background:linear-gradient(135deg,#0f766e,#14b8a6); }
  .dwb-empty h3 { margin:12px 0 0; font-size:18px; } .dwb-empty p { margin:4px 0 14px; color:var(--muted,#a0a6bd); font-size:14px; }
  .dwb-tpl { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .dwb-tpl button { display:flex; align-items:center; gap:10px; padding:10px; border-radius:16px; border:1px solid var(--line,#ffffff1f); background:none; text-align:left; min-width:0; }
  .dwb-tpl button b { display:block; font-size:14.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .dwb-tpl button small { display:block; font-size:12px; color:var(--faint,#8b90a0); }
  .dwb-tpl .dwb-ic { width:34px; height:34px; }
  .dwb-scrim { position:fixed; inset:0; z-index:96; background:#0008; display:flex; flex-direction:column; justify-content:flex-end; animation:dwbFade .15s; }
  @keyframes dwbFade { from { opacity:0; } }
  .dwb-sheet { width:100%; border-radius:24px 24px 0 0; background:var(--bg,#0e1016); padding:10px 18px calc(18px + env(safe-area-inset-bottom)); animation:dwbUp .22s cubic-bezier(.2,.8,.2,1); max-height:92vh; overflow-y:auto; }
  @keyframes dwbUp { from { transform:translateY(40px); opacity:.6; } }
  .dwb-grab { width:40px; height:4px; border-radius:4px; background:var(--line2,#ffffff40); margin:0 auto 12px; }
  .dwb-sheet h3 { margin:0; font-size:18px; } .dwb-sheet p { margin:2px 0 14px; color:var(--muted,#a0a6bd); font-size:13.5px; }
  .dwb-sh { display:flex; align-items:center; gap:12px; margin-bottom:14px; } .dwb-sh p { margin:0; }
  .dwb-sh .dwb-ic { width:46px; height:46px; border-radius:14px; } .dwb-sh .dwb-ic svg { width:22px; height:22px; }
  .dwb-money { display:flex; align-items:center; gap:4px; min-height:64px; border-radius:18px; border:1.5px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:0 16px; }
  .dwb-money:focus-within { border-color:var(--ba); }
  .dwb-money span { font-size:24px; font-weight:700; color:var(--faint,#8b90a0); }
  .dwb-f .dwb-money input { margin:0; min-height:0; padding:0; border:0; border-radius:0; }
  .dwb-money input { flex:1; min-width:0; border:0; background:none; outline:none; font-size:30px; font-weight:800; font-variant-numeric:tabular-nums; color:var(--fg,#e9ebf2); }
  .dwb-next { display:flex; align-items:center; gap:8px; margin:12px 0 14px; padding:10px 12px; border-radius:14px; color:var(--ba); background:color-mix(in srgb,var(--ba) 11%,transparent); font-size:13.5px; font-weight:600; }
  .dwb-next svg { width:18px; height:18px; }
  .dwb-btn { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:48px; padding:0 14px; border-radius:15px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:700; font-size:15px; }
  .dwb-btn svg { width:18px; height:18px; } .dwb-btn:active { transform:scale(.97); }
  .dwb-btn.pri { border:0; color:#fff; background:linear-gradient(135deg,var(--ba1),var(--ba2)); box-shadow:0 10px 22px -12px var(--ba1); width:100%; }
  .dwb-btn.bad { color:var(--bl); }
  .dwb-two { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .dwb-f { display:block; margin-bottom:12px; font-size:13px; font-weight:650; color:var(--muted,#a0a6bd); }
  .dwb-f input, .dwb-f select { display:block; width:100%; margin-top:5px; min-height:48px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:0 12px; font-size:16px; color:var(--fg,#e9ebf2); outline:none; }
  .dwb-f input:focus, .dwb-f select:focus { border-color:var(--ba); }
  .dwb-chk { display:flex; align-items:center; gap:10px; margin:2px 0 14px; font-size:14.5px; }
  .dwb-chk input { width:22px; height:22px; accent-color:var(--ba1); }
  .dwb-chips { display:flex; gap:8px; overflow-x:auto; scrollbar-width:none; margin:0 -18px 12px; padding:0 18px; }
  .dwb-chips::-webkit-scrollbar { display:none; }
  .dwb-chip { flex:0 0 auto; display:flex; align-items:center; gap:7px; min-height:42px; padding:0 13px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:680; font-size:14px; color:var(--muted,#a0a6bd); }
  .dwb-chip svg { width:17px; height:17px; color:var(--t); }
  .dwb-chip[aria-selected=true] { color:var(--fg,#e9ebf2); border-color:var(--t); background:color-mix(in srgb,var(--t) 14%,transparent); }
  .dwb-err { color:var(--bl); font-size:13.5px; margin:-4px 0 10px; }
  .dwb-links { display:flex; justify-content:space-between; margin-top:10px; }
  .dwb-links button { min-height:44px; padding:0 8px; border:0; background:none; display:inline-flex; align-items:center; gap:6px; font-weight:650; font-size:14px; color:var(--muted,#a0a6bd); }
  .dwb-links button svg { width:17px; height:17px; }
  .dwb-links .bad { color:var(--bl); }
  `;
  document.head.appendChild(css);

  // ---- talking to the PC ----
  const waiting = new Map();
  function ask(data, ms = 12000) {
    const rid = Math.random().toString(36).slice(2, 10);
    if (!P().api) return Promise.reject(Object.assign(new Error('Connect to your PC first'), { away: true }));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { waiting.delete(rid); reject(new Error(`${P().pcName?.() || 'The PC'} didn’t answer. Is DropWave open there?`)); }, ms);
      waiting.set(rid, (r) => { clearTimeout(t); r.ok ? resolve(r) : reject(Object.assign(new Error(r.error || 'Couldn’t do that'), { h: r.h })); });
      P().api('/api/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: P().myId, type: 'bills', data: { ...data, rid } }) })
        .then((r) => { if (!r.ok) throw new Error('Not connected to the PC'); })
        .catch((e) => { clearTimeout(t); waiting.delete(rid); reject(Object.assign(e, { away: true })); }); // (it never got there)
    });
  }

  // ---- state ----
  let away = !P().api;
  const later = window.DWLater('dw.bills.later', { lists: ['bills', 'paid'], seen: (r, e) => (e.op.op === 'pay' ? r.bills.some((b) => b.id === e.op.id && b.due !== e.was.due) : !!e.tried && e.op.op === 'add' && r.bills.some((b) => b.name === e.op.bill?.name && !b.archived)) });
  let root = null, sheet = null, prevBack = null;
  let h = B.sanitize(store.get('dw.bills.h', null));
  const lang = () => B.langOf(window.DWTranslate?.get?.() || 'en');
  /** Saves the list here and hands this phone's reminders to Android (alarms that work offline). */
  function save() {
    store.set('dw.bills.h', h);
    if (DW?.billsSchedule) DW.billsSchedule({ items: B.alerts(h, Date.now(), { lang: lang() }) }).catch(() => {});
  }

  function open() {
    close();
    root = document.createElement('div');
    root.className = 'dwb';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Bills and recharges');
    document.body.appendChild(root);
    prevBack = window.dwBack;
    window.dwBack = () => (sheet ? (closeSheet(), true) : root ? (close(), true) : (prevBack ? prevBack() : false));
    render();
    sync();
  }
  function close() {
    closeSheet();
    if (!root) return;
    root.remove(); root = null;
    window.dwBack = prevBack; prevBack = null;
  }
  /** Fetches the list from the PC (also on connect, so reminders are fresh without opening the page). */
  async function sync() {
    try {
      const had = later.count(pcId());
      const r = await later.flush(pcId(), (o) => ask({ op: 'change', change: o }), () => ask({ op: 'state' }).then((x) => x.h));
      h = B.sanitize(r.h); away = false; store.set('dw.bills.pc', pcId()); save(); if (!sheet) render();
      if (had) toast(r.lost ? 'Some changes no longer fitted the list on the PC' : `Your changes are on ${P().pcName?.() || 'the PC'} now`);
    } catch (e) { if (e.away) { away = true; if (!sheet) render(); } else if (root) toast(e.message); }
  }
  /** A change: shown at once, then the PC's answer replaces it. */
  async function change(o) {
    let tmp = '';
    const r = B.applyOp(h, o, 'me', Date.now(), () => (tmp = 'tmp' + Math.random().toString(36).slice(2, 10)));
    if (r.error) { toast(r.error); return false; }
    const before = h;
    h = r.h; render();
    // No PC here, or older changes still wait: this one waits behind them.
    const keep = (tried = false) => { if (r.changed) later.add({ op: o, tried, tmp, pc: pcId() || store.get('dw.bills.pc', ''), was: { due: before.bills.find((b) => b.id === o.id)?.due } }); save(); render(); return { h, later: true }; };
    if (!P().api || later.count(pcId())) { const a = keep(); if (P().api) sync(); else away = true; render(); return a; }
    try { const a = await ask({ op: 'change', change: o }); h = B.sanitize(a.h); away = false; save(); render(); return a; }
    catch (e) {
      if (e.away) { away = true; return keep(true); }
      h = e.h ? B.sanitize(e.h) : before; render(); toast(e.message); return false; }
  }

  /** The line under the title while the PC is away or changes wait for it. */
  const pcId = () => P().pcId?.() || '';
  const awayNote = () => {
    const n = later.count(pcId() || null);
    if (!n && (!away || !store.get('dw.bills.pc', ''))) return '';
    return `<div class="dwb-away" role="status"><i></i><span>${n ? 'Saved on this phone. It goes to your PC when they’re connected.' : 'Your PC isn’t connected. You can carry on: changes go to it later.'}</span></div>`;
  };

  // ---- render ----
  function render() {
    if (!root) return;
    const scroll = root.querySelector('.dwb-bd')?.scrollTop || 0;
    const list = B.upcoming(h, Date.now());
    root.innerHTML = `
      <div class="dwb-hd"><button class="dwb-ib" data-a="close" aria-label="Back">${I(IC.back)}</button><h2>Bills and recharges</h2>${list.length ? `<button class="dwb-ib pri" data-a="add" aria-label="Add a bill">${I(IC.plus)}</button>` : ''}</div>
      <div class="dwb-bd">${awayNote()}${list.length || h.paid.length ? main(list) : start()}</div>`;
    root.querySelector('.dwb-bd').scrollTop = scroll;
  }

  function start() {
    return `<div class="dwb-empty"><div class="bi">${I(IC.bell)}</div><h3>Never miss a bill or a recharge</h3><p>Add it once with its date. This phone reminds you a few days before, even away from home, until someone marks it paid.</p>
      <div class="dwb-tpl">${B.TEMPLATES.slice(0, 8).map((t, i) => `<button data-tpl="${i}" style="--t:${HUE[t.kind]}"><span class="dwb-ic">${icon(t.kind)}</span><span style="min-width:0"><b>${esc(B.tplName(t, lang()))}</b><small>${esc(B.repeatText(t, lang()))}</small></span></button>`).join('')}</div></div>
      <div class="dwb-note">${I(IC.shield)}<span>DropWave never reads your SMS. Bills come only from what your family adds here.</span></div>`;
  }

  function main(list) {
    const now = Date.now();
    const ov = B.overview(h, now);
    const top = list[0];
    const money = (a, n) => (a > 0 ? B.rupees(a) : n === 1 ? '1 bill' : `${n} bills`);
    const hero = top ? `
      <div class="dwb-hero ${top.status === 'late' ? 'late' : ''}">
        <small>${top.status === 'late' ? 'Late' : 'Next up'}</small>
        <b>${esc(top.b.name)}</b>
        <div class="row"><div><div class="amt">${top.amount != null ? B.rupees(top.amount) : '—'}</div><small>${esc(`${B.dateText(top.b.due, lang())} · ${B.whenText(top.b, now, lang())}`)}</small></div>
        <button class="go" data-bill="${top.b.id}">${I(IC.ok)}${top.b.recharge ? 'Recharged' : 'Paid'}</button></div>
      </div>
      <div class="dwb-mini"><div class="${ov.late ? 'l' : ''}"><small>Late</small><b>${ov.late ? money(ov.lateAmount, ov.late) : 'None'}</b></div><div><small>Next 7 days</small><b>${ov.week ? money(ov.weekAmount, ov.week) : 'Nothing'}</b></div></div>` : '';
    const groups = [
      ['late', 'Late', list.filter((x) => x.status === 'late')],
      ['today', 'Due today', list.filter((x) => x.status === 'today')],
      ['soon', 'Coming up', list.filter((x) => x.status === 'soon' || (x.status === 'later' && x.days <= 7))],
      ['later', 'Later', list.filter((x) => x.status === 'later' && x.days > 7)],
    ].filter((g) => g[2].length);
    const rows = groups.map(([id, title, rs]) => `<div class="dwb-sec ${id}">${esc(title)}<i>${rs.length}</i></div>${rs.map(row).join('')}`).join('');
    const recent = h.paid.slice(-5).reverse().map((p) => {
      const b = h.bills.find((x) => x.id === p.bid); if (!b) return '';
      return `<div class="dwb-paid" style="--t:${HUE[b.kind] || HUE.other}"><span class="dwb-ic">${icon(b.kind)}</span><div class="t"><b>${esc(b.name)}</b><small>${esc(`${B.dateText(B.today(p.at), lang())}${p.by ? ` · ${p.by}` : ''}`)}</small></div><span class="a">${p.amount != null ? B.rupees(p.amount) : '—'}</span><button data-unpay="${p.id}" aria-label="Undo ${esc(b.name)}">${I(IC.undo)}</button></div>`;
    }).join('');
    return `${hero}${rows}
      ${recent ? `<div class="dwb-sec">Paid recently</div><div class="dwb-card">${recent}</div>` : ''}
      <div class="dwb-note">${I(IC.bell)}<span>Reminders come on this phone at 9 in the morning, even away from home. DropWave never reads your SMS.</span></div>`;
  }

  function row({ b, status, amount }) {
    const d = new Date(b.due + 'T00:00:00');
    return `<button class="dwb-row ${status}" data-bill="${b.id}" style="--t:${HUE[b.kind] || HUE.other}">
      <span class="dwb-stub"><b>${d.getDate()}</b><small>${esc(B.dateText(b.due, lang()).split(' ')[1])}</small></span>
      <span class="dwb-mid"><span class="dwb-ic">${icon(b.kind)}</span>
        <span class="t"><b>${esc(b.name)}${b.recharge ? '<span class="dwb-tag">Recharge</span>' : ''}</b><small>${esc([B.repeatText(b, lang()), b.ref].filter(Boolean).join(' · '))}</small></span>
        <span class="r"><b>${amount != null ? B.rupees(amount) : '—'}</b><small>${esc(B.whenText(b, Date.now(), lang()))}</small></span></span>
    </button>`;
  }

  // ---- sheets ----
  function openSheet(html, wire) {
    closeSheet();
    sheet = document.createElement('div');
    sheet.className = 'dwb dwb-scrim';
    sheet.style.background = '#0008';
    sheet.innerHTML = `<div class="dwb-sheet" role="dialog"><div class="dwb-grab"></div>${html}</div>`;
    sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
    document.body.appendChild(sheet);
    wire(sheet.querySelector('.dwb-sheet'));
  }
  function closeSheet() { sheet?.remove(); sheet = null; }

  /** Tapping a bill: mark it paid (the main thing), or edit / remove it. */
  function billSheet(id) {
    const b = h.bills.find((x) => x.id === id); if (!b) return;
    const amount = B.expected(h, b);
    const next = B.nextDue(b);
    const last = B.lastPaid(h, b.id);
    openSheet(`<div class="dwb-sh" style="--t:${HUE[b.kind] || HUE.other}"><span class="dwb-ic">${icon(b.kind)}</span><div><h3>${esc(b.recharge ? `${b.name} done?` : `Paid ${b.name}?`)}</h3><p>${esc(`Due ${B.dateText(b.due, lang())} · ${B.whenText(b, Date.now(), lang())}`)}</p></div></div>
      <label class="dwb-f">Amount paid<div class="dwb-money"><span>₹</span><input inputmode="decimal" data-f="amount" value="${amount ?? ''}" placeholder="0"></div></label>
      ${last ? `<p style="margin:-4px 0 0">${esc(`Last time: ${last.amount != null ? B.rupees(last.amount) : 'no amount'} on ${B.dateText(B.today(last.at), lang())}`)}</p>` : ''}
      <div class="dwb-next">${I(IC.bell)}${esc(next ? (b.recharge ? `Next recharge by ${B.dateText(next, lang())}` : `Next one due ${B.dateText(next, lang())}`) : 'A one-time bill: it moves to Paid recently')}</div>
      <button class="dwb-btn pri" data-a="ok">${I(IC.ok)}${b.recharge ? 'Mark recharged' : 'Mark paid'}</button>
      <div class="dwb-links"><button data-a="edit">${I(IC.edit)}Edit</button><button data-a="rm" class="bad">${I(IC.trash)}Remove</button></div>`, (el) => {
      el.addEventListener('click', async (e) => {
        const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
        if (a === 'edit') return formSheet({ edit: b });
        if (a === 'rm') {
          const btn = e.target.closest('[data-a]');
          if (!btn.dataset.sure) { btn.dataset.sure = '1'; btn.lastChild.textContent = 'Tap again to remove'; return; }
          closeSheet();
          if (await change({ op: 'remove', id: b.id })) toast(`Removed “${b.name}”`);
          return;
        }
        if (a === 'ok') {
          const v = el.querySelector('[data-f=amount]').value.replace(/[^\d.]/g, '');
          closeSheet();
          if (await change({ op: 'pay', id: b.id, amount: v === '' ? null : Number(v) })) toast(next ? `${b.name} paid · next on ${B.dateText(next, lang())}` : `${b.name} paid`);
        }
      });
    });
  }

  /** Add (init.template) or edit (init.edit) a bill. */
  function formSheet(init) {
    const edit = init.edit;
    const fromT = (t) => ({ name: t ? B.tplName(t, lang()) : '', kind: t?.kind || 'other', amount: t?.amount ?? '', recharge: !!t?.recharge, repeat: t?.repeat || 'month', every: t?.every || 1, remind: t?.remind ?? 3 });
    let f = edit ? { name: edit.name, kind: edit.kind, amount: edit.amount ?? '', recharge: edit.recharge, repeat: edit.repeat, every: edit.every, remind: edit.remind, due: edit.due, ref: edit.ref || '' }
      : { ...fromT(init.template), due: B.addDays(B.today(), 7), ref: '' };
    const opt = (v, label, cur) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;
    const body = () => `<h3>${esc(edit ? `Edit ${edit.name}` : 'Add a bill')}</h3><p>${edit ? 'Changes reach every phone at home.' : 'Pick one or write your own.'}</p>
      ${edit ? '' : `<div class="dwb-chips">${B.TEMPLATES.map((x, i) => `<button class="dwb-chip" data-t="${i}" aria-selected="${f.kind === x.kind && f.name === B.tplName(x, lang())}" style="--t:${HUE[x.kind]}">${icon(x.kind)}${esc(B.tplName(x, lang()))}</button>`).join('')}</div>`}
      <label class="dwb-f">Name<input data-f="name" value="${esc(f.name)}" maxlength="40" placeholder="Electricity"></label>
      <div class="dwb-two"><label class="dwb-f">Amount (₹, optional)<input inputmode="decimal" data-f="amount" value="${esc(f.amount)}" placeholder="Changes"></label>
        <label class="dwb-f">${esc(f.recharge ? 'Plan ends on' : 'Next due date')}<input type="date" data-f="due" value="${esc(f.due)}"></label></div>
      <div class="dwb-two"><label class="dwb-f">Repeats<select data-f="repeat">${opt('month', 'Monthly', f.repeat)}${opt('days', 'Every few days', f.repeat)}${opt('year', 'Yearly', f.repeat)}${opt('once', 'Just once', f.repeat)}</select></label>
        ${f.repeat === 'month' || f.repeat === 'days' ? `<label class="dwb-f">${esc(f.repeat === 'days' ? 'Every how many days' : 'Every how many months')}<input inputmode="numeric" data-f="every" value="${esc(f.every)}"></label>` : `<label class="dwb-f">Remind<select data-f="remind">${[0, 1, 2, 3, 5, 7, 15].map((n) => opt(n, n === 0 ? 'On the day' : n === 1 ? '1 day before' : `${n} days before`, f.remind)).join('')}</select></label>`}</div>
      ${f.repeat === 'month' || f.repeat === 'days' ? `<label class="dwb-f">Remind<select data-f="remind">${[0, 1, 2, 3, 5, 7, 15].map((n) => opt(n, n === 0 ? 'On the day' : n === 1 ? '1 day before' : `${n} days before`, f.remind)).join('')}</select></label>` : ''}
      <label class="dwb-chk"><input type="checkbox" data-f="recharge" ${f.recharge ? 'checked' : ''}>Prepaid recharge</label>
      <label class="dwb-f">Number or account (optional)<input data-f="ref" value="${esc(f.ref)}" maxlength="40" placeholder="98xxxxxx21"></label>
      <div class="dwb-err" hidden></div>
      <button class="dwb-btn pri" data-a="ok">${I(IC.ok)}${edit ? 'Save' : 'Add bill'}</button>`;
    const read = (el) => {
      const v = (k) => el.querySelector(`[data-f=${k}]`);
      f = { ...f, name: v('name').value, amount: v('amount').value.replace(/[^\d.]/g, ''), due: v('due').value, repeat: v('repeat').value, remind: Number(v('remind').value), recharge: v('recharge').checked, ref: v('ref').value };
      if (v('every')) f.every = Number(v('every').value.replace(/\D/g, '')) || 1;
    };
    openSheet(body(), (el) => {
      const redraw = () => { el.innerHTML = `<div class="dwb-grab"></div>${body()}`; };
      el.addEventListener('change', (e) => { if (e.target.dataset.f === 'repeat' || e.target.dataset.f === 'recharge') { read(el); if (e.target.dataset.f === 'repeat') f.every = f.repeat === 'days' ? 28 : 1; redraw(); } });
      el.addEventListener('click', async (e) => {
        const tb = e.target.closest('[data-t]');
        if (tb) { read(el); f = { ...f, ...fromT(B.TEMPLATES[+tb.dataset.t]) }; redraw(); return; }
        if (!e.target.closest('[data-a=ok]')) return;
        read(el);
        const bill = { ...f, amount: f.amount === '' ? null : Number(f.amount) };
        const o = edit ? { op: 'edit', id: edit.id, bill } : { op: 'add', bill };
        const test = B.applyOp(h, o);
        const err = el.querySelector('.dwb-err');
        if (test.error) { err.hidden = false; err.textContent = test.error; return; }
        closeSheet();
        if (await change(o)) toast(edit ? 'Saved' : `Added “${bill.name}”. Reminders are on.`);
      });
    });
  }

  // ---- taps ----
  document.addEventListener('click', (e) => {
    if (!root || !root.contains(e.target)) return;
    const b = e.target.closest('button'); if (!b) return;
    const ds = b.dataset;
    if (ds.a === 'close') return close();
    if (ds.a === 'add') return formSheet({ template: null });
    if (ds.tpl != null) return formSheet({ template: B.TEMPLATES[+ds.tpl] });
    if (ds.bill) return billSheet(ds.bill);
    if (ds.unpay) return change({ op: 'unpay', id: ds.unpay }).then((a) => a && toast('Undone: it’s due again'));
  });

  /** Commands from the PC. Returns true when it was one of ours. */
  function command(c) {
    if (!c || typeof c.type !== 'string' || !c.type.startsWith('bills-')) return false;
    (async () => {
      if (c.cid && DW?.linkClaim) { try { if (!(await DW.linkClaim({ id: String(c.cid) })).ok) return; } catch {} }
      if (c.type === 'bills-reply') { const w = waiting.get(c.rid); if (w) { waiting.delete(c.rid); w(c); } return; }
      if (c.type === 'bills-state' && c.h) { if (later.count(pcId())) return; h = B.sanitize(c.h); save(); if (root && !sheet) render(); } // (ours go first)
    })();
    return true;
  }

  window.DWBillsUI = { open, command, sync };
})();
