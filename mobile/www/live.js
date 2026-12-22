// The Go live screen. LiveActivity.kt holds the truth and sends it here as one state object; this file draws it
// and sends the user's taps back. Stream keys never come back here: only their last 4 characters do.
(() => {
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PLACES = {
    youtube: { name: 'YouTube', color: '#e62117', mark: 'Y', url: 'rtmps://a.rtmps.youtube.com/live2', where: 'https://www.youtube.com/live_dashboard', help: 'YouTube Studio, Go live, Stream: copy the stream key. The first time, YouTube can take up to 24 hours to switch live streaming on.' },
    facebook: { name: 'Facebook', color: '#1877f2', mark: 'f', url: 'rtmps://live-api-s.facebook.com:443/rtmp/', where: 'https://www.facebook.com/live/producer', help: 'Facebook Live Producer, Streaming software: copy the stream key.' },
    twitch: { name: 'Twitch', color: '#9146ff', mark: 'T', url: 'rtmps://ingest.global-contribute.live-video.net:443/app', where: 'https://dashboard.twitch.tv/settings/stream', help: 'Twitch dashboard, Settings, Stream: copy the primary stream key.' },
    instagram: { name: 'Instagram', color: '#d62976', mark: 'I', url: '', where: 'https://www.instagram.com', help: 'On a computer: Instagram, Create, Live video. Copy the stream URL and the key. The key is new every time.' },
    kick: { name: 'Kick', color: '#1f9d2f', mark: 'K', url: '', where: 'https://dashboard.kick.com', help: 'Kick creator dashboard, Stream key: copy both the stream URL and the key.' },
    tiktok: { name: 'TikTok', color: '#25232f', mark: 't', url: '', where: 'https://www.tiktok.com/live/producer', help: 'TikTok gives a server URL and key only to some accounts. If yours has one, paste both here.' },
    custom: { name: 'My server', color: '#4a5270', mark: '•', url: '', help: 'Any RTMP, RTMPS or SRT address: your own server, LinkedIn, X, or another service.' },
  };
  const LOOKS = [['none', 'Natural', ''], ['soft', 'Soft skin', 'blur(1.2px) brightness(1.08)'], ['warm', 'Warm', 'sepia(.45) saturate(1.4)'], ['cool', 'Cool', 'hue-rotate(190deg) saturate(.7)'], ['vivid', 'Vivid', 'saturate(2)'], ['crisp', 'Crisp', 'contrast(1.6)'], ['mono', 'Black and white', 'grayscale(1)']];
  const MIC = '<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>', MICOFF = '<svg viewBox="0 0 24 24"><path d="M9 9V6a3 3 0 0 1 6 0v5M5.5 11.5a6.5 6.5 0 0 0 10.5 5M18.5 11.5q0 1-.3 2M12 18v3M4 4l16 16"/></svg>';
  const WARN = '<svg viewBox="0 0 24 24"><path d="M12 3.5 2.5 20h19zM12 10v4.5M12 17.4v.1"/></svg>';

  let S = null, open = '', source = 'camera', chatOn = false, seq = 0;
  const waiting = new Map();
  const call = (name, args = {}) => new Promise((ok, no) => { const id = ++seq; waiting.set(id, { ok, no }); window.DWLive.call(id, name, JSON.stringify(args)); });
  const act = (name, args) => call(name, args).catch((e) => { toast(e.message); throw e; });
  const go = (name, args) => { act(name, args).catch(() => {}); };
  let tt; const toast = (t) => { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => el.classList.remove('on'), 3200); };
  const clock = (s) => { const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
  const mbps = (b) => `${(b / 1e6).toFixed(1)} Mbps`;
  const size = (b) => b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`;
  const suggested = (h, f) => h >= 1080 ? (f > 30 ? 6000 : 4500) : h >= 720 ? (f > 30 ? 4000 : 2500) : 1200;

  // ---------- the main screen ----------
  function html(el, h) { if (el.__h !== h) { el.__h = h; el.innerHTML = h; } }
  function text(el, t) { if (el.textContent !== t) el.textContent = t; }

  function draw() {
    const E = S.engine, P = S.phone, ins = S.insets || [0, 0, 0, 0];
    ['--t', '--r', '--b', '--l'].forEach((k, i) => document.documentElement.style.setProperty(k, `${ins[i]}px`));
    if (window.DWTranslate && DWTranslate.get() !== S.lang) DWTranslate.set(S.lang);
    $('#cover').classList.toggle('hidden', S.allowed);
    $('#ui').classList.toggle('hidden', !S.allowed);
    if (E.on || E.recording) source = E.source;
    const links = Object.values(E.links), up = links.filter((l) => l.state === 'live').length;
    const st = $('#status'); st.className = `pill${E.on ? (up ? ' live' : ' wait') : E.recording ? ' live' : ''}`;
    text($('#statusText'), E.on ? (up ? 'LIVE' : 'Connecting…') : E.recording ? 'REC' : E.ready ? 'Ready' : 'Starting the camera…');
    text($('#clock'), (E.on && up) || E.recording ? clock(E.seconds) : '');
    // Health: how much of the wanted quality gets through right now.
    $('#health').classList.toggle('hidden', !E.on);
    const part = E.bitrate / Math.max(1, E.maxBitrate), level = !up ? 0 : part > .8 ? 3 : part > .45 ? 2 : 1;
    $$('#health .bars b').forEach((b, i) => { b.style.background = i < level ? (level === 3 ? 'var(--good)' : level === 2 ? 'var(--warn)' : 'var(--live)') : ''; });
    const now = Math.max(0, ...links.map((l) => l.bps)); text($('#rate'), up ? (now / 1e6).toFixed(1) : '–');

    const on = S.targets.filter((t) => t.on);
    html($('#places'), on.map((t) => { const p = PLACES[t.kind] || PLACES.custom, l = E.links[t.id]; return `<button class="chip" data-t="${t.id}"><span class="mark" style="background:${p.color}" data-no-translate>${p.mark}</span><span data-no-translate>${esc(t.name)}</span>${l ? `<span class="st ${l.state}"></span>` : ''}</button>`; }).join('')
      + (E.on ? '' : `<button class="chip add" data-t="">${on.length ? '' : ''}<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg><span>${on.length ? 'Platforms' : 'Choose where to go live'}</span></button>`));

    const tips = [];
    if (E.problem) tips.push(E.problem);
    if (E.on && E.scene !== 'live') tips.push('Viewers see your cover. The sound is off.');
    if (E.on && !E.mic) tips.push('Your microphone is off');
    if (P.net === 'none' && E.on) tips.push('No internet. Reconnecting as soon as it’s back.');
    else if (P.net === 'mobile' && !E.on) tips.push(`On mobile data: about ${(S.settings.kbps * 0.45 / 1000 * Math.max(1, on.length)).toFixed(1)} GB an hour`);
    if (P.hot) tips.push('The phone is very hot. Lower the quality or let it cool.');
    if (!P.charging && P.battery >= 0 && P.battery <= 20) tips.push(`Battery at ${P.battery}%. Plug in the charger.`);
    html($('#note'), tips.slice(0, 2).map((t) => `<div class="tip">${WARN}<span>${esc(t)}</span></div>`).join(''));

    const cam = source === 'camera';
    for (const id of ['flip', 'torch', 'lookBtn']) $('#' + id).classList.toggle('hidden', !cam);
    $('#torch').classList.toggle('on', E.torch);
    $('#torch').classList.toggle('hidden', !cam || E.front);
    // The phone's own picture of itself would be a tunnel of screens, so say what is going on instead.
    $('#shared').classList.toggle('hidden', cam);
    if (!cam) { const busy = E.on || E.recording; text($('#sharedT'), busy ? 'Your screen is being shown' : 'Show your screen'); text($('#sharedP'), busy ? 'Open your game or app. The controls are in the notification.' : 'Everything on it is shown, notifications too, so turn on Do not disturb. The game’s sound comes along.');
      $('#shared').classList.toggle('pick', !busy); $('#shared .big').classList.toggle('hidden', !busy); $('#turnSeg').classList.toggle('hidden', busy); $('#smoothRow').classList.toggle('hidden', busy);
      $$('#turnSeg button').forEach((b) => b.classList.toggle('on', (b.dataset.up === 'true') === S.settings.portrait));
      $('#smooth').setAttribute('aria-checked', S.settings.fps === 60); $('#over').setAttribute('aria-checked', !!S.bubble); }
    $$('#src button').forEach((b) => b.classList.toggle('on', b.dataset.src === source));
    $$('#scenes button').forEach((b) => b.classList.toggle('on', b.dataset.scene === E.scene));
    html($('#mic'), E.mic ? MIC : MICOFF); $('#mic').classList.toggle('off', !E.mic);
    $('#chatBtn').classList.toggle('on', chatOn);
    $('#markBtn').disabled = !E.on && !E.recording;
    const b = $('#go'); b.classList.toggle('end', E.on || E.recording); text(b, E.on ? 'End' : E.recording ? 'Stop' : 'Go live'); b.disabled = !E.ready && !E.on;
    if (open === 'health') $('#sheetBody [data-stats]') && html($('#sheetBody [data-stats]'), stats());
    if (open === 'places') html($('#sheetBody [data-list]'), list());
  }

  // ---------- sheets ----------
  function sheet(name, title, body) {
    if (chatOn && open !== 'chat') hideChat();
    open = name; $('#sheetTitle').textContent = title; $('#sheetBody').innerHTML = body; $('#sheetBody').__h = null; $('#sheetBody').scrollTop = 0;
    $('#sheet').classList.add('on'); $('#back').classList.add('on');
  }
  function shut() { if (chatOn) hideChat(); open = ''; document.activeElement?.blur?.(); $('#sheet').classList.remove('on'); $('#back').classList.remove('on'); }
  const body = $('#sheetBody');
  const sw = (key, title, sub, on) => `<div class="row"><span class="tx"><b>${title}</b><small style="white-space:normal">${sub}</small></span><button class="sw" role="switch" aria-label="${title}" aria-checked="${!!on}" data-sw="${key}"></button></div>`;
  const seg = (key, opts, val) => `<div class="seg">${opts.map(([v, n]) => `<button data-set="${key}" data-v='${JSON.stringify(v)}' class="${v === val ? 'on' : ''}">${n}</button>`).join('')}</div>`;

  const STATE = { live: 'Live', connecting: 'Connecting…', retrying: 'Connection dropped, trying again…', failed: 'Not connected' };
  const list = () => S.targets.map((t) => { const p = PLACES[t.kind] || PLACES.custom, l = S.engine.links[t.id];
    return `<div class="row"><button class="pick" data-edit="${t.id}"><span class="mark" style="background:${p.color}" data-no-translate>${p.mark}</span><span class="tx"><b data-no-translate>${esc(t.name)}</b><small>${l ? (l.error && l.state === 'failed' ? esc(l.error) : STATE[l.state] || '') : t.key ? `<span data-no-translate>${esc(t.key)}</span>` : 'Ready to use'}</small></span></button>${l?.state === 'failed' ? `<button class="btn soft" style="height:44px;padding:0 16px" data-again="${t.id}">Try again</button>` : S.engine.on ? '' : `<button class="sw" role="switch" aria-label="${esc(t.name)}" aria-checked="${t.on}" data-turn="${t.id}"></button>`}</div>`; }).join('');
  function places() {
    sheet('places', 'Where to go live', `<p class="sub">Up to 4 at the same time, straight from this phone. Each one needs its own upload speed. Needs the internet.</p><div data-list>${list()}</div>${S.engine.on ? '' : `<p class="sub" style="margin:18px 2px 10px">Add a platform</p><div class="grid">${Object.entries(PLACES).map(([k, p]) => `<button data-add="${k}"><span class="mark" style="background:${p.color}" data-no-translate>${p.mark}</span>${p.name}</button>`).join('')}</div>`}`);
  }
  function edit(kind, t) {
    const p = PLACES[kind] || PLACES.custom;
    sheet('edit', t ? t.name : p.name, `<p class="sub">${p.help}</p>${p.where ? `<button class="btn soft wide" data-web="${p.where}" style="margin-bottom:18px">Open the page with my key</button>` : ''}
      <label class="f"><span>Name</span><input type="text" id="fName" maxlength="40" value="${esc(t ? t.name : p.name)}"></label>
      <label class="f"><span>Server address</span><input type="url" id="fUrl" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="rtmps://" value="${esc(t ? t.url : p.url)}"></label>
      <label class="f"><span>Stream key</span><input type="password" id="fKey" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${t?.key ? 'Saved. Paste a new one to change it.' : 'Paste it here'}"></label>
      <p class="err" id="fErr" role="alert"></p><p class="sub">The key stays on this phone, locked by Android. Anyone who has it can stream to your channel, so don’t share it.</p>
      <div class="${t ? 'two' : ''}">${t ? '<button class="btn soft" id="fDel">Remove</button>' : ''}<button class="btn wide" id="fSave">Save</button></div>`);
    $('#fKey').oninput = $('#fUrl').oninput = () => { $('#fErr').textContent = ''; };
    $('#fSave').onclick = async () => { try { await call('target', { id: t?.id || '', kind, name: $('#fName').value, url: $('#fUrl').value, key: $('#fKey').value }); $('#fKey').value = ''; setTimeout(places, 90); } catch (e) { $('#fErr').textContent = e.message; } };
    if (t) $('#fDel').onclick = async () => { await act('remove', { id: t.id }); setTimeout(places, 90); };
  }
  function settings() {
    const s = S.settings, busy = S.engine.on || S.engine.recording;
    sheet('settings', 'Quality and settings', `${busy ? '<p class="sub">Size and quality can be changed after you end the stream.</p>' : `<div class="f"><span>Shape</span>${seg('portrait', [[true, 'Vertical'], [false, 'Horizontal']], s.portrait)}</div>
      <div class="f"><span>Quality</span>${seg('height', [[480, '480p'], [720, '720p'], [1080, '1080p']], s.height)}</div>
      <div class="f"><span>Frames per second</span>${seg('fps', [[30, '30, for talking'], [60, '60, for games']], s.fps)}</div>
      <div class="f"><span>Upload speed to use<span class="num" id="kb" data-no-translate>${mbps(s.kbps * 1000)}</span></span><input type="range" min="500" max="9000" step="250" value="${s.kbps}" data-range="kbps" aria-label="Upload speed to use"></div>`}
      ${sw('auto', 'Adjust to the internet', 'Lowers the quality for a while when the network is slow, instead of stopping', s.auto)}
      ${sw('record', 'Save a copy on this phone', `The full video goes to your gallery. ${size(S.phone.free)} free.`, s.record)}
      ${sw('steady', 'Steady picture', 'Takes the shake out while you walk', s.steady)}
      ${busy ? '' : '<button class="btn soft wide" id="recOnly" style="margin-top:16px">Only record, don’t go live</button>'}`);
    if (!busy) $('#recOnly').onclick = () => { shut(); go('go', { live: false, source }); };
  }
  function looks() {
    sheet('looks', 'Look', `<div class="grid looks">${LOOKS.map(([id, n, f]) => `<button data-look="${id}" class="${S.settings.look === id ? 'on' : ''}"><i style="filter:${f || 'none'}"></i>${n}</button>`).join('')}</div><div class="f"><span>Brightness</span><input type="range" min="-10" max="10" step="1" value="0" data-range="light" aria-label="Brightness"></div>`);
  }
  function titles() {
    const s = S.settings;
    sheet('titles', 'Title and logo', `<label class="f"><span>Title</span><input type="text" id="tTitle" maxlength="60" placeholder="Friday night with Asha" value="${esc(s.title)}"></label>
      <label class="f"><span>Second line</span><input type="text" id="tSub" maxlength="80" placeholder="Your channel, sponsor or today’s goal" value="${esc(s.sub)}"></label>
      <div class="f"><span>Place</span>${seg('corner', [['bottom', 'Bottom'], ['top', 'Top']], s.corner)}</div>
      <div class="f"><span>“Starting soon” countdown</span>${seg('wait', [[0, 'Off'], [2, '2 min'], [5, '5 min'], [10, '10 min']], s.wait)}</div>
      <div class="${s.logo ? 'two' : ''}"><button class="btn soft wide" id="logoPick">${s.logo ? 'Change the logo' : 'Add your logo'}</button>${s.logo ? '<button class="btn soft" id="logoDel">Remove</button>' : ''}</div>`);
    const send = () => go('set', { title: $('#tTitle').value, sub: $('#tSub').value });
    $('#tTitle').onchange = send; $('#tSub').onchange = send;
    $('#logoPick').onclick = () => { shut(); go('logo'); };
    if (s.logo) $('#logoDel').onclick = () => { go('logo', { clear: true }); shut(); };
  }
  function sound() {
    const s = S.settings, E = S.engine;
    sheet('sound', 'Sound', `<div class="f"><span>Your voice<span class="num" data-val="micGain" data-no-translate>${Math.round(s.micGain * 100)}%</span></span><input type="range" min="0" max="2" step=".05" value="${s.micGain}" data-range="micGain" aria-label="Your voice"></div>
      <div class="f"><span>Game and app sound<span class="num" data-val="gameGain" data-no-translate>${Math.round(s.gameGain * 100)}%</span></span><input type="range" min="0" max="2" step=".05" value="${s.gameGain}" data-range="gameGain" aria-label="Game and app sound"></div>
      <p class="sub">Game sound comes along when you stream the screen. Some apps, like music and movie apps, don’t allow it.</p>
      <p class="sub" style="margin-bottom:4px">Microphone</p>${[{ id: 0, name: 'This phone', own: 1 }, ...E.mics].map((m) => `<button class="row" data-mic="${m.id}"><span class="tx"><b ${m.own ? '' : 'data-no-translate'}>${esc(m.name)}</b></span>${E.micId === m.id ? '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>' : ''}</button>`).join('')}
      <p class="sub" style="margin-top:12px">Plug in a wired or USB microphone and it shows up here.</p>`);
  }
  const stats = () => { const E = S.engine, frames = E.seconds * E.fps, lost = frames ? E.dropped / frames * 100 : 0;
    return `<div class="stats"><div><b class="num" data-no-translate>${mbps(E.bitrate)}</b><span>quality now</span></div><div><b class="num" data-no-translate>${E.height}p${E.fps}</b><span>picture</span></div><div><b class="num" data-no-translate>${lost < .05 ? '0' : lost.toFixed(1)}%</b><span>frames lost</span></div><div><b class="num" data-no-translate>${size(E.bytes)}</b><span>data used</span></div><div><b class="num" data-no-translate>${S.phone.battery}%</b><span>battery</span></div><div><b class="num" data-no-translate>${size(S.phone.free)}</b><span>phone storage free</span></div></div>
      <p class="sub">${E.bitrate < E.maxBitrate * .8 ? 'Your internet is slower than the quality you chose, so DropWave lowered it. It goes back up by itself.' : 'Your internet keeps up well.'}</p>`; };
  function health() { sheet('health', 'Stream health', `<div data-stats>${stats()}</div>`); }

  // Chat: the platform's own public chat page, placed by the app over the empty part of this sheet.
  function chat() {
    sheet('chat', 'Chat', `<label class="f" style="margin-bottom:10px"><input type="url" id="cLink" autocapitalize="off" autocomplete="off" spellcheck="false" placeholder="Link of your live video or channel" value="${esc(S.settings.link)}" aria-label="Link of your live video or channel"></label>
      <div id="cBox" style="height:${innerWidth > innerHeight ? Math.max(130, innerHeight - 170) : Math.round(innerHeight * .42)}px;border-radius:18px;background:rgba(255,255,255,.05);display:grid;place-items:center;text-align:center;padding:24px"><p class="sub" style="margin:0">Paste your YouTube live link, or your Twitch or Kick channel, to read the chat here.</p></div>
      <button class="btn soft wide" id="cShare" style="margin-top:12px">Share my live link</button>`);
    const show = () => setTimeout(() => { if (open !== 'chat') return; if (!S.canChat) { if (S.settings.link) toast('Chat works with YouTube, Twitch and Kick links'); return; } const r = $('#cBox').getBoundingClientRect(); chatOn = true; go('chat', { on: true, x: r.x, y: r.y, w: r.width, h: r.height }); }, 380);
    $('#cLink').onkeydown = (e) => { if (e.key === 'Enter') e.target.blur(); }; // closes the keyboard, which covers the chat
    $('#cLink').onchange = async () => { hideChat(); await act('set', { link: $('#cLink').value.trim() }); show(); };
    $('#cLink').onfocus = hideChat; $('#cLink').onblur = () => { if (S.canChat && !chatOn) show(); };
    $('#cShare').onclick = () => S.settings.link ? go('share', { text: `${S.settings.title ? S.settings.title + '\n' : ''}${S.settings.link}` }) : toast('Paste your live link first');
    show();
  }
  function hideChat() { if (chatOn) { chatOn = false; go('chat', { on: false }); } }

  function report(r) {
    const kept = r.max ? r.lowest / r.max : 1;
    sheet('report', r.platforms.length ? 'That’s a wrap' : 'Recording saved', `<div class="stats"><div><b class="num" data-no-translate>${clock(r.seconds)}</b><span>long</span></div>${r.platforms.length ? `<div><b class="num" data-no-translate>${size(r.bytes)}</b><span>data used</span></div><div><b class="num" data-no-translate>${mbps(r.lowest)}</b><span>lowest quality</span></div>` : ''}</div>
      ${r.platforms.map((p) => `<div class="row"><span class="st ${p.ok ? 'live' : 'failed'}" style="width:9px;height:9px;border-radius:50%"></span><span class="tx"><b data-no-translate>${esc(p.name)}</b><small>${p.ok ? 'Streamed' : 'Never connected. Check its key.'}</small></span></div>`).join('')}
      ${r.platforms.length && kept < .6 ? '<p class="sub" style="margin-top:14px">The internet was slow at times. Next time try 720p, or stand closer to the router.</p>' : ''}
      ${r.marks.length ? `<p class="sub" style="margin:16px 2px 8px">Moments you marked, ready for the video description</p><p class="num" data-no-translate style="margin:0 2px 14px;user-select:text">${r.marks.join(' · ')}</p>` : ''}
      <div class="${r.video && r.marks.length ? 'two' : ''}" style="margin-top:16px">${r.marks.length ? '<button class="btn soft wide" id="rCopy">Copy moments</button>' : ''}${r.video ? '<button class="btn wide" id="rVideo">Watch the video</button>' : ''}</div>`);
    if (r.marks.length) $('#rCopy').onclick = () => { go('copy', { text: ['0:00 Start', ...r.marks.map((m, i) => `${m} Moment ${i + 1}`)].join('\n') }); toast('Copied'); };
    if (r.video) $('#rVideo').onclick = () => go('video', { uri: r.video });
  }
  function sure() {
    const n = S.engine.on;
    sheet('sure', n ? 'End the stream?' : 'Stop recording?', `<p class="sub">${n ? 'Viewers will be disconnected on every platform.' : 'The video is saved in your gallery.'}</p><div class="two"><button class="btn soft" id="sNo">Keep going</button><button class="btn red" id="sYes">${n ? 'End stream' : 'Stop'}</button></div>`);
    $('#sNo').onclick = shut; $('#sYes').onclick = () => { shut(); go('stop'); };
  }

  // ---------- taps ----------
  $('#close').onclick = () => go('close'); $('#allow').onclick = () => go('allow');
  $('#setBtn').onclick = settings; $('#lookBtn').onclick = looks; $('#titleBtn').onclick = titles; $('#soundBtn').onclick = sound; $('#health').onclick = health; $('#chatBtn').onclick = chat;
  $('#places').onclick = (e) => { if (e.target.closest('.chip')) places(); };
  $('#flip').onclick = () => go('flip'); $('#torch').onclick = () => go('torch', { on: !S.engine.torch });
  $('#mic').onclick = () => go('mic', { on: !S.engine.mic });
  $('#markBtn').onclick = async () => { await act('mark'); toast(`Moment marked at ${clock(S.engine.seconds)}`); };
  $('#scenes').onclick = (e) => { const b = e.target.closest('button'); if (b) go('scene', { name: b.dataset.scene }); };
  $('#src').onclick = (e) => { const b = e.target.closest('button'); if (!b || b.dataset.src === source) return; if (S.engine.on || S.engine.recording) go('source', { source: b.dataset.src }); else { source = b.dataset.src; draw(); } };
  $('#turnSeg').onclick = (e) => { const b = e.target.closest('button'); if (b) go('set', { portrait: b.dataset.up === 'true' }); };
  $('#smooth').onclick = () => { const fps = S.settings.fps === 60 ? 30 : 60; go('set', { fps, kbps: suggested(S.settings.height, fps) }); };
  $('#over').onclick = () => go('bubble', { on: !S.bubble });
  $('#go').onclick = () => { if (S.engine.on || S.engine.recording) return sure(); if (!S.targets.some((t) => t.on)) return places(); go('go', { live: true, source }); };
  $('#sheetX').onclick = shut; $('#back').onclick = shut;

  body.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const d = b.dataset;
    if (d.add) edit(d.add); else if (d.edit) { if (!S.engine.on) { const t = S.targets.find((x) => x.id === d.edit); edit(t.kind, t); } }
    else if (d.turn) go('turn', { id: d.turn, on: b.getAttribute('aria-checked') !== 'true' });
    else if (d.again) go('again', { id: d.again }); else if (d.web) go('web', { url: d.web });
    else if (d.sw) { const on = b.getAttribute('aria-checked') !== 'true'; b.setAttribute('aria-checked', on); go('set', { [d.sw]: on }); }
    else if (d.look) { $$('[data-look]', body).forEach((x) => x.classList.toggle('on', x === b)); go('set', { look: d.look }); }
    else if (d.mic) { go('useMic', { id: +d.mic }); setTimeout(() => open === 'sound' && sound(), 120); }
    else if (d.set) {
      const v = JSON.parse(d.v), p = { [d.set]: v }; $$('button', b.parentNode).forEach((x) => x.classList.toggle('on', x === b));
      if (d.set === 'height' || d.set === 'fps') { const s = { ...S.settings, ...p }; p.kbps = suggested(s.height, s.fps); const r = $('[data-range=kbps]', body); r.value = p.kbps; $('#kb').textContent = mbps(p.kbps * 1000); }
      go('set', p);
    }
  });
  body.addEventListener('input', (e) => { const k = e.target.dataset.range; if (!k) return; const v = +e.target.value; if (k === 'light') return go('light', { level: v }); if (k === 'kbps') return void ($('#kb').textContent = mbps(v * 1000)); $(`[data-val=${k}]`, body).textContent = `${Math.round(v * 100)}%`; });
  body.addEventListener('change', (e) => { const k = e.target.dataset.range; if (k && k !== 'light') go('set', { [k]: +e.target.value }); });

  // On the picture itself: tap to focus, two fingers to zoom.
  const T = $('#touch'), fingers = new Map(); let far = 0, z0 = 1, z = 1, moved = false, zt;
  T.addEventListener('pointerdown', (e) => { fingers.set(e.pointerId, e); if (fingers.size === 1) moved = false; if (fingers.size === 2) { const [a, b] = [...fingers.values()]; far = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); z0 = S.engine.zoom || 1; moved = true; } });
  T.addEventListener('pointermove', (e) => { if (!fingers.has(e.pointerId)) return; fingers.set(e.pointerId, e); if (fingers.size !== 2 || source !== 'camera') return; const [a, b] = [...fingers.values()], n = Math.max(.5, z0 * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / far); if (Math.abs(n - z) < .04) return; z = n; go('zoom', { z }); });
  const lift = (e) => { const was = fingers.size; fingers.delete(e.pointerId); if (e.type === 'pointerup' && was === 1 && !moved && source === 'camera') { const r = $('#ring'); r.style.left = `${e.clientX}px`; r.style.top = `${e.clientY}px`; r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); go('focus', { x: e.clientX / innerWidth, y: e.clientY / innerHeight }); } };
  T.addEventListener('pointerup', lift); T.addEventListener('pointercancel', lift);

  // ---------- from the app ----------
  let zoomWas = 1;
  window.LiveUI = {
    state(s) { S = s; draw(); if (Math.abs(s.engine.zoom - zoomWas) > .01) { zoomWas = s.engine.zoom; const el = $('#zoomText'); el.textContent = `${zoomWas.toFixed(1)}×`; el.classList.add('on'); clearTimeout(zt); zt = setTimeout(() => el.classList.remove('on'), 700); } },
    reply(r) { const w = waiting.get(r.id); waiting.delete(r.id); if (w) r.ok ? w.ok(r.data) : w.no(new Error(r.error)); },
    ended(r) { report(r); }, say(o) { toast(o.text); },
    back() { if (!open) return false; if (open === 'edit') places(); else shut(); return true; },
  };
  call('ready').then((s) => window.LiveUI.state(s));
})();
