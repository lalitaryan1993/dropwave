// Unit tests for the music library logic (mobile/www/music-lib.js). Pure functions, no phone needed.
// Run: node test/music-lib.test.cjs
const assert = require('node:assert/strict');
const Lib = require('../mobile/www/music-lib.js');

let pass = 0;
function ok(cond, name) {
  assert.ok(cond, name);
  pass += 1;
  console.log('ok  ' + name);
}

const t = (title, artist, album, extra = {}) => ({
  id: extra.id || Math.floor(Math.random() * 1e9),
  title, artist, album,
  albumId: extra.albumId || 0,
  durationMs: extra.durationMs || 200000,
  addedAt: extra.addedAt || 0,
  path: extra.path || `/storage/emulated/0/Music/${album}/${title}.mp3`,
  size: extra.size || 0,
  year: extra.year || 0,
  trackNo: extra.trackNo || 0,
});

const songs = [
  t('Kesariya', 'Arijit Singh', 'Brahmastra', { durationMs: 268000, addedAt: 300 }),
  t('Tum Hi Ho', 'Arijit Singh', 'Aashiqui 2', { durationMs: 262000, addedAt: 100 }),
  t('Chaleya', 'Arijit Singh', 'Jawan', { durationMs: 200000, addedAt: 500 }),
  t('Heeriye', 'Jasleen Royal', 'Heeriye', { durationMs: 204000, addedAt: 400 }),
  t('The Night We Met', 'Lord Huron', 'Strange Trails', { durationMs: 208000, addedAt: 200 }),
  t('Kabira', 'Tochi Raina', 'Yeh Jawaani Hai Deewani', { durationMs: 300000, addedAt: 50 }),
];

// ---- search
ok(Lib.search(songs, '').length === songs.length, 'empty search returns everything');
ok(Lib.search(songs, 'kesariya')[0].title === 'Kesariya', 'title search finds the song');
ok(Lib.search(songs, 'KESARIYA')[0].title === 'Kesariya', 'search is case-insensitive');
ok(Lib.search(songs, 'arijit').length === 3, 'artist search finds every song by that artist');
ok(Lib.search(songs, 'brahmastra')[0].title === 'Kesariya', 'album search works');
ok(Lib.search(songs, 'arijit jawan')[0].title === 'Chaleya', 'multi-word search narrows to one song');
ok(Lib.search(songs, 'kesariyā').length === 1, 'accented query matches the plain title');
ok(Lib.search(songs, 'zzzz').length === 0, 'no results for nonsense');
ok(Lib.search(songs, 'the night')[0].title === 'The Night We Met', 'leading "The" does not block search');

// ---- sorting
ok(Lib.sortTracks(songs, 'az')[0].title === 'Chaleya', 'A-Z ignores a leading "The"');
ok(Lib.sortTracks(songs, 'az')[2].title === 'Kabira', 'A-Z is a real alphabetical order');
ok(Lib.sortTracks(songs, 'newest')[0].title === 'Chaleya', 'newest first uses addedAt');
ok(Lib.sortTracks(songs, 'duration')[0].title === 'Kabira', 'longest first uses duration');
ok(Lib.sortTracks(songs, 'az') !== songs, 'sorting returns a copy, not the same array');

// ---- grouping
const albums = Lib.albums(songs);
ok(albums.length === 6, 'six albums');
ok(albums[0].name === 'Aashiqui 2', 'albums are sorted by name');
const arijit = albums.find((a) => a.name === 'Jawan');
ok(arijit.count === 1 && arijit.durationMs === 200000, 'album count and duration add up');
const artists = Lib.artists(songs);
ok(artists.length === 4, 'four artists');
ok(artists.find((a) => a.name === 'Arijit Singh').count === 3, 'artist song count');
ok(artists.find((a) => a.name === 'Arijit Singh').albums === 3, 'artist album count');
const folders = Lib.folders(songs);
ok(folders.length === 6, 'one folder per album path');
ok(folders[0].path.startsWith('/storage/emulated/0/Music/'), 'folder keeps the full path');
ok(folders.every((f) => !f.path.endsWith('/')), 'folder has no trailing slash');

