// Photo studio, the picture maths: turn / flip / straighten, crop, light and colour, looks,
// sharpen, vignette, signature clean-up, the "name and date" strip, the print sheet. Canvas only,
// on this PC. The UI is src/studio.jsx; the KB fitting and ink clean-up come from electron/web/exam.js.
import '../../electron/web/exam.js';

const EX = globalThis.DWExam;
const RAD = Math.PI / 180;

/** A fresh edit: nothing changed. crop = { x, y, w, h } as parts (0..1) of the turned picture, or null = all. */
export const BLANK = {
  rot: 0, flipH: false, flipV: false, angle: 0, crop: null,
  adj: { light: 0, contrast: 0, highlights: 0, shadows: 0, sat: 0, warmth: 0, sharp: 0, vignette: 0 },
  look: 'none',
};
export const ADJ = [
  ['light', 'Brightness'], ['contrast', 'Contrast'], ['highlights', 'Highlights'], ['shadows', 'Shadows'],
  ['sat', 'Saturation'], ['warmth', 'Warmth'], ['sharp', 'Sharpness', 0, 100], ['vignette', 'Vignette', 0, 100],
];
/** One-tap looks: extra light and colour on top of the sliders. */
export const LOOKS = [
  { id: 'none', name: 'Original' },
  { id: 'vivid', name: 'Vivid', a: { sat: 30, contrast: 12 } },
  { id: 'warm', name: 'Warm', a: { warmth: 28, sat: 6 } },
  { id: 'cool', name: 'Cool', a: { warmth: -26 } },
  { id: 'bright', name: 'Bright', a: { light: 14, shadows: 22, contrast: -4 } },
  { id: 'matte', name: 'Matte', a: { contrast: -18, sat: -12, shadows: 26 } },
  { id: 'mono', name: 'Black & white', a: { contrast: 10 }, mono: true },
  { id: 'doc', name: 'Document', doc: true },
];
const lookOf = (id) => LOOKS.find((l) => l.id === id) || LOOKS[0];

export const sizeOf = (img) => ({ w: img.naturalWidth || img.width, h: img.naturalHeight || img.height });
/** The picture's size after the quarter turns. */
export const turnedSize = (img, rot) => { const s = sizeOf(img); return rot % 180 ? { w: s.h, h: s.w } : s; };
/** How much a picture must grow so a straightened copy still fills its frame (no empty corners). */
export function coverScale(w, h, deg) {
  const a = Math.abs(deg) * RAD, c = Math.cos(a), s = Math.sin(a);
  return Math.max((w * c + h * s) / w, (w * s + h * c) / h);
}

const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };

/** The turned, flipped, straightened picture at scale k (k < 1 for the screen copy). */
export function source(img, ed, k = 1) {
  const { w: iw, h: ih } = sizeOf(img);
  const t = turnedSize(img, ed.rot);
  const c = canvas(t.w * k, t.h * k);
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  g.scale(ed.flipH ? -1 : 1, ed.flipV ? -1 : 1);
  if (ed.angle) { g.rotate(ed.angle * RAD); const s = coverScale(c.width, c.height, ed.angle); g.scale(s, s); }
  g.rotate(ed.rot * RAD);
  // A big shrink in one go looks rough: halve the picture first.
  let from = img, fw = iw, fh = ih;
  while (fw * k < fw / 2.2 && fw > 64) {
    const h2 = canvas(fw / 2, fh / 2); const hg = h2.getContext('2d'); hg.imageSmoothingQuality = 'high';
    hg.drawImage(from, 0, 0, h2.width, h2.height); from = h2; k *= 2; fw = h2.width; fh = h2.height;
  }
  g.drawImage(from, (-fw * k) / 2, (-fh * k) / 2, fw * k, fh * k);
  return c;
}

