// What was meant: the text the listener wrote down (asr.cjs) -> a command. The text is never quite right ("draw way,
// ganna roko"), so phrases are compared by how they sound, not by how they are spelled.

const { createMeaning } = require('./meaning.cjs');

// What can be put on the shopping list by voice: [English, Hindi as spoken, Hindi as written].
const ITEMS = `milk/doodh/दूध bread/bread/ब्रेड butter/makkhan/मक्खन curd/dahi/दही cheese/cheese/चीज़ paneer/paneer/पनीर ghee/ghee/घी eggs/ande/अंडे rice/chawal/चावल flour/aata/आटा lentils/daal/दाल
sugar/cheeni/चीनी salt/namak/नमक tea/chai patti/चाय पत्ती coffee/coffee/कॉफ़ी oil/tel/तेल turmeric/haldi/हल्दी chilli/mirch/मिर्च cumin/jeera/जीरा coriander/dhaniya/धनिया masala/masala/मसाला
potatoes/aaloo/आलू onions/pyaaz/प्याज़ tomatoes/tamaatar/टमाटर ginger/adrak/अदरक garlic/lehsun/लहसुन lemon/nimbu/नींबू spinach/paalak/पालक cauliflower/gobhi/गोभी peas/matar/मटर carrots/gaajar/गाजर cucumber/kheera/खीरा vegetables/sabzi/सब्ज़ी
bananas/kele/केले apples/seb/सेब mangoes/aam/आम oranges/santre/संतरे grapes/angoor/अंगूर fruit/phal/फल biscuits/biscuit/बिस्कुट noodles/noodles/नूडल्स water/paani/पानी
soap/saabun/साबुन shampoo/shampoo/शैंपू toothpaste/toothpaste/टूथपेस्ट detergent/surf/सर्फ़ medicine/dawai/दवाई batteries/battery/बैटरी`.split(/\n| (?=[a-z]+\/[a-z ]+\/)/).map((x) => x.trim().split('/'));

// Announcements: a phrase of the intercom, as said.
const TELL = [['food', 'food is ready|dinner is ready|lunch is ready', 'khaana taiyaar hai|khaana lag gaya'], ['chai', 'tea is ready', 'chai taiyaar hai|chai ban gayi'], ['down', 'come down|please come down', 'neeche aao|neeche aa jao'], ['up', 'come up|please come up', 'oopar aao|oopar aa jao'], ['door', 'open the door', 'darwaaza kholo']];

/** Words in ( | ) are choices, ? makes the one before it optional, {items} is what goes on the list.
 *  show = how the page writes it: English, Hindi, and Hindi in English letters. */
