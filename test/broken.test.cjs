// The broken-screen kit: its rules (names, order, lock reading, copy checks, resume) with a made-up adb,
// and its page in the real PC app with a made-up phone, in English and Hindi. Needs a build (npx vite build).
//   node test/broken.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..');
if (!process.versions.electron) {
  const B = require('../electron/broken.cjs');
  const xml = (...n) => `<hierarchy>${n.map(([id, b, text = '']) => `<node index="0" text="${text}" resource-id="com.android.systemui:id/${id}" bounds="${b}" />`).join('')}</hierarchy>`;
  // what the lock asks for
  assert.deepEqual(B.readLock(xml(['colorLockPatternView', '[72,1089][1008,1929]'])), { kind: 'pattern', grid: [72, 1089, 1008, 1929], says: '' });
  assert.equal(B.readLock(xml(['pinEntry', '[0,0][9,9]'], ['key1', '[0,0][9,9]'])).kind, 'pin');
  assert.equal(B.readLock(xml(['passwordEntry', '[0,0][9,9]'], ['keyguard_message_area', '[0,0][9,9]', 'Try again in 30 seconds'])).says, 'Try again in 30 seconds');
  assert.equal(B.readLock(xml(['clock', '[0,0][9,9]'])).kind, '');
  assert.equal(B.patternMoves([0, 4, 8, 7], [0, 0, 300, 300]), 'input motionevent DOWN 50 50\ninput motionevent MOVE 150 150\ninput motionevent MOVE 250 250\ninput motionevent MOVE 150 250\ninput motionevent UP 150 250');
  assert.ok(B.goodCells([0, 1, 2, 5]) && !B.goodCells([0, 1, 2]) && !B.goodCells([0, 1, 1, 2]) && !B.goodCells([0, 1, 2, 9]) && !B.goodCells(['0; reboot', 1, 2, 3]));
  // names from the phone stay inside the folder
  assert.equal(B.safeRel('DCIM/a:b?.jpg'), 'DCIM/a_b_.jpg');
  assert.equal(B.safeRel('x/../../y/CON.txt'), 'x/_/_/y/_CON.txt'.replace(/_\/_/, B.safeRel('../..')));
  assert.ok(!B.safeRel('../../../evil.exe').includes('..'));
  assert.equal(B.safeRel('Android/media/com.whatsapp.w4b/WhatsApp Business/a.jpg'), 'Business/WhatsApp Business/a.jpg');
  const list = B.parseList('10|100|./Download/a.pdf\n20|100|./DCIM/old.jpg\n20|200|./DCIM/new|bar.jpg\n5|1|./Android/media/com.whatsapp/WhatsApp/x.jpg\nfind: denied\n7|9|./Movies/m.mp4\n');
  assert.deepEqual(list.map((f) => [f.kind, f.rel]), [['photos', 'DCIM/new|bar.jpg'], ['photos', 'DCIM/old.jpg'], ['videos', 'Movies/m.mp4'], ['whatsapp', 'Android/media/com.whatsapp/WhatsApp/x.jpg'], ['files', 'Download/a.pdf']]);
  console.log('ok  rules: lock reading, pattern moves, safe names, order');

  const profile = `broken${process.pid}`, dir = path.join(process.env.APPDATA || os.tmpdir(), `dropwave-${profile}`), save = fs.mkdtempSync(path.join(os.tmpdir(), 'dwbroken-'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ guideDone: true, newsSeen: require('../package.json').version, deviceName: 'Demo PC', saveDir: save, webEnabled: false }));
  const r = spawnSync(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, DROPWAVE_PROFILE: profile, DROPWAVE_PORT: '47954', DROPWAVE_WEB_PORT: '47953' } });
  for (const d of [dir, save]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  process.exit(r.status ?? 1);
}
const { app, BrowserWindow, ipcMain } = require('electron');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.on('browser-window-created', (_e, w) => { w.show = w.showInactive; w.focus = () => {}; w.on('show', () => w.setPosition(-9000, 60)); });
app.setName('dropwave'); app.setPath('userData', path.join(app.getPath('appData'), 'dropwave'));
require('../electron/ghar.cjs').TvFinder.prototype.start = () => {}; // never a real TV at home
require(path.join(ROOT, 'electron', 'main.cjs'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), bad = [];
const ok = (what, yes) => { if (yes) console.log(`ok  ${what}`); else { bad.push(what); console.log(`NO  ${what}`); } };
const end = (code) => { setTimeout(() => process.exit(code), 3000); app.exit(code); };

app.whenReady().then(async () => {
  let win;
  for (let i = 0; i < 300 && !win; i++) { await wait(200); win = BrowserWindow.getAllWindows().find((w) => /dist.index\.html$/.test(w.webContents.getURL())); }
  const js = (c) => win.webContents.executeJavaScript(c);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Autofill|ERR_/.test(e.message)) { bad.push(e.message.slice(0, 300)); console.log('page error:', e.message.slice(0, 300)); } });
  for (let i = 0; i < 100 && !(await js(`!!document.querySelector('main')`).catch(() => false)); i++) await wait(150);
  const shot = async (n) => { if (!process.env.SHOT) return; await wait(450); await win.webContents.capturePage(); await wait(200); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
  // ---- the made-up phone ----
  const D = { state: 'none', job: null }, opened = [], asked = []; let answer = { ok: true }, lock = { kind: 'pattern', grid: [0, 0, 300, 300] };
  const stub = (name, f) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_e, ...a) => { asked.push(name); return f(...a); }); };
  stub('broken:status', () => D); stub('broken:lock', async () => { await wait(300); return lock; }); stub('broken:look', async () => { await wait(300); return lock; });
  stub('broken:open', (o) => { opened.push(o); if (answer.ok && o.rehearsal) D.rehearsed = Date.now(); return answer; });
  let refuse = false; stub('broken:options', () => true);
  stub('broken:stay', (on) => { if (refuse) return { ...D, refused: true }; D.until = on ? 0 : Date.now() + 6048e5; return { ...D }; });
  D.place = { dir: 'C:\\Users\\Demo\\Downloads\\DropWave', free: 36e9 }; stub('broken:choose', () => (D.place = { dir: 'E:\\Phone copies', free: 812e9 }));
  stub('broken:save', () => {}); stub('broken:pause', () => {}); stub('broken:folder', () => '');
  stub('screen:start', () => ({ ok: true })); stub('screen:stop', () => {}); stub('usb:status', () => ({ devices: [] }));
  const go = async () => { win.webContents.send('open-view', 'home'); await wait(350); win.webContents.send('open-view', 'broken'); await wait(700); };
  const has = (t) => js(`document.querySelector('.bk')?.innerText.includes(${JSON.stringify(t)}) || false`);
  const click = async (t) => { const y = await js(`(() => { const b = [...document.querySelectorAll('.bk button')].find((b) => b.innerText.trim() === ${JSON.stringify(t)}); b?.click(); return !!b; })()`); await wait(600); if (!y) { bad.push(`no button ${t}`); console.log('NO  button', t); } };
  const draw = (cells) => js(`(() => { const s = document.querySelector('.bk-pattern'), b = s.getBoundingClientRect(); s.setPointerCapture = () => {}; const at = (k) => ({ bubbles: true, pointerId: 1, button: 0, clientX: b.left + b.width * (k % 3 + .5) / 3, clientY: b.top + b.height * (Math.floor(k / 3) + .5) / 3 });
    const c = ${JSON.stringify(cells)}; s.dispatchEvent(new PointerEvent('pointerdown', at(c[0]))); c.slice(1).forEach((k) => s.dispatchEvent(new PointerEvent('pointermove', at(k)))); return new Promise((r) => requestAnimationFrame(() => r([...s.querySelectorAll('.r')].length))); })()`);
  const lift = async () => { await js(`document.querySelector('.bk-pattern').dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 })); 0`); await wait(500); };
  const fits = () => js(`(() => { const s = document.querySelector('.bk').parentElement; return s.scrollWidth <= s.clientWidth && [...document.querySelectorAll('.bk button')].every((b) => b.getBoundingClientRect().right <= innerWidth); })()`);
  win.setSize(1280, 860); await wait(300);

  await go(); for (let i = 0; i < 40 && !(await js(`!!document.querySelector('.bk')`)); i++) await wait(150);
  ok('without a phone: the first step', await has('Connect the phone with its cable') && !(await has('Lock the phone and start')));
  await shot('1-none'); await click('The screen is broken and this was never set up'); ok('never set up: honest help', await has('This phone doesn’t know this PC yet')); await click('It shows a picture, but touch is dead'); ok('help opens', await has('OTG')); await shot('2-help');
  D.state = 'unknown'; await go(); ok('not allowed yet: says what to tap', await has('Always allow from this computer'));
  Object.assign(D, { state: 'ready', serial: 'demo', model: 'Demo', locked: false, rehearsed: 0, until: Date.now() + 6048e5, size: [1080, 2400] });
  await go(); await shot('3-setup'); await click('Lock the phone and start'); await wait(300);
  ok('a pattern phone gets the pattern pad', await js(`!!document.querySelector('.bk-pattern')`));
  ok('a dot passed over is added', (await draw([0, 2, 8, 6])) === 7); await shot('4-rehearse');
  answer = { ok: false, says: 'Wrong pattern' }; await lift(); ok('sent as dots', JSON.stringify(opened.at(-1)) === JSON.stringify({ cells: [0, 1, 2, 5, 8, 7, 6], rehearsal: true }));
  ok('a wrong pattern says so', await has('That didn’t open it') && await has('Wrong pattern'));
  await draw([0, 1, 2]); const n = opened.length; await lift(); ok('three dots are not sent', opened.length === n);
  answer = { ok: true }; await draw([0, 1, 2, 5]); await lift(); await wait(400); ok('rehearsed: ready, with its last day', await has('Ready until') && await has('Stay ready for good')); await shot('5-ready');
  refuse = true; await click('Stay ready for good'); ok('a phone that refuses: says how to do it by hand', await has('This phone wants you to change it yourself')); await shot('5b-byhand');
  await click('Open Developer options on the phone'); ok('and opens that page on the phone', asked.includes('broken:options')); refuse = false;
  D.until = 0; await wait(3400); ok('the switch on the phone is noticed', await has('Ready for good') && !(await has('change it yourself'))); D.until = Date.now() + 6048e5; await wait(3400);
  await click('Stay ready for good'); ok('ready for good', await has('Ready for good') && await has('Go back to 7 days')); D.until = Date.now() + 6048e5;
  lock = { kind: 'pin' }; await go(); await click('Open the phone now'); await wait(300);
  for (const k of ['4', '8', '2']) await js(`window.dispatchEvent(new KeyboardEvent('keydown', { key: '${k}' })); 0`); await wait(100);
  ok('a PIN phone gets the keypad; 3 digits are too few', await js(`document.querySelectorAll('.bk-dots i').length === 3 && document.querySelector('.bk-pad .go').disabled`));
  await js(`[...document.querySelectorAll('.bk-pad button')].find((b) => b.innerText === '9').click(); 0`); await wait(100); await shot('6-open');
  await click('Open'); await wait(300); ok('the PIN goes to the phone, then the phone is open', JSON.stringify(opened.at(-1)) === JSON.stringify({ text: '4829', rehearsal: false }) && await has('The phone is open')); await shot('7-opened');
  const job = (o) => { D.job = { state: 'copying', error: '', kinds: { photos: { files: 6204, bytes: 141e8, done: 6204, doneBytes: 141e8 }, videos: { files: 341, bytes: 189e8, done: 118, doneBytes: 76e8 }, whatsapp: { files: 9120, bytes: 44e8, done: 0, doneBytes: 0 }, files: { files: 212, bytes: 8e8, done: 0, doneBytes: 0 } }, bytes: 217e8, total: 382e8, left: 1580, contacts: 412, failed: 0, ...o }; win.webContents.send('broken-job', D.job); };
  await click('Change folder'); ok('another folder can be chosen', asked.includes('broken:choose') && await has('E:\\Phone copies') && await has('GB free')); await shot('7b-folder');
  D.place = { ...D.place, free: null }; await wait(3300); ok('an unplugged drive is noticed', await has('This drive isn’t connected')); D.place = { ...D.place, free: 812e9 }; await wait(3300);
  await click('Copy everything to this PC'); ok('copying is asked for', asked.includes('broken:save')); job(); await wait(300); ok('progress shows', await has('6,204 saved') && await has('118 of 341') && await has('Pause')); await shot('8-saving');
  D.locked = true; await wait(3300); ok('locked again: says so, copying goes on', await has('The phone locked itself')); await click('Open it again'); await wait(300); ok('and can be opened again while copying', await js(`!!document.querySelector('.bk-pad')`)); D.locked = false;
  await go(); ok('coming back while copying shows the copying', await has('Your files are coming across'));
  job({ state: 'stopped', error: 'The phone stopped answering. Check the cable, then continue: finished files are kept.' }); await wait(300); ok('a pulled cable: Continue', await has('Continue') && await has('finished files are kept'));
  for (const [w, h] of [[980, 700], [1500, 950]]) { win.setSize(w, h); await wait(400); ok(`fits ${w} × ${h}`, await fits()); if (w === 980) await shot('9-narrow'); }
  win.setSize(1280, 860);

  // Hindi: no English left on any of its pages.
  await js(`window.dropwave.updateSettings({ language: 'hi', theme: 'light' })`); await wait(500);
  const left = () => js(`(() => { const out = [], keep = /Wi-Fi|DropWave|Android|WhatsApp|USB( debugging)?|OTG|HDMI|TV|PIN|PC|Developer options|Always allow from this computer|Allow( USB debugging)?|Disable adb authorization timeout|debugging|[KMGT]?B|FAT32/g;
    const w = document.createTreeWalker(document.querySelector('.bk'), 4); while (w.nextNode()) if (!w.currentNode.parentElement.closest('[data-no-translate],script,style')) out.push(w.currentNode.data);
    document.querySelectorAll('.bk [title],.bk [aria-label],.bk [placeholder]').forEach((e) => !e.closest('[data-no-translate]') && ['title', 'aria-label', 'placeholder'].forEach((a) => out.push(e.getAttribute(a) || ''))); return [...new Set(out)].filter((t) => /[A-Za-z]{3}/.test(t.replace(keep, ''))); })()`);
  const hindi = async (what) => { const l = await left(); if (l.length) console.log('   ', l); ok(`Hindi: ${what}`, !l.length); };
  await hindi('copying stopped'); job({ state: 'done', bytes: 382e8, big: 2 }); await wait(300); await hindi('done'); job(); await wait(300); await hindi('copying'); await shot('a-hindi');
  D.job = null; D.rehearsed = 1; await go(); await hindi('ready'); refuse = true; await js(`[...document.querySelectorAll('.bk button')].find((b) => /हमेशा/.test(b.innerText)).click(); 0`); await wait(400); await hindi('by hand'); refuse = false; D.until = 0; await go(); await hindi('ready for good'); D.rehearsed = 0; await go(); await hindi('set up'); await shot('b-hindi-setup');
  D.state = 'unknown'; await go(); await hindi('allow this PC'); D.wasKnown = true; await go(); await js(`document.querySelectorAll('.bk-help button').forEach((b) => b.click()); 0`); await wait(200); await hindi('help');
  console.log(bad.length ? `\n${bad.length} FAILED` : '\nAll broken-screen kit tests passed'); end(bad.length ? 1 : 0);
}).catch((e) => { console.error(e); end(1); });
