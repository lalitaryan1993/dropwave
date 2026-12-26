// Home with a phone connected (its tools, what it plays, its controls) and the second screen's window,
// in the real PC app with a made-up phone: every button must ask the phone for the right thing, and
// Hindi must leave no English behind. Needs a build (npx vite build).
//   node test/home.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
if (!process.versions.electron) {
  const profile = `home${process.pid}`, dir = path.join(process.env.APPDATA || os.tmpdir(), `dropwave-${profile}`), save = fs.mkdtempSync(path.join(os.tmpdir(), 'dwhome-'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ guideDone: true, newsSeen: require('../package.json').version, deviceName: 'Demo PC', saveDir: save, webEnabled: false }));
  const r = spawnSync(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, DROPWAVE_PROFILE: profile, DROPWAVE_PORT: '47944', DROPWAVE_WEB_PORT: '47943' } });
  for (const d of [dir, save]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  process.exit(r.status ?? 1);
}
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron');
// Its windows stay off the desktop and never take the keyboard: someone may be working here.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.on('browser-window-created', (_e, w) => { w.show = w.showInactive; w.focus = () => {}; w.on('show', () => w.setPosition(-9000, 60)); });
app.setName('dropwave'); app.setPath('userData', path.join(app.getPath('appData'), 'dropwave'));
require('../electron/ghar.cjs').TvFinder.prototype.start = () => {}; // never a real TV at home
require(path.join(ROOT, 'electron', 'main.cjs'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), bad = [], calls = [];
const ok = (what, yes) => { if (yes) console.log(`ok  ${what}`); else { bad.push(what); console.log(`NO  ${what}`); } };
const end = (code) => { setTimeout(() => process.exit(code), 3000); app.exit(code); };
const PHONE = { id: 'demo', name: 'Demo Phone', ringing: false, icons: {}, calls: [{ id: '1', name: 'Asha', number: '555 0101', type: 'missed', date: Date.now() - 6e5 }], 
  status: { battery: 72, charging: true, model: 'Demo', android: '14', app: '1.17.1', callsAccess: 'all', volume: 9, volumeMax: 15, muted: false, unrestricted: true, off: [] },
  media: { title: 'Morning Raga', artist: 'Demo Artist', app: 'Music', playing: true, pos: 61, dur: 240, at: Date.now(), canSeek: true },
  notifs: [{ key: 'n1', pkg: 'demo.bank', app: 'Demo Shop', title: 'Demo Shop', text: 'Your code is 482913', code: '482913', time: Date.now(), actions: [] }, { key: 'n2', pkg: 'demo.chat', app: 'Demo Chat', title: 'Asha', text: 'Reaching in ten minutes', time: Date.now(), actions: [{ i: 0, title: 'Reply', reply: true }] }] };
const CONTROLS = { torch: false, torchAvailable: true, dnd: false, dndAvailable: true, ringer: 'normal', control: true, canWrite: true, brightness: 120, autoBrightness: false, volumes: { ring: { v: 5, max: 10 }, notification: { v: 4, max: 10 }, alarm: { v: 7, max: 10 } } };
const APPS = ['Browser', 'Calculator', 'Clock', 'Gallery', 'Maps', 'Notes'].map((name) => ({ pkg: `demo.${name.toLowerCase()}`, name })).concat({ pkg: 'demo.pay', name: 'Pay', locked: true });
const stub = (name, f) => { ipcMain.removeHandler(name); ipcMain.handle(name, (_e, ...a) => { calls.push([name, ...a]); return f?.(...a); }); };

app.whenReady().then(async () => {
  let win;
  for (let i = 0; i < 300 && !win; i++) { await wait(200); win = BrowserWindow.getAllWindows().find((w) => /dist.index\.html$/.test(w.webContents.getURL())); }
  const jsOf = (w) => (c) => w.webContents.executeJavaScript(c);
  const js = jsOf(win);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Autofill|ERR_/.test(e.message)) { bad.push(e.message.slice(0, 300)); console.log('page error:', e.message.slice(0, 300)); } });
  const shot = async (w, n) => { if (!process.env.SHOT) return; fs.mkdirSync(process.env.SHOT, { recursive: true }); await w.webContents.capturePage(); await wait(250); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  // English words left on the page: text and hover hints, minus names that stay as they are.
  const left = (w, sel) => jsOf(w)(`(() => { const out = new Set(), keep = /Wi-Fi|DropWave|Demo( Phone · Text| Chat| Phone| PC| Shop| Artist)?|Android|Morning Raga|Reaching in ten minutes|Asha|Music|Ctrl|Space|Esc|DND|VB-CABLE|CABLE (Input|Output)|Zoom|Meet|Discord|Bluetooth|WhatsApp|Your code is|PDF|OTP|SMS|QR|USB|Wireless debugging|Windows|YouTube|${APPS.map((a) => a.name).join('|')}/g;
    for (const root of document.querySelectorAll('${sel}')) { const w = document.createTreeWalker(root, 4); while (w.nextNode()) if (!w.currentNode.parentElement.closest('[data-no-translate],option,script,style')) out.add(w.currentNode.data); root.querySelectorAll('[title],[aria-label],[placeholder]').forEach((e) => ['title', 'aria-label', 'placeholder'].forEach((a) => out.add(e.getAttribute(a) || ''))); }
    return [...out].filter((t) => /[A-Za-z]{4}/.test(t.replace(keep, ''))); })()`);
  for (let i = 0; i < 100 && !(await js(`!!document.querySelector('main')`).catch(() => false)); i++) await wait(150);
  stub('phone:cmd'); stub('mirror:start'); stub('camera:take'); stub('clipboard:read', () => 'copied text'); stub('phone:rpc', (_id, m) => (m === 'controls' ? CONTROLS : CONTROLS)); stub('usb:radios', () => null);
  const button = (t) => `[...document.querySelectorAll('.stage button, aside button')].find((b) => b.innerText.trim() === '${t}')`;
  const press = async (t) => { calls.length = 0; const hit = await js(`(() => { const b = ${button(t)}; b?.click(); return !!b; })()`); await wait(250); return hit ? calls.map((c) => JSON.stringify(c)).join(' ') : 'no button'; };
  const heading = (w, t) => jsOf(w)(`document.body.innerText.includes(${JSON.stringify(t)})`);

  win.setSize(1320, 900); win.webContents.send('open-view', 'home'); await wait(700);
  await shot(win, 'home-none');
  ok('without a phone, Home offers to connect one', await js(`!document.querySelector('.stage') && document.body.innerText.includes('Connect phone')`));
  win.webContents.send('phone', PHONE); await wait(900);
  for (const t of ['Demo Phone', 'Morning Raga', 'Phone controls', 'Camera', 'Recent calls', '482913']) ok(`Home shows ${t}`, await heading(win, t));
  ok('Screen', /mirror:start.*demo/.test(await press('Screen')));
  ok('Clipboard', /"type":"clip","text":"copied text"/.test(await press('Clipboard')));
  ok('Find phone', /"type":"ring","on":true/.test(await press('Find phone')));
  ok('Take photo', /camera:take.*photo/.test(await press('Take photo')));
  ok('Torch', /controlsSet.*torch/.test(await press('Torch')));
  await js(`[...document.querySelectorAll('[data-notifs] button')].find((b) => b.innerText.trim() === 'Reply').click()`); await wait(300); calls.length = 0;
  await js(`(() => { const i = document.querySelector('[data-notifs] form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, 'Okay'); i.dispatchEvent(new Event('input', { bubbles: true })); setTimeout(() => i.form.requestSubmit(), 100); })()`); await wait(500);
  ok('a reply from Home goes to the phone', /"key":"n2","action":"reply","i":0,"text":"Okay"/.test(JSON.stringify(calls)));
  win.webContents.send('timeline', { id: 't1', at: Date.now(), kind: 'clip-in', peer: { name: 'Demo Phone' }, text: 'Text' }); await wait(400); ok('what moved between devices is on Home', await js(`/Clipboard from phone/.test(document.querySelector('aside:has([data-notifs])').innerText)`));
  const rows = await js(`[...document.querySelectorAll('[data-pc] button')].map((b) => b.innerText.replace(/\\n/g, ' '))`); ok('This PC: care, monitor, voice, AI apps, network check', /^PC Care/.test(rows[0]) && /^PC monitor/.test(rows[1]) && /^Talk to DropWave.*Extra module/.test(rows[2]) && /^AI apps/.test(rows[3]) && /^Network check/.test(rows[4]) && rows.length === 5);
  for (const [i, v] of [[0, 'care'], [2, 'voice'], [3, 'ai']]) { await js(`document.querySelectorAll('[data-pc] button')[${i}].click()`); await wait(700); ok(`and it opens ${v}`, await js(`!!document.querySelector('[data-view=${v}]')`)); win.webContents.send('open-view', 'home'); await wait(700); }
  await wait(3000); // the messages at the bottom go away
  for (const t of ['light', 'dark']) { await js(`window.dropwave.updateSettings({ theme: '${t}' })`); await wait(500); await shot(win, `home-${t}`); await js(`[...document.querySelectorAll('main *')].filter((e) => e.scrollHeight > e.clientHeight + 200 && /auto/.test(getComputedStyle(e).overflowY)).forEach((e) => e.scrollTo(0, 520))`); await wait(300); await shot(win, `home-${t}-2`); await js(`[...document.querySelectorAll('main *')].forEach((e) => { if (e.scrollTop) e.scrollTop = 0; })`); }
  win.setSize(980, 760); await wait(500); await shot(win, 'home-narrow');
  ok('nothing is cut off in a small window', await js(`(() => { const s = document.querySelector('.stage'); return [...s.querySelectorAll('button')].every((b) => b.getBoundingClientRect().right <= innerWidth); })()`));

  // Windows hides a new PC (Public Wi-Fi): the page says so, and says when it is over. No restart.
  const PUB = [{ id: 'profile', ok: false, title: '"Wi-Fi" is set to Public', detail: 'Windows hides this PC from other devices on Public networks. Switch it to Private if this is your home or office network.', fix: 'Make it Private' }];
  for (const lang of ['en', 'hi']) {
    await js(`window.dropwave.updateSettings({ language: '${lang}' })`); await wait(500);
    win.webContents.send('net-checks', PUB); await wait(700); await shot(win, `net-public-${lang}`);
    const t1 = await js(`document.body.innerText`); win.webContents.send('net-checks', [{ id: 'profile', ok: true, title: 'Network type is Private' }]); await wait(900); await shot(win, `net-private-${lang}`);
    const t2 = await js(`document.body.innerText`);
    ok(`Public, then Private: Home says both (${lang})`, lang === 'en' ? t1.includes('Make it Private') && t2.includes('can reach this PC now') && !t2.includes('Make it Private') : t1.includes('Public पर है') && t1.includes('इसे Private करें') && t2.includes('दोबारा चालू करने की ज़रूरत नहीं') && !/Windows hides|Looking for|can’t reach|Details/.test(t1 + t2));
  }
  await js(`window.dropwave.updateSettings({ language: 'en' })`); await wait(500);

  // The second screen: opened from Home, with a made-up phone answering.
  stub('usb:status', () => ({ devices: [{ state: 'device', reversed: true }] })); stub('screen:start', () => ({ ok: true })); stub('screen:stop');
  const sent = []; ipcMain.removeAllListeners('screen:send'); ipcMain.on('screen:send', (_e, pane, ev) => sent.push([pane, ev]));
  await js(`${button('Second screen')}.click(); 0`);
  let two; for (let i = 0; i < 140 && !two; i++) { await wait(150); two = BrowserWindow.getAllWindows().find((w) => /screen2=/.test(w.webContents.getURL())); }
  if (!two) console.log('windows:', BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()), await js(`!!${button('Second screen')}`));
  ok('Second screen opens its window', !!two);
  const js2 = jsOf(two), push = (ch, m) => two.webContents.send(ch, m);
  for (let i = 0; i < 60 && !(await js2(`!!document.querySelector('[data-pane=a]')`).catch(() => false)); i++) await wait(150);
  push('screen-info', { pane: 'a', apps: APPS }); push('screen-info', { pane: 'a', open: [] }); await wait(900);
  await shot(two, 'screen2-apps');
  const app2 = (n) => `[...document.querySelectorAll('.s2-launcher button')].find((b) => b.lastElementChild?.textContent === '${n}')`;
  ok('the phone’s apps are listed, payment apps locked', await js2(`!!${app2('Calculator')} && ${app2('Pay')}.disabled`));
  await js2(`${app2('Calculator')}.click(); 0`); await wait(200);
  ok('an app opens on it', JSON.stringify(sent).includes('["a",{"t":"open","pkg":"demo.calculator"}]'));
  const usb = await js(`window.dropwave.getState().then((s) => s.settings)`);
  stub('state', () => ({ settings: { ...usb, webEnabled: true, usb: true }, web: {} })); stub('usb:status', () => ({ devices: [] })); await wait(3400);
  await shot(two, 'screen2-wait');
  ok('a short drop waits for the phone, no set-up page', await js2(`document.body.innerText.includes('Reconnecting') && !document.body.innerText.includes('Give your phone')`));
  stub('usb:status', () => ({ devices: [{ state: 'device', reversed: true }] })); await wait(1900);
  push('screen-info', { pane: 'a', open: [{ id: 7, pkg: 'demo.calculator' }] }); await wait(300);
  const dock = (t) => js2(`(() => { const b = [...document.querySelectorAll('nav button')].find((x) => x.title.startsWith('${t}')); b?.click(); return !!b && !b.disabled; })()`);
  ok('the open app sits in the dock and closes', (await dock('Close Calculator')) && JSON.stringify(sent.at(-1)) === '["a",{"t":"close","id":7}]');
  ok('an app goes on to the phone', (await dock('Continue this app')) && JSON.stringify(sent.at(-1)) === '["a",{"t":"give","id":7}]');
  await dock('Two screens'); await wait(600);
  ok('two screens side by side', await js2(`document.querySelectorAll('[data-pane]').length === 2`));
  await js2(`localStorage.removeItem('dw_s2_split'); localStorage.removeItem('dw_s2_used'); 0`);

  await js(`window.dropwave.updateSettings({ language: 'hi' })`); stub('state', () => ({ settings: { ...usb, webEnabled: true, usb: true, language: 'hi' }, web: {} })); win.setSize(1320, 900); await wait(1300);
  await shot(win, 'home-hi');
  let rest = await left(win, '.stage, aside section'); ok(`Hindi on Home ${rest.join(' | ')}`, !rest.length);
  const gone = new Promise((r) => two.once('closed', r)); two.close(); await gone; two = null;
  await js(`window.dropwave.screenOpen('Demo Phone')`); for (let i = 0; i < 140 && !two; i++) { await wait(150); two = BrowserWindow.getAllWindows().find((w) => /screen2=/.test(w.webContents.getURL())); }
  await wait(1500); two.webContents.send('screen-info', { pane: 'a', apps: APPS }); two.webContents.send('screen-info', { pane: 'a', open: [{ id: 7, pkg: 'demo.clock' }] }); await wait(800);
  await jsOf(two)(`document.querySelector('nav button').click(); 0`); await wait(500); await shot(two, 'screen2-hi');
  rest = await left(two, 'body'); ok(`Hindi on the second screen ${rest.join(' | ')}`, !rest.length);
  if (bad.length) { console.error('\nFAILED\n  ' + bad.join('\n  ')); return end(1); }
  console.log('\nHome and the second screen work'); end(0);
}).catch((e) => { console.error('FAILED', e); end(1); });