const COMMANDS = [
  { id: 'ring', en: ['find my phone', 'where is my phone', 'ring my phone', 'ring the phone', 'call my phone'], hi: ['mera phone (dhoondo|dhoond do|khojo)', 'mera phone (kahaan|kidhar) hai', '(mere)? phone ki ghanti bajao', '(mera)? phone bajao'], show: ['Find my phone', 'मेरा फ़ोन ढूँढो', 'Mera phone dhoondo'] },
  { id: 'quiet', en: ['stop ringing', 'stop the phone', 'stop ringing my phone', 'I found my phone'], hi: ['ghanti band (karo|kar do)', 'phone mil gaya'], show: ['Stop ringing', 'घंटी बंद करो', 'Ghanti band karo'] },
  { id: 'battery', en: ['how much battery is left', 'phone battery', 'what is my phone battery', 'how much charge does my phone have'], hi: ['(mere)? phone (ki|mein) battery kitni hai', '(mera)? phone kitna charge hai', '(mere)? phone mein kitna charge hai'], show: ['How much battery is left', 'फ़ोन की बैटरी कितनी है', 'Phone ki battery kitni hai'] },
  { id: 'add', en: ['add {items} to the (shopping)? list', 'put {items} on the (shopping)? list'], hi: ['(shopping)? list mein {items} (jodo|jod do|daalo|daal do|likho|likh do|add karo)', '{items} (shopping)? list mein (jodo|jod do|daalo|daal do|likho|likh do|add karo)'], show: ['Add milk and bread to the shopping list', 'लिस्ट में दूध और ब्रेड जोड़ो', 'List mein doodh aur bread jodo'] },
  { id: 'read', en: ['read the shopping list', 'what is on the (shopping)? list'], hi: ['(shopping)? list mein kya (kya)? hai', '(shopping)? list (padho|sunao)'], show: ['What is on the shopping list', 'लिस्ट में क्या है', 'List mein kya hai'] },
  { id: 'bills', en: ['which bills are due', 'any bills due', 'what bills are due'], hi: ['kaunsa bill baaki hai', 'kaunse bill baaki hain', 'kitne bill baaki hain'], show: ['Which bills are due', 'कौन सा बिल बाकी है', 'Kaunsa bill baaki hai'] },
  ...TELL.map(([p, en, hi]) => ({ id: 'tell', arg: p, en: [`(tell everyone|announce) (${en})`], hi: [`sabko (batao|bolo|bata do|bol do) (ki)? (${hi})`], show: p === 'food' ? ['Tell everyone food is ready', 'सबको बताओ खाना तैयार है', 'Sabko batao khaana taiyaar hai'] : null })),
  { id: 'pause', en: ['pause the music', 'pause the song', 'stop the music', 'stop the song'], hi: ['gaana (roko|rok do|band karo|band kar do)'], show: ['Pause the music', 'गाना रोको', 'Gaana roko'] },
  { id: 'play', en: ['play the music', 'play music', 'play a song'], hi: ['gaana (chalao|chala do|bajao)'], show: ['Play the music', 'गाना चलाओ', 'Gaana chalao'] },
  { id: 'next', en: ['next song', 'play the next song'], hi: ['agla gaana', 'gaana badlo', 'agla gaana chalao'], show: ['Next song', 'अगला गाना', 'Agla gaana'] },
  { id: 'download', en: ['send the last download to my phone', 'send my last download to my phone'], hi: ['(aakhri|last) download (mere)? phone (par|pe) (bhejo|bhej do)'], show: ['Send the last download to my phone', 'आख़िरी डाउनलोड फ़ोन पर भेजो', 'Aakhri download phone par bhejo'] },
  { id: 'help', en: ['what can you do', 'help me'], hi: ['tum kya kar sakte ho', 'tum kya kya kar sakte ho'], show: null },
  { id: 'stop', en: ['never mind', 'cancel', 'nothing'], hi: ['kuchh nahi', 'rehne do'], show: null },
];

// ---------- how alike two texts sound ----------
/** One sign per sound: "gh", "kh" and doubled letters fall together, long and short vowels too. */
const sound = (t) => ` ${t.toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]+/g, ' ')} `
  .replace(/tion\b/g, 'shan').replace(/\bkn/g, 'n').replace(/\bwh/g, 'v').replace(/ck/g, 'k').replace(/ght/g, 't').replace(/ph/g, 'f').replace(/chh?/g, 'C').replace(/sh/g, 'S').replace(/th/g, 't').replace(/([kgbdjtp])h/g, '$1').replace(/x/g, 'ks').replace(/q/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/w/g, 'v').replace(/z/g, 'j')
  .replace(/e\b(?<=[a-zCS]{3}e)/g, '').replace(/ee|ea|ie|y/g, 'i').replace(/oo|ou/g, 'u').replace(/aa/g, 'a').replace(/(.)\1+/g, '$1').replace(/\s+/g, '');
