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

console.log(`\nAll ${pass} music library tests passed`);
