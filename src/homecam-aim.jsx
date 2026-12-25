// Home camera, the controls over the live picture: zoom and look around, follow people, light, saved views.
// The phone does the zooming (CamView.kt), so the picture stays sharp; here only { z, x, y } is chosen
// (z = 1 the whole room, x and y the middle of the view, 0..1).
import { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Minus, PersonStanding, Pin, RotateCw, Sun, Bookmark, X, Scan } from 'lucide-react';
import { api } from './lib.js';

const MAX = 8, lim = (v, a, b) => Math.min(b, Math.max(a, v));
export const fit = ({ z, x, y }) => { const k = lim(z, 1, MAX), h = 0.5 / k; return { z: k, x: lim(x, h, 1 - h), y: lim(y, h, 1 - h) }; };
/** Zoom so that what is under the pointer (px, py in the picture) stays under it. */
export const zoomAt = (v, z, px = 0.5, py = 0.5) => { const k = lim(z, 1, MAX); return fit({ z: k, x: v.x + (px - 0.5) / v.z - (px - 0.5) / k, y: v.y + (py - 0.5) / v.z - (py - 0.5) / k }); };

/** The view as the phone tells it, and as the hand wants it meanwhile. */
export function useAim(id, said) {
  const [mine, setMine] = useState(null), want = useRef(null), t = useRef(0), last = useRef(0), idle = useRef(0);
  const view = mine || (said ? { z: said.z, x: said.x, y: said.y } : { z: 1, x: 0.5, y: 0.5 });
  const cur = useRef(view); cur.current = view;
  const go = useCallback((v) => {
    const n = fit(v); want.current = n; setMine(n); cur.current = n;
    clearTimeout(idle.current); idle.current = setTimeout(() => setMine(null), 900);
    const send = () => { t.current = 0; last.current = Date.now(); api.homecamDo(id, 'set', want.current).catch(() => {}); };
    if (!t.current) t.current = setTimeout(send, Math.max(0, 90 - (Date.now() - last.current)));
  }, [id]);
  useEffect(() => () => { clearTimeout(t.current); clearTimeout(idle.current); }, []);
  return { view, cur, go };
}

/** Lies over the picture: drag, wheel, double click, two fingers, keys. */
export function Aim({ stage, aim, said, follow, children }) {
  const { view, cur, go } = aim, box = useRef(null), fingers = useRef(new Map()), [drag, setDrag] = useState(false);
  const at = useCallback((e) => {
    const r = box.current.getBoundingClientRect(), c = stage.current?.querySelector('canvas'), k = c ? Math.min(r.width / c.width, r.height / c.height) : 1, w = c ? c.width * k : r.width, h = c ? c.height * k : r.height;
    return { x: lim((e.clientX - r.left - (r.width - w) / 2) / w, 0, 1), y: lim((e.clientY - r.top - (r.height - h) / 2) / h, 0, 1), w, h };
  }, [stage]);
  useEffect(() => { // React's own wheel listener can't stop the page from scrolling
    const el = box.current, f = (e) => { e.preventDefault(); const p = at(e); go(zoomAt(cur.current, cur.current.z * Math.exp(-lim(e.deltaY, -120, 120) * 0.0022), p.x, p.y)); };
    el.addEventListener('wheel', f, { passive: false }); return () => el.removeEventListener('wheel', f);
  }, [at, go, cur]);
  const move = (e) => {
    const f = fingers.current, was = f.get(e.pointerId); if (!was) return;
    const p = at(e), v = cur.current;
    if (f.size === 2) { const o = [...f].find(([k]) => k !== e.pointerId)[1], d = (a) => Math.hypot((a.x - o.x) * p.w, (a.y - o.y) * p.h); go(zoomAt(v, v.z * (d(p) / Math.max(20, d(was))), (p.x + o.x) / 2, (p.y + o.y) / 2)); }
    else if (v.z > 1.01 && (p.x !== was.x || p.y !== was.y)) go({ z: v.z, x: v.x - (p.x - was.x) / v.z, y: v.y - (p.y - was.y) / v.z });
    f.set(e.pointerId, p);
  };
  const up = (e) => { fingers.current.delete(e.pointerId); setDrag(false); };
  const key = (e) => {
    const v = cur.current, s = 0.12 / v.z, d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, -s], ArrowDown: [0, s] }[e.key];
    if (e.target !== box.current || e.ctrlKey || e.altKey || e.metaKey) return;
    if (d) go({ z: v.z, x: v.x + d[0], y: v.y + d[1] }); else if (e.key === '+' || e.key === '=') go(zoomAt(v, v.z * 1.25)); else if (e.key === '-') go(zoomAt(v, v.z / 1.25)); else if (e.key === '0') go({ z: 1, x: 0.5, y: 0.5 }); else return;
    e.preventDefault();
  };
  const people = said?.people || [], half = 0.5 / view.z, c = stage.current?.querySelector('canvas'), wide = c ? c.width / c.height : 16 / 9;
  return (
    <>
      <div ref={box} className={`hc-aim ${view.z > 1.01 ? (drag ? 'dragging' : 'can') : ''}`} tabIndex={0} role="application" aria-label="Picture. Arrow keys look around, plus and minus zoom, 0 shows the whole room"
        onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); fingers.current.set(e.pointerId, at(e)); setDrag(true); }} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onDoubleClick={(e) => { const p = at(e); go(cur.current.z > 1.05 ? { z: 1, x: 0.5, y: 0.5 } : zoomAt(cur.current, 2.5, p.x, p.y)); }} onKeyDown={key} />
      <div className="hc-zoom">
        <button onClick={() => go(zoomAt(cur.current, cur.current.z * 1.4))} disabled={view.z >= MAX} title="Zoom in" aria-label="Zoom in"><Plus /></button>
        <input type="range" min="0" max="100" step="1" aria-label="Zoom" aria-valuetext={`${view.z.toFixed(1)}×`} value={Math.round((Math.log(view.z) / Math.log(MAX)) * 100)} onChange={(e) => go(zoomAt(cur.current, MAX ** (e.target.value / 100)))} />
        <button onClick={() => go(zoomAt(cur.current, cur.current.z / 1.4))} disabled={view.z <= 1.001} title="Zoom out" aria-label="Zoom out"><Minus /></button>
        <b data-no-translate>{view.z.toFixed(1)}×</b>
        <button onClick={() => go({ z: 1, x: 0.5, y: 0.5 })} disabled={view.z <= 1.001} title="Whole room" aria-label="Whole room"><Scan /></button>
      </div>
      <button className="hc-follow" aria-pressed={follow.on} onClick={follow.toggle}><PersonStanding />{!follow.on ? 'Follow people' : said?.broken ? 'Can’t find people on this phone' : people.length ? 'Following' : 'Looking for people'}</button>
      {(view.z > 1.01 || follow.on) && (
        <button className="hc-map" style={{ aspectRatio: wide, [wide > 1 ? 'width' : 'height']: 104 }} title="Look here" aria-label="Look here" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); go({ z: Math.max(1.5, view.z), x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }); }}>
          <i style={{ left: `${(view.x - half) * 100}%`, top: `${(view.y - half) * 100}%`, width: `${200 * half}%`, height: `${200 * half}%` }} />
          {people.map((p, k) => <u key={k} style={{ left: `${p[0] * 100}%`, top: `${p[1] * 100}%`, width: `${(p[2] - p[0]) * 100}%`, height: `${(p[3] - p[1]) * 100}%` }} />)}
        </button>)}
      {children}
    </>
  );
}

