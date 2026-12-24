// Finds the sentences in what the microphone gives: a small model (Silero VAD, MIT licence, vad/silero.onnx) tells a
// person talking from a fan, music or traffic, 31 times a second. Only a person's words go on to the listener.
const fs = require('node:fs'), path = require('node:path');
const N = 512, PRE = 10, LONG = 230; // one chunk is 32 ms; a third of a second from before; 7.4 s at most in one piece

class Vad {
  async load(ort) { this.ort = ort; this.s = await ort.InferenceSession.create(fs.readFileSync(path.join(__dirname, 'vad', 'silero.onnx')), { intraOpNumThreads: 1, interOpNumThreads: 1 }); this.sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), []); this.reset(); return this; }
  reset() { this.state = new this.ort.Tensor('float32', new Float32Array(256), [2, 1, 128]); this.tail = new Float32Array(64); }
  async p(x) {
    const b = new Float32Array(64 + N); b.set(this.tail); b.set(x, 64); this.tail = x.slice(N - 64);
    const r = await this.s.run({ input: new this.ort.Tensor('float32', b, [1, 64 + N]), state: this.state, sr: this.sr }); this.state = r.stateN; return r.output.data[0];
  }
}

/** push() the chunks in order. on.voice(true|false): somebody talks; on.early(pcm): it may be over; on.done(pcm, more, when the last word was said):
 *  a whole sentence, or (more) a piece of long talk. early() may return true when that was all that was meant. */
class Ear {
  constructor(vad, on) { this.vad = vad; this.on = on; this.line = Promise.resolve(); this.clear(); }
  clear() { this.pre = []; this.run = null; this.hits = 0; this.still = 0; this.talk = 0; this.sure = false; }
  cut() { this.line = this.line.then(() => { if (this.run) this.on.voice(false); this.clear(); this.vad.reset(); }); }
  push(x) { this.line = this.line.then(() => this.take(x)).catch((e) => console.error('[ear]', e.message)); return this.line; }
  async take(x) {
    const p = await this.vad.p(x);
    if (!this.run) {
      this.pre.push(x); if (this.pre.length > PRE + 3) this.pre.shift();
      this.hits = p > 0.5 ? this.hits + 1 : Math.max(0, this.hits - 1);
      if (this.hits >= 3) { this.run = this.pre; this.pre = []; this.still = 0; this.talk = 3; this.sure = false; this.last = performance.now(); this.on.voice(true); }
      return;
    }
    this.run.push(x); if (p > 0.45) { this.still = 0; this.talk++; this.sure = false; this.last = performance.now(); } else if (p < 0.35 || this.still) this.still++;
    if (this.run.length >= LONG) { this.on.done(join(this.run), true, performance.now()); this.run = this.run.slice(-32); this.talk = 1; this.still = 0; return; }
    if (this.still === 8 && this.talk >= 8) { const at = this.run; Promise.resolve(this.on.early(join(at))).then((yes) => { if (yes && this.run === at && this.still) this.sure = true; }); }
    if (this.still < (this.sure ? 13 : this.talk < 34 ? 30 : 19)) return; // after a word or two, wait longer: "DropWave", a breath, the rest
    const all = this.run, enough = this.talk >= 8; this.clear(); this.on.voice(false); if (enough) this.on.done(join(all), false, this.last);
  }
}
/** The chunks as one sound, at a steady loudness. */
function join(run) {
  const pcm = new Float32Array(run.length * N); run.forEach((c, i) => pcm.set(c, i * N));
  let top = 0; for (const v of pcm) if (Math.abs(v) > top) top = Math.abs(v); if (top > 0.002 && top < 0.5) for (let i = 0; i < pcm.length; i++) pcm[i] *= 0.5 / top;
  return pcm;
}
module.exports = { Vad, Ear, N };