// ---- duplicates by album id collapse into one album
const dup = [t('A', 'X', 'Same', { albumId: 7 }), t('B', 'Y', 'Same', { albumId: 7 })];
ok(Lib.albums(dup).length === 1, 'same album id means one album');

// ---- unknown artist / album labels
ok(Lib.artists([t('Q', '', '')])[0].name === 'Unknown artist', 'empty artist becomes "Unknown artist"');
ok(Lib.albums([t('Q', 'X', '')])[0].name === 'Unknown album', 'empty album becomes "Unknown album"');

// ---- formatting
ok(Lib.fmtDuration(0) === '0:00', 'duration 0');
ok(Lib.fmtDuration(268000) === '4:28', 'duration minutes:seconds');
ok(Lib.fmtDuration(3723000) === '1:02:03', 'duration hours');
ok(Lib.fmtTotal(3600000) === '1 hr 00 min', 'total hours');
ok(Lib.fmtTotal(2460000) === '41 min', 'total minutes');
ok(Lib.fmtSize(0) === '0 B', 'size 0');
ok(Lib.fmtSize(1536) === '1.5 KB', 'size KB');
ok(Lib.fmtSize(3500000) === '3.3 MB', 'size MB');
ok(Lib.initials('Arijit Singh') === 'AS', 'initials from two words');
ok(Lib.initials('') === '?', 'initials fallback');

// ---- folder helper
ok(Lib.folderOf('/a/b/c.mp3') === '/a/b', 'folder of a path');
ok(Lib.folderOf('c.mp3') === '', 'no folder in a bare name');

// ---- playlists (S3)
const lib = [
  t('Kesariya', 'Arijit Singh', 'Brahmastra', { id: 1, durationMs: 268000 }),
  t('Tum Hi Ho', 'Arijit Singh', 'Aashiqui 2', { id: 2, durationMs: 262000, size: 1000 }),
  t('Chaleya', 'Arijit Singh', 'Jawan', { id: 3, durationMs: 200000, albumId: 9 }),
  t('Heeriye', 'Jasleen Royal', 'Heeriye', { id: 4, durationMs: 204000, albumId: 8 }),
];
let store = Lib.emptyStore();
let r = Lib.plCreate(store, '   ', 10);
ok(r.id === null && r.store === store, 'an empty name makes no playlist');
r = Lib.plCreate(store, '  Road   trip ', 10);
store = r.store;
const pid = r.id;
ok(store.playlists.length === 1 && store.playlists[0].name === 'Road trip', 'create tidies the name');
ok(Lib.plCreate(store, 'road trip', 11).store.playlists[0].name === 'road trip 2', 'a second playlist with the same name gets a number');
ok(Lib.cleanName('x'.repeat(90)).length === 60, 'names are capped at 60 characters');
let a = Lib.plAdd(store, pid, [lib[0], lib[1], lib[2]], 12);
store = a.store;
ok(a.added === 3 && a.skipped === 0, 'add songs');
a = Lib.plAdd(store, pid, [lib[1], lib[3]], 13);
store = a.store;
ok(a.added === 1 && a.skipped === 1, 'a song already in the playlist is skipped');
ok(store.playlists[0].items.map((i) => i.trackId).join() === '1,2,3,4', 'songs keep the order they were added in');
ok(store.playlists[0].items[0].fp === Lib.fingerprint(lib[0]), 'each item keeps a fingerprint');
store = Lib.plMove(store, pid, 0, 2, 14);
ok(store.playlists[0].items.map((i) => i.trackId).join() === '2,3,1,4', 'move reorders');
ok(Lib.plMove(store, pid, 0, 9).playlists[0].items.map((i) => i.trackId).join() === '2,3,1,4', 'a move out of range changes nothing');
store = Lib.plRemove(store, pid, 1, 15);
ok(store.playlists[0].items.map((i) => i.trackId).join() === '2,1,4', 'remove by position');
ok(Lib.plRename(store, pid, 'Gym', 16).playlists[0].name === 'Gym', 'rename');
ok(Lib.plRename(store, pid, '  ', 16).playlists[0].name === 'Road trip', 'rename to nothing is refused');
const before = JSON.stringify(store);
Lib.plAdd(store, pid, [lib[2]]); Lib.plDelete(store, pid);
ok(JSON.stringify(store) === before, 'the store is never changed in place');

