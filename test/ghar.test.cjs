// Ghar (home) tools: intercom checks, the family board's changes, and the PC hub sending an
// announcement to every phone, a DropWave TV and the other PCs, and the board to everyone.
const assert = require('node:assert/strict');
const http = require('node:http');
const G = require('../electron/web/ghar.js');
const { setupGhar, postTv } = require('../electron/ghar.cjs');

let passed = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// ---------- intercom ----------
test('phrases are complete, unique and in Hindi and English', () => {
  const ids = new Set();
  for (const p of G.PHRASES) {
    assert.ok(!ids.has(p.id), p.id); ids.add(p.id);
    assert.ok(/[ऀ-ॿ]/.test(p.hi), `${p.id} has Devanagari`);
    assert.ok(/^[A-Za-z0-9 ,']+$/.test(p.en), `${p.id} English`);
    assert.ok(G.TONES.includes(p.tone), p.id);
    assert.ok(G.TUNES[p.tone], p.id);
  }
  assert.equal(G.PHRASES.filter((p) => !p.reply).length, 12);
  assert.ok(G.PHRASES.filter((p) => p.reply).length >= 2);
  assert.equal(G.phrase('food').hi, 'खाना तैयार है');
});

test('a ready-made phrase is in the sender’s language (English by default), with English under other languages', () => {
  let r = G.cleanAnnounce({ phrase: 'food' });
  assert.deepEqual([r.ok, r.a.text, r.a.alt, r.a.tone], [true, 'Food is ready', '', 'food']);
  r = G.cleanAnnounce({ phrase: 'food', lang: 'hi' });
  assert.deepEqual([r.a.text, r.a.alt], ['खाना तैयार है', 'Food is ready']);
  r = G.cleanAnnounce({ phrase: 'door', lang: 'xx' });
  assert.deepEqual([r.a.text, r.a.alt, r.a.tone], ['Open the door', '', 'alert'], 'an unknown language falls back to English');
  assert.equal(G.say(G.phrase('chai'), 'ta'), 'Tea is ready', 'a phrase without that language says it in English');
  assert.deepEqual(G.LANGS.map((l) => l.id), ['en', 'hi']);
});

test('own words are trimmed, cut to 140 and stripped of control characters', () => {
  const r = G.cleanAnnounce({ text: '  Rinku,\n\n tuition\u0007 ka time  ' });
  assert.equal(r.a.text, 'Rinku, tuition ka time');
  assert.equal(r.a.phrase, null);
  assert.equal(G.cleanAnnounce({ text: 'x'.repeat(500) }).a.text.length, 140);
  assert.equal(G.cleanAnnounce({ text: '   ' }).ok, false);
  assert.equal(G.cleanAnnounce(null).ok, false);
});

test('voice clips: audio data URLs only, 15 seconds at most', () => {
  const ok = 'data:audio/webm;base64,' + Buffer.alloc(30000, 1).toString('base64');
  let r = G.cleanAnnounce({ voice: ok, voiceMs: 99999 });
  assert.equal(r.ok, true); assert.equal(r.a.voiceMs, 15000); assert.equal(r.a.text, '');
  assert.equal(G.cleanAnnounce({ voice: 'data:audio/webm;codecs=opus;base64,AAAA' }).ok, true);
  assert.equal(G.cleanAnnounce({ voice: 'data:text/html;base64,PGgxPg==' }).ok, false);
  assert.equal(G.cleanAnnounce({ voice: 'https://example.com/a.mp3' }).ok, false);
  assert.equal(G.cleanAnnounce({ voice: 'data:audio/webm;base64,' + Buffer.alloc(G.MAX_VOICE_BYTES + 10).toString('base64') }).ok, false);
  assert.equal(G.dataUrlBytes('data:audio/webm;base64,' + Buffer.from('hello').toString('base64')), 5);
});

// ---------- family board ----------
const ids = () => { let n = 0; return () => `id${++n}`; };

test('add, tick, edit, pin, remove and undo', () => {
  const nid = ids();
  let b = G.emptyBoard();
  b = G.applyOp(b, { op: 'add', list: 'shop', text: ' Atta ', qty: '5 kg' }, 'Mummy', 1000, nid).board;
  b = G.applyOp(b, { op: 'add', list: 'shop', text: 'Doodh' }, 'Papa', 2000, nid).board;
  assert.equal(b.rev, 2);
  assert.deepEqual(G.view(b, 'shop').map((x) => x.text), ['Doodh', 'Atta']);
  b = G.applyOp(b, { op: 'toggle', id: 'id2' }, 'Rinku', 3000, nid).board;
  const d = b.items.find((x) => x.id === 'id2');
  assert.deepEqual([d.done, d.doneBy, d.doneAt], [true, 'Rinku', 3000]);
  assert.deepEqual(G.view(b, 'shop').map((x) => x.text), ['Atta', 'Doodh'], 'done ones go last');
  b = G.applyOp(b, { op: 'edit', id: 'id1', qty: '10 kg' }, 'Papa', 4000, nid).board;
  assert.equal(b.items.find((x) => x.id === 'id1').qty, '10 kg');
  const gone = b.items.find((x) => x.id === 'id1');
  const r = G.applyOp(b, { op: 'remove', id: 'id1' }, 'x', 5000, nid);
  assert.ok(r.changed); b = r.board;
  assert.equal(b.items.length, 1);
  b = G.applyOp(b, { op: 'restore', item: gone }, 'x', 6000, nid).board;
  assert.equal(b.items.length, 2);
  b = G.applyOp(b, { op: 'add', list: 'note', text: 'Nani aa rahi hain' }, 'x', 7000, nid).board;
  b = G.applyOp(b, { op: 'add', list: 'note', text: 'Wi-Fi password fridge par' }, 'x', 8000, nid).board;
  b = G.applyOp(b, { op: 'pin', id: 'id3' }, 'x', 9000, nid).board;
  assert.equal(G.view(b, 'note')[0].text, 'Nani aa rahi hain', 'pinned first');
});

test('the same thing twice on the list un-ticks it instead of a second row', () => {
  const nid = ids();
  let b = G.applyOp(G.emptyBoard(), { op: 'add', list: 'shop', text: 'Doodh' }, 'a', 1, nid).board;
  let r = G.applyOp(b, { op: 'add', list: 'shop', text: 'doodh' }, 'b', 2, nid);
  assert.equal(r.changed, false, 'already on the list');
  b = G.applyOp(b, { op: 'toggle', id: 'id1' }, 'a', 3, nid).board;
  r = G.applyOp(b, { op: 'add', list: 'shop', text: 'DOODH', qty: '2 L' }, 'b', 4, nid);
  assert.ok(r.changed);
  assert.equal(r.board.items.length, 1);
  assert.deepEqual([r.board.items[0].done, r.board.items[0].qty, r.board.items[0].by], [false, '2 L', 'b']);
});

test('bad changes are refused and leave the board as it was', () => {
  const b = G.emptyBoard();
  for (const op of [{ op: 'add', list: 'shop', text: '  ' }, { op: 'add', list: 'secret', text: 'x' }, { op: 'nope' }, null]) {
    const r = G.applyOp(b, op);
    assert.equal(r.changed, false); assert.equal(r.board, b); assert.ok(r.error, JSON.stringify(op));
  }
  assert.equal(G.applyOp(b, { op: 'toggle', id: 'missing' }).changed, false);
  let full = G.emptyBoard();
  for (let i = 0; i < G.LISTS.note.max; i++) full = G.applyOp(full, { op: 'add', list: 'note', text: `n${i}` }, '', i).board;
  assert.match(G.applyOp(full, { op: 'add', list: 'note', text: 'one more' }).error, /full/);
});

test('clear done, share as text, and a damaged file is cleaned on load', () => {
  const nid = ids();
  let b = G.emptyBoard();
  for (const [t, q] of [['Atta', '5 kg'], ['Doodh', ''], ['Bread', '']]) b = G.applyOp(b, { op: 'add', list: 'shop', text: t, qty: q }, '', 1, nid).board;
  b = G.applyOp(b, { op: 'toggle', id: 'id3' }, '', 2, nid).board;
  assert.equal(G.asText(b, 'shop', 'List'), 'List\n• Doodh\n• Atta (5 kg)');
  b = G.applyOp(b, { op: 'clearDone', list: 'shop' }).board;
  assert.deepEqual(b.items.map((x) => x.text).sort(), ['Atta', 'Doodh']);
  const s = G.sanitizeBoard({ rev: '7', items: [{ id: 'a', list: 'shop', text: 'ok' }, { id: 'a', list: 'shop', text: 'dup' }, { id: 'b', list: 'evil', text: 'x' }, { id: 'c', list: 'todo', text: '' }, 'junk'] });
  assert.equal(s.rev, 7); assert.deepEqual(s.items.map((x) => x.text), ['ok']);
  assert.deepEqual(G.sanitizeBoard('nonsense'), G.emptyBoard());
});

// ---------- the hub ----------
function hub() {
  const saved = {};
  const sent = []; // [clientId, cmd]
  const pushed = [];
  const notes = [];
  const peerMsgs = [];
  const clients = [{ id: 'mummy', name: 'Mummy’s phone', kind: 'phone' }, { id: 'rinku', name: 'Rinku’s phone', kind: 'phone' }];
  const web = { clientList: () => clients, sendPhone: (id, cmd) => { sent.push([id, cmd]); return true; } };
  const engine = {
    peerList: () => [{ id: 'pc2', name: 'Study PC', ip: '10.0.0.9' }, { id: 'old', name: 'Old PC', ip: '10.0.0.8', outdated: true }],
    sendGhar: async (p, msg) => { peerMsgs.push([p.id, msg]); },
  };
  const g = setupGhar({
    web: () => web, engine: () => engine, push: (ch, m) => pushed.push([ch, m]), notify: (t, b) => notes.push([t, b]),
    settings: () => ({ deviceId: 'pc1', deviceName: 'Home PC' }), load: (n, d) => saved[n] || d, save: (n, v) => { saved[n] = JSON.parse(JSON.stringify(v)); },
    focused: () => false,
  });
  return { g, saved, sent, pushed, notes, peerMsgs };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('a phone’s announcement reaches the other phones, this PC, a TV and the other PCs', async () => {
  const h = hub();
  const got = [];
  const tv = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => { got.push([req.url, JSON.parse(b)]); res.writeHead(200); res.end('{}'); }); });
  await new Promise((r) => tv.listen(0, '127.0.0.1', r));
  h.g.tvs.tvs.set('127.0.0.1', { host: '127.0.0.1', port: tv.address().port, name: 'Living room TV', at: Date.now() });
  try {
    await h.g.onPhone({ from: { id: 'mummy', name: 'Mummy’s phone', kind: 'phone' }, data: { op: 'announce', phrase: 'food', lang: 'hi', rid: 'r1' } });
    const reply = h.sent.find(([id, c]) => id === 'mummy' && c.type === 'ghar-reply');
    assert.ok(reply && reply[1].ok && reply[1].rid === 'r1');
    assert.equal(reply[1].reached, 4, 'Rinku’s phone, this PC, the TV, the study PC');
    const toRinku = h.sent.find(([id, c]) => id === 'rinku' && c.type === 'ghar-announce');
    assert.equal(toRinku[1].a.text, 'खाना तैयार है');
    assert.equal(toRinku[1].a.from.name, 'Mummy’s phone');
    assert.ok(!h.sent.some(([id, c]) => id === 'mummy' && c.type === 'ghar-announce'), 'not back to who said it');
    assert.ok(h.pushed.some(([ch, m]) => ch === 'ghar' && m.type === 'announce'));
    assert.equal(h.notes[0][1], 'खाना तैयार है');
    assert.equal(got[0][0], '/ghar/announce'); assert.equal(got[0][1].from, 'Mummy’s phone'); assert.equal(got[0][1].tone, 'food');
    assert.deepEqual(h.peerMsgs.map(([id]) => id), ['pc2'], 'not to a PC that needs an update');
    await wait(300);
    assert.equal(h.saved['ghar.json'].log[0].text, 'खाना तैयार है');
  } finally { tv.close(); }
});