const read = (k) => { try { const l = JSON.parse(localStorage.getItem(k) || '[]'); return Array.isArray(l) ? l.slice(0, 6) : []; } catch { return []; } };
/** Under the picture: light, way up, keeping the view, saved views. */
export function AimBar({ id, name, cam, aim }) {
  const key = `hc-views-${name}`, [views, setViews] = useState(() => read(key)), [naming, setNaming] = useState(-1), [light, setLight] = useState(null), t = useRef(0);
  useEffect(() => { setViews(read(key)); setNaming(-1); }, [key]);
  const keep = (l) => { setViews(l); localStorage.setItem(key, JSON.stringify(l)); };
  const set = (m) => api.homecamDo(id, 'set', m).catch(() => {});
  const bright = light ?? cam.bright ?? 0;
  const lamp = (v) => { setLight(v); clearTimeout(t.current); t.current = setTimeout(() => { set({ bright: v }); setTimeout(() => setLight(null), 700); }, 120); };
  const show = async (v) => { if (!!v.front !== !!cam.front) { await set({ front: !!v.front }); await new Promise((r) => setTimeout(r, 900)); } aim.go(v); };
  const { z, x, y } = aim.view;
  return (
    <div className="hc-bar">
      <label className="hc-light" title="Brightness"><Sun /><input type="range" min="-100" max="100" step="5" aria-label="Brightness" value={Math.round(bright * 100)} onChange={(e) => lamp(e.target.value / 100)} onDoubleClick={() => lamp(0)} /></label>
      <button onClick={() => set({ spin: ((cam.spin || 0) + 90) % 360 })}><RotateCw />Turn picture</button>
      {!cam.follow && <button aria-pressed={!!cam.hold} onClick={() => set({ hold: !cam.hold })} title="Otherwise recordings show the whole room again when you stop watching"><Pin />Record this view</button>}
      <span className="hc-gap" />
      {views.map((v, i) => naming === i
        ? <input key={i} className="hc-name" autoFocus maxLength={18} defaultValue={v.name} aria-label="Name of this view" onFocus={(e) => e.target.select()} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') setNaming(-1); }} onBlur={(e) => { const n = e.target.value.trim(); if (n) keep(views.map((q, k) => (k === i ? { ...q, name: n } : q))); setNaming(-1); }} />
        : <span key={i} className="hc-view"><button data-no-translate onClick={() => show(v)} onDoubleClick={() => setNaming(i)}>{v.name}</button><button onClick={() => keep(views.filter((_, k) => k !== i))} title="Remove this view" aria-label="Remove this view"><X /></button></span>)}
      {views.length < 6 && z > 1.01 && naming < 0 && <button onClick={() => { keep([...views, { name: `${z.toFixed(1)}×`, z, x, y, front: !!cam.front }]); setNaming(views.length); }}><Bookmark />Save this view</button>}
    </div>
  );
}
