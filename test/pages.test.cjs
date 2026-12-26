// Opens every page of the real PC app (built: dist/) in English and Hindi, with a throwaway profile, and
// fails if one of them breaks or stays empty. (1.17.1 once shipped a Settings page that made the app go black.)
//   node test/pages.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawnSync } = require('node:child_process');
const ROOT = path.join(__dirname, '..');
if (!process.versions.electron) {
  if (!fs.existsSync(path.join(ROOT, 'dist', 'index.html'))) { console.error('Run `npx vite build` first'); process.exit(1); }
  const profile = `pages${process.pid}`, dir = path.join(process.env.APPDATA || os.tmpdir(), `dropwave-${profile}`), save = fs.mkdtempSync(path.join(os.tmpdir(), 'dwpages-'));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ guideDone: true, newsSeen: '1.17.0', deviceName: 'Demo PC', saveDir: save, webEnabled: false }));
  const r = spawnSync(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, DROPWAVE_PROFILE: profile, DROPWAVE_PORT: '47934', DROPWAVE_WEB_PORT: '47933', DWPAGES_DIR: dir } });
  for (const d of [dir, save]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  process.exit(r.status ?? 1);
}
const { app, BrowserWindow } = require('electron');
app.setName('dropwave'); app.setPath('userData', path.join(app.getPath('appData'), 'dropwave'));
require('../electron/ghar.cjs').TvFinder.prototype.start = () => {}; // never a real TV at home
require(path.join(ROOT, 'electron', 'main.cjs'));
const PAGES = ['home', 'phone', 'photos', 'messages', 'files', 'contacts', 'apps', 'nearby', 'tv', 'print', 'collect', 'exam', 'ghar', 'hisab', 'bills', 'care', 'monitor', 'kit', 'chats', 'activity', 'settings'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), bad = [], errors = [];
const end = (code) => { setTimeout(() => process.exit(code), 3000); app.exit(code); };
app.whenReady().then(async () => {
  let win;
  for (let i = 0; i < 450 && !win; i++) { await wait(200); win = BrowserWindow.getAllWindows().find((w) => /dist.index\.html$/.test(w.webContents.getURL())); }
  if (!win) console.log('windows:', BrowserWindow.getAllWindows().map((w) => w.webContents.getURL()));
  const js = (c) => win.webContents.executeJavaScript(c);
  win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Autofill|ERR_/.test(e.message)) errors.push(e.message.slice(0, 300)); });
  for (let i = 0; i < 100 && !(await js(`!!document.querySelector('main')`).catch(() => false)); i++) await wait(200);
  // "What's new" after an update: a profile that last saw an older version, in both languages, then closed for good.
  const card = () => js(`(document.querySelector('[role=dialog]') || {}).innerText || ''`);
  for (let i = 0; i < 40 && !(await card()); i++) await wait(250);
  for (const lang of ['en', 'hi']) {
    await js(`window.dropwave.updateSettings({ language: '${lang}' })`); await wait(900);
    const t = await card(), left = t.split('\n').filter((x) => /[A-Za-z]{4}/.test(x.replace(/Wi-Fi|DropWave|Claude|Cursor|VS Code/g, '')));
    if (!/1\.18\.0/.test(t) || (lang === 'hi' && left.length)) bad.push(`What's new (${lang}): ${t ? left.join(' | ') : 'not shown'}`);
    if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); await win.webContents.capturePage(); await wait(500); fs.writeFileSync(path.join(process.env.SHOT, `news-${lang}.png`), (await win.webContents.capturePage()).toPNG()); }
  }
  await js(`[...document.querySelectorAll('[role=dialog] button')].pop()?.click(); 0`); await wait(900);
  if (await card()) bad.push('What’s new did not close');
  const saved = JSON.parse(fs.readFileSync(path.join(process.env.DWPAGES_DIR, 'settings.json'), 'utf8')).newsSeen;
  if (saved !== app.getVersion()) bad.push(`What's new was not remembered: ${saved}`);
  console.log(`ok  What's new (${saved})`);
  for (const lang of ['en', 'hi']) {
    await js(`window.dropwave.updateSettings({ language: '${lang}' })`);
    for (const p of PAGES) {
      win.webContents.send('open-view', p); await wait(900);
      const s = await js(`(() => { const m = document.querySelector('main'), e = document.querySelector('[data-page-error]'); return { len: (m?.innerText || '').trim().length, err: e ? e.innerText : '', view: document.querySelector('[data-view]')?.dataset.view }; })()`);
      if (s.err || s.len < 20 || s.view !== p) bad.push(`${p} (${lang}): ${s.err || JSON.stringify(s)}`);
      if (process.env.SHOT) { fs.mkdirSync(process.env.SHOT, { recursive: true }); fs.writeFileSync(path.join(process.env.SHOT, `${p}-${lang}.png`), (await win.webContents.capturePage()).toPNG()); }
    }
    console.log(`ok  ${PAGES.length} pages opened (${lang})`);
  }
  if (errors.length) console.log('page errors:\n  ' + [...new Set(errors)].join('\n  '));
  if (bad.length) { console.error('FAILED\n  ' + bad.join('\n  ')); return end(1); }
  console.log('\nEvery page opens'); end(0);
}).catch((e) => { console.error('FAILED', e); end(1); });
