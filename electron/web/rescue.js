// Storage rescue (Android app only): free up the phone without losing a photo.
//  1. Look: what fills this phone (big videos, chat media, screenshots, old photos), biggest first.
//  2. Copy: the chosen originals go to the PC over Wi-Fi (transfer.js: pause, reconnect, checksums).
//  3. Check: the PC reads each copy back from its disk; the phone compares it with the original.
//  4. Free: only items that passed can be deleted, and never without a yes: Android asks, or, where it
//     would not (the app has "All files access"), this page does (Rescue.kt: asks).
// Uses window.DW_PAGE = { api, myId, toast, pcName(), copyToPc(), cancelJob(), retryJob() }. Exposes window.DWRescue.open().
(function () {
  const DW = window.Capacitor?.Plugins?.DropWave || null;
  const P = () => window.DW_PAGE || {};
  const MAX = 300;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (b) => { const u = ['B', 'KB', 'MB', 'GB', 'TB']; let i = 0; b = Math.max(0, b); while (b >= 1000 && i < 4) { b /= 1000; i++; } return `${b.toFixed(b < 10 && i > 1 ? 1 : 0)} ${u[i]}`; };
  const len = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    back: '<path d="m15 18-6-6 6-6"/>', right: '<path d="m9 6 6 6-6 6"/>', ok: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
    videos: '<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    chats: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
    screens: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M10 18h4"/>',
    old: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/>',
    warn: '<path d="M12 9v4M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.700 3.900a2 2 0 0 0-3.400 0Z"/>',
  };
  const G = {
    videos: ['Big videos', 'Over 10 MB each', '#6d5dfc'], chats: ['WhatsApp and Telegram', 'Photos and videos from chats', '#0ea37a'],
    screens: ['Screenshots and recordings', 'Often not needed any more', '#d4930b'], old: ['Older photos', 'More than a year old', '#0ea5e9'],
  };

  const css = document.createElement('style');
  css.textContent = `
  .dwr { position:fixed; inset:0; z-index:90; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2); font-family:inherit; font-size:15px; line-height:1.45; -webkit-tap-highlight-color:transparent; animation:dwrIn .22s cubic-bezier(.2,.8,.2,1); }
  @keyframes dwrIn { from { opacity:0; transform:translateY(14px); } }
  @media (prefers-reduced-motion:reduce) { .dwr, .dwr * { animation:none !important; transition:none !important; } }
  .dwr * { box-sizing:border-box; } .dwr svg { width:22px; height:22px; flex:0 0 auto; }
  .dwr button { font:inherit; color:inherit; cursor:pointer; border:0; background:none; }
  .dwr button:focus-visible { outline:3px solid var(--accent,#6d5dfc); outline-offset:2px; }
  .dwr-hd { display:flex; align-items:center; gap:10px; padding:calc(10px + env(safe-area-inset-top)) 12px 6px; }
  .dwr-hd h2 { flex:1; min-width:0; margin:0; font-size:19px; font-weight:750; letter-spacing:-.01em; text-transform:none; color:inherit; }
  .dwr .ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; background:var(--raised,#1a1d27); }
  .dwr .all { min-height:44px; padding:0 12px; font-weight:700; color:var(--accent,#6d5dfc); }
  .dwr-bd { flex:1; overflow-y:auto; padding:8px 16px 24px; }
  .dwr-hero { border-radius:24px; padding:20px; color:#fff; background:linear-gradient(145deg,#23285f,#14183a); }
  .dwr-hero b { display:block; font-size:34px; line-height:1.1; font-weight:800; letter-spacing:-.03em; font-variant-numeric:tabular-nums; }
  .dwr-hero span { display:block; margin-top:4px; font-size:14px; opacity:.85; }
  .dwr-bar { height:12px; margin-top:16px; border-radius:6px; background:#ffffff26; overflow:hidden; }
  .dwr-bar i { display:block; height:100%; border-radius:6px; background:#18c7a0; transition:width .4s; }
  .dwr-bar i.full { background:#fb923c; }
  .dwr h3 { margin:22px 2px 10px; font-size:15px; font-weight:750; }
  .dwr-g { --t:#6d5dfc; width:100%; min-height:72px; display:flex; align-items:center; gap:12px; margin-bottom:8px; padding:12px; text-align:left; border-radius:18px; background:var(--raised,#1a1d27) !important; border:1px solid var(--line,#ffffff1f) !important; }
  .dwr-g .ic { width:44px; height:44px; border-radius:14px; display:grid; place-items:center; color:#fff; background:var(--t); }
  .dwr-g .t { flex:1; min-width:0; } .dwr-g .t b { display:block; font-weight:700; } .dwr-g small { font-size:13px; color:var(--muted,#a0a6bd); }
  .dwr-g .s { text-align:right; font-weight:780; font-variant-numeric:tabular-nums; white-space:nowrap; } .dwr-g .s small { display:block; font-weight:500; }
  .dwr-g > svg { width:18px; height:18px; color:var(--faint,#8b90a0); }
  .dwr-note { display:flex; gap:10px; margin-top:16px; padding:13px 14px; border-radius:16px; font-size:13.5px; color:var(--muted,#a0a6bd); background:var(--raised,#1a1d27); border:1px solid var(--line,#ffffff1f); }
  .dwr-note svg { width:20px; height:20px; color:var(--good,#10b981); }
  .dwr-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:6px; }
  .dwr-it { position:relative; aspect-ratio:1; border-radius:14px; overflow:hidden; background:var(--raised,#1a1d27) center/cover !important; }
  .dwr-it .z { position:absolute; left:0; right:0; bottom:0; padding:18px 8px 6px; display:flex; justify-content:space-between; gap:4px; font-size:12px; font-weight:700; color:#fff; background:linear-gradient(transparent,#000b); font-variant-numeric:tabular-nums; }
  .dwr-it .c { position:absolute; top:7px; right:7px; width:26px; height:26px; border-radius:50%; display:grid; place-items:center; color:transparent; border:2px solid #fff; background:#0005; }
  .dwr-it .c svg { width:15px; height:15px; stroke-width:3.2; }
  .dwr-it[aria-pressed=true] { box-shadow:0 0 0 3px var(--accent,#6d5dfc); } .dwr-it[aria-pressed=true] .c { color:#fff; background:var(--accent,#6d5dfc); }
  .dwr-ft { padding:12px 16px calc(14px + env(safe-area-inset-bottom)); border-top:1px solid var(--line,#ffffff1f); background:var(--bg,#0e1016); }
  .dwr-ft p { margin:0 2px 10px; font-size:13.5px; color:var(--muted,#a0a6bd); }
  .dwr .go { width:100%; min-height:52px; padding:8px 16px; border-radius:16px; font-weight:750; color:#fff; background:var(--accent,#6d5dfc); }
  .dwr .go.del { background:#c9323a !important; } .dwr-ft p b { color:var(--fg,#e9ebf2); font-size:15px; }
  .dwr .go:disabled { opacity:.45; } .dwr .two { width:100%; min-height:48px; margin-top:6px; font-weight:650; color:var(--muted,#a0a6bd); }
  .dwr-mid { min-height:100%; display:flex; flex-direction:column; justify-content:center; text-align:center; padding:12px 4px; }
  .dwr-mid .big { width:84px; height:84px; margin:0 auto 18px; border-radius:28px; display:grid; place-items:center; color:#fff; background:var(--good,#10b981); }
  .dwr-mid .big.w { background:#c2410c; } .dwr-mid .big svg { width:42px; height:42px; }
  .dwr-mid h4 { margin:0; font-size:23px; line-height:1.25; font-weight:780; letter-spacing:-.02em; } .dwr-mid p { margin:8px auto 0; max-width:34ch; color:var(--muted,#a0a6bd); }
  .dwr-pc { font-size:58px; line-height:1; font-weight:800; letter-spacing:-.04em; font-variant-numeric:tabular-nums; }
  .dwr-mid .dwr-bar { width:100%; margin:20px 0 0; background:var(--line,#ffffff1f); }
  .dwr-st { margin:26px 0 0; padding:0; list-style:none; text-align:left; }
  .dwr-st li { display:flex; align-items:center; gap:12px; padding:9px 4px; color:var(--faint,#8b90a0); font-weight:600; }
  .dwr-st i { width:26px; height:26px; border-radius:50%; display:grid; place-items:center; border:2px solid currentColor; } .dwr-st i svg { width:14px; height:14px; stroke-width:3.2; opacity:0; }
  .dwr-st .on { color:var(--fg,#e9ebf2); } .dwr-st .on i { border-color:var(--accent,#6d5dfc); } .dwr-st .done i { color:#fff; border-color:var(--good,#10b981); background:var(--good,#10b981); } .dwr-st .done i svg { opacity:1; }
  `;
  document.head.appendChild(css);

  let root = null, prevBack = null, eye = null, asking = 0, run = 0;
  let S = {}; // { view, scan, group, picked: Map id -> item, job, sent, safe, bad, checked, freed }
  const thumbs = new Map();
  const sum = (l) => [...l].reduce((a, x) => a + x.size, 0);
  const items = (n) => (n === 1 ? '1 item' : `${n} items`);
  const busy = () => ['copy', 'check'].includes(S.view);
  const say = (m) => P().toast?.(m);
  const post = (body) => P().api('/api/kept-check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: P().myId, ...body }) });

  function open() {
    if (!DW?.rescueScan) return say('Update the DropWave app to use this');
    if (!root) {
      root = document.createElement('div');
      root.className = 'dwr'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Storage rescue');
      root.addEventListener('click', tap);
      document.body.appendChild(root);
      prevBack = window.dwBack;
      window.dwBack = () => (root ? (back(), true) : prevBack ? prevBack() : false);
    }
    if (busy() || S.view === 'ready') return render(); // it carried on meanwhile
    S = { view: 'load', picked: new Map() };
    render(); scan();
  }
  function hide() { clearTimeout(asking); eye?.disconnect(); if (!root) return; root.remove(); root = null; window.dwBack = prevBack; prevBack = null; }
  function back() {
    if (S.view === 'group') { S.view = 'list'; return render(); }
    if (busy()) say('This carries on. Open Storage rescue again to see it.');
    hide();
  }
  async function scan() {
    clearTimeout(asking);
    try {
      const r = await DW.rescueScan();
      if (!root) return;
      if (r.access === 'none' || !r.whole) { S.view = 'ask'; S.scan = r; return render(); }
      S.scan = r; S.view = 'list'; render();
    } catch (e) { S.view = 'error'; S.error = e.message || 'Couldn’t look through this phone'; render(); }
  }
  async function allow() {
    await DW.rescueAllow().catch(() => {});
    const end = Date.now() + 60000;
    const look = async () => {
      const r = await DW.rescueScan().catch(() => null);
      if (!root || S.view !== 'ask') return;
      if (r && r.access !== 'none' && r.whole) { S.scan = r; S.view = 'list'; return render(); }
      if (Date.now() < end) asking = setTimeout(look, 900);
    };
    clearTimeout(asking); asking = setTimeout(look, 700);
  }

  // ---------- copy, check, free ----------
  async function copy() {
    const me = ++run, list = [...S.picked.values()];
    if (!list.length) return;
    S = { ...S, view: 'copy', job: null, sent: list, safe: [], bad: 0, checked: 0, error: '' };
    render();
    try {
      const can = await post({ probe: true }).catch(() => null);
      if (!can) throw new Error('Connect to your PC first');
      if (!can.ok) throw new Error(can.status === 404 ? 'Update DropWave on your PC first. This version can’t check the copies.' : 'Connect to your PC first');
      const r = await DW.rescueOpen({ ids: list.map((x) => x.id) });
      if (!r.files.length) throw new Error('Couldn’t read these files on this phone');
      S.bad = r.missed || 0;
      S.sent = r.files;
      const files = r.files.map((f) => {
        const d = new Date(f.mtime || Date.now());
        return { lazy: true, open: true, path: f.path, name: f.name, size: f.size, type: f.type, mtime: f.mtime,
          webkitRelativePath: `Phone storage/${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}/${f.name}`,
          thumb: () => thumb(f.id), slice: (a, b) => ({ size: b - a }) };
      });
      const ok = await P().copyToPc(files, (j) => { S.job = j; });
      if (me !== run) return;
      await copied(ok, me);
    } catch (e) { if (me === run) fail(e.message); }
  }
  async function copied(ok, me) {
    if (!ok || S.job?.state !== 'done') return S.job?.state === 'cancelled' ? stopped() : fail(S.job?.error || 'The copy didn’t finish');
    S.view = 'check'; render();
    for (let i = 0; i < S.sent.length; i++) {
      let good = false;
      try {
        const r = await post({ id: S.job.id, i }).then((x) => (x.ok ? x.json() : null));
        if (r?.ok && r.size === S.sent[i].size && r.sha256) good = (await DW.rescueVerify({ id: S.sent[i].id, sha: r.sha256 })).ok === true;
      } catch {}
      if (me !== run) return;
      if (good) S.safe.push({ ...S.sent[i], i }); else S.bad++;
      S.checked = i + 1; paint();
    }
    DW.rescueClose().catch(() => {});
    if (!S.safe.length) return fail('The copies couldn’t be checked, so nothing will be deleted.');
    S.view = 'ready'; render();
  }
  function fail(m) { if (S.job?.state !== 'failed') DW.rescueClose().catch(() => {}); S.view = 'error'; S.error = m || 'Something went wrong'; render(); }
  function stopped() { DW.rescueClose().catch(() => {}); S.view = 'list'; S.job = null; render(); say('Stopped. Nothing was deleted.'); }
  async function again() {
    if (S.job?.state !== 'failed') { if (S.sent?.length && S.picked.size) return copy(); S.view = 'load'; render(); return scan(); }
    const me = ++run; S.view = 'copy'; S.safe = []; S.checked = 0; render();
    const ok = await P().retryJob(S.job);
    if (me === run) copied(ok, me);
  }
  async function free(sure) {
    if (S.asking) return;
    if (!sure && S.scan.asks !== true) { S.sure = true; return render(); }
    S.sure = false;
    S.asking = true; render();
    try {
      // The user may have moved or deleted the copies since: ask the PC once more.
      const still = [];
      for (const x of S.safe) { const r = await post({ id: S.job.id, i: x.i, quick: true }).then((y) => (y.ok ? y.json() : null)); if (r?.ok) still.push(x); }
      if (!still.length) throw new Error('The copies are no longer on the PC, so nothing was deleted.');
      const r = await DW.rescueDelete({ ids: still.map((x) => x.id) });
      const gone = new Set(r.gone);
      if (!gone.size) { S.asking = false; render(); return say('Nothing was deleted'); }
      S.freed = sum(S.safe.filter((x) => gone.has(x.id))); S.count = gone.size; S.space = r.space; S.view = 'done';
    } catch (e) { say(e.message || 'Couldn’t reach the PC, so nothing was deleted.'); }
    S.asking = false; render();
  }

  // ---------- screens ----------
  const frame = (title, body, foot = '', extra = '') => `<div class="dwr-hd"><button class="ib" data-a="back" aria-label="Back">${I(IC.back)}</button><h2>${title}</h2>${extra}</div><div class="dwr-bd">${body}</div>${foot ? `<div class="dwr-ft">${foot}</div>` : ''}`;
  const hero = (s) => { const used = s.total ? Math.min(100, ((s.total - s.free) / s.total) * 100) : 0; return `<div class="dwr-hero"><b>${fmt(s.free)}</b><span>free of ${fmt(s.total)}</span><div class="dwr-bar"><i class="${used > 88 ? 'full' : ''}" style="width:${used}%"></i></div></div>`; };
  const steps = (n) => `<ul class="dwr-st">${['Copy to the PC', 'Check every copy', 'Free up space'].map((t, i) => `<li class="${i < n ? 'done' : i === n ? 'on' : ''}"><i>${I(IC.ok)}</i>${t}</li>`).join('')}</ul>`;
  const mid = (h) => `<div class="dwr-mid">${h}</div>`;
  const pc = () => esc(P().pcName?.() || 'your PC');
  const copyFoot = () => { const n = S.picked.size; return `<p data-sum>${n ? `${items(n)} · ${fmt(sum(S.picked.values()))}` : 'Choose what to move'}</p><button class="go" data-a="copy" ${n ? '' : 'disabled'}>Copy to PC</button>`; };

  function render() {
    if (!root) return;
    eye?.disconnect();
    const v = S.view, T = 'Storage rescue';
    let h = '';
    if (v === 'load') h = frame(T, mid('<h4>Looking through this phone…</h4>'));
    else if (v === 'ask') h = frame(T, `${hero(S.scan.space)}<h3>Let DropWave see your photos</h3><div class="dwr-note">${I(IC.shield)}<span>DropWave needs your photos, and where they were taken, so the copies on the PC are complete. They go only to your own PC.</span></div>`, '<button class="go" data-a="allow">Allow photos</button>');
    else if (v === 'list') {
      const gs = S.scan.groups.filter((g) => g.count);
      h = frame(T, `${hero(S.scan.space)}<h3>${gs.length ? 'What fills this phone' : 'Nothing big to move'}</h3>
        ${gs.map((g) => { const n = g.items.filter((x) => S.picked.has(x.id)).length; return `<button class="dwr-g" data-g="${g.id}" style="--t:${G[g.id][2]}"><span class="ic">${I(IC[g.id])}</span><span class="t"><b>${G[g.id][0]}</b><small>${n ? `${n} chosen` : G[g.id][1]}</small></span><span class="s">${fmt(g.bytes)}<small>${items(g.count)}</small></span>${I(IC.right)}</button>`; }).join('')}
        ${S.scan.access === 'partial' ? `<div class="dwr-note">${I(IC.warn)}<span>You allowed only some photos, so only those are shown.</span></div>` : ''}
        <div class="dwr-note">${I(IC.shield)}<span>Nothing is deleted until its copy on the PC is checked, and you say yes.</span></div>`, S.picked.size ? copyFoot() : '');
    } else if (v === 'group') {
      const g = S.scan.groups.find((x) => x.id === S.group), all = g.items.every((x) => S.picked.has(x.id));
      h = frame(G[g.id][0], `<div class="dwr-grid">${g.items.map((x) => `<button class="dwr-it" data-i="${x.id}" aria-pressed="${S.picked.has(x.id)}" aria-label="${esc(x.name)}"><span class="c">${I(IC.ok)}</span><span class="z"><span>${fmt(x.size)}</span>${x.video ? `<span>${len(x.dur || 0)}</span>` : ''}</span></button>`).join('')}</div>
        ${g.count > g.items.length ? `<div class="dwr-note"><span>These are the ${g.items.length} biggest. Move them first, then come back for the rest.</span></div>` : ''}`, copyFoot(), `<button class="all" data-a="all">${all ? 'Clear' : 'Select all'}</button>`);
    } else if (busy()) h = frame(T, mid(`<div class="dwr-pc" data-pc>0%</div><h4 style="margin-top:14px">${v === 'copy' ? `Copying to ${pc()}` : 'Checking every copy'}</h4><p data-sub></p><div class="dwr-bar"><i data-bar style="width:0"></i></div>${steps(v === 'copy' ? 0 : 1)}`), v === 'copy' ? '<button class="two" data-a="stop">Stop</button>' : '');
    else if (v === 'ready') h = frame(T, mid(`<div class="big">${I(IC.shield)}</div><h4>${fmt(sum(S.safe))} is safe on ${pc()}</h4><p>${items(S.safe.length)} copied and checked. Look in the “Phone storage” folder, inside your DropWave folder.</p>${S.bad ? `<p>${items(S.bad)} could not be checked and will stay on this phone.</p>` : ''}${steps(2)}`),
      S.sure ? `<p role="alert"><b>Delete ${items(S.safe.length)} (${fmt(sum(S.safe))}) from this phone? This can’t be undone here.</b></p><button class="go del" data-a="yes">Yes, delete</button><button class="two" data-a="no">Cancel</button>` : S.scan.canDelete ? `<p>The PC will then have the only copy.</p><button class="go" data-a="free" ${S.asking ? 'disabled' : ''}>Delete ${fmt(sum(S.safe))} from this phone</button><button class="two" data-a="keep">Keep them here too</button>` : '<p>On Android 10, delete them in your gallery app.</p><button class="go" data-a="keep">Done</button>');
    else if (v === 'done') h = frame(T, mid(`<div class="big">${I(IC.ok)}</div><h4>${fmt(S.freed)} freed</h4><p>${items(S.count)} moved to ${pc()}. This phone now has ${fmt(S.space.free)} free.</p>`), '<button class="go" data-a="more">Free up more</button><button class="two" data-a="keep">Done</button>');
    else h = frame(T, mid(`<div class="big w">${I(IC.warn)}</div><h4>${esc(S.error)}</h4><p>Nothing was deleted from this phone.</p>`), '<button class="go" data-a="again">Try again</button><button class="two" data-a="restart">Choose again</button>');
    root.innerHTML = h;
    if (v === 'group') {
      eye = new IntersectionObserver((es) => es.forEach(async (e) => { if (!e.isIntersecting) return; eye.unobserve(e.target); const t = await thumb(e.target.dataset.i); if (t) e.target.style.setProperty('background-image', `url("${t}")`, 'important'); }), { root: root.querySelector('.dwr-bd'), rootMargin: '300px' });
      root.querySelectorAll('.dwr-it').forEach((n) => eye.observe(n));
    }
    if (busy()) paint();
  }
  function paint() {
    if (!root || !busy()) return;
    const j = S.job; let p = 0, t = '';
    if (S.view === 'check') { p = S.checked / S.sent.length; t = `${S.checked} of ${S.sent.length}`; }
    else if (j) {
      const d = Math.min(j.total, j.have.reduce((a, b) => a + b, 0) + (j.cur || 0));
      p = j.total ? d / j.total : 0;
      t = j.state === 'asking' ? 'Accept it on the PC' : j.state === 'reconnecting' ? 'Connection lost. Trying again…' : ['paused', 'held'].includes(j.state) ? 'Paused' : `${fmt(d)} of ${fmt(j.total)}${j.speed?.bps ? ` · ${fmt(j.speed.bps)}/s` : ''}`;
    } else t = 'Getting the files ready…';
    root.querySelector('[data-pc]').textContent = `${Math.floor(p * 100)}%`;
    root.querySelector('[data-bar]').style.width = `${p * 100}%`;
    const sub = root.querySelector('[data-sub]'); if (sub.textContent !== t) sub.textContent = t;
  }
  setInterval(() => { if (S.view === 'copy') paint(); }, 500);
  async function thumb(id) {
    if (!thumbs.has(id)) thumbs.set(id, DW.rescueThumb({ id }).then((r) => r.data || '', () => ''));
    return thumbs.get(id);
  }
  function pick(list, on) {
    for (const x of list) { if (!on) S.picked.delete(x.id); else if (S.picked.size < MAX || S.picked.has(x.id)) S.picked.set(x.id, x); else { say(`Up to ${MAX} at a time`); break; } }
    const g = S.scan.groups.find((x) => x.id === S.group);
    root.querySelectorAll('.dwr-it').forEach((n) => n.setAttribute('aria-pressed', S.picked.has(n.dataset.i)));
    root.querySelector('.dwr-ft').innerHTML = copyFoot();
    root.querySelector('[data-a=all]').textContent = g.items.every((x) => S.picked.has(x.id)) ? 'Clear' : 'Select all';
  }
  function tap(e) {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const { a, g, i } = b.dataset;
    if (g) { S.group = g; S.view = 'group'; return render(); }
    if (i) { const x = S.scan.groups.find((y) => y.id === S.group).items.find((y) => y.id === i); return pick([x], !S.picked.has(i)); }
    if (a === 'back') back();
    else if (a === 'all') { const l = S.scan.groups.find((x) => x.id === S.group).items; pick(l, !l.every((x) => S.picked.has(x.id))); }
    else if (a === 'allow') allow();
    else if (a === 'copy') copy();
    else if (a === 'stop') { if (S.job) P().cancelJob(S.job); else { run++; stopped(); } }
    else if (a === 'free') free();
    else if (a === 'yes') free(true);
    else if (a === 'no') { S.sure = false; render(); }
    else if (a === 'again') again();
    else if (a === 'keep') { S = {}; hide(); }
    else if (a === 'more' || a === 'restart') { if (S.job?.state === 'failed') P().cancelJob(S.job); DW.rescueClose().catch(() => {}); S = {}; open(); }
  }
  window.DWRescue = { open };
})();
