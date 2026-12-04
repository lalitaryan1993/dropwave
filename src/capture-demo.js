// Demo stream for screenshots and checks of the phone screen window (#mirror=demo&demo=1):
// a made-up "game" drawn on a canvas, H.264-encoded here and sent the way a phone sends it
// (size, codec config, key and delta frames in Annex B, sound as 16-bit stereo PCM).
// It has black bars at the sides and a notch strip, like a phone game. No real game, no real screen.
import '../electron/capture-core.js';

const C = window.DWCapture;

function scene(g, W, H, t) {
  g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
  // The game's own picture is 18:9 inside a 20:9 screen: bars of ~6 % on each side, plus a notch strip.
  const bar = Math.round(W * 0.06), notch = Math.round(W * 0.025);
  const x0 = bar + notch, x1 = W - bar, w = x1 - x0;
  g.save(); g.beginPath(); g.rect(x0, 0, w, H); g.clip();
  const sky = g.createLinearGradient(0, 0, 0, H * 0.55);
  sky.addColorStop(0, '#1b0b3a'); sky.addColorStop(1, '#ff4f8b');
  g.fillStyle = sky; g.fillRect(x0, 0, w, H * 0.55);
  // sun
  const cx = x0 + w / 2, hy = H * 0.55;
  const sun = g.createLinearGradient(0, hy - 150, 0, hy);
  sun.addColorStop(0, '#ffe066'); sun.addColorStop(1, '#ff6a3d');
  g.fillStyle = sun; g.beginPath(); g.arc(cx, hy, 130, Math.PI, 0); g.fill();
  for (let i = 0; i < 6; i++) { g.fillStyle = '#ff4f8b'; g.fillRect(cx - 140, hy - 18 - i * 20, 280, 4 + i); }
  // hills
  g.fillStyle = '#2a0f4f';
  g.beginPath(); g.moveTo(x0, hy);
  for (let x = 0; x <= w; x += 20) g.lineTo(x0 + x, hy - 30 - 22 * Math.sin((x + t * 20) / 90) - 12 * Math.sin((x - t * 9) / 37));
  g.lineTo(x1, hy); g.fill();
  // ground with a moving grid
  const gr = g.createLinearGradient(0, hy, 0, H);
  gr.addColorStop(0, '#12002a'); gr.addColorStop(1, '#05000f');
  g.fillStyle = gr; g.fillRect(x0, hy, w, H - hy);
  g.strokeStyle = 'rgba(0, 240, 255, 0.55)'; g.lineWidth = 2;
  for (let i = -12; i <= 12; i++) { g.beginPath(); g.moveTo(cx + i * 18, hy); g.lineTo(cx + i * 170, H); g.stroke(); }
  for (let k = 0; k < 10; k++) {
    const p = ((k + (t * 1.6) % 1) / 10) ** 2, y = hy + p * (H - hy);
    g.globalAlpha = 0.25 + p * 0.75; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y); g.stroke();
  }
  g.globalAlpha = 1;
  // the player's ship
  const sx = cx + Math.sin(t * 1.3) * w * 0.18, sy = H * 0.8;
  g.fillStyle = '#00f0ff'; g.shadowColor = '#00f0ff'; g.shadowBlur = 24;
  g.beginPath(); g.moveTo(sx, sy - 34); g.lineTo(sx + 52, sy + 16); g.lineTo(sx, sy + 4); g.lineTo(sx - 52, sy + 16); g.closePath(); g.fill();
  g.shadowBlur = 0;
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(sx, sy - 18); g.lineTo(sx + 12, sy + 2); g.lineTo(sx - 12, sy + 2); g.fill();
  // orbs to collect
  for (let i = 0; i < 4; i++) {
    const p = ((t * 0.5 + i / 4) % 1) ** 2, y = hy + p * (H - hy), x = cx + Math.sin(i * 2.1) * p * w * 0.4;
    g.fillStyle = i % 2 ? '#ffe066' : '#7cff6b'; g.beginPath(); g.arc(x, y, 4 + p * 16, 0, Math.PI * 2); g.fill();
  }
  // HUD
  g.font = '700 26px "Segoe UI", system-ui, sans-serif'; g.fillStyle = '#fff'; g.textBaseline = 'top';
  g.fillText(`SCORE ${String(Math.floor(t * 137) % 100000).padStart(6, '0')}`, x0 + 24, 20);
  g.textAlign = 'right'; g.fillText(`LAP ${1 + (Math.floor(t / 20) % 3)}/3`, x1 - 24, 20);
  g.textAlign = 'center'; g.font = '600 15px "Segoe UI", system-ui, sans-serif'; g.fillStyle = 'rgba(255,255,255,0.7)';
  g.fillText('NEON DRIFT · DEMO', cx, 24);
  g.textAlign = 'left';
  g.restore();
}