/** The biggest crop of this shape (pixels w:h, or null = any) inside a W × H picture, centred on (cx, cy). */
export function fitCrop(W, H, ratio, around = null) {
  if (!ratio) return { x: 0, y: 0, w: 1, h: 1 };
  let w = W, h = W / ratio;
  if (h > H) { h = H; w = H * ratio; }
  if (around) { const s = Math.min(1, Math.sqrt((around.w * W * around.h * H) / (w * h)) * 1.0001); if (s < 1 && s > 0.15) { w *= s; h *= s; } }
  const cx = around ? (around.x + around.w / 2) * W : W / 2, cy = around ? (around.y + around.h / 2) * H : H / 2;
  const x = Math.min(W - w, Math.max(0, cx - w / 2)), y = Math.min(H - h, Math.max(0, cy - h / 2));
  return { x: x / W, y: y / H, w: w / W, h: h / H };
}

/** Light and colour on RGBA bytes (in place). a = the sliders, look = the look's extra. */
export function adjust(data, a, look = {}, mono = false) {
  const v = (k) => (a[k] || 0) + (look[k] || 0);
  const light = v('light') / 100, con = v('contrast') / 100, hi = v('highlights') / 100, sh = v('shadows') / 100, sat = v('sat') / 100, warm = v('warmth') / 100;
  if (!light && !con && !hi && !sh && !sat && !warm && !mono) return data;
  // One table for the tone (brightness, contrast, highlights, shadows): fast on big photos.
  const lut = new Uint8ClampedArray(256);
  const cf = con >= 0 ? 1 + con * 1.4 : 1 + con * 0.9;
  for (let i = 0; i < 256; i++) {
    let x = i / 255;
    x = light >= 0 ? x + (1 - x) * light * 0.6 : x * (1 + light * 0.6);
    if (sh) x += sh * 0.45 * Math.pow(1 - x, 2.2) * (sh > 0 ? 1 : x * 2);
    if (hi) x += hi * 0.45 * Math.pow(x, 2.2) * (hi < 0 ? 1 : (1 - x) * 2);
    x = (x - 0.5) * cf + 0.5;
    lut[i] = Math.round(Math.min(1, Math.max(0, x)) * 255);
  }
  const s = 1 + (sat > 0 ? sat * 1.1 : sat), wr = warm * 22, wb = -warm * 26;
  for (let i = 0; i < data.length; i += 4) {
    let r = lut[data[i]], g = lut[data[i + 1]], b = lut[data[i + 2]];
    const y = r * 0.299 + g * 0.587 + b * 0.114;
    if (mono) { r = g = b = y; } else if (s !== 1) { r = y + (r - y) * s; g = y + (g - y) * s; b = y + (b - y) * s; }
    if (warm && !mono) { r += wr; b += wb; g += wr * 0.25; }
    data[i] = r; data[i + 1] = g; data[i + 2] = b; // the clamped array keeps them in 0..255
  }
  return data;
}

/** Sharper edges (unsharp mask, 3 × 3). amount 0..100. */
export function sharpen(img, amount) {
  if (!amount) return img;
  const { width: w, height: h, data } = img;
  const src = new Uint8ClampedArray(data), k = amount / 100 * 0.9;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) {
        const p = i + c;
        const blur = (src[p - 4] + src[p + 4] + src[p - w * 4] + src[p + w * 4] + src[p] * 4) / 8;
        data[p] = src[p] + (src[p] - blur) * k * 2;
      }
    }
  }
  return img;
}

function vignette(g, w, h, amount) {
  if (!amount) return;
  const r = Math.hypot(w, h) / 2;
  const grad = g.createRadialGradient(w / 2, h / 2, r * 0.45, w / 2, h / 2, r);
  grad.addColorStop(0, 'rgba(0,0,0,0)');
  grad.addColorStop(1, `rgba(0,0,0,${(amount / 100) * 0.7})`);
  g.fillStyle = grad; g.fillRect(0, 0, w, h);
}

/** Light, colour, look, sharpness and vignette on a canvas (in place). */
export function finish(c, ed, { ink = 0 } = {}) {
  const look = lookOf(ed.look);
  const g = c.getContext('2d', { willReadFrequently: true });
  const d = g.getImageData(0, 0, c.width, c.height);
  adjust(d.data, ed.adj, look.a || {}, !!look.mono);
  if (look.doc || ink) EX.cleanInk(d.data, ink || 0.55);
  sharpen(d, ed.adj.sharp || 0);
  g.putImageData(d, 0, 0);
  vignette(g, c.width, c.height, ed.adj.vignette || 0);
  return c;
}

