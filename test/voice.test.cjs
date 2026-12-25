// "Talk to DropWave": what the phrases mean, and in the real app with a made-up phone: sentences spoken by Windows'
// voices come in through made-up microphones and go the whole way: cut into utterances, heard by the real listener,
// done, and answered in the real natural voice. No real microphone is opened and nothing sounds. Needs a build, and the
// listener and voice (DW_MODELS=<folder with asr and tts>, or the ones DropWave has fetched on this PC).
//   node test/voice.test.cjs      (SHOT=<folder> also saves pictures; 1, 2, 3 or 4 after it runs only that quarter)
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const { spawn, spawnSync } = require('node:child_process'), { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const ROOT = path.join(__dirname, '..'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
const PART = process.argv.find((x) => /^[1-4]$/.test(x)) || process.env.DW_PART || '', SPOKEN = { ring: 'drop wave, phone ki ghanti bajao', quiet: 'drop wave, ghanti band karo', battery: 'drop wave, mere phone ki battery kitni hai', add: 'drop wave, add milk and bread to the shopping list', read: 'drop wave, what is on the shopping list',
  tell: 'drop wave, tell everyone food is ready', download: 'drop wave, send the last download to my phone', pause: 'drop wave, gaana roko', ask: 'drop wave, how is the weather in Delhi today', own: 'drop wave, yaar mera phone nahi mil raha', odd: 'drop wave, make this party a little less noisy', wake: 'drop wave', bare: 'find my phone',
  talk1: 'khaana taiyaar hai kya, bahut bhookh lagi hai', talk2: 'did you find your phone or is it still lost', talk3: 'we should drop by later and wave at them' };

if (!process.versions.electron) {
  const V = require('../electron/say.cjs'), { aloud } = require('../electron/voice.cjs'), { PACKS } = require('../electron/voice-pack.cjs'), is = (t, id, more) => { const u = V.understand(t); assert.equal(u?.id, id, t); if (more) assert.deepEqual(u.items.map((x) => x.near[0].w), more); };
  assert.equal(V.ITEMS.length, 48); assert.ok(V.ITEMS.every((x) => x.length === 3 && x.every(Boolean)));
  is('dropwave', ''); is('hey drop wave mera phone dhoondo', 'ring'); is('dropwave shopping list mein chai patti aur doodh jod do', 'add', ['chai patti', 'doodh']); is('dropwave list mein daal daal do', 'add', ['daal']);
  is('dropwave sabko batao ki khaana taiyaar hai', 'tell'); assert.equal(V.understand('find my phone'), null); assert.equal(V.understand('find my phone', true).id, 'ring'); assert.equal(V.understand('hello there'), null); assert.equal(V.understand('drop wave is a very good app'), null);
  is('Dropway, mera phone kahaan hai?', 'ring'); is('Draw wave, how much battery is left?', 'battery'); is('drop wave how is the weather in delhi', 'other');
  assert.equal(aloud('64% और 1,250 रुपये', true), 'चौंसठ प्रतिशत और एक हज़ार दो सौ पचास रुपये');
  // every sentence the page shows is one it knows
  for (const c of V.COMMANDS.filter((x) => x.show)) { is(`drop wave ${c.show[0]}`, c.id); is(`drop wave ${c.show[2]}`, c.id); }
  // in one's own words, and what must not be mistaken for a command
  const own = { ring: 'yaar mera phone nahi mil raha|phone ko zara ring karo|phone kahan rakha hai mera|can you find my phone please', quiet: 'phone mil gaya mujhe|bas ab ghanti band kar do', battery: 'mere phone ki battery kit niket|phone kitna charge hai|is my phone charged', pause: 'music rok do|turn off the music', play: 'koi gaana chala do', next: 'ye gaana badal do', read: 'list mein kya kya likha hai', bills: 'koi bill baaki hai kya', download: 'nayi download phone me bhej do', tell: 'sabko bol do khana ready hai', other: 'mausam kaisa hai aaj|bharat ka pradhan mantri kaun hai|papa ko phone lagao|mera phone kaunse model ka hai' };
  for (const [id, l] of Object.entries(own)) for (const t of l.split('|')) is(`drop wave ${t}`, id);
  is('drop wave mujhe chawal lana hai', 'add', ['chawal']);
  const { parse } = require('../electron/brain.cjs'); assert.deepEqual(parse('{"do":[{"id":"rm"},{"id":"tell","arg":"x"},{"id":"ring"}]}').do.map((x) => x.id), ['ring']); assert.equal(parse('no'), null);
  console.log('ok  what the phrases mean');
  const models = process.env.DW_MODELS || path.join(process.env.APPDATA || '', 'dropwave', 'voice');
  if (!fs.existsSync(path.join(models, 'asr', 'ready')) || !fs.existsSync(path.join(models, 'tts', 'ready'))) { console.log('SKIPPED: the listener and the voice are not on this PC (see the top of this file)'); process.exit(0); }
  const save = fs.mkdtempSync(path.join(os.tmpdir(), 'dwvoice-')), wavs = path.join(save, 'wav'); fs.mkdirSync(wavs); fs.mkdirSync(path.join(save, 'dl')); fs.writeFileSync(path.join(save, 'dl', 'old.txt'), 'a'); fs.utimesSync(path.join(save, 'dl', 'old.txt'), 1e9, 1e9);
  const ps = `$v=New-Object -ComObject SAPI.SpVoice; try{$c=New-Object -ComObject SAPI.SpObjectTokenCategory;$c.SetId('HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Speech_OneCore\\Voices',$false);$l=$c.EnumerateTokens('Language=4009','');if($l.Count){$v.Voice=$l.Item(0)}}catch{}
${Object.entries(SPOKEN).map(([k, t]) => `$s=New-Object -ComObject SAPI.SpFileStream;$s.Format.Type=18;$s.Open('${path.join(wavs, `${k}.wav`)}',3,$false);$v.AudioOutputStream=$s;[void]$v.Speak('${t}. ');$s.Close()`).join('\n')}`;
  fs.writeFileSync(path.join(save, 'say.ps1'), ps); spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(save, 'say.ps1')], { stdio: 'inherit' });
  const profile = `voice${process.pid}`, dir = path.join(process.env.APPDATA || os.tmpdir(), `dropwave-${profile}`);
  fs.mkdirSync(dir, { recursive: true });
  for (const k of ['asr', 'tts']) { fs.mkdirSync(path.join(dir, 'voice', k), { recursive: true }); for (const f of fs.readdirSync(path.join(models, k))) { const to = path.join(dir, 'voice', k, f); try { fs.linkSync(path.join(models, k, f), to); } catch { fs.copyFileSync(path.join(models, k, f), to); } } }
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ guideDone: true, newsSeen: require('../package.json').version, deviceName: 'Demo PC', saveDir: save, webEnabled: true, webPin: '123456', notifications: false }));
  const c = spawn(require('electron'), [__filename], { stdio: 'inherit', env: { ...process.env, DROPWAVE_PROFILE: profile, DW_PART: PART, DROPWAVE_PORT: `479${PART || 0}4`, DROPWAVE_WEB_PORT: `479${PART || 0}3`, DROPWAVE_AI_PORT: `479${PART || 0}2`, DW_SAVE: save } });
  c.on('exit', (code) => { for (const x of [dir, save]) fs.rmSync(x, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); process.exit(code ?? 1); });
} else {
  const { app, BrowserWindow } = require('electron');
  const bad = [], SAVE = process.env.DW_SAVE, WEB = `http://127.0.0.1:479${PART || 0}3`, said = [], claudeArgs = [];
  let noTools = false, look = false, forks = 0; const texts = [], ears = [], asked = [];
  const V = require('../electron/voice.cjs'), real = V.setupVoice;
  V.setupVoice = (o) => real({ ...o, downloads: () => path.join(SAVE, 'dl'), claude: () => 'claude.exe',
    worker: () => { forks++; const p = o.worker(); p.on('message', (m) => { if (m.t === 'heard') { texts.push(m.text); if (process.env.HEARD) console.log('    heard:', m.text, `${m.ms} ms`); } }); return p; },
    ear: (m) => { ears.push(m); if (m.beep) said.push('beep'); if (m.play) said.push(m.play.pcm.length / m.play.rate); o.ear(m); },
    exec: (_exe, args) => {
      claudeArgs.push(args); const c = new EventEmitter(), live = args.includes('--input-format'), out = (...m) => { for (const x of m) c.stdout.emit('data', `${JSON.stringify(x)}\n`); }; c.kill = () => {}; c.stdout = new EventEmitter(); c.stdout.setEncoding = () => {};
      c.stdin = Object.assign(new EventEmitter(), {
        write: (t) => { const q = JSON.parse(t).message.content; asked.push(q); const a = /weather/i.test(q) ? { do: [], say: 'Aaj ka mausam main nahi dekh sakta.', dev: 'आज का मौसम मैं नहीं देख सकता।', lang: 'hi', look } : { do: [{ id: 'pause' }, { id: 'format_disk' }], say: 'I did it all', lang: 'en' }; setTimeout(() => out({ type: 'system', subtype: 'init' }, { type: 'assistant', message: { content: [{ type: 'text', text: `\`\`\`json\n${JSON.stringify(a)}\n\`\`\`` }] } }), 400); setTimeout(() => out({ type: 'result', result: 'x' }), 900); },
        end: (t) => { if (live) return; asked.push(t); setTimeout(() => { out({ type: 'system', subtype: 'init', tools: noTools ? [] : ['mcp__dropwave__list_devices'] }, { type: 'result', result: 'फ़ोन में 64% चार्ज है।\nPhone mein 64% charge hai.' }); c.emit('exit', 0); }, 600); } }); return c; } });
  // Made-up microphones, so a real one can never be opened.
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  const MICS = `(() => { const c = new AudioContext({ sampleRate: 16000 }), d = c.createMediaStreamDestination(), n = c.createBuffer(1, 16000, 16000), x = n.getChannelData(0); for (let i = 0; i < x.length; i++) x[i] = (Math.random() - .5) * .004; const s = c.createBufferSource(); s.buffer = n; s.loop = true; s.connect(d); s.start();
    const m = navigator.mediaDevices; m.enumerateDevices = async () => [['b', 'Headset (Demo Buds) (Bluetooth)'], ['c', 'CABLE Output (VB-Audio)'], ['a', 'Microphone Array (Demo)']].map(([deviceId, label]) => ({ kind: 'audioinput', deviceId, label })); m.getUserMedia = async (o) => { window.asked = o.audio.deviceId.exact; return d.stream.clone(); };
    let y = 0; const fb = c.createBuffer(1, 48000, 16000), fx = fb.getChannelData(0); for (let i = 0; i < fx.length; i++) fx[i] = (y = y * .95 + (Math.random() - .5) * .035); window.fan = (on) => { if (on) { window.fs = c.createBufferSource(); window.fs.buffer = fb; window.fs.loop = true; const g = c.createGain(); g.gain.value = on; window.fs.connect(g); g.connect(d); window.fs.start(); } else window.fs.stop(); };
    window.talk = async (b64) => { const b = await c.decodeAudioData(Uint8Array.from(atob(b64), (q) => q.charCodeAt(0)).buffer), p = c.createBufferSource(), g = c.createGain(); g.gain.value = .35; p.buffer = b; p.connect(g); g.connect(d); await new Promise((r) => { p.onended = r; p.start(); }); }; m.dispatchEvent(new Event('devicechange')); })(); 0`;
  app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
  app.on('browser-window-created', (_e, w) => { w.show = w.showInactive; w.focus = () => {}; w.on('show', () => w.setPosition(-9000, 60)); w.webContents.on('dom-ready', () => { if (/orb\.html$/.test(w.webContents.getURL())) { w.webContents.setAudioMuted(true); w.webContents.executeJavaScript(MICS).catch((e) => console.log('mics', e.message)); } }); w.webContents.on('console-message', (e) => { if (e.level === 'error' && /orb/.test(e.sourceId || '')) { bad.push('orb error'); console.log('orb error:', e.message); } }); });
  app.setName('dropwave'); app.setPath('userData', path.join(app.getPath('appData'), 'dropwave'));
  require('../electron/ghar.cjs').TvFinder.prototype.start = () => {}; // never a real TV at home
  require(path.join(ROOT, 'electron', 'main.cjs'));
  const ok = (what, yes, more) => { if (yes) console.log(`ok  ${what}`); else { bad.push(what); console.log(`NO  ${what}`, more ?? ''); } };
  const end = (code) => { setTimeout(() => process.exit(code), 3000); app.exit(code); };
  app.whenReady().then(async () => {
    let win; for (let i = 0; i < 900 && !win; i++) { await wait(200); win = BrowserWindow.getAllWindows().find((w) => /dist.index\.html$/.test(w.webContents.getURL())); }
    const js = (c) => win.webContents.executeJavaScript(c);
    win.webContents.on('console-message', (e) => { if (e.level === 'error' && !/Autofill|ERR_/.test(e.message)) { bad.push('page error'); console.log('page error:', e.message.slice(0, 300)); } });
    for (let i = 0; i < 100 && !(await js(`!!document.querySelector('main')`).catch(() => false)); i++) await wait(150);
    const shot = async (n) => { if (!process.env.SHOT) return; try { await wait(450); await win.webContents.capturePage(); await wait(200); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await win.webContents.capturePage()).toPNG()); } catch { console.log('no picture', n); } };
    // the made-up phone
    const key = (await (await fetch(`${WEB}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"pin":"123456"}' })).json()).key, got = [];
    const tell = (type, data) => fetch(`${WEB}/api/phone`, { method: 'POST', headers: { 'X-DropWave-Key': key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: 'demo1', type, data }) });
    const ev = await fetch(`${WEB}/api/events?id=demo1&name=${encodeURIComponent('Demo phone')}&key=${key}`);
    (async () => { const dec = new TextDecoder(); let buf = ''; for await (const b of ev.body) { buf += dec.decode(b, { stream: true }); let i; while ((i = buf.indexOf('\n\n')) >= 0) { got.push(buf.slice(0, i)); buf = buf.slice(i + 2); } } })().catch(() => {});
    await wait(300); await tell('status', { battery: 64, charging: true }); await tell('media', { title: 'Song', artist: 'A', playing: true });

    const state = () => js('window.dropwave.voiceState()'), go = async () => { win.webContents.send('open-view', 'home'); await wait(350); win.webContents.send('open-view', 'voice'); await wait(700); };
    const click = (re, sel = 'button') => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((b) => ${re}.test(b.innerText + ' ' + (b.getAttribute('aria-label') || ''))); b?.click(); return !!b; })()`);
    await js(`window.dropwave.updateSettings({ theme: 'light' })`); await go(); await shot('voice-off');
    ok('off by default, and nothing runs', !(await state()).on && !forks);
    for (let i = 0; i < 50 && !(await click(/Listen for DropWave/, '[role=switch]')); i++) await wait(150); const t0 = Date.now(); for (let i = 0; i < 600 && (await state()).status !== 'listening'; i++) await wait(100); console.log(`    ready in ${Date.now() - t0} ms`);
    ok('listening', (await state()).status === 'listening', await state()); ok('a sign that it listens', await js(`!!document.querySelector('.voice-pill')`)); await wait(1500);
    // the floating button
    const orb = () => BrowserWindow.getAllWindows().find((w) => /orb\.html$/.test(w.webContents.getURL())), ojs = (c) => orb().webContents.executeJavaScript(c);
    const oshot = async (n) => { if (!process.env.SHOT) return; try { await ojs(`document.body.style.background = document.getElementById('all').classList.contains('dark') ? '#1b2030' : '#dfe6ee'; 0`); await orb().webContents.capturePage(); await wait(120); fs.writeFileSync(path.join(process.env.SHOT, `${n}.png`), (await orb().webContents.capturePage()).toPNG()); } catch { console.log('no picture', n); } };
    const press = async () => { const [w, h] = orb().getSize(); for (const type of ['mouseDown', 'mouseUp']) orb().webContents.sendInputEvent({ type, x: w - 48, y: h / 2, button: 'left', clickCount: 1 }); await wait(250); };
    for (let i = 0; i < 100 && !(orb()?.isVisible()); i++) await wait(200); await wait(500); ok('takes the PC’s own microphone, not the earbuds', (await state()).micNow === 'Microphone Array (Demo)' && await ojs('window.asked') === 'a', await state()); ok('the floating button is there, and cannot take the focus', !!orb() && !orb().isFocusable()); await oshot('orb-idle');
    said.length = 0; await press(); for (let i = 0; i < 30 && !said.length; i++) await wait(100); ok('pressed: it listens', (await state()).status === 'armed' && said.join() === 'beep' && /Say what you want/.test(await ojs(`document.getElementById('card').innerText`)), await state());
    for (const v of [40, 60, 50]) { orb().webContents.send('orb:level', v); await wait(90); } await oshot('orb-armed');
    await press(); ok('pressed again: it stops', (await state()).status === 'listening');
    /** Plays one file to it and waits until it is quiet again. */
    const hear = async (k, ms = 15000) => {
      said.length = got.length = texts.length = 0; const was = (await state()).log[0]?.id;
      await ojs(`window.talk('${fs.readFileSync(path.join(SAVE, 'wav', `${k}.wav`)).toString('base64')}')`);
      for (let t = 0; t < 5000 && !texts.length; t += 50) await wait(50); await wait(150);
      for (let t = 0; t < ms && !['listening', 'armed', 'ready'].includes((await state()).status); t += 100) await wait(100); await wait(350);
      const l = (await state()).log[0]; return l && l.id !== was ? l.reply : said.includes('beep') ? 'beep' : '';
    };
    let r;
    const part = (n) => !PART || PART === n;
    if (part('1')) {
    r = await hear('ring'); await oshot('orb-answer'); ok('the button shows the answer', /baja di/.test(await ojs(`document.getElementById('card').innerText`))); ok('phone ki ghanti bajao', got.some((x) => /"type":"ring","on":true/.test(x)) && /baja di/.test(r), r); ok('answered in the natural voice', said.some((x) => x > 0.8 && x < 8), said);
    r = await hear('own'); ok('in one’s own words: mera phone nahi mil raha', got.some((x) => /"type":"ring","on":true/.test(x)), r); r = await hear('quiet'); ok('ghanti band karo', got.some((x) => /"type":"ring","on":false/.test(x)), r);
    r = await hear('battery'); ok('battery, in Hindi', r === 'Demo phone mein 64% hai, aur charge ho raha hai.', r);
    r = await hear('add'); ok('adds to the list, in English', r === 'Added milk and bread to the list.', r); r = await hear('read'); ok('reads the list', /milk/i.test(r) && /bread/i.test(r), r);
    }
    if (part('2')) {
    r = await hear('tell'); ok('tells everyone', got.some((x) => /ghar-announce/.test(x)) && r === 'Told everyone.', r); await click(/^Okay/); await wait(300);
    r = await hear('pause'); ok('pauses the music', got.some((x) => /"type":"media","action":"pause"/.test(x)), r);
    fs.writeFileSync(path.join(SAVE, 'dl', 'My_ticket.pdf'), 'x'); fs.writeFileSync(path.join(SAVE, 'dl', 'half.crdownload'), 'x');
    r = await hear('download'); ok('sends the newest finished download', got.some((x) => x.includes('My_ticket.pdf')) && r === 'Sending My ticket.', r);
    texts.length = 0; await ojs('window.fan(1)'); await wait(5000); ok('a loud fan is not somebody talking', !texts.length && !(await state()).voiceNow, texts); await ojs('window.fan(0)'); await ojs('window.fan(.45)'); await wait(600); /* over the loud one it misses about one in five: measured apart, not here */ r = await hear('battery'); ok('and it hears you over an ordinary fan', /64%/.test(r), [r, texts]); await ojs('window.fan(0)');
    for (const k of ['talk1', 'talk2', 'talk3', 'bare']) { r = await hear(k); ok(`other talk does nothing: ${SPOKEN[k]}`, !r && !got.some((x) => /event: phone/.test(x)), r); }
    }
    if (part('3')) {
    r = await hear('wake'); ok('“DropWave” alone: a sound, and it waits', r === 'beep' && (await state()).status === 'armed', r); await shot('voice-armed');
    r = await hear('bare'); ok('then the command without the word', got.some((x) => /"type":"ring","on":true/.test(x)), r);
    r = await hear('ask'); ok('Claude is off until switched on', /don’t know/.test(r), r);
    await js('window.dropwave.voiceSet({ ask: true })'); r = await hear('ask'); ok('Claude answers what is no command', r === 'Aaj ka mausam main nahi dekh sakta.' && said.length === 1, [r, said]); ok('Claude gets the words and no tools', claudeArgs.length === 1 && claudeArgs[0][claudeArgs[0].indexOf('--tools') + 1] === '' && !claudeArgs[0].includes('--mcp-config') && /weather/i.test(asked[0]), [claudeArgs, asked]);
    r = await hear('odd'); ok('Claude works out an odd request, and only known commands are done', r === 'Paused.' && got.some((x) => /"action":"pause"/.test(x)), r);
    look = true; r = await hear('ask'); ok('looking things up needs AI apps', /AI apps/.test(r), r); await js('window.dropwave.aiSet({ on: true })'); claudeArgs.length = asked.length = 0; r = await hear('ask');
    ok('asks Claude and reads the answer', r === 'Phone mein 64% charge hai.' && said.length === 1, [r, said]); ok('Claude gets DropWave’s tools and nothing else', claudeArgs[0]?.join(' ').includes('--tools  --setting-sources') && claudeArgs[0].includes('mcp__dropwave') && !claudeArgs[0].join(' ').includes('dw_') && /weather/i.test(asked[1]), claudeArgs);
    noTools = true; r = await hear('ask'); ok('no DropWave tools: it does not read out a made-up answer', !/64/.test(r) && r, r);
    await wait(500); ok('its key is not left behind', !fs.readdirSync(app.getPath('userData')).includes('voice-claude.json'));
    }
    if (part('4')) {
    await js('window.dropwave.voiceSet({ ask: true })'); await hear('pause'); await go(); await shot('voice-on'); await js(`document.querySelector('.voice-page').scrollTo(0, 9999)`); await shot('voice-log');
    await js(`window.dropwave.updateSettings({ theme: 'dark' })`); await go(); await shot('voice-dark');
    await js(`window.dropwave.updateSettings({ language: 'hi', theme: 'light' })`); await wait(500); await go(); await shot('voice-hindi');
    const l = await js(`(() => { const out = [], keep = /DropWave|Claude( Code)?|Windows|Microsoft|English \\(United States\\)|PC|AI/g, w = document.createTreeWalker(document.querySelector('.voice-page'), 4); while (w.nextNode()) if (!w.currentNode.parentElement.closest('[data-no-translate]')) out.push(w.currentNode.data); document.querySelectorAll('.voice-page [aria-label], .voice-pill').forEach((e) => out.push(e.getAttribute('aria-label') || '', e.title || '')); return out.filter((t) => /[A-Za-z]{2,}/.test(t.replace(keep, ''))); })()`);
    ok('Hindi: no English left', !l.length, l);
    said.length = 0; await press(); await oshot('orb-hindi'); ok('the button speaks Hindi too', /[\u0900-\u097f]/.test(await ojs(`document.getElementById('card').innerText`)) && !/Say|Listening/.test(await ojs(`document.getElementById('card').innerText`))); await press();
    await js(`window.dropwave.updateSettings({ theme: 'dark' })`); await wait(300); await press(); await oshot('orb-dark'); await press();
    await js('window.dropwave.voiceSet({ orb: false })'); await wait(300); ok('the button can be hidden, and it still listens', !orb().isVisible() && (await state()).status === 'listening'); r = await hear('pause'); ok('heard with the button hidden', /Rok/.test(r), r);
    await js('window.dropwave.voiceSet({ wake: false })'); await wait(400); ok('only when pressed: the microphone is off', (await state()).status === 'ready' && ears.at(-1).on === false && orb().isVisible(), await state()); r = await press().then(() => wait(900)).then(() => hear('bare')); ok('pressed, then said', /ringing/.test(r), r); await go(); await shot('voice-press'); await js('window.dropwave.voiceSet({ wake: true })');
    await js(`window.dropwave.voiceSet({ mic: 'Headset (Demo Buds) (Bluetooth)' })`); await wait(900); ok('another microphone can be chosen', (await state()).micNow.startsWith('Headset') && await ojs('window.asked') === 'b'); await js(`window.dropwave.voiceSet({ mic: '' })`); await js('window.dropwave.voiceSet({ orb: true })'); for (let i = 0; i < 75 && !orb().isVisible(); i++) await wait(200); ok('and shown again', orb().isVisible());
    await js('window.dropwave.voiceSet({ on: false })'); await wait(300); ok('off again: no button either', !orb()); ok('off again', (await state()).status === 'off' && !(await js(`!!document.querySelector('.voice-pill')`)));
    }
    if (part('4')) {
    await js(`window.dropwave.updateSettings({ language: 'en', theme: 'light' })`); await js('window.dropwave.voiceSet({ on: true })'); for (let i = 0; i < 250 && (await state()).status !== 'listening'; i++) await wait(100); await js('window.dropwave.voiceSet({ showAll: true })'); await hear('talk2'); await hear('pause'); await go(); await js(`document.querySelector('.voice-page').scrollTo(0, 9999)`); await shot('voice-all');
    ok('“Show all it hears” shows what was not for it too', (await state()).all.some((x) => !x.mine) && (await state()).all.some((x) => x.mine)); ok('this PC was measured', (await state()).fit.ms > 0, (await state()).fit);
    await click(/Remove the module/); await wait(300); await click(/Press again/); for (let i = 0; i < 60 && (await state()).pack.asr; i++) await wait(200); await wait(400); ok('the module can be removed: nothing runs, no files left', !(await state()).pack.asr && !(await state()).on && !orb() && !fs.existsSync(path.join(app.getPath('userData'), 'voice', 'asr'))); await go(); await shot('voice-module'); ok('and the page offers it as an extra', await js(`/extra module/.test(document.querySelector('.voice-page').innerText) && !/Floating button/.test(document.querySelector('.voice-page').innerText)`));
    }
    console.log(bad.length ? `\n${bad.length} FAILED` : '\nAll voice tests passed'); end(bad.length ? 1 : 0);
  }).catch((e) => { console.error(e); end(1); });
}
