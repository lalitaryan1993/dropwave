// The picture of a phone screen that DropWave's helper streams over adb (see electron/screen2.cjs), drawn on a canvas.
import { api } from './lib.js';
import '../electron/capture-core.js';

const C = window.DWCapture;

/** Draws pane `id` on the canvas in `ref` until the returned function is called. `onUp` runs with every picture. */
export function drawScreen(id, ref, onUp) {
  let dec = null, config = null, needKey = true, gone = false;
  const again = () => api.screenSend(id, { t: 'refresh' });
  const make = () => {
    if (dec && dec.state !== 'closed') dec.close();
    dec = new VideoDecoder({
      output: (f) => {
        const c = ref.current;
        if (c) { if (c.width !== f.displayWidth || c.height !== f.displayHeight) { c.width = f.displayWidth; c.height = f.displayHeight; } c.getContext('2d', { alpha: false }).drawImage(f, 0, 0); }
        f.close(); if (!gone) onUp();
      },
      error: () => { needKey = true; if (gone) return; again(); if (config) make(); },
    });
    dec.configure({ codec: C.codecFrom(config), optimizeForLatency: true, hardwareAcceleration: 'prefer-hardware' });
    needKey = true;
  };
  const off = api.onScreenFrame((m) => {
    if (m.pane !== id) return;
    const b = m.data instanceof Uint8Array ? m.data : new Uint8Array(m.data);
    if (m.type === 1) { config = b.slice(); make(); return; }
    if ((m.type !== 0 && m.type !== 2) || dec?.state !== 'configured') return;
    if (m.type === 2) {
      const both = new Uint8Array(config.length + b.length); both.set(config); both.set(b, config.length);
      dec.decode(new EncodedVideoChunk({ type: 'key', timestamp: m.pts, data: both })); needKey = false;
    } else if (!needKey) {
      // Over Wi-Fi the picture comes in bursts: they are decoded in no time. Only a PC that really can't keep up skips ahead.
      if (dec.decodeQueueSize > 45) { needKey = true; again(); return; }
      dec.decode(new EncodedVideoChunk({ type: 'delta', timestamp: m.pts, data: b }));
    }
  });
  return () => { gone = true; off(); if (dec && dec.state !== 'closed') dec.close(); };
}
