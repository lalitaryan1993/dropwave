// What a photo says about you, and taking it out: the place it was taken (GPS), the phone, the date.
// JPEGs are cleaned without re-saving the picture (the hidden blocks are cut out, the picture bytes
// stay the same), so nothing gets blurrier. PNGs lose their text and EXIF chunks. No DOM; tested in Node.

const u16 = (b, o, le) => (le ? b[o] | (b[o + 1] << 8) : (b[o] << 8) | b[o + 1]);
const u32 = (b, o, le) => (le ? (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0 : ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0);
const ascii = (b, o, n) => String.fromCharCode(...b.subarray(o, o + n)).replace(/\0+$/, '').trim();

export const isJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8;
export const isPng = (b) => b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;

/** Reads the EXIF (TIFF) block: { gps, make, model, date, orientation }. */
function readTiff(b, start, end) {
  const out = { gps: false, make: '', model: '', date: '', orientation: 1 };
  if (end - start < 8) return out;
  const le = b[start] === 0x49;
  const ifd = (off, fn) => {
    const at = start + off;
    if (at + 2 > end) return;
    const n = u16(b, at, le);
    for (let i = 0; i < n && at + 2 + i * 12 + 12 <= end; i++) {
      const e = at + 2 + i * 12;
      fn(u16(b, e, le), u16(b, e + 2, le), u32(b, e + 4, le), e + 8);
    }
  };
  const str = (count, valAt) => (count <= 4 ? ascii(b, valAt, count) : (start + u32(b, valAt, le) + count <= end ? ascii(b, start + u32(b, valAt, le), count) : ''));
  ifd(u32(b, start + 4, le), (tag, type, count, valAt) => {
    if (tag === 0x8825) { // GPS block: only "real" if it holds a latitude
      ifd(u32(b, valAt, le), (t) => { if (t === 2 || t === 4) out.gps = true; });
    } else if (tag === 0x010f) out.make = str(count, valAt);
    else if (tag === 0x0110) out.model = str(count, valAt);
    else if (tag === 0x0132) out.date = str(count, valAt);
    else if (tag === 0x0112) out.orientation = u16(b, valAt, le);
  });
  return out;
}

/** What's hidden in a photo: { gps, camera, date, orientation, blocks } (blocks = bytes that can go). */
export function inspect(b) {
  const r = { gps: false, camera: '', date: '', orientation: 1, blocks: 0 };
  if (isJpeg(b)) {
    let o = 2;
    while (o + 4 <= b.length && b[o] === 0xff) {
      const m = b[o + 1];
      if (m === 0xda || m === 0xd9) break; // the picture starts
      const len = u16(b, o + 2, false);
      if (m === 0xe1 && ascii(b, o + 4, 4) === 'Exif') {
        const t = readTiff(b, o + 10, o + 2 + len);
        Object.assign(r, { gps: r.gps || t.gps, date: t.date || r.date, orientation: t.orientation });
        r.camera = [t.make, t.model.startsWith(t.make) ? t.model.slice(t.make.length).trim() : t.model].filter(Boolean).join(' ');
      }
      if (m === 0xe1 || m === 0xed || (m >= 0xe3 && m <= 0xef) || m === 0xfe) r.blocks += len + 2;
      o += 2 + len;
    }
  } else if (isPng(b)) {
    let o = 8;
    while (o + 12 <= b.length) {
      const len = u32(b, o, false), type = ascii(b, o + 4, 4);
      if (type === 'eXIf') { const t = readTiff(b, o + 8, o + 8 + len); Object.assign(r, { gps: t.gps, date: t.date }); r.camera = [t.make, t.model].filter(Boolean).join(' '); }
      if (/^(eXIf|tEXt|iTXt|zTXt|tIME)$/.test(type)) r.blocks += len + 12;
      if (type === 'IEND') break;
      o += len + 12;
    }
  }
  return r;
}

/**
 * Takes out the place, the phone and the other hidden data. JPEG: the APP1 (EXIF, XMP), APP13
 * (Photoshop), other APPn and comment blocks go; JFIF, colour profile (APP2) and the picture stay.
 * Returns { data, removed (bytes), turned } — turned = the photo relied on an EXIF rotation, so the
 * caller should re-save it upright with a canvas instead (else it would show sideways).
 */
export function strip(b) {
  if (isJpeg(b)) {
    const info = inspect(b);
    const parts = [b.subarray(0, 2)];
    let o = 2, removed = 0;
    while (o + 4 <= b.length && b[o] === 0xff) {
      const m = b[o + 1];
      if (m === 0xda) break;
      const len = u16(b, o + 2, false);
      const drop = m === 0xe1 || m === 0xed || m === 0xfe || (m >= 0xe3 && m <= 0xef);
      if (drop) removed += len + 2; else parts.push(b.subarray(o, o + 2 + len));
      o += 2 + len;
    }
    parts.push(b.subarray(o));
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let k = 0;
    for (const p of parts) { out.set(p, k); k += p.length; }
    return { data: out, removed, turned: info.orientation > 1 };
  }
  if (isPng(b)) {
    const parts = [b.subarray(0, 8)];
    let o = 8, removed = 0;
    while (o + 12 <= b.length) {
      const len = u32(b, o, false), type = ascii(b, o + 4, 4);
      const chunk = b.subarray(o, o + len + 12);
      if (/^(eXIf|tEXt|iTXt|zTXt|tIME)$/.test(type)) removed += chunk.length; else parts.push(chunk);
      o += len + 12;
      if (type === 'IEND') break;
    }
    const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let k = 0;
    for (const p of parts) { out.set(p, k); k += p.length; }
    return { data: out, removed, turned: false };
  }
  return { data: b, removed: 0, turned: false, unsupported: true };
}
