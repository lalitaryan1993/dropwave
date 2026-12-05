// Small helpers for the File tools: what kind of file it is (and what to offer), page ranges,
// sizes, QR payloads (Wi-Fi, UPI), the unit converter and the word counter. No DOM; tested in Node.

// ---------- what a file is ----------
const EXT = {
  image: /\.(jpe?g|png|webp|gif|bmp|heic|heif|avif|tiff?)$/i,
  pdf: /\.pdf$/i,
  zip: /\.zip$/i,
  video: /\.(mp4|mov|mkv|webm|avi|3gp)$/i,
  audio: /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i,
  text: /\.(txt|md|csv|json|log|html?|xml)$/i,
  doc: /\.(docx?|xlsx?|pptx?|odt|ods|odp|rtf)$/i,
};
/** 'image' | 'pdf' | 'zip' | 'video' | 'audio' | 'text' | 'doc' | 'other' */
export function kindOf(name, type = '') {
  if (/^image\//.test(type) && !/svg/.test(type)) return 'image';
  if (type === 'application/pdf') return 'pdf';
  for (const [k, rx] of Object.entries(EXT)) if (rx.test(name || '')) return k;
  if (/^video\//.test(type)) return 'video';
  if (/^audio\//.test(type)) return 'audio';
  if (/^text\//.test(type)) return 'text';
  return 'other';
}
/** Pictures the browser can open and re-save (HEIC/TIFF can't be re-encoded here). */
export const editableImage = (name, type = '') => kindOf(name, type) === 'image' && !/\.(heic|heif|tiff?)$/i.test(name || '') && !/hei[cf]|tiff/.test(type);

/**
 * The actions worth offering for a set of dropped files, best first. Each id maps to a tool.
 * files: [{ name, type, size }]
 */
export function suggest(files) {
  if (!files.length) return [];
  const kinds = files.map((f) => kindOf(f.name, f.type));
  const all = (k) => kinds.every((x) => x === k);
  const some = (k) => kinds.includes(k);
  const out = ['send'];
  if (all('image')) {
    out.push('img-compress', 'img-convert', 'img-to-pdf', 'img-strip');
    if (files.length === 1) out.push('exam');
    else out.push('img-resize');
  } else if (all('pdf')) {
    if (files.length > 1) out.push('pdf-merge');
    out.push('pdf-compress', 'pdf-pages', 'pdf-rotate');
    if (files.length === 1) out.push('pdf-sign');
  } else if (all('zip') && files.length === 1) {
    out.push('unzip');
  } else if (some('image') && some('pdf') && kinds.every((k) => k === 'image' || k === 'pdf')) {
    out.push('pdf-merge');
  }
  if (!(all('zip') && files.length === 1)) out.push('zip');
  return out;
}

// ---------- page ranges ("1-3, 5, 8-") ----------
/** Page numbers people type → 0-based indexes, in their order. Throws a plain message when it can't. */
export function parseRanges(text, count) {
  const s = String(text || '').trim();
  if (!s) throw new Error('Type the pages, like 1-3, 5');
  const out = [];
  for (const part of s.split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d*)\s*[-–]\s*(\d*)$/) || part.match(/^(\d+)$/);
    if (!m) throw new Error(`“${part}” isn’t a page number`);
    const a = m[1] ? +m[1] : 1;
    const b = m.length > 2 ? (m[2] ? +m[2] : count) : a;
    if (a < 1 || b < 1 || a > count || b > count) throw new Error(`This PDF has ${count} ${count === 1 ? 'page' : 'pages'}`);
    const step = a <= b ? 1 : -1;
    for (let i = a; step > 0 ? i <= b : i >= b; i += step) out.push(i - 1);
  }
  return out;
}
/** "every page on its own" / "every n pages" → groups of 0-based indexes. */
export const chunks = (count, n = 1) => Array.from({ length: Math.ceil(count / n) }, (_, i) => Array.from({ length: Math.min(n, count - i * n) }, (_, k) => i * n + k));

// ---------- sizes and names ----------
export function bytes(n) {
  if (!Number.isFinite(n)) return '';
  const u = ['B', 'KB', 'MB', 'GB'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')} ${u[i]}`;
}
/** "−63%" (smaller) or "+12%" (bigger) */
export const saving = (before, after) => (before ? `${after <= before ? '−' : '+'}${Math.abs(Math.round((1 - after / before) * 100))}%` : '');
export const baseName = (name) => String(name || 'file').replace(/\.[^./\\]+$/, '');
export const withExt = (name, ext) => `${baseName(name)}.${ext}`;

// ---------- QR payloads ----------
const wifiEsc = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
/** The text a phone camera reads as "join this Wi-Fi". security: 'WPA' | 'WEP' | 'nopass' */
export function wifiQr({ ssid, password = '', security = 'WPA', hidden = false }) {
  if (!String(ssid || '').trim()) throw new Error('Type the Wi-Fi name');
  const sec = security === 'nopass' || !password ? 'nopass' : security;
  return `WIFI:T:${sec};S:${wifiEsc(ssid)};${sec === 'nopass' ? '' : `P:${wifiEsc(password)};`}${hidden ? 'H:true;' : ''};`;
}
/** A UPI payment link (upi://pay). pa = UPI ID like name@bank. amount optional. */
export function upiQr({ pa, pn = '', amount = '', note = '' }) {
  const id = String(pa || '').trim();
  if (!/^[\w.\-]{2,256}@[a-zA-Z][\w]{1,64}$/.test(id)) throw new Error('Type a UPI ID, like name@okbank');
  const q = [['pa', id], ['pn', String(pn).trim()], ['am', amount === '' || amount == null ? '' : Number(amount).toFixed(2)], ['cu', 'INR'], ['tn', String(note).trim()]]
    .filter(([k, v]) => v && !(k === 'am' && !(Number(amount) > 0)))
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `upi://pay?${q}`;
}

// ---------- units ----------
/** Each unit as a factor of the group's base unit (temperature is special). */
export const UNITS = {
  length: { base: 'm', units: { mm: 0.001, cm: 0.01, m: 1, km: 1000, in: 0.0254, ft: 0.3048, yd: 0.9144, mi: 1609.344, gaj: 0.9144 } },
  weight: { base: 'kg', units: { mg: 1e-6, g: 0.001, kg: 1, quintal: 100, tonne: 1000, oz: 0.028349523125, lb: 0.45359237, tola: 0.01166381 } },
  area: { base: 'm²', units: { 'cm²': 1e-4, 'm²': 1, 'km²': 1e6, 'ft²': 0.09290304, 'gaj²': 0.83612736, acre: 4046.8564224, hectare: 10000, bigha: 2529.2852 } },
  volume: { base: 'L', units: { ml: 0.001, L: 1, 'm³': 1000, cup: 0.24, 'gal (US)': 3.785411784, 'fl oz': 0.0295735295625 } },
  temperature: { base: '°C', units: { '°C': 1, '°F': 1, K: 1 } },
  speed: { base: 'km/h', units: { 'km/h': 1, 'm/s': 3.6, mph: 1.609344, knot: 1.852 } },
  data: { base: 'MB', units: { KB: 1 / 1024, MB: 1, GB: 1024, TB: 1024 * 1024 } },
};
export function convert(value, from, to, group) {
  const v = Number(value);
  if (!Number.isFinite(v)) return NaN;
  if (group === 'temperature') {
    const c = from === '°F' ? (v - 32) * 5 / 9 : from === 'K' ? v - 273.15 : v;
    return to === '°F' ? c * 9 / 5 + 32 : to === 'K' ? c + 273.15 : c;
  }
  const g = UNITS[group];
  return (v * g.units[from]) / g.units[to];
}
/** A converted number, readable: no 0.30000000000000004, big ones grouped the Indian way. */
export function niceNumber(n) {
  if (!Number.isFinite(n)) return '—';
  if (n !== 0 && (Math.abs(n) >= 1e12 || Math.abs(n) < 1e-6)) return n.toExponential(4).replace(/\.?0+e/, 'e');
  const r = Number(n.toPrecision(10));
  const [i, f] = String(Math.abs(r) >= 1e21 ? r : r.toFixed(Math.min(8, Math.max(0, 9 - String(Math.trunc(Math.abs(r))).length)))).split('.');
  const neg = i.startsWith('-');
  const d = neg ? i.slice(1) : i;
  const g = d.length > 3 ? d.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + d.slice(-3) : d;
  const frac = (f || '').replace(/0+$/, '');
  return `${neg ? '−' : ''}${g}${frac ? '.' + frac : ''}`;
}

// ---------- words ----------
/** Words, characters (with and without spaces), sentences, paragraphs, lines and reading time. Works for Hindi too. */
export function countText(text) {
  const t = String(text || '');
  const words = (t.match(/[\p{L}\p{M}\p{N}]+(?:['’\-][\p{L}\p{M}\p{N}]+)*/gu) || []).length;
  const chars = [...t].length;
  const noSpace = [...t.replace(/\s/g, '')].length;
  const sentences = t.trim() ? (t.match(/[^.!?।]+[.!?।]+|[^.!?।]+$/g) || []).filter((s) => /[\p{L}\p{N}]/u.test(s)).length : 0;
  const paragraphs = t.split(/\n\s*\n/).filter((p) => p.trim()).length;
  const lines = t ? t.split('\n').length : 0;
  return { words, chars, noSpace, sentences, paragraphs, lines, minutes: words / 200 };
}
