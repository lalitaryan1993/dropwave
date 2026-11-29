// DropWave's call sounds, made with Web Audio (no sound files to ship): the incoming ring, a short
// rising marimba phrase that repeats, and the soft "tring tring" the caller hears while it rings.
// Shared by the PC app and the phone page. DWRing.incoming() / DWRing.outgoing() / DWRing.stop().
(function () {
  let ctx = null;
  let out = null; // this ring's own volume, so stop() silences notes already scheduled
  let timer = null;
  let mode = null;

  function audio() {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return null;
    if (!ctx) ctx = new A();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  // One mallet note: a sine with a quieter octave on top, a quick strike and a long fade.
  function mallet(c, dest, freq, t, len, vol) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(dest);
    for (const [mult, level] of [[1, 1], [2.01, 0.22], [4.02, 0.05]]) {
      const o = c.createOscillator();
      const og = c.createGain();
      o.type = 'sine';
      o.frequency.value = freq * mult;
      og.gain.value = level;
      o.connect(og); og.connect(g);
      o.start(t); o.stop(t + len + 0.05);
    }
  }

  // A soft tone for the caller's "ringing" (two short rings, then a pause).
  function tone(c, dest, t, len) {
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07, t + 0.04);
    g.gain.setValueAtTime(0.07, t + len - 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    g.connect(dest);
    for (const f of [425, 450]) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.value = f;
      o.connect(g);
      o.start(t); o.stop(t + len + 0.05);
    }
  }

  const PATTERNS = {
    // E5 G#5 B5 E6 … B5 E6: bright, friendly, easy to recognise from another room
    in: { every: 2600, play: (c, d, t) => [[659.25, 0], [830.61, 0.16], [987.77, 0.32], [1318.51, 0.48], [987.77, 0.86], [1318.51, 1.02]].forEach(([f, at]) => mallet(c, d, f, t + at, 1.1, 0.2)) },
    out: { every: 3000, play: (c, d, t) => { tone(c, d, t, 0.4); tone(c, d, t + 0.6, 0.4); } },
  };

  function start(kind) {
    if (mode === kind) return;
    stop();
    const c = audio();
    if (!c) return;
    mode = kind;
    out = c.createGain();
    out.gain.value = 1;
    out.connect(c.destination);
    const p = PATTERNS[kind];
    const dest = out;
    const tick = () => p.play(c, dest, c.currentTime + 0.05);
    tick();
    timer = setInterval(tick, p.every);
  }

  function stop() {
    clearInterval(timer);
    timer = null;
    mode = null;
    if (out && ctx) {
      const o = out;
      o.gain.setTargetAtTime(0, ctx.currentTime, 0.03); // quick fade, no click
      setTimeout(() => { try { o.disconnect(); } catch {} }, 300);
    }
    out = null;
  }

  window.DWRing = { incoming: () => start('in'), outgoing: () => start('out'), stop };
})();
