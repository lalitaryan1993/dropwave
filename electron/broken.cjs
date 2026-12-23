// Broken-screen kit: a phone whose screen is smashed still works inside. If this PC was allowed (USB debugging)
// before that day, it can wake the phone, enter the owner's own pattern, PIN or password, and copy everything over.
// It never tries to get around a lock: without the right pattern or PIN the phone stays shut.
const { execFile, spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const WEEK = 604800000; // Android forgets a PC it hasn't seen for this long, unless told not to
const PHOTO = /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp|dng|raw|tiff?)$/i, VIDEO = /\.(mp4|mov|mkv|webm|3gp|avi|m4v|ts|mpe?g)$/i;
const KINDS = ['photos', 'videos', 'whatsapp', 'files'];
const FOLDER = { photos: 'Photos', videos: 'Videos', whatsapp: 'WhatsApp', files: 'Documents and other files' };
const FAT_MAX = 4294967295; // the biggest file a FAT32 pen drive can hold
const DRIVE = 'That folder can’t be used any more. Connect its drive again, or choose another folder.';
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const quote = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

const kindOf = (rel) => (/^Android\/media\/com\.whatsapp/i.test(rel) || /^WhatsApp\//i.test(rel) ? 'whatsapp' : PHOTO.test(rel) ? 'photos' : VIDEO.test(rel) ? 'videos' : 'files');

/** A phone path as a safe path on Windows, inside its folder. */
function safeRel(rel) {
  return rel.replace(/^Android\/media\/com\.whatsapp(\.w4b)?\//i, (_m, b) => (b ? 'Business/' : '')).split('/').filter((p) => p && p !== '.').map((p) => {
    // eslint-disable-next-line no-control-regex
    const s = p.replace(/[<>:"|?*\\\x00-\x1f]/g, '_').replace(/[. ]+$/, '_');
    return /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(s) ? `_${s}` : s;
  }).join('/');
}

/** "size|time|./path" lines from the phone, as a list to copy. */
function parseList(out) {
  const list = [];
  for (const line of out.split(/\r?\n/)) {
    const m = /^(\d+)\|(\d+)\|\.\/(.+)$/.exec(line);
    if (m) list.push({ rel: m[3], size: Number(m[1]), time: Number(m[2]), kind: kindOf(m[3]) });
  }
  const rank = Object.fromEntries(KINDS.map((k, i) => [k, i]));
  return list.sort((a, b) => rank[a.kind] - rank[b.kind] || b.time - a.time); // newest first: the most missed ones are safe soonest
}

/** What the lock screen asks for, and where its pattern dots are. */
function readLock(xml) {
  const nodes = [...xml.matchAll(/<node [^>]*>/g)].map((m) => {
    const a = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(m[0]) || [])[1] || '';
    return { id: a('resource-id').split('/').pop(), text: a('text'), b: (a('bounds').match(/\d+/g) || []).map(Number) };
  });
  const grid = nodes.find((n) => /lock_?pattern/i.test(n.id) && n.b.length === 4 && n.b[2] - n.b[0] < 1.6 * (n.b[3] - n.b[1]));
  const kind = grid ? 'pattern' : nodes.some((n) => /pin_?(view|pad|entry)|^key1$|numeric|simple_?pin/i.test(n.id)) ? 'pin' : nodes.some((n) => /password/i.test(n.id)) ? 'password' : '';
  return { kind, grid: grid?.b || null, says: nodes.find((n) => /message_?(area|widget)|keyguardMessage/i.test(n.id) && n.text)?.text || '' };
}

/** Pattern dots (0-8) as finger moves on the phone's own grid. */
function patternMoves(cells, [l, t, r, b]) {
  const at = (k) => `${Math.round(l + ((r - l) * ((k % 3) + 0.5)) / 3)} ${Math.round(t + ((b - t) * (Math.floor(k / 3) + 0.5)) / 3)}`;
  return [`input motionevent DOWN ${at(cells[0])}`, ...cells.slice(1).map((k) => `input motionevent MOVE ${at(k)}`), `input motionevent UP ${at(cells.at(-1))}`].join('\n');
}
const goodCells = (c) => Array.isArray(c) && c.length >= 4 && c.length <= 9 && new Set(c).size === c.length && c.every((k) => Number.isInteger(k) && k >= 0 && k <= 8);

// Reads the names from a list on the phone; back come each file's size, its bytes, and the phone's own SHA-256.
// Through exec-out: `adb shell` on Windows turns every line break into two bytes, which ruins photos.
const LIST = '/data/local/tmp/dw-rescue.txt';
const SENDER = 'while IFS= read -r f; do if [ -r "$f" ]; then s=$(stat -c %s "$f"); echo "$s"; if [ "$s" -gt 1000000 ]; then dd if="$f" bs=1M iflag=count_bytes count="$s" 2>/dev/null; elif [ "$s" -gt 0 ]; then head -c "$s" "$f"; fi; sha256sum < "$f"; else echo -1; fi; done < ' + LIST + '; rm -f ' + LIST;

class BrokenKit extends EventEmitter {
  /** @param {{ adb: () => string|null, devices: () => any[], file: string, saveDir: () => string, root?: string, now?: () => number }} o */
  constructor(o) {
    super();
    this.o = { root: '/sdcard', now: Date.now, ...o };
    this.job = null; this.child = null; this.busy = false;
    try { this.known = JSON.parse(fs.readFileSync(o.file, 'utf8')); } catch { this.known = {}; }
  }
  #keep() { try { fs.writeFileSync(this.o.file, JSON.stringify(this.known)); } catch { /* only a note of when it was rehearsed */ } }

  /** The phone on the cable; one on Wireless debugging only when there is no cable. */
  device() {
    const all = this.o.devices().filter((d) => !d.tv);
    return all.find((d) => d.state === 'device' && !d.wireless) || all.find((d) => d.state === 'device') || all.find((d) => !d.wireless) || null;
  }
  #sh(serial, cmd, ms = 12000) {
    return new Promise((r) => execFile(this.o.adb(), ['-s', serial, 'shell', cmd], { timeout: ms, maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (e, out) => r(e && !out ? '' : String(out))));
  }
  async #policy(serial) {
    const p = await this.#sh(serial, 'dumpsys window policy');
    return { ok: !!p, locked: /^ *(showing|mIsShowing)=true/m.test(p), on: !/screenState=SCREEN_STATE_OFF/.test(p) };
  }
  async #calling(serial) { return /mCallState=[12]/.test(await this.#sh(serial, 'dumpsys telephony.registry')); }

  /** Where the copies go, and how much room is there (null: the drive is gone). */
  place() {
    const dir = this.o.saveDir(); let at = dir, free = null;
    for (;;) { try { const f = fs.statfsSync(at); free = f.bavail * f.bsize; break; } catch { const up = path.dirname(at); if (up === at) break; at = up; } }
    return { dir, free };
  }
  /** A new folder was chosen: the next copy starts there. */
  moved() { if (this.job && !['listing', 'copying'].includes(this.job.state)) { this.job = null; this.#tell(true); } return this.place(); }

  async status() { return { ...(await this.#phone()), place: this.place() }; }
  async #phone() {
    const d = this.device();
    const seen = Object.entries(this.known).map(([serial, k]) => ({ serial, ...k })).sort((a, b) => (b.seen || 0) - (a.seen || 0));
    if (!d) return { state: 'none', known: seen[0] || null, job: this.view() };
    if (d.state !== 'device') return { state: d.state === 'unauthorized' ? 'unknown' : 'none', wasKnown: !!this.known[d.serial], known: this.known[d.serial] || null, job: this.view() };
    const [p, limit, wm] = await Promise.all([this.#policy(d.serial), this.#sh(d.serial, 'settings get global adb_allowed_connection_time'), this.#sh(d.serial, 'wm size')]);
    const n = /^\d+/.test(limit) ? Number(limit) : WEEK, now = this.o.now();
    const k = (this.known[d.serial] = { ...this.known[d.serial], model: d.model || this.known[d.serial]?.model || '', seen: now, limit: n });
    if (!this.savedAt || now - this.savedAt > 60000) { this.savedAt = now; this.#keep(); }
    return { state: 'ready', serial: d.serial, model: k.model, wireless: !!d.wireless, locked: p.locked, size: ((wm.match(/\d+x\d+/g) || []).pop() || '1080x2400').split('x').map(Number), rehearsed: k.rehearsed || 0, until: n ? now + n : 0, job: this.view() };
  }

  /** Ask Android not to forget this PC (the switch "Disable adb authorization timeout"), or put its week back. */
  async stayReady(on) {
    const d = this.#need();
    await this.#sh(d.serial, on ? 'settings put global adb_allowed_connection_time 0' : 'settings delete global adb_allowed_connection_time');
    const s = await this.status();
    return { ...s, refused: !!on === !!s.until }; // realme and some others let nobody but the owner change this, on the phone itself
  }
  /** The phone's own page with that switch. */
  async devOptions() {
    const d = this.#need();
    await this.#sh(d.serial, 'am start -a android.settings.APPLICATION_DEVELOPMENT_SETTINGS');
    return true;
  }
  #need() {
    const d = this.device();
    if (d?.state !== 'device') throw new Error('Connect the phone with its cable first.');
    return d;
  }

  async lock() {
    const d = this.#need();
    if (await this.#calling(d.serial)) throw new Error('There is a call on the phone. Try again after it.');
    await this.#sh(d.serial, 'input keyevent 223'); await wait(1500);
    if (!(await this.#policy(d.serial)).locked) { await wait(4000); if (!(await this.#policy(d.serial)).locked) throw new Error('The phone has no screen lock, so there is nothing to rehearse: this PC can open it as it is.'); }
    return this.look();
  }

  /** Wake the phone, bring up its lock and see what it asks for. The lock goes back to sleep in seconds, so this also runs right before typing. */
  async look() {
    const d = this.#need();
    for (let i = 0; i < 4; i++) {
      await this.#sh(d.serial, 'input keyevent 224'); await wait(400);
      if (!(await this.#policy(d.serial)).locked) return { open: true };
      await this.#sh(d.serial, 'input keyevent 82'); await wait(900);
      const f = '/data/local/tmp/dw-lock.xml';
      const l = readLock(await this.#sh(d.serial, `uiautomator dump ${f} >/dev/null 2>&1; cat ${f}; rm -f ${f}`, 20000));
      if (l.kind && (await this.#policy(d.serial)).on) return l;
    }
    return { kind: '', grid: null, says: '' };
  }

  /** The owner's own lock, typed on this PC. It goes to the phone through adb's input and is not kept anywhere. */
  async open({ cells, text, rehearsal } = {}) {
    if (this.busy) throw new Error('Still opening the phone.');
    if (cells ? !goodCells(cells) : !(typeof text === 'string' && text.length && text.length <= 64 && /^[\x20-\x7e]+$/.test(text))) throw new Error('Use the same pattern, PIN or password as on the phone.');
    const d = this.#need();
    this.busy = true;
    try {
      if (await this.#calling(d.serial)) throw new Error('There is a call on the phone. Try again after it.');
      const l = await this.look();
      if (!l.open) {
        if (cells && !l.grid) throw new Error(l.kind ? 'The phone is asking for a PIN or password, not a pattern.' : 'The phone didn’t show its lock. Try once more.');
        if (!cells && l.kind === 'pattern') throw new Error('The phone is asking for a pattern.');
        await new Promise((resolve, reject) => {
          const c = spawn(this.o.adb(), ['-s', d.serial, 'shell'], { windowsHide: true, stdio: ['pipe', 'ignore', 'ignore'] });
          c.on('error', reject); c.on('exit', resolve); c.stdin.on('error', () => {});
          c.stdin.end(cells ? `${patternMoves(cells, l.grid)}\nexit\n` : `input text ${quote(text.replace(/ /g, '%s'))}\nsleep 0.5\ninput keyevent 66\nexit\n`);
        });
        const until = Date.now() + 6000;
        while ((await this.#policy(d.serial)).locked) {
          if (Date.now() > until) { const again = await this.look(); if (again.open) break; return { ok: false, says: again.says, kind: again.kind }; }
          await wait(250);
        }
      }
      if (rehearsal && !l.open) { this.known[d.serial] = { ...this.known[d.serial], rehearsed: this.o.now() }; this.#keep(); }
      return { ok: true };
    } finally { this.busy = false; }
  }

  // ---------- copy everything ----------
  view() {
    const j = this.job;
    return j && { state: j.state, error: j.error, dir: j.dir, kinds: j.kinds, bytes: j.bytes, total: j.total, left: j.left, contacts: j.contacts, failed: j.failed.length, big: j.big };
  }
  #tell(now) { const t = Date.now(); if (now || t - (this.told || 0) > 300) { this.told = t; this.emit('job', this.view()); } }

  async #contacts(serial, dir) {
    const out = await this.#sh(serial, 'content query --uri content://com.android.contacts/data/phones --projection display_name:data1', 30000);
    const by = new Map();
    for (const line of out.split(/\r?\n/)) { const m = /^Row: \d+ display_name=(.*), data1=(.*)$/.exec(line); if (m && m[2] !== 'NULL') { const s = by.get(m[1]) || new Set(); s.add(m[2]); by.set(m[1], s); } }
    if (!by.size) return 0;
    const esc = (s) => s.replace(/([\\;,])/g, '\\$1');
    fs.writeFileSync(path.join(dir, 'Contacts.vcf'), [...by].map(([n, t]) => `BEGIN:VCARD\r\nVERSION:3.0\r\nN:${esc(n)};;;;\r\nFN:${esc(n)}\r\n${[...t].map((x) => `TEL;TYPE=CELL:${x}\r\n`).join('')}END:VCARD\r\n`).join(''));
    return by.size;
  }

  async save() {
    if (this.job && ['listing', 'copying'].includes(this.job.state)) return this.view();
    const d = this.#need();
    if ((await this.#policy(d.serial)).locked && (await this.#sh(d.serial, 'getprop sys.user.0.ce_available')).trim() !== 'true') throw new Error('Open the phone first.');
    const name = (d.model || 'Phone').replace(/[^\w -]/g, '').trim() || 'Phone';
    const j = (this.job = { state: 'listing', error: '', dir: path.join(this.o.saveDir(), 'Phone rescue', name), kinds: {}, bytes: 0, total: 0, left: 0, contacts: 0, failed: [], big: 0 });
    this.#tell(true);
    this.#run(j, d.serial).catch((e) => { j.state = 'stopped'; j.error = e.message; this.#tell(true); });
    return this.view();
  }

  async #run(j, serial) {
    try { fs.mkdirSync(j.dir, { recursive: true }); fs.writeFileSync(path.join(j.dir, '.try.part'), ''); fs.rmSync(path.join(j.dir, '.try.part')); } catch { throw new Error(DRIVE); }
    const find = (where, skip) => `find ${where} ${skip} -path '*/.*' -prune -o -type f -exec stat -c '%s|%Y|%n' {} +`;
    const out = await this.#sh(serial, `cd ${quote(this.o.root)} && { ${find('.', '-path ./Android -prune -o')}; [ -d Android/media ] && ${find('./Android/media', '')}; } 2>/dev/null`, 180000);
    if (this.job !== j || j.state !== 'listing') return;
    let list = parseList(out);
    if (!list.length) throw new Error('No files could be read. Open the phone and try again.');
    if (list.some((f) => f.size > FAT_MAX) && !this.#takesBig(j.dir)) { const n = list.length; list = list.filter((f) => f.size <= FAT_MAX); j.big = n - list.length; }
    for (const k of KINDS) j.kinds[k] = { files: 0, bytes: 0, done: 0, doneBytes: 0 };
    const used = new Set(), todo = [];
    for (const f of list) {
      const base = `${FOLDER[f.kind]}/${safeRel(f.rel)}`; let to = base;
      for (let n = 2; used.has(to.toLowerCase()); n++) to = base.replace(/(\.[^./]*)?$/, ` (${n})$1`);
      used.add(to.toLowerCase()); f.to = path.join(j.dir, ...to.split('/'));
      const k = j.kinds[f.kind]; k.files++; k.bytes += f.size; j.total += f.size;
      // A copy gets its real name and the phone's time only after its check, so both matching means it is done.
      let s = null; try { s = fs.statSync(f.to); } catch { /* not here yet */ }
      if (s && s.size === f.size && Math.abs(s.mtimeMs / 1000 - f.time) < 3) { k.done++; k.doneBytes += f.size; j.bytes += f.size; } else todo.push(f);
    }
    const free = fs.statfsSync(j.dir); const room = free.bavail * free.bsize, need = j.total - j.bytes;
    if (room < need + 200e6) throw new Error(`This drive needs ${Math.ceil((need + 200e6 - room) / 1e9)} GB more free space. Choose a folder on another drive, or make room.`);
    j.state = 'copying'; this.#tell(true);
    j.contacts = await this.#contacts(serial, j.dir).catch(() => 0);
    let queue = todo;
    for (let round = 0; queue.length && round < 2 && j.state === 'copying'; round++) queue = await this.#copy(j, serial, queue); // once more for the ones whose check failed
    if (j.state !== 'copying') return;
    j.failed = queue.map((f) => f.rel); j.left = 0; j.state = 'done'; this.#tell(true);
  }

  #takesBig(dir) {
    const t = path.join(dir, '.big.part'); let fd = null;
    try { fd = fs.openSync(t, 'w'); fs.ftruncateSync(fd, FAT_MAX + 2); return true; } catch { return false; } finally { if (fd != null) fs.closeSync(fd); fs.rmSync(t, { force: true }); }
  }

  async #copy(j, serial, list) {
    const names = path.join(j.dir, '.names.part');
    fs.writeFileSync(names, list.map((f) => `${this.o.root}/${f.rel}\n`).join(''));
    const sent = await new Promise((r) => execFile(this.o.adb(), ['-s', serial, 'push', names, LIST], { timeout: 30000, windowsHide: true }, (e) => r(!e)));
    fs.rmSync(names, { force: true });
    if (j.state !== 'copying') return [];
    if (!sent) throw new Error('The phone stopped answering. Check the cable, then continue: finished files are kept.');
    const c = (this.child = spawn(this.o.adb(), ['-s', serial, 'exec-out', SENDER], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }));
    let spawnErr = null; c.on('error', (e) => { spawnErr = e; });
    const bad = [], it = c.stdout[Symbol.asyncIterator](), began = Date.now(), from = j.bytes;
    let buf = Buffer.alloc(0), at = 0;
    const more = async () => { const r = await it.next(); if (r.done) throw spawnErr || new Error('lost'); buf = buf.length ? Buffer.concat([buf, r.value]) : r.value; };
    const line = async () => { let i; while ((i = buf.indexOf(10)) < 0) await more(); const s = buf.toString('latin1', 0, i).trim(); buf = buf.subarray(i + 1); return s; };
    let fd = null, part = '';
    try {
      for (; at < list.length; at++) {
        const f = list[at], k = j.kinds[f.kind], size = Number(await line());
        if (!(size >= 0)) { bad.push(f); continue; }
        fs.mkdirSync(path.dirname(f.to), { recursive: true });
        part = `${f.to}.part`; fd = fs.openSync(part, 'w');
        const h = crypto.createHash('sha256'); let got = 0;
        while (got < size) {
          if (!buf.length) await more();
          const b = buf.subarray(0, Math.min(buf.length, size - got)); buf = buf.subarray(b.length);
          await new Promise((r, x) => fs.write(fd, b, 0, b.length, null, (e) => (e ? x(e) : r())));
          h.update(b); got += b.length; j.bytes += b.length; k.doneBytes += b.length;
          const s = (Date.now() - began) / 1000; if (s > 3) j.left = Math.round((j.total - j.bytes) / ((j.bytes - from) / s));
          this.#tell();
        }
        fs.closeSync(fd); fd = null;
        if ((await line()).split(' ')[0] === h.digest('hex')) { fs.utimesSync(part, f.time, f.time); fs.renameSync(part, f.to); k.done++; part = ''; } else { fs.rmSync(part, { force: true }); j.bytes -= size; k.doneBytes -= size; bad.push(f); part = ''; }
        this.#tell();
      }
      return bad;
    } catch (e) {
      if (j.state !== 'copying') return []; // paused by the user
      if (e.message === 'lost') throw new Error('The phone stopped answering. Check the cable, then continue: finished files are kept.');
      throw e.code === 'ENOSPC' ? new Error('That drive is full. Choose another folder, or make room and continue.') : e.code ? new Error(DRIVE) : e;
    } finally {
      if (fd != null) try { fs.closeSync(fd); } catch { /* closed */ }
      if (part) try { fs.rmSync(part, { force: true }); } catch { /* the drive is gone */ }
      try { c.kill(); } catch { /* gone */ }
      if (this.child === c) this.child = null;
    }
  }

  pause() {
    if (this.job && ['listing', 'copying'].includes(this.job.state)) { this.job.state = 'paused'; this.job.left = 0; try { this.child?.kill(); } catch { /* gone */ } this.#tell(true); }
    return this.view();
  }
}

module.exports = { BrokenKit, safeRel, parseList, readLock, patternMoves, goodCells, kindOf };
