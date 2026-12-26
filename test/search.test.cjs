// The phone page's tool search: the results show above the phone's keyboard. No phone.
//   node test/search.test.cjs      (SHOT=folder saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), assert = require('node:assert/strict');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  process.exit(require('node:child_process').spawnSync(require('electron'), [__filename], { stdio: 'inherit', env, timeout: 60000 }).status ?? 1);
}
const { app, BrowserWindow } = require('electron'), http = require('node:http'), WEB = path.join(__dirname, '..', 'electron', 'web');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'dwsearch-'))); app.on('window-all-closed', () => {});
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.css': 'text/css' };
app.whenReady().then(async () => {
  let code = 0;
  const srv = http.createServer((q, r) => { const f = path.join(WEB, q.url.split('?')[0] === '/' ? 'index.html' : q.url.split('?')[0]); if (!f.startsWith(WEB) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); } r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); r.end(fs.readFileSync(f)); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try {
    // 393 x 470: what a 1080 x 2400 phone leaves above its keyboard.
    const win = new BrowserWindow({ width: 393, height: 470, useContentSize: true, show: false, frame: false, webPreferences: { backgroundThrottling: false } });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const shot = async (n) => { if (!process.env.SHOT) return; await wait(300); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
    await win.loadURL(`http://127.0.0.1:${srv.address().port}/`); await wait(900);
    // Joined to a PC, on Home (without one, the page only shows how to join).
    await js(`(() => { document.querySelector('#pinForm').closest('section, .gate, body > div')?.classList.add('hidden'); document.querySelector('#app').classList.remove('hidden'); document.querySelector('#app').classList.add('on-home'); document.querySelector('#tabbar').classList.remove('hidden'); document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('hidden', t.dataset.tab !== 'home')); })()`);
    win.webContents.focus();
    const seen = (sel) => js(`[...document.querySelectorAll('${sel}')].filter((e) => e.getClientRects().length).map((e) => { const r = e.getBoundingClientRect(); return [e.id || e.textContent.trim(), Math.round(r.top), Math.round(r.bottom)]; })`);
    const put = (v) => js(`(() => { const q = document.querySelector('#toolSearch'); q.focus(); q.value = ${JSON.stringify(v)}; q.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    await wait(300); await shot('before'); const top = (await seen('#qTop .qa')).length; assert.ok(top >= 4, `the top row is there (${top})`);
    for (const term of ['pdf', 'hisab', 'bill']) {
      await js('scrollTo(0, 400)'); await put(term); await wait(250); await shot(term);
      const hits = await seen('.cat .tiles .pbtn'); assert.ok(hits.length, `${term}: found`);
      assert.ok(hits[0][1] > 100 && hits[0][2] <= 470, `${term}: the first result is above the keyboard: ${JSON.stringify(hits[0])}`);
      assert.deepEqual([(await seen('#qTop')).length, (await seen('#tabbar')).length], [0, 0], `${term}: nothing in the way`);
      const [x, y] = await js(`(() => { const r = [...document.querySelectorAll('.cat .tiles .pbtn')].find((e) => e.getClientRects().length).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
      assert.ok(await js(`!!document.elementFromPoint(${x}, ${y})?.closest('.pbtn')`), `${term}: it can be tapped`);
    }
    await put('zzzz'); await wait(200); await shot('none'); assert.equal((await seen('#noTools')).length, 1, 'nothing found: says so'); assert.ok((await seen('#noTools'))[0][2] <= 470, 'and it can be seen');
    await put(''); await js(`document.querySelector('#toolSearch').blur()`); await wait(600);
    assert.equal((await seen('#qTop .qa')).length, top, 'the top row comes back'); assert.equal((await seen('#tabbar')).length, 1, 'the bottom bar comes back'); assert.equal((await seen('#hero')).length, 1);
    console.log('Tool search passed');
  } catch (e) { console.error('FAILED', e.message); code = 1; }
  srv.close(); app.exit(code);
});
