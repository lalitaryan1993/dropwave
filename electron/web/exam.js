// Exam / government form helper, the shared core: the exam presets, the crop maths, "hit the KB
// range" (the highest JPEG quality that is still under the limit, padded when even the best
// quality is too small), JPEG padding and signature clean-up. Used by the phone page (examui.js),
// the PC app (src/exam.jsx) and the tests. The maths needs no DOM; the canvas helpers at the end
// run in a browser only. Nothing here sends anything anywhere.
(function (root) {
  // Sizes from recent official notices. Portals change them, so the UI always says "check your notice".
  // w/h in pixels, min/max in KB. `cm` is what the notice prints, shown next to the pixels.
  const EXAMS = [
    { id: 'ssc', name: 'SSC', full: 'SSC CGL, CHSL, MTS, GD', items: [
      { kind: 'photo', w: 276, h: 354, min: 20, max: 50, cm: '3.5 × 4.5 cm' },
      { kind: 'sign', w: 315, h: 157, min: 10, max: 20, cm: '4 × 2 cm' },
    ] },
    { id: 'upsc', name: 'UPSC', full: 'UPSC CSE, NDA, CDS', items: [
      { kind: 'photo', w: 500, h: 600, min: 20, max: 300, cm: '350–1000 px' },
      { kind: 'sign', w: 700, h: 350, min: 20, max: 300, cm: '350–1000 px' },
    ] },
    { id: 'ibps', name: 'IBPS / SBI', full: 'IBPS and SBI PO, Clerk', items: [
      { kind: 'photo', w: 200, h: 230, min: 20, max: 50 },
      { kind: 'sign', w: 140, h: 60, min: 10, max: 20 },
      { kind: 'thumb', w: 240, h: 240, min: 20, max: 50 },
      { kind: 'decl', w: 800, h: 400, min: 50, max: 100 },
    ] },
    { id: 'rrb', name: 'Railway RRB', full: 'RRB NTPC, Group D, ALP', items: [
      { kind: 'photo', w: 276, h: 354, min: 30, max: 70, cm: '3.5 × 4.5 cm' },
      { kind: 'sign', w: 394, h: 157, min: 30, max: 70, cm: '5 × 2 cm' },
    ] },
    { id: 'nta', name: 'NTA', full: 'NEET, JEE Main, CUET', items: [
      { kind: 'photo', w: 276, h: 354, min: 10, max: 200, cm: '3.5 × 4.5 cm' },
      { kind: 'sign', w: 350, h: 150, min: 4, max: 30 },
    ] },
    { id: 'psc', name: 'State PSC', full: 'Most state PSCs', items: [
      { kind: 'photo', w: 276, h: 354, min: 20, max: 50, cm: '3.5 × 4.5 cm' },
      { kind: 'sign', w: 276, h: 118, min: 10, max: 20, cm: '3.5 × 1.5 cm' },
    ] },
    { id: 'pan', name: 'PAN card', full: 'PAN (Protean / UTIITSL)', items: [
      { kind: 'photo', w: 197, h: 276, min: 4, max: 50, cm: '2.5 × 3.5 cm' },
      { kind: 'sign', w: 354, h: 157, min: 4, max: 50, cm: '4.5 × 2 cm' },
    ] },
    { id: 'passport', name: 'Passport size', full: 'Passport size photo', items: [
      { kind: 'photo', w: 413, h: 531, min: 20, max: 250, cm: '35 × 45 mm' },
    ] },
  ];
  const KINDS = {
    photo: { label: 'Photo', hi: 'फ़ोटो' },
    sign: { label: 'Signature', hi: 'हस्ताक्षर' },
    thumb: { label: 'Thumb', hi: 'अँगूठा' },
    decl: { label: 'Declaration', hi: 'घोषणा' },
  };
  const NOTICE = 'Sizes from recent notices. Always check your exam’s latest notice.';

  /** Flat list: { id: 'ssc-photo', exam, examName, kind, label, w, h, min, max, cm }. */
  const PRESETS = [];
  for (const e of EXAMS) for (const it of e.items) PRESETS.push({ id: `${e.id}-${it.kind}`, exam: e.id, examName: e.name, label: KINDS[it.kind].label, ...it });
  const preset = (id) => PRESETS.find((p) => p.id === id) || null;

  /** A custom size, checked and clamped to something a portal would ever ask for. */
  function custom({ w, h, min, max, kind = 'photo' } = {}) {
    const n = (v, lo, hi, d) => { v = Math.round(Number(v)); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
    const W = n(w, 20, 4000, 300), H = n(h, 20, 4000, 400);
    let lo = n(min, 0, 5000, 0), hi = n(max, 1, 5000, 100);
    if (lo > hi) [lo, hi] = [hi, lo];
    if (hi < 1) hi = 1;
    return { id: 'custom', exam: 'custom', examName: 'Custom', kind: KINDS[kind] ? kind : 'photo', label: KINDS[kind]?.label || 'Photo', w: W, h: H, min: lo, max: hi };
  }

  // Portals count a KB as 1000 or as 1024 bytes. Aim inside both: at least min × 1024, at most max × 1000.
  function byteRange(p) {
    let lo = Math.ceil((p.min || 0) * 1024), hi = Math.floor(p.max * 1000);
    if (lo > hi) { const mid = Math.round((p.min * 1024 + p.max * 1000) / 2); lo = hi = mid; } // ranges like 20–20.4 KB: no room for both
    return { lo, hi };
  }
  /** Shows sizes the way Windows and Android do (KB = 1024 bytes), with one decimal under 100 KB. */
  function kb(bytes) {
    const k = bytes / 1024;
    if (k >= 1024) return `${(k / 1024).toFixed(1)} MB`;
    return `${k < 100 ? k.toFixed(1) : Math.round(k)} KB`;
  }
  /** Does this many bytes count as "fits" for the preset (both ways of counting a KB)? */
  function fits(p, bytes) { const r = byteRange(p); return bytes >= r.lo && bytes <= r.hi; }

  // ---- crop ------------------------------------------------------------------------------------
  // view = { zoom >= 1, cx, cy (0..1, the crop's centre in the turned photo), rot: 0|90|180|270 }.
  // The crop has the output's shape; at zoom 1 it is the biggest such rect inside the photo.
  function turnedSize(sw, sh, rot) { return rot % 180 ? { w: sh, h: sw } : { w: sw, h: sh }; }
  function cropRect(sw, sh, ow, oh, view = {}) {
    const zoom = Math.max(1, Math.min(8, Number(view.zoom) || 1));
    const aspect = ow / oh;
    let w = sw, h = sw / aspect;
    if (h > sh) { h = sh; w = sh * aspect; }
    w /= zoom; h /= zoom;
    const cx = (view.cx ?? 0.5) * sw, cy = (view.cy ?? 0.5) * sh;
    const x = Math.min(sw - w, Math.max(0, cx - w / 2));
    const y = Math.min(sh - h, Math.max(0, cy - h / 2));
    return { x, y, w, h };
  }
  /** Moves the crop by a drag of (dx, dy) source pixels and keeps it inside the photo. */
  function pan(sw, sh, ow, oh, view, dx, dy) {
    const r = cropRect(sw, sh, ow, oh, view);
    const cx = Math.min(sw - r.w / 2, Math.max(r.w / 2, r.x + r.w / 2 + dx));
    const cy = Math.min(sh - r.h / 2, Math.max(r.h / 2, r.y + r.h / 2 + dy));
    return { ...view, cx: cx / sw, cy: cy / sh };
  }

  // ---- JPEG padding ----------------------------------------------------------------------------
  // When even the best quality is under the minimum (a small, plain signature), the file is made
  // bigger with JPEG comment segments right after the start marker. The picture stays the same and
  // every viewer and portal still reads it as a normal JPEG.
  function padJpeg(bytes, target) {
    if (!(bytes instanceof Uint8Array)) bytes = new Uint8Array(bytes);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('Not a JPEG');
    let need = target - bytes.length;
    if (need <= 0) return bytes;
    const segs = [];
    while (need > 0) {
      let body = Math.min(65533, Math.max(0, need - 4)); // a segment is FF FE + 2 length bytes + body
      if (need - (body + 4) > 0 && need - (body + 4) < 4) body -= 4; // leave room for one more whole segment
      segs.push(body);
      need -= body + 4;
    }
    const out = new Uint8Array(bytes.length + segs.reduce((a, b) => a + b + 4, 0));
    out.set(bytes.subarray(0, 2), 0);
    let o = 2;
    for (const body of segs) {
      const len = body + 2;
      out[o] = 0xff; out[o + 1] = 0xfe; out[o + 2] = len >> 8; out[o + 3] = len & 0xff;
      out.fill(0x20, o + 4, o + 4 + body);
      o += 4 + body;
    }
    out.set(bytes.subarray(2), o);
    return out;
  }

  // ---- hit the KB range ------------------------------------------------------------------------
  /**
   * encode(quality 0..1) -> Promise<Uint8Array> (a JPEG). Finds the best quality under the limit,
   * pads when needed. Returns { bytes, q, ok, padded, tooBig }.
   */
  async function fitBytes(encode, p, steps = 9) {
    const { lo, hi } = byteRange(p);
    const done = (bytes, q, extra = {}) => {
      let padded = false;
      if (bytes.length < lo) { bytes = padJpeg(bytes, Math.max(lo, Math.min(hi - 4, lo + 256))); padded = true; }
      return { bytes, q, padded, ok: bytes.length >= lo && bytes.length <= hi, tooBig: false, ...extra };
    };
    const top = await encode(0.95);
    if (top.length <= hi) return done(top, 0.95);
    const bottom = await encode(0.08);
    if (bottom.length > hi) return { bytes: bottom, q: 0.08, padded: false, ok: false, tooBig: true };
    let a = 0.08, b = 0.95, best = bottom;
    for (let i = 0; i < steps; i++) {
      const m = (a + b) / 2;
      const x = await encode(m);
      if (x.length <= hi) { best = x; a = m; } else b = m;
    }
    return done(best, Math.round(a * 100) / 100);
  }

  // ---- signature clean-up ----------------------------------------------------------------------
  /**
   * A signature photographed on paper: the paper turns pure white, the ink dark and even.
   * data: RGBA bytes (ImageData.data), changed in place. strength 0..1.
   */
  function cleanInk(data, strength = 0.6) {
    const n = data.length / 4;
    // Paper brightness: the 85th percentile of luminance (most of the picture is paper).
    const hist = new Uint32Array(256);
    for (let i = 0; i < n; i++) { const j = i * 4; hist[(data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8]++; }
    let acc = 0, paper = 255;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.85) { paper = v; break; } }
    paper = Math.max(paper, 60);
    const cut = paper * (0.9 - 0.25 * strength); // lighter than this is paper
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      const y = (data[j] * 77 + data[j + 1] * 150 + data[j + 2] * 29) >> 8;
      if (y >= cut) { data[j] = data[j + 1] = data[j + 2] = 255; continue; }
      // Ink: stretch so the faintest ink is still clearly visible; keep its colour (blue / black).
      const t = Math.max(0, Math.min(1, y / cut)); // 0 = darkest
      const k = 1 - (1 - t) * (0.55 + 0.45 * strength);
      const f = (k * cut) / Math.max(1, y);
      data[j] = Math.min(255, data[j] * f) | 0; data[j + 1] = Math.min(255, data[j + 1] * f) | 0; data[j + 2] = Math.min(255, data[j + 2] * f) | 0;
    }
    return data;
  }

  /** "Name and date" strip under the photo (some exams ask for it). Height in output pixels. */
  const stripHeight = (h) => Math.round(h * 0.16);
  function dateText(d = new Date()) {
    const p = (v) => String(v).padStart(2, '0');
    return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
  }
  /** Safe file name for the export, e.g. "SSC photo 276x354.jpg". */
  function fileName(p) {
    const base = `${p.exam === 'custom' ? 'Custom' : p.examName} ${p.label.toLowerCase()} ${p.w}x${p.h}`;
    return `${base.replace(/[<>:"/\\|?*]/g, '-')}.jpg`;
  }

  // ---- browser helpers -------------------------------------------------------------------------
  const hasDom = typeof document !== 'undefined';
  /** A File / Blob -> ImageBitmap (or <img>), upright (EXIF turns applied). */
  async function loadImage(file) {
    if (typeof createImageBitmap === 'function') {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch {}
    }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  const sizeOf = (img) => ({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });

  /** The photo turned by rot degrees, as a canvas (cached by the caller). */
  function turned(img, rot) {
    const { w, h } = sizeOf(img);
    if (!rot) return img;
    const t = turnedSize(w, h, rot);
    const c = document.createElement('canvas'); c.width = t.w; c.height = t.h;
    const g = c.getContext('2d');
    g.translate(t.w / 2, t.h / 2); g.rotate((rot * Math.PI) / 180); g.drawImage(img, -w / 2, -h / 2);
    return c;
  }

  /**
   * Draws the final picture at exactly p.w × p.h: the crop, on white (JPEG has no transparency),
   * optional ink clean-up, optional name-and-date strip. src = the (turned) photo.
   * opts = { view, clean: 0..1 | 0, strip: { name, date } | null }
   */
  function render(src, p, opts = {}) {
    const c = document.createElement('canvas'); c.width = p.w; c.height = p.h;
    const g = c.getContext('2d', { willReadFrequently: !!opts.clean });
    g.fillStyle = '#fff'; g.fillRect(0, 0, p.w, p.h);
    const { w: sw, h: sh } = sizeOf(src);
    const sH = opts.strip ? p.h - stripHeight(p.h) : p.h;
    const r = cropRect(sw, sh, p.w, sH, opts.view);
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
    // Big shrink in one go looks soft and jaggy; halve first.
    let from = src, fx = r.x, fy = r.y, fw = r.w, fh = r.h;
    while (fw > p.w * 2.2 && fh > sH * 2.2) {
      const t = document.createElement('canvas'); t.width = Math.round(fw / 2); t.height = Math.round(fh / 2);
      const tg = t.getContext('2d'); tg.imageSmoothingQuality = 'high';
      tg.drawImage(from, fx, fy, fw, fh, 0, 0, t.width, t.height);
      from = t; fx = 0; fy = 0; fw = t.width; fh = t.height;
    }
    g.drawImage(from, fx, fy, fw, fh, 0, 0, p.w, sH);
    if (opts.clean) {
      const d = g.getImageData(0, 0, p.w, sH);
      cleanInk(d.data, opts.clean);
      g.putImageData(d, 0, 0);
    }
    if (opts.strip) {
      const y = sH, sh2 = p.h - sH;
      g.fillStyle = '#fff'; g.fillRect(0, y, p.w, sh2);
      g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
      const lines = [String(opts.strip.name || '').trim(), String(opts.strip.date || '').trim()].filter(Boolean);
      const n = lines.length || 1;
      const fs = Math.max(8, Math.min((sh2 * 0.78) / (n * 1.25), p.w / 12));
      g.font = `600 ${fs}px "Segoe UI", Roboto, Arial, sans-serif`;
      lines.forEach((t, i) => {
        let s = t;
        while (s.length > 1 && g.measureText(s).width > p.w - 8) s = s.slice(0, -1);
        g.fillText(s, p.w / 2, y + sh2 * 0.11 + ((sh2 * 0.78) * (i + 0.5)) / n);
      });
    }
    return c;
  }

  const jpegOf = (canvas, q) => new Promise((resolve, reject) => canvas.toBlob(
    (b) => (b ? b.arrayBuffer().then((a) => resolve(new Uint8Array(a)), reject) : reject(new Error('Could not make the JPEG'))), 'image/jpeg', q));
  /** Canvas -> { blob, bytes, q, ok, padded, tooBig } inside the preset's KB range. */
  async function exportFit(canvas, p) {
    const r = await fitBytes((q) => jpegOf(canvas, q), p);
    return { ...r, blob: new Blob([r.bytes], { type: 'image/jpeg' }) };
  }

  // ---- signature pad ---------------------------------------------------------------------------
  /**
   * Draw a signature with a finger, pen or mouse on a <canvas> (sized by CSS). Strokes get thinner
   * when drawn fast, like real ink. Returns { clear, undo, empty, setColor, toPng, resize, destroy }.
   * toPng() -> { url: 'data:image/png;base64,…', w, h } cropped to the ink, transparent background.
   */
  function signPad(canvas, { color = '#14215c', width = 2.6, onChange = () => {} } = {}) {
    const g = canvas.getContext('2d');
    let strokes = [], cur = null, ratio = 1, ink = color;
    const segW = (a, b) => {
      const d = Math.hypot(b.x - a.x, b.y - a.y), dt = Math.max(1, b.t - a.t);
      const v = d / dt; // css px per ms
      const pr = b.p > 0 && b.p !== 0.5 ? 0.6 + b.p * 0.8 : 1; // real pen pressure when there is one
      return width * pr * Math.max(0.5, Math.min(1.35, 1.45 - v * 0.55));
    };
    function drawSeg(s, i) {
      const p = s.pts;
      if (p.length === 1) { g.fillStyle = s.color; g.beginPath(); g.arc(p[0].x, p[0].y, width * 0.55, 0, Math.PI * 2); g.fill(); return; }
      const a = p[i - 1], b = p[i], z = p[i - 2] || a;
      g.strokeStyle = s.color; g.lineCap = 'round'; g.lineJoin = 'round';
      g.lineWidth = b.w;
      g.beginPath();
      g.moveTo((z.x + a.x) / 2, (z.y + a.y) / 2);
      g.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2);
      g.stroke();
    }
    function drawStroke(s) {
      if (s.pts.length === 1) return drawSeg(s, 0);
      for (let i = 1; i < s.pts.length; i++) drawSeg(s, i);
      const n = s.pts.length, a = s.pts[n - 2], b = s.pts[n - 1];
      g.lineWidth = b.w; g.beginPath(); g.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); g.lineTo(b.x, b.y); g.stroke();
    }
    function redraw() {
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      strokes.forEach(drawStroke);
    }
    function resize() {
      const r = canvas.getBoundingClientRect();
      ratio = Math.min(3, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(r.width * ratio)); canvas.height = Math.max(1, Math.round(r.height * ratio));
      redraw();
    }
    const at = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp || performance.now(), p: e.pressure || 0 }; };
    const down = (e) => {
      if (e.button > 0) return;
      e.preventDefault();
      try { canvas.setPointerCapture(e.pointerId); } catch {}
      const p = at(e); p.w = width;
      cur = { color: ink, pts: [p] };
      strokes.push(cur);
      drawSeg(cur, 0);
    };
    const move = (e) => {
      if (!cur) return;
      e.preventDefault();
      const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of list.length ? list : [e]) {
        const p = at(ev), last = cur.pts[cur.pts.length - 1];
        if (Math.hypot(p.x - last.x, p.y - last.y) < 0.8) continue;
        p.w = last.w * 0.6 + segW(last, p) * 0.4; // smooth width changes
        cur.pts.push(p);
        drawSeg(cur, cur.pts.length - 1);
      }
    };
    const up = () => { if (!cur) return; cur = null; redraw(); onChange(); };
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    resize();
    return {
      clear() { strokes = []; redraw(); onChange(); },
      undo() { strokes.pop(); redraw(); onChange(); },
      empty: () => !strokes.length,
      setColor(c) { ink = c; strokes.forEach((s) => { s.color = c; }); redraw(); onChange(); },
      resize,
      toPng(scale = 3) {
        if (!strokes.length) return null;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const s of strokes) for (const p of s.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
        const pad = width * 2;
        x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
        const w = Math.max(4, x1 - x0), h = Math.max(4, y1 - y0);
        const k = Math.min(scale, 2400 / w, 1200 / h);
        const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
        const o = c.getContext('2d');
        o.setTransform(k, 0, 0, k, -x0 * k, -y0 * k); // the same strokes, cropped to the ink
        const draw = (s) => {
          o.strokeStyle = s.color; o.fillStyle = s.color; o.lineCap = 'round'; o.lineJoin = 'round';
          const p = s.pts;
          if (p.length === 1) { o.beginPath(); o.arc(p[0].x, p[0].y, width * 0.55, 0, Math.PI * 2); o.fill(); return; }
          for (let i = 1; i < p.length; i++) {
            const a = p[i - 1], b = p[i], z = p[i - 2] || a;
            o.lineWidth = b.w; o.beginPath(); o.moveTo((z.x + a.x) / 2, (z.y + a.y) / 2); o.quadraticCurveTo(a.x, a.y, (a.x + b.x) / 2, (a.y + b.y) / 2); o.stroke();
          }
          const a = p[p.length - 2], b = p[p.length - 1];
          o.lineWidth = b.w; o.beginPath(); o.moveTo((a.x + b.x) / 2, (a.y + b.y) / 2); o.lineTo(b.x, b.y); o.stroke();
        };
        strokes.forEach(draw);
        return { url: c.toDataURL('image/png'), w: c.width, h: c.height };
      },
      destroy() {
        canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
        canvas.removeEventListener('pointerup', up); canvas.removeEventListener('pointercancel', up);
      },
    };
  }

  const api = {
    EXAMS, KINDS, PRESETS, NOTICE, preset, custom, byteRange, kb, fits,
    turnedSize, cropRect, pan, padJpeg, fitBytes, cleanInk, stripHeight, dateText, fileName,
    loadImage, sizeOf, turned: hasDom ? turned : null, render: hasDom ? render : null, exportFit: hasDom ? exportFit : null,
    signPad: hasDom ? signPad : null,
  };
  // Always set the global: the PC build (vite) wraps this file as CommonJS, where `module` exists too,
  // and src/exam.jsx reads window.DWExam. Node tests use module.exports.
  root.DWExam = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
