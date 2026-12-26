// Home camera (Android app only): this phone watches a room for the PC, or records a long video, with the screen off.
// The work is done by HomeCam.kt; this is its page. Exposes window.DWCamera = { open(mode?), state(s) }.
(function () {
  const DW = window.Capacitor?.Plugins?.DropWave || null;
  const P = () => window.DW_PAGE || {};
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const gb = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
  const I = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IC = {
    back: '<path d="m15 18-6-6 6-6"/>', home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>', film: '<path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    ok: '<path d="M20 6 9 17l-5-5"/>', plug: '<path d="M12 22v-5M9 8V2M15 8V2M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>', moon: '<path d="M21 12.800A9 9 0 1 1 11.200 3a7 7 0 0 0 9.800 9.800Z"/>',
    eye: '<path d="M2 12s3.500-7 10-7 10 7 10 7-3.500 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>', warn: '<path d="M12 9v4M12 17h.01"/><path d="M10.300 3.900 1.800 18a2 2 0 0 0 1.700 3h17a2 2 0 0 0 1.700-3L13.700 3.900a2 2 0 0 0-3.400 0Z"/>',
  };
  const css = document.createElement('style');
  css.textContent = `
  .dwh { position:fixed; inset:0; z-index:90; display:flex; flex-direction:column; background:var(--bg,#0e1016); color:var(--fg,#e9ebf2); font-family:inherit; font-size:15px; line-height:1.45; -webkit-tap-highlight-color:transparent; animation:dwhIn .22s cubic-bezier(.2,.8,.2,1); }
  @keyframes dwhIn { from { opacity:0; transform:translateY(14px); } } @keyframes dwhDot { 50% { opacity:.25; } }
  .dwh * { box-sizing:border-box; } .dwh svg { width:22px; height:22px; flex:0 0 auto; }
  .dwh button { font:inherit; color:inherit; cursor:pointer; border:0; background:none; } .dwh button:focus-visible { outline:3px solid var(--accent,#6d5dfc); outline-offset:2px; }
  .dwh-hd { display:flex; align-items:center; gap:10px; padding:calc(10px + env(safe-area-inset-top)) 12px 6px; } .dwh-hd h2 { flex:1; margin:0; font-size:19px; font-weight:750; letter-spacing:-.01em; text-transform:none; color:inherit; }
  .dwh .ib { width:44px; height:44px; border-radius:50%; display:grid; place-items:center; background:var(--raised,#1a1d27); }
  .dwh-bd { flex:1; overflow-y:auto; padding:8px 16px 24px; }
  .dwh-c { width:100%; display:flex; gap:14px; align-items:center; margin-bottom:10px; padding:16px 14px; text-align:left; border-radius:20px; background:var(--raised,#1a1d27) !important; border:2px solid var(--line,#ffffff1f) !important; }
  .dwh-c[aria-checked=true] { border-color:var(--accent,#6d5dfc) !important; }
  .dwh-c .ic { flex:0 0 46px; width:46px; height:46px; border-radius:15px; display:grid; place-items:center; color:#fff; background:#c4562f; } .dwh-c .ic.v { background:#0d7f76; }
  .dwh-c b { display:block; font-weight:750; font-size:16px; } .dwh-c small { display:block; margin-top:2px; font-size:13.5px; line-height:1.4; color:var(--muted,#a0a6bd); }
  .dwh-r { display:flex; align-items:center; gap:12px; min-height:58px; padding:8px 4px; border-bottom:1px solid var(--line,#ffffff1f); } .dwh-r .t { flex:1; min-width:0; font-weight:650; } .dwh-r small { display:block; font-weight:400; font-size:13px; color:var(--muted,#a0a6bd); }
  .dwh-seg { display:flex; padding:3px; border-radius:13px; background:var(--raised,#1a1d27); border:1px solid var(--line,#ffffff1f); } .dwh-seg button { min-height:40px; padding:0 14px; border-radius:10px; font-weight:650; color:var(--muted,#a0a6bd); } .dwh-seg [aria-pressed=true] { color:#fff; background:var(--accent,#6d5dfc); }
  .dwh-tips { margin:18px 0 0; padding:0; list-style:none; } .dwh-tips li { display:flex; gap:12px; padding:9px 2px; font-size:14px; color:var(--muted,#a0a6bd); } .dwh-tips svg { width:20px; height:20px; color:var(--fg,#e9ebf2); opacity:.8; }
  .dwh-ft { padding:12px 16px calc(14px + env(safe-area-inset-bottom)); border-top:1px solid var(--line,#ffffff1f); } .dwh .go { width:100%; min-height:54px; padding:8px 16px; border-radius:16px; font-weight:750; color:#fff; background:var(--accent,#6d5dfc); } .dwh .go.stop { background:#c9323a !important; } .dwh .go:disabled { opacity:.5; }
  .dwh-on { min-height:100%; display:flex; flex-direction:column; justify-content:center; text-align:center; padding:8px 4px; }
  .dwh-on .rec { display:inline-flex; align-items:center; gap:9px; margin:0 auto; font-weight:700; } .dwh-on .rec i { width:11px; height:11px; border-radius:50%; background:#ef4444; animation:dwhDot 1.6s ease-in-out infinite; } .dwh-on .rec.w i { background:#f59e0b; animation:none; }
  .dwh-on .clk { margin-top:10px; font-size:58px; line-height:1.05; font-weight:800; letter-spacing:-.04em; font-variant-numeric:tabular-nums; } .dwh-on p { margin:12px auto 0; max-width:34ch; color:var(--muted,#a0a6bd); }
  .dwh-st { margin:26px 0 0; border-radius:18px; background:var(--raised,#1a1d27); border:1px solid var(--line,#ffffff1f); text-align:left; } .dwh-st div { display:flex; justify-content:space-between; gap:12px; padding:13px 16px; font-size:14.5px; } .dwh-st div + div { border-top:1px solid var(--line,#ffffff1f); } .dwh-st span { color:var(--muted,#a0a6bd); } .dwh-st b { text-align:right; font-weight:680; }
  .dwh-bad small { font-size:13px; color:var(--muted,#a0a6bd); } .dwh-bad button { display:block; min-height:44px; margin-top:8px; padding:0 16px; border-radius:13px; font-weight:700; border:1px solid var(--line,#ffffff1f) !important; background:var(--bg,#0e1016) !important; }
  .dwh-bad { display:flex; gap:11px; margin:0 0 14px; padding:13px 14px; border-radius:16px; font-size:14px; background:color-mix(in srgb,#f59e0b 14%,var(--raised,#1a1d27)); }
  @media (prefers-reduced-motion:reduce) { .dwh, .dwh * { animation:none !important; } }`;
  document.head.appendChild(css);

  let root = null, prevBack = null, S = null, tick = 0, wait = false;
  let pick = { mode: 'home', front: false, sound: true, follow: false };
  try { pick = { ...pick, ...JSON.parse(localStorage.getItem('dw_homecam') || '{}') }; } catch {}

  /** mode: 'home' or 'video' (a recording needs no PC); left out, the last one used. */
  async function open(mode) {
    if (mode) pick.mode = mode;
    if (!DW?.homecamState) return P().toast?.('Update the DropWave app to use this');
    if (root) return;
    root = document.createElement('div'); root.className = 'dwh'; root.setAttribute('role', 'dialog'); root.setAttribute('aria-label', 'Home camera');
    root.addEventListener('click', tap); document.body.appendChild(root);
    prevBack = window.dwBack; window.dwBack = () => (hide(), true);
    S = await DW.homecamState().catch(() => null) || {}; render();
    tick = setInterval(clock, 1000);
  }
  function hide() { clearInterval(tick); root?.remove(); root = null; window.dwBack = prevBack; prevBack = null; }
  function state(s) { S = s; wait = false; if (root) render(); }
  const time = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600); return `${h ? `${h}:` : ''}${String(Math.floor(s / 60) % 60).padStart(h ? 2 : 1, '0')}:${String(s % 60).padStart(2, '0')}`; };
  function clock() { const c = root?.querySelector('.clk'); if (c) c.textContent = time(Date.now() - S.since); }
  const seg = (k, a, b, on) => `<div class="dwh-seg" role="group"><button data-k="${k}" data-v="0" aria-pressed="${!on}">${a}</button><button data-k="${k}" data-v="1" aria-pressed="${on}">${b}</button></div>`;

  function render() {
    const pc = esc(S.pc || ''), home = pick.mode === 'home';
    const head = `<div class="dwh-hd"><button class="ib" data-a="back" aria-label="Back">${I(IC.back)}</button><h2>Home camera</h2></div>`;
    if (S.on) {
      const h = S.mode === 'home', bad = S.problem || (S.heat === 1 ? 'The phone is warm, so the picture is a little simpler for now.' : '');
      root.innerHTML = `${head}<div class="dwh-bd"><div class="dwh-on"><div class="rec ${S.problem ? 'w' : ''}"><i></i>${S.problem ? 'Waiting' : h ? 'Home camera is on' : 'Recording'}</div><div class="clk" data-no-translate>${time(Date.now() - S.since)}</div>
        <p>${bad ? esc(bad) : 'You can turn the screen off now. It goes on by itself.'}</p>
        <div class="dwh-st">${h ? `<div><span>Recordings go to</span><b data-no-translate>${pc || '—'}</b></div><div><span>Waiting on this phone</span><b>${S.waiting ? `<span data-no-translate style="color:inherit">${S.waiting} · ${gb(S.waitingBytes)}</span>` : 'Nothing'}</b></div><div><span>Someone is watching</span><b>${S.live ? 'Yes' : 'No'}</b></div>` : `<div><span>Saved in</span><b>Gallery › DropWave</b></div><div><span>Free on this phone</span><b data-no-translate>${gb(S.free || 0)}</b></div>`}</div>
        </div></div><div class="dwh-ft"><button class="go stop" data-a="stop" ${wait ? 'disabled' : ''}>Stop</button></div>`;
      return;
    }
    root.innerHTML = `${head}<div class="dwh-bd">${S.problem ? `<div class="dwh-bad" role="status">${I(IC.warn)}<span>${esc(S.problem)}${S.closed ? '<br><small>Let DropWave run in the background, and keep the phone on its charger.</small><button data-a="let">Open the setting</button>' : ''}</span></div>` : ''}
      <div role="radiogroup" aria-label="What to record">
      <button class="dwh-c" role="radio" data-m="home" aria-checked="${home}"><span class="ic">${I(IC.home)}</span><span><b>Watch a room</b><small>${pc ? `For ${pc}: see it live there, recordings are kept there.` : 'For your PC: see it live there, recordings are kept there.'}</small></span></button>
      <button class="dwh-c" role="radio" data-m="video" aria-checked="${!home}"><span class="ic v">${I(IC.film)}</span><span><b>Record a long video</b><small>With the screen off, saved in this phone’s gallery. No PC needed.</small></span></button></div>
      <div class="dwh-r"><div class="t">Camera</div>${seg('front', 'Back', 'Front', pick.front)}</div>
      <div class="dwh-r"><div class="t">Sound</div>${seg('sound', 'Off', 'On', pick.sound)}</div>
      ${S.view ? `<div class="dwh-r"><div class="t">Follow people<small>Zooms in and keeps them in the picture</small></div>${seg('follow', 'Off', 'On', pick.follow)}</div>` : ''}
      <ul class="dwh-tips"><li>${I(IC.plug)}<span>${home ? 'Keep the phone on its charger, in the shade and with air around it.' : 'Long videos need a lot of space and battery.'}</span></li>
      <li>${I(IC.moon)}<span>${home ? 'If the PC is off, recordings wait on this phone. The oldest go when 2 GB are full.' : 'It is saved in parts of 10 minutes, so a dead battery can’t cost you all of it.'}</span></li>
      <li>${I(IC.eye)}<span>A notification shows all the time that the camera is on. Tell the people in the room.</span></li></ul></div>
      <div class="dwh-ft"><button class="go" data-a="start" ${wait || (home && !pc) ? 'disabled' : ''}>${home && !pc ? 'Connect to your PC first' : home ? 'Start the camera' : 'Start recording'}</button></div>`;
  }
  function tap(e) {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const { a, m, k, v } = b.dataset;
    if (m) pick.mode = m; else if (k) pick[k] = v === '1';
    if (m || k) { try { localStorage.setItem('dw_homecam', JSON.stringify(pick)); } catch {} const y = root.querySelector('.dwh-bd').scrollTop; render(); root.querySelector('.dwh-bd').scrollTop = y; return root.querySelector(m ? `[data-m=${m}]` : `[data-k=${k}][data-v="${v}"]`)?.focus({ preventScroll: true }); }
    if (a === 'back') return hide();
    if (a === 'let') return DW.openBackgroundPage().catch(() => {});
    if (a === 'start') { wait = true; render(); DW.homecamStart(pick).catch((x) => P().toast?.(x.message)); setTimeout(async () => { if (wait) { wait = false; S = await DW.homecamState().catch(() => S); if (root) render(); } }, 6000); }
    if (a === 'stop') { wait = true; render(); DW.homecamStop().catch(() => {}); }
  }
  window.DWCamera = { open, state };
})();
