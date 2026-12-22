// The page of the floating PC monitor (monitor.html). L = how it looks, S = the last readings.
(() => {
  const $ = (s, e = document) => e.querySelector(s), root = $('#root'), face = $('#face'), panel = $('#panel'), mon = window.mon;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const ic = (d) => `<svg class="i" viewBox="0 0 24 24"><path d="${d}"/></svg>`;
  const IC = { down: ic('M12 4v16M5 13l7 7 7-7'), up: ic('M12 20V4M5 11l7-7 7 7'), less: ic('M5 12h14'), gear: '<svg class="i" viewBox="0 0 24 24"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/></svg>' };
  let L = null, S = null, opened = false, tab = 'm', sel = '', note = null, rowNote = null, busy = '', error = '', held = false;
  const hist = [], icons = new Map();
  const SHIELD = ic('M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z'); // (Windows' own programs give no icon)
  const GB = 1073741824, MB = 1048576;
  const bytes = (b) => (b >= GB ? (b / GB).toFixed(1) + ' GB' : b >= MB ? Math.round(b / MB) + ' MB' : b >= 1024 ? Math.round(b / 1024) + ' KB' : Math.round(b) + ' B');
  const speed = (b) => (b >= MB ? (b / MB).toFixed(1) + ' MB/s' : Math.round((b || 0) / 1024) + ' KB/s');
  const pct = (v) => Math.round(v) + '%', ram = () => (S ? (100 * S.ram.used) / S.ram.total : 0);
  const heat = (v, a = 85, b = 93) => (v >= b ? 'hot' : v >= a ? 'mid' : '');

  // ---- the small window. Its drop fills up with the RAM in use. ----
  const SHAPE = 'M16 1.5C16 1.5 3 15.5 3 24.2A13 12.6 0 0 0 29 24.2C29 15.5 16 1.5 16 1.5Z';
  const drop = () => `<svg class="drop" viewBox="0 0 32 38"><defs><clipPath id="d"><path d="${SHAPE}"/></clipPath></defs><path class="shape" d="${SHAPE}"/><g clip-path="url(#d)"><rect class="lvl" width="32" height="40"/></g><path class="edge" d="${SHAPE}"/></svg>`;
  const down = `<i>${IC.down}</i><span class="num" data-v="down"></span>`, up = `<i class="u">${IC.up}</i><span class="num" data-v="up"></span>`, spd = `<div class="spd">${down}${up}</div>`;
  const NAMES = { cpu: 'CPU', gpu: 'GPU', disk: 'Disk', battery: 'Battery' };
  const m = (k, t = NAMES[k]) => `<div class="m" data-h="${k}"><small>${t}</small><span class="num" data-v="${k}"></span></div>`;

  function build() {
    const s = L.show, rest = ['cpu', 'gpu', 'disk', 'battery'].filter((k) => s[k] && !(k === 'battery' && S && S.bat < 0)), look = L.look;
    root.className = [L.dark ? 'dark' : 'light', L.color, look === 'drop' ? 'droplet' : look, L.right && 'right', L.bottom && 'bottom', opened && 'open'].filter(Boolean).join(' ');
    root.style.setProperty('--op', L.opacity / 100);
    if (look === 'card') {
      face.innerHTML = (s.ram ? `<div class="ramrow" data-h="ram">${drop()}<div><span class="num" data-v="ram"></span><small data-v="ramof"></small></div></div>` : '')
        + rest.map((k) => `<div class="line" data-h="${k}"><small>${NAMES[k]}</small><div class="meter"><b data-w="${k}"></b></div><span class="num" data-v="${k}"></span></div>`).join('')
        + (s.net ? `<div class="net"><canvas width="308" height="52"></canvas><div class="spds"><div class="spd">${down}</div><div class="spd">${up}</div></div></div>` : '');
    } else if (look === 'drop') {
      face.innerHTML = `<div class="dd" data-h="ram">${drop()}<div class="in num" data-v="ram"></div></div>` + (rest.length || s.net ? `<div class="under">${rest.map((k) => m(k)).join('')}${s.net ? spd : ''}</div>` : '');
    } else face.innerHTML = (s.ram ? `<div data-h="ram">${drop()}</div>${m('ram', 'RAM')}` : '') + rest.map((k) => m(k)).join('') + (s.net ? spd : '');
    paint();
    if (opened) buildPanel();
    report();
  }

  function paint() {
    if (!L) return;
    const v = S ? { ram: pct(ram()), ramof: `${(S.ram.used / GB).toFixed(1)} / ${(S.ram.total / GB).toFixed(1)} GB RAM`, cpu: pct(S.cpu), gpu: S.gpu < 0 ? '–' : pct(S.gpu), disk: pct(S.disk), battery: pct(S.bat), down: speed(S.down), up: speed(S.up) } : {};
    for (const e of face.querySelectorAll('[data-v]')) { const t = v[e.dataset.v] ?? '–'; if (e.textContent !== t) e.textContent = t; }
    for (const e of face.querySelectorAll('.lvl')) e.style.transform = `translateY(${38 - 36.5 * Math.min(1, ram() / 100)}px)`;
    for (const e of face.querySelectorAll('[data-h]')) {
      const k = e.dataset.h, h = !S ? '' : k === 'ram' ? heat(ram()) : k === 'battery' ? (S.plugged ? '' : S.bat <= 10 ? 'hot' : S.bat <= 20 ? 'mid' : '') : heat({ cpu: S.cpu, gpu: S.gpu, disk: S.disk }[k], 80, 95);
      e.classList.toggle('mid', h === 'mid'); e.classList.toggle('hot', h === 'hot');
    }
    for (const e of face.querySelectorAll('[data-w]')) e.style.width = (S ? Math.max(0, { cpu: S.cpu, gpu: S.gpu, disk: S.disk, battery: S.bat }[e.dataset.w]) : 0) + '%';
    const c = $('canvas', face); if (c) graph(c);
    face.title = error === 'missing' ? 'A part of DropWave is missing. Install DropWave again.' : error ? 'The readings stopped. Turn the PC monitor off and on in DropWave.' : '';
  }
  function graph(c) {
    const x = c.getContext('2d'), W = c.width, H = c.height, most = Math.max(60000, ...hist.map((h) => Math.max(h[0], h[1]))), css = getComputedStyle(root);
    const px = (i) => W - (hist.length - 1 - i) * (W / 39);
    x.clearRect(0, 0, W, H);
    for (const [k, name] of [[1, '--dim'], [0, '--a']]) {
      const color = css.getPropertyValue(name).trim();
      x.beginPath(); hist.forEach((h, i) => x[i ? 'lineTo' : 'moveTo'](px(i), H - 3 - (h[k] / most) * (H - 8)));
      x.strokeStyle = color; x.lineWidth = 2.5; x.lineJoin = 'round'; x.stroke();
      if (!k && hist.length > 1) { x.lineTo(W, H); x.lineTo(px(0), H); x.globalAlpha = 0.16; x.fillStyle = color; x.fill(); x.globalAlpha = 1; }
    }
  }

  // ---- the apps ----
  const TABS = [
    ['m', 'RAM', () => pct(ram()), (a) => bytes(a.m), 1, ''],
    ['c', 'CPU', () => pct(S.cpu), (a) => a.c.toFixed(1) + '%', 0.1, 'Everything is resting.'],
    ['g', 'GPU', () => (S.gpu < 0 ? '–' : pct(S.gpu)), (a) => Math.round(a.g) + '%', 0.5, 'No app is using the graphics card right now.'],
    ['d', 'Disk', () => speed(S.diskBps), (a) => speed(a.d), 1024, 'No app is reading or writing right now.'],
    ['i', 'Internet', () => speed(S.down + S.up), (a) => a.i + (a.i === 1 ? ' connection' : ' connections'), 1, 'No app is connected to the internet right now.'],
  ];
  function buildPanel() {
    panel.innerHTML = `<div class="head"><b>This PC</b><button class="ib" data-do="settings" title="PC monitor settings">${IC.gear}</button><button class="ib" data-do="less" title="Make it small">${IC.less}</button></div>
      <div class="mem"><div class="top"><span class="big num" id="used"></span><span class="of" id="of"></span><button class="btn" data-do="trim">Free up RAM</button></div><div class="long"><b id="ub"></b></div><p id="note" hidden></p></div>
      <div class="tabs" role="tablist">${TABS.map(([k, t]) => `<button role="tab" data-tab="${k}">${t}<span></span></button>`).join('')}</div><div id="list"></div>`;
    paintPanel();
  }
  function paintPanel() {
    if (!opened || !$('#used')) return;
    if (S) {
      $('#used').textContent = (S.ram.used / GB).toFixed(1) + ' GB'; $('#of').textContent = `of ${(S.ram.total / GB).toFixed(1)} GB RAM`;
      $('#ub').style.width = ram() + '%'; $('.mem').className = 'mem ' + heat(ram());
      for (const [k, , v] of TABS) { const b = $(`[data-tab="${k}"]`); b.classList.toggle('on', k === tab); $('span', b).textContent = v(); }
    }
    const n = $('#note'); n.textContent = note ? note.t : ''; n.className = note?.good ? 'good' : ''; n.hidden = !note; $('[data-do="trim"]').disabled = busy === 'trim';
    const box = $('#list');
    if (!S?.apps) { box.innerHTML = '<div class="none">Looking at the apps…</div>'; return; }
    if (held) return;
    const [, , , val, least, empty] = TABS.find((t) => t[0] === tab);
    const list = S.apps.filter((a) => a[tab] >= least || a.k === sel).sort((a, b) => b[tab] - a[tab]).slice(0, 40), most = Math.max(...list.map((a) => a[tab]), tab === 'c' || tab === 'g' ? 10 : 1), at = box.scrollTop;
    box.innerHTML = list.map((a) => `<div class="row${a.k === sel ? ' sel' : ''}" data-k="${esc(a.k)}"><button data-row="1">${icons.get(a.k) ? `<img src="${icons.get(a.k)}" alt="">` : `<span class="noic">${a.sys ? SHIELD : ''}</span>`}<span class="nm"><span data-no-translate>${esc(a.n)}</span><i style="width:${Math.round((100 * a[tab]) / most)}%"></i></span><span class="num">${val(a)}</span></button>${a.k === sel ? more(a) : ''}</div>`).join('') || `<div class="none">${empty}</div>`;
    box.scrollTop = at;
    for (const a of list) if (!icons.has(a.k)) {
      icons.set(a.k, '');
      mon.icon(a.k).then((u) => {
        if (!u) return;
        icons.set(a.k, u);
        const e = [...box.querySelectorAll('.row')].find((r) => r.dataset.k === a.k)?.querySelector('.noic');
        if (e) { const i = new Image(); i.src = u; i.alt = ''; e.replaceWith(i); }
      });
    }
  }
  function more(a) {
    const facts = `<p><span>${a.x === 1 ? '1 process' : a.x + ' processes'}</span> · <span>${bytes(a.m)}</span> · <span>CPU ${a.c.toFixed(1)}%</span>${a.slow ? ' · <span class="leaf">Running gently</span>' : ''}</p>`;
    const folder = a.p ? '<button class="btn quiet" data-act="folder">Show file</button>' : '';
    if (a.self) return `<div class="more">${facts}<p>This is DropWave.</p></div>`;
    if (a.sys) return `<div class="more">${facts}<p>Part of Windows or a protected program. Closing it could stop the PC, so it can’t be closed here.</p><div>${folder}</div></div>`;
    if (rowNote?.ask) return `<div class="more"><p class="warn"><span>${a.x > 1 ? `All ${a.x} processes end at once.` : 'It ends at once.'}</span> <span>Work in it that isn’t saved is lost.</span></p><div><button class="btn bad" data-act="kill">End it now</button><button class="btn quiet" data-act="no">Cancel</button></div></div>`;
    const off = busy === a.k ? ' disabled' : '';
    return `<div class="more">${facts}${rowNote ? `<p class="warn">${rowNote.t}</p>` : ''}<div>${a.w ? `<button class="btn" data-act="close"${off}>${off ? 'Closing…' : 'Close'}</button>` : ''}<button class="btn quiet" data-act="ask"${off}>End now</button><button class="btn quiet" data-act="slow"${off}>${a.slow ? 'Full speed' : 'Run gently'}</button>${folder}</div></div>`;
  }
  const WHY = {
    admin: 'It runs as administrator, so only Task Manager can close it.', protected: 'Windows protects this one.', gone: 'It has already closed.', window: 'It has no window to close. Use End now.',
    open: 'It’s still open: it may be asking you to save something.', slow: 'It isn’t answering. Use End now.', stopped: 'Try again in a moment.',
  };
  const why = (r) => WHY[r?.error] || WHY.stopped;

  function setOpen(v) {
    opened = v; sel = ''; rowNote = null; note = null; held = false;
    root.classList.toggle('open', v); mon.open(v);
    if (v) { if (S) delete S.apps; buildPanel(); } else panel.innerHTML = '';
    report();
  }
  panel.addEventListener('click', async (e) => {
    const b = e.target.closest('button'); if (!b) return;
    held = false;
    const { do: what, tab: t, act } = b.dataset, key = b.closest('.row')?.dataset.k;
    if (what === 'less') return setOpen(false);
    if (what === 'settings') { mon.act('settings'); return; }
    if (what === 'trim') {
      busy = 'trim'; note = { t: 'Asking apps to hand back the RAM they don’t use…' }; paintPanel(); report();
      const r = await mon.act('trim'); busy = '';
      note = !r.ok ? { t: why(r) } : r.freed > 50 * MB ? { good: 1, t: `${bytes(r.freed)} freed. An app may take a moment when you go back to it.` } : { t: 'Nothing much to free: the RAM is really in use. Close an app below to get more.' };
      paintPanel(); report(); return;
    }
    if (t) { tab = t; sel = ''; rowNote = null; $('#list').scrollTop = 0; return paintPanel(); }
    if (b.dataset.row) { sel = sel === key ? '' : key; rowNote = null; paintPanel(); [...document.querySelectorAll('.row.sel')].pop()?.scrollIntoView({ block: 'nearest' }); return; }
    if (act === 'ask') { rowNote = { ask: 1 }; return paintPanel(); }
    if (act === 'no') { rowNote = null; return paintPanel(); }
    if (act === 'folder') { mon.act('folder', key); return; }
    if (!act) return;
    busy = key; rowNote = null; paintPanel();
    const r = await mon.act(act, key), here = sel === key; if (busy === key) busy = ''; // (another app may have been picked meanwhile)
    if (!r.ok) { if (here) rowNote = { t: why(r) }; }
    else if (act === 'slow') { const a = S?.apps?.find((x) => x.k === key); if (a) a.slow = a.slow ? 0 : 1; } else { if (S?.apps) S.apps = S.apps.filter((a) => a.k !== key); if (here) sel = ''; }
    paintPanel();
  });
  // The list doesn't move under the mouse while one of its buttons is being pressed.
  panel.addEventListener('pointerdown', (e) => { if (e.target.closest('#list button')) held = true; });
  addEventListener('pointerup', () => setTimeout(() => { held = false; }, 60));

  // Drag it anywhere; a click opens it.
  let from = null;
  face.addEventListener('pointerdown', (e) => { if (e.button) return; from = { x: e.screenX, y: e.screenY, moved: false }; try { face.setPointerCapture(e.pointerId); } catch { /* already let go */ } });
  face.addEventListener('pointermove', (e) => { if (from && !from.moved && Math.hypot(e.screenX - from.x, e.screenY - from.y) > 4) { from.moved = true; mon.drag(true); } });
  const end = (click) => { const f = from; from = null; if (!f) return; if (f.moved) mon.drag(false); else if (click) setOpen(!opened); };
  face.addEventListener('pointerup', () => end(true));
  face.addEventListener('pointercancel', () => end(false));
  addEventListener('contextmenu', (e) => { e.preventDefault(); if (L && !opened) setOpen(true); });

  let sent = '';
  const report = () => { const w = root.offsetWidth, h = root.offsetHeight; if (w && L && `${w},${h}` !== sent) { sent = `${w},${h}`; mon.size(w, h); } };
  new ResizeObserver(report).observe(root);
  const onLook = (l) => { L = l; sent = ''; window.DWTranslate?.set(l.language || 'en'); build(); };
  mon.onLook(onLook);
  mon.onStats((s) => {
    const first = !S || (S.bat < 0) !== (s.bat < 0);
    if (!s.apps && S?.apps) s.apps = S.apps;
    S = s; error = '';
    hist.push([s.down, s.up]); if (hist.length > 40) hist.shift();
    if (first && L) build(); else { paint(); paintPanel(); }
  });
  mon.onError((e) => { error = e; S = null; paint(); });
  mon.start().then((r) => { if (!r) return; S = r.last; error = r.error; onLook(r.look); });
})();