test('the same announcement coming back from another PC is not repeated', async () => {
  const h = hub();
  const r = await h.g.announce({ phrase: 'chai' }, { id: 'pc1', name: 'Home PC', kind: 'computer' });
  const before = h.sent.length;
  h.g.onPeer({ from: { id: 'pc2', name: 'Study PC' }, msg: { type: 'announce', a: { id: r.id, phrase: 'chai', from: { name: 'Home PC' } } } });
  await wait(50);
  assert.equal(h.sent.length, before);
  // A new one from the other PC is shown here and on the phones, but not sent on to PCs again.
  const peers = h.peerMsgs.length;
  h.g.onPeer({ from: { id: 'pc2', name: 'Study PC' }, msg: { type: 'announce', a: { id: 'abcdef0123456789', text: 'Neeche aao', from: { name: 'Papa’s PC' } } } });
  await wait(50);
  assert.ok(h.sent.some(([, c]) => c.type === 'ghar-announce' && c.a.text === 'Neeche aao' && c.a.from.name === 'Papa’s PC'));
  assert.equal(h.peerMsgs.length, peers);
});

test('the PC’s own announcement is not shown back on the PC', async () => {
  const h = hub();
  const r = await h.g.announce({ text: 'Chalo, khana kha lo' }, { id: 'pc1', name: 'Home PC', kind: 'computer' });
  assert.equal(r.reached, 3, 'two phones and the study PC');
  assert.ok(!h.pushed.some(([, m]) => m.type === 'announce'));
  await assert.rejects(h.g.announce({ text: '' }, { id: 'pc1', name: 'Home PC' }), /Pick a message/);
});

