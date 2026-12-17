/* DropWave Hub file viewer: images, video, audio, PDF, text. Dependency-free, ES2019.
 * window.DWViewer = { kindOf, canView, open, close, srtToVtt }
 * PDF rendering loads vendor/pdfjs/pdf.min.mjs lazily (relative to the page). */
(function () {
  'use strict';

  var hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';

  var EXT = {
    image: 'png jpg jpeg jpe jfif gif webp bmp svg avif ico apng',
    video: 'mp4 m4v webm mov ogv mkv 3gp avi',
    audio: 'mp3 wav ogg oga m4a aac flac opus weba wma',
    pdf: 'pdf',
    text: 'txt md json csv log xml yml yaml ini js ts jsx tsx py java kt c cpp h cs go rs php rb sh ps1 bat css html sql srt vtt'
  };
  var EXTMAP = {};
  Object.keys(EXT).forEach(function (k) { EXT[k].split(' ').forEach(function (e) { EXTMAP[e] = k; }); });

  function extOf(name) {
    var m = /\.([A-Za-z0-9]+)\s*$/.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }

  function kindOf(name, mime) {
    var m = String(mime || '').toLowerCase().split(';')[0].trim();
    if (m) {
      if (m.indexOf('image/') === 0) return 'image';
      if (m.indexOf('video/') === 0) return 'video';
      if (m.indexOf('audio/') === 0) return 'audio';
      if (m === 'application/pdf') return 'pdf';
      if (m.indexOf('text/') === 0 || m === 'application/json' || m === 'application/xml' ||
          m === 'application/javascript' || m === 'application/x-yaml') return 'text';
    }
    return EXTMAP[extOf(name)] || 'other';
  }

  function canView(name, mime) { return kindOf(name, mime) !== 'other'; }

  function srtToVtt(text) {
    text = String(text == null ? '' : text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
    if (/^WEBVTT/.test(text)) return text + '\n';
    var out = ['WEBVTT', ''];
    text.split(/\n{2,}/).forEach(function (block) {
      var lines = block.split('\n');
      if (lines.length > 1 && /^\s*\d+\s*$/.test(lines[0]) && lines[1].indexOf('-->') >= 0) lines.shift();
      if (!lines.length || lines[0].indexOf('-->') < 0) return;
      lines[0] = lines[0].replace(/(\d),(\d{1,3})/g, '$1.$2');
      out.push(lines.join('\n'), '');
    });
    return out.join('\n');
  }

  if (!hasDom) {
    if (typeof module !== 'undefined') module.exports = { kindOf: kindOf, srtToVtt: srtToVtt };
    return;
  }

  /* ---------------------------------------------------------------- helpers */
  var doc = document;
  var CSS_ID = 'dwv-style';
  var MAX_TEXT = 2 * 1024 * 1024;

  function el(tag, cls, text) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  var ICONS = {
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    pin: '<path d="M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6"/>',
    share: '<path d="M12 3v12M7.5 7.5L12 3l4.5 4.5"/><path d="M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/>',
    download: '<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5"/><path d="M5 19h14"/>',
    prev: '<path d="M15 5l-7 7 7 7"/>',
    next: '<path d="M9 5l7 7-7 7"/>',
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
    pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
    vol: '<path d="M4 9.5v5h4l5 4v-13l-5 4z" fill="currentColor"/><path d="M16.5 9a4 4 0 010 6M19 6.5a7.5 7.5 0 010 11"/>',
    mute: '<path d="M4 9.5v5h4l5 4v-13l-5 4z" fill="currentColor"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    cc: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 10.2a2.2 2.2 0 100 3.6M17 10.2a2.2 2.2 0 100 3.6"/>',
    pip: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><rect x="12" y="12" width="7" height="5" rx="1" fill="currentColor"/>',
    full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    exitfull: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    fit: '<path d="M4 12h16M7 9l-3 3 3 3M17 9l3 3-3 3"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V6.5A2.5 2.5 0 0013.5 4h-7A2.5 2.5 0 004 6.5v7A2.5 2.5 0 006.5 16H8"/>',
    wrap: '<path d="M4 6h16M4 12h12a3 3 0 010 6h-4M4 18h4"/><path d="M13 16l-2 2 2 2"/>',
    note: '<path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5" fill="currentColor"/><circle cx="16.5" cy="16" r="2.5" fill="currentColor"/>',
    file: '<path d="M6 3h8l5 5v11a2 2 0 01-2 2H6a2 2 0 01-2-2V5a2 2 0 012-2z"/><path d="M14 3v5h5"/>',
    open: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4a2 2 0 01-2 2H6a2 2 0 01-2-2V8a2 2 0 012-2h4"/>',
    speed: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-5"/>'
  };
  function icon(name, size) {
    var s = size || 22;
    return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || '') + '</svg>';
  }
  function btn(cls, iconName, label, aria) {
    var b = el('button', 'dwv-btn ' + (cls || ''));
    b.type = 'button';
    b.innerHTML = icon(iconName);
    if (label) b.appendChild(el('span', 'dwv-btn-label', label));
    if (aria) b.setAttribute('aria-label', aria);
    return b;
  }
  function fmtTime(t) {
    if (!isFinite(t) || t < 0) t = 0;
    t = Math.floor(t);
    var h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function fmtSize(n) {
    if (!isFinite(n) || n == null || n <= 0) return '';
    var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
    return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + ' ' + u[i];
  }
  function baseName(n) { return String(n || '').replace(/\.[^.\/\\]*$/, '').toLowerCase(); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function escHtml(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* -------------------------------------------------------------------- CSS */
  var CSS = [
    '.dwv-root{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;background:rgba(11,13,20,.96);color:#eef0f7;',
    'font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;font-size:15px;line-height:1.4;',
    '-webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);opacity:0;transform:scale(.985);transition:opacity .18s ease,transform .18s ease;',
    '-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;overscroll-behavior:contain;touch-action:manipulation}',
    '.dwv-root.dwv-in{opacity:1;transform:none}',
    '.dwv-root *{box-sizing:border-box}',
    '.dwv-top{flex:none;display:flex;align-items:center;gap:8px;padding:calc(8px + env(safe-area-inset-top,0px)) calc(12px + env(safe-area-inset-right,0px)) 8px calc(12px + env(safe-area-inset-left,0px));min-height:56px}',
    '.dwv-titlebox{flex:1;min-width:0}',
    '.dwv-windowed{background:#0b0d14;-webkit-backdrop-filter:none;backdrop-filter:none;transform:none;transition:none}.dwv-windowed .dwv-top{min-height:44px;padding:4px 150px 4px 14px;-webkit-app-region:drag}.dwv-windowed .dwv-top button{-webkit-app-region:no-drag;min-height:34px;height:34px}.dwv-windowed .dwv-notebar{background:none;margin:0;padding:0 14px 8px}',
    '.dwv-pin[aria-pressed=true]{background:rgba(255,255,255,.2)}',
    '.dwv-title{font-weight:600;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.dwv-sub{display:flex;gap:8px;font-size:12px;color:rgba(238,240,247,.6);white-space:nowrap;overflow:hidden}',
    '.dwv-notebar{flex:none;margin:0 12px 8px;padding:9px 12px;border-radius:12px;background:rgba(255,255,255,.08);font-size:12.5px;line-height:1.35;color:rgba(238,240,247,.85)}.dwv-notebar[hidden]{display:none}',
    '.dwv-note{font-size:12px;color:rgba(238,240,247,.7);white-space:normal;line-height:1.3;margin-top:2px}',
    '.dwv-counter{flex:none;font-size:13px;color:rgba(238,240,247,.7);font-variant-numeric:tabular-nums;padding:0 4px}',
    '.dwv-btn{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:7px;min-width:40px;height:40px;padding:0 10px;border:0;border-radius:12px;',
    'background:rgba(255,255,255,.08);color:inherit;font:inherit;font-size:14px;font-weight:600;cursor:pointer;transition:background .15s,transform .1s}',
    '.dwv-btn:hover{background:rgba(255,255,255,.15)}',
    '.dwv-btn:active{transform:scale(.94)}',
    '.dwv-btn:focus-visible,.dwv-player:focus-visible{outline:2px solid var(--accent,#6d5dfc);outline-offset:2px}',
    '.dwv-btn.dwv-on{background:var(--accent,#6d5dfc);color:#fff}',
    '.dwv-btn.dwv-primary{background:var(--accent,#6d5dfc);color:#fff}',
    '.dwv-btn.dwv-primary:hover{filter:brightness(1.1);background:var(--accent,#6d5dfc)}',
    '.dwv-btn[disabled]{opacity:.4;cursor:default}',
    '.dwv-stage{position:relative;flex:1;min-height:0;overflow:hidden;display:flex;align-items:center;justify-content:center}',
    '.dwv-arrow{position:absolute;top:50%;margin-top:-24px;width:48px;height:48px;border-radius:50%;background:rgba(255,255,255,.1);z-index:5;display:none}',
    '.dwv-arrow.dwv-l{left:calc(14px + env(safe-area-inset-left,0px))}',
    '.dwv-arrow.dwv-r{right:calc(14px + env(safe-area-inset-right,0px))}',
    '@media (min-width:760px) and (hover:hover){.dwv-arrow{display:inline-flex}}',
    '.dwv-arrow[hidden]{display:none!important}',
    '.dwv-view{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;animation:dwv-fade .18s ease}',
    '@keyframes dwv-fade{from{opacity:0}to{opacity:1}}',
    /* image */
    '.dwv-imgwrap{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;touch-action:none;overflow:hidden;cursor:grab}',
    '.dwv-imgwrap.dwv-zoomed{cursor:grabbing}',
    '.dwv-img{max-width:100%;max-height:100%;object-fit:contain;will-change:transform;transform-origin:50% 50%;user-select:none;-webkit-user-drag:none;border-radius:2px;box-shadow:0 10px 40px rgba(0,0,0,.45)}',
    '.dwv-img.dwv-anim{transition:transform .22s cubic-bezier(.2,.8,.2,1)}',
    '.dwv-thumbs{flex:none;display:flex;gap:8px;justify-content:safe center;overflow-x:auto;padding:8px calc(12px + env(safe-area-inset-right,0px)) calc(10px + env(safe-area-inset-bottom,0px)) calc(12px + env(safe-area-inset-left,0px));scrollbar-width:none}',
    '.dwv-thumbs::-webkit-scrollbar{display:none}',
    '.dwv-thumb{flex:none;width:52px;height:52px;border-radius:10px;overflow:hidden;border:2px solid transparent;padding:0;background:rgba(255,255,255,.08);cursor:pointer;opacity:.6;transition:opacity .15s,border-color .15s}',
    '.dwv-thumb img{width:100%;height:100%;object-fit:cover;display:block}',
    '.dwv-thumb.dwv-cur{border-color:var(--accent,#6d5dfc);opacity:1}',
    /* player */
    '.dwv-player{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000;outline:0}',
    '.dwv-player.dwv-audio{background:transparent}',
    '.dwv-video{max-width:100%;max-height:100%;width:100%;height:100%;object-fit:contain;background:#000}',
    '.dwv-big{position:absolute;left:50%;top:50%;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;border:0;background:rgba(0,0,0,.55);color:#fff;display:flex;align-items:center;justify-content:center;cursor:pointer;',
    '-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);transition:opacity .18s,transform .18s}',
    '.dwv-big svg{width:34px;height:34px;margin-left:4px}',
    '.dwv-big.dwv-hide{opacity:0;pointer-events:none;transform:scale(.8)}',
    '.dwv-ctrl{position:absolute;left:0;right:0;bottom:0;padding:34px calc(12px + env(safe-area-inset-right,0px)) calc(8px + env(safe-area-inset-bottom,0px)) calc(12px + env(safe-area-inset-left,0px));',
    'background:linear-gradient(transparent,rgba(0,0,0,.75));transition:opacity .2s;z-index:3}',
    '.dwv-audio .dwv-ctrl{position:static;background:none;width:100%;max-width:560px;padding:0 4px}',
    '.dwv-player.dwv-idle:not(.dwv-audio) .dwv-ctrl{opacity:0;pointer-events:none}',
    '.dwv-player.dwv-idle{cursor:none}',
    '.dwv-bar{position:relative;height:28px;display:flex;align-items:center;cursor:pointer;touch-action:none}',
    '.dwv-track{position:relative;flex:1;height:5px;border-radius:3px;background:rgba(255,255,255,.22);transition:height .12s}',
    '.dwv-bar:hover .dwv-track,.dwv-bar.dwv-drag .dwv-track{height:7px}',
    '.dwv-buf,.dwv-prog{position:absolute;left:0;top:0;bottom:0;border-radius:3px;width:0}',
    '.dwv-buf{background:rgba(255,255,255,.28)}',
    '.dwv-prog{background:var(--accent,#6d5dfc)}',
    '.dwv-knob{position:absolute;top:50%;width:14px;height:14px;margin:-7px 0 0 -7px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.5);left:0;transform:scale(.9)}',
    '.dwv-bar:hover .dwv-knob,.dwv-bar.dwv-drag .dwv-knob{transform:scale(1.2)}',
    '.dwv-row{display:flex;align-items:center;gap:4px;position:relative}',
    '.dwv-row .dwv-btn{background:transparent;min-width:40px;padding:0 8px}',
    '.dwv-row .dwv-btn:hover{background:rgba(255,255,255,.14)}',
    '.dwv-row .dwv-btn.dwv-on{background:var(--accent,#6d5dfc)}',
    '.dwv-time{font-size:13px;color:rgba(238,240,247,.85);font-variant-numeric:tabular-nums;padding:0 6px;display:flex;gap:4px;white-space:nowrap}',
    '.dwv-spacer{flex:1}',
    '.dwv-vol{width:78px;display:none;accent-color:var(--accent,#6d5dfc);margin:0 4px}',
    '@media (hover:hover) and (min-width:600px){.dwv-vol{display:block}}',
    '.dwv-menu{position:absolute;right:0;bottom:54px;min-width:170px;max-width:min(300px,86vw);padding:6px;border-radius:14px;background:rgba(24,27,40,.98);border:1px solid rgba(255,255,255,.1);box-shadow:0 12px 40px rgba(0,0,0,.5);z-index:6;max-height:50vh;overflow:auto}',
    '.dwv-menu[hidden]{display:none}',
    '.dwv-mi{display:flex;align-items:center;gap:10px;width:100%;min-height:40px;padding:0 12px;border:0;border-radius:9px;background:none;color:inherit;font:inherit;font-size:14px;text-align:left;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
    '.dwv-mi:hover{background:rgba(255,255,255,.1)}',
    '.dwv-mi.dwv-sel{color:var(--accent,#6d5dfc);font-weight:700}',
    '.dwv-mi.dwv-sel::before{content:"\\2713";width:14px}',
    '.dwv-mi:not(.dwv-sel)::before{content:"";width:14px}',
    '.dwv-card{display:flex;flex-direction:column;align-items:center;gap:6px;text-align:center;padding:28px 24px;max-width:min(560px,92vw)}',
    '.dwv-glyph{width:132px;height:132px;border-radius:32px;display:flex;align-items:center;justify-content:center;margin-bottom:14px;color:#fff;background:linear-gradient(135deg,var(--accent,#6d5dfc),#b45cf2);box-shadow:0 18px 50px rgba(109,93,252,.35)}',
    '.dwv-card .dwv-cname{font-size:18px;font-weight:700;word-break:break-word}',
    '.dwv-card .dwv-csize{font-size:13px;color:rgba(238,240,247,.6);margin-bottom:12px}',
    '.dwv-audiobox{display:flex;flex-direction:column;align-items:center;width:100%}',
    '.dwv-msg{position:absolute;left:0;right:0;top:50%;transform:translateY(-50%);text-align:center;padding:20px;z-index:2;pointer-events:none;color:rgba(238,240,247,.85)}',
    '.dwv-msg .dwv-btn{pointer-events:auto;margin-top:14px}',
    '.dwv-spin{position:absolute;left:50%;top:50%;width:36px;height:36px;margin:-18px;border:3px solid rgba(255,255,255,.2);border-top-color:var(--accent,#6d5dfc);border-radius:50%;animation:dwv-rot .8s linear infinite;pointer-events:none}',
    '@keyframes dwv-rot{to{transform:rotate(360deg)}}',
    /* pdf / text */
    '.dwv-tools{flex:none;display:flex;align-items:center;gap:6px;justify-content:center;padding:6px 12px;background:rgba(255,255,255,.04);border-bottom:1px solid rgba(255,255,255,.06);position:relative;z-index:2;width:100%}',
    '.dwv-tools .dwv-pgs{display:flex;gap:5px;font-size:13px;color:rgba(238,240,247,.8);min-width:90px;justify-content:center;font-variant-numeric:tabular-nums}',
    '.dwv-col{position:absolute;inset:0;display:flex;flex-direction:column}',
    '.dwv-scroll{flex:1;min-height:0;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-x pan-y pinch-zoom;user-select:text;-webkit-user-select:text}',
    '.dwv-pages{display:flex;flex-direction:column;align-items:center;gap:12px;padding:14px 0 calc(24px + env(safe-area-inset-bottom,0px));min-width:min-content}',
    '.dwv-page{position:relative;background:#fff;box-shadow:0 6px 26px rgba(0,0,0,.45);flex:none}',
    '.dwv-page canvas{display:block;width:100%;height:100%}',
    '.dwv-code{margin:0;padding:12px calc(12px + env(safe-area-inset-right,0px)) calc(24px + env(safe-area-inset-bottom,0px)) calc(8px + env(safe-area-inset-left,0px));font:13px/1.55 ui-monospace,SFMono-Regular,Menlo,Consolas,"Liberation Mono",monospace;min-width:min-content;tab-size:4}',
    '.dwv-ln{display:flex;align-items:flex-start}',
    '.dwv-n{flex:none;width:4.2em;padding-right:1em;text-align:right;color:rgba(238,240,247,.35);user-select:none;-webkit-user-select:none}',
    '.dwv-t{flex:1;min-width:0;white-space:pre;color:#e4e7f2}',
    '.dwv-wrapon .dwv-t{white-space:pre-wrap;word-break:break-word}',
    '.dwv-str{color:#9be08f}.dwv-cmt{color:#7f879f;font-style:italic}.dwv-num{color:#f2b36b}',
    '.dwv-frame{width:100%;height:100%;border:0;background:#fff}',
    '.dwv-toast{position:absolute;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);background:rgba(30,33,48,.96);border:1px solid rgba(255,255,255,.12);padding:9px 16px;border-radius:12px;font-size:14px;z-index:9}',
    '@media (max-width:480px){.dwv-top .dwv-btn-label{display:none}.dwv-top .dwv-btn.dwv-save .dwv-btn-label{display:inline}.dwv-tools .dwv-btn{min-width:38px}}',
    '@media (prefers-reduced-motion:reduce){.dwv-root,.dwv-view,.dwv-img.dwv-anim{transition:none;animation:none}}'
  ].join('');

  function injectCss() {
    if (doc.getElementById(CSS_ID)) return;
    var st = el('style');
    st.id = CSS_ID;
    st.textContent = CSS;
    (doc.head || doc.documentElement).appendChild(st);
  }

  /* ------------------------------------------------------------------ state */
  var S = null; // { items, index, opts, root, ... }

  function revokeAll(list) {
    while (list.length) { try { URL.revokeObjectURL(list.pop()); } catch (e) { /* ignore */ } }
  }

  /* ------------------------------------------------------------------ views */
  // Each view builder gets (host, item, ctx) and returns { destroy(), api{...} }.
  // ctx: { downloadBtn(parent), size }

  function messageBox(host, text, withDownload, item) {
    var m = el('div', 'dwv-msg');
    m.appendChild(el('div', '', text));
    if (withDownload && S && S.opts.onDownload) {
      var b = el('button', 'dwv-btn dwv-primary');
      b.type = 'button';
      b.innerHTML = icon('download');
      b.appendChild(el('span', 'dwv-btn-label', S.opts.saveLabel || 'Download'));
      b.onclick = function () { S.opts.onDownload(item); };
      m.appendChild(b);
    }
    host.appendChild(m);
    return m;
  }

  /* image ------------------------------------------------------------- */
  function viewImage(host, item) {
    var wrap = el('div', 'dwv-imgwrap');
    var img = el('img', 'dwv-img');
    img.alt = item.name || '';
    img.draggable = false;
    var spin = el('div', 'dwv-spin');
    host.appendChild(wrap);
    host.appendChild(spin);
    wrap.appendChild(img);
    img.onload = function () { spin.remove(); };
    img.onerror = function () {
      spin.remove(); img.style.display = 'none';
      messageBox(host, "Can't show this image here.", true, item);
    };
    img.src = item.url;

    var s = 1, x = 0, y = 0;
    var ptrs = {}, nptr = 0;
    var gest = null, lastTap = null, pinch = null;

    function bounds() {
      var iw = img.offsetWidth * s, ih = img.offsetHeight * s;
      return { x: Math.max(0, (iw - wrap.clientWidth) / 2), y: Math.max(0, (ih - wrap.clientHeight) / 2) };
    }
    function fix() {
      var b = bounds();
      x = clamp(x, -b.x, b.x); y = clamp(y, -b.y, b.y);
      if (s <= 1.001) { s = 1; x = 0; y = 0; }
    }
    function apply(anim) {
      img.classList.toggle('dwv-anim', !!anim);
      img.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0) scale(' + s + ')';
      wrap.classList.toggle('dwv-zoomed', s > 1);
    }
    function zoomAt(ns, px, py, anim) {
      ns = clamp(ns, 1, 8);
      var r = wrap.getBoundingClientRect();
      var cx = px - r.left - r.width / 2, cy = py - r.top - r.height / 2;
      var k = ns / s;
      x = cx - (cx - x) * k; y = cy - (cy - y) * k;
      s = ns; fix(); apply(anim);
    }
    function centre() { var r = wrap.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }

    function dist() {
      var k = Object.keys(ptrs), a = ptrs[k[0]], b = ptrs[k[1]];
      return { d: Math.hypot(a.x - b.x, a.y - b.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
    wrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      ptrs[e.pointerId] = { x: e.clientX, y: e.clientY }; nptr++;
      try { wrap.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
      if (nptr === 2) { var d = dist(); pinch = { d: d.d, s: s, mx: d.mx, my: d.my }; gest = null; }
      else if (nptr === 1) gest = { sx: e.clientX, sy: e.clientY, t: Date.now(), dx: 0, dy: 0, moved: false, type: e.pointerType };
    });
    wrap.addEventListener('pointermove', function (e) {
      var p = ptrs[e.pointerId]; if (!p) return;
      var dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX; p.y = e.clientY;
      if (nptr === 2 && pinch) {
        var d = dist();
        zoomAt(pinch.s * d.d / pinch.d, d.mx, d.my);
        x += d.mx - pinch.mx; y += d.my - pinch.my; fix(); apply();
        pinch.mx = d.mx; pinch.my = d.my;
        return;
      }
      if (nptr !== 1 || !gest) return;
      gest.dx = e.clientX - gest.sx; gest.dy = e.clientY - gest.sy;
      if (Math.abs(gest.dx) + Math.abs(gest.dy) > 8) gest.moved = true;
      if (s > 1) { x += dx; y += dy; fix(); apply(); }
      else if (gest.type !== 'mouse' && gest.moved) {
        if (!gest.axis) gest.axis = Math.abs(gest.dx) > Math.abs(gest.dy) ? 'x' : 'y';
        if (gest.axis === 'x') { x = gest.dx * 0.7; y = 0; } else { x = 0; y = Math.max(0, gest.dy); }
        apply();
      }
    });
    function up(e) {
      if (!ptrs[e.pointerId]) return;
      delete ptrs[e.pointerId]; nptr = Math.max(0, nptr - 1);
      if (pinch) { if (nptr < 2) pinch = null; if (s <= 1.001) { s = 1; x = y = 0; apply(true); } gest = null; return; }
      var g = gest; gest = null;
      if (!g || e.type === 'pointercancel') { if (s <= 1) { x = y = 0; apply(true); } return; }
      var now = Date.now();
      if (s <= 1 && g.moved && g.type !== 'mouse') {
        var ax = Math.abs(g.dx), ay = Math.abs(g.dy);
        if (g.axis === 'x' && ax > 60 && S) {
          if (g.dx < 0 && S.index < S.items.length - 1) { go(1); return; }
          if (g.dx > 0 && S.index > 0) { go(-1); return; }
        } else if (g.axis === 'y' && g.dy > 90 && ay > ax) { close(); return; }
        x = y = 0; apply(true); return;
      }
      if (!g.moved && now - g.t < 350) {
        if (lastTap && now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 34) {
          lastTap = null;
          if (s > 1) { s = 1; x = y = 0; apply(true); } else zoomAt(2.5, e.clientX, e.clientY, true);
        } else lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    }
    wrap.addEventListener('pointerup', up);
    wrap.addEventListener('pointercancel', up);
    wrap.addEventListener('wheel', function (e) {
      e.preventDefault();
      var f = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018));
      if (e.deltaMode === 1) f = Math.exp(-e.deltaY * 0.05);
      zoomAt(s * f, e.clientX, e.clientY);
    }, { passive: false });

    return {
      destroy: function () { img.onload = img.onerror = null; img.removeAttribute('src'); },
      zoomBy: function (f) { var c = centre(); zoomAt(s * f, c.x, c.y, true); },
      resetZoom: function () { s = 1; x = y = 0; apply(true); },
      isZoomed: function () { return s > 1; }
    };
  }

  /* video / audio ------------------------------------------------------- */
  var SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];

  function viewMedia(host, item, kind) {
    var isVideo = kind === 'video';
    var urls = [];
    var player = el('div', 'dwv-player' + (isVideo ? '' : ' dwv-audio'));
    player.tabIndex = 0;
    var media = el(isVideo ? 'video' : 'audio', isVideo ? 'dwv-video' : '');
    media.setAttribute('playsinline', '');
    media.setAttribute('webkit-playsinline', '');
    media.playsInline = true;
    media.preload = 'metadata';
    media.crossOrigin = null;
    var speed = parseFloat(lsGet('dwv_speed'));
    if (!(speed >= 0.25 && speed <= 4)) speed = 1;

    var box = player;
    if (!isVideo) {
      box = el('div', 'dwv-audiobox');
      var card = el('div', 'dwv-card');
      var glyph = el('div', 'dwv-glyph'); glyph.innerHTML = icon('note', 64);
      card.appendChild(glyph);
      card.appendChild(el('div', 'dwv-cname', item.name || ''));
      var sz = fmtSize(item.size);
      if (sz) card.appendChild(el('div', 'dwv-csize', sz));
      box.appendChild(card);
      player.appendChild(box);
      media.style.display = 'none';
    }
    player.appendChild(media);

    var big = el('button', 'dwv-big'); big.type = 'button'; big.innerHTML = icon('play');
    big.setAttribute('aria-label', 'Play');
    if (isVideo) player.appendChild(big);

    var ctrl = el('div', 'dwv-ctrl');
    var bar = el('div', 'dwv-bar');
    var track = el('div', 'dwv-track');
    var buf = el('div', 'dwv-buf'), prog = el('div', 'dwv-prog'), knob = el('div', 'dwv-knob');
    track.appendChild(buf); track.appendChild(prog); track.appendChild(knob);
    bar.appendChild(track);
    ctrl.appendChild(bar);

    var row = el('div', 'dwv-row');
    var bPlay = btn('', 'play', '', 'Play');
    var bMute = btn('', 'vol', '', 'Mute');
    var vol = el('input', 'dwv-vol'); vol.type = 'range'; vol.min = 0; vol.max = 1; vol.step = 0.02; vol.value = 1;
    var time = el('div', 'dwv-time');
    var tCur = el('span', '', '0:00'), tSep = el('span', '', '/'), tTot = el('span', '', '0:00');
    time.appendChild(tCur); time.appendChild(tSep); time.appendChild(tTot);
    var bSpeed = btn('dwv-spd', 'speed', speed + 'x', 'Speed');
    var bCc = btn('', 'cc', '', 'Subtitles');
    var bPip = btn('', 'pip', '', 'Picture in picture');
    var bFull = btn('', 'full', '', 'Fullscreen');
    row.appendChild(bPlay); row.appendChild(bMute); row.appendChild(vol); row.appendChild(time);
    row.appendChild(el('div', 'dwv-spacer'));
    row.appendChild(bSpeed);
    if (isVideo) {
      row.appendChild(bCc);
      if (doc.pictureInPictureEnabled && media.requestPictureInPicture) row.appendChild(bPip);
      row.appendChild(bFull);
    }
    ctrl.appendChild(row);
    var menu = el('div', 'dwv-menu'); menu.hidden = true;
    row.appendChild(menu);
    (isVideo ? player : box).appendChild(ctrl);
    host.appendChild(player);
    var spin = el('div', 'dwv-spin');
    host.appendChild(spin);

    /* state sync */
    function setIcon(b, name) { b.innerHTML = icon(name); }
    function refresh() {
      var d = media.duration, t = media.currentTime;
      var f = isFinite(d) && d > 0 ? t / d : 0;
      prog.style.width = (f * 100) + '%';
      knob.style.left = (f * 100) + '%';
      tCur.textContent = fmtTime(t);
      tTot.textContent = fmtTime(d);
    }
    function refreshBuf() {
      var d = media.duration, b = media.buffered, end = 0;
      if (isFinite(d) && d > 0 && b && b.length) {
        for (var i = 0; i < b.length; i++) if (b.start(i) <= media.currentTime + 0.5 && b.end(i) >= end) end = b.end(i);
        buf.style.width = (end / d * 100) + '%';
      }
    }
    function refreshPlay() {
      var p = !media.paused && !media.ended;
      setIcon(bPlay, p ? 'pause' : 'play');
      bPlay.setAttribute('aria-label', p ? 'Pause' : 'Play');
      big.classList.toggle('dwv-hide', p);
      if (p) armIdle(); else { player.classList.remove('dwv-idle'); clearTimeout(idleT); }
    }
    function refreshVol() {
      setIcon(bMute, media.muted || media.volume === 0 ? 'mute' : 'vol');
      vol.value = media.muted ? 0 : media.volume;
    }
    media.addEventListener('timeupdate', refresh);
    media.addEventListener('durationchange', refresh);
    media.addEventListener('loadedmetadata', function () { refresh(); media.playbackRate = speed; });
    media.addEventListener('progress', refreshBuf);
    media.addEventListener('timeupdate', refreshBuf);
    media.addEventListener('play', refreshPlay);
    media.addEventListener('pause', refreshPlay);
    media.addEventListener('ended', refreshPlay);
    media.addEventListener('volumechange', refreshVol);
    media.addEventListener('waiting', function () { spin.style.display = ''; });
    ['playing', 'canplay', 'loadeddata'].forEach(function (n) { media.addEventListener(n, function () { spin.style.display = 'none'; }); });
    media.addEventListener('error', function () {
      spin.style.display = 'none';
      messageBox(host, "Can't play this file here.", true, item);
    });

    function toggle() {
      if (media.paused || media.ended) { var p = media.play(); if (p && p.catch) p.catch(function () { /* ignore */ }); }
      else media.pause();
    }
    function seekBy(d) {
      if (isFinite(media.duration)) media.currentTime = clamp(media.currentTime + d, 0, media.duration);
    }
    bPlay.onclick = toggle; big.onclick = toggle;
    bMute.onclick = function () { media.muted = !media.muted; if (!media.muted && media.volume === 0) media.volume = 0.6; };
    vol.oninput = function () { media.volume = parseFloat(vol.value); media.muted = media.volume === 0; };

    /* seek bar */
    function seekFromEvent(e) {
      var r = track.getBoundingClientRect();
      var f = clamp((e.clientX - r.left) / r.width, 0, 1);
      if (isFinite(media.duration)) { media.currentTime = f * media.duration; refresh(); }
    }
    var dragging = false;
    bar.addEventListener('pointerdown', function (e) {
      dragging = true; bar.classList.add('dwv-drag');
      try { bar.setPointerCapture(e.pointerId); } catch (er) { /* ignore */ }
      seekFromEvent(e);
    });
    bar.addEventListener('pointermove', function (e) { if (dragging) seekFromEvent(e); });
    function endDrag() { dragging = false; bar.classList.remove('dwv-drag'); }
    bar.addEventListener('pointerup', endDrag);
    bar.addEventListener('pointercancel', endDrag);

    /* speed */
    function setSpeed(v) { speed = v; media.playbackRate = v; lsSet('dwv_speed', String(v)); bSpeed.lastChild.textContent = v + 'x'; }
    media.playbackRate = speed;

    /* menus */
    var menuFor = null;
    function closeMenu() { menu.hidden = true; menuFor = null; }
    function openMenu(name, build, anchor) {
      if (menuFor === name) { closeMenu(); return; }
      menu.innerHTML = '';
      build(menu);
      menu.hidden = false; menuFor = name;
      var pr = row.getBoundingClientRect(), br = anchor.getBoundingClientRect();
      menu.style.right = Math.max(0, pr.right - br.right) + 'px';
    }
    function mi(parent, label, sel, fn) {
      var b = el('button', 'dwv-mi' + (sel ? ' dwv-sel' : ''), label);
      b.type = 'button';
      b.onclick = function (e) { e.stopPropagation(); fn(); closeMenu(); };
      parent.appendChild(b);
    }
    bSpeed.onclick = function (e) {
      e.stopPropagation();
      openMenu('speed', function (m) { SPEEDS.forEach(function (v) { mi(m, v + 'x', v === speed, function () { setSpeed(v); }); }); }, bSpeed);
    };
    player.addEventListener('pointerdown', function (e) { if (!menu.hidden && !menu.contains(e.target) && !bSpeed.contains(e.target) && !bCc.contains(e.target)) closeMenu(); });

    /* subtitles */
    var tracks = [], activeTrack = -1;
    function showTrack(i) {
      activeTrack = i;
      var list = media.textTracks;
      for (var k = 0; k < list.length; k++) list[k].mode = (k === i) ? 'showing' : 'disabled';
      bCc.classList.toggle('dwv-on', i >= 0);
    }
    function addTrack(label, vttText) {
      var u = URL.createObjectURL(new Blob([vttText], { type: 'text/vtt' }));
      urls.push(u);
      var t = doc.createElement('track');
      t.kind = 'subtitles'; t.label = label; t.src = u; t.srclang = 'en';
      media.appendChild(t);
      tracks.push(label);
      var idx = tracks.length - 1;
      showTrack(idx);
      t.addEventListener('load', function () { showTrack(idx); });
      return idx;
    }
    function loadSubText(label, text) { addTrack(label, srtToVtt(text)); }
    var autoSub = null;
    if (isVideo && S) {
      var bn = baseName(item.name);
      for (var i = 0; i < S.items.length; i++) {
        var it = S.items[i], ex = extOf(it.name);
        if (it !== item && (ex === 'vtt' || ex === 'srt') && baseName(it.name) === bn) { autoSub = it; break; }
      }
    }
    var autoLoaded = false, autoLoading = false;
    function ensureAuto(cb) {
      if (!autoSub || autoLoaded) return cb();
      if (autoLoading) return;
      autoLoading = true;
      fetch(autoSub.url).then(function (r) { return r.text(); }).then(function (t) {
        autoLoaded = true; autoLoading = false; loadSubText(autoSub.name, t); cb();
      }).catch(function () { autoSub = null; autoLoading = false; cb(); });
    }
    var picker = null;
    function pickFile() {
      if (!picker) {
        picker = el('input'); picker.type = 'file'; picker.accept = '.srt,.vtt'; picker.style.display = 'none';
        picker.onchange = function () {
          var f = picker.files && picker.files[0]; if (!f) return;
          var rd = new FileReader();
          rd.onload = function () { loadSubText(f.name, String(rd.result || '')); };
          rd.readAsText(f);
          picker.value = '';
        };
        player.appendChild(picker);
      }
      picker.click();
    }
    bCc.onclick = function (e) {
      e.stopPropagation();
      ensureAuto(function () {
        openMenu('cc', function (m) {
          mi(m, 'Off', activeTrack < 0, function () { showTrack(-1); });
          tracks.forEach(function (lbl, idx) { mi(m, lbl, activeTrack === idx, function () { showTrack(idx); }); });
          mi(m, 'Load subtitles…', false, pickFile);
        }, bCc);
      });
    };

    /* PiP + fullscreen */
    bPip.onclick = function () {
      try {
        if (doc.pictureInPictureElement) doc.exitPictureInPicture();
        else media.requestPictureInPicture();
      } catch (e) { /* ignore */ }
    };
    function fsEl() { return doc.fullscreenElement || doc.webkitFullscreenElement; }
    function toggleFs() {
      if (fsEl()) { (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); return; }
      var rq = player.requestFullscreen || player.webkitRequestFullscreen;
      if (rq) { try { var r = rq.call(player); if (r && r.catch) r.catch(function () { if (media.webkitEnterFullscreen) media.webkitEnterFullscreen(); }); } catch (e) { /* ignore */ } }
      else if (media.webkitEnterFullscreen) media.webkitEnterFullscreen();
    }
    bFull.onclick = toggleFs;
    function onFs() { setIcon(bFull, fsEl() ? 'exitfull' : 'full'); }
    doc.addEventListener('fullscreenchange', onFs);
    doc.addEventListener('webkitfullscreenchange', onFs);

    /* auto-hide */
    var idleT = null, idle = false;
    function armIdle() {
      clearTimeout(idleT);
      if (!isVideo) return;
      idleT = setTimeout(function () {
        if (!media.paused && menu.hidden) { idle = true; player.classList.add('dwv-idle'); }
      }, 2500);
    }
    function wake() { idle = false; player.classList.remove('dwv-idle'); if (!media.paused) armIdle(); }
    player.addEventListener('pointermove', wake);
    player.addEventListener('pointerdown', wake);
    var wasIdleOnTap = false;
    if (isVideo) {
      media.addEventListener('pointerdown', function () { wasIdleOnTap = idle; });
      media.addEventListener('click', function () {
        if (wasIdleOnTap) { wasIdleOnTap = false; return; }
        closeMenu(); toggle();
      });
      media.addEventListener('dblclick', toggleFs);
    }

    media.src = item.url;
    refreshPlay(); refreshVol();
    if (!isVideo) { spin.style.display = 'none'; }
    setTimeout(function () { try { player.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }, 30);

    return {
      destroy: function () {
        clearTimeout(idleT);
        doc.removeEventListener('fullscreenchange', onFs);
        doc.removeEventListener('webkitfullscreenchange', onFs);
        try { if (fsEl()) (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc); } catch (e) { /* ignore */ }
        try { if (doc.pictureInPictureElement === media) doc.exitPictureInPicture(); } catch (e) { /* ignore */ }
        try { media.pause(); media.removeAttribute('src'); media.load(); } catch (e) { /* ignore */ }
        revokeAll(urls);
      },
      toggle: toggle,
      seekBy: seekBy
    };
  }

  /* pdf ------------------------------------------------------------------ */
  var pdfLibPromise = null;
  var pdfBase = null; // set by DWViewer.setPdfBase() where vendor/ isn't next to the page (PC app)
  function loadPdfJs() {
    if (pdfLibPromise) return pdfLibPromise;
    var base = new URL(pdfBase || 'vendor/pdfjs/', doc.baseURI);
    pdfLibPromise = import(/* @vite-ignore */ new URL('pdf.min.mjs', base).href).then(function (lib) {
      lib.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', base).href;
      return lib;
    });
    pdfLibPromise.catch(function () { pdfLibPromise = null; });
    return pdfLibPromise;
  }

  function pdfFallback(host, item) {
    host.innerHTML = '';
    var col = el('div', 'dwv-col');
    var fr = el('iframe', 'dwv-frame'); fr.src = item.url;
    var tools = el('div', 'dwv-tools');
    var a = el('a', 'dwv-btn'); a.href = item.url; a.target = '_blank'; a.rel = 'noopener';
    a.style.textDecoration = 'none';
    a.innerHTML = icon('open'); a.appendChild(el('span', 'dwv-btn-label', 'Open'));
    tools.appendChild(a);
    col.appendChild(tools); col.appendChild(fr);
    host.appendChild(col);
  }

  function viewPdf(host, item) {
    var dead = false, pdf = null, io = null, obs = null;
    var col = el('div', 'dwv-col');
    var tools = el('div', 'dwv-tools');
    var bMinus = btn('', 'minus', '', 'Zoom out'), bPlus = btn('', 'plus', '', 'Zoom in'), bFit = btn('', 'fit', '', 'Fit width');
    var pgs = el('div', 'dwv-pgs');
    var pA = el('span', '', 'Page'), pN = el('span', '', '1'), pB = el('span', '', 'of'), pT = el('span', '', '1');
    pgs.appendChild(pA); pgs.appendChild(pN); pgs.appendChild(pB); pgs.appendChild(pT);
    tools.appendChild(bMinus); tools.appendChild(pgs); tools.appendChild(bPlus); tools.appendChild(bFit);
    var scroll = el('div', 'dwv-scroll');
    var pages = el('div', 'dwv-pages');
    scroll.appendChild(pages);
    col.appendChild(tools); col.appendChild(scroll);
    host.appendChild(col);
    var spin = el('div', 'dwv-spin'); host.appendChild(spin);
    var zoom = 1, base = null, els = [], tokens = [], firstVp = null;
    var dpr = Math.min(window.devicePixelRatio || 1, 3);

    function fitScale(vp) { return Math.max(0.2, (scroll.clientWidth - 24) / vp.width); }
    function pageSize(i, vp) {
      var k = (base || 1) * zoom;
      return { w: Math.floor(vp.width * k), h: Math.floor(vp.height * k) };
    }
    var sizes = [];
    function layout() {
      if (!firstVp) return;
      for (var i = 0; i < els.length; i++) {
        var vp = sizes[i] || firstVp, sz = pageSize(i, vp);
        els[i].style.width = sz.w + 'px'; els[i].style.height = sz.h + 'px';
        if (els[i]._done) { els[i]._done = false; tokens[i]++; var c = els[i].querySelector('canvas'); if (c) c.remove(); }
      }
      pages.style.minWidth = '';
      if (io) els.forEach(function (e) { io.unobserve(e); io.observe(e); });
    }
    function renderPage(i) {
      var holder = els[i];
      if (!holder || holder._done || holder._busy) return;
      holder._busy = true;
      var tok = ++tokens[i];
      pdf.getPage(i + 1).then(function (page) {
        if (dead) return;
        var vp1 = page.getViewport({ scale: 1 });
        sizes[i] = vp1;
        var k = (base || 1) * zoom;
        var sz = pageSize(i, vp1);
        holder.style.width = sz.w + 'px'; holder.style.height = sz.h + 'px';
        var vp = page.getViewport({ scale: k * dpr });
        var cv = doc.createElement('canvas');
        cv.width = Math.floor(vp.width); cv.height = Math.floor(vp.height);
        return page.render({ canvasContext: cv.getContext('2d'), viewport: vp }).promise.then(function () {
          holder._busy = false;
          if (dead || tok !== tokens[i]) return;
          holder.appendChild(cv); holder._done = true;
        });
      }).catch(function () { holder._busy = false; });
    }

    function pageNow() {
      var mid = scroll.scrollTop + scroll.clientHeight * 0.35, cur = 0;
      for (var i = 0; i < els.length; i++) { if (els[i].offsetTop <= mid) cur = i; else break; }
      pN.textContent = String(cur + 1);
    }
    scroll.addEventListener('scroll', pageNow, { passive: true });

    function setZoom(z, anchorTop) {
      z = clamp(z, 0.4, 5);
      if (z === zoom) return;
      var ratio = z / zoom;
      var mid = scroll.scrollTop + scroll.clientHeight / 2, midX = scroll.scrollLeft + scroll.clientWidth / 2;
      zoom = z; layout();
      scroll.scrollTop = mid * ratio - scroll.clientHeight / 2;
      scroll.scrollLeft = midX * ratio - scroll.clientWidth / 2;
    }
    bPlus.onclick = function () { setZoom(zoom * 1.25); };
    bMinus.onclick = function () { setZoom(zoom / 1.25); };
    bFit.onclick = function () { zoom = 1; layout(); scroll.scrollLeft = 0; };
    // pinch on touch screens zooms the page too (browser pinch is disabled by the viewer)
    var pp = {}, pd = 0, pz = 1;
    scroll.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch') pp[e.pointerId] = { x: e.clientX, y: e.clientY }; });
    scroll.addEventListener('pointermove', function (e) {
      if (!pp[e.pointerId]) return;
      pp[e.pointerId] = { x: e.clientX, y: e.clientY };
      var k = Object.keys(pp);
      if (k.length === 2) {
        var d = Math.hypot(pp[k[0]].x - pp[k[1]].x, pp[k[0]].y - pp[k[1]].y);
        if (!pd) { pd = d; pz = zoom; } else if (Math.abs(d / pd - 1) > 0.02) { clearTimeout(scroll._pt); scroll._pt = setTimeout(function () { setZoom(pz * d / pd); }, 60); }
      }
    });
    function pend(e) { delete pp[e.pointerId]; if (Object.keys(pp).length < 2) pd = 0; }
    scroll.addEventListener('pointerup', pend); scroll.addEventListener('pointercancel', pend);

    fetch(item.url).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.arrayBuffer();
    }).then(function (buf) {
      if (dead) return;
      return loadPdfJs().then(function (lib) {
        return lib.getDocument({ data: new Uint8Array(buf) }).promise;
      }).then(function (doc2) {
        if (dead) return;
        pdf = doc2;
        return pdf.getPage(1).then(function (p1) {
          if (dead) return;
          spin.remove();
          firstVp = p1.getViewport({ scale: 1 });
          base = fitScale(firstVp);
          pT.textContent = String(pdf.numPages);
          for (var i = 0; i < pdf.numPages; i++) {
            var h = el('div', 'dwv-page'); h._i = i; els.push(h); tokens.push(0); pages.appendChild(h);
          }
          io = new IntersectionObserver(function (ents) {
            ents.forEach(function (en) { if (en.isIntersecting) renderPage(en.target._i); });
          }, { root: scroll, rootMargin: '600px 0px' });
          layout();
          var rz = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(function () {
            if (firstVp && zoom === 1) { var nb = fitScale(firstVp); if (Math.abs(nb - base) > 0.01) { base = nb; layout(); } }
          }) : null;
          if (rz) { rz.observe(scroll); obs = rz; }
          pageNow();
        });
      });
    }).catch(function (err) {
      if (dead) return;
      spin.remove();
      // import() unsupported / pdf.js failed: fall back to the browser's own viewer
      pdfFallback(host, item);
    });

    return {
      destroy: function () {
        dead = true;
        if (io) io.disconnect();
        if (obs) obs.disconnect();
        if (pdf) { try { pdf.destroy(); } catch (e) { /* ignore */ } }
      },
      zoomBy: function (f) { setZoom(zoom * f); },
      resetZoom: function () { zoom = 1; layout(); }
    };
  }

  /* text ---------------------------------------------------------------- */
  var HASH_EXT = { py: 1, sh: 1, yml: 1, yaml: 1, ini: 1, rb: 1, ps1: 1, md: 0 };
  var SLASH_EXT = { js: 1, ts: 1, jsx: 1, tsx: 1, java: 1, kt: 1, c: 1, cpp: 1, h: 1, cs: 1, go: 1, rs: 1, php: 1, css: 1, json: 0 };

  function highlightLine(line, ext) {
    var parts = ['"(?:[^"\\\\]|\\\\.)*"?', "'(?:[^'\\\\]|\\\\.)*'?"];
    if (SLASH_EXT[ext]) parts.unshift('//.*');
    if (HASH_EXT[ext]) parts.unshift('#.*');
    if (ext === 'sql') parts.unshift('--.*');
    parts.push('\\b\\d+(?:\\.\\d+)?\\b');
    var re = new RegExp(parts.join('|'), 'g'), out = '', last = 0, m;
    while ((m = re.exec(line))) {
      if (m[0] === '') { re.lastIndex++; continue; }
      out += escHtml(line.slice(last, m.index));
      var c = m[0].charAt(0), cls = (c === '/' || c === '#' || c === '-') && !/^-?\d/.test(m[0]) ? 'dwv-cmt' : (c === '"' || c === "'") ? 'dwv-str' : 'dwv-num';
      out += '<span class="' + cls + '">' + escHtml(m[0]) + '</span>';
      last = m.index + m[0].length;
    }
    return out + escHtml(line.slice(last));
  }

  function viewText(host, item) {
    var dead = false;
    var col = el('div', 'dwv-col');
    var tools = el('div', 'dwv-tools');
    var bWrap = btn('', 'wrap', 'Wrap', 'Wrap lines');
    var bCopy = btn('', 'copy', 'Copy', 'Copy');
    tools.appendChild(bWrap); tools.appendChild(bCopy);
    var scroll = el('div', 'dwv-scroll');
    col.appendChild(tools); col.appendChild(scroll);
    host.appendChild(col);
    var spin = el('div', 'dwv-spin'); host.appendChild(spin);
    var full = '';
    bWrap.onclick = function () { scroll.classList.toggle('dwv-wrapon'); bWrap.classList.toggle('dwv-on', scroll.classList.contains('dwv-wrapon')); };
    bCopy.onclick = function () {
      function done() { toast('Copied'); }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(full).then(done, fallbackCopy);
      else fallbackCopy();
      function fallbackCopy() {
        var ta = el('textarea'); ta.value = full; ta.style.cssText = 'position:fixed;opacity:0;top:0';
        doc.body.appendChild(ta); ta.select();
        try { doc.execCommand('copy'); done(); } catch (e) { /* ignore */ }
        ta.remove();
      }
    };
    function tooBig() {
      col.remove(); spin.remove();
      messageBox(host, 'Too big to preview', true, item);
    }
    if (item.size > MAX_TEXT) { tooBig(); return { destroy: function () { dead = true; } }; }

    fetch(item.url).then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      var cl = parseInt(r.headers.get('content-length'), 10);
      if (cl > MAX_TEXT) { tooBig(); return null; }
      return r.text();
    }).then(function (txt) {
      if (dead || txt == null) return;
      if (txt.length > MAX_TEXT) { tooBig(); return; }
      var ext = extOf(item.name);
      if (ext === 'json') { try { txt = JSON.stringify(JSON.parse(txt), null, 2); } catch (e) { /* keep as is */ } }
      full = txt;
      spin.remove();
      var lines = txt.replace(/\r\n?/g, '\n').split('\n');
      var hl = lines.length <= 4000;
      var pre = el('div', 'dwv-code');
      var html = [];
      for (var i = 0; i < lines.length; i++) {
        html.push('<div class="dwv-ln"><span class="dwv-n">' + (i + 1) + '</span><span class="dwv-t">' + (hl ? highlightLine(lines[i], ext) : escHtml(lines[i])) + '</span></div>');
      }
      pre.innerHTML = html.join('');
      scroll.appendChild(pre);
    }).catch(function () {
      if (dead) return;
      spin.remove(); col.remove();
      messageBox(host, "Can't open this file here.", true, item);
    });
    return { destroy: function () { dead = true; } };
  }

  /* other --------------------------------------------------------------- */
  function viewOther(host, item) {
    var card = el('div', 'dwv-card');
    var g = el('div', 'dwv-glyph'); g.innerHTML = icon('file', 60);
    card.appendChild(g);
    card.appendChild(el('div', 'dwv-cname', item.name || ''));
    var sz = fmtSize(item.size);
    card.appendChild(el('div', 'dwv-csize', sz || ' '));
    if (S && S.opts.onDownload) {
      var b = el('button', 'dwv-btn dwv-primary');
      b.type = 'button'; b.innerHTML = icon('download');
      b.appendChild(el('span', 'dwv-btn-label', S.opts.saveLabel || 'Download'));
      b.onclick = function () { S.opts.onDownload(item); };
      card.appendChild(b);
    }
    host.appendChild(card);
    return { destroy: function () { } };
  }

  /* ---------------------------------------------------------------- overlay */
  function toast(text) {
    if (!S) return;
    var t = el('div', 'dwv-toast', text);
    S.root.appendChild(t);
    setTimeout(function () { t.remove(); }, 1600);
  }

  function renderThumbs() {
    var old = S.thumbs; if (old) { old.remove(); S.thumbs = null; }
    var kind = kindOf(S.items[S.index].name, S.items[S.index].type);
    if (kind !== 'image') return;
    var imgs = [];
    S.items.forEach(function (it, i) { if (kindOf(it.name, it.type) === 'image') imgs.push(i); });
    if (imgs.length < 2) return;
    var strip = el('div', 'dwv-thumbs');
    imgs.forEach(function (i) {
      var b = el('button', 'dwv-thumb' + (i === S.index ? ' dwv-cur' : ''));
      b.type = 'button'; b.setAttribute('aria-label', S.items[i].name || 'Image');
      var im = el('img'); im.loading = 'lazy'; im.decoding = 'async'; im.alt = ''; im.src = S.items[i].url; im.draggable = false;
      b.appendChild(im);
      b.onclick = function () { show(i); };
      strip.appendChild(b);
      if (i === S.index) setTimeout(function () { try { b.scrollIntoView({ inline: 'center', block: 'nearest' }); } catch (e) { /* ignore */ } }, 0);
    });
    S.root.appendChild(strip);
    S.thumbs = strip;
  }

  function preload(i) {
    if (i < 0 || i >= S.items.length) return;
    var it = S.items[i];
    if (kindOf(it.name, it.type) !== 'image') return;
    var im = new Image(); im.src = it.url;
  }

  function show(i) {
    if (!S) return;
    if (S.view) { try { S.view.destroy(); } catch (e) { /* ignore */ } S.view = null; }
    S.stage.querySelectorAll('.dwv-view').forEach(function (n) { n.remove(); });
    S.index = clamp(i, 0, S.items.length - 1);
    var item = S.items[S.index];
    var kind = kindOf(item.name, item.type);
    S.title.textContent = item.name || '';
    if (S.notebar) {
      var nt = typeof S.opts.note === 'function' ? S.opts.note(item) : S.opts.note;
      S.notebar.textContent = nt || '';
      S.notebar.hidden = !nt;
    }
    S.counter.textContent = (S.index + 1) + ' / ' + S.items.length;
    S.counter.style.display = S.items.length > 1 ? '' : 'none';
    S.prev.hidden = S.index <= 0; S.next.hidden = S.index >= S.items.length - 1;
    var host = el('div', 'dwv-view');
    S.stage.appendChild(host);
    var v;
    try {
      if (kind === 'image') v = viewImage(host, item);
      else if (kind === 'video' || kind === 'audio') v = viewMedia(host, item, kind);
      else if (kind === 'pdf') v = viewPdf(host, item);
      else if (kind === 'text') v = viewText(host, item);
      else v = viewOther(host, item);
    } catch (e) {
      v = { destroy: function () { } };
      messageBox(host, "Can't open this file here.", true, item);
    }
    S.view = v;
    renderThumbs();
    preload(S.index + 1); preload(S.index - 1);
  }

  function go(d) {
    if (!S) return;
    var n = S.index + d;
    if (n < 0 || n >= S.items.length) return;
    show(n);
  }

  function onKey(e) {
    if (!S) return;
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' && e.target.type !== 'range') return;
    if (tag === 'TEXTAREA') return;
    var k = e.key, v = S.view || {};
    if (k === 'Escape') { if (doc.fullscreenElement || doc.webkitFullscreenElement) return; e.preventDefault(); close(); }
    else if (k === 'ArrowLeft') { e.preventDefault(); go(-1); }
    else if (k === 'ArrowRight') { e.preventDefault(); go(1); }
    else if (k === ' ' || k === 'Spacebar') {
      if (v.toggle) { if (tag === 'BUTTON') return; e.preventDefault(); v.toggle(); }
    }
    else if (k === 'k' || k === 'K') { if (v.toggle) v.toggle(); }
    else if (k === 'j' || k === 'J') { if (v.seekBy) v.seekBy(-10); }
    else if (k === 'l' || k === 'L') { if (v.seekBy) v.seekBy(10); }
    else if (k === '+' || k === '=') { if (v.zoomBy) { e.preventDefault(); v.zoomBy(1.25); } }
    else if (k === '-' || k === '_') { if (v.zoomBy) { e.preventDefault(); v.zoomBy(0.8); } }
    else if (k === '0') { if (v.resetZoom) v.resetZoom(); }
    else if (k === 'Tab') {
      // keep focus inside the overlay
      var f = S.root.querySelectorAll('button:not([hidden]),a[href],input,[tabindex="0"]');
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (!S.root.contains(doc.activeElement)) { e.preventDefault(); first.focus(); }
      else if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  }

  var pendingBack = 0;
  function onPop() { if (pendingBack > 0) { pendingBack--; return; } if (S) close(true); }

  function open(items, index, opts) {
    if (!items || !items.length) return;
    if (S) close(true);
    injectCss();
    opts = opts || {};
    var root = el('div', 'dwv-root');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    var top = el('div', 'dwv-top');
    var tb = el('div', 'dwv-titlebox');
    var title = el('div', 'dwv-title');
    tb.appendChild(title);
    var counter = el('div', 'dwv-counter');
    top.appendChild(tb); top.appendChild(counter);
    if (opts.onShare) {
      var bs = btn('dwv-share', 'share', '', 'Share');
      bs.onclick = function () { if (S) opts.onShare(S.items[S.index]); };
      top.appendChild(bs);
    }
    if (opts.onDownload) {
      var bd = btn('dwv-save dwv-primary', 'download', opts.saveLabel || 'Download', opts.saveLabel || 'Download');
      bd.onclick = function () { if (S) opts.onDownload(S.items[S.index]); };
      top.appendChild(bd);
    }
    if (opts.onPin) {
      var bp = btn('dwv-pin', 'pin', '', 'Keep on top');
      bp.setAttribute('aria-pressed', 'false');
      bp.onclick = function () { Promise.resolve(opts.onPin(bp.getAttribute('aria-pressed') !== 'true')).then(function (on) { bp.setAttribute('aria-pressed', on ? 'true' : 'false'); }); };
      top.appendChild(bp);
    }
    var bc = btn('', 'close', '', 'Close');
    bc.onclick = function () { close(); };
    if (opts.windowed) root.classList.add('dwv-windowed'); // its own window, which has its own buttons
    else top.appendChild(bc);
    var stage = el('div', 'dwv-stage');
    var prev = btn('dwv-arrow dwv-l', 'prev', '', 'Previous');
    var next = btn('dwv-arrow dwv-r', 'next', '', 'Next');
    prev.onclick = function () { go(-1); };
    next.onclick = function () { go(1); };
    stage.appendChild(prev); stage.appendChild(next);
    // A hint under the top bar (opts.note: text, or a function of the item shown).
    var notebar = el('div', 'dwv-notebar');
    notebar.hidden = true;
    root.appendChild(top); root.appendChild(notebar); root.appendChild(stage);
    doc.body.appendChild(root);

    S = { items: items.slice(), index: 0, opts: opts, root: root, stage: stage, title: title, notebar: notebar, counter: counter, prev: prev, next: next,
          view: null, thumbs: null, pushed: false, prevOverflow: doc.body.style.overflow };
    doc.body.style.overflow = 'hidden';
    if (!opts.windowed) { try { history.pushState({ dwv: 1 }, ''); S.pushed = true; } catch (e) { /* ignore */ } }
    window.addEventListener('popstate', onPop);
    doc.addEventListener('keydown', onKey, true);
    show(index || 0);
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.add('dwv-in'); }); });
    try { bc.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function close(fromPop) {
    if (!S) return;
    var st = S; S = null;
    if (fromPop === true) window.removeEventListener('popstate', onPop);
    doc.removeEventListener('keydown', onKey, true);
    if (st.view) { try { st.view.destroy(); } catch (e) { /* ignore */ } }
    doc.body.style.overflow = st.prevOverflow || '';
    st.root.classList.remove('dwv-in');
    setTimeout(function () { st.root.remove(); }, 190);
    if (st.opts.onClose && fromPop !== true) st.opts.onClose();
    if (st.pushed && fromPop !== true) { try { pendingBack++; history.back(); } catch (e) { pendingBack--; } }
  }

  window.DWViewer = { kindOf: kindOf, canView: canView, open: open, close: function () { close(); }, srtToVtt: srtToVtt,
    isOpen: function () { return !!S; },
    setPdfBase: function (u) { pdfBase = u ? String(u) : null; pdfLibPromise = null; },
    // True while a Back press belongs to the viewer (open, or the history step it is undoing).
    ownsHistory: function () { return !!S || pendingBack > 0; } };
  if (typeof module !== 'undefined') module.exports = { kindOf: kindOf, srtToVtt: srtToVtt };
})();
