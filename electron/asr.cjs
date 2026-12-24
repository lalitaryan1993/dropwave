// Writes down short speech, Hinglish or English, on this PC: Whisper-Hindi2Hinglish-Swift (Oriserve, Apache-2.0, made
// from OpenAI's whisper-base) through ONNX Runtime. Takes 16 kHz mono samples, gives back text in English letters.
const fs = require('node:fs'), path = require('node:path');

const RATE = 16000, N = 400, HOP = 160, MELS = 80, BINS = N / 2 + 1;
const SOT = 50258, EN = 50259, TRANSCRIBE = 50359, NO_TIMES = 50363, EOT = 50257, LAYERS = 6;

// ---------- sound -> the picture Whisper looks at (log mel, as in OpenAI's code) ----------
const HANN = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const CO = Float64Array.from({ length: N }, (_, i) => Math.cos((2 * Math.PI * i) / N)), SI = Float64Array.from({ length: N }, (_, i) => -Math.sin((2 * Math.PI * i) / N));
/** A 400-point Fourier transform, split by 2, 2, 2, 2, 5, 5. */
function fft(x, n, off, step, re, im, o) {
  if (n === 1) { re[o] = x[off]; im[o] = 0; return; }
  const p = n % 2 ? 5 : 2, m = n / p, w = N / n, tr = new Float64Array(p), ti = new Float64Array(p);
  for (let q = 0; q < p; q++) fft(x, m, off + q * step, step * p, re, im, o + q * m);
  for (let k = 0; k < m; k++) {
    for (let q = 0; q < p; q++) { const a = (q * k * w) % N, r = re[o + q * m + k], i = im[o + q * m + k]; tr[q] = r * CO[a] - i * SI[a]; ti[q] = r * SI[a] + i * CO[a]; }
    for (let h = 0; h < p; h++) { let r = 0, i = 0; for (let q = 0; q < p; q++) { const a = (q * h * (N / p)) % N; r += tr[q] * CO[a] - ti[q] * SI[a]; i += tr[q] * SI[a] + ti[q] * CO[a]; } re[o + h * m + k] = r; im[o + h * m + k] = i; }
  }
}
const MEL = (() => {
  const hz = (m) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp((Math.log(6.4) / 27) * (m - 15))), mel = (f) => (f < 1000 ? (3 * f) / 200 : 15 + (Math.log(f / 1000) * 27) / Math.log(6.4));
  const pts = Array.from({ length: MELS + 2 }, (_, i) => hz((mel(RATE / 2) * i) / (MELS + 1)));
  return Array.from({ length: MELS }, (_, m) => { const [a, b, c] = pts.slice(m, m + 3), out = []; for (let k = 0; k < BINS; k++) { const f = (k * RATE) / N, v = Math.max(0, Math.min((f - a) / (b - a), (c - f) / (c - b))) * (2 / (c - a)); if (v) out.push([k, v]); } return out; });
})();
function logMel(pcm, FRAMES) {
  const out = new Float32Array(MELS * FRAMES).fill(-10), n = Math.min(FRAMES, Math.ceil(pcm.length / HOP) + 2), p = new Float32Array(BINS), at = (i) => pcm[i < 0 ? -i : i] || 0;
  let top = -10; const f = new Float64Array(N), re = new Float64Array(N), im = new Float64Array(N);
  for (let t = 0; t < n; t++) {
    for (let i = 0; i < N; i++) f[i] = at(t * HOP + i - N / 2) * HANN[i];
    fft(f, N, 0, 1, re, im, 0); for (let k = 0; k < BINS; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    for (let m = 0; m < MELS; m++) { let s = 0; for (const [k, v] of MEL[m]) s += p[k] * v; const l = Math.log10(Math.max(1e-10, s)); out[m * FRAMES + t] = l; if (l > top) top = l; }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], top - 8) + 4) / 4;
  return out;
}

