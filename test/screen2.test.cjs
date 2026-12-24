// Files into the phone's apps on the second screen: paste, drop, progress, share, what goes wrong; English and
// Hindi. The phone is made up (a pretend adb and helper), the window is the real one. Needs a build (npx vite build).
//   node test/screen2.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), { EventEmitter } = require('node:events');
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  const r = spawnSync(require('electron'), [__filename], { stdio: 'inherit', env });
  process.exit(r.status ?? 1);
}
const { app, BrowserWindow, ipcMain, nativeImage } = require('electron');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dws2-'));
app.setPath('userData', path.join(dir, 'ud'));
const end = (c) => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} app.exit(c); };
setTimeout(() => { console.error('TIMEOUT'); end(1); }, 100000);
app.whenReady().then(async () => {
  const { createSecondScreen, takeFiles } = require('../electron/screen2.cjs');
  // ---- rules ----
  assert.match(takeFiles([dir]).error, /folder/); assert.match(takeFiles([path.join(dir, 'no.txt')]).error, /isn’t there/); assert.match(takeFiles([]).error, /no file/);
  assert.match(takeFiles(Array(31).fill(__filename)).error, /30/);
  const mem = takeFiles([{ name: '..\\..\\x.png', data: new Uint8Array([1, 2]).buffer }]); assert.equal(mem.files[0].name, 'x.png'); assert.equal(mem.files[0].size, 2); mem.done(); await wait(100); assert.ok(!fs.existsSync(mem.files[0].file));
  console.log('ok  rules');

  // ---- the made-up phone ----
  const pushed = [], sent = [], sh = []; let frames = null, reply = { pasted: true }, slow = 0, fail = '', text = 'some text';
  const kid = () => Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), kill() { this.dead = true; } });
  const tellPc = (m) => frames(7, 0, Buffer.from(JSON.stringify(m)));
  const usb = {
    ready: () => ({ serial: 'X', model: 'Demo' }), helper: () => kid(),
    sh: async (_s, c) => { sh.push(c); return { ok: true, out: /^stat/.test(c) ? '40000000' : '', err: '' }; },
    push: async (_s, file, to, hold) => { const c = kid(); hold(c); for (let i = 0; i < slow && !c.dead; i++) await wait(100); pushed.push({ file, to, bytes: fs.statSync(file).size }); return fail ? { ok: false, err: fail } : { ok: !c.dead, err: '' }; },
  };
  let app1 = 'com.whatsapp';
  const web = { port: 1, appKey: () => 'k', endStream() {}, allowMirror: (_t, o) => { frames = o.onFrame; }, mirrorSend: (_id, ev) => { sent.push(ev); if (ev.t === 'files') setTimeout(() => tellPc({ files: { id: ev.id, app: app1, ...reply } }), 60); return true; } };
  let win;
  const s2 = createSecondScreen({ usb: () => usb, web: () => web, clipboard: { readText: () => text, writeText() {} }, open: (hash) => {
    win = new BrowserWindow({ width: 1180, height: 760, show: false, webPreferences: { offscreen: !!process.env.SHOT, preload: path.join(ROOT, 'electron/preload.cjs'), sandbox: false, backgroundThrottling: false } });
    win.loadFile(path.join(ROOT, 'dist/index.html'), { hash }); return win;
  } });
  s2.ipc(ipcMain);
  let language = 'en';
  ipcMain.handle('usb:status', () => ({ devices: [{ state: 'device', reversed: true }] }));
  ipcMain.handle('state', () => ({ settings: { webEnabled: true, usb: true, language } }));
  s2.open('Demo Phone');
  const errs = []; win.webContents.on('console-message', (e) => { if (e.level === 'error') errs.push(e.message); });
  const js = (c) => win.webContents.executeJavaScript(c);
  const until = async (c, ms = 6000) => { for (let i = 0; i < ms / 100; i++) { if (await js(c).catch(() => false)) return true; await wait(100); } return false; };
  let bad = 0; const ok = (t, c, x = '') => { console.log(c ? 'ok ' : 'FAIL', t, c ? '' : x); if (!c) bad++; };
  const shot = async (n) => { if (!process.env.SHOT) return; for (let i = 0; i < 8; i++) { await wait(300); const p = await win.webContents.capturePage().catch(() => null); if (p && !p.isEmpty()) return fs.writeFileSync(path.join(process.env.SHOT, `s2-${n}.png`), p.toPNG()); } console.log('    (no picture of', n + ')'); };
  for (let i = 0; i < 400 && !frames; i++) await wait(100);
  console.log('    window ready after', Math.round(performance.now() / 1000), 's');
  if (!frames) { console.log(await js('document.body.innerText'), errs, await js("window.dropwave.usbStatus().then(JSON.stringify,String)")); return end(1); }
  const apps = [{ pkg: 'com.whatsapp', name: 'WhatsApp' }, { pkg: 'com.instagram.android', name: 'Instagram' }, { pkg: 'com.notes', name: 'Notes' }];
  tellPc({ can: ['files'] }); tellPc({ apps }); tellPc({ open: [{ id: 5, pkg: 'com.whatsapp' }] }); await wait(500);

  const card = () => js(`(() => { const c = document.querySelector('[data-give]'); return c ? c.dataset.give + '|' + c.innerText.replace(/\\n+/g, '|') : ''; })()`);
  // A real picture file on this PC, held by a real paste / drop event.
  const c2 = nativeImage.createFromPath(path.join(ROOT, 'build/icon.png')); const png = path.join(dir, 'Beach day.png'); fs.writeFileSync(png, c2.isEmpty() ? Buffer.alloc(3000) : c2.toPNG());
  const big = path.join(dir, 'Holiday film.mp4'); fs.writeFileSync(big, Buffer.alloc(80e6));
  // DevTools puts real files into an <input>; their File objects (with a path) then travel in the events.
  win.webContents.debugger.attach('1.3');
  const real = async (...files) => {
    await js(`(() => { let i = document.querySelector('#t'); if (!i) { i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = 't'; i.hidden = true; document.body.append(i); } i.value = ''; })()`);
    const { root } = await win.webContents.debugger.sendCommand('DOM.getDocument'); const { nodeId } = await win.webContents.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '#t' });
    await win.webContents.debugger.sendCommand('DOM.setFileInputFiles', { nodeId, files });
  };
  const paste = (more = '') => js(`(() => { const d = new DataTransfer(); for (const f of document.querySelector('#t')?.files || []) d.items.add(f); ${more}; document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); })()`);
  const drag = (type) => js(`(() => { const d = new DataTransfer(); for (const f of document.querySelector('#t').files) d.items.add(f); const p = document.querySelector('[data-pane] canvas'); p.dispatchEvent(new DragEvent('${type}', { dataTransfer: d, bubbles: true, cancelable: true })); })()`);
  const close = () => js(`document.querySelector('[data-give] button[aria-label]')?.click()`);

  await real(png); await paste(); await until(`document.querySelector('[data-give=done]')`);
  ok('a pasted file reaches the phone', pushed[0]?.file === png && /\/Download\/DropWave\/\.dw-\w+\/0$/.test(pushed[0].to) && sent.at(-1).t === 'files' && sent.at(-1).names[0] === 'Beach day.png', JSON.stringify([pushed, sent]));
  ok('the card says where it went', /^done\|Beach day\.png\|Pasted into WhatsApp\|/.test(await card()), await card()); await shot('1-pasted');
  await js(`[...document.querySelectorAll('[data-give] button')].find((b) => /Share to WhatsApp/.test(b.innerText)).click()`); await wait(150);
  ok('share it instead', sent.at(-1).t === 'share' && sent.at(-1).id === sent.at(-2).id && !(await card()), JSON.stringify(sent.at(-1)));

  await real(); await js(`document.querySelector('#t').value = ''`); let n = pushed.length;
  await paste(`d.setData('text/plain', 'hi')`); await wait(200); ok('text still pastes as text', sent.at(-1).t === 'paste' && sent.at(-1).s === 'some text' && pushed.length === n, JSON.stringify(sent.at(-1)));
  await paste(`d.items.add(new File([new Uint8Array(900)], 'image.png', { type: 'image/png' }));`); await until(`document.querySelector('[data-give=done]')`);
  ok('a screenshot from the clipboard', pushed.length === n + 1 && pushed.at(-1).bytes === 900 && /^Picture \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/.test(sent.at(-1).names?.[0]), JSON.stringify([pushed.at(-1), sent.at(-1)])); await close();
  n = pushed.length; await paste(`d.items.add(new File([new Uint8Array(900)], 'image.png', { type: 'image/png' })); d.setData('text/plain', 'cell');`); await wait(250);
  ok('Excel cells paste as text, not as a picture', sent.at(-1).t === 'paste' && pushed.length === n);

  app1 = 'com.instagram.android'; tellPc({ open: [{ id: 6, pkg: app1 }] }); await wait(150); reply = { shared: true };
  await real(png); await drag('dragover'); await wait(200); ok('the drop area names the app', /Drop to put it in Instagram/.test(await js('document.body.innerText'))); await shot('2-drop');
  await drag('drop'); await until(`document.querySelector('[data-give=done]')`); ok('dropped on Instagram: its own new post opens', /Choose in Instagram where it goes/.test(await card()), await card()); await shot('3-instagram'); await close();

  reply = { pasted: true }; slow = 30; await real(big, png); await drag('drop'); await until(`/of 80 MB/.test(document.querySelector('[data-give]')?.innerText)`); await wait(1200);
  ok('a big file shows how far it is', /^sending\|Holiday film\.mp4\|\+1\|40 MB of 80 MB/.test(await card()), await card()); await shot('4-sending');
  n = sent.length; await js(`document.querySelector('[data-give] button[aria-label=Cancel]').click()`); await wait(400);
  ok('cancel stops it and tidies up the phone', !(await card()) && sent.length === n && /^rm -rf \/sdcard\/Download\/DropWave\/\.dw-\w+$/.test(sh.at(-1)), JSON.stringify([await card(), sh.at(-1)]));

  slow = 0; fail = 'adb: error: failed to copy: No space left on device'; await real(png); await drag('drop'); await until(`document.querySelector('[data-give=error]')`); ok('no room on the phone', /The phone has no room for this\./.test(await card()), await card()); await shot('5-error'); await close(); fail = '';
  await real(dir).catch(() => {}); tellPc({ open: [] }); await wait(200); await real(png); n = pushed.length; await js(`(() => { const d = new DataTransfer(); d.items.add(document.querySelector('#t').files[0]); document.querySelector('[data-pane]').dispatchEvent(new DragEvent('drop', { dataTransfer: d, bubbles: true, cancelable: true })); })()`); await wait(250);
  ok('no app open: it says so and sends nothing', pushed.length === n && /Open an app here first, then/.test(await js('document.body.innerText')));

  // Hindi
  language = 'hi'; win.reload(); frames = null; for (let i = 0; i < 400 && !frames; i++) await wait(100); await wait(600);
  if (await js(`!/[\\u0900-\\u097f]/.test(document.body.innerText)`)) console.log('    (window did not turn Hindi:', (await js('document.body.innerText')).slice(0, 80), ')');
  tellPc({ apps }); tellPc({ open: [{ id: 5, pkg: 'com.whatsapp' }] }); await wait(300); await real(png); await drag('drop'); await until(`document.querySelector('[data-give=error]')`);
  ok('an older app on the phone: update it (Hindi)', /फ़ोन पर DropWave अपडेट करें/.test(await card()), await card()); await close();
  tellPc({ can: ['files'] }); app1 = 'com.whatsapp'; await drag('drop'); await until(`document.querySelector('[data-give=done]')`); await wait(150);
  ok('the card in Hindi', /WhatsApp में पेस्ट हो गया/.test(await card()) && /WhatsApp में शेयर करें/.test(await card()) && !/Not showing|Share/.test(await card()), await card()); await shot('6-hindi');
  ok('no page errors', !errs.filter((e) => !/Autofill|ERR_|No handler/.test(e)).length, errs.join('\n').slice(0, 600));
  console.log(bad ? `\n${bad} FAILED` : '\nAll second-screen file tests passed'); end(bad ? 1 : 0);
}).catch((e) => { console.error(e); end(1); });