/** Starts the demo; emit(type, pts, bytes) gets frames like the phone's. Returns stop(). */
export function startDemo(emit, { width = 1280, height = 576, fps = 60, sound = true } = {}) {
  const canvas = new OffscreenCanvas(width, height);
  const g = canvas.getContext('2d');
  let config = null, stopped = false, n = 0;
  const t0 = performance.now();
  const size = new Uint8Array(8); new DataView(size.buffer).setUint32(0, width); new DataView(size.buffer).setUint32(4, height);
  emit(3, 0, size);
  const enc = new VideoEncoder({
    output: (chunk) => {
      const buf = new Uint8Array(chunk.byteLength); chunk.copyTo(buf);
      const units = C.nals(buf);
      const ps = units.filter((u) => [7, 8].includes(u[0] & 0x1f));
      const rest = units.filter((u) => ![7, 8, 9].includes(u[0] & 0x1f));
      const annexB = (us) => { const parts = []; for (const u of us) parts.push(0, 0, 0, 1, ...u); return Uint8Array.from(parts); };
      if (ps.length) {
        const c = annexB(ps);
        if (!config || c.length !== config.length || c.some((v, i) => v !== config[i])) { config = c; emit(1, 0, c); }
      }
      emit(chunk.type === 'key' ? 2 : 0, chunk.timestamp, annexB(rest));
    },
    error: (e) => console.warn('demo encoder', e),
  });
  enc.configure({ codec: 'avc1.42002a', width, height, bitrate: 8e6, framerate: fps, latencyMode: 'realtime', avc: { format: 'annexb' } });
  const timer = setInterval(() => {
    if (stopped || enc.encodeQueueSize > 4) return;
    const t = (performance.now() - t0) / 1000;
    scene(g, width, height, t);
    const f = new VideoFrame(canvas, { timestamp: Math.round(t * 1e6) });
    enc.encode(f, { keyFrame: n++ % (fps * 2) === 0 });
    f.close();
  }, 1000 / fps);
  // A soft chord, 40 ms at a time, stamped with the same clock as the picture.
  let at = 0;
  const audio = sound ? setInterval(() => {
    const frames = 1920, pcm = new Uint8Array(frames * 4), v = new DataView(pcm.buffer);
    for (let i = 0; i < frames; i++, at++) {
      const s = (Math.sin(at * 2 * Math.PI * 220 / 48000) + Math.sin(at * 2 * Math.PI * 277 / 48000) + Math.sin(at * 2 * Math.PI * 330 / 48000)) * 1200;
      v.setInt16(i * 4, s, true); v.setInt16(i * 4 + 2, s, true);
    }
    emit(4, Math.round((performance.now() - t0) * 1000), pcm);
  }, 40) : null;
  emit(6, 0, new TextEncoder().encode(JSON.stringify({ w: width, h: height, fps, res: '720p', quality: 'balanced', game: false, kbps: 8000, maxFps: 120, nativeW: 2400, nativeH: 1080 })));
  return {
    probe: (s) => setTimeout(() => emit(5, 0, new TextEncoder().encode(String(s))), 14),
    stop: () => { stopped = true; clearInterval(timer); if (audio) clearInterval(audio); try { enc.close(); } catch {} },
  };
}
