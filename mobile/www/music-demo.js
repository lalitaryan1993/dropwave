// A stand-in for the native DropWaveMusic plugin, so the Music page opens without a phone: design
// checks, screenshots and the headless UI tests use it. It plays nothing; it only keeps the same
// state the phone's player would report, and moves the clock on while "playing".
// Sample songs only (no real user data).
(function (root) {
  const SONGS = [
    ['Kesariya', 'Arijit Singh', 'Brahmastra', 268, 2022], ['Tum Hi Ho', 'Arijit Singh', 'Aashiqui 2', 262, 2013],
    ['Apna Bana Le', 'Arijit Singh', 'Bhediya', 261, 2022], ['Chaleya', 'Arijit Singh', 'Jawan', 200, 2023],
    ['Heeriye', 'Jasleen Royal', 'Heeriye', 204, 2023], ['Tera Hone Laga Hoon', 'Atif Aslam', 'Ajab Prem Ki Ghazab Kahani', 300, 2009],
    ['Tujhe Kitna Chahne Lage', 'Arijit Singh', 'Kabir Singh', 284, 2019], ['Raataan Lambiyan', 'Jubin Nautiyal', 'Shershaah', 230, 2021],
    ['Pehle Bhi Main', 'Vishal Mishra', 'Animal', 234, 2023], ['Sajni', 'Arijit Singh', 'Laapataa Ladies', 226, 2024],
    ['Satranga', 'Arijit Singh', 'Animal', 236, 2023], ['Zinda Banda', 'Anirudh Ravichander', 'Jawan', 234, 2023],
    ['Nadaaniyan', 'Akshath', 'Nadaaniyan', 190, 2024], ['Husn', 'Anuv Jain', 'Husn', 232, 2023],
    ['Jo Tum Mere Ho', 'Anuv Jain', 'Jo Tum Mere Ho', 217, 2024], ['Aaj Ki Raat', 'Sachin-Jigar', 'Stree 2', 189, 2024],
    ['Khoobsurat', 'Vishal Mishra', 'Stree 2', 212, 2024], ['Tum Se Hi', 'Mohit Chauhan', 'Jab We Met', 322, 2007],
    ['Kun Faya Kun', 'A. R. Rahman', 'Rockstar', 471, 2011], ['Tum Tak', 'A. R. Rahman', 'Raanjhanaa', 322, 2013],
    ['Nazm Nazm', 'Arko', 'Bareilly Ki Barfi', 214, 2017], ['Mast Magan', 'Arijit Singh', '2 States', 262, 2014],
    ['Gerua', 'Arijit Singh', 'Dilwale', 345, 2015], ['Janam Janam', 'Arijit Singh', 'Dilwale', 301, 2015],
    ['Darkhaast', 'Arijit Singh', 'Shivaay', 336, 2016], ['Soch Na Sake', 'Arijit Singh', 'Airlift', 281, 2016],
    ['Enna Sona', 'Arijit Singh', 'OK Jaanu', 234, 2017], ['Ae Dil Hai Mushkil', 'Arijit Singh', 'Ae Dil Hai Mushkil', 268, 2016],
    ['Channa Mereya', 'Arijit Singh', 'Ae Dil Hai Mushkil', 289, 2016], ['Bulleya', 'Amit Mishra', 'Ae Dil Hai Mushkil', 348, 2016],
    ['Ghungroo', 'Arijit Singh', 'War', 302, 2019], ['Kalank', 'Arijit Singh', 'Kalank', 336, 2019],
    ['First Class', 'Arijit Singh', 'Kalank', 291, 2019], ['Tera Ban Jaunga', 'Akhil Sachdeva', 'Kabir Singh', 237, 2019],
    ['Bekhayali', 'Sachet Tandon', 'Kabir Singh', 371, 2019], ['Mere Sohneya', 'Sachet Tandon', 'Kabir Singh', 219, 2019],
    ['Dil Diyan Gallan', 'Atif Aslam', 'Tiger Zinda Hai', 260, 2017], ['Swag Se Swagat', 'Vishal Dadlani', 'Tiger Zinda Hai', 240, 2017],
    ['Jai Jai Shivshankar', 'Vishal Dadlani', 'War', 216, 2019], ['Garmi', 'Badshah', 'Street Dancer 3D', 219, 2020],
  ];

  function library() {
    const now = Date.now();
    return SONGS.map(([title, artist, album, dur, year], i) => ({
      id: 1000 + i, title, artist, album, albumId: 500 + (i % 18), durationMs: dur * 1000,
      addedAt: now - i * 86400000, path: `/storage/emulated/0/Music/${album}/${title}.mp3`,
      mime: 'audio/mpeg', size: 3_200_000 + i * 150_000, year, trackNo: (i % 10) + 1,
    }));
  }

  /**
   * opts: { granted: false } starts without access (the permission flow), { playing: true } starts
   * with a song playing (screenshots), { output: 'bluetooth'|'car'|'wired'|'speaker' }, { noEq: true }.
   */
  function create(opts = {}) {
    const tracks = library();
    const byId = new Map(tracks.map((t) => [t.id, t]));
    const listeners = {};
    const emit = (ev, data) => (listeners[ev] || []).forEach((cb) => { try { cb(data); } catch (e) { console.error(e); } });
    let granted = opts.granted !== false;
    const files = { playlists: opts.playlists || null, favourites: opts.favourites || null };
    let recent = (opts.recent || []).map((id, i) => ({ id, at: Date.now() - i * 3600e3 }));

    const p = { ids: [], index: -1, playing: false, pos: 0, at: Date.now(), repeat: 'off', original: null, from: null, qv: 0, sleepAt: 0, sleepEnd: false, notice: null };
    const eq = { supported: !opts.noEq, enabled: false, preset: 'flat', bands: [60, 230, 910, 3600, 14000], levels: [0, 0, 0, 0, 0], min: -1500, max: 1500, bass: 0, bassSupported: true };
    const PRESETS = { flat: [0, 0, 0, 0, 0], bass: [600, 380, 0, -80, 0], vocal: [-200, -60, 300, 320, 80], party: [500, 220, -100, 220, 450], treble: [-80, 0, 0, 300, 600] };
    const out = {
      bluetooth: { current: { name: 'JBL Flip 6', kind: 'bluetooth' }, devices: [{ name: 'JBL Flip 6', kind: 'bluetooth', current: true }, { name: '', kind: 'speaker', current: false }] },
      car: { current: { name: 'Swift Audio', kind: 'car' }, devices: [{ name: 'Swift Audio', kind: 'car', current: true }, { name: '', kind: 'speaker', current: false }] },
      wired: { current: { name: '', kind: 'wired' }, devices: [{ name: '', kind: 'wired', current: true }, { name: '', kind: 'speaker', current: false }] },
      speaker: { current: { name: '', kind: 'speaker' }, devices: [{ name: '', kind: 'speaker', current: true }] },
    }[opts.output || 'bluetooth'];
    const vol = { volume: 9, volumeMax: 15, muted: false };

    const cur = () => byId.get(p.ids[p.index]);
    const pos = () => { const t = cur(); let x = p.pos + (p.playing ? Date.now() - p.at : 0); return t ? Math.min(x, t.durationMs) : 0; };
    const settle = () => { p.pos = pos(); p.at = Date.now(); };
    function snapshot(withQueue) {
      const t = cur();
      const o = { ready: true, count: p.ids.length, index: p.index, playing: p.playing, buffering: false, pos: pos(), at: Date.now(),
        shuffle: !!p.original, repeat: p.repeat, qv: p.qv, sleepAt: p.sleepAt, sleepEnd: p.sleepEnd, eq: eq.supported };
      if (t) { o.track = { id: t.id, title: t.title, artist: t.artist, album: t.album, albumId: t.albumId, durationMs: t.durationMs }; o.dur = t.durationMs; }
      if (p.from) o.from = p.from;
      if (p.notice) o.notice = p.notice;
      if (withQueue) o.ids = p.ids.slice();
      return o;
    }
    const changed = () => setTimeout(() => emit('musicState', snapshot(false)), 0);
    const touchRecent = () => { const id = p.ids[p.index]; if (id == null) return; recent = [{ id, at: Date.now() }, ...recent.filter((r) => r.id !== id)].slice(0, 60); emit('musicRecent', {}); };
    const go = (i) => { settle(); p.index = i; p.pos = 0; p.at = Date.now(); if (p.playing) touchRecent(); };
    function shuffleList(arr) { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

    // Auto-advance at the end of a song, so a long demo keeps moving.
    setInterval(() => {
      const t = cur();
      if (p.playing && t && pos() >= t.durationMs) {
        if (p.repeat === 'one') { p.pos = 0; p.at = Date.now(); }
        else if (p.index < p.ids.length - 1) go(p.index + 1);
        else if (p.repeat === 'all') go(0);
        else { settle(); p.playing = false; }
        changed();
      }
      if (p.sleepAt && Date.now() >= p.sleepAt) { settle(); p.playing = false; p.sleepAt = 0; emit('musicNotice', { kind: 'sleep', title: '' }); changed(); }
    }, 500);

    if (opts.playing) {
      p.ids = tracks.slice(0, 12).map((t) => t.id); p.index = 0; p.playing = true; p.pos = 84000; p.at = Date.now();
      p.from = { type: 'playlist', id: 'pdemo', name: 'Sunday drive' };
    }

    const api = {
      addListener(ev, cb) { (listeners[ev] = listeners[ev] || []).push(cb); return Promise.resolve({ remove() { listeners[ev] = (listeners[ev] || []).filter((x) => x !== cb); } }); },
      permission: async () => ({ granted }),
      requestPermission: async () => { granted = true; return { granted: true }; },
      library: async () => { if (!granted) throw new Error('no-access'); return { tracks: tracks.map((t) => ({ ...t })), total: tracks.length }; },
      albumArt: async () => ({}),
      openSettings: async () => {},
      openBluetooth: async () => { api._openedBluetooth = (api._openedBluetooth || 0) + 1; },
      state: async (o = {}) => snapshot(!!o.queue),
      connect: async () => snapshot(true),
      queue: async () => snapshot(true),
      async play({ ids, start = 0, shuffle = false, from = null }) {
        const list = ids.map(Number).filter((id) => byId.has(id));
        if (!list.length) throw new Error('missing');
        p.original = null;
        let idx = Math.max(0, Math.min(start, list.length - 1));
        let q = list;
        if (shuffle) { p.original = list.slice(); const first = start >= 0 ? list[idx] : list[Math.floor(Math.random() * list.length)]; q = [first, ...shuffleList(list.filter((x) => x !== first))]; idx = 0; }
        p.ids = q; p.index = idx; p.pos = 0; p.at = Date.now(); p.playing = true; p.from = from; p.notice = null; p.qv++;
        touchRecent(); changed();
        return { ...snapshot(true), skipped: ids.length - list.length };
      },
      async control({ action, value = 0 }) {
        const t = cur();
        if (action === 'toggle') { settle(); p.playing = !p.playing; p.notice = null; if (p.playing) touchRecent(); }
        else if (action === 'play') { settle(); p.playing = true; p.notice = null; touchRecent(); }
        else if (action === 'pause') { settle(); p.playing = false; }
        else if (action === 'next') { if (p.index < p.ids.length - 1) go(p.index + 1); else if (p.repeat === 'all') go(0); }
        else if (action === 'prev') { if (pos() > 3000 || p.index === 0) { p.pos = 0; p.at = Date.now(); } else go(p.index - 1); }
        else if (action === 'seek') { p.pos = Math.max(0, Math.min(value, t ? t.durationMs : 0)); p.at = Date.now(); }
        else if (action === 'jump') { if (value >= 0 && value < p.ids.length) { go(value); p.playing = true; touchRecent(); } }
        else if (action === 'repeat') p.repeat = ['off', 'all', 'one'][value] || 'off';
        else if (action === 'shuffle') {
          const id = p.ids[p.index];
          if (value > 0 && !p.original) { p.original = p.ids.slice(); p.ids = [id, ...shuffleList(p.ids.filter((_, i) => i !== p.index))]; p.index = 0; }
          else if (!(value > 0) && p.original) { p.ids = p.original; p.original = null; p.index = Math.max(0, p.ids.indexOf(id)); }
          p.qv++;
        }
        changed();
        return snapshot(false);
      },
      async queueAdd({ ids, next }) {
        const list = ids.map(Number).filter((id) => byId.has(id));
        if (!p.ids.length) return api.play({ ids: list });
        if (next) p.ids.splice(p.index + 1, 0, ...list); else p.ids.push(...list);
        if (p.original) p.original.push(...list);
        p.qv++; changed();
        return { ...snapshot(true), added: list.length };
      },
      async queueMove({ from, to }) {
        const id = p.ids[p.index];
        const [x] = p.ids.splice(from, 1); p.ids.splice(to, 0, x);
        p.index = p.ids.indexOf(id); p.qv++; changed();
        return snapshot(true);
      },
      async queueRemove({ index }) {
        if (index === p.index) return snapshot(true);
        p.ids.splice(index, 1); if (index < p.index) p.index--; p.qv++; changed();
        return snapshot(true);
      },
      async sleep({ minutes = 0, endOfTrack = false }) {
        p.sleepAt = minutes > 0 ? Date.now() + minutes * 60000 : 0; p.sleepEnd = !!endOfTrack; changed();
        return snapshot(false);
      },
      eq: async () => ({ ...eq, levels: eq.levels.slice() }),
      async eqSet(o) {
        if ('enabled' in o) eq.enabled = !!o.enabled;
        if (o.preset) { eq.preset = o.preset; if (PRESETS[o.preset]) eq.levels = PRESETS[o.preset].slice(); }
        if (Array.isArray(o.levels)) { eq.levels = o.levels.map((v) => Math.max(eq.min, Math.min(eq.max, v))); eq.preset = 'custom'; }
        if ('bass' in o) eq.bass = Math.max(0, Math.min(1000, o.bass));
        return { ...eq, levels: eq.levels.slice() };
      },
      load: async ({ name }) => ({ data: files[name] ? JSON.parse(JSON.stringify(files[name])) : {} }),
      save: async ({ name, data }) => { files[name] = JSON.parse(JSON.stringify(data)); },
      recent: async () => ({ items: recent.slice() }),
      output: async () => ({ ...out, ...vol }),
      async volume({ value, mute }) { if (mute) vol.muted = !vol.muted; else { vol.volume = Math.max(0, Math.min(vol.volumeMax, value)); vol.muted = false; } setTimeout(() => emit('musicOutput', { ...out, ...vol }), 0); return { ...out, ...vol }; },
      // test hooks
      _emit: emit,
      _files: files,
      _state: p,
    };
    return api;
  }

  /** The other app's "now playing", as the DropWave plugin's phoneMedia reports it. */
  function otherApp() {
    let playing = true;
    const listeners = [];
    const media = () => ({ title: 'Pasoori', artist: 'Ali Sethi, Shae Gill', app: 'Spotify', pkg: 'com.spotify.music', playing, canSkip: true, canSeek: true, dur: 224, pos: 61 });
    return {
      addListener(ev, cb) { if (ev === 'phoneMedia') listeners.push(cb); return Promise.resolve({ remove() {} }); },
      mediaSnapshot: async () => ({ media: media() }),
      phoneStatus: async () => ({ notifAccess: true }),
      async mediaControl({ action }) { if (action === 'toggle') playing = !playing; listeners.forEach((cb) => cb({ media: media() })); },
      requestAccess: async () => {},
    };
  }

  root.MusicDemo = { create, otherApp, library, SONGS };
})(typeof globalThis !== 'undefined' ? globalThis : this);
