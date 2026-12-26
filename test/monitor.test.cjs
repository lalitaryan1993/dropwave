// The floating PC monitor, with the real readings (build/monitor/DropWaveMonitor.exe) and the real
// window, placed off screen. The apps it closes are made here: nothing else on the PC is touched.
//   node test/monitor.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawn, spawnSync, execFileSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
if (!process.versions.electron) {
  if (process.platform !== 'win32') { console.log('skipped: Windows only'); process.exit(0); }
  const r = spawnSync(require('electron'), [__filename], { stdio: 'inherit' });
  process.exit(r.status ?? 1);
}
const electron = require('electron'), { app } = electron;
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
const assert = require('node:assert/strict');
const { createMonitor, clean, place, remember } = require(path.join(ROOT, 'electron', 'monitor.cjs'));
const exe = path.join(ROOT, 'build', 'monitor', 'DropWaveMonitor.exe');
if (!fs.existsSync(exe)) execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'build-monitor.cjs')], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit' });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dwmon-')), shots = process.env.SHOT || '';
app.setPath('userData', path.join(tmp, 'profile'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(120)) { const v = await fn(); if (v) return v; } throw new Error('waited too long for: ' + what); };
const kids = [];
const bye = (code) => { for (const k of kids) { try { k.kill(); } catch {} } app.exit(code); };

// An app with a window; "stubborn" ones answer the X with a question instead of closing.
function windowApp(name, stubborn) {
  const cs = path.join(tmp, name + '.cs'), out = path.join(tmp, name + '.exe');
  fs.writeFileSync(cs, `[assembly: System.Reflection.AssemblyTitle("${name}")] class P { [System.STAThread] static void Main() { var b = new byte[60000000]; for (int i = 0; i < b.Length; i += 4096) b[i] = 1; var f = new System.Windows.Forms.Form { Text = "${name}", StartPosition = System.Windows.Forms.FormStartPosition.Manual, Left = -9000, Top = -9000 }; ${stubborn ? 'f.FormClosing += (s, e) => { e.Cancel = e.CloseReason == System.Windows.Forms.CloseReason.UserClosing; };' : ''} System.Windows.Forms.Application.Run(f); System.GC.KeepAlive(b); } }`);
  execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', ['/nologo', '/target:winexe', `/out:${out}`, cs]);
  const p = spawn(out, { stdio: 'ignore' }); kids.push(p); return p;
}

