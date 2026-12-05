// Transfers on the phone page (Android app, phone / iPhone browser, TV):
//   - sending: files go in pieces with each piece's SHA-256, so a transfer can be paused, survives a
//     dropped Wi-Fi (it asks the PC how much arrived and carries on) and every byte is checked;
//   - the Transfers tab: what is moving now (per-file progress, speed, time left, pause / resume /
//     cancel / retry) and a "Received" gallery that opens files in the built-in viewer (viewer.js);
//   - iPhone: Safari saves downloads to Files › Downloads without saying so. Saving goes through the
//     share sheet where the browser allows it (Save to Photos / Files), else a clear guide, and
//     several files come as one ZIP.
// Created by the page script: window.DWTransfers(ctx) -> { upload, offer, offerReady, offerClosed, hold, closed, show }
(function () {
  'use strict';
  const CHUNK = 4 * 1024 * 1024;
  const GIVE_UP_MS = 10 * 60 * 1000; // keep retrying a lost connection this long
  const RECV_KEY = 'dw_received';
  const HIST_KEY = 'dw_xfer_hist';
  // (dw_force_ios: lets a desktop browser show the iPhone flow, for screenshots and testing)
  const IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) || (() => { try { return localStorage.getItem('dw_force_ios') === '1'; } catch { return false; } })();

  const ICON = {
    up: '<path d="M12 19V5M5 12l7-7 7 7"/>',
    down: '<path d="M12 5v14M5 12l7 7 7-7"/>',
    pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
    play: '<path d="M7 4v16l13-8z"/>',
    x: '<path d="M18 6 6 18M6 6l12 12"/>',
    retry: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    check: '<path d="M5 12l5 5 9-10"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    chev: '<path d="m6 9 6 6 6-6"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    video: '<rect x="2" y="5" width="15" height="14" rx="2"/><path d="m22 8-5 4 5 4z"/>',
    audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
    pdf: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    text: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    save: '<path d="M12 4v12M7 11l5 5 5-5M5 20h14"/>',
    share: '<path d="M12 3v13M7 8l5-5 5 5"/><path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.01"/>',
    zip: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M10 7h1M10 10h1M10 13h1M10 16h1v2h-1z"/>',
  };
  const svg = (n, cls = '') => `<svg class="i ${cls}" viewBox="0 0 24 24">${ICON[n]}</svg>`;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (b) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; while (b >= 1024 && i < u.length - 1) { b /= 1024; i++; } return `${b.toFixed(b < 10 && i ? 1 : 0)} ${u[i]}`; };
  const eta = (s) => (s == null || !isFinite(s) ? '' : s < 60 ? `${Math.max(1, Math.round(s))} s left` : s < 3600 ? `${Math.round(s / 60)} min left` : `${(s / 3600).toFixed(1)} h left`);
  const base = (n) => String(n).split('/').pop();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || '') || d; } catch { return d; } };
  const keep = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  const kindOf = (name, type) => (window.DWViewer ? window.DWViewer.kindOf(name, type) : /^image\//.test(type) ? 'image' : /^video\//.test(type) ? 'video' : /^audio\//.test(type) ? 'audio' : 'other');
  const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  const canHash = !!(window.crypto && crypto.subtle && window.isSecureContext);

  const CSS = `
  .xf-stats { display:grid; grid-template-columns:repeat(3,1fr); gap:8px; margin:0 2px 12px; }
  .xf-stat { padding:12px 12px 11px; border-radius:18px; background:var(--raised); border:1px solid var(--line); min-width:0; }
  .xf-stat .t { display:flex; align-items:center; gap:6px; font-size:11.5px; font-weight:700; color:var(--faint); letter-spacing:.02em; }
  .xf-stat .t i { width:22px; height:22px; border-radius:7px; display:grid; place-items:center; color:var(--tone); background:color-mix(in oklab, var(--tone) 15%, transparent); }
  .xf-stat .t i svg { width:13px; height:13px; }
  .xf-stat b { display:block; margin-top:7px; font-size:21px; font-weight:780; letter-spacing:-.02em; font-variant-numeric:tabular-nums; }
  .xf-seg { display:flex; gap:4px; padding:4px; border-radius:14px; background:var(--line); margin:4px 2px 14px; }
  .xf-seg button { flex:1; height:36px; border-radius:11px; font-weight:650; font-size:13.5px; color:var(--muted); display:inline-flex; align-items:center; justify-content:center; gap:6px; }
  .xf-seg button.on { background:var(--raised); color:var(--fg); box-shadow:0 1px 3px rgba(0,0,0,.12); }
  .xf-seg b { min-width:18px; height:18px; padding:0 5px; border-radius:9px; background:var(--accent); color:#fff; font-size:11px; display:inline-grid; place-items:center; }
  .xf-card { position:relative; padding:14px; border-radius:20px; background:var(--raised); border:1px solid var(--line); overflow:hidden; animation:dwRise .35s var(--ease, ease) both; }
  .xf-card + .xf-card { margin-top:10px; }
  .xf-head { display:flex; align-items:center; gap:12px; }
  .xf-ico { position:relative; width:44px; height:44px; flex:none; border-radius:14px; display:grid; place-items:center; color:#fff; background:linear-gradient(140deg,var(--accent),var(--accent2)); }
  .xf-ico.in { background:linear-gradient(140deg,var(--accent2),var(--good)); }
  .xf-ico svg { width:20px; height:20px; }
  .xf-main { flex:1; min-width:0; }
  .xf-title { font-weight:650; font-size:14.5px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .xf-sub { font-size:12.5px; color:var(--faint); margin-top:2px; display:flex; gap:6px; flex-wrap:wrap; font-variant-numeric:tabular-nums; }
  .xf-sub .warn { color:#d98a00; } .xf-sub .ok { color:var(--good); } .xf-sub .bad { color:var(--bad); }
  .xf-acts { display:flex; gap:6px; flex:none; }
  .xf-btn { width:38px; height:38px; border-radius:12px; display:grid; place-items:center; color:var(--muted); background:var(--line); transition:transform .12s, background .15s; }
  .xf-btn:active { transform:scale(.92); }
  .xf-btn svg { width:17px; height:17px; }
  .xf-btn.pri { color:#fff; background:linear-gradient(120deg,var(--accent),var(--accent2)); }
  .xf-bar { position:relative; height:7px; border-radius:7px; background:var(--line); overflow:hidden; margin-top:12px; }
  .xf-bar > i { position:absolute; inset:0 auto 0 0; width:0; border-radius:7px; background:linear-gradient(90deg,var(--accent),var(--accent2)); transition:width .25s linear; }
  .xf-card.paused .xf-bar > i { background:repeating-linear-gradient(-45deg,var(--faint) 0 6px,color-mix(in oklab,var(--faint) 60%,transparent) 6px 12px); }
  .xf-card.live:not(.paused) .xf-bar > i::after { content:""; position:absolute; inset:0; background:linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent); animation:xfShine 1.4s linear infinite; }
  @keyframes xfShine { from { transform:translateX(-100%); } to { transform:translateX(100%); } }
  .xf-more { margin-top:10px; display:flex; align-items:center; gap:4px; font-size:12.5px; font-weight:600; color:var(--muted); }
  .xf-more svg { width:15px; height:15px; transition:transform .2s; }
  .xf-card.open .xf-more svg { transform:rotate(180deg); }
  .xf-files { display:none; margin-top:8px; border-top:1px solid var(--line); padding-top:6px; }
  .xf-card.open .xf-files { display:block; }
  .xf-f { display:flex; align-items:center; gap:10px; padding:7px 2px; font-size:13px; }
  .xf-f .n { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .xf-f .s { color:var(--faint); font-size:12px; font-variant-numeric:tabular-nums; }
  .xf-f .m { width:54px; height:4px; border-radius:4px; background:var(--line); overflow:hidden; flex:none; }
  .xf-f .m i { display:block; height:100%; background:var(--accent); }
  .xf-f svg { width:15px; height:15px; color:var(--good); }
  .xf-empty { display:flex; flex-direction:column; align-items:center; gap:6px; text-align:center; padding:42px 20px; color:var(--faint); font-size:13.5px; }
  .xf-empty svg { width:34px; height:34px; color:var(--line2); }
  .xf-empty b { color:var(--fg); font-size:15px; }
  .xf-h { font-size:11.5px; font-weight:760; letter-spacing:.1em; text-transform:uppercase; color:var(--faint); margin:22px 6px 10px; display:flex; align-items:center; justify-content:space-between; }
  .xf-h button { text-transform:none; letter-spacing:0; font-size:12.5px; font-weight:600; color:var(--accent); }
  .xf-chips { display:flex; gap:8px; overflow-x:auto; padding:2px 2px 8px; scrollbar-width:none; }
  .xf-chips button { flex:none; height:34px; padding:0 14px; border-radius:999px; border:1px solid var(--line); background:var(--raised); font-size:13px; font-weight:600; color:var(--muted); }
  .xf-chips button.on { color:#fff; border-color:transparent; background:linear-gradient(120deg,var(--accent),var(--accent2)); }
  .xf-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(104px,1fr)); gap:10px; }
  .xf-tile { position:relative; aspect-ratio:1; border-radius:16px; overflow:hidden; background:var(--raised); border:1px solid var(--line); text-align:left; padding:0; animation:dwRise .35s var(--ease, ease) both; }
  .xf-tile img, .xf-tile video { position:absolute; inset:0; width:100%; height:100%; object-fit:cover; display:block; pointer-events:none; }
  .xf-tile .k { position:absolute; inset:0; display:grid; place-items:center; color:var(--muted); }
  .xf-tile .k svg { width:30px; height:30px; }
  .xf-tile .cap { position:absolute; left:0; right:0; bottom:0; padding:18px 8px 6px; font-size:11.5px; font-weight:600; color:#fff; background:linear-gradient(transparent,rgba(0,0,0,.66)); overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  .xf-tile.doc .cap { color:var(--fg); background:none; }
  .xf-tile .badge-v { position:absolute; top:6px; right:6px; width:24px; height:24px; border-radius:50%; background:rgba(0,0,0,.5); color:#fff; display:grid; place-items:center; }
  .xf-tile .badge-v svg { width:12px; height:12px; fill:#fff; stroke:none; }
  .xf-tile.gone { opacity:.45; }
  .xf-guide { margin:0 0 12px; padding:14px; border-radius:18px; background:color-mix(in oklab,var(--accent) 10%,var(--raised)); border:1px solid color-mix(in oklab,var(--accent) 30%,var(--line)); font-size:13.5px; line-height:1.45; }
  .xf-guide > b { display:flex; align-items:center; gap:8px; font-size:14.5px; margin-bottom:6px; }
  .xf-guide ol { margin:6px 0 0; padding-left:20px; }
  .xf-guide li { margin:3px 0; }
  .xf-guide .row2 { display:flex; gap:8px; margin-top:10px; }
  .xf-sheet { position:fixed; inset:0; z-index:70; display:flex; align-items:flex-end; justify-content:center; background:rgba(5,6,12,.5); backdrop-filter:blur(4px); -webkit-backdrop-filter:blur(4px); animation:xfFade .18s ease both; }
  .xf-sheet > div { width:min(560px,100%); background:var(--raised); border-radius:24px 24px 0 0; padding:18px 18px calc(18px + env(safe-area-inset-bottom)); box-shadow:0 -20px 60px rgba(0,0,0,.3); animation:xfUp .26s cubic-bezier(.2,.8,.2,1) both; }
  .xf-sheet h3 { margin:2px 0 4px; font-size:18px; }
  .xf-steps { display:flex; flex-direction:column; gap:10px; margin:14px 0; }
  .xf-step { display:flex; gap:12px; align-items:flex-start; font-size:14px; line-height:1.4; }
  .xf-step i { flex:none; width:26px; height:26px; border-radius:50%; display:grid; place-items:center; font-style:normal; font-weight:700; font-size:13px; color:#fff; background:linear-gradient(140deg,var(--accent),var(--accent2)); }
  @keyframes xfFade { from { opacity:0 } } @keyframes xfUp { from { transform:translateY(30px); opacity:0 } }
  `;

  window.DWTransfers = function (ctx) {
    const { api, BASE, APP, withKey, toast, myId } = ctx;
    const $ = (s, r = document) => r.querySelector(s);
    const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
    const style = el('style', null, CSS); document.head.appendChild(style);

    const jobs = []; // live and recent (this page) jobs, newest first
    let hist = load(HIST_KEY, []); // finished jobs from earlier visits (summary only)
    let received = load(RECV_KEY, []); // [{ key, sid, i, name, size, type, url, from, at, sha }]
    let view = 'now', filter = 'all';
    const root = ctx.mount;
    root.innerHTML = `
      <div class="xf-stats" data-stats></div>
      <div class="xf-seg" role="tablist"><button data-v="now" class="on">Now<b class="hidden" data-n></b></button><button data-v="recv">Received</button></div>
      <div data-pane="now"><div data-live></div><div data-hist></div></div>
      <div data-pane="recv" class="hidden">${IOS ? '<div data-guide></div>' : ''}<div class="xf-chips" data-chips></div><div data-saved></div><div class="xf-grid" data-grid></div><div data-recv-empty></div></div>`;
    root.querySelectorAll('.xf-seg button').forEach((b) => b.addEventListener('click', () => show(b.dataset.v)));
    setTimeout(() => { paintStats(); if (view === 'now') renderNow(); }, 0);

    function show(v) {
      view = v;
      root.querySelectorAll('.xf-seg button').forEach((b) => b.classList.toggle('on', b.dataset.v === v));
      root.querySelectorAll('[data-pane]').forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== v));
      if (v === 'recv') renderReceived(); else renderNow();
    }

    // ---------- sending ----------
    // files: File[] ; to: { id, name, pc } ; purpose: '' | 'print' | 'scan'
    async function upload(files, to, purpose = '') {
      const job = {
        id: '', dir: 'out', to, purpose, files, names: files.map((f) => f.webkitRelativePath || f.name),
        sizes: files.map((f) => f.size), total: files.reduce((a, f) => a + f.size, 0), have: files.map(() => 0),
        state: 'starting', error: '', verified: false, hashed: canHash, at: Date.now(), xhr: null, waiters: [],
        speed: { t: Date.now(), b: 0, bps: 0 },
      };
      jobs.unshift(job);
      badge(); renderNow();
      return run(job);
    }

    async function run(job) {
      const { to, purpose } = job;
      try {
        if (!job.id) {
          job.state = to.pc && !purpose ? 'asking' : 'starting'; paint(job);
          const r = await api('/api/batch', { method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ from: myId, to: to.id, purpose, chunked: true, files: job.names.map((name, i) => ({ name, size: job.sizes[i] })) }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) { job.state = r.status === 403 ? 'declined' : 'failed'; job.error = j.error || 'Could not start the transfer'; return end(job, false); }
          job.id = j.id; job.chunked = !!j.chunked;
        }
        job.state = 'active'; job.since = Date.now(); job.speed = { t: Date.now(), b: done(job), bps: 0 }; paint(job);
        if (job.chunked) await sendChunks(job); else await sendWhole(job);
        if (job.state === 'cancelled') return end(job, true);
        job.state = 'done'; job.have = job.sizes.slice();
        return end(job, true);
      } catch (e) {
        if (job.state === 'cancelled') return end(job, true);
        job.state = 'failed'; job.error = e.message || 'Transfer failed';
        return end(job, false);
      }
    }

    function end(job, ok) {
      job.xhr = null; job.finished = Date.now();
      paint(job); badge();
      hist = [{ dir: job.dir, title: title(job), to: job.to.name, total: job.total, state: job.state, verified: job.verified, at: job.finished }, ...hist].slice(0, 40);
      keep(HIST_KEY, hist);
      paintStats();
      if (job.state === 'done' && job.dir === 'in') { toast(`Saved to Download/DropWave${job.verified ? ' · verified' : ''}`); if (view === 'recv') renderReceived(); }
      else if (job.state === 'done') toast(job.purpose === 'print' ? `Open on ${job.to.name}: press Print there` : `Sent to ${job.to.name}${job.verified ? ' · verified' : ''}`);
      else if (job.state === 'failed' || job.state === 'declined') toast(job.error);
      return ok;
    }

    const done = (job) => job.have.reduce((a, b) => a + b, 0);
    const wait = (job) => new Promise((r) => job.waiters.push(r));
    const wake = (job) => { const w = job.waiters.splice(0); w.forEach((f) => f()); };

    async function sendChunks(job) {
      for (let i = 0; i < job.files.length; i++) {
        const f = job.files[i];
        let lostAt = 0, tries = 0;
        while (job.have[i] < f.size || (f.size === 0 && !job.fileDone?.[i])) {
          if (job.state === 'cancelled') return;
          if (job.state === 'paused' || job.state === 'held') { await wait(job); continue; }
          const off = job.have[i];
          const blob = f.slice(off, Math.min(f.size, off + CHUNK));
          let body = blob, sum = '';
          if (canHash) { body = await blob.arrayBuffer(); sum = hex(await crypto.subtle.digest('SHA-256', body)); }
          let r;
          try {
            r = await xhr(job, `/api/upload?batch=${job.id}&i=${i}&offset=${off}`, body, sum, (n) => { job.cur = n; tick(job); });
          } catch (e) {
            if (['cancelled', 'paused', 'held'].includes(job.state)) { job.cur = 0; continue; }
            // Lost the connection: keep trying, then ask the PC how much it has.
            lostAt = lostAt || Date.now();
            if (Date.now() - lostAt > GIVE_UP_MS) throw new Error('The connection did not come back');
            job.state = 'reconnecting'; job.cur = 0; paint(job);
            await sleep(Math.min(8000, 1000 * 2 ** Math.min(tries++, 3)));
            const s = await api(`/api/upload-status?batch=${job.id}`).then((x) => (x.ok ? x.json() : x.status === 404 ? { gone: true } : null)).catch(() => null);
            if (s?.gone) throw new Error('The PC stopped waiting for this transfer');
            if (s?.have) { job.have = s.have.map((h, k) => Math.min(h, job.sizes[k])); if (s.held) { job.state = 'held'; paint(job); } else job.state = 'active'; }
            continue;
          }
          job.cur = 0; lostAt = 0; tries = 0;
          if (job.state === 'reconnecting') { job.state = 'active'; paint(job); }
          const j = r.json;
          if (r.status === 200) {
            job.have[i] = Math.min(f.size, j.have ?? off + (blob.size || 0));
            if (j.done) { (job.fileDone = job.fileDone || [])[i] = true; job.sums = job.sums || []; job.sums[i] = j.sha256; }
          } else if (r.status === 409 && typeof j.have === 'number') {
            job.have[i] = j.have; // checksum mismatch or we were behind: continue from the PC's count
          } else if (r.status === 423) {
            if (job.state !== 'paused') { job.state = 'held'; paint(job); }
          } else if (r.status === 410 || r.status === 404) {
            throw new Error(j.error || 'The PC stopped this transfer');
          } else throw new Error(j.error || `The PC answered ${r.status}`);
          tick(job);
        }
      }
      job.verified = canHash && job.sizes.every((s, k) => job.fileDone?.[k]);
    }

    // Older PCs (and print / scan): one request per file, no resume.
    async function sendWhole(job) {
      for (let i = 0; i < job.files.length; i++) {
        if (job.state === 'cancelled') return;
        const r = await xhr(job, `/api/upload?batch=${job.id}&i=${i}`, job.files[i], '', (n) => { job.cur = n; tick(job); });
        job.cur = 0;
        if (r.status !== 200) throw new Error(r.json.error || 'Upload failed');
        job.have[i] = job.sizes[i];
      }
    }

    function xhr(job, path, body, sum, onProgress) {
      return new Promise((resolve, reject) => {
        const x = new XMLHttpRequest();
        job.xhr = x;
        x.open('POST', BASE + path);
        if (APP) x.setRequestHeader('X-DropWave-Key', APP.key);
        if (sum) x.setRequestHeader('X-DW-SHA256', sum);
        x.upload.onprogress = (e) => onProgress(e.loaded);
        x.onload = () => { job.xhr = null; let json = {}; try { json = JSON.parse(x.responseText || '{}'); } catch {} resolve({ status: x.status, json }); };
        x.onerror = () => { job.xhr = null; reject(new Error('Connection lost')); };
        x.onabort = () => { job.xhr = null; reject(new Error('Stopped')); };
        x.send(body);
      });
    }

    function tick(job) {
      const now = Date.now(), d = done(job) + (job.cur || 0), s = job.speed;
      if (now - s.t >= 700) { const inst = ((d - s.b) * 1000) / (now - s.t); s.bps = s.bps ? s.bps * 0.6 + inst * 0.4 : inst; s.t = now; s.b = d; }
      paint(job);
    }

    // ---------- controls ----------
    async function pause(job) {
      if (!['active', 'reconnecting', 'held'].includes(job.state) || !job.chunked) return;
      job.state = 'paused';
      try { job.xhr?.abort(); } catch {}
      paint(job);
      api('/api/upload-hold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id, from: myId, held: true }) }).catch(() => {});
    }
    async function resume(job) {
      if (job.state !== 'paused') return;
      const r = await api('/api/upload-hold', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id, from: myId, held: false }) }).catch(() => null);
      const j = r ? await r.json().catch(() => ({})) : {};
      job.state = j.held ? 'held' : 'active';
      job.speed = { t: Date.now(), b: done(job), bps: 0 };
      paint(job); wake(job);
    }
    function cancel(job) {
      if (!live(job)) return;
      if (job.native) { APP?.cancelDownload?.(job.native); return; } // the app reports "cancelled"
      job.state = 'cancelled';
      try { job.xhr?.abort(); } catch {}
      if (job.id) api('/api/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: job.id }) }).catch(() => {});
      wake(job); paint(job);
    }
    async function retry(job) {
      if (job.native) {
        if (!job.src) return;
        jobs.splice(jobs.indexOf(job), 1);
        save(job.src);
        return renderNow();
      }
      // Still known to the PC: carry on from where it stopped. Otherwise start again.
      if (job.chunked && job.id) {
        const s = await api(`/api/upload-status?batch=${job.id}`).then((x) => (x.ok ? x.json() : null)).catch(() => null);
        if (s?.have) { job.have = s.have.map((h, k) => Math.min(h, job.sizes[k])); job.state = 'active'; job.error = ''; paint(job); return run(job); }
      }
      Object.assign(job, { id: '', have: job.files.map(() => 0), fileDone: [], state: 'starting', error: '', at: Date.now() });
      paint(job); badge();
      return run(job);
    }

    // The PC paused / resumed / cancelled this phone's upload.
    function hold(d) {
      const job = jobs.find((j) => j.id === d.id);
      if (!job || !live(job)) return;
      if (d.held) { if (job.state !== 'paused') { job.state = 'held'; try { job.xhr?.abort(); } catch {} } }
      else if (job.state === 'held') { job.state = 'active'; job.speed = { t: Date.now(), b: done(job), bps: 0 }; wake(job); }
      paint(job);
    }
    function closed(d) {
      const job = jobs.find((j) => j.id === d.id);
      if (!job || !live(job)) return;
      job.state = 'cancelled'; job.error = 'Cancelled on the PC';
      try { job.xhr?.abort(); } catch {}
      wake(job); paint(job);
    }

    const live = (j) => ['starting', 'asking', 'active', 'paused', 'held', 'reconnecting'].includes(j.state);
    const title = (j) => (j.files.length === 1 ? base(j.names[0]) : `${j.files.length} ${j.purpose === 'scan' ? 'pages' : 'files'}`);

    // ---------- the "Now" list ----------
    function badge() {
      const n = jobs.filter(live).length;
      const b = root.querySelector('[data-n]');
      b.textContent = n; b.classList.toggle('hidden', !n);
      ctx.onCount?.(n);
      paintStats();
    }

    // Counts for the Transfers header and the Home dashboard (window event "dw-xfer").
    function stats() {
      const finished = [...hist, ...jobs.filter((j) => !live(j) && !hist.some((h) => h.at === j.finished))];
      return {
        active: jobs.filter(live).length,
        sent: finished.filter((x) => x.dir !== 'in' && x.state === 'done').length,
        saved: finished.filter((x) => x.dir === 'in' && x.state === 'done').length,
        verified: finished.filter((x) => x.state === 'done' && x.verified).length,
        received: received.length,
        lastIn: received[0] ? { name: received[0].name, at: received[0].at, from: received[0].from } : null,
      };
    }
    function paintStats() {
      const st = stats();
      const box = root.querySelector('[data-stats]');
      const cell = (tone, ic, label, n) => `<div class="xf-stat" style="--tone:${tone}"><div class="t"><i>${svg(ic)}</i>${label}</div><b>${n}</b></div>`;
      if (box) box.innerHTML = cell('#6d5dfc', 'up', 'Sent', st.sent) + cell('#0ea5e9', 'down', 'Received', st.received) + cell('#10b981', 'shield', 'Verified', st.verified);
      window.dispatchEvent(new CustomEvent('dw-xfer', { detail: st }));
    }

    function renderNow() {
      const box = root.querySelector('[data-live]');
      box.innerHTML = '';
      for (const j of jobs) { j.node = card(j); box.appendChild(j.node); paint(j); }
      const h = root.querySelector('[data-hist]');
      const older = hist.filter((x) => !jobs.some((j) => j.finished === x.at));
      h.innerHTML = older.length ? `<div class="xf-h"><span>Earlier</span><button data-clear>Clear</button></div>` : '';
      for (const x of older.slice(0, 20)) {
        const ok = x.state === 'done';
        h.appendChild(el('div', 'xf-card', `<div class="xf-head"><div class="xf-ico ${x.dir === 'in' ? 'in' : ''}">${svg(x.dir === 'in' ? 'down' : 'up')}</div>
          <div class="xf-main"><div class="xf-title"></div><div class="xf-sub"><span class="${ok ? 'ok' : 'bad'}">${ok ? (x.dir === 'in' ? (x.verified ? 'Saved · verified' : 'Saved') : x.verified ? 'Sent · verified' : 'Sent') : x.state === 'cancelled' ? 'Cancelled' : x.state === 'declined' ? 'Declined' : 'Failed'}</span><span>·</span><span>${fmt(x.total)}</span><span>·</span><span data-to></span></div></div></div>`));
        h.lastChild.querySelector('.xf-title').textContent = x.title;
        h.lastChild.querySelector('[data-to]').textContent = new Date(x.at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
      }
      h.querySelector('[data-clear]')?.addEventListener('click', () => { hist = []; keep(HIST_KEY, hist); renderNow(); });
      if (!jobs.length && !older.length) {
        box.innerHTML = `<div class="xf-empty">${svg('up')}<b>Nothing moving right now</b><span>Files you send show up here with their speed and time left. Pause, resume or cancel any of them.</span></div>`;
      }
    }

    function card(j) {
      const c = el('div', 'xf-card');
      c.innerHTML = `<div class="xf-head"><div class="xf-ico">${svg('up')}</div>
        <div class="xf-main"><div class="xf-title"></div><div class="xf-sub" data-sub></div></div>
        <div class="xf-acts" data-acts></div></div>
        <div class="xf-bar"><i></i></div>
        ${j.files.length > 1 ? `<button class="xf-more" data-more>${svg('chev')}<span>Show files</span></button><div class="xf-files" data-files></div>` : ''}`;
      c.querySelector('.xf-title').textContent = title(j);
      c.querySelector('[data-more]')?.addEventListener('click', () => { c.classList.toggle('open'); c.querySelector('[data-more] span').textContent = c.classList.contains('open') ? 'Hide files' : 'Show files'; paint(j); });
      return c;
    }

    function paint(j) {
      const c = j.node;
      if (!c || !c.isConnected) { if (view === 'now' && root.querySelector('[data-live]') && !c) renderNow(); return; }
      const d = Math.min(j.total, done(j) + (j.cur || 0));
      const pct = j.total ? (d / j.total) * 100 : j.state === 'done' ? 100 : 0;
      c.classList.toggle('live', live(j));
      c.classList.toggle('paused', ['paused', 'held'].includes(j.state));
      c.querySelector('.xf-bar').classList.toggle('hidden', !live(j));
      c.querySelector('.xf-bar > i').style.width = `${j.state === 'asking' ? 100 : pct}%`;
      c.querySelector('.xf-bar > i').style.opacity = j.state === 'asking' || j.state === 'starting' ? '.25' : '1';
      const to = esc(j.to.name);
      const left = j.speed.bps > 0 ? (j.total - d) / j.speed.bps : null;
      const sub = {
        starting: `<span>to ${to}</span><span>·</span><span>${fmt(j.total)}</span>`,
        asking: `<span class="warn">Waiting for ${to} to accept…</span>`,
        active: `<span>${fmt(d)} of ${fmt(j.total)}</span><span>·</span><span>${j.speed.bps ? `${fmt(j.speed.bps)}/s` : '…'}</span>${left != null ? `<span>·</span><span>${eta(left)}</span>` : ''}`,
        paused: `<span class="warn">Paused</span><span>·</span><span>${Math.floor(pct)}% sent</span>`,
        held: `<span class="warn">Paused on ${to}</span><span>·</span><span>${Math.floor(pct)}% sent</span>`,
        reconnecting: `<span class="warn">Connection lost — reconnecting…</span><span>·</span><span>${Math.floor(pct)}% safe</span>`,
        done: j.dir === 'in' ? `<span class="ok">${j.verified ? 'Saved · verified' : 'Saved'}</span><span>·</span><span>${fmt(j.total)}</span><span>·</span><span>Download/DropWave</span>`
          : `<span class="ok">${j.verified ? 'Sent · verified' : 'Sent'}</span><span>·</span><span>${fmt(j.total)}</span><span>·</span><span>to ${to}</span>`,
        cancelled: `<span>${esc(j.error || 'Cancelled')}</span>`,
        declined: `<span class="bad">${esc(j.error || 'Declined')}</span>`,
        failed: `<span class="bad">${esc(j.error || 'Failed')}</span>`,
      }[j.state] || '';
      const subEl = c.querySelector('[data-sub]');
      if (subEl.innerHTML !== sub) subEl.innerHTML = sub;
      const acts = live(j)
        ? (j.chunked && j.state !== 'asking' && j.state !== 'starting' ? (j.state === 'paused' ? [['resume', 'play', 'Resume', 'pri']] : j.state === 'held' ? [] : [['pause', 'pause', 'Pause', '']]) : []).concat([['cancel', 'x', 'Cancel', '']])
        : j.state === 'failed' ? [['retry', 'retry', 'Try again', 'pri']]
          : j.state === 'done' && j.verified ? [['ok', 'shield', 'Every piece was checked (SHA-256)', '']] : [];
      const key = acts.map((a) => a[0]).join();
      const box = c.querySelector('[data-acts]');
      if (box.dataset.k !== key) {
        box.dataset.k = key;
        box.innerHTML = acts.map(([a, ic, label, cls]) => `<button class="xf-btn ${cls}" data-a="${a}" title="${label}" aria-label="${label}">${svg(ic)}</button>`).join('');
        box.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', () => ({ pause, resume, cancel, retry }[b.dataset.a]?.(j))));
        const ok = box.querySelector('[data-a="ok"]'); if (ok) ok.style.color = 'var(--good)';
      }
      c.querySelector('.xf-ico').innerHTML = svg(j.state === 'done' ? 'check' : j.dir === 'in' ? 'down' : 'up');
      c.querySelector('.xf-ico').classList.toggle('in', j.dir === 'in');
      if (c.classList.contains('open')) {
        const list = c.querySelector('[data-files]');
        list.innerHTML = j.names.map((n, k) => {
          const h = Math.min(j.sizes[k], j.have[k] + (k === j.files.findIndex((_, q) => j.have[q] < j.sizes[q]) ? (j.cur || 0) : 0));
          const full = h >= j.sizes[k] && (j.state === 'done' || j.fileDone?.[k] || !j.chunked);
          return `<div class="xf-f"><span class="n">${esc(base(n))}</span><span class="s">${fmt(j.sizes[k])}</span>${full ? svg('check') : `<span class="m"><i style="width:${j.sizes[k] ? (h / j.sizes[k]) * 100 : 0}%"></i></span>`}</div>`;
        }).join('');
      }
    }

    // ---------- the Android app's own downloads (progress, resume and the SHA-256 check run natively) ----------
    const dl = new Map(); // native download id -> job
    const DL_STATE = { active: 'active', reconnecting: 'reconnecting', done: 'done', failed: 'failed', cancelled: 'cancelled' };
    if (APP) window.dwDownload = (e) => {
      if (!e || e.id == null) return;
      let j = dl.get(e.id);
      if (!j) {
        j = { id: '', native: e.id, dir: 'in', to: { name: 'PC' }, purpose: '', files: [{}], names: [e.name || 'file'], sizes: [e.total || 0], have: [0], total: e.total || 0,
          state: 'active', error: '', verified: false, at: Date.now(), waiters: [], speed: { t: Date.now(), b: 0, bps: 0 } };
        dl.set(e.id, j); jobs.unshift(j); badge();
        if (view === 'now') renderNow();
      }
      if (!live(j)) return;
      if (e.total > 0) { j.total = e.total; j.sizes = [e.total]; }
      j.have = [Math.max(0, e.done || 0)];
      if (e.bps != null) j.speed.bps = e.bps;
      j.state = DL_STATE[e.state] || j.state;
      if (j.state === 'done') { j.verified = !!e.verified; j.have = j.sizes.slice(); return end(j, true); }
      if (j.state === 'failed' || j.state === 'cancelled') { j.error = e.error || ''; if (j.state === 'cancelled') j.error = 'Cancelled'; return end(j, false); }
      paint(j);
    };

    // ---------- receiving ----------
    function offer(o) {
      const at = Date.now();
      const fresh = [];
      for (let i = 0; i < o.files.length; i++) {
        const f = o.files[i];
        const key = `${o.id}:${i}`;
        if (received.some((r) => r.key === key)) continue;
        fresh.push({ key, sid: o.id, i, name: base(f.name), size: f.size, type: f.type, url: f.url, from: o.from.name, at });
      }
      received = [...fresh, ...received].slice(0, 300);
      keep(RECV_KEY, received);
      paintStats();
      if (o.ready) offerReady(o.ready);
      if (view === 'recv') renderReceived();
    }
    function offerReady(d) {
      let n = 0;
      received.forEach((r) => { if (r.sid === d.id && d.sha256?.[r.i]) { r.sha = d.sha256[r.i]; n++; } });
      if (n) keep(RECV_KEY, received);
      zips.set(d.id, d.zip || '');
      ctx.onReady?.(d);
    }
    const zips = new Map();
    function offerClosed(id) {
      received.forEach((r) => { if (r.sid === id && !r.saved) r.gone = true; });
      keep(RECV_KEY, received);
      if (view === 'recv') renderReceived();
    }

    const KINDS = [['all', 'All'], ['image', 'Photos'], ['video', 'Videos'], ['audio', 'Music'], ['doc', 'Documents'], ['other', 'Other']];
    const groupOf = (r) => { const k = kindOf(r.name, r.type); return k === 'pdf' || k === 'text' ? 'doc' : k; };

    async function renderReceived() {
      const pane = root.querySelector('[data-pane="recv"]');
      const guide = pane.querySelector('[data-guide]');
      if (guide && !guide.dataset.done) { guide.dataset.done = '1'; guide.appendChild(iosGuideCard()); }
      // Files the app already saved on this phone (Download/DropWave), when the app can list them.
      const savedBox = pane.querySelector('[data-saved]');
      let saved = [];
      if (APP?.listSaved) { try { saved = (await APP.listSaved()) || []; } catch { saved = []; } }
      const here = new Set(saved.map((s) => s.name));
      const all = [...received.filter((r) => !(r.saved && here.has(r.name))).map((r) => Object.assign(r, { src: 'pc' })), ...saved.map((s) => ({ key: 's:' + s.uri, name: s.name, size: s.size, type: s.type, url: s.url, at: s.at, from: '', saved: true, src: 'phone', uri: s.uri }))];
      const chips = pane.querySelector('[data-chips]');
      chips.innerHTML = KINDS.filter(([k]) => k === 'all' || all.some((r) => groupOf(r) === k)).map(([k, l]) => `<button data-k="${k}" class="${filter === k ? 'on' : ''}">${l}</button>`).join('');
      chips.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { filter = b.dataset.k; renderReceived(); }));
      savedBox.innerHTML = '';
      const list = all.filter((r) => filter === 'all' || groupOf(r) === filter);
      const grid = pane.querySelector('[data-grid]');
      grid.innerHTML = '';
      list.forEach((r, n) => {
        const k = kindOf(r.name, r.type);
        const t = el('button', `xf-tile ${k === 'image' ? '' : 'doc'} ${r.gone ? 'gone' : ''}`);
        t.style.animationDelay = `${Math.min(n, 12) * 25}ms`;
        t.innerHTML = k === 'image' && !r.gone ? `<img loading="lazy" alt="">` : `<span class="k">${svg(k === 'pdf' ? 'pdf' : k === 'text' ? 'text' : ['image', 'video', 'audio'].includes(k) ? k : 'file')}</span>`;
        if (k === 'image' && !r.gone) t.querySelector('img').src = r.src === 'phone' ? r.url : withKey(r.url + '?thumb');
        if (k === 'video') {
          // First frame as the picture (?thumb: looking doesn't count as receiving it).
          if (!r.gone) { const v = el('video'); v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = (r.src === 'phone' ? r.url : withKey(r.url + '?thumb')) + '#t=0.5'; v.addEventListener('loadeddata', () => { t.querySelector('.k')?.remove(); t.classList.remove('doc'); }); t.prepend(v); }
          t.insertAdjacentHTML('beforeend', `<span class="badge-v">${svg('play')}</span>`);
        }
        t.insertAdjacentHTML('beforeend', '<span class="cap"></span>');
        t.querySelector('.cap').textContent = r.name;
        t.title = `${r.name} · ${fmt(r.size)}${r.from ? ` · from ${r.from}` : ''}`;
        t.addEventListener('click', () => openItem(list, n));
        grid.appendChild(t);
      });
      pane.querySelector('[data-recv-empty]').innerHTML = list.length ? '' : `<div class="xf-empty">${svg('down')}<b>No received files yet</b><span>Photos, videos, music and documents sent to this ${IOS ? 'iPhone' : 'device'} show up here. Tap one to open it.</span></div>`;
    }

    const srcOf = (r) => (r.src === 'phone' ? r.url : withKey(r.url + '?view'));
    function openItem(list, n) {
      const r = list[n];
      if (r.gone) { toast('This file is no longer on the PC. Ask for it again.'); return; }
      const viewable = list.filter((x) => !x.gone);
      const items = viewable.map((x) => ({ name: x.name, url: srcOf(x), type: x.type, size: x.size, _r: x }));
      const idx = viewable.indexOf(r);
      if (!window.DWViewer) { save(r); return; }
      window.DWViewer.open(items, idx, {
        saveLabel: r.src === 'phone' ? 'Open with…' : IOS ? 'Save' : 'Download',
        onDownload: (it) => (it._r.src === 'phone' ? APP?.openSaved?.(it._r.uri) : save(it._r)),
        onShare: canShareFiles() || APP?.shareSaved ? (it) => (it._r.src === 'phone' ? APP.shareSaved(it._r.uri) : shareFile(it._r)) : undefined,
        note: IOS ? (it) => (it._r.src === 'phone' ? '' : kindOf(it.name, it.type) === 'image' ? 'To keep it in Photos: press and hold the picture, then tap “Save to Photos”.' : 'Tap Save. It goes to the Files app › Downloads.') : '',
      });
    }

    // ---------- saving (Android app, browsers, iPhone) ----------
    const canShareFiles = () => { try { return !!(navigator.canShare && navigator.canShare({ files: [new File([''], 'a.txt', { type: 'text/plain' })] })); } catch { return false; } };
    function save(r) {
      const url = withKey(r.url);
      if (APP) {
        Promise.resolve(APP.download(url, r.name, r.sha)).then((id) => { const j = dl.get(id); if (j) { j.src = r; j.to = { name: r.from || 'PC' }; } });
        r.saved = true; keep(RECV_KEY, received); return;
      }
      if (IOS && canShareFiles() && /^(image|video)\//.test(r.type)) return shareFile(r);
      const a = el('a'); a.href = url; a.download = r.name; a.rel = 'noopener';
      document.body.appendChild(a); a.click(); a.remove();
      r.saved = true; keep(RECV_KEY, received);
      if (IOS) iosSavedHint(r);
    }
    // Share sheet with the file itself (iPhone: "Save Image / Save Video / Save to Files"). Needs a fresh tap
    // after the download, so big files get a second button.
    async function shareFile(r) {
      const busy = sheet(`<h3>Getting it ready…</h3><div class="faint" style="font-size:13.5px">${esc(r.name)} · ${fmt(r.size)}</div><div class="xf-bar"><i style="width:30%"></i></div>`);
      try {
        const blob = await fetch(withKey(r.url + '?view')).then((x) => { if (!x.ok) throw new Error('This file is no longer on the PC'); return x.blob(); });
        const file = new File([blob], r.name, { type: r.type || blob.type });
        busy.close();
        const s = sheet(`<h3>Ready to save</h3><div class="faint" style="font-size:13.5px;margin-bottom:14px">Choose “Save Image”, “Save Video” or “Save to Files”.</div><button class="btn primary" style="width:100%" data-go>${svg('share')} Save or share</button>`);
        s.node.querySelector('[data-go]').addEventListener('click', async () => {
          try { await navigator.share({ files: [file], title: r.name }); r.saved = true; keep(RECV_KEY, received); } catch {}
          s.close();
        });
      } catch (e) { busy.close(); toast(e.message || 'Couldn’t get the file'); }
    }
    function iosSavedHint(r) {
      if (localStorage.getItem('dw_ios_hint')) { toast(`Saving “${r.name}” to Files › Downloads`); return; }
      localStorage.setItem('dw_ios_hint', '1');
      iosHowTo();
    }
    function iosHowTo() {
      const s = sheet(`<h3>Where your files go on iPhone</h3>
        <div class="xf-steps">
          <div class="xf-step"><i>1</i><div>Tap <b>Save</b>. If Safari asks, tap <b>Download</b>.</div></div>
          <div class="xf-step"><i>2</i><div>Open the <b>Files</b> app › <b>Browse</b> › <b>On My iPhone</b> › <b>Downloads</b>. You can also tap the ⬇ arrow in Safari’s address bar.</div></div>
          <div class="xf-step"><i>3</i><div>For a photo or video: open it in Files, tap <b>Share</b>, then <b>Save Image</b> or <b>Save Video</b> to put it in Photos.</div></div>
          <div class="xf-step"><i>4</i><div>Several files come as one <b>.zip</b>. Tap it in Files to unpack it.</div></div>
        </div>
        <button class="btn primary" style="width:100%" data-x>Got it</button>`);
      s.node.querySelector('[data-x]').addEventListener('click', s.close);
    }
    function iosGuideCard() {
      const g = el('div', 'xf-guide', `<b>${svg('help')}<span>Saving on iPhone</span></b><div>Files you save go to the <b>Files</b> app › <b>Downloads</b>. Photos: open one and press and hold it, then tap <b>Save to Photos</b>.</div><div class="row2"><button class="btn soft small" data-how>Show me how</button></div>`);
      g.querySelector('[data-how]').addEventListener('click', iosHowTo);
      return g;
    }
    function sheet(html) {
      const s = el('div', 'xf-sheet', `<div role="dialog" aria-modal="true">${html}</div>`);
      const close = () => s.remove();
      s.addEventListener('click', (e) => { if (e.target === s) close(); });
      document.body.appendChild(s);
      return { node: s, close };
    }
    // "Download all": the app saves each; iPhone gets one ZIP; other browsers get the files one by one.
    async function saveAll(o, rows) {
      if (IOS && !APP) {
        const z = zips.get(o.id);
        if (z) { const a = el('a'); a.href = withKey(z); a.download = ''; document.body.appendChild(a); a.click(); a.remove(); iosSavedHint({ name: 'the ZIP' }); return 'zip'; }
        if (z === undefined && o.files.length > 1) { toast('Getting the ZIP ready… tap again in a moment'); return 'wait'; }
      }
      for (let i = 0; i < o.files.length; i++) {
        const r = received.find((x) => x.key === `${o.id}:${i}`) || { url: o.files[i].url, name: base(o.files[i].name), type: o.files[i].type };
        save(r);
        rows?.[i] && ctx.markDone?.(rows[i]);
        await sleep(APP ? 300 : 900);
      }
      return 'each';
    }

    return {
      upload, offer, offerReady, offerClosed, hold, closed, show, saveAll, save,
      saveOne: (o, i) => save(received.find((x) => x.key === `${o.id}:${i}`) || { url: o.files[i].url, name: base(o.files[i].name), type: o.files[i].type, sha: '' }),
      openOffer: (o, i) => { const list = received.filter((r) => r.sid === o.id); const n = list.findIndex((r) => r.i === i); if (n >= 0) openItem(list, n); },
      busy: () => jobs.some(live), stats, ios: IOS, zipFor: (id) => zips.get(id), howTo: iosHowTo,
    };
  };
})();