const NEAR = ['pbfv', 'tdr', 'kg', 'sSCj', 'lr', 'mn', 'dn', 'td'];
const V = new Set('aeiou');
const swap = (a, b) => (a === b ? 0 : V.has(a) && V.has(b) ? 0.35 : NEAR.some((g) => g.includes(a) && g.includes(b)) ? 0.5 : 1);
const drop = (c) => (V.has(c) ? 0.4 : 'hnr'.includes(c) ? 0.6 : 0.9);
/** 0 = the same, 1 = nothing in common. */
function apart(a, b) {
  if (!a.length || !b.length) return 1;
  let p = [0]; for (let j = 0; j < b.length; j++) p.push(p[j] + drop(b[j]));
  for (let i = 0; i < a.length; i++) { const q = [p[0] + drop(a[i])]; for (let j = 0; j < b.length; j++) q.push(Math.min(p[j] + swap(a[i], b[j]), p[j + 1] + drop(a[i]), q[j] + drop(b[j]))); p = q; }
  return p[b.length] / Math.max(a.length, b.length);
}

const ways = (t) => [...t.matchAll(/\(([^)]*)\)(\?)?|\{items\}|([^(){}]+)/g)].reduce((all, m) => {
  const next = m[1] !== undefined ? [...m[1].split('|'), ...(m[2] ? [''] : [])] : [m[0].trim()].filter(Boolean); return next.length ? all.flatMap((a) => next.map((n) => `${a} ${n}`.trim())) : all;
}, ['']);
const PHRASES = COMMANDS.flatMap((c) => ['en', 'hi'].flatMap((lang) => c[lang].flatMap(ways).map((t) => { const [a, b] = t.split('{items}'); return { c, lang, text: t, list: b !== undefined, a: sound(a), b: b && sound(b), an: a.trim() ? a.trim().split(' ').length : 0, bn: b?.trim() ? b.trim().split(' ').length : 0 }; })));

// The name, and what it is written down as when it was said fast or far away.
const NAMES = ['drop wave', 'draw wave', 'drop way', 'draw way', 'drop the wave', 'draw away', 'drop off', 'top wave'].map(sound);
/** Is it called at the start? -> what comes after the name, or null. */
function called(words, far = 0.2) {
  let best = null;
  for (let skip = 0; skip <= Math.min(2, words.length - 1); skip++) {
    if (skip && !/^(hey|hay|he|hi|hai|ok|okay|oh|a|the|are|arre|and|so)$/.test(words[skip - 1])) break;
    for (let n = 1; n <= 3 && skip + n <= words.length; n++) {
      const s = sound(words.slice(skip, skip + n).join(' '));
      for (const [i, name] of NAMES.entries()) { const d = apart(s, name) + (i > 3 ? 0.04 : 0); if (d < far && (!best || d < best.d - 0.02)) best = { d, rest: words.slice(skip + n) }; }
    }
  }
  return best && best.rest;
}

/** The name later in a sentence ("arre suno, DropWave, ..."): only when it is clearly the name. */
function calledLater(words) {
  for (let i = words.length - 2; i > 0; i--) for (const n of [2, 1]) { const s = sound(words.slice(i, i + n).join(' ')); if (i + n < words.length && NAMES.slice(0, 4).some((x) => apart(s, x) < 0.1)) return words.slice(i + n); }
  return null;
}

/** The few phrases it sounds most like, for a second look by the listener itself (voice-worker.cjs). */
function likely(text, awake, many = 4) {
  const words = String(text).toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').trim().split(/\s+/).filter(Boolean), named = !awake || !!called(words, 0.4), all = sound(words.join(' ')), best = new Map();
  if (!awake && !called(words, 0.42)) return [];
  for (const p of PHRASES) { if (p.list) continue; const d = apart(all, (named ? NAMES[0] : '') + p.a), k = p.c.id + (p.c.arg || ''), b = best.get(k); if (!b || d < b.d) best.set(k, { d, k, text: `${named ? 'Drop wave, ' : ''}${p.text}.`, id: p.c.id, arg: p.c.arg || '', lang: p.lang }); }
  return [...best.values()].filter((x) => x.d < 0.42).sort((a, b) => a.d - b.d).slice(0, many);
}

