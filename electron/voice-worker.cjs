// The listening and the natural voice, in a process of their own (voice.cjs starts it), so the app never waits for them.
// In:  { do: 'open', asr, tts } | { do: 'sound', x } 32 ms from the microphone | { do: 'cut' } forget what is half heard |
//      { do: 'mode', awake, clever } | { do: 'say', id, text, lang, voice }
// Out: { t: 'open', asr, tts, ms } | { t: 'voice', on } somebody talks | { t: 'heard', text, u, ms } | { t: 'said', id, pcm, rate } | { t: 'failed', id, what }
const { understand, likely, sound, apart } = require('./say.cjs');

/** Said fast or over noise, "DropWave" is written down as "job ne" or "drawing". So the first words are held against the
 *  sound itself: was that the name? (Measured: the name -8 to -16, "Bhaiya", "Robert" and even "double wave" -21 to -43.) */
async function named(asr, f, clever) {
  const w = f.text.replace(/[^\p{L}\p{N}' ]+/gu, ' ').trim().split(/\s+/); let best = null;
  for (let n = 1; n <= 3 && n < w.length; n++) {
    const rest = w.slice(n).join(' '), d = apart(sound(w.slice(0, n).join(' ')), sound('drop wave')), u = understand(`drop wave ${rest}`), known = !!u?.id && u.id !== 'other' && (u.own || u.d < 0.14);
    if (d > 0.66 || !u?.id || (!known && !(clever && d < 0.5 && w.length - n > 1))) continue;
    const g = (await asr.fits(`Drop wave, ${rest}.`)).lp - f.lp; if (g > (known ? -18.5 : -14) && (!best || (known && !best.known) || (known === best.known && g > best.g))) best = { g, known, text: `Drop wave, ${rest}` };
  }
  return best?.text;
}

/** Sound -> what was meant. The text decides when it is clear; when it is not, the few likely phrases are held against
 *  the sound itself, which is far better at telling them apart than the spelling. */
async function hear(asr, pcm, awake, clever) {
  const f = await asr.write(pcm); let u = understand(f.text, awake); if (!u) { const t = await named(asr, f, clever); if (t) { f.text = t; u = understand(t); } }
  const gap = async (t) => { const x = await asr.fits(t); return (x.lp - f.lp) / x.n; };
  if (u && u.id === 'add') {
    const got = [];
    for (const [i, x] of u.items.entries()) {
      if (x.sure || i > 4) { got.push(x.near[0].w); continue; }
      let best = null; for (const c of [...x.near.filter((n) => n.d < 0.5).map((n) => n.w), x.heard]) { const list = u.items.map((y, k) => (k < i ? got[k] : k === i ? c : y.sure ? y.near[0].w : y.heard)), t = `${awake && !u.wake ? '' : 'Drop wave, '}${u.frame.replace('{items}', list.join(', ').replace(/, ([^,]*)$/, u.lang === 'hi' ? ' aur $1' : ' and $1'))}.`, g = (await gap(t)) - (c === x.heard ? 1.6 : 0); if (!best || g > best.g) best = { c, g }; }
      got.push(best.c);
    }
    return { text: f.text, u: { ...u, items: [...new Set(got)], mid: undefined } };
  }
  if (u && u.id !== 'other' && (!u.id || (u.d <= 0.16 && u.gap >= 0.06))) return { text: f.text, u };
  const c = []; for (const p of likely(f.text, awake)) c.push({ ...p, g: await gap(p.text) });
  for (const x of c) x.score = x.g - 4 * x.d;
  c.sort((a, b) => b.score - a.score);
  if (c.length && c[0].g > (clever ? -2.4 : -3.3) && c[0].score > -3.75 && (!c[1] || c[0].score - c[1].score > 0.35)) return { text: f.text, u: { wake: !!u?.wake, id: c[0].id, arg: c[0].arg, lang: c[0].lang, items: [], g: c[0].g } };
  return { text: f.text, u: u && u.id !== 'other' && u.d > 0.2 ? { ...u, id: 'other' } : u };
}

if (process.parentPort) {
  let asr = null, tts = null, ear = null, mode = { awake: false, clever: false }, early = null, waiting = 0, line = Promise.resolve();
  const out = (m) => process.parentPort.postMessage(m), failed = (what, id) => (e) => out({ t: 'failed', id, what, text: String(e?.message || e).slice(0, 300) });
  // One thing at a time for the big models; the ear goes on beside them.
  const turn = (fn) => { const p = line.then(fn); line = p.catch(() => {}); return p; };
  try { require('node:os').setPriority(0, -7); } catch { /* as it is */ } // an answer should not wait for a busy PC
  async function open(m) {
    const ort = require('onnxruntime-node'); let ms = 0;
    if (m.asr && !asr) {
      const { Asr } = require('./asr.cjs'), { Vad, Ear } = require('./ear.cjs'), a = await new Asr(ort, m.asr).load(), v = await new Vad().load(ort);
      await a.write(new Float32Array(8000)); const t = performance.now(); await a.write(new Float32Array(32000)); ms = Math.round(performance.now() - t); asr = a;
      ear = new Ear(v, {
        voice: (on) => out({ t: 'voice', on }),
        early: (pcm) => { if (waiting) return false; const awake = mode.awake; early = { n: pcm.length, awake, p: turn(() => hear(asr, pcm, awake, mode.clever)) }; early.p.catch(() => {}); return early.p.then((r) => !!r.u?.id && r.u.id !== 'other').catch(() => false); },
        done: (pcm, more, t0) => {
          const e = early; early = null; if (waiting > 2) return; waiting++; // far behind: what was said long ago is of no use
          // Heard already while it was quiet, and nothing came after it: that is the answer.
          const quiet = e && !more && e.awake === mode.awake && pcm.length - e.n <= 24 * 512;
          (quiet ? e.p : turn(() => hear(asr, pcm, mode.awake, mode.clever))).then((r) => out({ t: 'heard', ...r, more, ms: Math.round(performance.now() - t0) }), failed('hear')).finally(() => { waiting--; });
        },
      });
    }
    out({ t: 'open', asr: !!asr, tts: !!tts, ms });
    // Its own voice takes as long again to load: it listens meanwhile (Windows' voice answers until then).
    if (m.tts && !tts) { const { Tts } = require('./tts.cjs'); new Tts(ort, m.tts).load().then((v) => { tts = v; out({ t: 'open', asr: !!asr, tts: true, ms: 0 }); }).catch(failed('open')); }
  }
  process.parentPort.on('message', ({ data: m }) => {
    if (m.do === 'sound') ear?.push(m.x); else if (m.do === 'cut') ear?.cut(); else if (m.do === 'mode') mode = { awake: m.awake, clever: m.clever };
    else if (m.do === 'open') turn(() => open(m)).catch(failed('open'));
    else if (m.do === 'say') turn(async () => out({ t: 'said', id: m.id, ...(await tts.speak(m.text, m.lang, { voice: m.voice })) })).catch(failed('say', m.id));
  });
}
module.exports = { hear };
