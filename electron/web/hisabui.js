// Phone page: "Roz ka hisab" (the daily register for milk, maid, newspaper, water).
//  - Today: one tap at the door ("doodh aaya, 1.5 L" / "aaj chhutti").
//  - The month: a calendar to fix any day, the bill, "Paid", share the bill on WhatsApp, and save
//    the PDF on the PC (to print there).
// The register lives on the PC (hisab.json). Shared logic: hisab.js (window.DWHisab).
// Uses window.DW_PAGE = { api, myId, toast, pcName() }. Exposes window.DWHisabUI = { open(), command(c) }.
(function () {
  const H = window.DWHisab;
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
    back: '<path d="m15 18-6-6 6-6"/>', left: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 18 6-6-6-6"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
    ok: '<path d="M20 6 9 17l-5-5"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    pdf: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3"/>',
    rupee: '<path d="M6 3h12M6 8h12M6 13l8.5 8M6 13h3a5 5 0 0 0 0-10"/>',
    milk: '<path d="M8 2h8M9 2v2.8a4 4 0 0 1-.7 2.2l-.6.9A4 4 0 0 0 7 10.1V20a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-9.9a4 4 0 0 0-.7-2.2l-.6-.9a4 4 0 0 1-.7-2.2V2M7 15a6.5 6.5 0 0 1 5 0 6.5 6.5 0 0 0 5 0"/>',
    maid: '<path d="M3 3h.01M7 5h.01M11 7h.01M3 7h.01M7 9h.01M3 11h.01"/><rect x="15" y="5" width="4" height="4"/><path d="m19 9 2 2v10c0 .6-.4 1-1 1h-6c-.6 0-1-.4-1-1V11l2-2M13 14h8"/>',
    paper: '<path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2M18 14h-8M15 18h-5M10 6h8v4h-8z"/>',
    water: '<path d="M7 16.3c2.2 0 4-1.8 4-4 0-1.2-.6-2.3-1.8-3.3S7.1 6.5 7 5.3c-.2 1.2-1 2.6-2.2 3.7S3 11.1 3 12.3c0 2.2 1.8 4 4 4zM12.6 6.6A11 11 0 0 0 14 3c.5 2.5 2 4.9 4 6.5s3 3.5 3 5.5a6.98 6.98 0 0 1-11.9 5"/>',
    tuition: '<path d="M21.4 10.9a1 1 0 0 0 0-1.8L12.8 5.2a2 2 0 0 0-1.6 0L2.6 9.1a1 1 0 0 0 0 1.8l8.6 3.9a2 2 0 0 0 1.6 0zM22 10v6M6 12.5V16a6 3 0 0 0 12 0v-3.5"/>',
    cook: '<path d="M17 21a1 1 0 0 0 1-1v-5.4a1 1 0 0 1 .6-.9 4 4 0 0 0-2.1-7.6 5 5 0 0 0-9 0 4 4 0 0 0-2.1 7.6 1 1 0 0 1 .6.9V20a1 1 0 0 0 1 1zM6 17h12"/>',
    car: '<path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/>',
    other: '<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M16 8h-6a2 2 0 1 0 0 4h4a2 2 0 1 1 0 4H8M12 17.5v-11"/>',
  };
  const HUE = { milk: '#2f7fd8', maid: '#c4562f', paper: '#6b6259', water: '#0891b2', tuition: '#7c3aed', cook: '#d97706', car: '#0d9488', other: '#64748b' };

  const css = document.createElement('style');
  css.textContent = `
  .dwh { position:fixed; inset:0; z-index:90; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2);
    --hr:#b3301f; --hr2:#d1503a; --hm:#e5484d; --hp:#2fbf71; --hink:#7aa2ff;
    font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; -webkit-tap-highlight-color:transparent; animation:dwhIn .22s cubic-bezier(.2,.8,.2,1); }
  @media (prefers-color-scheme:light) { .dwh { --hink:#1e40af; --hm:#b42318; --hp:#1f7a4d; } }
  html.light .dwh { --hink:#1e40af; --hm:#b42318; --hp:#1f7a4d; }
  @keyframes dwhIn { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
  @media (prefers-reduced-motion:reduce) { .dwh, .dwh * { animation:none !important; transition:none !important; } }
  .dwh * { box-sizing:border-box; }
  .dwh-away { display:flex; align-items:center; gap:10px; margin:0 0 12px; padding:10px 14px; border-radius:14px; font-size:13.5px; line-height:1.4; color:var(--muted,#a0a6bd); background:var(--raised,#1a1d27); border:1px solid var(--line,#ffffff1f); }
  .dwh-away i { flex:none; width:9px; height:9px; border-radius:50%; background:#f59e0b; }
  .dwh svg { width:22px; height:22px; flex:0 0 auto; }
  .dwh button, .dwh input, .dwh select { font:inherit; color:inherit; cursor:pointer; }
  .dwh-hd { display:flex; align-items:center; gap:8px; padding:calc(10px + env(safe-area-inset-top)) 12px 6px; }
  .dwh-hd h2 { flex:1; margin:0; font-size:19px; font-weight:750; letter-spacing:-.01em; text-transform:none; color:inherit; }
  .dwh-hd h2 small { font-size:14px; font-weight:500; color:var(--faint,#8b90a0); margin-left:6px; }
  .dwh-ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; border:0; background:var(--raised,#1a1d27); }
  .dwh-bd { flex:1; overflow-y:auto; padding:8px 16px calc(28px + env(safe-area-inset-bottom)); -webkit-overflow-scrolling:touch; }
  .dwh-sec { display:flex; align-items:center; margin:20px 2px 8px; font-size:12px; font-weight:750; letter-spacing:.06em; text-transform:uppercase; color:var(--faint,#8b90a0); }
  .dwh-sec span { margin-left:auto; text-transform:none; letter-spacing:0; font-weight:600; }
  .dwh-today { border-radius:22px; overflow:hidden; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); }
  .dwh-th { display:flex; align-items:center; gap:10px; padding:14px 16px; color:#fff; background:repeating-linear-gradient(135deg,#ffffff0d 0 2px,transparent 2px 7px),linear-gradient(135deg,var(--hr),var(--hr2)); box-shadow:inset 0 -3px 0 #f4c34acc; }
  .dwh-th b { font-size:17px; font-weight:750; } .dwh-th small { display:block; font-size:12.5px; opacity:.85; }
  .dwh-row { display:flex; align-items:center; gap:12px; padding:12px 12px 12px 14px; border-top:1px solid var(--line,#ffffff10); }
  .dwh-row:first-of-type { border-top:0; }
  .dwh-ic { width:40px; height:40px; flex:0 0 auto; border-radius:12px; display:grid; place-items:center; color:var(--t); background:color-mix(in srgb,var(--t) 15%,transparent); }
  .dwh-ic svg { width:20px; height:20px; }
  .dwh-row .t { flex:1; min-width:0; } .dwh-row b { display:block; font-weight:700; font-size:16px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dwh-row small { display:block; font-size:12.5px; color:var(--faint,#8b90a0); }
  .dwh-row small.miss { color:var(--hm); font-weight:650; } .dwh-row small.more { color:var(--hp); font-weight:650; }
  .dwh-step { display:flex; align-items:center; border-radius:14px; border:1px solid var(--line,#ffffff1f); overflow:hidden; }
  .dwh-step button { width:42px; height:44px; border:0; background:none; display:grid; place-items:center; }
  .dwh-step button svg { width:18px; height:18px; }
  .dwh-step output { min-width:46px; text-align:center; font-weight:800; font-size:17px; font-variant-numeric:tabular-nums; color:var(--hink); }
  .dwh-step.zero output { color:var(--hm); }
  .dwh-tog { display:flex; border-radius:14px; border:1px solid var(--line,#ffffff1f); overflow:hidden; }
  .dwh-tog button { min-height:44px; padding:0 13px; border:0; background:none; font-weight:700; font-size:14px; color:var(--muted,#a0a6bd); }
  .dwh-tog button[aria-pressed=true].in { background:color-mix(in srgb,var(--hp) 18%,transparent); color:var(--hp); }
  .dwh-tog button[aria-pressed=true].out { background:color-mix(in srgb,var(--hm) 18%,transparent); color:var(--hm); }
  .dwh-off { font-size:13px; color:var(--faint,#8b90a0); padding:0 6px; }
  .dwh-chips { display:flex; gap:8px; overflow-x:auto; scrollbar-width:none; margin:0 -16px; padding:0 16px; }
  .dwh-chips::-webkit-scrollbar { display:none; }
  .dwh-chip { flex:0 0 auto; display:flex; align-items:center; gap:7px; min-height:42px; padding:0 14px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:680; font-size:14.5px; color:var(--muted,#a0a6bd); }
  .dwh-chip svg { width:18px; height:18px; color:var(--t); }
  .dwh-chip[aria-selected=true] { color:var(--t); border-color:var(--t); background:color-mix(in srgb,var(--t) 12%,transparent); }
  .dwh-chip.add { border-style:dashed; }
  .dwh-chip.add svg { color:inherit; }
  .dwh-card { margin-top:12px; border-radius:20px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:12px; }
  .dwh-mon { display:flex; align-items:center; gap:6px; margin-bottom:8px; }
  .dwh-mon b { flex:1; text-align:center; font-weight:750; font-size:15.5px; }
  .dwh-mon button { width:40px; height:40px; border-radius:12px; border:0; background:var(--line,#ffffff10); display:grid; place-items:center; }
  .dwh-mon button[disabled] { opacity:.3; }
  .dwh-mon svg { width:18px; height:18px; }
  .dwh-cal { display:grid; grid-template-columns:repeat(7,1fr); gap:5px; }
  .dwh-cal .w { text-align:center; font-size:11.5px; font-weight:700; color:var(--faint,#8b90a0); padding-bottom:2px; }
  .dwh .dwh-d { aspect-ratio:1/1.05; min-height:42px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:1px; border-radius:11px; border:1px solid var(--line,#ffffff1a); background:none; padding:0; color:var(--hink); }
  .dwh-d i { font-style:normal; font-size:10.5px; color:var(--faint,#8b90a0); line-height:1; }
  .dwh-d b { font-size:14.5px; font-weight:800; line-height:1.1; font-variant-numeric:tabular-nums; }
  .dwh-d.miss { color:var(--hm); background:color-mix(in srgb,var(--hm) 11%,transparent); border-color:color-mix(in srgb,var(--hm) 35%,transparent); }
  .dwh-d.more { color:var(--hp); background:color-mix(in srgb,var(--hp) 11%,transparent); border-color:color-mix(in srgb,var(--hp) 35%,transparent); }
  .dwh-d.off { border-style:dashed; color:var(--faint,#8b90a0); }
  .dwh-d.today { box-shadow:0 0 0 2px var(--hr2); }
  .dwh-d[disabled] { opacity:.45; }
  .dwh-bill { margin-top:12px; border-radius:20px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:14px 14px 12px; box-shadow:inset 0 3px 0 var(--hr2); }
  .dwh-l { display:flex; justify-content:space-between; gap:10px; padding:3px 0; font-size:14px; color:var(--muted,#a0a6bd); }
  .dwh-l span:last-child { color:var(--hink); font-variant-numeric:tabular-nums; font-weight:650; }
  .dwh-l.paid span:last-child { color:var(--hp); }
  .dwh-tot { display:flex; align-items:baseline; justify-content:space-between; margin-top:8px; padding-top:10px; border-top:1.5px solid currentColor; }
  .dwh-tot b { font-size:15px; } .dwh-tot strong { font-size:28px; font-weight:800; letter-spacing:-.02em; color:var(--hink); font-variant-numeric:tabular-nums; }
  .dwh-acts { display:grid; grid-template-columns:1.2fr 1fr 1fr; gap:8px; margin-top:12px; }
  .dwh-btn { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:46px; padding:0 12px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:700; font-size:14.5px; }
  .dwh-btn svg { width:18px; height:18px; } .dwh-btn:active { transform:scale(.97); }
  .dwh-btn.pri { border:0; color:#fff; background:linear-gradient(135deg,var(--hr),var(--hr2)); box-shadow:0 10px 22px -12px var(--hr); }
  .dwh-btn[disabled] { opacity:.45; }
  .dwh-empty { margin-top:8px; padding:22px 18px; border-radius:22px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); }
  .dwh-empty h3 { margin:0; font-size:18px; } .dwh-empty p { margin:4px 0 14px; color:var(--muted,#a0a6bd); font-size:14px; }
  .dwh-tpl { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .dwh-tpl button { display:flex; align-items:center; gap:10px; padding:11px; border-radius:16px; border:1px solid var(--line,#ffffff1f); background:none; text-align:left; }
  .dwh-tpl button b { display:block; font-size:15px; } .dwh-tpl button small { display:block; font-size:12px; color:var(--faint,#8b90a0); }
  .dwh-tpl .dwh-ic { width:36px; height:36px; }
  .dwh-scrim { position:fixed; inset:0; z-index:96; background:#0008; display:flex; flex-direction:column; justify-content:flex-end; animation:dwhFade .15s; }
  @keyframes dwhFade { from { opacity:0; } }
  .dwh-sheet { width:100%; border-radius:24px 24px 0 0; background:var(--bg,#0e1016); padding:10px 18px calc(18px + env(safe-area-inset-bottom)); animation:dwhUp .22s cubic-bezier(.2,.8,.2,1); max-height:92vh; overflow-y:auto; }
  @keyframes dwhUp { from { transform:translateY(40px); opacity:.6; } }
  .dwh-grab { width:40px; height:4px; border-radius:4px; background:var(--line2,#ffffff40); margin:0 auto 12px; }
  .dwh-sheet h3 { margin:0 0 4px; font-size:18px; } .dwh-sheet p { margin:0 0 14px; color:var(--muted,#a0a6bd); font-size:13.5px; }
  .dwh-big { display:flex; align-items:center; justify-content:space-between; gap:10px; margin:8px 0 14px; }
  .dwh-big button { width:58px; height:58px; border-radius:18px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); display:grid; place-items:center; }
  .dwh-big output { font-size:34px; font-weight:800; color:var(--hink); font-variant-numeric:tabular-nums; }
  .dwh-two { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .dwh-f { display:block; margin-bottom:12px; font-size:13px; font-weight:650; color:var(--muted,#a0a6bd); }
  .dwh-f input, .dwh-f select { display:block; width:100%; margin-top:5px; min-height:48px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); padding:0 12px; font-size:16px; color:var(--fg,#e9ebf2); outline:none; }
  .dwh-f input:focus { border-color:var(--hr2); }
  .dwh-err { color:var(--hm); font-size:13.5px; margin:-4px 0 10px; }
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
      P().api('/api/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: P().myId, type: 'hisab', data: { ...data, rid } }) })
        .then((r) => { if (!r.ok) throw new Error('Not connected to the PC'); })
        .catch((e) => { clearTimeout(t); waiting.delete(rid); reject(Object.assign(e, { away: true })); }); // (it never got there)
    });
  }

  // ---- state ----
  let away = !P().api;
  const samePaid = (r, o) => r.paid.filter((p) => p.sid === o.sid && p.month === o.month && p.amount === Number(o.amount)).length;
  const later = window.DWLater('dw.hisab.later', { lists: ['services', 'paid'], seen: (r, e) => !!e.tried && (e.op.op === 'pay' ? samePaid(r, e.op) > e.was.n : e.op.op === 'addService' && r.services.some((s) => s.name === e.op.service?.name && !s.archived)) });
  let root = null, sheet = null, prevBack = null;
  let h = H.sanitize(store.get('dw.hisab.h', null));
  let sel = store.get('dw.hisab.sel', '');
  let month = H.monthOf(H.today());
  // The app's language (Settings › Language); bills and ready-made names follow it, English otherwise.
  const appLang = () => H.langOf(window.DWTranslate?.get?.() || 'en');
  const locale = () => `${appLang()}-IN`;
  let busy = '';
  const save = () => store.set('dw.hisab.h', h);
  const active = () => h.services.filter((s) => !s.archived);

  function open() {
    close();
    month = Number(H.today().slice(8)) <= 7 ? H.addMonths(H.monthOf(H.today()), -1) : H.monthOf(H.today());
    root = document.createElement('div');
    root.className = 'dwh';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Daily register');
    document.body.appendChild(root);
    prevBack = window.dwBack;
    window.dwBack = () => (sheet ? (closeSheet(), true) : root ? (close(), true) : (prevBack ? prevBack() : false));
    render();
    refresh();
  }
  function close() {
    closeSheet();
    if (!root) return;
    root.remove(); root = null;
    window.dwBack = prevBack; prevBack = null;
  }
  async function refresh() {
    try {
      const had = later.count(pcId());
      const r = await later.flush(pcId(), (o) => ask({ op: 'change', change: o }), () => ask({ op: 'state' }).then((x) => x.h));
      h = H.sanitize(r.h); away = false; store.set('dw.hisab.pc', pcId()); save(); if (!sheet) render();
      if (had) toast(r.lost ? 'Some changes no longer fitted the list on the PC' : `Your changes are on ${P().pcName?.() || 'the PC'} now`);
    } catch (e) { if (e.away) { away = true; if (!sheet) render(); } else if (root) toast(e.message); }
  }
  /** A change: shown at once, then the PC's answer replaces it. */
  async function change(o) {
    let tmp = '';
    const r = H.applyOp(h, o, 'me', Date.now(), () => (tmp = 'tmp' + Math.random().toString(36).slice(2, 10)));
    if (r.error) { toast(r.error); return false; }
    const before = h;
    h = r.h; render();
    // No PC here, or older changes still wait: this one waits behind them.
    const keep = (tried = false) => { if (r.changed) later.add({ op: o, tried, tmp, pc: pcId() || store.get('dw.hisab.pc', ''), was: { n: samePaid(before, o) } }); save(); render(); return { h, later: true }; };
    if (!P().api || later.count(pcId())) { const a = keep(); if (P().api) refresh(); else away = true; render(); return a; }
    try { const a = await ask({ op: 'change', change: o }); h = H.sanitize(a.h); away = false; save(); render(); return a; }
    catch (e) {
      if (e.away) { away = true; return keep(true); }
      h = e.h ? H.sanitize(e.h) : before; render(); toast(e.message); return false; }
  }

  /** The line under the title while the PC is away or changes wait for it. */
  const pcId = () => P().pcId?.() || '';
  const awayNote = () => {
    const n = later.count(pcId() || null);
    if (!n && (!away || !store.get('dw.hisab.pc', ''))) return '';
    return `<div class="dwh-away" role="status"><i></i><span>${n ? 'Saved on this phone. It goes to your PC when they’re connected.' : 'Your PC isn’t connected. You can carry on: changes go to it later.'}</span></div>`;
  };

  // ---- render ----
  const svcIcon = (s) => I(IC[s.icon] || IC.other);
  function render() {
    if (!root) return;
    const list = active();
    const svc = list.find((s) => s.id === sel) || list[0];
    if (svc) sel = svc.id;
    const scroll = root.querySelector('.dwh-bd')?.scrollTop || 0;
    root.innerHTML = `
      <div class="dwh-hd"><button class="dwh-ib" data-a="close" aria-label="Back">${I(IC.back)}</button><h2>Daily register</h2></div>
      <div class="dwh-bd">${awayNote()}${list.length ? today(list) + monthView(list, svc) : start()}</div>`;
    root.querySelector('.dwh-bd').scrollTop = scroll;
  }

  function start() {
    return `<div class="dwh-empty"><h3>Start your register</h3><p>Tap what comes to your door. Count the days here; the PC prints the bill.</p>
      <div class="dwh-tpl">${H.TEMPLATES.slice(0, 6).map((t, i) => `<button data-tpl="${i}" style="--t:${HUE[t.icon]}"><span class="dwh-ic">${I(IC[t.icon])}</span><span><b>${esc(H.tplName(t, appLang()))}</b><small>${esc(t.kind === 'daily' ? `${H.rupees(t.rate)} per ${t.unit === 'L' ? 'litre' : t.unit}` : `${H.rupees(t.rate)} a month`)}</small></span></button>`).join('')}</div></div>`;
  }

  function today(list) {
    const t = H.today();
    const rows = list.map((s) => {
      const d = H.dayInfo(h, s, t, Date.now());
      if (d.before) return '';
      let ctl, sub;
      if (!d.scheduled && !d.marked) { ctl = `<button class="dwh-btn" data-extra="${s.id}" style="min-height:40px">${I(IC.plus)}</button>`; sub = `<small>Doesn’t come today</small>`; }
      else if (s.kind === 'daily') {
        ctl = `<div class="dwh-step ${d.qty === 0 ? 'zero' : ''}"><button data-dec="${s.id}" aria-label="Less">${I(IC.minus)}</button><output>${d.qty === 0 ? '✕' : H.qtyText(d.qty)}</output><button data-inc="${s.id}" aria-label="More">${I(IC.plus)}</button></div>`;
        sub = d.qty === 0 ? `<small class="miss">Didn’t come today</small>` : d.qty > d.usual ? `<small class="more">${esc(H.unitText(s, d.qty, appLang()))} today, more than usual</small>` : `<small>${esc(H.unitText(s, d.qty, appLang()))} today</small>`;
      } else {
        ctl = `<div class="dwh-tog"><button class="in" data-came="${s.id}" aria-pressed="${d.qty > 0}">Came</button><button class="out" data-leave="${s.id}" aria-pressed="${d.qty === 0}">Leave</button></div>`;
        sub = d.qty ? `<small>Came today</small>` : `<small class="miss">On leave today</small>`;
      }
      return `<div class="dwh-row" style="--t:${HUE[s.icon] || HUE.other}"><span class="dwh-ic">${svcIcon(s)}</span><div class="t"><b>${esc(s.name)}</b>${sub}</div>${ctl}</div>`;
    }).join('');
    const nice = new Date().toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
    return `<div class="dwh-today"><div class="dwh-th"><span><b>Today</b><small>${esc(nice)}</small></span></div>${rows}</div>`;
  }

  function monthView(list, svc) {
    const b = H.bill(h, svc.id, month, Date.now());
    const lead = (H.weekday(`${month}-01`) + 6) % 7;
    const t = H.today();
    const wk = H.weekNames(appLang()); const short = appLang() === 'en' ? (w) => w[0] : (w) => w;
    const cells = [1, 2, 3, 4, 5, 6, 0].map((i) => `<div class="w">${esc(short(wk[i]))}</div>`).concat(Array.from({ length: lead }, () => '<div></div>'));
    for (const d of b.days) {
      const off = d.future || d.before || (!d.scheduled && d.qty === 0);
      const st = off ? 'off' : d.qty === 0 ? 'miss' : svc.kind === 'daily' && d.qty > d.usual ? 'more' : '';
      const v = off ? '' : svc.kind === 'daily' ? (d.qty ? H.qtyText(d.qty) : '✕') : d.qty ? '✓' : 'L';
      cells.push(`<button class="dwh-d ${st} ${d.day === t ? 'today' : ''}" data-day="${d.day}" ${d.future ? 'disabled' : ''} aria-label="${d.day}"><i>${Number(d.day.slice(8))}</i><b>${v}</b></button>`);
    }
    const lines = svc.kind === 'daily'
      ? [[`${H.unitText(svc, b.qty, appLang())} × ${H.rupees(b.rate)}`, H.rupees(b.amount)], ...(b.missed ? [[`Didn’t come: ${b.missed} ${b.missed === 1 ? 'day' : 'days'}`, '']] : [])]
      : [['Monthly', H.rupees(b.base)], [`Leaves: ${b.leaves}${b.cutDays ? ` (${b.cutDays} cut)` : ''}`, b.cutDays ? `−${H.rupees(b.cutDays * b.perDay)}` : '']];
    const pays = b.payments.map((p) => `<div class="dwh-l paid"><span>${esc(`Paid ${new Date(p.at).toLocaleDateString(locale(), { day: 'numeric', month: 'short' })}${p.note ? ` · ${p.note}` : ''}`)}</span><span>−${H.rupees(p.amount)}</span></div>`).join('');
    const toPay = Math.max(0, b.total);
    return `
      <div class="dwh-sec">Month</div>
      <div class="dwh-chips" role="tablist">${list.map((s) => `<button class="dwh-chip" role="tab" data-sel="${s.id}" aria-selected="${s.id === svc.id}" style="--t:${HUE[s.icon] || HUE.other}">${svcIcon(s)}${esc(s.name)}</button>`).join('')}
        <button class="dwh-chip add" data-a="add">${I(IC.plus)}Add</button></div>
      <div class="dwh-card">
        <div class="dwh-mon"><button data-a="prev" aria-label="Previous month">${I(IC.left)}</button><b>${esc(H.monthName(month, appLang()))}</b><button data-a="next" aria-label="Next month" ${month >= H.monthOf(t) ? 'disabled' : ''}>${I(IC.right)}</button></div>
        <div class="dwh-cal">${cells.join('')}</div>
      </div>
      <div class="dwh-bill">
        ${lines.map(([a, v]) => `<div class="dwh-l"><span>${esc(a)}</span><span>${v}</span></div>`).join('')}
        ${pays}
        ${b.previous ? `<div class="dwh-l"><span>${b.previous > 0 ? 'Earlier months due' : 'Paid extra before'}</span><span>${H.rupees(b.previous)}</span></div>` : ''}
        <div class="dwh-tot"><b>To pay</b><strong>${H.rupees(toPay)}</strong></div>
        <div class="dwh-acts">
          <button class="dwh-btn pri" data-a="pay" ${toPay ? '' : 'disabled'}>${I(IC.rupee)}Paid</button>
          <button class="dwh-btn" data-a="share">${I(IC.share)}Share</button>
          <button class="dwh-btn" data-a="pdf" ${busy ? 'disabled' : ''}>${I(IC.pdf)}PDF</button>
        </div>
      </div>
      <p class="dwh-sec" style="margin-top:14px;text-transform:none;letter-spacing:0;font-weight:500">${esc(svc.person ? `${svc.person} · ` : '')}${esc(svc.kind === 'daily' ? `${H.rupees(b.rate)} per ${svc.unit === 'L' ? 'litre' : H.UNITS[svc.unit]?.en || 'unit'}` : `${H.rupees(b.rate)} a month`)}. PDF is saved on ${esc(P().pcName?.() || 'the PC')} to print there.</p>`;
  }

  // ---- sheets ----
  function openSheet(html, wire) {
    closeSheet();
    sheet = document.createElement('div');
    sheet.className = 'dwh dwh-scrim';
    sheet.style.background = '#0008';
    sheet.innerHTML = `<div class="dwh-sheet" role="dialog"><div class="dwh-grab"></div>${html}</div>`;
    sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });
    document.body.appendChild(sheet);
    wire(sheet.querySelector('.dwh-sheet'));
  }
  function closeSheet() { sheet?.remove(); sheet = null; }

  function daySheet(svc, day) {
    const d = H.dayInfo(h, svc, day, Date.now());
    if (svc.kind === 'monthly') return change({ op: 'mark', sid: svc.id, day, qty: d.qty ? 0 : 1 });
    let q = d.qty;
    const nice = new Date(day + 'T00:00:00').toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });
    openSheet(`<h3>${esc(svc.name)}</h3><p>${esc(nice)}</p>
      <div class="dwh-big"><button data-s="-" aria-label="Less">${I(IC.minus)}</button><output>${esc(H.unitText(svc, q, appLang()))}</output><button data-s="+" aria-label="More">${I(IC.plus)}</button></div>
      <div class="dwh-two"><button class="dwh-btn" data-s="0" style="color:var(--hm)">Didn’t come</button><button class="dwh-btn" data-s="u">Usual (${esc(H.qtyText(d.usual || svc.usual))})</button></div>
      <button class="dwh-btn pri" data-s="ok" style="width:100%;margin-top:10px">${I(IC.ok)}Save</button>`, (el) => {
      const out = el.querySelector('output');
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        const s = b.dataset.s, step = svc.step || 1;
        if (s === '-') q = Math.max(0, H.round2(q - step));
        else if (s === '+') q = H.round2(q + step);
        else if (s === '0') { closeSheet(); return change({ op: 'mark', sid: svc.id, day, qty: 0 }); }
        else if (s === 'u') { closeSheet(); return change({ op: 'mark', sid: svc.id, day, qty: null }); }
        else if (s === 'ok') { closeSheet(); return change({ op: 'mark', sid: svc.id, day, qty: q }); }
        out.textContent = H.unitText(svc, q, appLang());
      });
    });
  }

  function paySheet(svc) {
    const b = H.bill(h, svc.id, month, Date.now());
    const due = Math.max(0, H.round2(b.total));
    openSheet(`<h3>Paid ${esc(svc.name)}</h3><p>${esc(H.monthName(month, appLang()))} · ${H.rupees(due)} to pay</p>
      <label class="dwh-f">Amount (₹)<input inputmode="decimal" value="${due}" data-f="amount"></label>
      <label class="dwh-f">Note<input data-f="note" placeholder="UPI, cash…" maxlength="60"></label>
      <div class="dwh-err" hidden></div>
      <button class="dwh-btn pri" data-a="ok" style="width:100%">${I(IC.ok)}Mark paid</button>`, (el) => {
      el.querySelector('[data-a=ok]').addEventListener('click', async () => {
        const amount = Number(el.querySelector('[data-f=amount]').value.replace(/[^\d.]/g, ''));
        const note = el.querySelector('[data-f=note]').value;
        closeSheet();
        if (await change({ op: 'pay', sid: svc.id, month, amount, note })) toast(`${H.rupees(amount)} marked paid`);
      });
    });
  }

  function addSheet(t) {
    t = t || H.TEMPLATES[0];
    let pick = t;
    const body = () => `<h3>Add to the register</h3><p>The rate and days can be changed later on the PC.</p>
      <div class="dwh-chips" style="margin-bottom:12px">${H.TEMPLATES.map((x, i) => `<button class="dwh-chip" data-t="${i}" aria-selected="${x === pick}" style="--t:${HUE[x.icon]}">${I(IC[x.icon])}${esc(H.tplName(x, appLang()))}</button>`).join('')}</div>
      <label class="dwh-f">Name<input data-f="name" value="${esc(H.tplName(pick, appLang()))}" maxlength="40"></label>
      <label class="dwh-f">Who brings it (optional)<input data-f="person" maxlength="40" placeholder="Ramesh"></label>
      ${pick.kind === 'daily'
        ? `<div class="dwh-two"><label class="dwh-f">Usually a day (${esc(pick.unit === 'L' ? 'litre' : pick.unit)})<input inputmode="decimal" data-f="usual" value="${pick.usual}"></label><label class="dwh-f">Rate (₹ per ${esc(pick.unit === 'L' ? 'litre' : pick.unit)})<input inputmode="decimal" data-f="rate" value="${pick.rate}"></label></div>`
        : `<div class="dwh-two"><label class="dwh-f">Amount a month (₹)<input inputmode="decimal" data-f="rate" value="${pick.rate}"></label><label class="dwh-f">Free leaves<input inputmode="numeric" data-f="freeLeaves" value="${pick.freeLeaves >= 31 ? 31 : pick.freeLeaves}"></label></div>`}
      <div class="dwh-err" hidden></div>
      <button class="dwh-btn pri" data-a="ok" style="width:100%">${I(IC.plus)}Add</button>`;
    openSheet(body(), function wire(el) {
      el.addEventListener('click', async (e) => {
        const tb = e.target.closest('[data-t]');
        if (tb) { pick = H.TEMPLATES[+tb.dataset.t]; el.innerHTML = `<div class="dwh-grab"></div>${body()}`; return; }
        if (!e.target.closest('[data-a=ok]')) return;
        const v = (k) => el.querySelector(`[data-f=${k}]`)?.value;
        const service = { name: v('name'), person: v('person'), icon: pick.icon, kind: pick.kind, unit: pick.unit, step: pick.step, usual: Number(v('usual')), rate: Number(String(v('rate')).replace(/[^\d.]/g, '')), freeLeaves: Number(v('freeLeaves') ?? 2), start: `${H.monthOf(H.today())}-01` };
        const err = el.querySelector('.dwh-err');
        const test = H.applyOp(h, { op: 'addService', service });
        if (test.error) { err.hidden = false; err.textContent = test.error; return; }
        closeSheet();
        const a = await change({ op: 'addService', service });
        if (a) { const s = a.h.services.filter((x) => !x.archived).pop(); if (s) { sel = s.id; store.set('dw.hisab.sel', sel); render(); } }
      });
    });
  }

  async function share(svc) {
    const text = H.billText(h, svc.id, month, Date.now(), appLang());
    try { if (navigator.share) { await navigator.share({ text }); return; } } catch (e) { if (e?.name === 'AbortError') return; }
    try { await navigator.clipboard.writeText(text); toast('Bill copied. Paste it in WhatsApp.'); } catch { toast(text); }
  }
  async function pdf(svc) {
    busy = 'pdf'; render();
    try { const r = await ask({ op: 'pdf', sids: [svc.id], month, lang: appLang() }, 30000); toast(`Saved on ${r.pc || 'the PC'}: Documents › DropWave Bills › ${r.name}`); }
    catch (e) { toast(e.message); } finally { busy = ''; render(); }
  }

  // ---- taps ----
  document.addEventListener('click', (e) => {
    if (!root || !root.contains(e.target)) return;
    const b = e.target.closest('button'); if (!b) return;
    const list = active();
    const svc = list.find((s) => s.id === sel) || list[0];
    const ds = b.dataset;
    const day = H.today();
    const byId = (id) => h.services.find((s) => s.id === id);
    if (ds.a === 'close') return close();
    if (ds.tpl != null) return addSheet(H.TEMPLATES[+ds.tpl]);
    if (ds.a === 'add') return addSheet();
    if (ds.sel) { sel = ds.sel; store.set('dw.hisab.sel', sel); return render(); }
    if (ds.a === 'prev') { month = H.addMonths(month, -1); return render(); }
    if (ds.a === 'next') { month = H.addMonths(month, 1); return render(); }
    if (ds.day && svc) return daySheet(svc, ds.day);
    if (ds.a === 'pay' && svc) return paySheet(svc);
    if (ds.a === 'share' && svc) return share(svc);
    if (ds.a === 'pdf' && svc) return pdf(svc);
    if (ds.inc || ds.dec) {
      const s = byId(ds.inc || ds.dec); const d = H.dayInfo(h, s, day, Date.now());
      const q = ds.inc ? H.round2(d.qty + (s.step || 1)) : Math.max(0, H.round2(d.qty - (s.step || 1)));
      if (q !== d.qty) change({ op: 'mark', sid: s.id, day, qty: q });
      return;
    }
    if (ds.came) return change({ op: 'mark', sid: ds.came, day, qty: 1 });
    if (ds.leave) return change({ op: 'mark', sid: ds.leave, day, qty: 0 });
    if (ds.extra) { const s = byId(ds.extra); return change({ op: 'mark', sid: s.id, day, qty: s.kind === 'daily' ? s.usual || 1 : 1 }); }
  });

  /** Commands from the PC. Returns true when it was one of ours. */
  function command(c) {
    if (!c || typeof c.type !== 'string' || !c.type.startsWith('hisab-')) return false;
    (async () => {
      if (c.cid && DW?.linkClaim) { try { if (!(await DW.linkClaim({ id: String(c.cid) })).ok) return; } catch {} }
      if (c.type === 'hisab-reply') { const w = waiting.get(c.rid); if (w) { waiting.delete(c.rid); w(c); } return; }
      if (c.type === 'hisab-state' && c.h) { if (later.count(pcId())) return; h = H.sanitize(c.h); save(); if (root && !sheet) render(); } // (ours go first)
    })();
    return true;
  }

  window.DWHisabUI = { open, command, sync: () => { if (later.count(pcId())) refresh(); } };
})();
