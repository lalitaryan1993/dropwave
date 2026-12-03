'use strict';
// Dependency-free streaming ZIP writer (STORE only, ZIP64 aware).
// CRC is computed while streaming and patched into the local header afterwards,
// so no data descriptors are needed and every entry's sizes are known up front.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const U32 = 0xFFFFFFFF;
const U16 = 0xFFFF;

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

// Pass the previous return value as `prev` to continue a running CRC.
function crc32(buf, prev = 0) {
  if (typeof buf === 'string') buf = Buffer.from(buf, 'utf8');
  let c = (prev ^ U32) >>> 0;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ U32) >>> 0;
}

function dosDateTime(d) {
  let y = d.getFullYear();
  if (y < 1980) return { date: (1 << 5) | 1, time: 0 };
  if (y > 2107) y = 2107;
  return {
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
  };
}

// Info-ZIP Unicode Path extra field (0x7075): some readers (libarchive/bsdtar on Windows)
// ignore the UTF-8 flag and need this to decode non-ASCII names.
function unicodePathExtra(nameBuf) {
  if (!nameBuf.some((b) => b > 127)) return Buffer.alloc(0);
  const h = Buffer.alloc(9);
  h.writeUInt16LE(0x7075, 0);
  h.writeUInt16LE(5 + nameBuf.length, 2);
  h.writeUInt8(1, 4);
  h.writeUInt32LE(crc32(nameBuf), 5);
  return Buffer.concat([h, nameBuf]);
}

function abortError() {
  const e = new Error('Zip aborted');
  e.name = 'AbortError';
  return e;
}

async function writeAt(fh, buf, pos) {
  let off = 0;
  while (off < buf.length) {
    const { bytesWritten } = await fh.write(buf, off, buf.length - off, pos + off);
    off += bytesWritten;
  }
}