class Asr {
  /** frames: how much it looks at, 100 a second. The encoder file is cut to the same length. */
  constructor(ort, dir, { encoder = 'encoder.onnx', frames = 1000 } = {}) { Object.assign(this, { ort, dir, encoder, frames }); }
  async load(threads = 4) {
    const o = { intraOpNumThreads: threads, interOpNumThreads: 1, graphOptimizationLevel: 'all', executionProviders: ['cpu'], logSeverityLevel: 3, enableCpuMemArena: false };
    this.enc = await this.ort.InferenceSession.create(path.join(this.dir, this.encoder), o);
    this.dec = await this.ort.InferenceSession.create(path.join(this.dir, 'decoder_model_merged_quantized.onnx'), o);
    const v = JSON.parse(fs.readFileSync(path.join(this.dir, 'vocab.json'), 'utf8')); this.words = []; for (const [w, i] of Object.entries(v)) this.words[i] = w;
    // GPT-2's way of writing bytes as letters
    const bs = []; for (const [a, b] of [[33, 126], [161, 172], [174, 255]]) for (let i = a; i <= b; i++) bs.push(i);
    this.bytes = new Map(bs.map((b) => [String.fromCharCode(b), b])); let n = 0; for (let b = 0; b < 256; b++) if (!bs.includes(b)) this.bytes.set(String.fromCharCode(256 + n++), b);
    this.ids = v; this.letters = new Map([...this.bytes].map(([c, b]) => [b, c]));
    this.ranks = new Map(fs.readFileSync(path.join(this.dir, 'merges.txt'), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#version')).map((l, i) => [l, i]));
    return this;
  }
  /** Text -> the model's own pieces of words (byte pairs, as GPT-2). */
  tokens(text) {
    const out = [];
    for (const m of text.matchAll(/ ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+/gu)) {
      let w = [...Buffer.from(m[0], 'utf8')].map((b) => this.letters.get(b));
      while (w.length > 1) { let at = -1, low = Infinity; for (let i = 0; i < w.length - 1; i++) { const k = this.ranks.get(`${w[i]} ${w[i + 1]}`); if (k < low) { low = k; at = i; } } if (at < 0) break; w.splice(at, 2, w[at] + w[at + 1]); }
      out.push(...w.map((x) => this.ids[x]));
    }
    return out;
  }
  #none() { const p = {}; for (let l = 0; l < LAYERS; l++) for (const w of ['decoder', 'encoder']) for (const k of ['key', 'value']) p[`${l}.${w}.${k}`] = new this.ort.Tensor('float32', new Float32Array(0), [1, 8, 0, 64]); return p; }
  /** How well this sentence fits what was heard last: the log of its chance, summed over its pieces. */
  async fits(text) {
    const T = this.ort.Tensor, t = [...this.tokens(` ${text}`), EOT], ids = [SOT, EN, TRANSCRIBE, NO_TIMES, ...t.slice(0, -1)], feed = { input_ids: new T('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), encoder_hidden_states: this.heard, use_cache_branch: new T('bool', [false], [1]) };
    const past = this.#none(); for (const k in past) feed[`past_key_values.${k}`] = past[k];
    const { logits } = await this.dec.run(feed), V = logits.dims[2]; let lp = 0;
    for (const [i, id] of t.entries()) { const L = logits.data.subarray((i + 3) * V, (i + 4) * V); let top = -Infinity; for (let k = 0; k <= EOT; k++) if (L[k] > top) top = L[k]; let sum = 0; for (let k = 0; k <= EOT; k++) sum += Math.exp(L[k] - top); lp += L[id] - top - Math.log(sum); }
    return { lp, n: t.length };
  }
  /** -> { text, sure } : sure is the mean chance of the words it wrote, 0 to 1. */
  async write(pcm, max = 48) {
    const T = this.ort.Tensor, { last_hidden_state: h } = await this.enc.run({ input_features: new T('float32', logMel(pcm, this.frames), [1, MELS, this.frames]) });
    this.heard = h; let past = this.#none();
    let ids = [SOT, EN, TRANSCRIBE, NO_TIMES], first = true, logp = 0; const out = [];
    while (out.length < max) {
      const feed = { input_ids: new T('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]), encoder_hidden_states: h, use_cache_branch: new T('bool', [!first], [1]) };
      for (const k in past) feed[`past_key_values.${k}`] = past[k];
      const r = await this.dec.run(feed), V = r.logits.dims[2], L = r.logits.data.subarray((ids.length - 1) * V, ids.length * V);
      let best = -1; for (let i = 0; i <= EOT; i++) if ((!first || (i !== EOT && i !== 220)) && (best < 0 || L[i] > L[best])) best = i;
      let sum = 0; for (let i = 0; i <= EOT; i++) sum += Math.exp(L[i] - L[best]); logp -= Math.log(sum);
      for (const k in past) if (first || k.includes('decoder')) past[k] = r[`present.${k}`];
      first = false; if (best === EOT) break;
      out.push(best); ids = [best];
      // It sometimes gets stuck and says the same words again and again: once is enough.
      const p = [3, 4, 5, 6, 7, 8, 9, 10, 11, 12].find((k) => out.length >= 2 * k && out.slice(-k).every((x, i) => x === out[out.length - 2 * k + i])); if (p) { out.length -= p; break; }
    }
    const text = Buffer.from([...out.map((i) => this.words[i] || '').join('')].map((c) => this.bytes.get(c) ?? 32)).toString('utf8').trim();
    return { text, sure: Math.exp(logp / (out.length + 1)), lp: logp, n: out.length + 1 };
  }
}
/** Cuts the encoder down to a shorter look: 10 seconds instead of 30, so it answers three times as fast. Only the table
 *  of places (1500 rows) and the declared sizes change. The file is ONNX, that is protobuf. */
function cutEncoder(buf, frames) {
  const rows = frames / 2;
  const num = (b, p) => { let v = 0, m = 1, c; do { c = b[p++]; v += (c & 127) * m; m *= 128; } while (c & 128); return [v, p]; };
  const enc = (v) => { const o = []; do { o.push((v % 128) | (v > 127 ? 128 : 0)); v = Math.floor(v / 128); } while (v); return Buffer.from(o); };
  const each = (b) => { const out = []; let p = 0; while (p < b.length) { const at = p, [tag, q] = num(b, p); const n = Math.floor(tag / 8), w = tag % 8; let end, from = q, v; if (w === 0) [v, end] = num(b, q); else if (w === 2) { const [l, z] = num(b, q); from = z; end = z + l; } else end = q + (w === 1 ? 8 : 4); out.push({ n, w, v, raw: b.subarray(at, end), body: b.subarray(from, end) }); p = end; } return out; };
  const field = (n, body) => Buffer.concat([enc(n * 8 + 2), enc(body.length), body]), int = (n, v) => Buffer.concat([enc(n * 8), enc(v)]);
  const map = (b, fn) => Buffer.concat(each(b).map((x) => fn(x) ?? x.raw));
  const size = (from, to) => (x) => (x.n === 2 ? field(2, map(x.body, (t) => (t.n === 1 ? field(1, map(t.body, (sh) => (sh.n === 2 ? field(2, map(sh.body, (d) => (d.n === 1 ? field(1, map(d.body, (k) => (k.n === 1 && k.v === from ? int(1, to) : null))) : null))) : null))) : null))) : null);
  let cut = 0;
  const out = map(buf, (m) => (m.n !== 7 ? null : field(7, map(m.body, (g) => {
    if (g.n === 11) return field(11, map(g.body, size(3000, frames)));
    if (g.n === 12) return field(12, map(g.body, size(1500, rows)));
    if (g.n === 13) return Buffer.alloc(0); // the sizes in between: worked out again
    if (g.n !== 5) return null;
    const t = each(g.body), dims = t.filter((x) => x.n === 1).flatMap((x) => (x.w === 0 ? [x.v] : (() => { const d = []; let p = 0; while (p < x.body.length) { const [v, q] = num(x.body, p); d.push(v); p = q; } return d; })()));
    if (dims.length !== 2 || dims[0] !== 1500) return null;
    cut++; return field(5, Buffer.concat([int(1, rows), int(1, dims[1]), ...t.filter((x) => x.n !== 1).map((x) => (x.n === 9 ? field(9, x.body.subarray(0, (x.body.length / 1500) * rows)) : x.raw))]));
  }))));
  if (cut !== 1) throw new Error('This encoder is not the one expected');
  return out;
}

module.exports = { Asr, logMel, cutEncoder };
