// Phone page: "Scan codes" — QR and barcode scanner (DropWave app only).
// Camera or a photo; the result card offers the right action for what the code holds (open a link,
// join Wi-Fi, add a contact or event, call, pay by UPI...). With "Type into the PC" on, every scan
// is typed on the PC like a barcode gun (Excel, billing software) and the camera reopens by itself.
// Uses window.DW_PAGE = { api, myId, toast, pcName() } set up by index.html. Exposes window.DWCodes.open().
(function () {
  const P = () => window.DW_PAGE || {};
  const DW = window.Capacitor?.Plugins?.DropWave || null;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };
  const post = (path, body) => P().api(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: P().myId, ...body }) });

  const IC = {
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    cam: '<path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2"/><path d="M7 12h10"/>',
    img: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    wifi: '<path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0"/><path d="M12 20h.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>',
    sms: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    mail: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="m22 7-10 6L2 7"/>',
    pin: '<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/>',
    cal: '<rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/>',
    tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><path d="M7 7h.01"/>',
    id: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="8" cy="12" r="2"/><path d="M13 10h5M13 14h4"/>',
    text: '<path d="M4 7V4h16v3M9 20h6M12 4v16"/>',
    qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h3M20 17v4"/>',
    rupee: '<path d="M6 4h12M6 9h12M6 14h4c4 0 6-2 6-5M10 14l7 7"/>',
    copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
    pc: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    open: '<path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3"/>',
    search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
    eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    eyeoff: '<path d="M17.9 17.9A10.1 10.1 0 0 1 12 19c-6.4 0-10-7-10-7a18.5 18.5 0 0 1 5.1-5.9M9.9 5.2A9.8 9.8 0 0 1 12 5c6.4 0 10 7 10 7a18.5 18.5 0 0 1-2.2 3.2M1 1l22 22"/>',
    warn: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01"/>',
    ok: '<path d="M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3"/>',
    chev: '<path d="m9 18 6-6-6-6"/>',
    trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
  };
  const TYPES = {
    url: ['Link', 'link'], wifi: ['Wi-Fi network', 'wifi'], contact: ['Contact', 'user'], phone: ['Phone number', 'phone'],
    sms: ['Text message', 'sms'], email: ['Email', 'mail'], geo: ['Location', 'pin'], event: ['Event', 'cal'],
    product: ['Product code', 'tag'], isbn: ['Book code', 'tag'], driver: ['ID card', 'id'], text: ['Text', 'text'],
    unknown: ['Code', 'qr'], upi: ['UPI payment', 'rupee'],
  };
  const kind = (c) => (c.upi ? 'upi' : (TYPES[c.type] ? c.type : 'unknown'));

  const css = document.createElement('style');
  css.textContent = `
  .dwc { position:fixed; inset:0; width:100vw; max-width:100%; overflow:hidden; z-index:90; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--text,var(--fg,#e9ebf2));
    font:15px/1.45 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif; -webkit-tap-highlight-color:transparent; animation:dwcIn .22s cubic-bezier(.2,.8,.2,1); }
  @keyframes dwcIn { from { opacity:0; transform:translateY(14px); } to { opacity:1; transform:none; } }
  @media (prefers-reduced-motion:reduce) { .dwc, .dwc * { animation:none !important; transition:none !important; } }
  .dwc * { box-sizing:border-box; }
  .dwc svg { width:22px; height:22px; flex:0 0 auto; }
  .dwc button { font:inherit; color:inherit; cursor:pointer; }
  .dwc .dwc-hd { display:flex; align-items:center; gap:8px; padding:calc(10px + env(safe-area-inset-top)) 12px 10px; }
  .dwc .dwc-hd h2 { flex:1; margin:0; text-transform:none; letter-spacing:-.01em; color:inherit; font-size:19px; font-weight:750; letter-spacing:-.01em; }
  .dwc .dwc-ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; border:0; background:var(--raised,var(--card,#1a1d27)); }
  .dwc .dwc-ib:active { transform:scale(.94); }
  .dwc .dwc-bd { flex:1; overflow-y:auto; padding:6px 16px calc(24px + env(safe-area-inset-bottom)); -webkit-overflow-scrolling:touch; }
  .dwc .dwc-big { display:flex; align-items:center; gap:14px; width:100%; min-height:64px; padding:12px 16px; margin:0 0 10px; border-radius:18px; text-align:left;
    border:1px solid var(--line,#ffffff1f); background:var(--card,#1a1d27); font-weight:650; font-size:16px; }
  .dwc .dwc-big small { display:block; font-weight:450; font-size:13px; color:var(--faint,#8b90a0); }
  .dwc .dwc-big .dwc-bi { width:42px; height:42px; border-radius:13px; display:grid; place-items:center; background:var(--raised,#ffffff12); }
  .dwc .dwc-big.dwc-pri { border:0; color:#fff; background:linear-gradient(120deg,var(--accent,#6d5dfc),var(--accent2,#19b5d8)); }
  .dwc .dwc-big.dwc-pri small { color:#ffffffcc; }
  .dwc .dwc-big.dwc-pri .dwc-bi { background:#ffffff26; }
  .dwc .dwc-big:active, .dwc .dwc-act:active, .dwc .dwc-row:active { transform:scale(.985); }
  .dwc .dwc-sw { display:flex; align-items:center; gap:12px; min-height:52px; padding:8px 14px; margin:0 0 8px; border-radius:16px; border:1px solid var(--line,#ffffff1f); background:var(--card,#1a1d27); }
  .dwc .dwc-sw.dwc-sub { margin-left:18px; background:transparent; }
  .dwc .dwc-sw .dwc-t { flex:1; } .dwc .dwc-sw .dwc-t b { font-weight:650; display:block; } .dwc .dwc-sw .dwc-t small { color:var(--faint,#8b90a0); font-size:13px; }
  .dwc .dwc-tg { position:relative; width:50px; height:30px; border-radius:15px; border:0; background:var(--line,#ffffff2e); transition:background .2s; flex:0 0 auto; }
  .dwc .dwc-tg::after { content:''; position:absolute; top:3px; left:3px; width:24px; height:24px; border-radius:50%; background:#fff; transition:transform .2s; box-shadow:0 1px 3px #0005; }
  .dwc .dwc-tg[aria-checked=true] { background:var(--accent,#6d5dfc); } .dwc .dwc-tg[aria-checked=true]::after { transform:translateX(20px); }
  .dwc .dwc-cnt { display:flex; align-items:center; gap:8px; margin:0 0 10px; padding:10px 14px; border-radius:14px; background:color-mix(in srgb,var(--good,#2fbf71) 16%,transparent); color:var(--good,#2fbf71); font-weight:650; }
  .dwc .dwc-sec { display:flex; align-items:center; justify-content:space-between; margin:20px 2px 8px; font-size:13px; font-weight:700; letter-spacing:.04em; text-transform:uppercase; color:var(--faint,#8b90a0); }
  .dwc .dwc-sec button { min-height:44px; padding:0 8px; border:0; background:none; color:var(--accent,#6d5dfc); font-weight:650; text-transform:none; letter-spacing:0; font-size:14px; }
  .dwc .dwc-row { display:flex; align-items:center; gap:12px; width:100%; min-height:56px; padding:8px 12px; margin:0 0 6px; border-radius:14px; border:1px solid var(--line,#ffffff1f); background:var(--card,#1a1d27); text-align:left; }
  .dwc .dwc-row .dwc-ti { width:36px; height:36px; border-radius:11px; display:grid; place-items:center; background:var(--raised,#ffffff12); color:var(--accent,#6d5dfc); }
  .dwc .dwc-row .dwc-ti svg { width:19px; height:19px; }
  .dwc .dwc-row .dwc-tx { flex:1; min-width:0; } .dwc .dwc-row .dwc-tx b { display:block; font-weight:600; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dwc .dwc-row .dwc-tx small { color:var(--faint,#8b90a0); font-size:12.5px; } .dwc .dwc-row > svg { color:var(--faint,#8b90a0); width:18px; height:18px; }
  .dwc .dwc-empty { padding:18px 4px; color:var(--faint,#8b90a0); text-align:center; font-size:14px; }
  .dwc .dwc-card { border-radius:22px; padding:18px; border:1px solid var(--line,#ffffff1f); background:var(--card,#1a1d27); animation:dwcIn .2s ease; }
  .dwc .dwc-card .dwc-kh { display:flex; align-items:center; gap:12px; margin-bottom:14px; }
  .dwc .dwc-card .dwc-kh .dwc-ti { width:46px; height:46px; border-radius:14px; display:grid; place-items:center; color:#fff; background:linear-gradient(120deg,var(--accent,#6d5dfc),var(--accent2,#19b5d8)); }
  .dwc .dwc-card .dwc-kh b { font-size:17px; display:block; } .dwc .dwc-card .dwc-kh small { color:var(--faint,#8b90a0); font-size:13px; }
  .dwc .dwc-val { margin:0 0 4px; font-size:16px; word-break:break-word; overflow-wrap:anywhere; white-space:pre-wrap; }
  .dwc .dwc-val.dwc-big2 { font-size:20px; font-weight:700; }
  .dwc .dwc-fl { margin:12px 0 0; font-size:12.5px; font-weight:650; text-transform:uppercase; letter-spacing:.04em; color:var(--faint,#8b90a0); }
  .dwc .dwc-pw { display:flex; align-items:center; gap:8px; } .dwc .dwc-pw .dwc-val { flex:1; font-family:ui-monospace,Consolas,monospace; margin:0; }
  .dwc .dwc-note { display:flex; gap:10px; align-items:flex-start; margin:14px 0 0; padding:11px 13px; border-radius:14px; font-size:14px; }
  .dwc .dwc-note svg { width:20px; height:20px; margin-top:1px; }
  .dwc .dwc-note.dwc-good { background:color-mix(in srgb,var(--good,#2fbf71) 15%,transparent); color:var(--good,#2fbf71); }
  .dwc .dwc-note.dwc-bad { background:color-mix(in srgb,var(--bad,#e5484d) 15%,transparent); color:var(--bad,#e5484d); }
  .dwc .dwc-note.dwc-calm { background:color-mix(in srgb,#e8a33d 17%,transparent); color:#e8a33d; }
  .dwc .dwc-acts { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:16px; }
  .dwc .dwc-act { display:flex; align-items:center; justify-content:center; gap:8px; min-height:48px; padding:0 12px; border-radius:14px; font-weight:650; font-size:15px;
    border:1px solid var(--line,#ffffff1f); background:var(--raised,#ffffff12); }
  .dwc .dwc-act.dwc-pri { grid-column:1/-1; border:0; color:#fff; background:linear-gradient(120deg,var(--accent,#6d5dfc),var(--accent2,#19b5d8)); }
  .dwc .dwc-act svg { width:19px; height:19px; }
  .dwc .dwc-meta { margin-top:12px; text-align:center; font-size:12.5px; color:var(--faint,#8b90a0); }
  .dwc .dwc-toast { position:absolute; left:50%; bottom:calc(24px + env(safe-area-inset-bottom)); transform:translateX(-50%); max-width:88%; padding:11px 16px; border-radius:14px; background:#23262fee; color:#fff; font-size:14px; text-align:center; z-index:5; box-shadow:0 6px 24px #0006; }
  `;
  document.head.appendChild(css);

  // ---- history -------------------------------------------------------------------------------
  const loadHist = () => { try { const h = JSON.parse(store.get('dw_codes') || '[]'); return Array.isArray(h) ? h : []; } catch { return []; } };
  let hist = loadHist();
  const saveHist = () => store.set('dw_codes', JSON.stringify(hist.slice(0, 50)));
  const remember = (c) => {
    hist = hist.filter((h) => h.code.raw !== c.raw).slice(0, 49);
    hist.unshift({ t: Date.now(), code: c });
    saveHist();
  };
  const ago = (t) => {
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 60) return 'Just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
    if (s < 172800) return 'Yesterday';
    return `${Math.floor(s / 86400)} days ago`;
  };

  // ---- helpers -------------------------------------------------------------------------------
  let el = null, toastT = 0;
  const toast = (m) => {
    if (P().toast) { P().toast(m); return; }
    if (!el) return;
    el.querySelector('.dwc-toast')?.remove();
    const t = document.createElement('div'); t.className = 'dwc-toast'; t.textContent = m; el.appendChild(t);
    clearTimeout(toastT); toastT = setTimeout(() => t.remove(), 2600);
  };
  async function copy(text, msg) {
    try { await navigator.clipboard.writeText(text); }
    catch {
      const a = document.createElement('textarea'); a.value = text; a.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(a); a.select();
      try { document.execCommand('copy'); } catch {} a.remove();
    }
    toast(msg || 'Copied');
  }
  async function share(text) {
    if (navigator.share) { try { await navigator.share({ text }); } catch {} } else copy(text);
  }
  async function native(fn, ...args) {
    try { const r = await DW[fn](...args); if (r?.message) toast(r.message); return r; }
    catch (e) { const m = e?.message || String(e || ''); if (m && m !== 'cancelled') toast(m); return null; }
  }
  const openUri = (uri) => native('openUri', { uri });
  const toPc = async (text) => {
    try { await post('/api/phone', { type: 'clip', data: { text } }); toast(`Copied to ${P().pcName?.() || 'the PC'}`); }
    catch { toast('Couldn’t reach the PC'); }
  };
  const connected = () => !!P().myId;

  function safety(url) {
    const u = String(url || '').trim();
    let host = '', proto = '';
    try { const x = new URL(u); host = x.hostname.toLowerCase(); proto = x.protocol; } catch {}
    const bad = [];
    if (proto === 'http:') bad.push('It isn’t encrypted (http).');
    if (/^(\d{1,3}\.){3}\d{1,3}$/.test(host) || host.startsWith('[')) bad.push('It points to a number, not a website name.');
    if (host.includes('xn--')) bad.push('The address uses look-alike characters.');
    if (u.replace(/^[a-z]+:\/\//i, '').split('/')[0].includes('@')) bad.push('It has an @ that can hide the real site.');
    if (u.length > 200) bad.push('The address is very long.');
    if (/(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|is\.gd|cutt\.ly|rb\.gy|shorturl\.at)$/.test(host)) bad.push('It’s a short link, so you can’t see where it goes.');
    return bad;
  }
  const whenText = (s) => {
    if (!s) return '';
    const d = new Date(s);
    return isNaN(d) ? s : d.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  };

  // ---- card content --------------------------------------------------------------------------
  const field = (label, v) => (v ? `<p class="dwc-fl">${esc(label)}</p><p class="dwc-val">${esc(v)}</p>` : '');
  const list = (a) => (a || []).filter(Boolean).join('\n');

  function build(c) {
    const k = kind(c);
    const raw = c.raw || '';
    let body = '', acts = [];
    const A = (label, icon, fn, pri) => acts.push({ label, icon, fn, pri });
    const common = () => { A('Copy', 'copy', () => copy(raw)); A('Share', 'share', () => share(raw)); if (connected()) A('Copy to PC', 'pc', () => toPc(raw)); };
    if (k === 'url') {
      const url = c.url?.url || raw;
      const bad = safety(url);
      body = `${c.url?.title ? `<p class="dwc-val dwc-big2">${esc(c.url.title)}</p>` : ''}<p class="dwc-val">${esc(url)}</p>` +
        (bad.length
          ? `<div class="dwc-note dwc-bad">${I(IC.warn)}<div><b>Be careful.</b> ${esc(bad.join(' '))}</div></div>`
          : `<div class="dwc-note dwc-good">${I(IC.ok)}<div>Looks normal — check the address before you open it</div></div>`);
      A('Open', 'open', () => openUri(url), true);
      A('Copy', 'copy', () => copy(url)); A('Share', 'share', () => share(url));
      if (connected()) A('Copy to PC', 'pc', () => toPc(url));
    } else if (k === 'wifi') {
      const w = c.wifi || {};
      const sec = { wpa: 'WPA / WPA2', wep: 'WEP', open: 'Open (no password)' }[w.security] || 'Open (no password)';
      body = field('Network', w.ssid) + field('Security', sec) +
        (w.password ? `<p class="dwc-fl">Password</p><div class="dwc-pw"><p class="dwc-val" data-pw>••••••••</p><button class="dwc-ib" data-eye aria-label="Show password">${I(IC.eye)}</button></div>` : '');
      A('Connect', 'wifi', () => native('codeWifi', { ssid: w.ssid || '', password: w.password || '', security: w.security || 'open' }), true);
      if (w.password) A('Copy password', 'copy', () => copy(w.password, 'Password copied'));
    } else if (k === 'contact') {
      const ct = c.contact || {};
      body = `<p class="dwc-val dwc-big2">${esc(ct.name || 'No name')}</p>` + field('Work', [ct.title, ct.org].filter(Boolean).join(', ')) +
        field('Phone', list(ct.phones)) + field('Email', list(ct.emails)) + field('Website', list(ct.urls)) + field('Address', list(ct.addresses));
      A('Add to contacts', 'plus', () => native('codeContact', { contact: ct }), true);
      if (ct.phones?.[0]) A('Call', 'phone', () => openUri('tel:' + ct.phones[0]));
      A('Copy', 'copy', () => copy(raw));
    } else if (k === 'phone') {
      const n = c.phone?.number || raw;
      body = `<p class="dwc-val dwc-big2">${esc(n)}</p>`;
      A('Call', 'phone', () => openUri('tel:' + n), true);
      A('Message', 'sms', () => openUri('smsto:' + n)); A('Copy', 'copy', () => copy(n));
    } else if (k === 'sms') {
      const s = c.sms || {};
      body = field('To', s.number) + field('Message', s.message);
      A('Message', 'sms', () => openUri('smsto:' + (s.number || '') + (s.message ? '?body=' + encodeURIComponent(s.message) : '')), true);
      A('Copy', 'copy', () => copy(raw));
    } else if (k === 'email') {
      const m = c.email || {};
      body = field('To', m.address) + field('Subject', m.subject) + field('Message', m.body);
      const q = [m.subject && 'subject=' + encodeURIComponent(m.subject), m.body && 'body=' + encodeURIComponent(m.body)].filter(Boolean).join('&');
      A('Email', 'mail', () => openUri('mailto:' + (m.address || '') + (q ? '?' + q : '')), true);
      A('Copy', 'copy', () => copy(m.address || raw));
    } else if (k === 'geo') {
      const g = c.geo || {};
      body = `<p class="dwc-val dwc-big2">${esc(g.lat)}, ${esc(g.lng)}</p>`;
      A('Open in Maps', 'pin', () => openUri(`geo:${g.lat},${g.lng}?q=${g.lat},${g.lng}`), true);
      A('Copy', 'copy', () => copy(`${g.lat}, ${g.lng}`));
    } else if (k === 'event') {
      const e = c.event || {};
      body = `<p class="dwc-val dwc-big2">${esc(e.summary || 'Event')}</p>` +
        field('When', [whenText(e.start), whenText(e.end)].filter(Boolean).join('  to ')) + field('Where', e.location) + field('Details', e.description);
      A('Add to calendar', 'cal', () => native('codeEvent', { event: e }), true);
      A('Copy', 'copy', () => copy(raw));
    } else if (k === 'upi') {
      const u = c.upi || {};
      body = field('Pay to', u.pn) + field('UPI ID', u.pa) + (u.am ? field('Amount', '₹' + u.am) : '') + field('Note', u.tn) +
        `<div class="dwc-note dwc-calm">${I(IC.warn)}<div>Check the name before you pay. DropWave never pays by itself.</div></div>`;
      A('Pay with a UPI app', 'rupee', () => openUri(raw), true);
      if (u.pa) A('Copy UPI ID', 'copy', () => copy(u.pa, 'UPI ID copied'));
    } else if (k === 'product' || k === 'isbn') {
      body = `<p class="dwc-val dwc-big2">${esc(c.display || raw)}</p>`;
      A('Search the web', 'search', () => openUri('https://www.google.com/search?q=' + encodeURIComponent(raw)), true);
      A('Copy', 'copy', () => copy(raw)); if (connected()) A('Copy to PC', 'pc', () => toPc(raw));
    } else {
      body = `<p class="dwc-val">${esc(c.display || raw)}</p>`;
      common();
    }
    return { body, acts };
  }

  // ---- UI ------------------------------------------------------------------------------------
  let st = null; // { cur, multi, pc, enter, sent, busy }
  let prevBack = null;

  function close() {
    if (!el) return;
    el.remove(); el = null; st = null;
    window.dwBack = prevBack; prevBack = null;
  }
  function back() {
    if (!el) return false;
    if (st.cur || st.multi) { st.cur = null; st.multi = null; render(); return true; }
    close(); return true;
  }

  function render() {
    if (!el) return;
    const keepScroll = el.querySelector('.dwc-bd')?.scrollTop || 0;
    const inCard = !!st.cur;
    const title = inCard ? (TYPES[kind(st.cur)]?.[0] || 'Code') : st.multi ? 'Pick a code' : 'Scan codes';
    let html = `<div class="dwc-hd"><button class="dwc-ib" data-back aria-label="${inCard || st.multi ? 'Back' : 'Close'}">${I(inCard || st.multi ? IC.back : IC.x)}</button><h2>${esc(title)}</h2></div><div class="dwc-bd">`;
    const acts = [];
    if (inCard) {
      const c = st.cur, b = build(c), [lab, ic] = TYPES[kind(c)] || TYPES.unknown;
      html += `<div class="dwc-card"><div class="dwc-kh"><span class="dwc-ti">${I(IC[ic])}</span><div><b>${esc(lab)}</b><small>${esc((c.format || 'code').toUpperCase())}</small></div></div>${b.body}
        <div class="dwc-acts">${b.acts.map((a, i) => `<button class="dwc-act${a.pri ? ' dwc-pri' : ''}" data-act="${i}">${I(IC[a.icon])}${esc(a.label)}</button>`).join('')}</div></div>
        <button class="dwc-big" style="margin-top:14px" data-scan><span class="dwc-bi">${I(IC.cam)}</span><span>Scan another</span></button>`;
      acts.push(...b.acts);
    } else if (st.multi) {
      html += `<div class="dwc-empty" style="text-align:left;padding-top:0">Found ${st.multi.length} codes in that photo.</div>` + st.multi.map((c, i) => rowHtml(c, '', `data-pick="${i}"`)).join('');
    } else {
      html += `<button class="dwc-big dwc-pri" data-scan><span class="dwc-bi">${I(IC.cam)}</span><span>Scan with camera<small>QR codes and barcodes</small></span></button>
        <button class="dwc-big" data-photo><span class="dwc-bi">${I(IC.img)}</span><span>Scan from a photo<small>Pick an image with a code in it</small></span></button>`;
      if (connected()) {
        html += `<div class="dwc-sw"><div class="dwc-t"><b>Type into the PC</b><small>Every scan is typed on ${esc(P().pcName?.() || 'the PC')}, like a barcode gun</small></div><button class="dwc-tg" role="switch" aria-checked="${st.pc}" aria-label="Type into the PC" data-pc></button></div>`;
        if (st.pc) html += `<div class="dwc-sw dwc-sub"><div class="dwc-t"><b>Press Enter after each code</b></div><button class="dwc-tg" role="switch" aria-checked="${st.enter}" aria-label="Press Enter after each code" data-enter></button></div>`;
        if (st.pc && st.sent) html += `<div class="dwc-cnt">${I(IC.ok)}${st.sent} ${st.sent === 1 ? 'code' : 'codes'} sent</div>`;
      }
      html += `<div class="dwc-sec"><span>Recent</span>${hist.length ? '<button data-clear>Clear</button>' : ''}</div>`;
      html += hist.length ? hist.map((h, i) => rowHtml(h.code, ago(h.t), `data-hist="${i}"`)).join('') : '<div class="dwc-empty">Codes you scan show up here.</div>';
    }
    html += '</div>';
    el.innerHTML = html;
    el.querySelector('.dwc-bd').scrollTop = keepScroll;

    const $q = (s) => el.querySelector(s);
    $q('[data-back]').onclick = () => back();
    el.querySelectorAll('[data-act]').forEach((b) => { b.onclick = () => acts[+b.dataset.act].fn(); });
    el.querySelectorAll('[data-scan]').forEach((b) => { b.onclick = () => camera(); });
    $q('[data-photo]') && ($q('[data-photo]').onclick = photo);
    $q('[data-pc]') && ($q('[data-pc]').onclick = () => { st.pc = !st.pc; store.set('dw_codes_pc', st.pc ? '1' : '0'); render(); });
    $q('[data-enter]') && ($q('[data-enter]').onclick = () => { st.enter = !st.enter; store.set('dw_codes_enter', st.enter ? '1' : '0'); render(); });
    $q('[data-clear]') && ($q('[data-clear]').onclick = () => { hist = []; saveHist(); render(); });
    el.querySelectorAll('[data-hist]').forEach((b) => { b.onclick = () => { st.cur = hist[+b.dataset.hist].code; render(); }; });
    el.querySelectorAll('[data-pick]').forEach((b) => { b.onclick = () => { const c = st.multi[+b.dataset.pick]; remember(c); st.cur = c; st.multi = null; render(); }; });
    const eye = $q('[data-eye]');
    if (eye) {
      let shown = false;
      eye.onclick = () => {
        shown = !shown;
        $q('[data-pw]').textContent = shown ? (st.cur.wifi?.password || '') : '••••••••';
        eye.innerHTML = I(shown ? IC.eyeoff : IC.eye);
        eye.setAttribute('aria-label', shown ? 'Hide password' : 'Show password');
      };
    }
  }
  function rowHtml(c, when, attr) {
    const k = kind(c), [lab, ic] = TYPES[k];
    let prev = c.display || c.raw || '';
    if (k === 'wifi') prev = c.wifi?.ssid || prev; else if (k === 'contact') prev = c.contact?.name || prev;
    else if (k === 'url') prev = c.url?.url || prev; else if (k === 'upi') prev = c.upi?.pn || c.upi?.pa || prev;
    prev = String(prev).replace(/\s+/g, ' ');
    return `<button class="dwc-row" ${attr}><span class="dwc-ti">${I(IC[ic])}</span><span class="dwc-tx"><b>${esc(prev || lab)}</b><small>${esc(lab)}${when ? ' · ' + esc(when) : ''}</small></span>${I(IC.chev)}</button>`;
  }

  // ---- scanning ------------------------------------------------------------------------------
  async function sendToPc(raw) {
    try {
      let r = await post('/api/remote', { ev: { t: 'text', s: raw } });
      if (r && r.status === 403) {
        const j = await r.json().catch(() => ({}));
        if (j?.ask) { toast(`Press Allow on ${P().pcName?.() || 'the PC'}, then scan again`); return false; }
        toast('The PC didn’t accept that'); return false;
      }
      if (st?.enter) await post('/api/remote', { ev: { t: 'key', key: 'Enter' } });
      return true;
    } catch { toast('Couldn’t reach the PC'); return false; }
  }

  async function camera() {
    if (!DW) { toast('Scanning needs the DropWave app'); return; }
    if (!st || st.busy) return;
    st.busy = true;
    try {
      do {
        let r;
        try { r = await DW.scanCode({ lang: localStorage.getItem('dw_lang') || 'en' }); }
        catch (e) { const m = e?.message || ''; if (m && m !== 'cancelled') toast(m); break; }
        if (!el) return;
        const c = r?.code || r;
        if (!c?.raw && !c?.display) break;
        remember(c);
        if (st.pc && connected()) {
          if (!(await sendToPc(c.raw || c.display))) { st.cur = null; break; }
          st.sent++;
          if (el) render();
        } else { st.cur = c; break; }
      } while (el && st && st.pc && connected());
    } finally { if (st) { st.busy = false; if (el) render(); } }
  }

  async function photo() {
    if (!DW) { toast('Scanning needs the DropWave app'); return; }
    const r = await native('scanCodeImage');
    if (!r || !el) return;
    const codes = r.codes || [];
    if (!codes.length) { toast('No code found in that photo'); return; }
    if (codes.length === 1) { remember(codes[0]); st.cur = codes[0]; } else st.multi = codes;
    render();
  }

  function open() {
    if (el) return;
    st = { cur: null, multi: null, pc: store.get('dw_codes_pc') === '1', enter: store.get('dw_codes_enter') !== '0', sent: 0, busy: false };
    el = document.createElement('div');
    el.className = 'dwc';
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Scan codes');
    document.body.appendChild(el);
    prevBack = window.dwBack;
    window.dwBack = () => (el ? back() : (prevBack ? prevBack() : false));
    render();
    if (!DW) toast('Scanning needs the DropWave app');
  }

  window.DWCodes = { open };
})();
