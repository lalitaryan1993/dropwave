// PDF pages as pictures, in the page (pdf.js): thumbnails for the File tools and the page pictures
// the strong compress rebuilds a PDF from. Nothing uploaded.
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

/** Opens a PDF for drawing (pdf.js takes the buffer, so it gets a copy). */
export async function openPdf(u8) {
  try { return await pdfjs.getDocument({ data: u8.slice(), isEvalSupported: false }).promise; }
  catch (e) {
    if (e?.name === 'PasswordException') throw new Error('This PDF is locked with a password. Open it, save a copy without the lock, then try again.');
    throw new Error('This PDF could not be opened. It may be damaged.');
  }
}

/**
 * Draws page i (0-based). o: { width } (pixels wide) or { dpi }. Returns a canvas plus the page's
 * size in points (pw, ph) as it shows (rotation included).
 */
export async function drawPage(doc, i, o = {}) {
  const page = await doc.getPage(i + 1);
  const base = page.getViewport({ scale: 1 });
  const scale = o.width ? o.width / base.width : (o.dpi || 96) / 72;
  const vp = page.getViewport({ scale });
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(vp.width)); c.height = Math.max(1, Math.round(vp.height));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: g, viewport: vp }).promise;
  page.cleanup();
  return { canvas: c, pw: base.width, ph: base.height };
}

/** A small JPEG of a page as a data URL. */
export async function pageThumb(doc, i, width = 160) {
  const { canvas } = await drawPage(doc, i, { width });
  return canvas.toDataURL('image/jpeg', 0.72);
}

/** First-page thumbnail of a PDF file (for file cards). */
export async function pdfThumb(file, width = 96) {
  const doc = await openPdf(new Uint8Array(await file.arrayBuffer()));
  try { return { thumb: await pageThumb(doc, 0, width), pages: doc.numPages }; } finally { doc.destroy(); }
}

const toJpeg = (canvas, quality) => new Promise((res, rej) => canvas.toBlob((b) => (b ? b.arrayBuffer().then((a) => res(new Uint8Array(a))) : rej(new Error('Could not draw a page'))), 'image/jpeg', quality));

/** Every page as a JPEG at dpi, keeping each page's size. onPage(done, total). */
export async function pagesAsJpeg(u8, { dpi = 140, quality = 0.72, onPage } = {}) {
  const doc = await openPdf(u8);
  try {
    const out = [];
    for (let i = 0; i < doc.numPages; i++) {
      const { canvas, pw, ph } = await drawPage(doc, i, { dpi });
      out.push({ data: await toJpeg(canvas, quality), type: 'jpg', w: canvas.width, h: canvas.height, pw, ph });
      canvas.width = canvas.height = 0;
      onPage?.(i + 1, doc.numPages);
    }
    return out;
  } finally { doc.destroy(); }
}