test('board changes from a phone are saved and sent to every device', async () => {
  const h = hub();
  await h.g.onPhone({ from: { id: 'rinku', name: 'Rinku’s phone', kind: 'phone' }, data: { op: 'board', rid: 'b1', change: { op: 'add', list: 'shop', text: 'Maggi', qty: '4' } } });
  const reply = h.sent.find(([id, c]) => id === 'rinku' && c.type === 'ghar-reply');
  assert.equal(reply[1].board.items[0].text, 'Maggi');
  assert.equal(reply[1].board.items[0].by, 'Rinku’s phone');
  assert.ok(h.sent.some(([id, c]) => id === 'mummy' && c.type === 'ghar-board' && c.board.items[0].text === 'Maggi'));
  assert.ok(h.pushed.some(([ch, m]) => ch === 'ghar' && m.type === 'board'));
  await h.g.onPhone({ from: { id: 'rinku', name: 'Rinku’s phone' }, data: { op: 'board', rid: 'b2', change: { op: 'add', list: 'shop', text: '' } } });
  const bad = h.sent.find(([, c]) => c.rid === 'b2');
  assert.equal(bad[1].ok, false); assert.ok(bad[1].error);
  await wait(300);
  assert.equal(h.saved['ghar.json'].board.items[0].text, 'Maggi');
  await h.g.onPhone({ from: { id: 'rinku', name: 'Rinku’s phone' }, data: { op: 'state', rid: 's1' } });
  const st = h.sent.find(([, c]) => c.rid === 's1')[1];
  assert.equal(st.board.items.length, 1); assert.equal(st.pc, 'Home PC');
});

