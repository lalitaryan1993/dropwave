// What "Talk to DropWave" needs on this PC and does not come with the app: the listener (103 MB) and, if wanted, the
// natural voice (145 MB). Fetched once, from fixed versions on Hugging Face, and checked against their known sums.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto');
const { cutEncoder } = require('./asr.cjs');

const ASR = 'https://huggingface.co/Hirecentive-D3l/Whisper-Hindi2Hinglish-Swift-ONNX/resolve/5f3742e111fdb0ee9f6d5356e325a47bd7783b98/';
const TTS = 'https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11/resolve/cca5a0e6c96e1d2c720986bf7e75fcc81dee3ae4/';
const PACKS = {
  asr: { base: ASR, files: [
    ['onnx/encoder_model_quantized.onnx', 23145769, '0cd4fb050fa9138a075571d9bc0228e2a06ae58951cd4210d3d78bfdf1fd5b9f', 'encoder.onnx'],
    ['onnx/decoder_model_merged_quantized.onnx', 79336412, 'ffab3719c07a7055cd818d194e166c8ed6b214e3e80f6c4ea04b201a4cf12cbe'],
    ['vocab.json', 835528, '6788c80b082e9b0d1393147d3a3e62ba19285ac0c82ace8e5ef00f37ead58971'], ['merges.txt', 493869, '2df2990a395e35e8dfbc7511e08c12d56018d8d04691e0133e5d63b21e154dc6']] },
  tts: { base: TTS, files: [
    ['duration_predictor.int8.onnx', 3700147, 'c3eb91414d5ff8a7a239b7fe9e34e7e2bf8a8140d8375ffb14718b1c639325db'], ['text_encoder.int8.onnx', 36416150, 'c7befd5ea8c3119769e8a6c1486c4edc6a3bc8365c67621c881bbb774b9902ff'],
    ['vector_estimator.int8.onnx', 78400833, '20cd86fa5c6effedfda0e7cffe5b0569ca401c440a0c3a1d72bf39286c0db3fd'], ['vocoder.int8.onnx', 25991073, 'e923d60f53f95eb1ce235f1dc33ec56d9c057823c96fa6f8acf98f32b0da6152'],
    ['voice.bin', 517168, '67d5209b0ee8ce6c74105ffbe12fe6a7628aea3b4ba2fcb308a4a67938a93ce8'], ['unicode_indexer.bin', 262144, '8402ca48e5189a8950138580b0fff64db6f072f24ac07cd54ba8b2fbb9883b30'],
    ['tts.json', 8253, '42078d3aef1cd43ab43021f3c54f47d2d75ceb4e75f627f118890128b06a0d09'], ['LICENSE', 1070, '0dfe0d0ba84416fe3879d9a34f4909d8d0137c78d1e95834177b0414ac096fa2']] },
};

function createPacks({ dir, changed, get = fetch }) {
  const home = (k) => path.join(dir, k), have = (k) => fs.existsSync(path.join(home(k), 'ready'));
  let busy = null; // { what, done, total, stop }
  const total = (k) => PACKS[k].files.reduce((s, f) => s + f[1], 0);
  async function fetchPack(k) {
    if (busy || have(k)) return have(k);
    const stop = new AbortController(); busy = { what: k, done: 0, total: total(k), stop }; changed();
    let told = 0; const tell = () => { if (Date.now() - told > 250) { told = Date.now(); changed(); } };
    try {
      fs.mkdirSync(home(k), { recursive: true });
      for (const [name, size, sum, as] of PACKS[k].files) {
        const to = path.join(home(k), as || path.basename(name)), part = `${to}.part`;
        if (fs.existsSync(to)) { busy.done += size; tell(); continue; }
        const r = await get(PACKS[k].base + name, { signal: stop.signal }); if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`);
        const h = crypto.createHash('sha256'), f = await fs.promises.open(part, 'w'); let n = 0;
        try { for await (const b of r.body) { n += b.length; if (n > size) break; h.update(b); await f.write(b); busy.done += b.length; tell(); } } finally { await f.close(); }
        if (n !== size || h.digest('hex') !== sum) { fs.rmSync(part, { force: true }); throw new Error(`${name} did not arrive whole`); }
        if (as === 'encoder.onnx') { fs.writeFileSync(`${to}.new`, cutEncoder(fs.readFileSync(part), 1000)); fs.renameSync(`${to}.new`, to); fs.rmSync(part); } else fs.renameSync(part, to);
      }
      fs.writeFileSync(path.join(home(k), 'ready'), '1'); return true;
    } finally { busy = null; changed(); }
  }
  /** Takes the files away again. */
  function remove() { busy?.stop.abort(); for (const k of Object.keys(PACKS)) fs.rmSync(home(k), { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); changed(); }
  return { home, have, remove, fetch: fetchPack, cancel: () => busy?.stop.abort(), state: () => ({ asr: have('asr'), tts: have('tts'), getting: busy && { what: busy.what, done: busy.done, total: busy.total } }) };
}
module.exports = { createPacks, PACKS };
