// Home camera: what an old phone filmed, kept on this PC as ordinary MP4 files.
//   <folder>/Home camera/<phone>/<2026-12-25>/14-30-05 (118s).mp4
// The phone sends short finished clips (webshare.cjs: /api/homecam) and removes its own only after this PC said
// that the same bytes are on the disk. Old clips go by age and by total size. Only files named like the above,
// in folders named like the above, are ever listed or deleted.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { Transform } = require('node:stream');

const DAY = /^\d{4}-\d\d-\d\d$/, FILE = /^(\d\d)-(\d\d)-(\d\d) \((\d{1,5})s\)( \d+)?\.mp4$/;
const SPARE = 5e9; // this much of the drive always stays free
const MAX_CLIP = 1024 * 1024 * 1024;
const two = (n) => String(n).padStart(2, '0');
const safe = (s) => String(s || 'Phone').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 60) || 'Phone';
const dayOf = (t) => { const d = new Date(t); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`; };
const nameOf = (t, ms, n = 0) => { const d = new Date(t); return `${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())} (${Math.max(1, Math.round(ms / 1000))}s)${n ? ` ${n}` : ''}.mp4`; };
const startOf = (day, m) => { const [y, mo, d] = day.split('-').map(Number); return new Date(y, mo - 1, d, +m[1], +m[2], +m[3]).getTime(); };

class HomeCam {
  /** o: { root(): folder, keep(): { days, gb }, onChange(), free()? } */
  constructor(o) { this.o = o; this.busy = 0; }
  async free() { if (this.o.free) return this.o.free(); try { const st = await fsp.statfs(await up(this.root)); return st.bavail * st.bsize; } catch { return Infinity; } }
  get root() { return path.join(this.o.root(), 'Home camera'); }

  /** Saves one clip from the phone. Answers { ok } only when all of it is on the disk and unchanged. */
  async receive(req, cam, { start, ms, sha }) {
    const size = Number(req.headers['content-length']);
    if (!(start > 1.5e12 && start < Date.now() + 864e5) || !(ms > 0 && ms < 864e5) || !/^[0-9a-f]{64}$/.test(sha) || !(size > 0 && size <= MAX_CLIP)) return { ok: false, error: 'Bad clip' };
    if (await this.free() - size < SPARE) { await this.prune(); if (await this.free() - size < SPARE / 5) return { ok: false, full: true, error: 'The PC is almost full, so the camera’s recordings wait on the phone.' }; }
    const dir = path.join(this.root, safe(cam), dayOf(start));
    await fsp.mkdir(dir, { recursive: true });
    const part = path.join(dir, `${start}-${crypto.randomBytes(4).toString('hex')}.part`);
    const sum = crypto.createHash('sha256'); let got = 0;
    this.busy++;
    try {
      await pipeline(req, new Transform({ transform(c, _e, cb) { got += c.length; sum.update(c); cb(got > size ? new Error('Too long') : null, c); } }), fs.createWriteStream(part, { flush: true }));
      if (got !== size || sum.digest('hex') !== sha) return { ok: false, error: 'The clip did not arrive whole' };
      let to = '';
      for (let n = 0; ; n++) {
        to = path.join(dir, nameOf(start, ms, n));
        const st = await fsp.stat(to).catch(() => null);
        if (!st) break;
        // The phone didn't hear our yes and sent it again.
        if (st.size === size && await hashOf(to) === sha) { await fsp.unlink(part); return { ok: true, again: true }; }
      }
      await fsp.rename(part, to);
      this.o.onChange?.();
      this.prune().catch(() => {});
      return { ok: true };
    } catch (e) { return { ok: false, full: e.code === 'ENOSPC', error: e.code === 'ENOSPC' ? 'The PC is almost full, so the camera’s recordings wait on the phone.' : 'Couldn’t save the clip' }; }
    finally { this.busy--; await fsp.unlink(part).catch(() => {}); }
  }

  /** Every clip here, oldest first: { cam, day, start, s, size, file }. */
  async all() {
    const out = [];
    for (const cam of await dirs(this.root)) for (const day of await dirs(path.join(this.root, cam))) {
      if (!DAY.test(day)) continue;
      const dir = path.join(this.root, cam, day);
      for (const f of await fsp.readdir(dir).catch(() => [])) {
        const m = FILE.exec(f); if (!m) continue;
        const st = await fsp.stat(path.join(dir, f)).catch(() => null);
        if (st?.isFile()) out.push({ cam, day, start: startOf(day, m), s: +m[4], size: st.size, file: path.join(dir, f) });
      }
    }
    return out.sort((a, b) => a.start - b.start);
  }

  async overview() {
    const cams = {}; let bytes = 0;
    for (const c of await this.all()) { bytes += c.size; const x = (cams[c.cam] ||= {}); const d = (x[c.day] ||= { day: c.day, clips: 0, s: 0, size: 0 }); d.clips++; d.s += c.s; d.size += c.size; }
    const free = await this.free();
    return { dir: this.root, bytes, free, cams: Object.entries(cams).map(([name, days]) => ({ name, days: Object.values(days).sort((a, b) => (a.day < b.day ? 1 : -1)) })) };
  }
  async day(cam, day) { return (await this.all()).filter((c) => c.cam === cam && c.day === day); }

  /** Is this one of our clips? (for playing and deleting) */
  own(file) {
    const rel = path.relative(this.root, path.resolve(String(file))).split(path.sep);
    return rel.length === 3 && rel[0] !== '..' && DAY.test(rel[1]) && FILE.test(rel[2]);
  }
  /** A picture taken from the live view. Kept apart from the clips and never deleted by itself. */
  async photo(cam, jpg) {
    const b = Buffer.from(jpg || []); if (safe(cam) !== cam || b.length > 2e7 || b[0] !== 0xff || b[1] !== 0xd8) throw new Error('Not a photo');
    const dir = path.join(this.root, cam, 'Photos'), t = Date.now(); await fsp.mkdir(dir, { recursive: true });
    const base = `${dayOf(t)} ${nameOf(t, 0).slice(0, 8)}`;
    for (let n = 0; ; n++) { const to = path.join(dir, `${base}${n ? ` ${n}` : ''}.jpg`); try { await fsp.writeFile(to, b, { flag: 'wx' }); return to; } catch (e) { if (e.code !== 'EEXIST') throw e; } }
  }
  async remove(cam, day) {
    if (!DAY.test(day) || safe(cam) !== cam) throw new Error('Not a day of this camera');
    for (const c of await this.day(cam, day)) await fsp.unlink(c.file).catch(() => {});
    await tidy(path.join(this.root, cam, day)); this.o.onChange?.();
  }

  /** Removes what is too old, then the oldest until it fits. */
  async prune(now = Date.now()) {
    if (this.pruning) return this.pruning;
    return (this.pruning = (async () => {
      const { days, gb } = this.o.keep(); const list = await this.all(); let bytes = list.reduce((a, c) => a + c.size, 0), gone = 0;
      let spare = await this.free();
      const old = days > 0 ? now - days * 864e5 : 0;
      for (const c of list) {
        if (!(c.start < old || (gb > 0 && bytes > gb * 1e9) || spare < SPARE)) continue;
        try { await fsp.unlink(c.file); bytes -= c.size; spare += c.size; gone++; await tidy(path.dirname(c.file)); } catch {} // (being watched: next time)
      }
      if (gone) this.o.onChange?.();
      return gone;
    })().finally(() => { this.pruning = null; }));
  }
}
const dirs = async (d) => (await fsp.readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => e.name);
const tidy = (d) => fsp.rmdir(d).catch(() => {}); // only when empty
const up = async (d) => { for (;;) { if (fs.existsSync(d)) return d; const p = path.dirname(d); if (p === d) return d; d = p; } };
const hashOf = async (f) => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(f)) h.update(c); return h.digest('hex'); };

module.exports = { HomeCam, safe, dayOf, nameOf };