/** The "name and date" strip under an ID photo. Height in output pixels. */
export const stripHeight = (h) => Math.round(h * 0.16);
function drawStrip(g, w, y, h, strip) {
  g.fillStyle = '#fff'; g.fillRect(0, y, w, h);
  g.fillStyle = '#000'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const lines = [String(strip.name || '').trim(), String(strip.date || '').trim()].filter(Boolean);
  const n = lines.length || 1;
  const fs = Math.max(8, Math.min((h * 0.78) / (n * 1.25), w / 12));
  g.font = `600 ${fs}px "Segoe UI", Roboto, Arial, sans-serif`;
  lines.forEach((t, i) => {
    let s = t;
    while (s.length > 1 && g.measureText(s).width > w - 8) s = s.slice(0, -1);
    g.fillText(s, w / 2, y + h * 0.11 + ((h * 0.78) * (i + 0.5)) / n);
  });
}

/**
 * The finished picture. out = { w, h } (exact pixels) or { max } (the crop's own pixels, longest
 * side at most max). opts = { ink, strip: { name, date } | null, bg }.
 */
export function render(img, ed, out, opts = {}) {
  const t = turnedSize(img, ed.rot);
  const cr = ed.crop || { x: 0, y: 0, w: 1, h: 1 };
  const cw = cr.w * t.w, ch = cr.h * t.h;
  let ow, oh;
  if (out.w && out.h) { ow = out.w; oh = out.h; } else { const s = Math.min(1, (out.max || 1e9) / Math.max(cw, ch)); ow = Math.round(cw * s); oh = Math.round(ch * s); }
  const photoH = opts.strip ? oh - stripHeight(oh) : oh;
  // Draw from a copy at about twice the output size (sharp, and light on memory).
  const k = Math.min(1, Math.max((2 * ow) / cw, (2 * photoH) / ch));
  const src = source(img, ed, k);
  const c = canvas(ow, oh);
  const g = c.getContext('2d');
  g.fillStyle = opts.bg || '#fff'; g.fillRect(0, 0, ow, oh);
  g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
  g.drawImage(src, cr.x * src.width, cr.y * src.height, cr.w * src.width, cr.h * src.height, 0, 0, ow, photoH);
  if (opts.strip) {
    const part = canvas(ow, photoH); part.getContext('2d').drawImage(c, 0, 0);
    finish(part, ed, opts);
    g.drawImage(part, 0, 0);
    drawStrip(g, ow, photoH, oh - photoH, opts.strip);
  } else finish(c, ed, opts);
  return c;
}

const encodeOf = (c, type, q) => new Promise((res, rej) => c.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a)), rej) : rej(new Error('Could not save the picture'))), type, q));
/**
 * Canvas → file bytes. size = { min, max } in KB (JPEG only: the best quality that fits), or
 * null → type at quality q. Returns { bytes, type, ok, padded, tooBig, q }.
 */
export async function encode(c, { type = 'image/jpeg', q = 0.92, size = null } = {}) {
  if (size && size.max) {
    const r = await EX.fitBytes((x) => encodeOf(c, 'image/jpeg', x), { min: size.min || 0, max: size.max });
    return { ...r, type: 'image/jpeg' };
  }
  const bytes = await encodeOf(c, type, type === 'image/png' ? undefined : q);
  return { bytes, type, ok: true, padded: false, tooBig: false, q };
}

/**
 * Copies of one photo on a sheet for printing, with thin cut lines.
 * paper: '4x6' (10 × 15 cm) or 'a4'; mm = the photo's size on paper { w, h }; 300 dpi.
 */
