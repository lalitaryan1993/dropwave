// Headless UI test for the Music page: loads mobile/www/music.html with the demo player
// (music-demo.js, sample songs only) in Electron, drives it with real DOM events and checks what the
// phone would show. No device needed.
// Run: node test/music-ui.test.cjs
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');

const PAGE = pathToFileURL(path.join(__dirname, '..', 'mobile', 'www', 'music.html')).href;

// ---------- Electron side (this same file, run by the electron binary) ----------
if (process.versions.electron) {
  const { app, BrowserWindow } = require('electron');
  // Keep Chromium in as few processes as possible: some Windows tool shells kill its helpers.
  app.commandLine.appendSwitch('no-sandbox');
  app.commandLine.appendSwitch('disable-gpu');
  const out = (obj) => { process.stdout.write('RESULT:' + JSON.stringify(obj) + '\n'); };

  app.whenReady().then(async () => {
    const win = new BrowserWindow({
      width: 390, height: 844, show: false, frame: false, useContentSize: true,
      webPreferences: { contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true },
    });
    const consoleErrors = [];
    win.webContents.on('console-message', (...args) => {
      const e = args[0];
      const level = e?.level ?? args[1];
      const msg = e?.message ?? args[2];
      if (level === 'error' || level === 3) consoleErrors.push(String(msg));
    });
    win.webContents.on('render-process-gone', (_e, d) => { out({ ok: false, error: 'renderer gone: ' + d.reason }); app.exit(1); });

    const js = (code) => win.webContents.executeJavaScript(code, true);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const waitFor = async (expr, timeout = 6000) => {
      const t0 = Date.now();
      while (Date.now() - t0 < timeout) {
        if (await js(expr)) return true;
        await wait(80);
      }
      return false;
    };
    const click = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return false; el.click(); return true; })()`);
    const text = (sel) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() || ''`);
    const type = (sel, value) => js(`(() => { const q = document.querySelector(${JSON.stringify(sel)}); q.value = ${JSON.stringify(value)}; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    const load = async (q) => {
      await win.loadURL(`${PAGE}?${q}`);
      return waitFor('!!(window.__music && window.__music.state && !window.__music.state.loading)');
    };
    // Drag a row by its handle from one position to another (pointer events, like a finger).
    const drag = (listSel, from, to) => js(`(() => {
      const rows = [...document.querySelectorAll(${JSON.stringify(listSel)} + ' .row[data-i]')];
      const h = rows[${from}].querySelector('.handle');
      const r = h.getBoundingClientRect();
      const size = rows[${from}].getBoundingClientRect().height;
      const x = r.left + 5, y = r.top + 5;
      const ev = (type, yy) => h.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, clientX: x, clientY: yy }));
      ev('pointerdown', y); ev('pointermove', y + size * ${to - from}); ev('pointerup', y + size * ${to - from});
      return true;
    })()`);

    try {
      const r = {};

      // ================= S1: library (demo, nothing playing) =================
      if (!(await load('demo=1'))) { out({ ok: false, error: 'music page never loaded its library' }); return app.exit(1); }
      r.stats = await text('#stats');
      r.tabs = await js('document.querySelectorAll("#tabs .tab").length');
      r.rows = await js('document.querySelectorAll("#songList .row").length');
      r.firstRow = await text('#songList .row .name');
      r.overflow = await js('document.documentElement.scrollWidth > innerWidth + 1');
      r.miniHidden = await js('!document.querySelector("#mini").classList.contains("on")');
      await type('#q', 'kesariya'); await wait(300);
      r.searchNames = await js('[...document.querySelectorAll("#songList .row .name")].map((n) => n.textContent)');
      await type('#q', 'zzzz'); await wait(300);
      r.emptyHeading = await text('#main h2');
      await click('#clearEmpty'); await wait(200);
      r.afterClearRows = await js('document.querySelectorAll("#songList .row").length');
      await click('[data-tab="albums"]'); await wait(200);
      r.albums = await js('document.querySelectorAll("#main .album").length');
      r.derivedAlbums = await js('MusicLib.albums(__music.state.tracks).length');
      await click('#main .album'); await wait(200);
      r.albumView = await js('({ kind: document.querySelector(".hero .kind")?.textContent || "", rows: document.querySelectorAll("#vList .row").length })');
      await js('__music.goBack()'); await wait(150);
      r.backToAlbums = await js('document.querySelectorAll("#main .album").length');
      await click('[data-tab="artists"]'); await wait(200);
      r.artists = await js('document.querySelectorAll("#main [data-artist]").length');
      await click('[data-tab="folders"]'); await wait(200);
      r.folders = await js('document.querySelectorAll("#main [data-folder]").length');
      await click('[data-tab="songs"]'); await wait(200);
      await click('#sortBtn'); await wait(100);
      await click('[data-sort="duration"]'); await wait(200);
      r.longestFirst = await text('#songList .row .meta .tabnum');
      await click('#sortBtn'); await click('[data-sort="az"]'); await wait(200);

      // ================= S2: the player =================
      r.tappedName = await text('#songList .row:nth-child(3) .name');
      await click('#songList .row:nth-child(3) .txt'); await wait(300);
      r.afterTap = await js('({ playing: __music.state.player?.playing, title: __music.state.player?.track?.title, count: __music.state.player?.count, from: __music.state.player?.from?.type })');
      r.miniOn = await js('document.querySelector("#mini").classList.contains("on")');
      r.miniTitle = await text('#miniTitle');
      r.rowMarked = await js('document.querySelector("#songList .row.now .name")?.textContent || ""');
      await click('#miniPlay'); await wait(200);
      r.pausedFromMini = await js('__music.state.player.playing === false');
      await click('#miniOpen'); await wait(450);
      r.npOpen = await js('document.querySelector("#np").classList.contains("on")');
      r.npTitle = await text('#npTitle');
      await click('#npPlay'); await wait(200);
      r.resumed = await js('__music.state.player.playing === true');
      await click('#npNext'); await wait(200);
      r.nextTitle = await text('#npTitle');
      await click('#npPrev'); await wait(200);
      r.prevTitle = await text('#npTitle');
      await js(`(() => { const s = document.querySelector('#npSeek'); s.value = 500; s.dispatchEvent(new Event('input')); s.dispatchEvent(new Event('change')); })()`); await wait(250);
      r.seekPos = await js('Math.round(MusicLib.livePos(__music.state.player) / __music.state.player.dur * 100)');
      await click('#npRepeat'); await wait(150); r.rep1 = await js('__music.state.player.repeat');
      await click('#npRepeat'); await wait(150); r.rep2 = await js('__music.state.player.repeat');
      r.repOneBadge = await text('#npRepeatOne');
      await click('#npRepeat'); await wait(150); r.rep3 = await js('__music.state.player.repeat');
      const before = await js('__music.state.player.track.id');
      const order = await js('__music.plugin._state.ids.join()');
      await click('#npShuffle'); await wait(250);
      r.shuffle = await js('({ on: __music.state.player.shuffle, first: __music.plugin._state.ids[0], index: __music.state.player.index, same: __music.state.player.track.id })');
      r.shuffleKeptSong = r.shuffle.same === before && r.shuffle.first === before && r.shuffle.index === 0;
      await click('#npShuffle'); await wait(250);
      r.unshuffled = await js('__music.state.player.shuffle === false') && (await js('__music.plugin._state.ids.join()')) === order;
      // queue
      await click('#npQueue'); await wait(400);
      r.queueRows = await js('document.querySelectorAll("#qList .row").length');
      r.queueExpected = await js('__music.state.player.count - __music.state.player.index - 1');
      const q0 = await js('[...document.querySelectorAll("#qList .row")].map((x) => Number(x.dataset.id)).slice(0, 3)');
      await drag('#qList', 0, 2); await wait(350);
      r.queueMoved = await js(`(() => { const ids = __music.plugin._state.ids; const i = __music.plugin._state.index; return [ids[i + 1], ids[i + 2], ids[i + 3]]; })()`);
      r.queueMoveOk = JSON.stringify(r.queueMoved) === JSON.stringify([q0[1], q0[2], q0[0]]);
      const countBefore = await js('__music.state.player.count');
      await click('#qList .row [data-act="qrm"]'); await wait(300);
      r.queueRemoved = (await js('__music.state.player.count')) === countBefore - 1;
      await click('#qList .row:nth-child(2) .txt'); await wait(250);
      r.jumped = await js('__music.state.player.index');
      await js('__music.goBack()'); await wait(300);
      r.queueClosed = await js('!__music.state.sheet');

      // ================= S4: sleep timer, equalizer, favourites, recent =================
      await click('#npSleep'); await wait(300);
      await click('.sleepgrid [data-m="30"]'); await wait(250);
      r.sleepMin = await js('Math.round((__music.state.player.sleepAt - Date.now()) / 60000)');
      r.sleepLabel = await text('#npSleepTxt');
      await click('#npSleep'); await wait(300);
      await click('#sleepOff'); await wait(250);
      r.sleepOff = await js('__music.state.player.sleepAt === 0');
      await click('#npSleep'); await wait(300);
      await click('.sleepgrid [data-end]'); await wait(250);
      r.sleepEnd = await js('__music.state.player.sleepEnd === true') && (await text('#npSleepTxt')) === 'End of song';
      await js('__music.plugin.sleep({ minutes: 0 }).then((s) => 0)');
      await click('#npEq'); await wait(400);
      r.eqBands = await js('document.querySelectorAll("[data-band]").length');
      await click('[data-preset="bass"]'); await wait(250);
      r.eqBass = await js('__music.plugin.eq().then((e) => ({ preset: e.preset, enabled: e.enabled, l0: e.levels[0] }))');
      await js(`(() => { const b = document.querySelector('[data-band="2"]'); b.value = 600; b.dispatchEvent(new Event('input', { bubbles: true })); b.dispatchEvent(new Event('change', { bubbles: true })); })()`); await wait(250);
      r.eqCustom = await js('__music.plugin.eq().then((e) => ({ preset: e.preset, l2: e.levels[2] }))');
      await js('__music.goBack()'); await wait(250);
      const favId = await js('__music.state.player.track.id');
      await click('#npHeart'); await wait(250);
      r.favSaved = await js(`(__music.plugin._files.favourites?.ids || []).includes(${favId})`);
      r.npHeartOn = await js('document.querySelector("#npHeart").classList.contains("on")');
      await js('__music.closeNP()'); await wait(400);
      r.npClosed = await js('!document.querySelector("#np").classList.contains("on")');
      r.recentShelf = await js('document.querySelectorAll("#shelf .tile").length');
      await click('#songList .row:nth-child(5) [data-act="fav"]'); await wait(200);
      await click('[data-tab="playlists"]'); await wait(250);
      r.favCard = await text('.smart .fav small');
      await click('[data-view="favourites"]'); await wait(250);
      r.favView = await js('document.querySelectorAll("#vList .row").length');
      await js('__music.goBack()'); await wait(200);

      // ================= S3: playlists =================
      await click('#newPl'); await wait(350);
      await type('#nameIn', '  Road   trip '); await wait(50);
      await click('#nmOk'); await wait(400);
      r.plCreated = await js('({ name: __music.plugin._files.playlists?.playlists?.[0]?.name, view: __music.state.view?.kind, title: document.querySelector(".hero h2")?.textContent })');
      await click('#vAdd2'); await wait(400);
      await js('[...document.querySelectorAll("[data-pk]")].slice(0, 4).forEach((r) => r.click())'); await wait(100);
      r.pickLabel = await text('#pkAdd');
      await click('#pkAdd'); await wait(400);
      r.plRows = await js('document.querySelectorAll("#vList .row").length');
      const order0 = await js('__music.plugin._files.playlists.playlists[0].items.map((i) => i.trackId)');
      await drag('#vList', 0, 2); await wait(400);
      const order1 = await js('__music.plugin._files.playlists.playlists[0].items.map((i) => i.trackId)');
      r.plReordered = JSON.stringify(order1) === JSON.stringify([order0[1], order0[2], order0[0], order0[3]]);
      r.plUiOrder = await js('[...document.querySelectorAll("#vList .row")].map((x) => Number(x.dataset.id))').then((ids) => JSON.stringify(ids) === JSON.stringify(order1));
      // add to playlist from a song's sheet (duplicate is refused)
      await js('__music.goBack()'); await click('[data-tab="songs"]'); await wait(250);
      const firstSong = await js('Number(document.querySelector("#songList .row:nth-child(10)").dataset.id)');
      await click('#songList .row:nth-child(10) [data-act="more"]'); await wait(300);
      await click('[data-s="playlist"]'); await wait(300);
      await click('[data-ap]'); await wait(300);
      r.addedFromSheet = await js(`__music.plugin._files.playlists.playlists[0].items.some((i) => i.trackId === ${firstSong})`) && order0.includes(firstSong) === false;
      await click('[data-tab="playlists"]'); await wait(200);
      await click('[data-pl]'); await wait(250);
      await click('#vPlay'); await wait(300);
      r.plPlaying = await js('({ from: __music.state.player.from, count: __music.state.player.count })');
      await click('#plMenu'); await wait(100); await click('[data-pm="rename"]'); await wait(350);
      await type('#nameIn', 'Road trip 2026'); await click('#nmOk'); await wait(350);
      r.plRenamed = await js('__music.plugin._files.playlists.playlists[0].name');
      await click('#plMenu'); await wait(100); await click('[data-pm="delete"]'); await wait(350);
      await click('#cfYes'); await wait(400);
      r.plDeleted = await js('__music.plugin._files.playlists.playlists.length === 0 && !__music.state.view && __music.state.tab === "playlists"');

      // ================= S5: output, volume, notices =================
      r.outChip = await text('#outName');
      await click('#out'); await wait(350);
      r.outCard = await text('.outcard b');
      await js(`(() => { const v = document.querySelector('#volRange'); v.value = 3; v.dispatchEvent(new Event('input')); })()`); await wait(300);
      r.volume = await js('__music.plugin.output().then((o) => o.volume)');
      r.volPct = await text('#volPct');
      await click('#btSet'); await wait(100);
      r.btOpened = await js('__music.plugin._openedBluetooth === 1');
      await js('__music.goBack()'); await wait(250);
      await js('__music.plugin._emit("musicNotice", { kind: "noisy", title: "Kesariya" })'); await wait(150);
      r.noisyToast = await text('#toast');
      await js('__music.plugin._emit("musicNotice", { kind: "missing", title: "Gerua" })'); await wait(150);
      r.missingToast = await text('#toast');
      r.consoleErrors1 = consoleErrors.splice(0);

      // ================= mid-song start: missing playlist songs, clean up =================
      await load('playing=1');
      await click('[data-tab="playlists"]'); await wait(200);
      await click('[data-pl="pdemo2"]'); await wait(250);
      r.missingRow = await js('document.querySelectorAll("#vList .row.gone").length');
      r.missingWarn = await text('.warn');
      await click('#cleanup'); await wait(300);
      r.cleaned = await js('__music.plugin._files.playlists.playlists.find((p) => p.id === "pdemo2").items.length === 6 && !document.querySelector("#vList .row.gone")');

      // ================= another app playing; no equalizer on this phone =================
      await load('other=1&noeq=1');
      r.otherCard = await text('#other .from');
      await click('#other [data-oa="toggle"]'); await wait(200);
      r.otherPaused = await js('document.querySelector("#other [data-oa=toggle]").getAttribute("aria-label") === "Play"');
      await click('#songList .row .txt'); await wait(300);
      r.otherHiddenWhilePlaying = await js('!document.querySelector("#other")');
      await js('__music.openNP()'); await wait(300);
      r.eqHidden = await js('document.querySelector("#npEq").classList.contains("hidden")');

      // ================= Hindi, 360 px =================
      await load('playing=1&lang=hi');
      r.hiTabs = await js('[...document.querySelectorAll("#tabs .tab")].map((x) => x.textContent)');
      r.hiTitle = await text('#pageTitle');
      win.setContentSize(360, 740);
      await wait(300);
      r.overflow360 = await js('document.documentElement.scrollWidth > innerWidth + 1');
      await js('__music.openNP()'); await wait(450);
      r.np360 = await js('(() => { const b = document.querySelector(".np-tools").getBoundingClientRect(); const p = document.querySelector("#npPlay").getBoundingClientRect(); return b.right <= innerWidth + 1 && b.bottom <= innerHeight + 1 && p.width >= 70; })()');

      // ================= permission flow =================
      await win.loadURL(`${PAGE}?stub=1`);
      await waitFor('!!window.__music && !window.__music.state.loading');
      r.permHeading = await text('#main h2');
      await click('#allow'); await wait(700);
      r.permRows = await js('document.querySelectorAll("#songList .row").length');

      r.consoleErrors = consoleErrors.concat(r.consoleErrors1);
      out({ ok: true, results: r });
      app.exit(0);
    } catch (e) {
      out({ ok: false, error: String(e?.stack || e) });
      app.exit(1);
    }
  });
} else {
  // ---------- Node side: run Electron, check the results ----------
  const electron = require('electron');
  const run = () => new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const child = spawn(electron, [__filename], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('music UI test timed out')); }, 150000);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('close', (code) => {
      clearTimeout(timer);
      const line = out.split(/\r?\n/).reverse().find((l) => l.startsWith('RESULT:'));
      if (!line) return reject(new Error(`no RESULT from electron (code ${code})\n${err || out}`));
      resolve(JSON.parse(line.slice(7)));
    });
  });

  (async () => {
    const res = await run();
    if (!res.ok) throw new Error(res.error);
    const r = res.results;
    let n = 0;
    const check = (cond, name) => { if (!cond) console.error('FAILED', name, JSON.stringify(r, null, 0).slice(0, 4000)); assert.ok(cond, name); n++; console.log('ok  ' + name); };

    console.log('--- S1 library ---');
    check(/^40 songs · 18 albums/.test(r.stats), 'stats show the library size');
    check(r.tabs === 5, 'five sections (Songs, Playlists, Albums, Artists, Folders)');
    check(r.rows === 40 && r.firstRow === 'Aaj Ki Raat', 'all songs render, A-Z');
    check(r.overflow === false, 'nothing overflows sideways at 390 px');
    check(r.miniHidden, 'no mini player before anything plays');
    check(r.searchNames.length === 1 && r.searchNames[0] === 'Kesariya', 'search narrows to Kesariya');
    check(r.emptyHeading === 'Nothing matches' && r.afterClearRows === 40, 'no-results state, and clearing restores the list');
    check(r.albums === r.derivedAlbums, 'albums tab lists every album');
    check(r.albumView.kind.startsWith('Album') && r.albumView.rows > 0, 'an album opens with its songs');
    check(r.backToAlbums === r.albums, 'back returns to the albums');
    check(r.artists > 0 && r.folders > 0, 'artists and folders list');
    check(r.longestFirst === '7:51', 'longest-first sorting');

    console.log('--- S2 player ---');
    check(r.afterTap.playing && r.afterTap.title === r.tappedName && r.afterTap.count === 40 && r.afterTap.from === 'library', 'tapping a song plays it with the whole list queued');
    check(r.miniOn && r.miniTitle === r.tappedName, 'the mini player shows the song');
    check(r.rowMarked === r.tappedName, 'the playing row is marked');
    check(r.pausedFromMini, 'mini player pauses');
    check(r.npOpen && r.npTitle === r.tappedName, 'now playing opens from the mini player');
    check(r.resumed, 'play resumes');
    check(r.nextTitle !== r.tappedName && r.prevTitle === r.tappedName, 'next and previous move through the queue');
    check(r.seekPos >= 49 && r.seekPos <= 52, 'seek bar moves the position');
    check(r.rep1 === 'all' && r.rep2 === 'one' && r.repOneBadge === '1' && r.rep3 === 'off', 'repeat cycles all → one → off');
    check(r.shuffle.on && r.shuffleKeptSong, 'shuffle keeps the playing song first');
    check(r.unshuffled, 'shuffle off puts the original order back');
    check(r.queueRows === r.queueExpected && r.queueRows > 0, 'queue sheet lists what plays next');
    check(r.queueMoveOk, 'dragging a queue row reorders the queue');
    check(r.queueRemoved, '× removes a song from the queue');
    check(typeof r.jumped === 'number' && r.jumped > 0, 'tapping a queued song jumps to it');
    check(r.queueClosed, 'back closes the sheet first');

    console.log('--- S4 sleep, equalizer, favourites, recent ---');
    check(r.sleepMin === 30 && /^\d+:\d\d$/.test(r.sleepLabel), 'sleep timer counts down 30 minutes');
    check(r.sleepOff, 'sleep timer turns off');
    check(r.sleepEnd, 'sleep at the end of the song');
    check(r.eqBands === 5, 'equalizer shows the phone\'s bands');
    check(r.eqBass.preset === 'bass' && r.eqBass.enabled && r.eqBass.l0 > 0, 'Bass preset turns the EQ on and lifts the lows');
    check(r.eqCustom.preset === 'custom' && r.eqCustom.l2 === 600, 'moving a band makes a custom EQ');
    check(r.favSaved && r.npHeartOn, 'heart on now playing saves a favourite');
    check(r.npClosed, 'now playing closes');
    check(r.recentShelf >= 1, 'recently played shelf shows played songs');
    check(r.favCard === '2 songs' && r.favView === 2, 'favourites card and list');

    console.log('--- S3 playlists ---');
    check(r.plCreated.name === 'Road trip' && r.plCreated.view === 'playlist' && r.plCreated.title === 'Road trip', 'create a playlist (name tidied) and open it');
    check(r.pickLabel === 'Add 4 songs', 'song picker counts the picks');
    check(r.plRows === 4, 'picked songs are added');
    check(r.plReordered && r.plUiOrder, 'drag reorders the playlist and saves it');
    check(r.addedFromSheet, 'add to playlist from a song\'s sheet');
    check(r.plPlaying.from?.type === 'playlist' && r.plPlaying.from?.name === 'Road trip' && r.plPlaying.count === 5, 'play a playlist');
    check(r.plRenamed === 'Road trip 2026', 'rename a playlist');
    check(r.plDeleted, 'delete a playlist (after confirming)');

    console.log('--- S5 output, volume, edge cases ---');
    check(r.outChip === 'JBL Flip 6' && r.outCard === 'JBL Flip 6', 'the Bluetooth speaker shows as the output');
    check(r.volume === 3 && r.volPct === '20%', 'volume slider sets media volume');
    check(r.btOpened, 'Bluetooth settings opens');
    check(r.noisyToast === 'Paused: headphones disconnected', 'unplugged headphones explain the pause');
    check(/Gerua.*isn’t on the phone any more/.test(r.missingToast), 'a deleted song is skipped with a message');
    check(r.missingRow === 1 && /1 song isn’t on the phone/.test(r.missingWarn), 'a playlist shows its missing song');
    check(r.cleaned, 'Clean up drops the missing song');
    check(r.otherCard === 'Playing in Spotify' && r.otherPaused, 'another app\'s music shows with working controls');
    check(r.otherHiddenWhilePlaying, 'the other-app card steps aside while DropWave plays');
    check(r.eqHidden, 'no equalizer button when the phone refuses effects');
    check(r.hiTabs.join(',') === 'गाने,प्लेलिस्ट,एल्बम,कलाकार,फ़ोल्डर' && r.hiTitle === 'संगीत', 'Hindi');
    check(r.overflow360 === false && r.np360, 'fits a 360 px phone, now playing included');
    check(r.permHeading === 'Your music stays on your phone' && r.permRows === 40, 'asks for access, then lists without a reload');
    check(r.consoleErrors.length === 0, 'no console errors' + (r.consoleErrors.length ? ': ' + r.consoleErrors.join(' | ') : ''));

    console.log(`\nAll ${n} music UI checks passed`);
  })().catch((e) => {
    console.error('ERR', e.message);
    process.exit(1);
  });
}
