/* DropWave Hub phone page: the Settings tab (updates, privacy & sharing, look, language, this
 * device, about) and the dashboard cards on Home.
 *   window.DWSettings(ctx) -> { render, back, dash, checkUpdate }
 *   ctx = { APP, toast, showTab, pcName, rename, xf }
 * The app's start screen (mobile/www/index.html) shows the same page while no PC is connected:
 *   ctx = { APP, toast, offline: true, name, rename, connect, guide, close, onUpdate(state, isNew) }
 * Updates: the Google Play build uses Play's in-app update (downloads in the background, then a
 * restart); the GitHub build checks GitHub Releases and downloads the new APK, which Android
 * then offers to install. In a browser there is nothing to update (the page comes from the PC). */
(function () {
  'use strict';
  const REPO = 'lalitaryan1993/dropwave';
  const DEV = 'https://lalitaryan.com/';
  const UPD_KEY = 'dw_upd'; // last check: { at, latest, url, sha, notes, available, source }
  const AUTO_KEY = 'dw_upd_auto';
  const CHECK_EVERY = 12 * 3600e3;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  const fmt = (b) => { if (!(b > 0)) return '0 B'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`; };
  const ago = (t) => { if (!t) return ''; const s = (Date.now() - t) / 1000; if (s < 60) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`; return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short' }); };
  const vnum = (v) => String(v || '').replace(/^v/i, '').split('.').map((x) => parseInt(x, 10) || 0);
  const newer = (a, b) => { const x = vnum(a), y = vnum(b); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
  const codeToVersion = (c) => (c > 0 ? (c %= 1000000, `${Math.floor(c / 10000)}.${Math.floor((c % 10000) / 100)}.${c % 100}`) : ''); // TV builds add 1,000,000

  const P = {
    news: '<path d="M12 3l1.9 5.6L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900z"/><path d="M19 17v4M17 19h4"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9.2a2.8 2.8 0 1 1 4 2.6c-.9.5-1.3 1-1.3 2M12 17h.01"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    upd: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/><path d="M12 8v5l3 2"/>',
    down: '<path d="M12 4v12M7 11l5 5 5-5M4 20h16"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    palette: '<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20 2 2 0 0 0 2-2v-.5a2 2 0 0 1 2-2h1.5A4.5 4.5 0 0 0 22 13 10 10 0 0 0 12 2z"/>',
    lang: '<path d="m5 8 6 6M4 14l6-6 2-3M2 5h12M7 2h1M22 22l-5-10-5 10M14 18h6"/>',
    pc: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>',
    folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.7-.9l-.8-1.2A2 2 0 0 0 7.9 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2z"/>',
    info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
    phone: '<rect x="6" y="2" width="12" height="20" rx="3"/><path d="M11 18h2"/>',
    pen: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
    chev: '<path d="m9 6 6 6-6 6"/>', back: '<path d="m15 6-6 6 6 6"/>',
    arrows: '<path d="M7 4v13M3 13l4 4 4-4M17 20V7M13 11l4-4 4 4"/>', inbox: '<path d="M22 12h-6l-2 3h-4l-2-3H2"/><path d="M5.5 5.1 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.5-6.9A2 2 0 0 0 16.8 4H7.2a2 2 0 0 0-1.7 1.1z"/>',
    check: '<path d="M20 6 9 17l-5-5"/>', link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  };
  const I = (k) => `<svg class="i" viewBox="0 0 24 24">${P[k]}</svg>`;

  const CSS = `
  .st-me { display:flex; align-items:center; gap:13px; padding:16px; border-radius:24px; color:#fff; position:relative; overflow:hidden;
    background:linear-gradient(140deg,var(--accent),color-mix(in oklab, var(--accent2) 70%, #0b0d14)); }
  .st-me::after { content:""; position:absolute; right:-40px; top:-60px; width:180px; height:180px; border-radius:50%; background:rgba(255,255,255,.12); }
  .st-me .av { width:50px; height:50px; border-radius:16px; display:grid; place-items:center; font-weight:800; font-size:18px; background:rgba(255,255,255,.2); flex:none; }
  .st-me b { display:block; font-size:17px; letter-spacing:-.01em; } .st-me small { display:block; font-size:12.5px; opacity:.88; margin-top:2px; }
  .st-me button { margin-left:auto; position:relative; z-index:1; height:34px; padding:0 13px; border-radius:11px; font-weight:700; font-size:12.5px; color:#fff; background:rgba(255,255,255,.2); display:inline-flex; align-items:center; gap:6px; flex:none; }
  .st-me button svg { width:15px; height:15px; }
  .st-list { border-radius:22px; background:var(--raised); border:1px solid var(--line); overflow:hidden; }
  .st-row { width:100%; display:flex; align-items:center; gap:12px; padding:12px 14px; min-height:62px; text-align:left; }
  .st-row + .st-row { border-top:1px solid var(--line); }
  .st-row .ic { width:36px; height:36px; border-radius:11px; display:grid; place-items:center; flex:none; color:#fff; background:var(--tone,var(--accent)); }
  .st-row .ic svg { width:18px; height:18px; }
  .st-row .tx { flex:1; min-width:0; } .st-row .tx b { display:block; font-size:14.5px; font-weight:680; }
  .st-row .tx small { display:block; font-size:12.5px; color:var(--faint); margin-top:2px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  .st-row .end { display:flex; align-items:center; gap:6px; color:var(--faint); flex:none; font-size:12.5px; }
  .st-row .end svg { width:17px; height:17px; }
  .st-pill { height:22px; padding:0 8px; border-radius:999px; font-size:11px; font-weight:750; display:inline-flex; align-items:center; color:#fff; background:var(--accent); }
  .st-pill.good { background:color-mix(in oklab, var(--good) 20%, transparent); color:var(--good); }
  .st-pill.warn { background:color-mix(in oklab, #f5a524 22%, transparent); color:#d9861a; }
  .st-sub { display:flex; align-items:center; gap:8px; margin:2px 0 14px; }
  .st-sub button { width:40px; height:40px; border-radius:13px; display:grid; place-items:center; background:var(--raised); border:1px solid var(--line); }
  .st-sub button svg { width:20px; height:20px; }
  .st-sub b { font-size:19px; font-weight:780; letter-spacing:-.02em; }
  .st-upd { padding:18px; border-radius:24px; background:var(--raised); border:1px solid var(--line); text-align:center; }
  .st-upd .big { width:64px; height:64px; margin:4px auto 12px; border-radius:20px; display:grid; place-items:center; color:#fff; background:linear-gradient(140deg,var(--accent),var(--accent2)); box-shadow:0 14px 30px -14px var(--accent); }
  .st-upd .big svg { width:30px; height:30px; } .st-upd.ok .big { background:linear-gradient(140deg,#10b981,#0ea5e9); }
  .st-upd h3 { margin:0; font-size:19px; letter-spacing:-.02em; } .st-upd p { margin:6px 0 0; color:var(--muted); font-size:13.5px; line-height:1.5; }
  .st-upd .bar { height:8px; border-radius:99px; background:var(--line); overflow:hidden; margin:16px 4px 6px; } .st-upd .bar i { display:block; height:100%; width:0; border-radius:99px; background:linear-gradient(90deg,var(--accent),var(--accent2)); transition:width .3s; }
  .st-upd .meta { font-size:12px; color:var(--faint); font-variant-numeric:tabular-nums; }
  .st-btns { display:flex; gap:8px; margin-top:16px; } .st-btns .btn { flex:1; justify-content:center; white-space:nowrap; display:inline-flex; align-items:center; gap:6px; } .st-btns .btn svg { width:16px; height:16px; flex:none; }
  .st-notes { margin-top:12px; padding:14px 16px; border-radius:20px; background:var(--raised); border:1px solid var(--line); font-size:13px; line-height:1.55; color:var(--muted); white-space:pre-wrap; max-height:220px; overflow:auto; }
  .st-notes b { display:block; color:var(--fg); font-size:13.5px; margin-bottom:6px; white-space:normal; }
  .st-tog { display:flex; align-items:center; gap:12px; padding:14px 16px; border-radius:20px; background:var(--raised); border:1px solid var(--line); margin-top:12px; }
  .st-tog .tx { flex:1; min-width:0; } .st-tog b { display:block; font-size:14px; } .st-tog small { display:block; font-size:12px; color:var(--faint); margin-top:2px; }
  .st-seg { display:grid; grid-template-columns:1fr 1fr; gap:8px; }
  .st-seg button { height:58px; border-radius:18px; background:var(--raised); border:1.5px solid var(--line); font-weight:700; font-size:15px; }
  .st-seg button.on { border-color:var(--accent); box-shadow:0 0 0 3px color-mix(in oklab, var(--accent) 22%, transparent); }
  .st-kv { display:flex; justify-content:space-between; gap:12px; padding:13px 16px; font-size:13.5px; } .st-kv + .st-kv { border-top:1px solid var(--line); }
  .st-kv span { color:var(--muted); } .st-kv b { font-weight:650; text-align:right; }
  .st-dev { display:flex; align-items:center; gap:14px; padding:14px; border-radius:22px; color:var(--fg); text-decoration:none; background:var(--raised); border:1px solid var(--line); }
  .st-dev:active { transform:scale(.985); }
  .st-dev .av { flex:none; width:46px; height:46px; border-radius:50%; display:grid; place-items:center; color:#fff; font-size:15px; font-weight:800; letter-spacing:.02em; background:linear-gradient(135deg,var(--accent),var(--accent2)); box-shadow:inset 0 1px 0 rgba(255,255,255,.45); }
  .st-dev .tx { flex:1; min-width:0; } .st-dev b { display:block; font-size:15.5px; font-weight:740; } .st-dev small { display:block; margin-top:2px; font-size:13px; color:var(--accent); }
  .st-dev svg { width:19px; height:19px; color:var(--faint); }
  .st-foot { text-align:center; font-size:12px; color:var(--faint); margin:18px 0 4px; }
  /* Home dashboard */
  .dash { display:grid; grid-template-columns:1fr 1fr; gap:10px; margin-top:12px; }
  .dcard { position:relative; display:flex; flex-direction:column; align-items:flex-start; gap:10px; padding:14px; min-height:112px; border-radius:22px; text-align:left;
    background:var(--panel); border:1px solid var(--line); backdrop-filter:blur(16px); -webkit-backdrop-filter:blur(16px); overflow:hidden; transition:transform .18s var(--ease, ease); }
  .dcard:active { transform:scale(.97); }
  .dcard::before { content:""; position:absolute; right:-30px; top:-30px; width:100px; height:100px; border-radius:50%; background:var(--tone); opacity:.13; }
  .dcard .ic { width:34px; height:34px; border-radius:11px; display:grid; place-items:center; color:var(--tone); background:color-mix(in oklab, var(--tone) 16%, transparent); }
  .dcard .ic svg { width:18px; height:18px; }
  .dcard .v { display:block; font-size:20px; font-weight:800; letter-spacing:-.02em; line-height:1.1; font-variant-numeric:tabular-nums; }
  .dcard .l { display:block; font-size:12.5px; color:var(--muted); margin-top:3px; line-height:1.35; max-width:100%; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .dcard.hot { background:linear-gradient(140deg,var(--accent),var(--accent2)); color:#fff; border-color:transparent; }
  .dcard.hot .ic { color:#fff; background:rgba(255,255,255,.2); } .dcard.hot .l { color:#ffffffd9; } .dcard.hot::before { background:#fff; opacity:.14; }
  .dcard .dot { position:absolute; top:16px; right:16px; width:8px; height:8px; border-radius:50%; background:var(--tone); box-shadow:0 0 0 4px color-mix(in oklab, var(--tone) 22%, transparent); }
  `;

  window.DWSettings = function (ctx) {
    const { APP, toast, showTab } = ctx;
    const PLAY = !!APP && window.DW_FLAVOR === 'play';
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const root = document.getElementById('settingsRoot');
    let page = 'main';

    // ---------- update state ----------
    const U = { source: APP ? (PLAY ? 'play' : 'github') : 'web', current: '', build: '', status: 'idle', done: 0, total: 0, error: '', ...store.get(UPD_KEY, {}) };
    U.source = APP ? (PLAY ? 'play' : 'github') : 'web'; // never from storage: the Play build only uses Play
    U.status = 'idle'; U.done = 0; U.total = 0; U.error = '';
    let dlId = null;
    const auto = () => store.get(AUTO_KEY, true) !== false;
    const saveU = () => store.set(UPD_KEY, { at: U.at, latest: U.latest, url: U.url, sha: U.sha, notes: U.notes, available: U.available, source: U.source, playError: U.playError });

    async function appVersion() {
      if (U.current) return;
      try { const i = await APP.appInfo?.(); U.current = i?.version || ''; U.build = i?.build || ''; } catch {}
    }

    async function checkUpdate(manual) {
      if (!APP || U.status === 'checking' || U.status === 'downloading') return;
      U.status = 'checking'; U.error = ''; paint();
      await appVersion();
      try {
        const r = (await APP.updateCheck?.()) || { source: 'github' };
        U.source = PLAY ? 'play' : 'github'; // the Play build never downloads APKs itself
        if (U.source === 'play') {
          U.playError = r.error || '';
          U.available = !!r.available && !r.error;
          U.latest = codeToVersion(r.versionCode) || U.latest;
          U.downloaded = !!r.downloaded;
          U.immediateOnly = !r.flexible && !!r.immediate;
          if (U.downloaded) U.status = 'downloaded';
        } else {
          const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 12000);
          const rel = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { signal: ctl.signal, headers: { Accept: 'application/vnd.github+json' } }).then((x) => (x.ok ? x.json() : Promise.reject(new Error(`GitHub answered ${x.status}`))));
          clearTimeout(t);
          const asset = (rel.assets || []).find((a) => /^DropWave-Android-[\d.]+\.apk$/i.test(a.name));
          U.latest = String(rel.tag_name || '').replace(/^v/i, '');
          U.url = asset?.browser_download_url || '';
          U.size = asset?.size || 0;
          U.name = asset?.name || '';
          U.notes = String(rel.body || '').replace(/\r/g, '').slice(0, 1800);
          U.available = !!U.url && newer(U.latest, U.current);
          // The download is checked against GitHub's own SHA-256 of the file. (SHA256SUMS.txt is only for older
          // releases: GitHub doesn't let a page read release files, so there it usually stays empty.)
          U.sha = (/^sha256:([0-9a-f]{64})$/i.exec(asset?.digest || '')?.[1] || '').toLowerCase();
          const sums = (rel.assets || []).find((a) => /^SHA256SUMS\.txt$/i.test(a.name));
          if (U.available && !U.sha && sums) {
            const txt = await fetch(sums.browser_download_url).then((x) => (x.ok ? x.text() : '')).catch(() => '');
            const m = txt.split('\n').map((l) => l.trim().split(/\s+\*?/)).find(([h, n]) => n === U.name && /^[0-9a-f]{64}$/i.test(h));
            U.sha = m ? m[0].toLowerCase() : '';
          }
        }
        U.at = Date.now();
        if (U.status === 'checking') U.status = 'idle';
        saveU();
        if (manual && !U.available) toast(U.playError ? 'Google Play couldn’t check this copy' : 'You have the latest version');
      } catch (e) {
        U.status = 'error'; U.error = e.name === 'AbortError' ? 'No answer from the update server. Check the internet.' : (e.message || 'Couldn’t check for updates');
        if (manual) toast(U.error);
      }
      paint();
    }

    async function startUpdate(immediate) {
      if (!APP) return;
      if (U.source === 'play') {
        if (U.status === 'downloaded') { U.status = 'installing'; paint(); return APP.updateComplete().catch(() => {}); }
        const r = await APP.updateStart(!!immediate || !!U.immediateOnly).catch((e) => ({ ok: false, error: e.message }));
        if (!r?.ok) { toast(r?.error || 'Google Play couldn’t start the update'); return; }
        if (!immediate && !U.immediateOnly) { U.status = 'downloading'; paint(); }
        return;
      }
      if (!U.url) return;
      if (U.status === 'downloaded' && U.uri) return APP.openSaved(U.uri);
      U.status = 'downloading'; U.done = 0; U.total = U.size || 0; paint();
      dlId = await APP.downloadPublic(U.url, U.name || `DropWave-Android-${U.latest}.apk`, U.sha);
    }

    // Play's progress ("appUpdate") and our own APK download ("download" events, shared with Transfers).
    window.dwAppUpdate = (e) => {
      if (!e) return;
      U.done = e.done || 0; U.total = e.total || 0;
      U.status = { pending: 'downloading', downloading: 'downloading', downloaded: 'downloaded', installing: 'installing', installed: 'idle', failed: 'error', cancelled: 'idle' }[e.status] || U.status;
      if (e.status === 'failed') U.error = 'The update didn’t download. Try again.';
      if (e.status === 'downloaded') toast('Update downloaded. Restart to finish.');
      paint();
    };
    const prevDl = window.dwDownload;
    window.dwDownload = (e) => {
      prevDl?.(e);
      if (!e || dlId == null || e.id !== dlId) return;
      U.done = e.done || 0; U.total = e.total || U.total;
      if (e.state === 'done') { U.status = 'downloaded'; U.uri = e.uri; toast('Update downloaded. Tap Install.'); }
      else if (e.state === 'failed') { U.status = 'error'; U.error = e.error || 'Download failed'; }
      else if (e.state === 'cancelled') U.status = 'idle';
      else U.status = 'downloading';
      paint();
    };

    // ---------- pieces ----------
    const shareInfo = () => window.dwPhone?.summary?.() || null;
    const look = () => window.DWLook?.get?.() || {};
    const lang = () => { try { return localStorage.getItem('dw_lang') || 'en'; } catch { return 'en'; } };
    const OFF = !!ctx.offline; // no PC connected: what needs one is left out or leads to connecting
    const meName = () => (ctx.name ? ctx.name() : '') || document.getElementById('meName')?.textContent || 'This device';
    const initials = (n) => (String(n).replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join('') || '?').toUpperCase();
    const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

    function updLine() {
      if (U.source === 'web') return 'The page comes from the PC: always current';
      if (U.status === 'checking') return 'Checking…';
      if (U.status === 'downloading') return U.total ? `Downloading · ${Math.floor((U.done / U.total) * 100)}%` : 'Downloading…';
      if (U.status === 'downloaded') return U.source === 'play' ? 'Downloaded · restart to finish' : 'Downloaded · tap to install';
      if (U.available) return `Version ${U.latest} is ready`;
      if (U.source === 'play' && U.playError) return 'Installed outside Google Play';
      return `${U.current ? `Version ${U.current} · ` : ''}Up to date`;
    }
    const updHot = () => U.available || U.status === 'downloaded';

    const row = (id, tone, ic, title, sub, end = '') => `<button class="st-row" data-row="${id}" style="--tone:${tone}"><span class="ic">${I(ic)}</span><span class="tx"><b>${title}</b>${sub ? `<small>${sub}</small>` : ''}</span><span class="end">${end}${I('chev')}</span></button>`;

    function mainHtml() {
      const sh = shareInfo();
      const l = look();
      const pc = ctx.pcName?.() || 'your PC';
      return `
        ${OFF ? sub('Settings') : '<div class="sec-h" style="margin-top:4px">Settings</div>'}
        <div class="st-me"><span class="av">${esc(initials(meName()))}</span><span style="min-width:0;position:relative;z-index:1"><b class="ellipsis">${esc(meName())}</b><small class="ellipsis">${OFF ? 'Not connected' : `Connected to ${esc(pc)}`}</small></span>
          <button data-act="rename">${I('pen')}Rename</button></div>
        ${APP ? `<div class="sec-h">App</div><div class="st-list">
          ${row('updates', '#6d5dfc', 'upd', 'App updates', esc(updLine()), updHot() ? '<span class="st-pill">New</span>' : '')}
        </div>` : ''}
        <div class="sec-h">Privacy &amp; sharing</div><div class="st-list">
          ${row('privacy', '#10b981', 'shield', APP ? 'What the PC can see' : 'Privacy', APP ? (sh ? (sh.paused ? 'Sharing is paused' : `${sh.on} of ${sh.total} features on`) : 'Notifications, photos, calls and more') : 'This browser shares only what you send', sh?.paused ? '<span class="st-pill warn">Paused</span>' : '')}
        </div>
        <div class="sec-h">Look &amp; language</div><div class="st-list">
          ${row('look', '#e0663a', 'palette', 'Appearance', `<span>${(l.style || 'aurora') === 'aurora' ? 'Glass' : cap(l.style)}</span> · <span>${l.mode === 'dark' ? 'Dark' : l.mode === 'light' ? 'Light' : 'Follows the phone'}</span>`)}
          ${row('lang', '#0ea5e9', 'lang', 'Language', lang() === 'hi' ? 'हिन्दी' : 'English')}
        </div>
        <div class="sec-h">Connection &amp; files</div><div class="st-list">
          ${OFF ? row('pc', '#7a4dff', 'pc', 'Connect a PC', 'Find it on this Wi-Fi, or scan its code') : row('pc', '#7a4dff', 'pc', 'Connected PC', `${esc(pc)}${APP ? ' · tap to switch' : ''}`)}
          ${row('files', '#d4930b', 'folder', 'Received files', APP ? 'In your gallery and Download/DropWave' : 'Files the PC sent to this browser')}
        </div>
        <div class="sec-h">About</div><div class="st-list">
          ${APP && window.DWNews?.entry('phone', U.current) ? row('news', '#6d5dfc', 'news', 'What’s new', `Version ${esc(U.current)}`) : ''}
          ${row('guide', '#0ea37a', 'help', 'Show the guide', 'What DropWave can do, in a minute')}
          ${row('about', '#64748b', 'info', 'About DropWave Hub', U.current ? `Version ${esc(U.current)}${APP ? (PLAY ? ' · Google Play' : ' · GitHub build') : ''}` : 'Version, build and links')}
        </div>
        ${devCard()}
        <div class="st-foot">DropWave Hub · files, phone and PC on your own Wi-Fi</div>`;
    }

    function sub(title) { return `<div class="st-sub"><button data-act="back" aria-label="Back">${I('back')}</button><b>${title}</b></div>`; }

    function updatesHtml() {
      const pct = U.total ? Math.min(100, (U.done / U.total) * 100) : 0;
      const busy = U.status === 'downloading' || U.status === 'installing';
      let h, p, btns = '';
      if (U.status === 'checking') { h = 'Checking for updates…'; p = PLAY ? 'Asking Google Play.' : 'Looking at the latest release on GitHub.'; }
      else if (U.status === 'downloading') { h = `Downloading ${esc(U.latest || 'the update')}`; p = PLAY ? 'Google Play downloads it in the background. You can keep using DropWave.' : 'Saving to Download/DropWave. It’s checked before Android installs it.'; }
      else if (U.status === 'installing') { h = 'Installing…'; p = 'DropWave restarts when it’s done.'; }
      else if (U.status === 'downloaded') {
        h = 'Ready to install'; p = PLAY ? 'Restart DropWave to finish the update.' : `Version ${esc(U.latest)} is downloaded${U.sha ? ' and checked' : ''}. Android asks you to confirm the install.`;
        btns = `<button class="btn primary" data-act="go">${PLAY ? 'Restart and update' : 'Install'}</button>`;
      } else if (U.available) {
        h = `Version ${esc(U.latest)} is ready`; p = `You have ${esc(U.current || 'an older version')}.${U.size ? ` Download size ${fmt(U.size)}.` : ''}`;
        btns = `<button class="btn primary" data-act="go">${I('down')} Update now</button>`;
      } else if (U.status === 'error') { h = 'Couldn’t check'; p = esc(U.error); }
      else if (PLAY && U.playError) { h = 'Updates come from Google Play'; p = 'This copy wasn’t installed from Google Play, so Play can’t update it. Install DropWave Hub from Google Play to get updates here.'; }
      else { h = 'You’re up to date'; p = `DropWave Hub ${esc(U.current || '')} is the latest version.`; }
      const ok = !U.available && U.status === 'idle' && !U.playError;
      return `${sub('App updates')}
        <div class="st-upd ${ok ? 'ok' : ''}"><div class="big">${I(ok ? 'check' : busy ? 'down' : 'upd')}</div><h3>${h}</h3><p>${p}</p>
          ${busy ? `<div class="bar"><i style="width:${pct}%"></i></div><div class="meta">${U.total ? `${fmt(U.done)} of ${fmt(U.total)}` : 'Starting…'}</div>` : ''}
          <div class="st-btns">${busy ? (U.status === 'downloading' && dlId != null ? '<button class="btn" data-act="cancel">Cancel download</button>' : '') : `${btns}<button class="btn ${btns ? '' : 'primary'}" data-act="check" ${U.status === 'checking' ? 'disabled' : ''}>Check again</button>`}</div>
          <div class="meta" style="margin-top:12px">${U.at ? `<span>Last checked ${ago(U.at)}</span> · ` : ''}<span>${PLAY ? 'Through Google Play' : 'From GitHub Releases'}</span></div></div>
        ${U.notes && (U.available || U.status === 'downloaded') ? `<div class="st-notes"><b>What’s new in ${esc(U.latest)}</b>${esc(U.notes)}</div>` : ''}
        <div class="st-tog"><span class="tx"><b>Check automatically</b><small>Looks for a new version twice a day and shows it on Home. Nothing installs without you.</small></span><button class="sw ${auto() ? 'on' : ''}" data-act="auto" aria-label="Check for updates automatically"></button></div>`;
    }

    // Who makes it, with a link to their site.
    function devCard() {
      return `<div class="sec-h">Developer</div><a class="st-dev" href="${DEV}" target="_blank" rel="noopener"><span class="av" aria-hidden="true">LA</span><span class="tx"><b data-no-translate>Lalit Aryan</b><small data-no-translate>lalitaryan.com</small></span>${I('link')}</a>`;
    }

    function aboutHtml() {
      const kv = (k, v) => `<div class="st-kv"><span>${k}</span><b>${v}</b></div>`;
      return `${sub('About DropWave Hub')}
        <div class="st-list">
          ${kv('Version', esc(U.current || '—'))}${U.build ? kv('Build', esc(U.build)) : ''}
          ${kv('Edition', APP ? (PLAY ? 'Google Play' : 'GitHub (full)') : 'Browser page')}
          ${OFF ? '' : kv('Connected PC', esc(ctx.pcName?.() || '—'))}
          ${kv('Encryption', 'TLS with the PC’s own certificate')}
        </div>
        ${devCard()}
        <div class="sec-h">Links</div><div class="st-list">
          ${row('web', '#6d5dfc', 'link', 'Releases and source', 'github.com/' + REPO)}
        </div>
        <div class="st-foot">Everything stays between this phone and your PC.</div>`;
    }

    function langHtml() {
      const l = lang();
      return `${sub('Language')}<div class="st-seg" data-no-translate>${[['en', 'English'], ['hi', 'हिन्दी']].map(([k, t]) => `<button data-lang="${k}" class="${k === l ? 'on' : ''}">${t}</button>`).join('')}</div>
        <div class="st-foot" style="text-align:left;margin:12px 6px">Changes the words on this phone only. The PC keeps its own language.</div>`;
    }

    // Received files without a PC (connected, the Transfers tab shows them with its own viewer).
    let saved = null;
    async function loadFiles() {
      saved = (await APP?.listSaved?.().catch(() => [])) || [];
      if (page === 'files') render();
    }
    function filesHtml() {
      const day = (t) => { try { return new Date(t).toLocaleDateString(lang() === 'hi' ? 'hi-IN' : undefined, { day: 'numeric', month: 'short' }); } catch { return ''; } };
      const list = (saved || []).slice(0, 100);
      return `${sub('Received files')}${!saved ? '' : list.length
        ? `<div class="st-list" data-no-translate>${list.map((f, i) => `<button class="st-row" data-file="${i}" style="--tone:#d4930b"><span class="ic">${I('folder')}</span><span class="tx"><b class="ellipsis">${esc(f.name)}</b><small>${[fmt(f.size), f.date || f.at ? day(f.date || f.at) : ''].filter(Boolean).join(' · ')}</small></span><span class="end">${I('chev')}</span></button>`).join('')}</div>`
        : `<div class="st-upd"><div class="big">${I('inbox')}</div><h3>No received files yet</h3><p>Photos and videos from your PC go to your gallery, other files to Download/DropWave.</p></div>`}`;
    }

    // ---------- render ----------
    function render(to) {
      if (!root) return;
      if (to) page = to;
      if (page === 'privacy') {
        root.innerHTML = `${sub(APP ? 'What the PC can see' : 'Privacy')}<div id="slotPrivacy" data-no-look="1"></div>`;
        window.dwPhone?.privacy?.();
      } else root.innerHTML = page === 'updates' ? updatesHtml() : page === 'about' ? aboutHtml() : page === 'lang' ? langHtml() : page === 'files' ? filesHtml() : mainHtml();
      bind();
    }
    function paint() {
      if (root && !root.closest('.tab')?.classList.contains('hidden') && (page === 'main' || page === 'updates')) render();
      dash();
    }
    function go(p) { render(p); window.scrollTo({ top: 0 }); if (OFF) root?.parentElement?.scrollTo({ top: 0 }); }

    function bind() {
      root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
        const a = b.dataset.act;
        if (a === 'back') { if (OFF && page === 'main') ctx.close(); else go('main'); }
        else if (a === 'rename' && ctx.rename) { ctx.rename(); render(); }
        else if (a === 'rename') document.getElementById('meBtn')?.click();
        else if (a === 'check') checkUpdate(true);
        else if (a === 'go') startUpdate();
        else if (a === 'cancel') { if (dlId != null) APP.cancelDownload(dlId); }
        else if (a === 'auto') { store.set(AUTO_KEY, !auto()); render(); }
      }));
      root.querySelectorAll('[data-row]').forEach((b) => b.addEventListener('click', () => {
        const r = b.dataset.row;
        if (r === 'updates') { go('updates'); if (!U.at || Date.now() - U.at > 60e3) checkUpdate(false); }
        else if (r === 'guide') ctx.guide?.();
        else if (r === 'news') window.DWNews.open(U.current);
        else if (r === 'privacy' || r === 'about' || r === 'lang') { if (r === 'about') appVersion().then(() => page === 'about' && render()); go(r); }
        else if (r === 'look') window.DWLook?.open();
        else if (r === 'pc' && OFF) ctx.connect();
        else if (r === 'files' && OFF) { saved = null; go('files'); loadFiles(); }
        else if (r === 'pc') { if (APP) APP.switchPC(); else showTab('home'); }
        else if (r === 'files') { showTab('activity'); ctx.xf?.show('recv'); }
        else if (r === 'web') window.open(`https://github.com/${REPO}/releases`, '_blank', 'noopener');
      }));
      root.querySelectorAll('[data-file]').forEach((b) => b.addEventListener('click', () => { const f = saved?.[Number(b.dataset.file)]; if (f) APP.openSaved(f.uri)?.catch?.((e) => toast(e?.message || 'No app can open this file')); }));
      root.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => {
        try { localStorage.setItem('dw_lang', b.dataset.lang); } catch {}
        window.DWTranslate?.set(b.dataset.lang); render();
      }));
    }
    function back() { if (page !== 'main' && !root.closest('.tab')?.classList.contains('hidden')) { go('main'); return true; } return false; }

    // ---------- Home dashboard ----------
    let xs = ctx.xf?.stats?.() || null;
    window.addEventListener('dw-xfer', (e) => { xs = e.detail; dash(); });
    function dash() {
      if (U.current) ctx.onUpdate?.(U, updHot());
      const box = document.getElementById('dash');
      if (!box) return;
      const s = xs || { active: 0, received: 0, verified: 0, sent: 0 };
      const sh = shareInfo();
      const card = (id, tone, ic, v, l, cls = '', dot = false) => `<button class="dcard ${cls}" data-dash="${id}" style="--tone:${tone}">${dot ? '<span class="dot"></span>' : ''}<span class="ic">${I(ic)}</span><span style="min-width:0;max-width:100%"><span class="v">${v}</span><span class="l">${l}</span></span></button>`;
      const cards = [
        card('xfer', '#6d5dfc', 'arrows', s.active ? `${s.active} running` : `${s.sent + s.saved || 0}`, s.active ? 'Tap to pause or cancel' : 'Transfers done', '', !!s.active),
        card('recv', '#0ea5e9', 'inbox', String(s.received), s.lastIn ? `Last: ${esc(s.lastIn.name)}` : 'Received files'),
      ];
      if (APP) {
        cards.push(card('share', sh?.paused ? '#e5484d' : '#10b981', 'shield', sh ? (sh.paused ? 'Paused' : `${sh.on}/${sh.total}`) : 'On', sh?.paused ? 'PC sees nothing now' : 'Shared with the PC'));
        cards.push(updHot()
          ? card('upd', '#6d5dfc', 'upd', U.status === 'downloaded' ? 'Ready' : 'Update', U.status === 'downloaded' ? 'Tap to install' : `Version ${esc(U.latest)} is out`, 'hot')
          : card('upd', '#64748b', 'check', esc(U.current ? `v${U.current}` : 'App'), 'Up to date'));
      } else {
        cards.push(card('chat', '#e0663a', 'chat', 'Chat', 'Notes and links with the PC'));
        cards.push(card('set', '#64748b', 'gear', 'Settings', 'Look, language, privacy'));
      }
      box.innerHTML = cards.join('');
      document.getElementById('setBadge')?.classList.toggle('hidden', !(APP && updHot()));
      box.querySelectorAll('[data-dash]').forEach((b) => b.addEventListener('click', () => {
        const d = b.dataset.dash;
        if (d === 'xfer') { showTab('activity'); ctx.xf?.show('now'); }
        else if (d === 'recv') { showTab('activity'); ctx.xf?.show('recv'); }
        else if (d === 'share') { showTab('privacy'); go('privacy'); }
        else if (d === 'upd') { showTab('privacy'); go('updates'); }
        else if (d === 'chat') showTab('chat');
        else if (d === 'set') { showTab('privacy'); go('main'); }
      }));
    }

    // "What's new", once after an update. fresh: the first time on this phone.
    const news = async (fresh = false) => { if (!APP) return false; await appVersion(); return !!window.DWNews?.auto({ version: U.current, fresh }); };

    // Startup: version for the cards, and an update check twice a day (if allowed).
    if (APP) {
      appVersion().then(() => {
        if (U.latest && !newer(U.latest, U.current)) U.available = false; // already updated
        dash(); paint();
        // With a PC: after its page has settled, and never on top of something shared into the app.
        if (!OFF) setTimeout(() => { if (!APP.pendingShare && !document.getElementById('share-card') && !window.DWViewer?.isOpen() && !document.getElementById('app')?.classList.contains('hidden')) news(); }, 1800);
        if (auto() && (!U.at || Date.now() - U.at > CHECK_EVERY)) setTimeout(() => checkUpdate(false), 4000);
      });
    }
    dash();
    return { render: (p) => render(p || 'main'), back, dash, checkUpdate, news, state: U };
  };
})();
