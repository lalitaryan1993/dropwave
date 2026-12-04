// Game capture for the phone-screen window: the maths shared by the window (src/mirror.jsx), the
// PC app (electron/capture.cjs) and the tests. No DOM, no Node: plain functions on numbers and bytes.
//
// - layout(): where the phone's picture goes in a window (fit / fill / stretch, crop and zoom,
//   rotation, landscape lock, whole-number scaling), and the way back for taps (viewToSource).
// - autoCrop(): finds a game's black bars (and a notch strip) in a small grey copy of the frame.
// - quality presets: resolution, frame rate and the bitrate for "Smooth", "Balanced", "Sharp".
// - H.264 helpers: Annex B (as the phone sends it) to the MP4 form (length-prefixed NAL units, avcC).
// - ReplayRing: the last N seconds of the stream, always starting at a key frame.
(function (root) {
  'use strict';

  // ---------- quality ----------
  const RESOLUTIONS = [
    { id: '720p', label: '720p', box: [1280, 720] },
    { id: '1080p', label: '1080p', box: [1920, 1080] },
    { id: 'native', label: 'Native', box: null },
  ];
  const FPS = [30, 60, 90, 120];
  // Bits per pixel per frame for each preset. Balanced at 720p60 is ~5–6 Mbps, what the mirror always sent.
  const QUALITY = [
    { id: 'smooth', label: 'Smooth', bpp: 0.07, note: 'Less data, steady on busy Wi-Fi' },
    { id: 'balanced', label: 'Balanced', bpp: 0.12, note: 'Good picture for most games' },
    { id: 'sharp', label: 'Sharp', bpp: 0.2, note: 'Most detail, needs strong Wi-Fi' },
  ];
  const MIN_BPS = 2e6, MAX_BPS = 40e6;

  /** Stream size for a resolution choice: the phone's screen scaled down to fit the box (either way round), even numbers. */
  function streamSize(nativeW, nativeH, res) {
    const r = RESOLUTIONS.find((x) => x.id === res) || RESOLUTIONS[0];
    let scale = 1;
    if (r.box) {
      const long = Math.max(nativeW, nativeH), short = Math.min(nativeW, nativeH);
      scale = Math.min(1, r.box[0] / long, r.box[1] / short);
    }
    const even = (v) => Math.max(2, Math.floor(v * scale / 2) * 2);
    return { w: even(nativeW), h: even(nativeH) };
  }

  /** Bitrate in bits per second for a size, frame rate and preset ("smooth" | "balanced" | "sharp"). */
  function bitrate(w, h, fps, quality) {
    const q = QUALITY.find((x) => x.id === quality) || QUALITY[1];
    const bps = w * h * Math.max(1, fps) * q.bpp;
    return Math.round(Math.min(MAX_BPS, Math.max(MIN_BPS, bps)) / 1e5) * 1e5;
  }

  /** Frame rates to offer: the phone's top refresh rate caps the list (60 when unknown). */
  function fpsChoices(maxFps) {
    const top = Number(maxFps) > 0 ? Number(maxFps) : 60;
    return FPS.filter((f) => f <= top + 1);
  }

  /** What the PC asks the phone for. */
  function streamRequest(s) {
    return {
      res: RESOLUTIONS.some((r) => r.id === s.res) ? s.res : '720p',
      fps: FPS.includes(Number(s.fps)) ? Number(s.fps) : 60,
      quality: QUALITY.some((q) => q.id === s.quality) ? s.quality : 'balanced',
      game: !!s.game,
    };
  }

  // ---------- picture ----------
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const clamp01 = (v) => clamp(v, 0, 1);

  /** The part of the frame that's kept: crop fractions on each side, then zoom into its middle. */
  function cropRect(srcW, srcH, crop, zoom) {
    const c = crop || {};
    const l = clamp(+c.l || 0, 0, 0.45), r = clamp(+c.r || 0, 0, 0.45), t = clamp(+c.t || 0, 0, 0.45), b = clamp(+c.b || 0, 0, 0.45);
    let x = srcW * l, y = srcH * t, w = srcW * (1 - l - r), h = srcH * (1 - t - b);
    const z = clamp(+zoom || 1, 1, 4);
    if (z > 1) { const nw = w / z, nh = h / z; x += (w - nw) / 2; y += (h - nh) / 2; w = nw; h = nh; }
    return { x, y, w, h };
  }

  /**
   * Where the picture goes in a view of vw×vh pixels.
   * o: { srcW, srcH, crop, zoom, rot (0/90/180/270), lockLandscape, fit ('fit' | 'fill' | 'stretch'), integer, vw, vh }
   * Returns the source rect (sx, sy, sw, sh), the turn, and the on-screen box (dx, dy, dw, dh) after turning.
   */
  function layout(o) {
    const vw = Math.max(1, o.vw), vh = Math.max(1, o.vh);
    const c = cropRect(o.srcW, o.srcH, o.crop, o.zoom);
    let rot = ((Math.round((+o.rot || 0) / 90) * 90) % 360 + 360) % 360;
    // Landscape lock: a tall picture is turned a quarter so the window doesn't jump between shapes.
    if (o.lockLandscape && (rot % 180 ? c.w > c.h : c.h > c.w)) rot = (rot + 90) % 360;
    const ow = rot % 180 ? c.h : c.w, oh = rot % 180 ? c.w : c.h;
    let kx, ky;
    if (o.fit === 'stretch') { kx = vw / ow; ky = vh / oh; }
    else {
      let k = o.fit === 'fill' ? Math.max(vw / ow, vh / oh) : Math.min(vw / ow, vh / oh);
      if (o.integer && o.fit !== 'fill' && k >= 1) k = Math.floor(k);
      kx = ky = k;
    }
    let dw = ow * kx, dh = oh * ky;
    if (o.integer) { dw = Math.round(dw); dh = Math.round(dh); }
    const dx = o.integer ? Math.floor((vw - dw) / 2) : (vw - dw) / 2;
    const dy = o.integer ? Math.floor((vh - dh) / 2) : (vh - dh) / 2;
    return { sx: c.x, sy: c.y, sw: c.w, sh: c.h, rot, dx, dy, dw, dh, vw, vh, srcW: o.srcW, srcH: o.srcH };
  }

  /** Draws a frame (canvas, VideoFrame, video, image) with a layout. Anything outside the view is clipped by the canvas. */
  function draw(ctx, src, L) {
    ctx.save();
    ctx.translate(L.dx + L.dw / 2, L.dy + L.dh / 2);
    if (L.rot) ctx.rotate((L.rot * Math.PI) / 180);
    const w = L.rot % 180 ? L.dh : L.dw, h = L.rot % 180 ? L.dw : L.dh;
    ctx.drawImage(src, L.sx, L.sy, L.sw, L.sh, -w / 2, -h / 2, w, h);
    ctx.restore();
  }

  /** A point in the view (pixels) to the phone's screen (0..1 each way); null outside the picture, unless clamp (end of a swipe). */
  function viewToSource(L, x, y, clamp) {
    const u = x - (L.dx + L.dw / 2), v = y - (L.dy + L.dh / 2);
    const a = (L.rot * Math.PI) / 180, cos = Math.round(Math.cos(a)), sin = Math.round(Math.sin(a));
    const qx = u * cos + v * sin, qy = -u * sin + v * cos;
    const w = L.rot % 180 ? L.dh : L.dw, h = L.rot % 180 ? L.dw : L.dh;
    let fx = qx / w + 0.5, fy = qy / h + 0.5;
    if (fx < 0 || fx > 1 || fy < 0 || fy > 1) { if (!clamp) return null; fx = clamp01(fx); fy = clamp01(fy); }
    return { x: (L.sx + fx * L.sw) / L.srcW, y: (L.sy + fy * L.sh) / L.srcH };
  }

  /**
   * Black bars: in a grey (luma) copy of the frame, the first and last rows / columns with picture in them.
   * Returns crop fractions { l, t, r, b } in steps of 0.5 %, or all zero when there is nothing sure to cut.
   */
  function autoCrop(luma, w, h, threshold) {
    // Bars are true black (a decoded 0–10); dark game scenes stay above that.
    const thr = threshold == null ? 12 : threshold;
    const rowHas = (y) => { let n = 0; for (let x = 0; x < w; x++) if (luma[y * w + x] > thr) n++; return n > w * 0.02; };
    const colHas = (x) => { let n = 0; for (let y = 0; y < h; y++) if (luma[y * w + x] > thr) n++; return n > h * 0.02; };
    let t = 0, b = h - 1, l = 0, r = w - 1;
    while (t < h && !rowHas(t)) t++;
    if (t >= h) return { l: 0, t: 0, r: 0, b: 0 }; // a black frame: keep everything
    while (b > t && !rowHas(b)) b--;
    while (l < w && !colHas(l)) l++;
    while (r > l && !colHas(r)) r--;
    // Rounded up to 0.5 % steps, so no thin dark line is left at the edge.
    const step = (v) => { const f = Math.ceil(v * 200 - 1e-9) / 200; return v < 0.01 ? 0 : Math.min(0.45, f); };
    const out = { l: step(l / w), t: step(t / h), r: step((w - 1 - r) / w), b: step((h - 1 - b) / h) };
    // Very little picture left (a loading screen, a dark scene): don't trust it.
    if (1 - out.l - out.r < 0.3 || 1 - out.t - out.b < 0.3) return { l: 0, t: 0, r: 0, b: 0 };
    return out;
  }

  /** Grey values from RGBA pixels (BT.601). */
  function lumaOf(rgba, w, h) {
    const out = new Uint8Array(w * h);
    for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >> 8;
    return out;
  }

  // RGBA -> NV12 (BT.601 limited range), for the Windows camera.
  function toNV12(rgba, W, H, out) {
    const uvBase = W * H;
    for (let y = 0; y < H; y++) {
      let i = y * W * 4, o = y * W;
      const uvRow = uvBase + (y >> 1) * W;
      for (let x = 0; x < W; x++, i += 4, o++) {
        const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
        out[o] = ((66 * r + 129 * g + 25 * b + 128) >> 8) + 16;
        if (!(y & 1) && !(x & 1)) {
          out[uvRow + x] = ((-38 * r - 74 * g + 112 * b + 128) >> 8) + 128;
          out[uvRow + x + 1] = ((112 * r - 94 * g - 18 * b + 128) >> 8) + 128;
        }
      }
    }
    return out;
  }

  // ---------- H.264 ----------
  /** "avc1.PPCCLL" from the SPS (first NAL of type 7 in the Annex B config). */
  function codecFrom(config) {
    for (let i = 0; i + 4 < config.length; i++) {
      if (config[i] === 0 && config[i + 1] === 0 && config[i + 2] === 1 && (config[i + 3] & 0x1f) === 7) {
        const hx = (b) => b.toString(16).padStart(2, '0');
        return `avc1.${hx(config[i + 4])}${hx(config[i + 5])}${hx(config[i + 6])}`;
      }
    }
    return 'avc1.42E029';
  }

  /** The NAL units in an Annex B buffer (start codes 00 00 01 or 00 00 00 01), without the start codes. */
  function nals(buf) {
    const out = [];
    let i = 0, start = -1;
    const n = buf.length;
    while (i + 2 < n) {
      if (buf[i] === 0 && buf[i + 1] === 0 && buf[i + 2] === 1) {
        if (start >= 0) { let end = i; if (end > start && buf[end - 1] === 0) end--; out.push(buf.subarray(start, end)); }
        i += 3; start = i;
      } else i++;
    }
    if (start >= 0 && start < n) out.push(buf.subarray(start, n));
    return out.filter((x) => x.length);
  }

  /** SPS and PPS from the codec config. */
  function paramSets(config) {
    let sps = null, pps = null;
    for (const u of nals(config)) { const t = u[0] & 0x1f; if (t === 7 && !sps) sps = u; else if (t === 8 && !pps) pps = u; }
    return { sps, pps };
  }

  /** The avcC box payload (AVCDecoderConfigurationRecord) for an MP4 "avc1" track. */
  function avcC(sps, pps) {
    const high = [100, 110, 122, 144].includes(sps[1]);
    const out = new Uint8Array(11 + sps.length + pps.length + (high ? 4 : 0));
    let o = 0;
    out[o++] = 1; out[o++] = sps[1]; out[o++] = sps[2]; out[o++] = sps[3]; out[o++] = 0xff; // 4-byte lengths
    out[o++] = 0xe1; out[o++] = sps.length >> 8; out[o++] = sps.length & 0xff; out.set(sps, o); o += sps.length;
    out[o++] = 1; out[o++] = pps.length >> 8; out[o++] = pps.length & 0xff; out.set(pps, o); o += pps.length;
    if (high) { out[o++] = 0xfd; out[o++] = 0xf8; out[o++] = 0xf8; out[o++] = 0; } // 4:2:0, 8-bit, no SPS ext
    return out;
  }

  /** An Annex B frame as an MP4 sample: 4-byte lengths, without parameter sets or delimiters (they live in avcC). */
  function toAvcc(buf) {
    const units = nals(buf).filter((u) => ![7, 8, 9].includes(u[0] & 0x1f));
    let size = 0;
    for (const u of units) size += 4 + u.length;
    const out = new Uint8Array(size);
    let o = 0;
    for (const u of units) {
      out[o] = u.length >>> 24; out[o + 1] = (u.length >>> 16) & 0xff; out[o + 2] = (u.length >>> 8) & 0xff; out[o + 3] = u.length & 0xff;
      out.set(u, o + 4); o += 4 + u.length;
    }
    return out;
  }

  // ---------- replay buffer ----------
  /**
   * The last `seconds` of stream, as { kind: 'v' | 'a', key, pts (µs), data, dur } in arrival order.
   * It always starts at a video key frame, so what it holds can be saved and played on its own.
   * With seconds = 0 it keeps just the current group of pictures (so a recording can start at once).
   */
  class ReplayRing {
    constructor(seconds) { this.items = []; this.bytes = 0; this.setSeconds(seconds); }
    setSeconds(s) { this.keepUs = Math.max(0, Number(s) || 0) * 1e6; this.trim(); }
    clear() { this.items = []; this.bytes = 0; }
    push(item) {
      if (item.kind === 'v' && !this.items.length && !item.key) return; // must start at a key frame
      if (item.kind === 'a' && !this.items.length) return;
      this.items.push(item);
      this.bytes += item.data.length;
      if (item.kind === 'v') this.trim();
    }
    lastVideoPts() { for (let i = this.items.length - 1; i >= 0; i--) if (this.items[i].kind === 'v') return this.items[i].pts; return null; }
    trim() {
      const last = this.lastVideoPts();
      if (last == null) return;
      // The newest key frame that is at least keepUs old (or simply the newest one with keepUs = 0).
      let cut = -1;
      for (let i = this.items.length - 1; i >= 0; i--) {
        const it = this.items[i];
        if (it.kind === 'v' && it.key && last - it.pts >= this.keepUs) { cut = i; break; }
      }
      if (cut > 0) {
        for (let i = 0; i < cut; i++) this.bytes -= this.items[i].data.length;
        this.items = this.items.slice(cut);
      }
    }
    /** Seconds held, from the first key frame to the newest video frame. */
    seconds() { const a = this.items[0], z = this.lastVideoPts(); return a && z != null ? (z - a.pts) / 1e6 : 0; }
    snapshot() { return this.items.slice(); }
  }

  /** "1:05" / "1:02:03" */
  function clock(ms) {
    const s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
    return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
  }

  const api = { RESOLUTIONS, FPS, QUALITY, streamSize, bitrate, fpsChoices, streamRequest, cropRect, layout, draw, viewToSource, autoCrop, lumaOf, toNV12, codecFrom, nals, paramSets, avcC, toAvcc, ReplayRing, clock };
  // Always the global too: a bundler may wrap this file as CommonJS (see exam.js).
  root.DWCapture = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
