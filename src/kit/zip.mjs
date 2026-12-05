// ZIP files, made and opened right here: no upload, no library. Deflate comes from the browser's own
// CompressionStream ('deflate-raw'), which Electron and Node both have. Used by the File tools (ZIP,
// unzip, "batch resize to a ZIP", "split PDF to a ZIP") and the tests.

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
export function crc32(u8) {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function pipe(u8, stream) {
  return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(stream)).arrayBuffer());
}
const deflate = (u8) => pipe(u8, new CompressionStream('deflate-raw'));
const inflate = (u8) => pipe(u8, new DecompressionStream('deflate-raw'));

/** Files that are already squeezed: storing them is as small and much quicker. */
const PACKED = /\.(jpe?g|png|webp|gif|heic|avif|mp4|mov|mkv|webm|mp3|m4a|aac|ogg|opus|zip|rar|7z|gz|apk|docx|xlsx|pptx)$/i;

function dosTime(d) {
  const t = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const day = ((Math.max(1980, d.getFullYear()) - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  return [t, day];
}

/** Two files can't share a name in one ZIP: "photo.jpg", "photo (2).jpg"… */
export function uniqueNames(names) {
  const seen = new Set();
  return names.map((n) => {
    let name = String(n || 'file').replace(/\\/g, '/').replace(/^\/+/, '').replace(/(^|\/)\.\.(\/|$)/g, '$1') || 'file';
    if (!seen.has(name.toLowerCase())) { seen.add(name.toLowerCase()); return name; }
    const dot = name.lastIndexOf('.');
    const [base, ext] = dot > 0 && dot > name.lastIndexOf('/') ? [name.slice(0, dot), name.slice(dot)] : [name, ''];
    for (let i = 2; ; i++) {
      const c = `${base} (${i})${ext}`;
      if (!seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); return c; }
    }
  });
}

/**
 * Makes a ZIP. files: [{ name, data: Uint8Array, date? }]. onProgress(done, total) after each file.
 * Returns a Uint8Array. Names are UTF-8 (Hindi names open fine in Windows Explorer).
 */
export async function makeZip(files, { level = 'normal', onProgress } = {}) {
  const enc = new TextEncoder();
  const names = uniqueNames(files.map((f) => f.name));
  const parts = [], central = [];
  let offset = 0;
  for (let i = 0; i < files.length; i++) {
    const data = files[i].data instanceof Uint8Array ? files[i].data : new Uint8Array(files[i].data);
    if (data.length > 0x7fffffff) throw new Error(`${names[i]} is too big for a ZIP here (over 2 GB)`);
    const name = enc.encode(names[i]);
    const crc = crc32(data);
    let method = 0, body = data;
    if (level !== 'store' && data.length > 64 && !PACKED.test(names[i])) {
      const z = await deflate(data);
      if (z.length < data.length) { method = 8; body = z; }
    }
    const [t, d] = dosTime(files[i].date ? new Date(files[i].date) : new Date());
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
    local.setUint16(8, method, true); local.setUint16(10, t, true); local.setUint16(12, d, true);
    local.setUint32(14, crc, true); local.setUint32(18, body.length, true); local.setUint32(22, data.length, true);
    local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
    parts.push(new Uint8Array(local.buffer), name, body);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 0x031e, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint16(10, method, true); c.setUint16(12, t, true); c.setUint16(14, d, true);
    c.setUint32(16, crc, true); c.setUint32(20, body.length, true); c.setUint32(24, data.length, true);
    c.setUint16(28, name.length, true); c.setUint32(38, 0o100644 << 16, true); c.setUint32(42, offset, true);
    central.push(new Uint8Array(c.buffer), name);
    offset += 30 + name.length + body.length;
    if (offset > 0xffffffff) throw new Error('The ZIP would be over 4 GB. Make two smaller ones.');
    onProgress?.(i + 1, files.length);
  }
  const cdSize = central.reduce((a, p) => a + p.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  const all = [...parts, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(all.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

/**
 * Opens a ZIP: [{ name, size, packed, dir, date, read() → Uint8Array }]. Folders are listed too
 * (dir: true). Throws a plain-words error for files it can't open (locked with a password, broken).
 */
export function readZip(u8) {
  const v = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let e = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
  if (e < 0) throw new Error('This isn’t a ZIP file, or it’s broken');
  const count = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  if (p === 0xffffffff || count === 0xffff) throw new Error('This ZIP is over 4 GB: open it with Windows instead');
  const utf8 = new TextDecoder('utf-8'), latin = new TextDecoder('latin1');
  const out = [];
  for (let i = 0; i < count; i++) {
    if (p + 46 > u8.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('This ZIP is broken');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true);
    const t = v.getUint16(p + 12, true), d = v.getUint16(p + 14, true);
    const csize = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    const nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true);
    const at = v.getUint32(p + 42, true);
    const raw = u8.subarray(p + 46, p + 46 + nlen);
    const name = (flags & 0x0800 ? utf8 : latin).decode(raw).replace(/\\/g, '/');
    p += 46 + nlen + xlen + clen;
    const dir = name.endsWith('/');
    const date = new Date(((d >> 9) & 127) + 1980, ((d >> 5) & 15) - 1, d & 31, (t >> 11) & 31, (t >> 5) & 63, (t & 31) * 2);
    out.push({
      name, size, packed: csize, dir, date, locked: !!(flags & 1),
      async read() {
        if (flags & 1) throw new Error(`“${name}” is locked with a password`);
        const ln = v.getUint16(at + 26, true), lx = v.getUint16(at + 28, true);
        const body = u8.subarray(at + 30 + ln + lx, at + 30 + ln + lx + csize);
        let data;
        if (method === 0) data = body.slice();
        else if (method === 8) data = await inflate(body);
        else throw new Error(`“${name}” uses a kind of packing DropWave can’t open`);
        if (crc32(data) !== v.getUint32(at + 14, true) && !(flags & 8)) throw new Error(`“${name}” is damaged inside the ZIP`);
        return data;
      },
    });
  }
  return out;
}

/** A name that's safe as a Windows file inside a folder (no "..", no drive letters, no bad characters). */
export function safePath(name) {
  return String(name).split('/').filter((s) => s && s !== '.' && s !== '..')
    .map((s) => s.replace(/[<>:"|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || '_').join('/');
}
