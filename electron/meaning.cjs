// What somebody wants, however they put it: "yaar mera phone nahi mil raha", "phone ko zara ring karo", "gaana band".
// No fixed sentences: every word is matched by sound to an idea (phone, find, stop, music ...), and the ideas together
// say what to do. Words that fit no idea count against it, so talk about something else is left alone.
const IDEAS = {
  phone: 'phone fon mobile mobail cellphone handset', find: 'find locate search where dhoondo dhoond dhoondh dhoondhna dhoondna khojo khoj kahaan kidhar lost missing misplaced', gone: 'bhool bhul gum kho khoya gayab', ring: 'ring ringing bajao baja bajana bajwa ghanti call bell awaaz alarm bajaye bajega',
  stop: 'stop band roko rok rokna ruk ruko bas chup quiet silent silence pause mute rukwa enough off bandh', battery: 'battery betri charge charging charged percent', list: 'list shopping', add: 'add jodo jod jodna daalo daal daalna likho likh likhna put write note include lana laana laani laane lani mangwana mangana mangao khareedna khareedni kharidna buy',
  read: 'read padho padh sunao suna dikhao show', bill: 'bill bills payment bijli', everyone: 'everyone everybody sabko sab family gharwalon gharwalo announce', tell: 'tell batao bata bolo bol boldo inform keh kaho', food: 'khaana khana food dinner lunch breakfast naashta', tea: 'chai tea',
  down: 'neeche niche downstairs', up: 'oopar upar upstairs', door: 'door darwaaza darwaja', music: 'gaana gaane gana song songs music sangeet track video', play: 'play chalao chala chalu chalana resume continue start shuru laga lagao', next: 'next agla agle aagla doosra dusra badlo badal badlna change skip',
  file: 'download downloads downloaded file', last: 'last latest aakhri aakhiri recent newest naya', send: 'send bhejo bhej bhejna bheja share transfer', found: 'found', help: 'help madad',
};
// Say nothing about what is wanted.
const PLAIN = 'please zara jara yaar bhai ji na do dena dijiye karo kar kariye karna karwa kardo de lo le hai hain ho hoon hua raha rahi rahe tha the is are was be a an to of for in on at from with my mera mere meri me mujhe hum humein hamara hamare i it its this that ye yeh wo woh ka ke ki ko se par pe mein main and aur ab abhi now can could would you your tum aap will just quickly jaldi thoda fir phir again wala wali kya koi some any what how much many kitni kitna kitne left baaki due liye hello okay ok gaya gayi gaye gya jao jaao jaaye jaye aao aa ao aaja taiyaar ready come coming open kholo khol lag ban sakte sakta sakti chahiye want need our up right pata chal laga dega dijiyega jana kijiye has have have got did going kaunsa kaunse konsa ek one bhi rakha rakh rakhi kahin yahin yahaan wahaan turn haan about is iska check bolo hamari all there them so then hey wave drop'.split(' ');
const NOT = /^(mat|don't|dont|not|never|nahi|nahin|na)$/, MISSING = /\b(nahi|nahin|nai|not|can't|cannot|cant)\b.*\b(mil|mila|mile|milta|dikh|find|finding|see)\b|\b(mil|find)\b.*\b(nahi|nahin)\b/;

