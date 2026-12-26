// Go live: the screen itself (mobile/www/live.html) against a stand-in for LiveActivity.kt.
// The stand-in keeps the same rules: the page never gets a full stream key back.
// Run: node test/live.test.cjs        (--small for a narrow phone, SHOT=<folder> saves screenshots, LANG_HI=1 in Hindi)
const path = require('node:path'), fs = require('node:fs'), assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const ROOT = path.join(__dirname, '..'), WWW = path.join(ROOT, 'mobile', 'www');
if (!process.versions.electron) {
  fs.copyFileSync(path.join(ROOT, 'electron', 'web', 'translate.js'), path.join(WWW, 'translate.js'));
  const env = { ...process.env, ...(process.argv.includes('--small') ? { WIDTH: '360' } : {}) }; delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' });
  const timer = setTimeout(() => { console.error('ERR timed out'); child.kill(); process.exit(1); }, 60000);
  child.on('close', (code) => { clearTimeout(timer); process.exit(code); });
} else {
  const { app, BrowserWindow } = require('electron');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const WIDE = Number(process.env.WIDTH || 412);
  const HI = !!process.env.LANG_HI;
  const STUB = `(() => {
    const S = window.__S = { allowed: true, lang: '${HI ? 'hi' : 'en'}', insets: [28, 0, 16, 0], canChat: false, targets: [],
      settings: { portrait: true, height: 720, fps: 30, kbps: 2500, auto: true, record: true, look: 'none', steady: true, title: '', sub: '', corner: 'bottom', micGain: 1, gameGain: 1, link: '', chat: false, wait: 5, logo: false },
      engine: { ready: true, problem: '', on: false, recording: false, seconds: 0, source: 'camera', front: false, torch: false, zoom: 1, mic: true, scene: 'live', height: 720, fps: 30, bitrate: 2500000, maxBitrate: 2500000, bytes: 0, dropped: 0, marks: [], mics: [], micId: 0, links: {} },
      phone: { battery: 76, charging: false, hot: false, net: 'wifi', free: 42e9 } };
    const calls = window.__calls = []; const E = S.engine;
    const push = window.__push = () => window.LiveUI.state(JSON.parse(JSON.stringify(S)));
    const run = { ready: () => S, set: (a) => { Object.assign(S.settings, a); if (a.link !== undefined) S.canChat = /youtu|twitch|kick/.test(a.link); },
      target: (a) => { const old = S.targets.find((t) => t.id === a.id); if (!/^(rtmps?|srt):\\/\\/./.test(a.url)) throw new Error('The server address starts with rtmps://, rtmp:// or srt://'); if (!a.key && !old) throw new Error('Paste the stream key'); const t = { id: a.id || 't' + (S.targets.length + 1), kind: a.kind, name: a.name, url: a.url, key: a.key ? '••••' + a.key.slice(-4) : old.key, on: true }; if (old) Object.assign(old, t); else S.targets.push(t); },
      turn: (a) => { S.targets.find((t) => t.id === a.id).on = a.on; }, remove: (a) => { S.targets = S.targets.filter((t) => t.id !== a.id); },
      go: (a) => { if (a.live) { E.on = true; E.source = a.source; S.targets.filter((t) => t.on).forEach((t) => { E.links[t.id] = { state: 'connecting', error: '', bps: 0 }; }); } else E.recording = true; },
      mic: (a) => { E.mic = a.on; }, scene: (a) => { E.scene = a.name; }, mark: () => { E.marks.push('12:41'); return true; }, stop: () => { E.on = false; E.recording = false; E.links = {}; } };
    window.DWLive = { call: (id, name, args) => { const a = JSON.parse(args); calls.push([name, a]); setTimeout(() => { let r = { id, ok: true, data: null }; try { r.data = run[name]?.(a) ?? null; } catch (e) { r = { id, ok: false, error: e.message }; } window.LiveUI.reply(r); if (window.__S && name !== 'ready') push(); }, 5); } };
    addEventListener('DOMContentLoaded', () => { const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:-1;background:radial-gradient(60% 34% at 52% 40%,#e8b48c,#8d5a4c 60%,transparent 61%),linear-gradient(160deg,#476a7d,#22303f 60%,#5c4636)'; document.body.append(d); });
  })();`;
  app.setPath('userData', fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'dwlive-'))); // (the shared one can remember a zoom for localhost)
  app.on('window-all-closed', () => {});
  app.whenReady().then(async () => {
    const win = new BrowserWindow({ width: WIDE, height: 892, useContentSize: true, show: false, frame: false, webPreferences: { backgroundThrottling: false } });
    const dbg = win.webContents.debugger; dbg.attach('1.3');
    dbg.on('message', (_e, m, p) => { if (m !== 'Fetch.requestPaused') return; const f = path.join(WWW, new URL(p.request.url).pathname), ok = fs.existsSync(f) && fs.statSync(f).isFile(); let b = ok ? fs.readFileSync(f) : Buffer.alloc(0); if (f.endsWith('live.html')) b = Buffer.from(b.toString().replace('<head>', `<head><script>${STUB}</script>`)); dbg.sendCommand('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: ok ? 200 : 404, responseHeaders: [{ name: 'Content-Type', value: { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2' }[path.extname(f)] || 'text/plain' }], body: b.toString('base64') }).catch(() => {}); });
    await dbg.sendCommand('Fetch.enable', { patterns: [{ urlPattern: 'http://localhost/*' }] });
    const errors = []; win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/favicon/.test(e.message)) errors.push(e.message); });
    const js = (c) => win.webContents.executeJavaScript(c, true);
    const tap = async (s) => { await js(`(() => { const b = document.querySelector(${JSON.stringify(s)}); if (!b) throw new Error('missing'); b.click(); })()`).catch(() => { throw new Error(`nothing to tap: ${s}`); }); await wait(130); };
    const type = (s, v) => js(`(() => { const i = document.querySelector('${s}'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const calls = (n) => js(`window.__calls.filter((c) => c[0] === '${n}').map((c) => c[1])`);
    const text = (s) => js(`document.querySelector('${s}').innerText`);
    const set = (c) => js(`(() => { const S = window.__S, E = S.engine; ${c}; window.__push(); })()`);
    const shot = async (n) => { if (!process.env.SHOT) return; fs.mkdirSync(process.env.SHOT, { recursive: true }); await wait(480); await win.webContents.capturePage(); await wait(100); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await win.webContents.capturePage()).toPNG()); };
    // Nothing on screen may stick out of it or be too small to tap.
    const fits = async (where) => { const bad = await js(`[...document.querySelectorAll('button')].filter((b) => b.offsetParent && getComputedStyle(b).visibility !== 'hidden' && !b.closest('#places,.scenes')).map((b) => [b.id || b.innerText, b.getBoundingClientRect()]).filter(([, r]) => r.left < -1 || r.right > innerWidth + 1 || r.height < 31).map(([n, r]) => n + ' ' + JSON.stringify(r))`); assert.deepEqual(bad, [], `${where}: ${bad}`);
      const cut = await js(`[...document.querySelectorAll('.pill,#go,.scenes')].filter((e) => e.offsetParent && e.scrollWidth > e.clientWidth + 1).map((e) => (e.id || e.className) + ' ' + e.scrollWidth + '>' + e.clientWidth)`); assert.deepEqual(cut, [], `${where}, cut off: ${cut}`); };
    let code = 0;
    try {
      await win.loadURL('http://localhost/live.html'); await wait(250);
      await shot('1-first'); await fits('first');
      await tap('#go'); await shot('2-places'); await fits('places'); // nowhere to go live yet: it asks where
      assert.equal((await calls('go')).length, 0);
      await tap('[data-add=youtube]'); await tap('#fSave'); assert.notEqual(await text('#fErr'), ''); // no key yet
      await type('#fKey', 'demo-demo-demo-7788'); await shot('3-key'); await tap('#fSave'); await wait(150);
      assert.ok(!(await js('document.documentElement.outerHTML')).includes('demo-demo'), 'the key is still in the page');
      await tap('[data-add=twitch]'); await type('#fKey', 'live_demo_4411'); await tap('#fSave'); await wait(150); await shot('4-two');
      await tap('#sheetX');
      await tap('#setBtn'); await tap('[data-set=height][data-v="1080"]'); await tap('[data-set=fps][data-v="60"]'); await shot('5-quality'); await fits('quality');
      assert.equal(await js('window.__S.settings.kbps'), 6000); await tap('#sheetX');
      await tap('#lookBtn'); await tap('[data-look=warm]'); await shot('6-look'); await tap('#sheetX');
      await tap('#titleBtn'); await type('#tTitle', 'Friday games with Asha'); await shot('7-title'); await tap('#sheetX');
      await tap('#soundBtn'); await shot('8-sound'); await tap('#sheetX');
      await tap('#src [data-src=screen]'); await shot('9-screen'); await fits('screen');
      assert.equal(await js(`(() => { const a = document.querySelector('#game').getBoundingClientRect(), d = document.querySelector('#dock').getBoundingClientRect(); return a.bottom <= d.top; })()`), true, 'game setup runs under the dock');
      await tap('#turnSeg [data-up=false]'); await tap('#smooth'); await tap('#over'); assert.equal(await js('window.__S.settings.portrait'), false); assert.equal(await js('window.__S.settings.fps'), 30); assert.deepEqual((await calls('bubble'))[0], { on: true }); await tap('#turnSeg [data-up=true]'); await tap('#src [data-src=camera]');
      await tap('#go'); assert.deepEqual((await calls('go'))[0], { live: true, source: 'camera' });
      await set(`E.seconds = 761; E.links = { t1: { state: 'live', error: '', bps: 2400000 }, t2: { state: 'retrying', error: '', bps: 0 } }; E.bytes = 231e6; E.bitrate = 2400000`); await shot('10-live'); await fits('live');
      await tap('#scenes [data-scene=break]'); await tap('#mic'); await tap('#markBtn'); await shot('11-break');
      assert.equal(await js('window.__S.engine.scene'), 'break'); assert.equal(await js('window.__S.engine.mic'), false);
      await set(`E.scene = 'live'; E.mic = true; E.bitrate = 1100000`); await tap('#health'); await shot('12-health'); await tap('#sheetX');
      await tap('#chatBtn'); await type('#cLink', 'https://youtube.com/live/dQw4w9WgXcQ'); await wait(600);
      const c = (await calls('chat')).at(-1); assert.ok(c.on && c.w > 200 && c.h > 120 && c.y > 0, JSON.stringify(c)); await shot('13-chat');
      await tap('#sheetX'); assert.equal((await calls('chat')).at(-1).on, false); // the chat never stays over the picture
      await set(`E.links.t2 = { state: 'failed', error: 'Couldn’t connect. Check the address and the key.', bps: 0 }`); await tap('.chip'); await shot('14-failed'); await tap('[data-again=t2]'); assert.equal((await calls('again'))[0].id, 't2'); await tap('#sheetX');
      await tap('#go'); await shot('15-sure'); assert.equal((await calls('stop')).length, 0); await tap('#sYes'); assert.equal((await calls('stop')).length, 1);
      await js(`LiveUI.ended({ seconds: 3725, bytes: 1.31e9, dropped: 12, lowest: 1100000, max: 2500000, platforms: [{ name: 'YouTube', ok: true }, { name: 'Twitch', ok: false }], marks: ['12:41', '38:02'], video: 'content://x' })`); await shot('16-report'); await fits('report');
      await js('LiveUI.back()');
      await js(`(() => { const S = window.__S; S.settings.portrait = false; S.insets = [0, 0, 0, WIDE_IN]; })()`.replace('WIDE_IN', WIDE < 400 ? 35 : 24)); win.setContentSize(WIDE < 400 ? 800 : 892, WIDE < 400 ? 360 : 412); await wait(200);
      await set(`E.on = true; E.seconds = 95; E.source = 'screen'; E.links = { t1: { state: 'live', error: '', bps: 5800000 }, t2: { state: 'live', error: '', bps: 5800000 } }; E.maxBitrate = E.bitrate = 6000000`); await shot('17-wide'); await set(`E.on = false; E.links = {}`); await shot('19-wide-setup'); await fits('wide setup'); assert.ok(await js(`document.querySelector('#game').getBoundingClientRect().bottom <= innerHeight`), 'wide: game setup cut off'); await set(`E.on = true`); await fits('wide');
      const over = await js(`(() => { const d = document.querySelector('#dock'); const r = [...d.querySelectorAll('button')].map((b) => b.getBoundingClientRect()); return Math.max(...r.map((x) => x.bottom)) > innerHeight || Math.min(...r.map((x) => x.top)) < 0; })()`); assert.equal(over, false, 'wide: controls cut off');
      const clash = await js(`(() => { const b = [...document.querySelectorAll('#dock button, #sharedT, #turnSeg, header button, .chip')].filter((e) => e.offsetParent).map((e) => [e.id || e.innerText, e.getBoundingClientRect()]); const out = []; b.forEach(([n, a], i) => b.slice(i + 1).forEach(([m, c]) => { if (!n || !m || n === 'turnSeg' || m === 'turnSeg') return; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) out.push(n + ' / ' + m); })); return out; })()`); assert.deepEqual(clash, [], 'wide: on top of each other');
      await tap('#soundBtn'); await shot('18-wide-sound');
      if (HI) { const left = await js(`[...document.querySelectorAll('button,h2,p,small,b,span')].filter((e) => !e.children.length && !e.closest('[data-no-translate]') && /[a-z]{4}/i.test(e.textContent)).map((e) => e.textContent)`); console.log('still English:', left); }
      assert.deepEqual(errors, []);
      console.log('PASS live');
    } catch (e) { code = 1; console.error('FAIL', e.message); await shot('fail'); }
    app.exit(code);
  });
}
