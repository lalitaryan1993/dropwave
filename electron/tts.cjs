// A natural voice for the answers, on this PC: Supertonic 3 (Supertone; code MIT, model OpenRAIL-M) through ONNX Runtime.
// Hindi has to come in Devanagari. Follows Supertone's own example (nodejs/helper.js).
const fs = require('node:fs'), path = require('node:path');

class Tts {
  constructor(ort, dir) { this.ort = ort; this.dir = dir; }
  async load(threads = 4) {
    const o = { intraOpNumThreads: threads, interOpNumThreads: 1, executionProviders: ['cpu'], logSeverityLevel: 3, enableCpuMemArena: false }, at = (f) => path.join(this.dir, f);
    for (const [k, f] of [['dp', 'duration_predictor'], ['text', 'text_encoder'], ['flow', 'vector_estimator'], ['voc', 'vocoder']]) this[k] = await this.ort.InferenceSession.create(at(`${f}.int8.onnx`), o);
    const c = JSON.parse(fs.readFileSync(at('tts.json'), 'utf8')), b = fs.readFileSync(at('unicode_indexer.bin')), v = fs.readFileSync(at('voice.bin'));
    this.rate = c.ae.sample_rate; this.chunk = c.ae.base_chunk_size * c.ttl.chunk_compress_factor; this.dim = c.ttl.latent_dim * c.ttl.chunk_compress_factor;
    this.index = new Int32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
    // voices: [how many, 50, 256, how many, 8, 16], then all the long ones, then all the short ones
    const d = [...new BigInt64Array(v.buffer.slice(v.byteOffset, v.byteOffset + 48))].map(Number), f = new Float32Array(v.buffer.slice(v.byteOffset + 48, v.byteOffset + v.length)), long = d[1] * d[2], short = d[4] * d[5];
    this.voices = Array.from({ length: d[0] }, (_, i) => ({ ttl: new this.ort.Tensor('float32', f.slice(i * long, (i + 1) * long), [1, d[1], d[2]]), dp: new this.ort.Tensor('float32', f.slice(d[0] * long + i * short, d[0] * long + (i + 1) * short), [1, d[4], d[5]]) }));
    return this;
  }
  /** -> { pcm: Float32Array, rate } */
  async speak(text, lang = 'en', { voice = 0, speed = 1.05, steps = 6 } = {}) {
    const T = this.ort.Tensor, s = this.voices[voice] || this.voices[0];
    let t = text.normalize('NFKD').replace(/[–—‑]/g, '-').replace(/[“”]/g, '"').replace(/[‘’´`]/g, "'").replace(/[_[\]|/#\\→←♥☆♡©]/g, ' ').replace(/\p{Extended_Pictographic}/gu, '').replace(/ ([,.!?;:'])/g, '$1').replace(/\s+/g, ' ').trim();
    if (!/[.!?;:,'")\]।…]$/.test(t)) t += '.';
    const ids = [...`<${lang}>${t}</${lang}>`].map((c) => BigInt(this.index[c.charCodeAt(0)] ?? -1)).filter((x) => x >= 0n), n = ids.length;
    const text_ids = new T('int64', BigInt64Array.from(ids), [1, n]), text_mask = new T('float32', new Float32Array(n).fill(1), [1, 1, n]);
    const secs = (await this.dp.run({ text_ids, style_dp: s.dp, text_mask })).duration.data[0] / speed, len = Math.max(1, Math.ceil((secs * this.rate) / this.chunk));
    const { text_emb } = await this.text.run({ text_ids, style_ttl: s.ttl, text_mask });
    const noise = new Float32Array(this.dim * len); for (let i = 0; i < noise.length; i++) noise[i] = Math.sqrt(-2 * Math.log(Math.max(1e-10, Math.random()))) * Math.cos(2 * Math.PI * Math.random());
    let latent = new T('float32', noise, [1, this.dim, len]); const latent_mask = new T('float32', new Float32Array(len).fill(1), [1, 1, len]), total_step = new T('float32', [steps], [1]);
    for (let i = 0; i < steps; i++) latent = new T('float32', (await this.flow.run({ noisy_latent: latent, text_emb, style_ttl: s.ttl, text_mask, latent_mask, total_step, current_step: new T('float32', [i], [1]) })).denoised_latent.data, [1, this.dim, len]);
    const wav = (await this.voc.run({ latent })).wav_tts.data;
    return { pcm: wav.slice(0, Math.min(wav.length, Math.floor(secs * this.rate))), rate: this.rate };
  }
}
module.exports = { Tts };