test('voice clips are kept for replay; a TV that is off doesn’t stop anything', async () => {
  const h = hub();
  h.g.tvs.tvs.set('127.0.0.1', { host: '127.0.0.1', port: 1, name: 'Off TV', at: Date.now() });
  const voice = 'data:audio/webm;base64,' + Buffer.alloc(2000, 7).toString('base64');
  const r = await h.g.announce({ voice, voiceMs: 3000 }, { id: 'mummy', name: 'Mummy’s phone', kind: 'phone' });
  assert.equal(r.reached, 3, 'Rinku’s phone, this PC and the study PC; not the TV that is off');
  await h.g.onPhone({ from: { id: 'rinku', name: 'Rinku’s phone' }, data: { op: 'voice', id: r.id, rid: 'v1' } });
  assert.equal(h.sent.find(([, c]) => c.rid === 'v1')[1].voice, voice);
  assert.equal(h.g.state().log[0].voice, true, 'the log says a clip exists without carrying it');
  assert.equal(await postTv({ host: '127.0.0.1', port: 1 }, '/ghar/board', {}), false);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); passed++; console.log(`  ok  ${name}`); } catch (e) { console.error(`  FAIL ${name}\n`, e); process.exitCode = 1; }
  }
  console.log(`ghar: ${passed}/${tests.length} passed`);
})();
