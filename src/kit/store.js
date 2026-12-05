// What the File tools remember on this PC (localStorage only, nothing leaves it):
//  - handoff: files dropped on Home, waiting for the tool that was picked
//  - recent files: name, size, kind, a small thumbnail and the path (to open it again)
//  - favourite tools: the ⭐ pinned ones shown first on Home
const get = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const subs = new Set();
const emit = () => subs.forEach((f) => f());
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

// ---- handoff ----
let waiting = null; // { tool, files: [File] }
export function handTo(tool, files) { waiting = { tool, files: [...files] }; }
/** The files waiting for this tool (once). */
export function take(tool) {
  if (!waiting || waiting.tool !== tool) return [];
  const f = waiting.files; waiting = null; return f;
}

// ---- recent files ----
const RK = 'dw.kit.recent';
export const recent = () => get(RK, []);
/** Adds files to the recent list (newest first, 16 kept, same path or name+size counted once). */
export function remember(items) {
  let list = recent();
  for (const it of items) {
    const key = it.path || `${it.name}|${it.size}`;
    list = [{ ...it, key, at: Date.now() }, ...list.filter((x) => x.key !== key)];
  }
  set(RK, list.slice(0, 16));
  emit();
}
export function forget(key) { set(RK, key ? recent().filter((x) => x.key !== key) : []); emit(); }

// ---- favourite tools ----
const FK = 'dw.fav.tools';
export const favourites = () => get(FK, []);
export function toggleFavourite(id) {
  const f = favourites();
  set(FK, f.includes(id) ? f.filter((x) => x !== id) : [...f, id].slice(-12));
  emit();
}
