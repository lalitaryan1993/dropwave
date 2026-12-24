// What an AI app on this PC may do with DropWave (the tools behind mcp.cjs). Reading the names of devices and
// received files is always there; the phone's messages, files and the family's lists only with the "personal"
// switch on. Everything that sends, copies or changes something is asked on the PC first, with its real content, unless the user gave "full permission".
// Left out on purpose: remote control, one-time codes, the phone's lock, settings, and deleting anything.
const fs = require('node:fs'), path = require('node:path');
const { AiServer } = require('./mcp.cjs');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const obj = (properties = {}, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const text = (description, maxLength = 200) => ({ type: 'string', description, minLength: 1, maxLength });
const LIMIT = { type: 'integer', description: 'How many to return (default 30)', minimum: 1, maximum: 200 };
const PHONE = text('Name or id of a phone from list_devices. Leave out when only one phone is connected.');
const when = (t) => (t ? new Date(t).toISOString() : null);

// A message that may hold a one-time code, a PIN or a sign-in link is hidden whole: guessing which part is safe is not worth it.
const SECRET = /code|otp|\bpin\b|passw|passcode|verif|one[- ]?time|log[- ]?in|sign[- ]?in|2fa|authenticat|codice|c[oó]digo|कोड|ओटीपी|पासवर्ड|पिन|सत्यापन|验证码|認証|код/i;
const HIDDEN = '[Hidden by DropWave: may contain a one-time code or sign-in link]';
function hide(...parts) {
  const all = parts.map((p) => String(p || '')).join(' ');
  return SECRET.test(all) && (/\p{Nd}[\p{Nd}\s-]{2,}\p{Nd}|[A-Z0-9]{3,4}-[A-Z0-9]{3,4}/u.test(all) || /https?:|www\./i.test(all));
}

function setupAi({ version, port, settings, saveSettings, push, attention, peers, sendFiles, sendText, phones, tvs, playOnTv, received, bills, family, dataDir }) {
  const conf = () => ({ on: false, personal: false, full: false, key: '', ...(settings().ai || {}) });

  // ---------- finding what the AI means ----------
  function pick(list, name, what) {
    if (!list.length) throw new Error(`No ${what} is connected to DropWave right now.`);
    if (!name) { if (list.length === 1) return list[0]; throw new Error(`Which ${what}? ${list.map((x) => x.name).join(', ')}`); }
    const n = name.trim().toLowerCase();
    let hit = list.filter((x) => x.id === name.trim());
    if (!hit.length) hit = list.filter((x) => x.name.toLowerCase() === n);
    if (!hit.length) hit = list.filter((x) => x.name.toLowerCase().includes(n));
    if (hit.length === 1) return hit[0];
    throw new Error(hit.length ? `More than one matches “${name}”. Use the id from list_devices.` : `No ${what} called “${name}”. Connected: ${list.map((x) => x.name).join(', ')}`);
  }
  const phone = (name) => pick(phones().list(), name, 'phone');
  const device = (name) => pick(peers().filter((p) => !p.outdated), name || '', 'device');
  const tv = (name) => pick(tvs().list().map((t) => ({ ...t, id: `tv-${t.host}` })), name, 'TV');

  /** A file or folder on this PC, as the user would see it. Network paths and DropWave's own data stay out. */
  function local(p) {
    if (!path.isAbsolute(p) || /^[\\/]{2}/.test(p) || !/^[a-z]:[\\/]/i.test(p)) throw new Error(`Give the full path on this PC, like C:\\Users\\…: ${p}`);
    let real, st; try { real = fs.realpathSync.native(p); st = fs.statSync(real); } catch { throw new Error(`Not found: ${p}`); }
    if (/^[\\/]{2}/.test(real)) throw new Error('Files on another computer can’t be sent from here.');
    // Windows may keep a Store app's data somewhere else than its path says, so both names of both are compared.
    const low = (x) => `${path.resolve(x).toLowerCase().replace(/\\$/, '')}${path.sep}`, names = (x) => { try { return [low(x), low(fs.realpathSync.native(x))]; } catch { return [low(x)]; } };
    if (names(p).some((r) => names(dataDir).some((own) => r.startsWith(own) || own.startsWith(r)))) throw new Error('DropWave’s own data can’t be sent.');
    return { path: real, dir: st.isDirectory(), size: st.size };
  }
  const inFolder = (f) => { const v = String(f || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, ''); if (v.split('/').includes('..')) throw new Error('That folder is not allowed'); return v; };

  /** Asks the phone and waits until its answer is in. */
  async function answered(start, look) {
    start();
    for (let i = 0; i < 160; i++) { const s = look(); if (s && !s.loading) { if (s.error) throw new Error(s.error); return s; } await wait(150); }
    throw new Error('The phone did not answer.');
  }
  async function folder(p, rel) {
    const f = await answered(() => phones().filesList(p.id, rel, false), () => phones().files(p.id));
    if (f.access === 'none') throw new Error('The phone has not allowed access to its files yet. The user can allow it on DropWave’s Phone files page.');
    if ((f.path || '') !== rel) throw new Error(`No such folder on the phone: ${rel}`);
    return f;
  }

  const tools = [
    { name: 'list_devices', title: 'See connected devices', about: 'Phones, TVs and other PCs connected to DropWave on this PC now, with battery for phones.', input: obj(), run: () => {
      const ph = phones().list(), ids = new Set(ph.map((p) => p.id));
      return {
        phones: ph.map((p) => ({ id: p.id, name: p.name, battery: p.status?.battery ?? null, charging: !!p.status?.charging, ringing: !!p.ringing })),
        tvs: tvs().list().map((t) => ({ id: `tv-${t.host}`, name: t.name })),
        others: peers().filter((p) => !ids.has(p.id) && !p.outdated).map((p) => ({ id: p.id, name: p.name, kind: p.web ? (p.kind || 'browser') : 'pc' })),
      };
    } },
    { name: 'list_received_files', title: 'See received files', about: 'Files DropWave has received on this PC, newest first, with their full paths so you can open them.',
      input: obj({ search: text('Only names containing this'), limit: LIMIT }), run: ({ search, limit = 30 }) => {
        const s = (search || '').toLowerCase(), all = received().filter((f) => f.name.toLowerCase().includes(s));
        return { total: all.length, files: all.slice(0, limit).map((f) => ({ name: f.name, path: f.path, bytes: f.size, received: when(f.at) })) };
      } },
    { name: 'send_files', title: 'Send files', about: 'Send files or folders from this PC to one connected phone or PC.',
      input: obj({ device: text('Name or id from list_devices'), paths: { type: 'array', items: text('Full path on this PC', 1000), minItems: 1, maxItems: 50, description: 'Full paths of files or folders' } }, ['device', 'paths']),
      ask: ({ device: d, paths }) => { const to = device(d), files = paths.map(local);
        return { to, lines: files.map((f) => (f.dir ? `${f.path}\\ (whole folder)` : f.path)), run: async () => { await sendFiles(to, files.map((f) => f.path)); return { sent_to: to.name, items: files.length, note: 'Sending has started. The other device may ask its user to accept.' }; } }; } },
    { name: 'send_text', title: 'Send a text or link', about: 'Show a text or a link on one connected phone or PC (inside DropWave, not as an SMS).',
      input: obj({ device: text('Name or id from list_devices'), text: text('The text or link', 4000) }, ['device', 'text']),
      ask: ({ device: d, text: t }) => { const to = device(d); return { to, lines: [t], run: async () => { await sendText(to, t); return { sent_to: to.name }; } }; } },
    { name: 'ring_phone', title: 'Ring the phone', about: 'Make a phone ring loudly so it can be found, or stop it.',
      input: obj({ phone: PHONE, on: { type: 'boolean', description: 'false to stop (default true)' } }),
      ask: ({ phone: n, on = true }) => { const to = phone(n); return { to, lines: [on ? 'Ring loudly until it is found' : 'Stop ringing'], run: () => { phones().command(to.id, { type: 'ring', on }); return { phone: to.name, ringing: on }; } }; } },
    { name: 'play_on_tv', title: 'Play on the TV', about: 'Play a video or song from this PC on a TV that runs the DropWave TV app.',
      input: obj({ tv: text('Name or id of a TV from list_devices. Leave out when there is only one.'), path: text('Full path of the video or song on this PC', 1000) }, ['path']),
      ask: ({ tv: n, path: p }) => { const to = tv(n), f = local(p); if (f.dir) throw new Error('Choose one video or song.');
        return { to, lines: [f.path], run: async () => { await playOnTv(to, f.path); return { playing_on: to.name }; } }; } },
    { name: 'announce_at_home', title: 'Announce at home', about: 'Say something on every phone, TV and PC connected to DropWave at home, like “Food is ready”.',
      input: obj({ text: text('What to say', 200) }, ['text']),
      ask: ({ text: t }) => ({ lines: [t], run: async () => ({ devices_reached: (await family().announce({ text: t }, { id: 'me', name: settings().deviceName || 'PC', kind: 'computer' })).reached }) }) },
    { name: 'add_to_family_list', title: 'Add to the family list', about: 'Add items to the family’s shopping list, to-do list or notes in DropWave.',
      input: obj({ list: { type: 'string', enum: ['shop', 'todo', 'note'], description: 'shop = shopping, todo = to-do, note = notes' }, items: { type: 'array', items: text('One item', 200), minItems: 1, maxItems: 30, description: 'The items to add' } }, ['list', 'items']),
      ask: ({ list, items }) => ({ lines: items, run: () => { for (const t of items) family().change({ op: 'add', list, text: t }, settings().deviceName || 'PC'); return { added: items.length }; } }) },
    { name: 'add_bill_reminder', title: 'Add a bill reminder', about: 'Add a bill or recharge with a due date, so DropWave reminds the family. It does not pay anything.',
      input: obj({ name: text('Like “Electricity”', 40), due: text('Date as YYYY-MM-DD', 10), amount: { type: 'number', minimum: 0, maximum: 1e7, description: 'Amount, if known' },
        repeat: { type: 'string', enum: ['month', 'year', 'once'], description: 'How often (default once)' }, remind_days_before: { type: 'integer', minimum: 0, maximum: 30, description: 'Default 3' } }, ['name', 'due']),
      ask: ({ name, due, amount, repeat = 'once', remind_days_before: remind = 3 }) => {
        if (!/^\d{4}-\d\d-\d\d$/.test(due)) throw new Error('due must look like 2027-01-15');
        return { lines: [[name, due, amount ? String(amount) : ''].filter(Boolean).join(' · ')], run: () => { bills().change({ op: 'add', bill: { name, due, amount, repeat, remind } }, settings().deviceName || 'PC'); return { added: name, due }; } };
      } },

    // ---------- only with "personal" on ----------
    { name: 'list_notifications', personal: true, title: 'Read phone notifications', about: 'Notifications on a phone now. Ones that may hold a one-time code are hidden.', input: obj({ phone: PHONE }), run: ({ phone: n }) => {
      const p = phone(n);
      return { phone: p.name, notifications: (p.notifs || []).map((x) => (x.code || hide(x.title, x.text) ? { app: x.app, title: '', text: HIDDEN } : { app: x.app, title: x.title, text: x.text })) };
    } },
    { name: 'list_text_messages', personal: true, title: 'Read latest SMS', about: 'The latest SMS of each conversation on a phone. Ones that may hold a one-time code are hidden.', input: obj({ phone: PHONE, limit: LIMIT }), run: async ({ phone: n, limit = 30 }) => {
      const p = phone(n), m = await answered(() => phones().smsLoad(p.id), () => phones().sms(p.id));
      if (m.access === 'none') throw new Error('The phone has not allowed access to its messages.');
      return { phone: p.name, conversations: m.threads.slice(0, limit).map((t) => ({ name: t.name || '', number: t.address, last: t.code || hide(t.snippet) ? HIDDEN : t.snippet, sent_by_user: t.out, unread: t.unread, at: when(t.date) })) };
    } },
    { name: 'send_sms', personal: true, always: true, open: true, title: 'Send an SMS', about: 'Send one SMS from the user’s phone to a number. The operator may charge for it.',
      input: obj({ phone: PHONE, number: text('Phone number', 20), text: text('The message', 1000) }, ['number', 'text']),
      ask: ({ phone: n, number, text: t }) => { const p = phone(n); if (!/^\+?[\d\s()-]{3,20}$/.test(number)) throw new Error('That is not a phone number.');
        return { to: { id: p.id, name: number }, lines: [t], run: async () => {
          phones().smsSend(p.id, number, t);
          const id = phones().sms(p.id)?.open?.messages.at(-1)?.id;
          for (let i = 0; i < 100; i++) { await wait(150); const m = phones().sms(p.id)?.open?.messages.find((x) => x.id === id); if (!m) break; if (m.failed) throw new Error('The phone could not send it.'); if (!m.pending) return { sent_to: number }; }
          return { sent_to: number, note: 'Handed to the phone; it has not confirmed yet.' };
        } }; } },
    { name: 'list_phone_files', personal: true, title: 'See phone files', about: 'One folder of a phone’s storage.', input: obj({ phone: PHONE, folder: { type: 'string', maxLength: 1000, description: 'Like Download or DCIM/Camera. Leave out for the top folder.' }, limit: LIMIT }), run: async ({ phone: n, folder: d, limit = 100 }) => {
      const p = phone(n), f = await folder(p, inFolder(d));
      return { phone: p.name, folder: f.path, total: f.items.length, items: f.items.slice(0, limit).map((x) => (x.dir ? { name: x.name, folder: true } : { name: x.name, bytes: x.size, changed: when(x.mtime) })) };
    } },
    { name: 'copy_from_phone', personal: true, title: 'Copy from the phone', about: 'Copy files from one folder of a phone to this PC. Nothing is removed from the phone.',
      input: obj({ phone: PHONE, folder: { type: 'string', maxLength: 1000, description: 'The folder, as in list_phone_files' }, names: { type: 'array', items: text('File name', 255), minItems: 1, maxItems: 200, description: 'File names in that folder' } }, ['folder', 'names']),
      ask: async ({ phone: n, folder: d, names }) => {
        const to = phone(n), rel = inFolder(d), have = new Set((await folder(to, rel)).items.filter((x) => !x.dir).map((x) => x.name)), gone = names.filter((x) => !have.has(x));
        if (gone.length) throw new Error(`Not in that folder: ${gone.slice(0, 5).join(', ')}`);
        return { to, lines: names.map((x) => (rel ? `${rel}/${x}` : x)), run: async () => { await folder(to, rel); const r = phones().filesGet(to.id, names); return { copying: r.count, into: r.dir, note: 'Copying has started; list_received_files shows the files when they are here.' }; } };
      } },
    { name: 'list_bills', personal: true, title: 'See bills', about: 'Bills and recharges in DropWave with the next due date.', input: obj(), run: () => ({ bills: bills().state().h.bills.filter((b) => !b.archived && b.due).sort((a, b) => a.due.localeCompare(b.due)).map((b) => ({ name: b.name, due: b.due, amount: b.amount, repeat: b.repeat, person: b.person })) }) },
    { name: 'list_family_lists', personal: true, title: 'See the family lists', about: 'The family’s shopping list, to-do list and notes.', input: obj(), run: () => ({ items: family().state().board.items.map((x) => ({ list: x.list, text: x.text, quantity: x.qty, done: x.done, by: x.by })) }) },
  ];

  const server = new AiServer({ version, port, settings: conf, save: (p) => saveSettings({ ai: { ...conf(), ...p } }), tools,
    show: (a) => { push('ai-ask', a); if (a) attention(a); }, changed: () => push('ai', state()) });
  const state = () => ({ ...server.state(), tools: tools.map((t) => ({ name: t.name, title: t.title, ask: !!t.ask, personal: !!t.personal })) });
  // For DropWave's own voice commands: the user said it aloud, so there is nothing to ask.
  const run = async (name, args) => { const t = tools.find((x) => x.name === name); return t.ask ? (await t.ask(args)).run() : t.run(args); };
  return { server, state, run, start: () => (conf().on ? server.start() : null), stop: () => server.stop() };
}

module.exports = { setupAi, hide };
