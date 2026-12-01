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

  const api = { norm, search, sortTracks, albums, artists, folders, folderOf, fmtDuration, fmtTotal, fmtSize, initials };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.MusicLib = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
