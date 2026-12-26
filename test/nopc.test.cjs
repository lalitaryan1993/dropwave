// The app's first screen without a PC: every tool there opens, Back closes it (not the app), and what is written in the
// Daily register and Bills goes to the PC later, once.   node test/nopc.test.cjs   (SHOT=folder, LANG_HI=1)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), assert = require('node:assert/strict');
if (!process.versions.electron) {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  process.exit(require('node:child_process').spawnSync(require('electron'), [__filename], { stdio: 'inherit', env, timeout: 60000 }).status ?? 1);
}
const { app, BrowserWindow } = require('electron'), http = require('node:http'), WWW = path.join(__dirname, '..', 'mobile', 'www'), HI = !!process.env.LANG_HI;
const { setupHisab } = require('../electron/hisab.cjs'), { setupBills } = require('../electron/bills.cjs');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'dwnp-'))); app.on('window-all-closed', () => {});
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png' };
const STUB = `<script>(() => {
  const calls = window.__calls = [], on = window.__on = {}, plain = { isTv: () => ({ tv: false }), listSaved: () => ({ files: [] }), homecamState: () => ({ on: false, pc: '', view: 1 }) };
  const DW = new Proxy({}, { get: (_, n) => n === 'then' ? undefined : n === 'addListener' ? (e, f) => { on[e] = f; return { remove() {} }; } : async (a) => { calls.push([n, a]); return plain[n]?.(a) ?? {}; } });
  window.Capacitor = { Plugins: { DropWave: DW, App: { addListener: (e, f) => { on[e] = f; }, getInfo: async () => ({ version: '1.18.0' }) } }, convertFileSrc: (u) => u, isNativePlatform: () => true };
  localStorage.setItem('dw_lang', '${HI ? 'hi' : 'en'}'); localStorage.setItem('dw_guide', '1');
})();</script>`;
// The same phone, connected: the page's own register and bills code against the PC's real one.
const CONNECTED = `<!doctype html><body><script>window.DW_PAGE = { myId: 'p1', toast: (m) => (window.__toasts ||= []).push(m), pcName: () => 'Demo PC', pcId: () => 'pc1', api: (u, o) => fetch(u, o) };</script>
  ${['later', 'hisab', 'hisabui', 'bills', 'billsui'].map((f) => `<script src="${f}.js"></script>`).join('')}</body>`;
