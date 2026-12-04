// "Ghar" tools: the house as one system. Pure logic shared by the PC (electron/ghar.cjs), the phone
// page (gharui.js), the TV page and the tests: intercom phrases and checks, the family board.
// Nothing here touches the network or the disk.
//   Browser: window.DWGhar      Node: require('./web/ghar.js')
(function (root, factory) {
  const m = factory();
  // Always on the global too: a bundler (Vite) may wrap this file as CommonJS, where `module` exists.
  if (root) root.DWGhar = m;
  if (typeof module === 'object' && module.exports) module.exports = m;
})(typeof self !== 'undefined' ? self : this, function () {
  // ---- intercom ----------------------------------------------------------------------------------
  // Ready-made announcements. `hi` is what a Hindi-speaking home says (in Devanagari), `en` the English.
  // `tone` picks the arrival sound: call (come here), food, alert (door, gate), calm (night, study).
  const PHRASES = [
    { id: 'food', hi: 'खाना तैयार है', en: 'Food is ready', tone: 'food', icon: 'food' },
    { id: 'chai', hi: 'चाय तैयार है', en: 'Tea is ready', tone: 'food', icon: 'chai' },
    { id: 'down', hi: 'नीचे आओ', en: 'Please come down', tone: 'call', icon: 'down' },
    { id: 'up', hi: 'ऊपर आओ', en: 'Please come up', tone: 'call', icon: 'up' },
    { id: 'door', hi: 'दरवाज़ा खोलो', en: 'Open the door', tone: 'alert', icon: 'door' },
    { id: 'gate', hi: 'गेट पर कोई है', en: 'Someone is at the gate', tone: 'alert', icon: 'bell' },
    { id: 'phone', hi: 'फ़ोन उठाओ', en: 'Pick up your phone', tone: 'call', icon: 'phone' },
    { id: 'milk', hi: 'दूध वाला आया है', en: 'The milkman is here', tone: 'alert', icon: 'milk' },
    { id: 'out', hi: 'बाहर जा रहे हैं', en: 'Going out', tone: 'calm', icon: 'out' },
    { id: 'home', hi: 'घर पहुँच गया', en: 'Reached home', tone: 'calm', icon: 'home' },
    { id: 'study', hi: 'पढ़ाई का समय', en: 'Study time', tone: 'calm', icon: 'book' },
    { id: 'sleep', hi: 'सो जाओ, देर हो गई', en: 'Time to sleep', tone: 'calm', icon: 'moon' },
    // Quick answers, offered on an announcement that just arrived.
    { id: 'coming', hi: 'आ रहा हूँ', en: 'Coming', tone: 'calm', icon: 'ok', reply: true },
    { id: 'five', hi: '5 मिनट में', en: 'In 5 minutes', tone: 'calm', icon: 'clock', reply: true },
    { id: 'okay', hi: 'ठीक है', en: 'Okay', tone: 'calm', icon: 'ok', reply: true },
  ];
  const TONES = ['call', 'food', 'alert', 'calm'];
  const MAX_TEXT = 140;
  const MAX_VOICE_MS = 15000;
  const MAX_VOICE_BYTES = 600 * 1024; // ~15 s of Opus is ~60-120 KB; leave room for other codecs
  const VOICE_TYPES = /^data:audio\/(webm|ogg|mp4|mpeg|aac|wav|x-m4a)(;codecs=[\w.,"-]+)?;base64,[A-Za-z0-9+/=]+$/;

  const phrase = (id) => PHRASES.find((p) => p.id === id) || null;
  const clip = (s, n) => String(s ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);

  /** Bytes in a base64 data: URL (without decoding it). */
  function dataUrlBytes(u) {
    const i = String(u).indexOf(',');
    if (i < 0) return 0;
    const b = u.length - i - 1;
    return Math.floor((b * 3) / 4) - (u.endsWith('==') ? 2 : u.endsWith('=') ? 1 : 0);
  }

  /** Languages the ready-made phrases come in. More are added here (a key on each phrase). */
  const LANGS = [{ id: 'en', name: 'English' }, { id: 'hi', name: 'हिंदी' }];
  /** A phrase in a language, English when it has none. */
  const say = (p, lang) => (p && (p[lang] || p.en)) || '';
  /** The page's language (DWTranslate), if the phrases have it. */
  const pageLang = () => { const l = (typeof window !== 'undefined' && window.DWTranslate?.get?.()) || 'en'; return LANGS.some((x) => x.id === l) ? l : 'en'; };

  /**
   * Checks an announcement before it goes to every screen. Input: { phrase?, text?, lang?, voice?, voiceMs? }.
   * Returns { ok:true, a:{ phrase, text, alt, tone, voice, voiceMs } } or { ok:false, error }.
   * `text` is what to show big; `alt` the other language for a ready-made phrase.
   */
  function cleanAnnounce(input) {
    const o = input && typeof input === 'object' ? input : {};
    const p = phrase(o.phrase);
    const lang = LANGS.some((l) => l.id === o.lang) ? o.lang : 'en';
    let text = clip(o.text, MAX_TEXT);
    let alt = '';
    // A ready-made phrase: in the sender's language, with English under it for the others.
    // (Screens that know the phrase show it in their own language instead.)
    if (p && !text) { text = say(p, lang); alt = lang !== 'en' ? p.en : ''; }
    let voice = null, voiceMs = 0;
    if (o.voice != null && o.voice !== '') {
      const v = String(o.voice);
      if (!VOICE_TYPES.test(v)) return { ok: false, error: 'That voice clip can’t be played' };
      if (dataUrlBytes(v) > MAX_VOICE_BYTES) return { ok: false, error: 'The voice clip is too long. Keep it under 15 seconds.' };
      voice = v;
      voiceMs = Math.max(0, Math.min(MAX_VOICE_MS, Math.round(Number(o.voiceMs) || 0)));
    }
    if (!text && !voice) return { ok: false, error: 'Pick a message, type one, or record your voice' };
    const tone = p ? p.tone : TONES.includes(o.tone) ? o.tone : 'call';
    return { ok: true, a: { phrase: p ? p.id : null, text, alt, tone, voice, voiceMs } };
  }

  // ---- family board ------------------------------------------------------------------------------
  // One shared board on the PC: a shopping list, to-dos and notes. Every device sends small ops;
  // the PC applies them in order and sends the whole board back (it's tiny), so nobody's copy drifts.
  const LISTS = {
    shop: { en: 'Shopping', hi: 'सामान की लिस्ट', max: 120 },
    todo: { en: 'To-do', hi: 'करने के काम', max: 120 },
    note: { en: 'Notes', hi: 'नोट्स', max: 40 },
  };
  const MAX_ITEM = 200; // characters (a note may be a few lines)
  const MAX_QTY = 24;
  const emptyBoard = () => ({ rev: 0, items: [] });

  function sanitizeBoard(b) {
    const out = emptyBoard();
    if (!b || typeof b !== 'object') return out;
    out.rev = Math.max(0, Math.floor(Number(b.rev) || 0));
    const seen = new Set();
    for (const it of Array.isArray(b.items) ? b.items : []) {
      if (!it || typeof it !== 'object' || !LISTS[it.list]) continue;
      const id = String(it.id || '').slice(0, 40);
      const text = clip(it.text, MAX_ITEM);
      if (!id || seen.has(id) || !text) continue;
      seen.add(id);
      out.items.push({ id, list: it.list, text, qty: clip(it.qty, MAX_QTY), done: !!it.done, pin: !!it.pin, by: clip(it.by, 40), at: Number(it.at) || 0, doneBy: clip(it.doneBy, 40), doneAt: Number(it.doneAt) || 0 });
    }
    for (const k of Object.keys(LISTS)) {
      const of = out.items.filter((x) => x.list === k);
      if (of.length > LISTS[k].max) { const drop = new Set(of.slice(LISTS[k].max).map((x) => x.id)); out.items = out.items.filter((x) => !drop.has(x.id)); }
    }
    return out;
  }

  /**
   * Applies one op to the board and returns { board, changed, error? } (the input is not changed).
   * ops: add {list,text,qty?} · toggle {id} · edit {id,text?,qty?} · remove {id} · pin {id}
   *      clearDone {list} · restore {item} (undo of a remove)
   * who: the device's name; now: ms; newId: () => string.
   */
  function applyOp(board, op, who = '', now = Date.now(), newId = () => Math.random().toString(36).slice(2, 10)) {
    const b = { rev: board.rev, items: board.items.map((x) => ({ ...x })) };
    const o = op && typeof op === 'object' ? op : {};
    const find = () => b.items.find((x) => x.id === String(o.id || ''));
    const by = clip(who, 40);
    const done = (changed, error) => { if (changed) b.rev += 1; return { board: changed ? b : board, changed, error }; };
    switch (o.op) {
      case 'add': {
        const list = LISTS[o.list] ? o.list : null;
        const text = clip(o.text, MAX_ITEM);
        if (!list || !text) return done(false, 'Type something first');
        if (b.items.filter((x) => x.list === list).length >= LISTS[list].max) return done(false, `The ${LISTS[list].en.toLowerCase()} list is full. Clear the done ones first.`);
        // The same thing twice on the shopping list: un-tick it instead of a second row.
        const same = list !== 'note' && b.items.find((x) => x.list === list && x.text.toLowerCase() === text.toLowerCase());
        if (same) {
          if (!same.done && (!o.qty || clip(o.qty, MAX_QTY) === same.qty)) return done(false);
          same.done = false; same.doneBy = ''; same.doneAt = 0; if (o.qty) same.qty = clip(o.qty, MAX_QTY);
          same.at = now; same.by = by;
          return done(true);
        }
        b.items.unshift({ id: String(o.newId || newId()).slice(0, 40), list, text, qty: clip(o.qty, MAX_QTY), done: false, pin: false, by, at: now, doneBy: '', doneAt: 0 });
        return done(true);
      }
      case 'toggle': {
        const it = find(); if (!it) return done(false);
        it.done = !it.done; it.doneBy = it.done ? by : ''; it.doneAt = it.done ? now : 0;
        return done(true);
      }
      case 'edit': {
        const it = find(); if (!it) return done(false);
        const text = o.text != null ? clip(o.text, MAX_ITEM) : it.text;
        if (!text) return done(false, 'Type something first');
        const qty = o.qty != null ? clip(o.qty, MAX_QTY) : it.qty;
        if (text === it.text && qty === it.qty) return done(false);
        it.text = text; it.qty = qty; it.at = now; it.by = by;
        return done(true);
      }
      case 'pin': { const it = find(); if (!it) return done(false); it.pin = !it.pin; return done(true); }
      case 'remove': {
        const n = b.items.length; b.items = b.items.filter((x) => x.id !== String(o.id || ''));
        return done(b.items.length !== n);
      }
      case 'restore': {
        const one = sanitizeBoard({ items: [o.item] }).items[0];
        if (!one || b.items.some((x) => x.id === one.id)) return done(false);
        b.items.unshift(one);
        return done(true);
      }
      case 'clearDone': {
        const n = b.items.length; b.items = b.items.filter((x) => !(x.done && (!o.list || x.list === o.list)));
        return done(b.items.length !== n);
      }
      default: return done(false, 'Unknown change');
    }
  }

  /** The items of one list as a screen shows them: pinned first, open before done, newest first. */
  function view(board, list) {
    return board.items.filter((x) => x.list === list).sort((a, b) => (b.pin - a.pin) || (a.done - b.done) || ((a.done ? b.doneAt - a.doneAt : b.at - a.at)));
  }

  /** "Atta (5 kg), Doodh (2), …" for sharing the shopping list as text (WhatsApp, print). */
  function asText(board, list = 'shop', title = LISTS[list]?.en || '') {
    const open = view(board, list).filter((x) => !x.done);
    return [title, ...open.map((x) => `• ${x.text}${x.qty ? ` (${x.qty})` : ''}`)].filter(Boolean).join('\n');
  }

  // ---- arrival sound (browser only) -------------------------------------------------------------
  // A short two- or three-note chime made with Web Audio, so no sound files ship. Each tone has its
  // own little tune so the family learns "food" from "door" without looking.
  const TUNES = {
    call: [[659.3, 0], [880, 0.16], [659.3, 0.32]],
    food: [[523.3, 0], [659.3, 0.14], [784, 0.28], [1046.5, 0.42]],
    alert: [[880, 0], [698.5, 0.18], [880, 0.36], [698.5, 0.54]],
    calm: [[587.3, 0], [440, 0.24]],
  };
  let actx = null;
  function chime(tone = 'call', volume = 0.5) {
    try {
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return 0;
      actx = actx || new AC();
      if (actx.state === 'suspended') actx.resume();
      const t0 = actx.currentTime + 0.03;
      const notes = TUNES[tone] || TUNES.call;
      for (const [f, at] of notes) {
        for (const [mult, gain] of [[1, 1], [2, 0.18], [3, 0.06]]) { // a soft bell: the note and two quiet overtones
          const o = actx.createOscillator(); const g = actx.createGain();
          o.type = 'sine'; o.frequency.value = f * mult;
          g.gain.setValueAtTime(0, t0 + at);
          g.gain.linearRampToValueAtTime(volume * gain * 0.35, t0 + at + 0.012);
          g.gain.exponentialRampToValueAtTime(0.0001, t0 + at + 0.9);
          o.connect(g).connect(actx.destination);
          o.start(t0 + at); o.stop(t0 + at + 0.95);
        }
      }
      return Math.round((notes[notes.length - 1][1] + 0.9) * 1000);
    } catch { return 0; }
  }

  return { PHRASES, LANGS, say, pageLang, TONES, TUNES, chime, MAX_TEXT, MAX_VOICE_MS, MAX_VOICE_BYTES, phrase, cleanAnnounce, dataUrlBytes, LISTS, emptyBoard, sanitizeBoard, applyOp, view, asText };
});