app.on('window-all-closed', () => {});
app.whenReady().then(async () => {
  // ---- settings and place ----
  assert.equal(clean({ look: 'nope', size: 99, opacity: 3, show: { ram: false, cpu: false, net: false } }).show.ram, true);
  assert.deepEqual([clean({ look: 'x' }).look, clean({ size: 99 }).size, clean({ opacity: 3 }).opacity, clean(undefined).on], ['bar', 1.5, 40, false]);
  assert.equal(clean({ show: { gpu: true } }, clean({ show: { cpu: false } })).show.cpu, false);
  const d = { id: 7, workArea: { x: 0, y: 0, width: 1000, height: 800 } };
  let p = remember({ x: 780, y: 740, width: 200, height: 50 }, d);
  assert.deepEqual(p, { display: 7, right: true, bottom: true, x: 20, y: 4 }); // (near the edge: it settles there)
  assert.deepEqual(place(p, { width: 340, height: 500 }, [d], d), { x: 640, y: 296 }); // grows up and to the left
  assert.deepEqual(place({ ...p, display: 1 }, { width: 200, height: 50 }, [], { workArea: { x: 0, y: 0, width: 500, height: 400 } }), { x: 280, y: 346 }); // its screen was taken away
  console.log('ok  settings and place');

  const good = windowApp('DW Test Notes'), stubborn = windowApp('DW Test Stubborn', true), quiet = windowApp('DW Test Quiet');
  let saved = clean({ on: true, show: { gpu: true, disk: true }, hideFull: false }), cursor = { x: 0, y: 0 }, opened = 0, lang = 'en';
  const area = { id: 1, workArea: { x: -6000, y: 0, width: 1600, height: 1000 } };
  const screen = { getAllDisplays: () => [area], getPrimaryDisplay: () => area, getDisplayMatching: () => area, getCursorScreenPoint: () => ({ ...cursor }), on() {} };
  const mon = createMonitor({ electron: { BrowserWindow: electron.BrowserWindow, ipcMain: electron.ipcMain, shell: electron.shell, app, screen }, exe, get: () => saved, set: (c) => { saved = c; }, language: () => lang, dark: () => true, openSettings: () => opened++ });
  mon.register(); mon.begin();
  const win = mon.window(), js = (code) => win.webContents.executeJavaScript(code), text = (s) => js(`document.querySelector('${s}')?.innerText.replace(/\\s+/g, ' ') || ''`);
  win.webContents.on('console-message', (e) => { if (e.level === 'error') console.log('   page:', e.message); });
  const shot = async (n) => { if (!shots) return; await wait(700); fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const click = (s) => js(`document.querySelector('${s}').click()`);
  const row = (name) => js(`(() => { const r = [...document.querySelectorAll('.row')].find((x) => x.querySelector('.nm span').textContent === '${name}'); if (!r) return null; if (!r.classList.contains('sel')) r.querySelector('[data-row]').click(); return [...document.querySelectorAll('.row.sel .more .btn')].map((b) => b.textContent); })()`);
  const act = (a) => click(`.row.sel [data-act="${a}"]`);

  await until('the first readings', async () => /\d+%/.test(await text('#face')));
  await wait(2500);
  const face = await text('#face'), real = 100 * (1 - os.freemem() / os.totalmem());
  console.log('    ' + face);
  assert.ok(Math.abs(Number(face.match(/RAM (\d+)%/)[1]) - real) < 6, 'RAM is what Windows says');
  assert.match(face, /CPU \d+%.*GPU.*Disk \d+%.*KB\/s|MB\/s/);
  assert.ok(win.isAlwaysOnTop() && win.isVisible() && !win.isFocusable());
  let b = win.getBounds(); assert.ok(Math.abs(b.x + b.width + 4418) <= 3, 'top right corner by default ' + JSON.stringify(b));
  await shot('bar');
  console.log('ok  the small window shows the real RAM, CPU and network speed');

  // ---- drag ----
  const pointer = (type, x, y) => js(`document.querySelector('#face').dispatchEvent(new PointerEvent('${type}', { bubbles: true, button: 0, pointerId: 1, screenX: ${x}, screenY: ${y} }))`);
  await pointer('pointerdown', 0, 0); await pointer('pointermove', 9, 9); await wait(60);
  cursor = { x: -100, y: 850 }; await wait(80); await pointer('pointerup', -100, 850); await wait(200);
  assert.ok(saved.pos.bottom && saved.pos.right, 'near the bottom right now'); assert.equal(await js(`document.querySelector('#root').classList.contains('open')`), false, 'a drag is not a click');
  b = win.getBounds(); await pointer('pointerdown', 0, 0); await pointer('pointerup', 0, 0); // a click
  const list = await until('the list of apps', async () => (await js(`document.querySelectorAll('.row').length`)) > 8 && text('#list'));
  await wait(300); const big = win.getBounds();
  assert.ok(Math.abs(big.x + big.width - b.x - b.width) <= 3 && Math.abs(big.y + big.height - b.y - b.height) <= 3 && big.height > 450, 'it opens upwards, and the small window stays where it is');
  assert.match(list, /[\d.]+ (MB|GB)/);
  await wait(1200); await shot('open');
  console.log('ok  drag it, click it: the apps');

  // ---- manage ----
  const notes = await until('the test app in the list', () => row('DW Test Notes'));
  assert.deepEqual(notes, ['Close', 'End now', 'Run gently', 'Show file']);
  await act('slow'); await until('run gently', async () => /Running gently/.test(await text('.row.sel .more')));
  const pri = (pid) => execFileSync('powershell', ['-NoProfile', '-c', `(Get-Process -Id ${pid}).PriorityClass`]).toString().trim();
  assert.equal(pri(good.pid), 'Idle'); await act('slow'); await until('full speed', async () => !/Running gently/.test(await text('.row.sel .more')) && pri(good.pid) === 'Normal');
  await shot('app'); await act('close'); await until('the app to close', () => good.exitCode !== null); assert.equal(good.exitCode, 0);
  await until('it to leave the list', async () => !(await text('#list')).includes('DW Test Notes'));
  console.log('ok  run gently, full speed, close');
  await until('the stubborn app', () => row('DW Test Stubborn')); await act('close');
  await until('told that it is still open', async () => /still open/.test(await text('.row.sel .more')), 15000).catch(async (e) => { throw new Error(`${e.message}. Selected: "${await text('.row.sel')}". Its process: ${stubborn.exitCode ?? 'running'}. List: ${(await text('#list')).slice(0, 600)}`); }); await shot('still-open'); assert.equal(stubborn.exitCode, null);
  await act('ask'); assert.match(await text('.row.sel .more'), /isn’t saved is lost/); await shot('confirm'); assert.equal(stubborn.exitCode, null, 'asked first'); await act('kill');
  await until('it to end', () => stubborn.exitCode !== null || stubborn.signalCode); assert.equal(quiet.exitCode, null, 'the other app is untouched');
  console.log('ok  an app that won’t close: told so, asked, ended');
  // Windows' own processes: no buttons, and the helper says no too.
  await js(`document.querySelector('[data-tab="m"]').click()`);
  const sys = await js(`(() => { for (const r of document.querySelectorAll('.row')) { if (/explorer|svchost|system32/i.test(r.dataset.k)) { r.querySelector('[data-row]').click(); return r.dataset.k; } } return ''; })()`);
  if (sys) { assert.match(await text('.row.sel .more'), /Part of Windows/); assert.equal(await js(`!!document.querySelector('.row.sel [data-act="kill"], .row.sel [data-act="close"]')`), false); assert.equal((await mon.act('kill', sys)).error, 'protected'); assert.equal((await js(`window.mon.act('kill', ${JSON.stringify(sys)})`)).error, 'protected'); await shot('windows'); }
  const me = await js(`window.mon.act('kill', ${JSON.stringify(process.execPath.toLowerCase())})`); assert.ok(['protected', 'gone'].includes(me.error));
  console.log(`ok  Windows' own programs and DropWave can't be closed (${path.basename(sys)})`);

  await click('[data-do="trim"]'); const said = await until('free up RAM', async () => { const t = await text('#note'); return /freed|Nothing much/.test(t) && t; }); console.log('    ' + said); await shot('freed'); assert.equal(quiet.exitCode, null);
  for (const t of ['c', 'g', 'd', 'i']) { await click(`[data-tab="${t}"]`); await wait(2300); assert.ok((await text('#list')).length > 5); if (t === 'i' || t === 'c') await shot('tab-' + t); }
  await click('[data-do="settings"]'); await until('settings', () => opened === 1);
  await click('[data-do="less"]'); await until('small again', () => win.getBounds().height < 120);
  console.log('ok  free up RAM, every tab, settings, small again');

  // ---- designs ----
  for (const [look, patch] of [['card', { theme: 'light', color: 'violet' }], ['drop', { theme: 'dark', color: 'sky' }], ['strip', { color: 'amber' }], ['bar', { theme: 'light', color: 'mint', size: 1.4 }]]) {
    mon.apply({ look, ...patch }); await wait(1500);
    await until(`${look}: the window to fit`, async () => { const r = win.getBounds(), w = await js(`[document.querySelector('#root').offsetWidth, document.querySelector('#root').offsetHeight]`); return Math.abs(r.width - w[0] * saved.size) < 5 && Math.abs(r.height - w[1] * saved.size) < 5; }); await shot('look-' + look);
  }
  lang = 'hi'; mon.apply({ size: 1, theme: 'dark' }); await pointer('pointerdown', 0, 0); await pointer('pointerup', 0, 0); await until('Hindi', async () => /खाली करें/.test(await text('#panel'))); await wait(2500); await shot('hindi');
  console.log('ok  every design fits its window; Hindi');

  mon.apply({ on: false }); assert.equal(mon.window(), null); await wait(600);
  assert.equal(execFileSync('powershell', ['-NoProfile', '-c', `@(Get-CimInstance Win32_Process -Filter "Name='DropWaveMonitor.exe' and ParentProcessId=${process.pid}").Count`]).toString().trim(), '0');
  console.log('ok  turned off: nothing keeps running');
  console.log('\nAll PC monitor tests passed'); bye(0);
}).catch((e) => { console.error('FAILED', e); bye(1); });