const JOIN = /^(and|aur|or|our|order|end|n|plus)$/;
/** The things for the list, each with the known ones it sounds like, best first. */
function things(words) {
  const groups = [[]]; for (const w of words) { if (JOIN.test(w)) groups.push([]); else groups[groups.length - 1].push(w); }
  const near = (s) => { const m = new Map(); for (const it of ITEMS) for (const w of new Set([it[0], it[1]])) m.set(w, apart(s, sound(w))); return [...m].map(([w, d]) => ({ w, d })).sort((a, b) => a.d - b.d); };
  const out = [];
  for (const g of groups) for (let i = 0; i < g.length;) {
    let best = null; for (let n = 1; n <= 2 && i + n <= g.length; n++) { const heard = g.slice(i, i + n).join(' '), c = near(sound(heard)); if (!best || c[0].d < best.c[0].d - 0.02) best = { heard, c, n }; }
    out.push({ heard: best.heard, sure: best.c[0].d < 0.2, near: best.c.slice(0, 4) }); i += best.n;
  }
  return out;
}

const isItem = (w) => { const s = sound(w); return s.length > 1 && ITEMS.some((i) => apart(s, sound(i[0])) < 0.13 || apart(s, sound(i[1])) < 0.13); };
const meaning = createMeaning({ sound, apart, known: isItem });

const SURE = 0.27, GAP = 0.03; // a phrase has to be this close, and closer than any other command by this much
/** What was said -> null when it was not for DropWave; else { wake, id, arg, lang, items, rest }.
 *  id '' = only the name; id 'other' = it was called, but this is no command it knows (rest has the words). */
function understand(text, awake = false) {
  const words = String(text).toLowerCase().replace(/[^\p{L}\p{N}' ]+/gu, ' ').trim().split(/\s+/).filter(Boolean), after = called(words), wake = !!after;
  if (!wake) { const l = calledLater(words); if (l) { const u = understand(`drop wave ${l.join(' ')}`); if (u?.id && u.id !== 'other' && (u.own || u.d < 0.12)) return u; } }
  if (!wake && !awake) return null;
  const w = after || words; if (!w.length) return { wake, id: '' };
  const all = sound(w.join(' ')), best = new Map();
  const put = (p, d, more) => { const k = p.c.id + (p.c.arg || ''), b = best.get(k); if (!b || d < b.d) best.set(k, { d, p, ...more }); };
  for (const p of PHRASES) {
    if (!p.list) { put(p, apart(all, p.a)); continue; }
    for (let i = Math.max(p.an ? 1 : 0, p.an - 1); i <= Math.min(w.length - 1, p.an + 1); i++) for (let j = Math.max(i + 1, w.length - p.bn - 1); j <= Math.min(w.length, w.length - p.bn + 1); j++) {
      const da = p.an ? apart(sound(w.slice(0, i).join(' ')), p.a) * p.a.length : i ? 9 : 0, db = p.bn ? apart(sound(w.slice(j).join(' ')), p.b) * p.b.length : 0;
      put(p, (da + db) / (p.a.length + p.b.length) + 0.02, { mid: w.slice(i, j) });
    }
  }
  const [one, two] = [...best.values()].sort((a, b) => a.d - b.d), gap = two ? two.d - one.d : 1;
  // Said in their own words: the ideas in it decide, unless it is one of the phrases almost to the letter.
  if (one.d > 0.1 || gap < 0.06) { const m = meaning(w); if (m) return { wake, ...m, arg: m.arg, items: m.mid ? things(m.mid) : [], frame: m.mid && (m.lang === 'hi' ? 'list mein {items} jodo' : 'add {items} to the list'), d: 0, gap: 1, own: true }; }
  if (!awake && (one.d > SURE || gap < GAP) && /^(is|was|has|are|app|ka|ki|ke|ko|ne|se|mein|me|hai|bahut|wala|wali|yesterday)$/.test(w[0])) return null; // talking about it, not to it
  if (one.d > SURE || gap < GAP) return { wake, id: 'other', rest: w.join(' '), near: one.p.text, d: one.d };
  return { wake, id: one.p.c.id, arg: one.p.c.arg || '', lang: one.p.lang, items: one.mid ? things(one.mid) : [], mid: one.mid, frame: one.mid && one.p.text, d: one.d, gap };
}

module.exports = { understand, likely, COMMANDS, ITEMS, sound, apart };