const HINDI = /^(mera|mere|meri|mujhe|karo|kar|do|hai|hain|ho|ki|ka|ke|ko|mein|kya|koi|kahaan|kahan|kidhar|bajao|roko|rok|chalao|chala|sabko|gaana|gaane|dhoondo|dhoond|band|batao|bata|raha|gaya|kitni|kitna|yaar|zara|bhejo|bhej|jodo|daalo|daal|likho|likh|agla|badlo|khaana|khana|chai|laana|lana|laani|laane|nahi|nahin|se|par|pe|aur)$/, ENGLISH = /^(my|the|is|are|i|can|can't|you|find|where|please|this|to|of|what|and|have|any|tell|everyone|play|stop|send|put|add|for|turn|how|much)$/;
function createMeaning({ sound, apart, known }) {
  const words = []; for (const [idea, l] of Object.entries(IDEAS)) for (const w of l.split(' ')) words.push({ idea, w, s: sound(w) });
  const plain = new Set(PLAIN), exact = new Map(words.map((x) => [x.w, x.idea]));
  /** One word -> its idea, '' when it says nothing, null when it is something else. */
  function idea(w) {
    if (exact.has(w)) return exact.get(w); if (plain.has(w) || NOT.test(w)) return '';
    const s = sound(w); let best = null; if (s.length >= 3) for (const x of words) { if (x.s.length < 3) continue; const d = apart(s, x.s); if (!best || d < best.d) best = { d, idea: x.idea }; }
    return best && best.d < (s.length > 4 ? 0.17 : 0.11) ? best.idea : null;
  }
  /** -> { id, arg, items, lang } or null. */
  return function meaning(w) {
    if (!w.length || w.length > 22) return null;
    const text = w.join(' '), of = w.map(idea), has = (...k) => k.some((x) => of.includes(x)), other = w.filter((_x, i) => of[i] === null);
    const hindi = w.filter((x) => HINDI.test(x)).length, lang = hindi && hindi >= w.filter((x) => ENGLISH.test(x)).length ? 'hi' : 'en';
    const say = (id, arg = '', items) => ({ id, arg, lang, items: items || [] }), missing = MISSING.test(text), no = !missing && w.some((x) => NOT.test(x) && x !== 'na');
    // the list: whatever is left between the ideas is what to buy
    const goods = w.filter((x, i) => of[i] === null || (of[i] === 'tea' && w[i + 1] === 'patti') || /^(aur|and)$/.test(x) || (known(x) && !['add', 'stop'].includes(of[i]) && of[i] !== 'phone')).filter((x) => !/^(saamaan|samaan|cheez|items?|ration|bazaar|market|grocer(y|ies))$/.test(x));
    if (!no && has('add') && (has('list') || goods.some(known)) && goods.some((x) => !/^(aur|and)$/.test(x))) return { ...say('add'), mid: goods };
    const extra = other.length; if (extra > 2 || extra / w.length > 0.34) return null; // it is about something else too
    if (has('list') && !has('send') && (!has('add') || /\b(kya|what)\b/.test(text))) return say('read');
    if (no) return has('ring') && has('phone') ? say('quiet') : null;
    if (has('everyone', 'tell') && !has('phone', 'battery', 'bill', 'music')) { const p = ['food', 'tea', 'down', 'up', 'door'].find((x) => has(x)); if (p && has('everyone')) return say('tell', p === 'tea' ? 'chai' : p); }
    if (has('bill') && !has('send', 'file')) return say('bills');
    if (has('file') && has('send', 'phone') && has('last', 'send')) return has('send') ? say('download') : null;
    if (has('battery')) return w.some((x) => exact.get(x) === 'stop') ? null : say('battery'); // "kitni" misheard as "kit" sounds like "quiet"
    if (has('music')) { if (has('stop')) return say('pause'); if (has('next')) return say('next'); if (has('play', 'ring', 'read') || /\bput on\b/.test(text)) return say('play'); return null; }
    if (has('stop') && has('ring')) return say('quiet');
    if (has('phone')) { if (has('found') || (/\bmil (gaya|gya|gayi)\b/.test(text) && !missing)) return say('quiet'); if (has('stop')) return say('quiet'); if (missing || has('gone', 'ring') || (has('find') && !extra)) return say('ring'); return null; }
    if (/\bmil (gaya|gya)\b/.test(text) && !missing && w.length <= 6) return say('quiet');
    if (has('next') && w.length <= 3) return say('next');
    return null;
  };
}
module.exports = { createMeaning };
