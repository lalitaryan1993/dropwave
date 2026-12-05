// PDF tools on this PC, nothing uploaded: merge, pick / split pages, rotate, pictures to PDF, and
// "rebuild from page pictures" (the strong compress). pdf-lib does the work; the page pictures for
// the strong compress come from pdf.js in the page (kit-pdf.jsx). Used by the File tools and the tests.
import { PDFDocument, degrees } from 'pdf-lib';

const load = (u8) => PDFDocument.load(u8, { ignoreEncryption: false, updateMetadata: false }).catch((e) => {
  if (/encrypt/i.test(e.message)) throw new Error('This PDF is locked with a password. Open it, save a copy without the lock, then try again.');
  throw new Error('This PDF could not be opened. It may be damaged.');
});
const finish = async (doc) => new Uint8Array(await doc.save({ useObjectStreams: true }));
const fresh = async () => { const d = await PDFDocument.create(); d.setProducer('DropWave'); d.setCreator('DropWave'); return d; };

export async function pageCount(u8) { return (await load(u8)).getPageCount(); }

/** One PDF from many, in order. parts: [Uint8Array] */
export async function merge(parts) {
  if (!parts.length) throw new Error('Add at least one PDF');
  const out = await fresh();
  for (const u8 of parts) {
    const src = await load(u8);
    for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
  }
  return finish(out);
}

/** A new PDF with only these pages (0-based, in this order; a page may repeat). */
export async function pick(u8, pages) {
  const src = await load(u8);
  const n = src.getPageCount();
  const idx = pages.filter((i) => Number.isInteger(i) && i >= 0 && i < n);
  if (!idx.length) throw new Error('Pick at least one page');
  const out = await fresh();
  for (const p of await out.copyPages(src, idx)) out.addPage(p);
  return finish(out);
}

/** Splits into several PDFs: groups = [[0,1,2],[3],…] (0-based). Returns [Uint8Array]. */
export async function split(u8, groups) {
  const out = [];
  for (const g of groups) out.push(await pick(u8, g));
  return out;
}

/** Turns pages by 90 / 180 / 270 (on top of how they're turned now). pages: 0-based, or null = all. */
export async function rotate(u8, turn, pages = null) {
  const doc = await load(u8);
  const all = doc.getPages();
  const set = pages ? new Set(pages) : null;
  all.forEach((p, i) => { if (!set || set.has(i)) p.setRotation(degrees(((p.getRotation().angle + turn) % 360 + 360) % 360)); });
  return finish(doc);
}

const PAPER = { A4: [595.28, 841.89], Letter: [612, 792] };
/**
 * Pictures to one PDF, a page each. images: [{ data: Uint8Array, type: 'jpg'|'png', w, h }].
 * paper: 'A4' | 'Letter' (picture fitted with a margin, page turned to suit) or 'fit' (page = picture).
 */
export async function imagesToPdf(images, { paper = 'A4', margin = 24 } = {}) {
  if (!images.length) throw new Error('Add at least one picture');
  const out = await fresh();
  for (const im of images) {
    const emb = im.type === 'png' ? await out.embedPng(im.data) : await out.embedJpg(im.data);
    const w = im.w || emb.width, h = im.h || emb.height;
    if (im.pw && im.ph) { // an exact page size in points (the strong compress keeps each page's size)
      const page = out.addPage([im.pw, im.ph]);
      page.drawImage(emb, { x: 0, y: 0, width: im.pw, height: im.ph });
      continue;
    }
    if (paper === 'fit') {
      // 96 dpi pictures at their real size (pixels × 0.75 = points), never smaller than a postcard.
      const s = Math.max(0.75, 300 / Math.max(w, h));
      const page = out.addPage([w * s, h * s]);
      page.drawImage(emb, { x: 0, y: 0, width: w * s, height: h * s });
      continue;
    }
    let [pw, ph] = PAPER[paper] || PAPER.A4;
    if (w > h) [pw, ph] = [ph, pw];
    const page = out.addPage([pw, ph]);
    const s = Math.min((pw - 2 * margin) / w, (ph - 2 * margin) / h);
    page.drawImage(emb, { x: (pw - w * s) / 2, y: (ph - h * s) / 2, width: w * s, height: h * s });
  }
  return finish(out);
}

/** Just saved again, tidier (object streams). Small gain, nothing lost. */
export async function tidy(u8) { return finish(await load(u8)); }
