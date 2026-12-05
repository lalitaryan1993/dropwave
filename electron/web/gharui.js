// Phone page: "Ghar" (home).
//  - Intercom: tap "खाना तैयार है" (or type, or record up to 15 s) and every phone, PC and DropWave
//    TV at home hears it. Works in a plain browser too (no voice there: browsers block the mic on HTTP).
//  - Family board: the shopping list, to-dos and notes kept on the PC; tick and add from here.
//  - An announcement arriving: a full-screen card with its chime, the voice clip and quick answers.
// Shared logic: ghar.js (window.DWGhar). Uses window.DW_PAGE = { api, myId, toast, pcName() }.
// Exposes window.DWGharUI = { open(tab?), command(c) }.
(function () {
  const G = window.DWGhar;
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
    back: '<path d="m15 18-6-6 6-6"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>', ok: '<path d="M20 6 9 17l-5-5"/>',
    mega: '<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>',
    list: '<path d="M11 6h10M11 12h10M11 18h10"/><path d="m3 6 1 1 2-2M3 12l1 1 2-2M3 18l1 1 2-2"/>',
    mic: '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M19 10a7 7 0 0 1-14 0M12 19v3"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
    send: '<path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/>',
    play: '<path d="M7 4v16l13-8z" fill="currentColor"/>', pause: '<path d="M7 4h4v16H7zM14 4h4v16h-4z" fill="currentColor"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>', plus: '<path d="M12 5v14M5 12h14"/>', share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    pin: '<path d="M12 17v5M9 10.8V4h6v6.8l3 3.2H6z"/>', undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-1"/>',
    // phrase icons
    food: '<path d="m16 2-2.3 2.3a3 3 0 0 0 0 4.2l1.8 1.8a3 3 0 0 0 4.2 0L22 8M15 15 3.3 3.3a4.2 4.2 0 0 0 0 6l7.3 7.3c.7.7 2 .7 2.8 0L15 15Zm0 0 7 7M2.1 21.8l6.4-6.3M19 5l-7 7"/>',
    chai: '<path d="M10 2v2M14 2v2M16 8a1 1 0 0 1 1 1v8a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V9a1 1 0 0 1 1-1h14a4 4 0 1 1 0 8h-1M6 2v2"/>',
    down: '<path d="M12 17V3M6 11l6 6 6-6M19 21H5"/>', up: '<path d="M12 7v14M6 13l6-6 6 6M5 3h14"/>',
    door: '<path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01M13 4.6v16.8a.6.6 0 0 1-.8.6L5 20V5.6a1 1 0 0 1 .8-1L12 3.3a.6.6 0 0 1 .8.6z"/>',
    bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0M4 2C2.8 3.7 2 5.7 2 8M22 8c0-2.3-.8-4.3-2-6"/>',
    phone: '<path d="M13 2a9 9 0 0 1 9 9M13 6a5 5 0 0 1 5 5M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    milk: '<path d="M8 2h8M9 2v2.8a4 4 0 0 1-.7 2.2l-.6.9A4 4 0 0 0 7 10.1V20a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-9.9a4 4 0 0 0-.7-2.2l-.6-.9a4 4 0 0 1-.7-2.2V2M7 15a6.5 6.5 0 0 1 5 0 6.5 6.5 0 0 0 5 0"/>',
    out: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    book: '<path d="M2 4h6a4 4 0 0 1 4 4v13a3 3 0 0 0-3-3H2zM22 4h-6a4 4 0 0 0-4 4v13a3 3 0 0 1 3-3h7z"/>',
    moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>', clock: '<circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/>',
    shop: '<path d="m15 11-1 9M19 11l-4-7M2 11h20M3.5 11l1.6 7.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6l1.7-7.4M4.5 15.5h15M5 11l4-7M9 11l1 9"/>',
    todo: '<rect x="3" y="5" width="6" height="6" rx="1"/><path d="m3 17 2 2 4-4M13 6h8M13 12h8M13 18h8"/>',
    note: '<path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z"/><path d="M15 3v4a2 2 0 0 0 2 2h4"/>',
  };
  const TONE = { food: '#e0663a', call: '#6d5dfc', alert: '#d4930b', calm: '#0ea37a' };
  const LISTC = { shop: '#0ea37a', todo: '#6d5dfc', note: '#d4930b' };
  const PH = { shop: 'Atta 5 kg, doodh…', todo: 'Bijli ka bill bharna…', note: 'A note for everyone…' };
  const ago = (t) => { const s = (Date.now() - t) / 1000; return s < 45 ? 'just now' : s < 3600 ? `${Math.round(s / 60)} min ago` : s < 86400 ? `${Math.round(s / 3600)} h ago` : new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  // data: URLs can't be played on the PC's page (its CSP allows blob: media only): play a blob URL.
  const blobUrl = (u) => { try { const [h, b] = u.split(','); const bin = atob(b); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) a[i] = bin.charCodeAt(i); return URL.createObjectURL(new Blob([a], { type: h.slice(5).split(';')[0] })); } catch { return null; } };

  // ---- styles ----
  const css = document.createElement('style');
  css.textContent = `
  .dwg { position:fixed; inset:0; z-index:90; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2);
    --gi:#c4562f; --gi2:#e07a3f; --gt:#d99a0b; --gl:#2f8a5f; --gp:color-mix(in srgb,#f4a261 7%,var(--raised,#1a1d27));
    font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; -webkit-tap-highlight-color:transparent; animation:dwgIn .22s cubic-bezier(.2,.8,.2,1); }
  @keyframes dwgIn { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
  @media (prefers-reduced-motion:reduce) { .dwg, .dwg *, .dwga, .dwga * { animation:none !important; transition:none !important; } }
  .dwg *, .dwga * { box-sizing:border-box; }
  .dwg svg, .dwga svg { width:22px; height:22px; flex:0 0 auto; }
  .dwg button, .dwg input, .dwg textarea, .dwga button { font:inherit; color:inherit; cursor:pointer; }
  .dwg-hd { display:flex; align-items:center; gap:8px; padding:calc(10px + env(safe-area-inset-top)) 12px 6px; }
  .dwg-hd h2 { flex:1; margin:0; font-size:19px; font-weight:750; letter-spacing:-.01em; text-transform:none; color:inherit; }
  .dwg-hd h2 small { font-size:14px; font-weight:500; color:var(--faint,#8b90a0); margin-left:6px; }
  .dwg-ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; border:0; background:var(--raised,#1a1d27); }
  .dwg-seg { display:flex; gap:4px; margin:4px 16px 2px; padding:4px; border-radius:14px; background:var(--raised,#1a1d27); border:1px solid var(--line,#ffffff1f); }
  .dwg-seg button { flex:1; display:flex; align-items:center; justify-content:center; gap:7px; min-height:40px; border:0; border-radius:10px; background:none; font-weight:680; font-size:14.5px; color:var(--muted,#a0a6bd); }
  .dwg-seg button svg { width:18px; height:18px; }
  .dwg-seg button[aria-selected=true] { color:#fff; background:linear-gradient(135deg,var(--gi),var(--gi2)); box-shadow:0 8px 18px -10px var(--gi); }
  .dwg-bd { flex:1; overflow-y:auto; padding:12px 16px calc(24px + env(safe-area-inset-bottom)); -webkit-overflow-scrolling:touch; }
  .dwg-reach { display:flex; align-items:center; gap:8px; margin:0 2px 12px; font-size:13px; color:var(--muted,#a0a6bd); }
  .dwg-reach i { width:8px; height:8px; border-radius:50%; background:var(--good,#3ddc97); box-shadow:0 0 0 4px color-mix(in srgb,var(--good,#3ddc97) 18%,transparent); }
  .dwg-lang { margin-left:auto; display:flex; border:1px solid var(--line,#ffffff1f); border-radius:10px; overflow:hidden; }
  .dwg-lang button { border:0; background:none; padding:5px 10px; font-size:12.5px; font-weight:700; color:var(--muted,#a0a6bd); }
  .dwg-lang button[aria-pressed=true] { background:color-mix(in srgb,var(--gi) 16%,transparent); color:var(--gi2); }
  .dwg-grid { display:grid; grid-template-columns:1fr 1fr; gap:10px; }
  .dwg-ph { position:relative; overflow:hidden; display:flex; flex-direction:column; align-items:flex-start; gap:10px; min-height:104px; padding:13px; border-radius:20px; text-align:left;
    border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); transition:transform .12s; }
  .dwg-ph:active { transform:scale(.96); }
  .dwg-ph::after { content:''; position:absolute; right:-20px; bottom:-20px; width:70px; height:70px; border-radius:50%; background:color-mix(in srgb,var(--t) 11%,transparent); }
  .dwg-ph .dwg-pi { width:38px; height:38px; border-radius:12px; display:grid; place-items:center; color:var(--t); background:color-mix(in srgb,var(--t) 15%,transparent); }
  .dwg-ph .dwg-pi svg { width:20px; height:20px; }
  .dwg-ph b { display:block; font-size:17px; font-weight:750; line-height:1.2; } .dwg-ph small { display:block; font-size:12.5px; color:var(--faint,#8b90a0); }
  .dwg-ph.sent { border-color:var(--good,#3ddc97); } .dwg-ph .dwg-ok { position:absolute; top:12px; right:12px; display:flex; align-items:center; gap:3px; font-size:12px; font-weight:800; color:var(--good,#3ddc97); }
  .dwg-ph .dwg-ok svg { width:15px; height:15px; }
  .dwg-sec { margin:20px 2px 8px; font-size:12px; font-weight:750; letter-spacing:.06em; text-transform:uppercase; color:var(--faint,#8b90a0); }
  .dwg-comp { padding:12px; border-radius:20px; border:1px solid var(--line,#ffffff1f); background:var(--gp); }
  .dwg-comp textarea { width:100%; min-height:56px; resize:none; border:1px solid var(--line,#ffffff1f); border-radius:14px; padding:10px 12px; background:var(--raised,#1a1d27); font-size:16px; outline:none; }
  .dwg-comp textarea:focus { border-color:var(--gi); }
  .dwg-row { display:flex; align-items:center; gap:8px; margin-top:10px; }
  .dwg-btn { display:inline-flex; align-items:center; justify-content:center; gap:7px; min-height:46px; padding:0 16px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:700; font-size:15px; }
  .dwg-btn svg { width:19px; height:19px; } .dwg-btn:active { transform:scale(.97); }
  .dwg-btn.pri { border:0; color:#fff; background:linear-gradient(135deg,var(--gi),var(--gi2)); box-shadow:0 10px 22px -12px var(--gi); margin-left:auto; }
  .dwg-btn[disabled] { opacity:.45; }
  .dwg-btn.rec { border:0; color:#fff; background:var(--bad,#e5484d); }
  .dwg-btn.rec::before { content:''; width:8px; height:8px; border-radius:50%; background:#fff; animation:dwgBlink 1s steps(2) infinite; }
  @keyframes dwgBlink { 50% { opacity:.2; } }
  .dwg-fine { margin:8px 2px 0; font-size:12.5px; color:var(--faint,#8b90a0); }
  .dwg-log { display:flex; align-items:center; gap:11px; padding:9px 4px; border-bottom:1px solid var(--line,#ffffff14); }
  .dwg-log:last-child { border-bottom:0; }
  .dwg-av { width:34px; height:34px; flex:0 0 auto; border-radius:50%; display:grid; place-items:center; color:#fff; font-weight:800; font-size:14px; }
  .dwg-log .t { flex:1; min-width:0; } .dwg-log b { display:block; font-weight:680; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; } .dwg-log small { color:var(--faint,#8b90a0); font-size:12.5px; }
  .dwg-play { display:inline-flex; align-items:center; gap:6px; height:34px; padding:0 12px; border-radius:99px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:700; font-size:13px; }
  .dwg-play svg { width:14px; height:14px; }
  .dwg-tabs { display:flex; gap:8px; overflow-x:auto; scrollbar-width:none; margin:0 -16px 12px; padding:0 16px; }
  .dwg-tabs::-webkit-scrollbar { display:none; }
  .dwg-tab { flex:0 0 auto; display:flex; align-items:center; gap:7px; min-height:42px; padding:0 14px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); font-weight:680; font-size:14.5px; color:var(--muted,#a0a6bd); }
  .dwg-tab svg { width:18px; height:18px; }
  .dwg-tab em { font-style:normal; min-width:22px; padding:1px 7px; border-radius:99px; font-size:12px; font-weight:800; background:var(--line,#ffffff14); }
  .dwg-tab[aria-selected=true] { color:var(--t); border-color:var(--t); background:color-mix(in srgb,var(--t) 12%,transparent); }
  .dwg-tab[aria-selected=true] em { background:var(--t); color:#fff; }
  .dwg-add { display:flex; gap:8px; align-items:center; padding:6px; border-radius:16px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); }
  .dwg-add:focus-within { border-color:var(--t); }
  .dwg-add input { min-width:0; flex:1; border:0; background:none; outline:none; font-size:16px; padding:8px 6px 8px 8px; }
  .dwg-add input.q { flex:0 0 64px; text-align:center; border-radius:10px; background:var(--line,#ffffff14); }
  .dwg-add button { width:42px; height:42px; border-radius:12px; border:0; display:grid; place-items:center; color:#fff; background:var(--t); }
  .dwg-add button[disabled] { opacity:.4; }
  .dwg-items { margin-top:10px; border-radius:18px; border:1px solid var(--line,#ffffff1f); background:var(--raised,#1a1d27); overflow:hidden; }
  .dwg-it { display:flex; align-items:center; gap:12px; padding:11px 8px 11px 12px; border-bottom:1px solid var(--line,#ffffff10); }
  .dwg-it:last-child { border-bottom:0; }
  .dwg-ck { width:30px; height:30px; flex:0 0 auto; border-radius:9px; border:2px solid var(--line2,#ffffff40); background:none; display:grid; place-items:center; color:#fff; }
  .dwg-ck svg { width:17px; height:17px; stroke-width:3; }
  .dwg-it.done .dwg-ck { border-color:var(--t); background:var(--t); }
  .dwg-it .t { flex:1; min-width:0; } .dwg-it b { display:block; font-weight:620; font-size:16px; overflow-wrap:anywhere; }
  .dwg-it.done b { color:var(--faint,#8b90a0); text-decoration:line-through; font-weight:500; }
  .dwg-it .q { display:inline-block; margin-left:6px; padding:0 7px; border-radius:7px; font-size:12.5px; font-weight:700; background:var(--line,#ffffff14); color:var(--muted,#a0a6bd); text-decoration:none; }
  .dwg-it small { display:block; font-size:12px; color:var(--faint,#8b90a0); }
  .dwg-it .x { width:40px; height:40px; border:0; background:none; border-radius:12px; display:grid; place-items:center; color:var(--faint,#8b90a0); }
  .dwg-it .x svg { width:18px; height:18px; }
  .dwg-it .pin { color:var(--t); width:14px; height:14px; vertical-align:-1px; margin-right:4px; }
  .dwg-empty { padding:28px 20px; text-align:center; color:var(--faint,#8b90a0); font-size:14px; }
  .dwg-empty svg { width:34px; height:34px; color:var(--t); opacity:.7; margin-bottom:6px; }
  .dwg-foot { display:flex; gap:8px; margin-top:12px; } .dwg-foot .dwg-btn { flex:1; min-height:44px; font-size:14px; }
  .dwg-undo { position:fixed; left:16px; right:16px; bottom:calc(18px + env(safe-area-inset-bottom)); z-index:95; display:flex; align-items:center; gap:10px; padding:10px 10px 10px 16px; border-radius:16px; background:#1d1f29; color:#fff; box-shadow:0 18px 40px -16px #000a; font-size:14px; animation:dwgIn .2s; }
  .dwg-undo span { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dwg-undo button { border:0; background:#ffffff1c; color:#fff; border-radius:10px; min-height:38px; padding:0 14px; font-weight:750; display:flex; align-items:center; gap:6px; }
  .dwg-undo svg { width:16px; height:16px; }
  .dwg-off { margin:30px 10px; text-align:center; color:var(--muted,#a0a6bd); }
  /* an announcement arriving */
  .dwga { position:fixed; inset:0; z-index:120; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:24px 22px calc(24px + env(safe-area-inset-bottom));
    color:#fff; text-align:center; font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;
    background:radial-gradient(120% 70% at 50% 0%, color-mix(in srgb,var(--t) 70%,#000) , #150c08 70%); animation:dwgIn .25s; }
  .dwga-ring { width:112px; height:112px; border-radius:50%; display:grid; place-items:center; background:var(--t); animation:dwgPulse 1.4s ease-out 3; }
  .dwga-ring svg { width:52px; height:52px; }
  @keyframes dwgPulse { 0% { box-shadow:0 0 0 0 color-mix(in srgb,var(--t) 60%,transparent); } 100% { box-shadow:0 0 0 40px transparent; } }
  .dwga-from { margin-top:22px; font-size:15px; color:#ffffffc0; font-weight:600; }
  .dwga-text { margin-top:6px; font-size:clamp(32px,10vw,46px); font-weight:800; line-height:1.12; letter-spacing:-.02em; overflow-wrap:anywhere; }
  .dwga-alt { margin-top:6px; font-size:18px; color:#ffffffb0; }
  .dwga .dwg-play { margin-top:18px; height:44px; padding:0 18px; background:#ffffff1f; border-color:#ffffff30; color:#fff; font-size:15px; }
  .dwga-replies { display:flex; flex-wrap:wrap; justify-content:center; gap:10px; margin-top:34px; }
  .dwga .dwga-replies button { min-height:48px; padding:0 18px; border-radius:99px; border:1px solid #ffffff38; background:#ffffff14; color:#fff; font-weight:700; font-size:16px; }
  .dwga .dwga-replies button.on { background:var(--good,#3ddc97); border-color:transparent; color:#062; }
  .dwga .dwga-close { margin-top:18px; min-height:48px; padding:0 30px; border-radius:99px; border:0; background:#fff; color:#1a120e; font-weight:800; font-size:16px; }
  `;
  document.head.appendChild(css);

  // ---- talking to the PC ----
  const waiting = new Map();
  function ask(data, ms = 9000) {
    const rid = Math.random().toString(36).slice(2, 10);
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { waiting.delete(rid); reject(new Error(`${P().pcName?.() || 'The PC'} didn’t answer. Is DropWave open there?`)); }, ms);
      waiting.set(rid, (r) => { clearTimeout(t); r.ok ? resolve(r) : reject(Object.assign(new Error(r.error || 'Couldn’t do that'), { board: r.board })); });
      P().api('/api/phone', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: P().myId, type: 'ghar', data: { ...data, rid } }) })
        .then((r) => { if (!r.ok) throw new Error('Not connected to the PC'); })
        .catch((e) => { clearTimeout(t); waiting.delete(rid); reject(e); });
    });
  }

  // ---- state ----
  let root = null, tab = 'talk', list = store.get('dw.ghar.list', 'shop'), picked = store.get('dw.ghar.lang', null);
  let board = store.get('dw.ghar.board', null) || G.emptyBoard();
  let log = [], tvs = 0, sentId = '', sentN = 0, busy = '', undoItem = null, undoT = null;
  let rec = null, clip = null, draft = '';
  // Announcements go out in the phone's language (Settings › Language); other languages also offer English.
  const appLang = () => G.pageLang();
  const sayLangs = () => G.LANGS.filter((l) => l.id === 'en' || l.id === appLang());
  const langNow = () => (sayLangs().some((l) => l.id === picked) ? picked : appLang());
  let lang = 'en';
  const canRecord = !!(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);

  function open(where) {
    if (where) tab = where;
    close();
    root = document.createElement('div');
    root.className = 'dwg';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-label', 'Ghar');
    document.body.appendChild(root);
    // Back (browser or phone) closes this first, through the page's back chain.
    prevBack = window.dwBack;
    window.dwBack = () => (shown ? (shown.querySelector('.dwga-close').click(), true) : root ? (close(), true) : (prevBack ? prevBack() : false));
    render();
    refresh();
  }
  let prevBack = null;
  function close() {
    stopRec(true);
    if (!root) return;
    root.remove(); root = null;
    window.dwBack = prevBack; prevBack = null;
  }

  async function refresh() {
    try {
      const r = await ask({ op: 'state' });
      board = r.board; log = r.log || []; tvs = r.tvs || 0;
      store.set('dw.ghar.board', board);
      render();
    } catch (e) { if (root && !board.items.length) toast(e.message); }
  }

  // ---- render ----
  function render() {
    lang = langNow();
    if (!root) return;
    const counts = Object.fromEntries(Object.keys(G.LISTS).map((k) => [k, board.items.filter((x) => x.list === k && !x.done).length]));
    root.innerHTML = `
      <div class="dwg-hd"><button class="dwg-ib" data-a="close" aria-label="Back">${I(IC.back)}</button><h2>Family</h2></div>
      <div class="dwg-seg" role="tablist">
        <button role="tab" data-tab="talk" aria-selected="${tab === 'talk'}">${I(IC.mega)}Intercom</button>
        <button role="tab" data-tab="board" aria-selected="${tab === 'board'}">${I(IC.list)}Family board${counts.shop ? ` · ${counts.shop}` : ''}</button>
      </div>
      <div class="dwg-bd">${tab === 'talk' ? talkHtml() : boardHtml(counts)}</div>`;
    if (undoItem) {
      const u = document.createElement('div');
      u.className = 'dwg-undo';
      u.innerHTML = `<span>Removed “${esc(undoItem.text)}”</span><button data-a="undo">${I(IC.undo)}Undo</button>`;
      root.appendChild(u);
    }
    const ta = root.querySelector('textarea');
    if (ta) ta.addEventListener('input', () => { draft = ta.value.slice(0, G.MAX_TEXT); sync(); });
    root.querySelectorAll('.dwg-add input').forEach((i) => i.addEventListener('input', () => { root.querySelector('.dwg-add button').disabled = !root.querySelector('.dwg-add input').value.trim(); }));
  }
  // Update only the buttons while typing (re-rendering would drop the keyboard).
  function sync() {
    const b = root?.querySelector('[data-a="say"]');
    if (b) b.disabled = !!rec || (!draft.trim() && !clip) || !!busy;
    const n = root?.querySelector('.dwg-count');
    if (n) n.textContent = `${draft.length}/${G.MAX_TEXT}`;
  }

  function talkHtml() {
    const phrases = G.PHRASES.filter((p) => !p.reply);
    const sec = Math.floor((rec ? Date.now() - rec.t0 : clip?.ms || 0) / 1000);
    return `
      <div class="dwg-reach"><i></i><span>To every screen at home${tvs ? ` · ${tvs} TV${tvs > 1 ? 's' : ''}` : ''}</span>
        ${sayLangs().length > 1 ? `<span class="dwg-lang" role="group" aria-label="Language">${sayLangs().map((l) => `<button data-lang="${l.id}" aria-pressed="${lang === l.id}">${esc(l.name)}</button>`).join('')}</span>` : ''}</div>
      <div class="dwg-grid">${phrases.map((p) => `
        <button class="dwg-ph${sentId === p.id ? ' sent' : ''}" data-say="${p.id}" style="--t:${TONE[p.tone]}" ${busy ? 'disabled' : ''}>
          <span class="dwg-pi">${I(IC[p.icon] || IC.mega)}</span>
          ${sentId === p.id ? `<span class="dwg-ok">${I(IC.ok)}${sentN}</span>` : busy === p.id ? '<span class="dwg-ok" style="color:var(--faint)">…</span>' : ''}
          <span><b>${esc(G.say(p, lang))}</b>${lang !== 'en' ? `<small>${esc(p.en)}</small>` : ''}</span>
        </button>`).join('')}</div>
      <div class="dwg-sec">Your own words</div>
      <div class="dwg-comp">
        <textarea placeholder="Dinner in 10 minutes…" maxlength="${G.MAX_TEXT}" enterkeyhint="send">${esc(draft)}</textarea>
        <div class="dwg-row">
          ${rec ? `<button class="dwg-btn rec" data-a="rec">${I(IC.stop)}0:${String(sec).padStart(2, '0')}</button>`
            : clip ? `<button class="dwg-play" data-a="clip">${I(IC.play)}Your voice · 0:${String(sec).padStart(2, '0')}</button><button class="dwg-ib" style="width:38px;height:38px;background:none" data-a="unclip" aria-label="Remove the voice clip">${I(IC.trash)}</button>`
            : canRecord ? `<button class="dwg-btn" data-a="rec">${I(IC.mic)}Voice</button>` : ''}
          <span class="dwg-count" style="font-size:12px;color:var(--faint)">${draft.length}/${G.MAX_TEXT}</span>
          <button class="dwg-btn pri" data-a="say" ${rec || (!draft.trim() && !clip) || busy ? 'disabled' : ''}>${I(IC.send)}Announce</button>
        </div>
        ${canRecord ? '' : '<div class="dwg-fine">Voice clips need the DropWave app. This browser blocks the microphone on a home network address.</div>'}
      </div>
      ${log.length ? `<div class="dwg-sec">Just said</div><div>${log.slice(0, 6).map((x) => `
        <div class="dwg-log"><span class="dwg-av" style="background:hsl(${hue(x.from.name)} 55% 48%)">${esc((x.from.name || '?')[0].toUpperCase())}</span>
          <span class="t"><b>${esc((G.phrase(x.phrase) ? G.say(G.phrase(x.phrase), appLang()) : x.text) || 'Voice message')}</b><small>${esc(x.from.name)} · ${ago(x.at)}</small></span>
          ${x.voice ? `<button class="dwg-play" data-voice="${esc(x.id)}">${I(IC.play)}${x.voiceMs ? `0:${String(Math.round(x.voiceMs / 1000)).padStart(2, '0')}` : 'Play'}</button>` : ''}</div>`).join('')}</div>` : ''}`;
  }

  function boardHtml(counts) {
    const L = G.LISTS[list];
    const items = G.view(board, list);
    const done = items.filter((x) => x.done).length;
    return `
      <div class="dwg-tabs" role="tablist">${Object.keys(G.LISTS).map((k) => `
        <button class="dwg-tab" role="tab" data-list="${k}" aria-selected="${list === k}" style="--t:${LISTC[k]}">${I(IC[k])}${esc(G.LISTS[k].en)}<em>${counts[k]}</em></button>`).join('')}</div>
      <form class="dwg-add" style="--t:${LISTC[list]}">
        <input name="t" placeholder="${esc(PH[list])}" maxlength="200" autocomplete="off" enterkeyhint="done" aria-label="Add to ${esc(L.en)}" />
        ${list === 'shop' ? '<input name="q" class="q" placeholder="Qty" maxlength="24" autocomplete="off" aria-label="Quantity" />' : ''}
        <button type="submit" aria-label="Add" disabled>${I(IC.plus)}</button>
      </form>
      <div class="dwg-items" style="--t:${LISTC[list]}">${items.length ? items.map((it) => `
        <div class="dwg-it${it.done ? ' done' : ''}">
          <button class="dwg-ck" data-tog="${esc(it.id)}" role="checkbox" aria-checked="${it.done}" aria-label="${esc(it.text)}">${it.done ? I(IC.ok) : ''}</button>
          <span class="t"><b>${it.pin ? I(IC.pin).replace('<svg', '<svg class="pin"') : ''}${esc(it.text)}${it.qty ? `<span class="q">${esc(it.qty)}</span>` : ''}</b>
            <small>${it.done ? `✓ ${esc(it.doneBy)} · ${ago(it.doneAt)}` : `${esc(it.by)} · ${ago(it.at)}`}</small></span>
          <button class="x" data-del="${esc(it.id)}" aria-label="Remove ${esc(it.text)}">${I(IC.x)}</button>
        </div>`).join('') : `<div class="dwg-empty">${I(IC[list])}<div>${list === 'shop' ? 'Nothing to buy. Add what’s running low and whoever goes out sees it.' : list === 'todo' ? 'No chores yet.' : 'Notes for the whole family.'}</div></div>`}</div>
      <div class="dwg-foot">
        ${list === 'shop' && counts.shop ? `<button class="dwg-btn" data-a="share">${I(IC.share)}Share list</button>` : ''}
        ${done ? `<button class="dwg-btn" data-a="clear">${I(IC.trash)}Clear ${done} done</button>` : ''}
      </div>`;
  }
  const hue = (s = '') => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 360; };

  // ---- actions ----
  async function say(body, key) {
    busy = key; render();
    try {
      const r = await ask({ op: 'announce', lang, ...body }, 15000);
      G.chime(body.phrase ? G.phrase(body.phrase).tone : 'call', 0.3);
      sentId = key; sentN = r.reached;
      if (!r.reached) toast('Said, but no other screen is on right now');
      setTimeout(() => { if (sentId === key) { sentId = ''; render(); } }, 3000);
      busy = '';
      refresh();
      return true;
    } catch (e) { toast(e.message); busy = ''; render(); return false; }
  }
  async function change(op) {
    // Show it at once; the PC's answer (the whole board) replaces it.
    const mine = G.applyOp(board, op, 'You', Date.now(), () => 'tmp' + Math.random().toString(36).slice(2, 8));
    if (mine.error) return toast(mine.error);
    if (mine.changed) { board = mine.board; render(); }
    try { const r = await ask({ op: 'board', change: op }); board = r.board; store.set('dw.ghar.board', board); render(); return true; } catch (e) { if (e.board) board = e.board; toast(e.message); render(); return false; }
  }

  async function startRec() {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      const type = MediaRecorder.isTypeSupported?.('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : MediaRecorder.isTypeSupported?.('audio/mp4') ? 'audio/mp4' : '';
      const mr = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined);
      const parts = [];
      rec = { mr, stream, t0: Date.now(), tick: setInterval(() => { const b = root?.querySelector('[data-a="rec"]'); if (b) b.lastChild.textContent = `0:${String(Math.floor((Date.now() - rec.t0) / 1000)).padStart(2, '0')}`; }, 250), cap: setTimeout(() => stopRec(), G.MAX_VOICE_MS) };
      mr.ondataavailable = (e) => e.data.size && parts.push(e.data);
      mr.onstop = () => {
        const r = rec; rec = null;
        r.stream.getTracks().forEach((t) => t.stop()); clearInterval(r.tick); clearTimeout(r.cap);
        if (r.discard) return;
        const ms = Math.min(Date.now() - r.t0, G.MAX_VOICE_MS);
        if (ms < 600) { toast('Hold on a little longer to record'); return render(); }
        const fr = new FileReader();
        fr.onload = () => { clip = { url: String(fr.result).replace(/^data:audio\/(webm|mp4);codecs=[^;,]+;/, 'data:audio/$1;'), ms }; render(); };
        fr.readAsDataURL(new Blob(parts, { type: mr.mimeType || 'audio/webm' }));
      };
      mr.start();
      try { navigator.vibrate?.(20); } catch {}
      render();
    } catch { toast('Allow the microphone for DropWave to record a voice message'); }
  }
  function stopRec(discard) { if (!rec) return; rec.discard = !!discard; try { rec.mr.state === 'recording' && rec.mr.stop(); } catch {} }

  let player = null;
  async function play(src, btn) {
    if (player) { player.pause(); player = null; if (btn?.dataset.playing) { delete btn.dataset.playing; btn.firstChild.outerHTML = I(IC.play); return; } }
    const url = blobUrl(src);
    if (!url) return;
    player = new Audio(url);
    player.onended = () => { if (btn) { delete btn.dataset.playing; btn.firstElementChild.outerHTML = I(IC.play); } player = null; };
    player.play().then(() => { if (btn) { btn.dataset.playing = '1'; btn.firstElementChild.outerHTML = I(IC.pause); } }).catch(() => {});
  }

  document.addEventListener('click', async (e) => {
    if (!root || !root.contains(e.target)) return;
    const t = e.target.closest('button'); if (!t) return;
    const a = t.dataset.a;
    if (a === 'close') return close();
    if (t.dataset.tab) { tab = t.dataset.tab; return render(); }
    if (t.dataset.lang) { picked = t.dataset.lang; store.set('dw.ghar.lang', picked); return render(); }
    if (t.dataset.say) return say({ phrase: t.dataset.say }, t.dataset.say);
    if (a === 'rec') return rec ? stopRec() : startRec();
    if (a === 'clip') return play(clip.url, t);
    if (a === 'unclip') { clip = null; return render(); }
    if (a === 'say') { if (await say({ text: draft.trim(), voice: clip?.url || null, voiceMs: clip?.ms || 0 }, 'custom')) { draft = ''; clip = null; render(); } return; }
    if (t.dataset.voice) { try { const r = await ask({ op: 'voice', id: t.dataset.voice }); if (r.voice) play(r.voice, t); else toast('That voice clip is no longer kept'); } catch (err) { toast(err.message); } return; }
    if (t.dataset.list) { list = t.dataset.list; store.set('dw.ghar.list', list); return render(); }
    if (t.dataset.tog) return change({ op: 'toggle', id: t.dataset.tog });
    if (t.dataset.del) {
      const it = board.items.find((x) => x.id === t.dataset.del);
      if (it && await change({ op: 'remove', id: it.id })) { undoItem = it; clearTimeout(undoT); undoT = setTimeout(() => { undoItem = null; render(); }, 5000); render(); }
      return;
    }
    if (a === 'undo') { const it = undoItem; undoItem = null; if (it) change({ op: 'restore', item: it }); return render(); }
    if (a === 'clear') return change({ op: 'clearDone', list });
    if (a === 'share') {
      const text = G.asText(board, 'shop', G.LISTS.shop[appLang()] || G.LISTS.shop.en);
      if (navigator.share) navigator.share({ text }).catch(() => {});
      else { try { await navigator.clipboard.writeText(text); toast('Shopping list copied'); } catch { toast('Couldn’t copy'); } }
    }
  });
  document.addEventListener('submit', async (e) => {
    if (!root || !root.contains(e.target) || !e.target.classList.contains('dwg-add')) return;
    e.preventDefault();
    const f = e.target; const text = f.t.value.trim(); const qty = f.q?.value.trim() || '';
    if (!text) return;
    f.t.value = ''; if (f.q) f.q.value = '';
    if (!(await change({ op: 'add', list, text, qty }))) { f.t.value = text; if (f.q) f.q.value = qty; }
    root?.querySelector('.dwg-add input')?.focus();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && e.target.matches?.('.dwg textarea')) { e.preventDefault(); root.querySelector('[data-a="say"]')?.click(); }
  });

  // ---- an announcement arriving ----
  let shown = null, shownTimer = null;
  function arrive(a) {
    shown?.remove(); clearTimeout(shownTimer);
    const p = G.phrase(a.phrase);
    const el = document.createElement('div');
    el.className = 'dwga'; el.setAttribute('role', 'alertdialog'); el.style.setProperty('--t', TONE[a.tone] || TONE.call);
    el.innerHTML = `
      <div class="dwga-ring">${I(IC[p?.icon] || IC.mega)}</div>
      <div class="dwga-from">${esc(a.from?.name || 'Someone')}</div>
      <div class="dwga-text">${esc((p ? G.say(p, appLang()) : a.text) || 'Voice message')}</div>
      ${(p ? (appLang() !== 'en' ? p.en : '') : a.alt) ? `<div class="dwga-alt">${esc(p ? p.en : a.alt)}</div>` : ''}
      ${a.voice ? `<button class="dwg-play" data-v="1">${I(IC.play)}Play again</button>` : ''}
      <div class="dwga-replies">${G.PHRASES.filter((x) => x.reply).map((x) => `<button data-r="${x.id}">${esc(G.say(x, appLang()))}</button>`).join('')}</div>
      <button class="dwga-close">OK</button>`;
    document.body.appendChild(el);
    shown = el;
    const done = () => { el.remove(); if (shown === el) shown = null; player?.pause(); };
    el.querySelector('.dwga-close').onclick = done;
    el.querySelector('[data-v]')?.addEventListener('click', (e) => play(a.voice, e.currentTarget));
    el.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', async () => {
      b.classList.add('on');
      try { await ask({ op: 'announce', phrase: b.dataset.r, lang: appLang() }); setTimeout(done, 700); } catch (e) { b.classList.remove('on'); toast(e.message); }
    }));
    const took = G.chime(a.tone, 0.7);
    try { navigator.vibrate?.([120, 80, 120]); } catch {}
    if (a.voice) setTimeout(() => play(a.voice, el.querySelector('[data-v]')), took || 400);
    shownTimer = setTimeout(done, Math.max(45000, (a.voiceMs || 0) + 30000));
    if (root && tab === 'talk') refresh();
  }

  /** Commands from the PC. Returns true when it was one of ours. */
  function command(c) {
    if (!c || typeof c.type !== 'string' || !c.type.startsWith('ghar-')) return false;
    (async () => {
      // The native link may already have shown it as a notification while this page slept.
      if (c.cid && DW?.linkClaim) { try { if (!(await DW.linkClaim({ id: String(c.cid) })).ok) return; } catch {} }
      if (c.type === 'ghar-reply') { const w = waiting.get(c.rid); if (w) { waiting.delete(c.rid); w(c); } return; }
      if (c.type === 'ghar-board' && c.board) { board = c.board; store.set('dw.ghar.board', board); if (root && tab === 'board' && !root.querySelector('.dwg-add input:focus')) render(); return; }
      if (c.type === 'ghar-announce' && c.a) arrive(c.a);
    })();
    return true;
  }

  window.DWGharUI = { open, command };
})();
