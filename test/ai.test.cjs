// "AI apps": the MCP server (both protocol ages, its key, who may talk to it, the question on the PC), the starter
// for Claude Desktop, and all tools in the real PC app with a made-up phone. Needs a build (npx vite build).
//   node test/ai.test.cjs      (SHOT=<folder> also saves pictures)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os'), http = require('node:http');
const { spawn } = require('node:child_process');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const V = '2026-07-28', META = 'io.modelcontextprotocol/';
let n = 0;
/** One request. o.modern = the new protocol; o.head changes headers; o.raw sends that text instead. */
function ask(port, key, method, params, o = {}) {
  const m = { jsonrpc: '2.0', id: ++n, method, params: o.modern ? { ...params, _meta: { [`${META}protocolVersion`]: o.version || V, [`${META}clientCapabilities`]: {}, [`${META}clientInfo`]: { name: 'Demo AI', version: '1' } } } : params };
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}`,
    ...(o.modern ? { 'MCP-Protocol-Version': o.version || V, 'Mcp-Method': method, ...(method === 'tools/call' ? { 'Mcp-Name': params.name } : {}) } : {}), ...o.head };
  for (const k of Object.keys(headers)) if (headers[k] === null) delete headers[k];
  return new Promise((done, fail) => {
    const q = http.request({ host: '127.0.0.1', port, path: '/mcp', agent: false, method: o.http || 'POST', headers }, (r) => { let t = ''; r.on('data', (d) => (t += d)); r.on('end', () => { let j = null; try { j = JSON.parse(t); } catch { /* none */ } done({ status: r.statusCode, j }); }); });
    q.on('error', fail); o.signal?.addEventListener('abort', () => q.destroy()); q.end(o.raw ?? JSON.stringify(m));
  });
}

if (!process.versions.electron) (async () => {
  const { AiServer, wrong } = require('../electron/mcp.cjs'), { hide } = require('../electron/ai.cjs');
  const PORT = 47941, conf = { on: false, personal: false, key: '' }, shown = [], ran = [];
  const input = { type: 'object', properties: { x: { type: 'string', maxLength: 5 } }, required: ['x'] };
  const s = new AiServer({ version: '1', port: PORT, settings: () => conf, save: (p) => Object.assign(conf, p), show: (a) => shown.push(a), changed() {}, tools: [
    { name: 'look', title: 'Look', about: 'Looks.', input, run: ({ x }) => ({ x }) },
    { name: 'mine', title: 'Mine', about: 'Private.', personal: true, input: { type: 'object', properties: {} }, run: () => ({ ok: 1 }) },
    { name: 'act', title: 'Act', about: 'Acts.', input, ask: ({ x }) => ({ to: { id: x, name: x }, lines: [x], run: () => { ran.push(x); return { did: x }; } }) },
    { name: 'sms', title: 'Sms', about: 'Costs.', always: true, input, ask: ({ x }) => ({ lines: [x], run: () => { ran.push(x); return {}; } }) },
  ] });
  await s.set({ on: true }); const key = conf.key;
  assert.match(key, /^dw_[0-9a-f]{48}$/);
  // who may talk to it
  assert.equal((await ask(PORT, 'dw_wrong', 'tools/list')).status, 401);
  assert.equal((await ask(PORT, key, 'tools/list', undefined, { head: { Authorization: null } })).status, 401);
  assert.equal((await ask(PORT, key, 'tools/list', undefined, { head: { Origin: 'https://evil.example' } })).status, 403);
  assert.equal((await ask(PORT, key, 'tools/list', undefined, { head: { Host: `evil.example:${PORT}` } })).status, 403);
  assert.equal((await ask(PORT, key, 'x', undefined, { http: 'GET' })).status, 405);
  assert.equal((await ask(PORT, key, 'x', undefined, { raw: '{' })).j.error.code, -32700);
  assert.equal((await ask(PORT, key, 'x', undefined, { raw: '[]' })).status, 400);
  assert.equal((await ask(PORT, key, 'x', undefined, { raw: '{"jsonrpc":"2.0","method":"notifications/initialized"}' })).status, 202);
  assert.equal((await ask(PORT, key, 'x', undefined, { raw: `"${'a'.repeat(1.1e6)}"` }).catch(() => ({ status: 413 }))).status, 413);
  const lan = Object.values(os.networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal)?.address;
  if (lan) assert.equal(await new Promise((r) => { const c = require('node:net').connect({ port: PORT, host: lan, timeout: 1500 }, () => r('open')); c.on('error', () => r('closed')); c.on('timeout', () => r('closed')); }), 'closed');
  console.log('ok  only programs on this PC with the key');
  // the older protocol
  const init = await ask(PORT, key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'Old app' } });
  assert.equal(init.j.result.protocolVersion, '2025-06-18'); assert.equal(init.j.result.serverInfo.name, 'dropwave'); assert.ok(!('resultType' in init.j.result));
  assert.equal((await ask(PORT, key, 'initialize', { protocolVersion: '1999-01-01' })).j.result.protocolVersion, '2025-11-25');
  assert.deepEqual((await ask(PORT, key, 'ping')).j.result, {});
  let list = await ask(PORT, key, 'tools/list', undefined, { head: { 'MCP-Protocol-Version': '2025-06-18' } });
  assert.deepEqual(list.j.result.tools.map((t) => t.name), ['look', 'act', 'sms']);
  // the new one
  const M = { modern: true }, d = (await ask(PORT, key, 'server/discover', {}, M)).j.result;
  assert.deepEqual(d.supportedVersions, [V]); assert.equal(d.resultType, 'complete'); assert.equal(d.cacheScope, 'private'); assert.equal(d._meta[`${META}serverInfo`].name, 'dropwave');
  list = await ask(PORT, key, 'tools/list', {}, M); assert.equal(list.j.result.ttlMs, 0); assert.equal(list.j.result.tools[1].annotations.readOnlyHint, false);
  let r = await ask(PORT, key, 'tools/list', {}, { modern: true, version: '2031-01-01' }); assert.equal(r.status, 400); assert.equal(r.j.error.code, -32022); assert.deepEqual(r.j.error.data.supported, [V]);
  r = await ask(PORT, key, 'tools/call', { name: 'look', arguments: { x: 'a' } }, { modern: true, head: { 'Mcp-Name': 'act' } }); assert.equal(r.status, 400); assert.equal(r.j.error.code, -32020);
  r = await ask(PORT, key, 'initialize', {}, M); assert.equal(r.status, 404); assert.equal(r.j.error.code, -32601);
  console.log('ok  both protocol ages');
  // tools
  const call = (name, args, o = M) => ask(PORT, key, 'tools/call', { name, arguments: args }, o).then((x) => x.j.result || x.j.error);
  assert.deepEqual((await call('look', { x: 'hi' })).structuredContent, { x: 'hi' });
  for (const a of [{}, { x: 5 }, { x: 'toolong' }, { x: 'a', y: 1 }, []]) assert.equal((await call('look', a)).isError, true);
  assert.equal((await call('mine', {})).code, -32602); await s.set({ personal: true }); assert.equal((await call('mine', {})).isError, false);
  assert.equal(wrong({ type: 'object', properties: {} }, JSON.parse('{"__proto__":1}')), '__proto__ is not known');
  // the question
  const next = async () => { for (let i = 0; i < 40 && !s.ask(); i++) await wait(25); return s.ask(); };
  let p = call('act', { x: 'a' }), q = await next(); assert.deepEqual([q.client, q.lines, 'done' in q], ['Demo AI', ['a'], false]); s.respond(q.id, 'yes please'); assert.equal((await p).isError, true); assert.deepEqual(ran, []);
  p = call('act', { x: 'a' }); q = await next(); s.respond(q.id, true); assert.deepEqual((await p).structuredContent, { did: 'a' });
  p = call('act', { x: 'a' }); q = await next(); s.respond(q.id, 'ten'); await p; await call('act', { x: 'a' }); assert.equal(ran.length, 3); assert.equal(s.ask(), null);
  p = call('act', { x: 'b' }); q = await next(); assert.ok(q, 'another device is asked again'); s.respond(q.id, false); await p;
  p = call('sms', { x: 'a' }); q = await next(); s.respond(q.id, 'ten'); await p; p = call('sms', { x: 'a' }); assert.ok(await next(), 'an SMS is asked every time'); s.respond(s.ask().id, false); await p;
  // full permission: no question, even for an SMS; and back again
  await s.set({ full: true }); const had = ran.length; await call('act', { x: 'z' }); await call('sms', { x: 'z' }); assert.equal(ran.length, had + 2); assert.equal(s.ask(), null);
  await s.set({ full: false }); p = call('act', { x: 'z' }); q = await next(); assert.ok(q, 'asked again once it is off'); s.respond(q.id, false); await p;
  // the AI app gives up: nothing may run after that, even with a yes
  const stop = new AbortController(), before = ran.length; p = call('act', { x: 'c' }, { modern: true, signal: stop.signal }).catch(() => 'gone'); q = await next(); stop.abort(); await p; for (let i = 0; i < 40 && s.ask(); i++) await wait(25); assert.equal(s.ask(), null); s.respond(q.id, true); await wait(50); assert.equal(ran.length, before);
  await s.set({ newKey: true }); assert.equal((await ask(PORT, key, 'tools/list')).status, 401);
  console.log('ok  asks first, and a late or missing yes does nothing');
  for (const t of ['Your OTP is 482913', '123 456 is your WhatsApp code', 'आपका ओटीपी १२३४ है', 'Reset your password: https://a.b/c']) assert.ok(hide(t), t);
  for (const t of ['Bring 2 litre milk', 'Rs 2500 debited', 'Meet at 1830']) assert.ok(!hide(t), t);
  await s.set({ on: false }); await assert.rejects(ask(PORT, conf.key, 'tools/list'));

  // the real app
  const profile = `ai${process.pid}`, dir = path.join(process.env.APPDATA || os.tmpdir(), `dropwave-${profile}`), save = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'dwai-')));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ guideDone: true, newsSeen: require('../package.json').version, deviceName: 'Demo PC', saveDir: save, webEnabled: true, webPin: '123456', notifications: false }));
  const c = spawn(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, DROPWAVE_PROFILE: profile, DROPWAVE_PORT: '47944', DROPWAVE_WEB_PORT: '47943', DROPWAVE_AI_PORT: '47942', DW_SAVE: save } });
  c.on('exit', (code) => { for (const x of [dir, save]) fs.rmSync(x, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(code ?? 1); });
})().catch((e) => { console.error(e); process.exit(1); });
else {
  const { app, BrowserWindow } = require('electron');
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.on('browser-window-created', (_e, w) => { w.show = w.showInactive; w.focus = () => {}; w.on('show', () => w.setPosition(-9000, 60)); });
  app.setName('dropwave'); app.setPath('userData', path.join(app.getPath('appData'), 'dropwave'));
  require('../electron/ghar.cjs').TvFinder.prototype.start = () => {}; // never a real TV at home
  require(path.join(ROOT, 'electron', 'main.cjs'));
  const bad = [], ok = (what, yes, more) => { if (yes) console.log(`ok  ${what}`); else { bad.push(what); console.log(`NO  ${what}`, more ?? ''); } };
  const end = (code) => { setTimeout(() => process.exit(code), 3000); app.exit(code); };
  const AI = 47942, WEB = 'http://127.0.0.1:47943', SAVE = process.env.DW_SAVE;
  app.whenReady().then(async () => {
    let win;
    for (let i = 0; i < 600 && !win; i++) { await wait(200); win = BrowserWindow.getAllWindows().find((w) => /dist.index\.html$/.test(w.webContents.getURL())); }
    const js = (c) => win.webContents.executeJavaScript(c);
    win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Autofill|ERR_/.test(e.message)) { bad.push('page error'); console.log('page error:', e.message.slice(0, 300)); } });
    for (let i = 0; i < 100 && !(await js(`!!document.querySelector('main')`).catch(() => false)); i++) await wait(150);
    const shot = async (name) => { if (!process.env.SHOT) return; await wait(450); try { await win.webContents.capturePage(); await wait(200); fs.writeFileSync(path.join(process.env.SHOT, `${name}.png`), (await win.webContents.capturePage()).toPNG()); } catch (e) { console.log('no picture', name); } };

    // ---- a made-up phone, over DropWave's real phone link ----
    const key = (await (await fetch(`${WEB}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pin":"123456"}' })).json()).key, head = { 'X-DropWave-Key': key }, got = [];
    const tell = (type, data) => fetch(`${WEB}/api/phone`, { method: 'POST', headers: { ...head, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'demo1', type, data }) });
    const FILES = { '': [{ name: 'Download', dir: true, count: 2 }], Download: [{ name: 'trip.txt', size: 9, mtime: 1.8e12 }, { name: 'bill.pdf', size: 5, mtime: 1.8e12 }] };
    const ev = await fetch(`${WEB}/api/events?id=demo1&name=${encodeURIComponent('Demo phone')}&key=${key}`);
    (async () => { const dec = new TextDecoder(); let buf = ''; for await (const b of ev.body) { buf += dec.decode(b, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) {
      const x = buf.slice(0, i); buf = buf.slice(i + 2); const name = x.match(/^event: (.+)$/m)?.[1], d = JSON.parse(x.match(/^data: (.+)$/m)?.[1] || 'null'); if (!name) continue; got.push([name, d]);
      if (name !== 'phone') continue;
      if (d.type === 'files-list') tell('files', { access: 'all', path: d.path, items: FILES[d.path] || FILES[''], ...(FILES[d.path] ? {} : { path: '' }) });
      if (d.type === 'files-get') d.paths.forEach((p, k) => fetch(`${WEB}/api/photo-upload?token=${d.token}&from=demo1&id=${k}&name=${encodeURIComponent(p.split('/').pop())}`, { method: 'POST', headers: head, body: 'demo data' }));
      if (d.type === 'sms-threads') tell('sms-threads', { access: 'all', list: [{ thread: 1, address: '+911111111111', name: 'Asha', snippet: 'Bring milk please', date: 1.8e12 }, { thread: 2, address: 'DM-BANK', name: '', snippet: '482913 is your OTP', date: 1.7e12 }] });
      if (d.type === 'sms-send') tell('sms-sent', { ref: d.ref, ok: true });
    } } })().catch(() => {});
    await wait(300); await tell('status', { battery: 64, charging: false });
    await tell('notifs', { list: [{ key: 'a', app: 'Mail', title: 'Lunch', text: 'At one?' }, { key: 'b', app: 'Bank', title: 'Login', text: 'Code 771204' }] });

    // ---- the page: turn it on ----
    const go = async () => { win.webContents.send('open-view', 'home'); await wait(350); win.webContents.send('open-view', 'ai'); await wait(700); };
    const click = (re, sel = 'button') => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => ${re}.test(b.innerText + ' ' + (b.getAttribute('aria-label') || ''))); b?.click(); return !!b; })()`);
    await js(`window.dropwave.updateSettings({ theme: 'light' })`); await go(); await shot('ai-off');
    ok('off by default: nothing listens', await ask(AI, 'x', 'ping').then(() => false, () => true));
    ok('switch it on', await click(/Let AI apps use/)); for (let i = 0; i < 40 && !(await js('window.dropwave.aiState()')).on; i++) await wait(100);
    const st = await js('window.dropwave.aiState()');
    ok('on, with a key', st.on && /^dw_/.test(st.key), st);
    ok('the key is not in the app’s general state', !(await js('window.dropwave.getState?.().then((s) => JSON.stringify(s))') || '').includes(st.key));
    await wait(300); ok('the page hides the key', !(await js('document.body.innerText')).includes(st.key)); await shot('ai-on');
    const call = (name, args = {}) => ask(AI, st.key, 'tools/call', { name, arguments: args }, { modern: true }).then((r) => r.j.result || r.j.error);
    const yes = async (what, re = /Allow once|एक बार/) => { for (let i = 0; i < 400 && !(await js(`!!document.querySelector('.ai-ask')`)); i++) await wait(50); await wait(750); const seen = await js(`document.querySelector('.ai-ask')?.parentElement.innerText || ''`); if (what) await shot(what);
      // A click in the question's first 0.7 s is ignored on purpose; on a slow PC the first one can land there.
      for (let i = 0; i < 12 && await js(`!!document.querySelector('.ai-ask')`); i++) { await click(re); await wait(300); } return seen; };

    // ---- the tools ----
    let r = (await call('list_devices')).structuredContent; ok('list_devices', r.phones[0]?.name === 'Demo phone' && r.phones[0].battery === 64, r);
    ok('personal tools are not there', (await call('list_notifications')).code === -32602);
    const doc = path.join(SAVE, 'report.txt'); fs.writeFileSync(doc, 'hello');
    let p = call('send_files', { device: 'demo', paths: [doc] }), seen = await yes('ask-files'); r = await p;
    ok('send_files asks with the device and the path', seen.includes('Demo phone') && seen.includes(doc), seen); await wait(300);
    ok('the phone is offered the file', !r.isError && got.some(([, d]) => JSON.stringify(d).includes('report.txt')), r);
    r = await Promise.all([app.getPath('userData'), path.dirname(app.getPath('userData')), path.join(app.getPath('userData'), 'settings.json'), '\\\\server\\x\\a.txt', 'C:\\no\\such.txt', 'a.txt'].map((x) => call('send_files', { device: 'demo', paths: [x] })));
    ok('DropWave’s own data, network and missing paths are refused without a question', r.every((x) => /own data|Not found|full path/.test(x.content[0].text)), r.map((x) => x.content[0].text));
    p = call('send_text', { device: 'Demo phone', text: 'https://example.com' }); await yes(); r = await p; await wait(200); ok('send_text', !r.isError && got.some(([, d]) => JSON.stringify(d).includes('https://example.com')), r);
    p = call('ring_phone'); await wait(500); await js(`document.activeElement.click()`); r = await p; ok('the focused button says no, and nothing rings', r.isError && !got.some(([, d]) => d?.type === 'ring'), r);
    p = call('ring_phone'); await yes(); await p; await wait(200); ok('ring_phone', got.some(([, d]) => d?.type === 'ring' && d.on));
    p = call('add_to_family_list', { list: 'shop', items: ['Milk', 'Bread', 'Eggs', 'Rice'] }); await yes('ask-list'); ok('add_to_family_list', (await p).structuredContent?.added === 4);
    p = call('add_bill_reminder', { name: 'Electricity', due: '2027-01-15', amount: 900 }); await yes(); r = await p; ok('add_bill_reminder', !r.isError, r);
    p = call('announce_at_home', { text: 'Food is ready' }); await yes(); r = await p; ok('announce_at_home', r.structuredContent?.devices_reached >= 1, r); await wait(500); await click(/^Okay/);
    ok('play_on_tv without a TV says so', /No TV/.test((await call('play_on_tv', { path: doc })).content[0].text));
    await click(/Messages, phone files/); await wait(400);
    r = (await call('list_notifications')).structuredContent; ok('notifications, with the code hidden', r?.notifications[0].text === 'At one?' && !JSON.stringify(r).includes('771204'), r);
    r = (await call('list_text_messages')).structuredContent; ok('SMS, with the code hidden', r?.conversations[0].last === 'Bring milk please' && !JSON.stringify(r).includes('482913'), r);
    p = call('send_sms', { number: '+911111111111', text: 'On my way' }); seen = await yes('ask-sms'); r = await p; ok('send_sms asks with the number and text, with no 10-minute choice', seen.includes('+911111111111') && seen.includes('On my way') && !/10 minutes/.test(seen) && !r.isError, [seen, r]);
    r = (await call('list_phone_files', { folder: 'Download' })).structuredContent; ok('list_phone_files', r?.items.length === 2, r);
    ok('a folder that is not there, or outside', (await call('list_phone_files', { folder: 'Nope' })).isError && (await call('list_phone_files', { folder: '../x' })).isError);
    p = call('copy_from_phone', { folder: 'Download', names: ['trip.txt'] }); await yes(); r = await p; for (let i = 0; i < 40 && !fs.existsSync(path.join(SAVE, 'Phone', 'trip.txt')); i++) await wait(100);
    ok('copy_from_phone', fs.existsSync(path.join(SAVE, 'Phone', 'trip.txt')), r); await wait(300);
    r = (await call('list_received_files', { search: 'trip' })).structuredContent; ok('list_received_files', r?.files[0]?.name === 'trip.txt', r);
    r = (await call('list_bills')).structuredContent; ok('list_bills', r?.bills[0]?.due === '2027-01-15', r);
    r = (await call('list_family_lists')).structuredContent; ok('list_family_lists', r?.items.length === 4, r);

    // ---- full permission: a clear yes on the page, then nothing to press ----
    await click(/^\s*Full permission/, '[role=switch]'); await wait(300); ok('the switch alone gives nothing yet', !(await js('window.dropwave.aiState()')).full);
    await js(`[...document.querySelectorAll('.ai-page [role=alert]')].pop().scrollIntoView({ block: 'center' })`); await shot('ai-full-sure'); await click(/Give full permission/); await wait(400); ok('full permission on', (await js('window.dropwave.aiState()')).full); await shot('ai-full');
    got.length = 0; r = await call('ring_phone'); await wait(200); ok('works with no question', !r.isError && got.some(([, d]) => d?.type === 'ring'), r);
    ok('its own data is still refused', (await call('send_files', { device: 'demo', paths: [app.getPath('userData')] })).isError);
    await click(/^\s*Full permission/, '[role=switch]'); await wait(300); ok('off again', !(await js('window.dropwave.aiState()')).full);

    // ---- the starter for Claude Desktop, just as it is pasted there ----
    const b = spawn('cmd', ['/c', st.starter], { env: { ...process.env, DROPWAVE_AI_KEY: st.key, DROPWAVE_AI_URL: st.url }, windowsHide: true }), out = []; let rest = '';
    b.stdout.on('data', (d) => { const l = (rest + d).split('\n'); rest = l.pop(); out.push(...l.filter(Boolean)); }); b.stderr.on('data', (d) => console.log('starter:', String(d).slice(0, 200)));
    for (const m of [{ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'Desk' } } }, { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' }, { id: 3, method: 'tools/call', params: { name: 'list_devices', arguments: {} } }]) b.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...m })}\n`);
    for (let i = 0; i < 150 && out.length < 3; i++) await wait(100);
    const by = (id) => out.map((l) => { try { return JSON.parse(l); } catch { return { junk: l }; } }).find((m) => m.id === id);
    ok('the starter works like in Claude Desktop', out.length === 3 && by(1)?.result.protocolVersion === '2025-11-25' && by(2)?.result.tools.length === 16 && by(3)?.result.structuredContent.phones[0].name === 'Demo phone', out);
    const gone = new Promise((r2) => b.on('exit', () => r2(true))); b.stdin.end(); ok('and ends with it', await Promise.race([gone, wait(8000).then(() => false)]));
    if (process.env.HOLD) { fs.writeFileSync(process.env.HOLD, JSON.stringify(st)); console.log('holding'); for (let i = 0; i < 400 && fs.existsSync(process.env.HOLD); i++) { if (await js(`!!document.querySelector('.ai-ask')`)) { console.log('ASKED:', (await yes('ask-real')).replace(/\n+/g, ' | ')); } await wait(300); } }

    // ---- the page in the dark and in Hindi ----
    await js(`document.querySelector('.ai-page').scrollTo(0, 99999)`); await shot('ai-log');
    await js(`window.dropwave.updateSettings({ theme: 'dark' })`); await go(); await shot('ai-dark');
    await js(`window.dropwave.updateSettings({ language: 'hi', theme: 'light' })`); await wait(500); await go();
    const left = (sel) => js(`(() => { const out = [], keep = /MCP: Open User Configuration|Wi-Fi|DropWave|Claude( Code| Desktop)?|Cursor|VS Code|TV|PC|AI|SMS|OTP|MCP|HTTP|Streamable|Settings|Developer|Edit Config|Enter|Ctrl\\+Shift\\+P|MCP: Open User Configuration|Start|mcpServers|servers|dropwave|Downloads/g;
      const r = document.querySelector('${sel}'), w = document.createTreeWalker(r, 4); while (w.nextNode()) if (!w.currentNode.parentElement.closest('[data-no-translate],script,style')) out.push(w.currentNode.data);
      r.querySelectorAll('[title],[aria-label]').forEach((e) => ['title', 'aria-label'].forEach((a) => out.push(e.getAttribute(a) || ''))); return out.filter((t) => /[A-Za-z]{2,}/.test(t.replace(keep, ''))); })()`);
    let l = []; for (const t of ['Claude Code', 'Claude Desktop', 'Cursor', 'VS Code', 'कोई और']) { await click(new RegExp(t), '[role=tab]'); await wait(150); l.push(...await left('.ai-page')); }
    await click(/पूरी इजाज़त/, '[role=switch]'); await wait(200); l.push(...await left('.ai-page')); await click(/पूछते रहें/);
    ok('Hindi: no English left on the page', !l.length, l); await shot('ai-hindi');
    p = call('add_to_family_list', { list: 'shop', items: ['a', 'b', 'c', 'd'] }); for (let i = 0; i < 40 && !(await js(`!!document.querySelector('.ai-ask')`)); i++) await wait(50); await wait(300);
    l = await js(`(() => { const w = document.createTreeWalker(document.querySelector('.ai-ask').parentElement, 4), o = []; while (w.nextNode()) if (!w.currentNode.parentElement.closest('[data-no-translate]') && /[A-Za-z]{2,}/.test(w.currentNode.data)) o.push(w.currentNode.data); return o; })()`);
    ok('Hindi: no English left in the question', !l.length, l); await yes('ask-hindi'); await p;
    await js(`window.dropwave.aiSet({ on: false })`); ok('off again: nothing listens', await ask(AI, st.key, 'ping').then(() => false, () => true));
    console.log(bad.length ? `\n${bad.length} FAILED` : '\nAll AI apps tests passed'); end(bad.length ? 1 : 0);
  }).catch((e) => { console.error(e); end(1); });
}