async function writeZip(outFile, entries, opts = {}) {
  const { onProgress, signal, forceZip64 = false } = opts;
  if (signal && signal.aborted) throw abortError();

  // Stat everything first; skip missing / non-file sources.
  const items = [];
  let totalBytes = 0;
  for (const e of entries || []) {
    let st;
    try { st = await fsp.stat(e.path); } catch { continue; }
    if (!st.isFile()) continue;
    const name = String(e.name).replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBuf = Buffer.from(name, 'utf8');
    items.push({ src: e.path, nameBuf, uniExtra: unicodePathExtra(nameBuf), size: st.size, mtime: st.mtime });
    totalBytes += st.size;
  }

  await fsp.mkdir(path.dirname(path.resolve(outFile)), { recursive: true });
  const fh = await fsp.open(outFile, 'w');
  let pos = 0;
  let done = 0;
  let lastProgress = 0;
  const progress = (final) => {
    if (!onProgress) return;
    const now = Date.now();
    if (final || now - lastProgress >= 200) {
      lastProgress = now;
      try { onProgress(done, totalBytes); } catch { /* ignore */ }
    }
  };

  try {
    const central = [];
    let bytes = 0;

    for (const it of items) {
      if (signal && signal.aborted) throw abortError();
      const z64 = forceZip64 || it.size >= U32;
      const { date, time } = dosDateTime(it.mtime);
      const offset = pos;

      // Local header (sizes are known up front; only the CRC is patched afterwards)
      const z64Extra = z64 ? Buffer.alloc(20) : Buffer.alloc(0);
      const extra = Buffer.concat([z64Extra, it.uniExtra]);
      if (z64) {
        z64Extra.writeUInt16LE(0x0001, 0);
        z64Extra.writeUInt16LE(16, 2);
        z64Extra.writeBigUInt64LE(BigInt(it.size), 4);
        z64Extra.writeBigUInt64LE(BigInt(it.size), 12);
        z64Extra.copy(extra, 0);
      }
      const lh = Buffer.alloc(30);
      lh.writeUInt32LE(0x04034b50, 0);
      lh.writeUInt16LE(z64 ? 45 : 20, 4);
      lh.writeUInt16LE(0x0800, 6); // UTF-8 names
      lh.writeUInt16LE(0, 8); // STORE
      lh.writeUInt16LE(time, 10);
      lh.writeUInt16LE(date, 12);
      lh.writeUInt32LE(0, 14); // CRC patched later
      lh.writeUInt32LE(z64 ? U32 : it.size, 18);
      lh.writeUInt32LE(z64 ? U32 : it.size, 22);
      lh.writeUInt16LE(it.nameBuf.length, 26);
      lh.writeUInt16LE(extra.length, 28);
      await writeAt(fh, Buffer.concat([lh, it.nameBuf, extra]), pos);
      pos += lh.length + it.nameBuf.length + extra.length;

      // Data
      let crc = 0;
      let n = 0;
      const rs = fs.createReadStream(it.src, { highWaterMark: 1024 * 1024 });
      try {
        for await (const chunk of rs) {
          if (signal && signal.aborted) throw abortError();
          crc = crc32(chunk, crc);
          await writeAt(fh, chunk, pos);
          pos += chunk.length;
          n += chunk.length;
          done += chunk.length;
          progress(false);
        }
      } finally {
        rs.destroy();
      }
      if (n !== it.size) throw new Error('File changed while zipping: ' + it.src);

      const c4 = Buffer.alloc(4);
      c4.writeUInt32LE(crc, 0);
      await writeAt(fh, c4, offset + 14);

      central.push({ it, z64, crc, offset, date, time });
      bytes += n;
    }

    // Central directory
    const cdStart = pos;
    const parts = [];
    for (const c of central) {
      const offZ64 = forceZip64 || c.offset >= U32;
      const fields = [];
      if (c.z64) fields.push(BigInt(c.it.size), BigInt(c.it.size));
      if (offZ64) fields.push(BigInt(c.offset));
      let extra = Buffer.alloc(0);
      if (fields.length) {
        extra = Buffer.alloc(4 + fields.length * 8);
        extra.writeUInt16LE(0x0001, 0);
        extra.writeUInt16LE(fields.length * 8, 2);
        fields.forEach((v, i) => extra.writeBigUInt64LE(v, 4 + i * 8));
      }
      extra = Buffer.concat([extra, c.it.uniExtra]);
      const ver = fields.length ? 45 : 20;
      const ch = Buffer.alloc(46);
      ch.writeUInt32LE(0x02014b50, 0);
      ch.writeUInt16LE(ver, 4); // made by
      ch.writeUInt16LE(ver, 6); // needed
      ch.writeUInt16LE(0x0800, 8);
      ch.writeUInt16LE(0, 10);
      ch.writeUInt16LE(c.time, 12);
      ch.writeUInt16LE(c.date, 14);
      ch.writeUInt32LE(c.crc, 16);
      ch.writeUInt32LE(c.z64 ? U32 : c.it.size, 20);
      ch.writeUInt32LE(c.z64 ? U32 : c.it.size, 24);
      ch.writeUInt16LE(c.it.nameBuf.length, 28);
      ch.writeUInt16LE(extra.length, 30);
      // comment len, disk, internal/external attrs stay 0
      ch.writeUInt32LE(offZ64 ? U32 : c.offset, 42);
      parts.push(ch, c.it.nameBuf, extra);
    }
    const cd = Buffer.concat(parts);
    if (signal && signal.aborted) throw abortError();
    await writeAt(fh, cd, pos);
    pos += cd.length;
    const cdSize = cd.length;

    const count = central.length;
    const eocd64 = forceZip64 || count >= U16 || cdStart >= U32 || cdSize >= U32;
    if (eocd64) {
      const z = Buffer.alloc(56 + 20);
      z.writeUInt32LE(0x06064b50, 0);
      z.writeBigUInt64LE(44n, 4);
      z.writeUInt16LE(45, 12);
      z.writeUInt16LE(45, 14);
      z.writeBigUInt64LE(BigInt(count), 24);
      z.writeBigUInt64LE(BigInt(count), 32);
      z.writeBigUInt64LE(BigInt(cdSize), 40);
      z.writeBigUInt64LE(BigInt(cdStart), 48);
      z.writeUInt32LE(0x07064b50, 56);
      z.writeBigUInt64LE(BigInt(pos), 64); // offset of the zip64 EOCD record
      z.writeUInt32LE(1, 72); // total disks
      await writeAt(fh, z, pos);
      pos += z.length;
    }
    const e = Buffer.alloc(22);
    e.writeUInt32LE(0x06054b50, 0);
    e.writeUInt16LE(eocd64 ? U16 : count, 8);
    e.writeUInt16LE(eocd64 ? U16 : count, 10);
    e.writeUInt32LE(eocd64 ? U32 : cdSize, 12);
    e.writeUInt32LE(eocd64 ? U32 : cdStart, 16);
    await writeAt(fh, e, pos);

    await fh.close();
    progress(true);
    return { files: central.length, bytes };
  } catch (err) {
    try { await fh.close(); } catch { /* ignore */ }
    try { await fsp.unlink(outFile); } catch { /* ignore */ }
    throw err;
  }
}

module.exports = { writeZip, crc32 };
