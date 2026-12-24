// Understands what the phrases and the ideas (say.cjs, meaning.cjs) do not: Claude Code of this PC, kept ready while the
// switch is on, so an answer takes about three seconds and not fifteen. It gets the words and the list of commands, no
// tools: what comes back is only a choice from that list or a sentence to say, and DropWave does the rest.
const { spawn: real } = require('node:child_process');
const IDS = ['ring', 'quiet', 'battery', 'add', 'read', 'bills', 'tell', 'pause', 'play', 'next', 'download', 'help'], TELL = ['food', 'chai', 'down', 'up', 'door', 'gate', 'phone', 'milk', 'out', 'home', 'study', 'sleep'];
const SYSTEM = `You are the understanding part of DropWave, a voice helper on a PC linked to the user's phone. You get one spoken request, written down by a small program: often misspelled, usually Hindi in English letters (Hinglish) or English. Work out what the person means, also when they say it indirectly.
Answer with ONE line of JSON and nothing else, no code fence:
{"do":[{"id":"..."}],"say":"","dev":"","lang":"hi"|"en","look":false}
Commands for "do", in the order to do them:
ring = make the phone ring so it can be found; quiet = stop that ringing; battery = tell the phone's battery; add = put things on the shopping list, with "items":["milk","bread"]; read = read the shopping list; bills = which bills are due soon; tell = tell everyone at home on their phones, with "arg": food (food is ready), chai (tea is ready), down (come down), up (come up), door (open the door), gate (someone at the gate), phone (pick up your phone), milk (milkman came), out (going out), home (reached home), study (study time), sleep (time to sleep); pause, play, next = music on the phone; download = send the newest download of the PC to the phone; help = what it can do.
When a command fits, leave "say" and "dev" empty: DropWave answers itself. Never claim that something was done.
When none fits: "do" is []. A question you can answer from general knowledge: answer in "say" in one or two short plain sentences in the language of the request, and if that is Hindi, "say" is in English letters and "dev" is the same in Devanagari. If it asks about this person's own files, messages, notifications or devices, set "look": true. If it asks for something DropWave cannot do, or needs live information such as weather or news, say so in one short sentence. If the words make no sense, say you did not catch it.`;

function createBrain({ exe, cwd, spawn = real, idleMs = 15 * 60000 }) {
  let c = null, wait = null, buf = '', asked = 0, idle = null, owed = false, next = null; // owed: the last request's closing line has not come yet; an answer may never land on the next one
  const end = () => { const me = c; c = null; buf = ''; asked = 0; owed = false; next = null; clearTimeout(idle); try { me?.stdin.end(); me?.kill(); } catch { /* gone */ } const w = wait; wait = null; w?.fail(new Error('ended')); };
  function warm() {
    clearTimeout(idle); idle = setTimeout(end, idleMs); idle.unref?.();
    if (c) return;
    const me = spawn(exe(), ['-p', '--model', 'haiku', '--tools', '', '--setting-sources', '', '--strict-mcp-config', '--no-session-persistence', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--system-prompt', SYSTEM],
      { cwd, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'], env: { ...process.env, MAX_THINKING_TOKENS: '0' } });
    c = me; me.stdout.setEncoding('utf8'); me.stdin.on('error', () => {});
    me.stdout.on('data', (d) => {
      if (me !== c) return; const l = (buf + d).split('\n'); buf = l.pop();
      for (const x of l) {
        let m; try { m = JSON.parse(x); } catch { continue; }
        if (m.type === 'result') { owed = false; const w = wait; wait = null; w?.fail(new Error(`no answer: ${String(m.result || m.subtype).slice(0, 160)}`)); const go = next; next = null; go?.(); continue; }
        if (!wait) continue;
        const text = m.type === 'assistant' ? (m.message?.content || []).filter((p) => p.type === 'text').map((p) => p.text).join('') : '';
        if (text) { const r = parse(text); if (r) { const w = wait; wait = null; w.done(r); } }
      }
    });
    me.on('error', () => { if (me === c) end(); }); me.on('exit', () => { if (me === c) end(); });
  }
  /** One request -> { do: [{ id, arg, items, lang }], say, dev, look }. */
  async function ask(text) {
    if (wait) end(); // still on another one: that one is over
    if (owed) await new Promise((r) => { next = r; const me = c; setTimeout(() => { if (next === r) { if (c === me) end(); r(); } }, 5000); });
    if (asked >= 15) end(); // a fresh start now and then, so it stays quick
    warm(); asked++;
    return new Promise((done, fail) => {
      const t = setTimeout(() => end(), 40000), over = (f) => (v) => { clearTimeout(t); f(v); };
      owed = true; wait = { done: over(done), fail: over(fail) };
      c.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: String(text).slice(0, 500) } })}\n`);
    });
  }
  return { ask, warm, stop: end };
}
/** Only what is on the list gets through. */
function parse(text) {
  const a = text.indexOf('{'); if (a < 0) return null; let m = null;
  for (let b = text.indexOf('}', a); b > 0 && !m; b = text.indexOf('}', b + 1)) { try { m = JSON.parse(text.slice(a, b + 1)); } catch { /* not the whole of it yet */ } }
  if (!m || typeof m !== 'object') return null;
  const lang = m.lang === 'hi' ? 'hi' : 'en', str = (s, n) => String(s ?? '').replace(/[\u0000-\u001f*_#`<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const list = (Array.isArray(m.do) ? m.do : []).slice(0, 4).map((x) => ({ id: x?.id, arg: str(x?.arg, 20), lang, items: (Array.isArray(x?.items) ? x.items : []).slice(0, 12).map((i) => str(i, 40).toLowerCase()).filter(Boolean) }))
    .filter((x) => IDS.includes(x.id) && (x.id !== 'tell' || TELL.includes(x.arg)) && (x.id !== 'add' || x.items.length));
  return { do: list, say: str(m.say, 400), dev: str(m.dev, 400), look: m.look === true, lang };
}
module.exports = { createBrain, parse };
