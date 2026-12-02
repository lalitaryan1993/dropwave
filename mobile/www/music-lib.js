// Music library logic, shared by the page and the tests. No DOM, no Android: pure functions so the
// headless tests can run them in Node exactly as the phone runs them in the WebView.
(function (root) {
  const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

  /** Letters and digits only, lower case, so "Kesariyā" and "kesariya" match. */
  function norm(s) {
    return String(s || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function sortKey(t) {
    return norm((t.title || '').replace(/^(the|a|an)\s+/i, ''));
  }

  /** Search across title, artist and album. Title matches rank above artist, artist above album. */
  function search(tracks, query) {
    const q = norm(query);
    if (!q) return tracks;
    const terms = q.split(' ').filter(Boolean);
    const out = [];
    for (const t of tracks) {
      const title = norm(t.title);
      const artist = norm(t.artist);
      const album = norm(t.album);
      const all = `${title} ${artist} ${album}`;
      if (!terms.every((w) => all.includes(w))) continue;
      let score = 0;
      if (title.startsWith(q)) score = 4;
      else if (title.includes(q)) score = 3;
      else if (artist.startsWith(q)) score = 2;
      else if (album.includes(q)) score = 1;
      out.push({ t, score });
    }
    out.sort((a, b) => b.score - a.score || collator.compare(sortKey(a.t), sortKey(b.t)));
    return out.map((x) => x.t);
  }

  function sortTracks(tracks, sort) {
    const list = tracks.slice();
    if (sort === 'newest') list.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0) || collator.compare(sortKey(a), sortKey(b)));
    else if (sort === 'duration') list.sort((a, b) => (b.durationMs || 0) - (a.durationMs || 0) || collator.compare(sortKey(a), sortKey(b)));
    else list.sort((a, b) => collator.compare(sortKey(a), sortKey(b)));
    return list;
  }

  /** One entry per album id: newest-added album first is not wanted here, so name order. */
  function albums(tracks) {
    const map = new Map();
    for (const t of tracks) {
      const key = t.albumId ? `id:${t.albumId}` : `name:${norm(t.album)}`;
      let a = map.get(key);
      if (!a) { a = { id: key, albumId: t.albumId, name: t.album || 'Unknown album', artist: t.artist || '', count: 0, durationMs: 0, year: t.year || 0 }; map.set(key, a); }
      a.count += 1;
      a.durationMs += t.durationMs || 0;
      if (!a.artist && t.artist) a.artist = t.artist;
    }
    return [...map.values()].sort((a, b) => collator.compare(norm(a.name), norm(b.name)));
  }

  function artists(tracks) {
    const map = new Map();
    for (const t of tracks) {
      const name = t.artist || 'Unknown artist';
      const key = norm(name);
      let a = map.get(key);
      if (!a) { a = { id: key, name, count: 0, durationMs: 0, albumKeys: new Set() }; map.set(key, a); }
      a.count += 1;
      a.durationMs += t.durationMs || 0;
      a.albumKeys.add(t.albumId ? `id:${t.albumId}` : `name:${norm(t.album)}`);
    }
    return [...map.values()]
      .map((a) => ({ id: a.id, name: a.name, count: a.count, durationMs: a.durationMs, albums: a.albumKeys.size }))
      .sort((a, b) => collator.compare(norm(a.name), norm(b.name)));
  }

  /** Folder = the folder path without the file name, from the absolute path MediaStore gives us. */
  function folderOf(path) {
    const p = String(path || '');
    const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'));
    return i > 0 ? p.slice(0, i) : '';
  }

  function folders(tracks) {
    const map = new Map();
    for (const t of tracks) {
      const f = folderOf(t.path);
      if (!f) continue;
      let a = map.get(f);
      if (!a) { a = { id: f, path: f, name: f.split(/[\\/]/).filter(Boolean).pop() || f, count: 0, durationMs: 0 }; map.set(f, a); }
      a.count += 1;
      a.durationMs += t.durationMs || 0;
    }
    return [...map.values()].sort((a, b) => collator.compare(norm(a.name), norm(b.name)));
  }

  function fmtDuration(ms) {
    const s = Math.max(0, Math.round((ms || 0) / 1000));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    if (h) return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
    return `${m}:${String(sec).padStart(2, '0')}`;
  }

  /** "2 hr 10 min" for albums/playlists, "41 min" for a shorter set. */
  function fmtTotal(ms) {
    const s = Math.round((ms || 0) / 1000);
    if (s < 60) return `${s} sec`;
    const h = Math.floor(s / 3600);
    const m = Math.round((s % 3600) / 60);
    return h ? `${h} hr ${String(m).padStart(2, '0')} min` : `${m} min`;
  }

  function fmtSize(bytes) {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} B`;
    const units = ['KB', 'MB', 'GB', 'TB'];
    let v = b / 1024;
    let i = 0;
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
    return `${v.toFixed(v < 10 ? 1 : 0)} ${units[i]}`;
  }

  function initials(name) {
    const parts = String(name || '?').replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/);
    return ((parts[0]?.[0] || '?') + (parts[1]?.[0] || '')).toUpperCase();
  }

  // ---------------------------------------------------------------- playlists
  // DropWave owns its playlists (filesDir/music/playlists.json), not MediaStore. Each item keeps the
  // song's MediaStore id plus a fingerprint, so a song that came back with a new id after a rescan
  // (copied again, SD card re-mounted) is found again instead of going missing.
  // Every function returns a new store; nothing is changed in place.

  function fingerprint(t) {
    return `${norm(t.title)}|${norm(t.artist)}|${Math.round((t.durationMs || 0) / 1000)}`;
  }

  function emptyStore() { return { version: 1, playlists: [] }; }

  function cleanStore(raw) {
    const list = Array.isArray(raw?.playlists) ? raw.playlists : [];
    return {
      version: 1,
      playlists: list.filter((p) => p && p.id && typeof p.name === 'string').map((p) => ({
        id: String(p.id), name: p.name, created: Number(p.created) || 0, updated: Number(p.updated) || 0,
        items: (Array.isArray(p.items) ? p.items : []).filter((i) => i && Number(i.trackId)).map((i) => ({ trackId: Number(i.trackId), fp: String(i.fp || '') })),
      })),
    };
  }

  /** A playlist name: trimmed, single spaces, at most 60 characters; empty means "not valid". */
  function cleanName(name) { return String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60); }

  /** "Party" when free, else "Party 2", "Party 3"… so two playlists never share a name. */
  function uniqueName(store, name, exceptId) {
    const taken = new Set(store.playlists.filter((p) => p.id !== exceptId).map((p) => norm(p.name)));
    if (!taken.has(norm(name))) return name;
    for (let n = 2; ; n++) if (!taken.has(norm(`${name} ${n}`))) return `${name} ${n}`;
  }

  function newId(store, now) {
    let id;
    do id = 'p' + now.toString(36) + Math.random().toString(36).slice(2, 6); while (store.playlists.some((p) => p.id === id));
    return id;
  }

  function mapList(store, id, fn) {
    return { ...store, playlists: store.playlists.map((p) => (p.id === id ? fn(p) : p)) };
  }

  function plCreate(store, name, now = Date.now()) {
    const n = cleanName(name);
    if (!n) return { store, id: null };
    const id = newId(store, now);
    const p = { id, name: uniqueName(store, n), created: now, updated: now, items: [] };
    return { store: { ...store, playlists: [p, ...store.playlists] }, id };
  }

  function plRename(store, id, name, now = Date.now()) {
    const n = cleanName(name);
    if (!n) return store;
    return mapList(store, id, (p) => ({ ...p, name: uniqueName(store, n, id), updated: now }));
  }

  function plDelete(store, id) {
    return { ...store, playlists: store.playlists.filter((p) => p.id !== id) };
  }

  /** Adds songs at the end, skipping ones already in the playlist. */
  function plAdd(store, id, tracks, now = Date.now()) {
    let added = 0;
    let skipped = 0;
    const next = mapList(store, id, (p) => {
      const have = new Set(p.items.map((i) => i.trackId));
      const items = p.items.slice();
      for (const t of tracks) {
        if (have.has(t.id)) { skipped++; continue; }
        have.add(t.id);
        items.push({ trackId: t.id, fp: fingerprint(t) });
        added++;
      }
      return { ...p, items, updated: now };
    });
    return { store: next, added, skipped };
  }

  function plRemove(store, id, index, now = Date.now()) {
    return mapList(store, id, (p) => (index >= 0 && index < p.items.length ? { ...p, items: p.items.filter((_, i) => i !== index), updated: now } : p));
  }

  function moveItem(arr, from, to) {
    const out = arr.slice();
    if (from < 0 || from >= out.length || to < 0 || to >= out.length || from === to) return out;
    const [x] = out.splice(from, 1);
    out.splice(to, 0, x);
    return out;
  }

  function plMove(store, id, from, to, now = Date.now()) {
    return mapList(store, id, (p) => ({ ...p, items: moveItem(p.items, from, to), updated: now }));
  }

  /** Index of the library by id and by fingerprint (first song wins for a fingerprint). */
  function indexTracks(tracks) {
    const byId = new Map();
    const byFp = new Map();
    for (const t of tracks) {
      byId.set(t.id, t);
      const fp = fingerprint(t);
      if (!byFp.has(fp)) byFp.set(fp, t);
    }
    return { byId, byFp };
  }

  /**
   * The playlist's songs as library tracks. Each row is { track, item, index }; track is null when
   * the song is gone from the phone. Ids that changed are found again by fingerprint.
   */
  function plResolve(p, index) {
    const rows = (p?.items || []).map((item, i) => ({ item, index: i, track: index.byId.get(item.trackId) || (item.fp && index.byFp.get(item.fp)) || null }));
    const tracks = rows.filter((r) => r.track).map((r) => r.track);
    return {
      rows, tracks, missing: rows.length - tracks.length,
      durationMs: tracks.reduce((a, t) => a + (t.durationMs || 0), 0),
      size: tracks.reduce((a, t) => a + (t.size || 0), 0),
    };
  }

  /** Drops songs that are gone and saves the new id of songs found by fingerprint. */
  function plCleanup(store, id, index, now = Date.now()) {
    let removed = 0;
    const next = mapList(store, id, (p) => {
      const items = [];
      for (const it of p.items) {
        const t = index.byId.get(it.trackId) || (it.fp && index.byFp.get(it.fp));
        if (!t) { removed++; continue; }
        items.push({ trackId: t.id, fp: fingerprint(t) });
      }
      return { ...p, items, updated: now };
    });
    return { store: next, removed };
  }

  /** Up to four different album ids for the playlist's mosaic cover. */
  function covers(tracks) {
    const out = [];
    for (const t of tracks) {
      const k = t.albumId || t.album;
      if (k && !out.includes(k)) out.push(k);
      if (out.length === 4) break;
    }
    return out;
  }

  // ---------------------------------------------------------------- favourites, recent, search dedupe

  function favToggle(ids, id) {
    const list = Array.isArray(ids) ? ids : [];
    return list.includes(id) ? list.filter((x) => x !== id) : [id, ...list];
  }

  /** Recently played entries ({ id, at }) as library tracks, newest first, gone songs skipped. */
  function recentTracks(items, index, limit = 60) {
    const out = [];
    const seen = new Set();
    for (const it of items || []) {
      const t = index.byId.get(Number(it.id));
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= limit) break;
    }
    return out;
  }

  /** The same song copied twice shows once in search results (both stay in the library). */
  function dedupe(tracks) {
    const seen = new Set();
    return tracks.filter((t) => {
      const fp = fingerprint(t);
      if (seen.has(fp)) return false;
      seen.add(fp);
      return true;
    });
  }

  // ---------------------------------------------------------------- player helpers

  /** Where the player is now: the last known position moved on by the time since, if playing. */
  function livePos(st, now = Date.now()) {
    if (!st) return 0;
    const dur = Number(st.dur) || 0;
    let p = Number(st.pos) || 0;
    if (st.playing && !st.buffering && st.at) p += Math.max(0, now - st.at);
    return dur ? Math.min(p, dur) : p;
  }

  /** "12:05" left on a sleep timer. */
  function fmtLeft(ms) { return fmtDuration(Math.max(0, ms)); }

  /** Next repeat mode, the way every player cycles it. */
  function nextRepeat(r) { return r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'; }

  /** Media volume as a 0..100 percentage. */
  function volPct(v, max) { return max > 0 ? Math.round((Math.max(0, Math.min(v, max)) / max) * 100) : 0; }

  const api = {
    norm, search, sortTracks, albums, artists, folders, folderOf, fmtDuration, fmtTotal, fmtSize, initials,
    fingerprint, emptyStore, cleanStore, cleanName, uniqueName, plCreate, plRename, plDelete, plAdd, plRemove, plMove, moveItem,
    indexTracks, plResolve, plCleanup, covers, favToggle, recentTracks, dedupe, livePos, fmtLeft, nextRepeat, volPct,
  };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MusicLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