app.whenReady().then(async () => {
  let code = 0, win, lose = false;
  const saved = {}, web = { clientList: () => [{ id: 'p1' }], sendPhone: (id, c) => { if (!lose) win.webContents.executeJavaScript(`window.DWHisabUI?.command(${JSON.stringify(c)}) || window.DWBillsUI?.command(${JSON.stringify(c)}); 0`).catch(() => {}); } };
  const ctx = { web: () => web, push() {}, notify() {}, settings: () => ({ deviceName: 'Demo PC' }), load: (f, d) => d, save: (f, v) => { saved[f] = v; }, docsDir: () => os.tmpdir() };
  const hub = { hisab: setupHisab(ctx), bills: setupBills(ctx) };
  const srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]);
    if (p === '/api/phone') { let b = ''; q.on('data', (d) => { b += d; }); return q.on('end', () => { const m = JSON.parse(b); hub[m.type].onPhone({ from: { id: 'p1', name: 'Demo phone' }, data: m.data }); if (lose) return q.socket.destroy(); r.end('{}'); }); }
    if (p === '/connected') { r.setHeader('Content-Type', TYPES['.html']); return r.end(CONNECTED); }
    const f = path.join(WWW, p); if (!f.startsWith(WWW) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.statusCode = 404; return r.end(); }
    r.setHeader('Content-Type', TYPES[path.extname(f)] || 'application/octet-stream'); let b = fs.readFileSync(f); if (f.endsWith('index.html')) b = b.toString().replace('<head>', '<head>' + STUB); r.end(b);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); const U = `http://127.0.0.1:${srv.address().port}`;
  try {
    win = new BrowserWindow({ width: 393, height: 830, useContentSize: true, show: false, frame: false, webPreferences: { backgroundThrottling: false } });
    const errors = []; win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Failed to load resource|CORS policy/.test(e.message)) errors.push(e.message); });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const until = async (c, m) => { for (let i = 0; i < 40; i++) { if (await js(c)) return; await wait(100); } assert.fail(m); };
    const shot = async (n) => { if (!process.env.SHOT) return; await wait(450); await win.webContents.capturePage(); await wait(200); fs.writeFileSync(path.join(process.env.SHOT, `n${n}${HI ? '-hi' : ''}.png`), (await win.webContents.capturePage()).toPNG()); };
    const tap = async (s) => { await js(`document.querySelector(${JSON.stringify(s)}).click()`); await wait(200); };
    const open = async () => { await win.loadURL(`${U}/index.html?pick=1`); await wait(1000); await js(`document.querySelectorAll('.dwgd').forEach((e) => e.remove()); window.DWNews?.isOpen() && DWNews.close()`); };
    const back = async () => { await js('window.__on.backButton()'); await wait(150); };
    const minimized = () => js(`window.__calls.some((c) => c[0] === 'minimize')`);
    await open();
    const names = await js(`[...document.querySelectorAll('.cat .tile:not(.hidden)')].map((t) => t.innerText.trim())`);
    if (!HI) assert.deepEqual(names, ['Phone to phone', 'Transfers', 'Go live', 'Daily register', 'Bills and recharges', 'Long video', 'Photo studio', 'My documents', 'Scan codes', 'Event photos', 'Music', 'TV remote', 'Show on TV']);
    else assert.ok(names.every((n) => /[ऀ-ॿ]/.test(n) || n === 'TV'), names.join());
    assert.ok(!(await js('document.body.innerText')).includes('Exam forms'));
    await js(`document.querySelector('.cat').scrollIntoView()`); await shot('1-home');
    for (const [t, s] of [['examTile', '.dwx'], ['docsTile', '.dwx'], ['codesCard', '.dwc'], ['longTile', '.dwh'], ['hisabTile', '.dwh'], ['billsTile', '.dwb']]) {
      await tap('#' + t); assert.ok(await js(`!!document.querySelector('${s}')`), `${t} opens`);
      if (t === 'longTile') { assert.ok(await js(`!document.querySelector('.dwh [data-a=start]').disabled`), 'a long video needs no PC'); await shot('2-long'); }
      if (t === 'examTile') assert.match(await js(`(() => { const r = document.documentElement, was = r.dataset.glass; r.dataset.glass = '1'; const b = getComputedStyle(document.querySelector('.dwx-pri')).backgroundImage; if (was == null) delete r.dataset.glass; else r.dataset.glass = was; return b; })()`), /120deg/, 'the first card keeps its colour under white text');
      for (let i = 0; i < 2 && (await js(`!!document.querySelector('${s}')`)); i++) await back();
      assert.ok(!(await js(`!!document.querySelector('${s}')`)), `Back closes ${t}`); assert.ok(!(await minimized()), `Back in ${t} stays in the app`);
    }
    // the register: Milk, no milk today, then paid
    await tap('#hisabTile'); await shot('3-start'); await tap('.dwh [data-tpl="0"]'); await tap('.dwh [data-a=ok], .dwh-sheet .dwh-pri, .dwh-sheet button[type=submit]');
    const H = `JSON.parse(localStorage.getItem('dw.hisab.h'))`, Q = (k) => js(`JSON.parse(localStorage.getItem('dw.${k}.later') || '[]').map((e) => e.op.op)`);
    await until(`${H}?.services.length === 1`, 'Milk is kept on the phone');
    const minus = await js(`[...document.querySelectorAll('.dwh .dwh-step button')][0]?.outerHTML || ''`); assert.ok(minus, 'the row has a minus');
    await js(`[...document.querySelectorAll('.dwh .dwh-step button')][0].click()`); await wait(200);
    assert.deepEqual(await Q('hisab'), ['addService', 'mark']); assert.ok(await js(`!!document.querySelector('.dwh-away')`), 'says where it is kept'); await shot('4-register'); await back();
    // bills: one added and paid
    await tap('#billsTile'); await tap('.dwb [data-tpl="0"]'); await shot('5-bill');
    await js(`(() => { const s = document.querySelector('.dwb-sheet'); s.querySelectorAll('input[type=date]').forEach((i) => { const d = new Date(Date.now() + 2 * 864e5); i.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }); (s.querySelector('[data-s=ok],[data-a=ok]') || [...s.querySelectorAll('button')].at(-1)).click(); })()`); await wait(300);
    const B = `JSON.parse(localStorage.getItem('dw.bills.h'))`;
    await until(`${B}?.bills.length === 1`, 'the bill is kept on the phone'); assert.ok(await js(`window.__calls.some((c) => c[0] === 'billsSchedule' && c[1].items.length)`), 'its reminder is set without a PC'); await shot('6-bills');
    assert.deepEqual(await Q('bills'), ['add']);
    // the app is closed and opened: still there
    await open(); await tap('#billsTile'); assert.equal(await js(`document.querySelectorAll('.dwb-row, .dwb [data-bill]').length > 0`), true); await back();
    // the PC is back, but the answer to the first change gets lost once
    await win.loadURL(`${U}/connected`); await wait(300);
    await js(`DWHisabUI.sync(); DWBillsUI.sync(); 0`); await until(`!JSON.parse(localStorage.getItem('dw.hisab.later')).length && !JSON.parse(localStorage.getItem('dw.bills.later')).length`, 'everything went to the PC');
    let P = hub.hisab.state().h; assert.equal(P.services.length, 1); assert.ok(!P.services[0].id.startsWith('tmp')); assert.equal(Object.values(P.marks)[0][P.services[0].id], 0.5, 'the mark is on the PC’s own Milk');
    assert.equal(hub.bills.state().h.bills.length, 1); assert.deepEqual(await js(`${H}.services.map((s) => s.id)`), [P.services[0].id], 'the phone uses the PC’s register now');
    assert.ok((await js('window.__toasts')).some((t) => /are on Demo PC now/.test(t)));
    // a payment whose answer never came: kept, and not paid twice
    lose = true; await js(`DWHisabUI.open(); 0`); await wait(300); await tap('.dwh [data-a=pay], .dwh [data-pay]'); await js(`(() => { const s = document.querySelector('.dwh-sheet'), i = s.querySelector('input'); if (!Number(i.value)) i.value = '100'; s.querySelector('[data-a=ok]').click(); })()`); await wait(400);
    assert.deepEqual(await Q('hisab'), ['pay']); assert.equal(hub.hisab.state().h.paid.length, 1);
    lose = false; await js(`DWHisabUI.sync(); 0`); await until(`!JSON.parse(localStorage.getItem('dw.hisab.later')).length`, 'settled'); assert.equal(hub.hisab.state().h.paid.length, 1, 'paid once');
    assert.deepEqual(errors, []);
    console.log(`Without a PC passed${HI ? ' (hi)' : ''}`);
  } catch (e) { console.error('FAILED', e.message, e.stack?.split('\n')[1]); code = 1; }
  hub.bills.stop(); srv.close(); app.exit(code);
});