// songs that moved (new MediaStore id) or are gone
const rescanned = [{ ...lib[0], id: 101 }, lib[1], lib[3]]; // Kesariya came back as 101, nothing else changed
const idx = Lib.indexTracks(rescanned);
const res = Lib.plResolve(store.playlists[0], idx);
ok(res.tracks.map((x) => x.id).join() === '2,101,4' && res.missing === 0, 'a song with a new id is found by its fingerprint');
const gone = Lib.indexTracks([lib[1]]);
const res2 = Lib.plResolve(store.playlists[0], gone);
ok(res2.missing === 2 && res2.rows[1].track === null && res2.tracks.length === 1, 'deleted songs show as missing, not as errors');
ok(res2.durationMs === 262000 && res2.size === 1000, 'totals count only songs that are there');
const clean = Lib.plCleanup(store, pid, idx, 20);
ok(clean.removed === 0 && clean.store.playlists[0].items.map((i) => i.trackId).join() === '2,101,4', 'clean up saves the new id');
const clean2 = Lib.plCleanup(store, pid, gone, 20);
ok(clean2.removed === 2 && clean2.store.playlists[0].items.length === 1, 'clean up drops songs that are gone');
ok(Lib.plDelete(store, pid).playlists.length === 0, 'delete');
ok(Lib.cleanStore({ playlists: [{ id: 'a', name: 'A', items: [{ trackId: '5', fp: 'x' }, { trackId: 0 }, null] }, { name: 'no id' }, null] }).playlists[0].items.length === 1, 'a damaged file is read safely');
ok(Lib.cleanStore(null).playlists.length === 0, 'no file means no playlists');
ok(Lib.covers([lib[2], lib[3], lib[2]]).join() === '9,8', 'cover mosaic uses different albums');

// ---- favourites, recent, duplicates (S4)
ok(Lib.favToggle([1, 2], 3).join() === '3,1,2' && Lib.favToggle([3, 1, 2], 1).join() === '3,2', 'heart toggles, newest first');
const rec = Lib.recentTracks([{ id: 4 }, { id: 99 }, { id: 4 }, { id: 2 }], Lib.indexTracks(lib));
ok(rec.map((x) => x.id).join() === '4,2', 'recently played skips gone and repeated songs');
ok(Lib.dedupe([lib[0], { ...lib[0], id: 77 }, lib[1]]).length === 2, 'the same song copied twice shows once in search');

// ---- player helpers (S2, S4, S5)
ok(Lib.livePos({ pos: 1000, at: 5000, playing: true, dur: 10000 }, 7000) === 3000, 'position moves on while playing');
ok(Lib.livePos({ pos: 1000, at: 5000, playing: false, dur: 10000 }, 7000) === 1000, 'position holds while paused');
ok(Lib.livePos({ pos: 9000, at: 1, playing: true, dur: 10000 }, 99999) === 10000, 'position never passes the end');
ok(Lib.nextRepeat('off') === 'all' && Lib.nextRepeat('all') === 'one' && Lib.nextRepeat('one') === 'off', 'repeat cycles');
ok(Lib.fmtLeft(754000) === '12:34' && Lib.fmtLeft(-5) === '0:00', 'sleep timer label');
ok(Lib.volPct(9, 15) === 60 && Lib.volPct(20, 15) === 100 && Lib.volPct(3, 0) === 0, 'volume as a percentage');

console.log(`\nAll ${pass} music library tests passed`);