export function printSheet(photo, mm, paper = '4x6') {
  const dpi = 300, px = (v) => Math.round((v / 25.4) * dpi);
  let [W, H] = paper === 'a4' ? [px(210), px(297)] : [px(152.4), px(101.6)];
  const pw = px(mm.w), ph = px(mm.h), gap = px(3), margin = px(paper === 'a4' ? 8 : 4);
  const fit = (a, b) => Math.max(0, Math.floor((a - 2 * margin + gap) / (b + gap)));
  if (paper === '4x6' && fit(W, pw) * fit(H, ph) < fit(H, pw) * fit(W, ph)) [W, H] = [H, W];
  const cols = fit(W, pw), rows = fit(H, ph);
  const c = canvas(W, H), g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
  const x0 = Math.round((W - (cols * pw + (cols - 1) * gap)) / 2), y0 = Math.round((H - (rows * ph + (rows - 1) * gap)) / 2);
  g.imageSmoothingQuality = 'high';
  for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
    const x = x0 + k * (pw + gap), y = y0 + r * (ph + gap);
    g.drawImage(photo, x, y, pw, ph);
    g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; g.strokeRect(x - 0.5, y - 0.5, pw + 1, ph + 1);
  }
  return { canvas: c, count: rows * cols };
}

export { EX };

// ---- the crop frame: moving it, its arms and corners, zooming it --------------------------------
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
/**
 * Moves or resizes a crop c = { x, y, w, h } (pixels on screen) by a drag of (dx, dy).
 * mode: 'move' or a handle: n, s, e, w, ne, nw, se, sw. W × H = the picture on screen.
 * ratio = the locked shape (w / h), 0 = any shape. Corners keep the opposite corner still;
 * side arms keep the opposite side still (and, with a locked shape, stay centred).
 */
export function resizeCrop(c, mode, dx, dy, W, H, ratio = 0, min = 24) {
  const { x, y, w, h } = c;
  if (mode === 'move') return { x: clamp(x + dx, 0, W - w), y: clamp(y + dy, 0, H - h), w, h };
  const L = mode.includes('w'), R = mode.includes('e'), T = mode.includes('n'), B = mode.includes('s');
  if (!ratio) {
    let l = x, t = y, r = x + w, b = y + h;
    if (L) l = clamp(l + dx, 0, r - min);
    if (R) r = clamp(r + dx, l + min, W);
    if (T) t = clamp(t + dy, 0, b - min);
    if (B) b = clamp(b + dy, t + min, H);
    return { x: l, y: t, w: r - l, h: b - t };
  }
  const minW = Math.max(min, min * ratio);
  if ((L || R) && (T || B)) {
    const ax = L ? x + w : x, ay = T ? y + h : y;
    const ex = L ? -dx : dx, ey = T ? -dy : dy;
    let nw = Math.abs(ex) >= Math.abs(ey * ratio) ? w + ex : (h + ey) * ratio;
    nw = clamp(nw, minW, Math.min(L ? ax : W - ax, (T ? ay : H - ay) * ratio));
    const nh = nw / ratio;
    return { x: L ? ax - nw : ax, y: T ? ay - nh : ay, w: nw, h: nh };
  }
  if (L || R) {
    const ax = L ? x + w : x, cy = y + h / 2;
    const nw = clamp(w + (L ? -dx : dx), minW, Math.min(L ? ax : W - ax, 2 * Math.min(cy, H - cy) * ratio));
    const nh = nw / ratio;
    return { x: L ? ax - nw : ax, y: cy - nh / 2, w: nw, h: nh };
  }
  const ay = T ? y + h : y, cx = x + w / 2;
  const nh = clamp(h + (T ? -dy : dy), minW / ratio, Math.min(T ? ay : H - ay, (2 * Math.min(cx, W - cx)) / ratio));
  const nw = nh * ratio;
  return { x: cx - nw / 2, y: T ? ay - nh : ay, w: nw, h: nh };
}

/** Grows (f > 1) or shrinks the crop around its centre, inside the picture, same shape. */
export function zoomCrop(c, f, W, H, min = 24) {
  const r = c.w / c.h;
  let w = clamp(c.w * f, Math.max(min, min * r), Math.min(W, H * r)), h = w / r;
  const cx = c.x + c.w / 2, cy = c.y + c.h / 2;
  return { x: clamp(cx - w / 2, 0, W - w), y: clamp(cy - h / 2, 0, H - h), w, h };
}
