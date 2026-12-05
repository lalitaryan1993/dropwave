// Exam / government form helper, the PC side: saves the resized photo or signature, and "sign a PDF
// with a finger on the phone". The PC user picks a PDF and marks where the signature goes
// (src/exam.jsx); the phone draws it (examui.js) and sends back a PNG; this file stamps it onto the
// page with pdf-lib and saves a signed copy next to the original. The original is never changed.
const { ipcMain, dialog, shell, BrowserWindow } = require('electron');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_PDF = 200 * 1024 * 1024;
const MAX_SIGN = 4 * 1024 * 1024;
const clean = (s, n = 120) => String(s ?? '').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim().slice(0, n);
const num = (v, lo, hi) => { v = Number(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo; };

/** "data:image/png;base64,…" (or a Buffer) -> PNG Buffer, or null if it isn't a PNG. */
function pngOf(x) {
  let b = null;
  if (Buffer.isBuffer(x) || x instanceof Uint8Array) b = Buffer.from(x);
  else if (typeof x === 'string') { const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(x); if (m) b = Buffer.from(m[1], 'base64'); }
  if (!b || b.length < 60 || b.length > MAX_SIGN) return null;
  return b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? b : null;
}

/**
 * Stamps a PNG onto one page. place = { page (0-based), x, y, w, h } as fractions of the page as it
 * is shown (pdf.js view: rotation applied, y down). Returns the new PDF bytes (Uint8Array).
 */
async function signPdf(bytes, png, place) {
  const { PDFDocument, pushGraphicsState, popGraphicsState, concatTransformationMatrix, drawObject } = require('pdf-lib');
  let doc;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); } catch (e) {
    if (/encrypt/i.test(String(e?.message))) throw new Error('This PDF is locked with a password. Open it, save an unlocked copy, then sign that.');
    throw new Error('This file could not be read as a PDF');
  }
  if (doc.isEncrypted) throw new Error('This PDF is locked with a password. Open it, save an unlocked copy, then sign that.');
  const pages = doc.getPages();
  const page = pages[Math.round(num(place.page, 0, pages.length - 1))];
  const img = await doc.embedPng(png);
  const box = page.getCropBox();
  const W = box.width, H = box.height, x0 = box.x, y0 = box.y;
  const rot = (((page.getRotation().angle || 0) % 360) + 360) % 360;
  // View fractions (u right, v down) -> PDF points: P = O + u*A + v*B for each page turn.
  const M = {
    0: { O: [x0, y0 + H], A: [W, 0], B: [0, -H] },
    90: { O: [x0, y0], A: [0, H], B: [W, 0] },
    180: { O: [x0 + W, y0], A: [-W, 0], B: [0, H] },
    270: { O: [x0 + W, y0 + H], A: [0, -H], B: [-W, 0] },
  }[Math.round(rot / 90) * 90 % 360];
  const fx = num(place.x, 0, 1), fy = num(place.y, 0, 1);
  const fw = num(place.w, 0.005, 1 - fx), fh = num(place.h, 0.005, 1 - fy);
  // The image's unit square: its bottom-left goes to the box's bottom-left in the view.
  const ox = M.O[0] + fx * M.A[0] + (fy + fh) * M.B[0];
  const oy = M.O[1] + fx * M.A[1] + (fy + fh) * M.B[1];
  const a = fw * M.A[0], b = fw * M.A[1], c = -fh * M.B[0], d = -fh * M.B[1];
  // Keep whatever the page's own drawing left in the graphics state away from the stamp.
  page.node.normalize();
  const ctx = doc.context;
  const start = ctx.register(ctx.flateStream(pushGraphicsState().toString() + '\n'));
  const end = ctx.register(ctx.flateStream(popGraphicsState().toString() + '\n'));
  page.node.wrapContentStreams(start, end);
  const name = page.node.newXObject('DWSign', img.ref);
  page.pushOperators(pushGraphicsState(), concatTransformationMatrix(a, b, c, d, ox, oy), drawObject(name), popGraphicsState());
  return doc.save({ useObjectStreams: false });
}

/** "Form.pdf" -> "Form (signed).pdf", "Form (signed 2).pdf"… a name not used yet in dir. */
async function signedName(dir, base) {
  const stem = base.replace(/\.pdf$/i, '');
  for (let i = 1; i < 500; i++) {
    const n = `${stem} (signed${i > 1 ? ` ${i}` : ''}).pdf`;
    try { await fsp.access(path.join(dir, n)); } catch { return n; }
  }
  return `${stem} (signed ${Date.now()}).pdf`;
}

function setupExam({ web, push, settings }) {
  let ask = null; // { id, phone, name } the signature the PC is waiting for
  const pdfs = new Map(); // id -> { path, name } PDFs this window opened (the renderer only gets ids)

  const winOf = (e) => BrowserWindow.fromWebContents(e.sender);
  const phones = () => (web()?.clientList() || []).filter((c) => c.kind === 'phone' || c.kind === 'tablet').map((c) => ({ id: c.id, name: c.name, kind: c.kind }));

  /** The phone answered (or gave up). Only the phone that was asked, only for the open request. */
  function gotSign(m) {
    const d = m?.data && typeof m.data === 'object' ? m.data : {};
    if (!ask || d.id !== ask.id || m.from?.id !== ask.phone) return;
    const done = ask; ask = null;
    if (d.cancel) return push('exam-sign', { id: done.id, state: 'cancelled', from: m.from.name });
    if (d.opened) { ask = done; return push('exam-sign', { id: done.id, state: 'drawing', from: m.from.name }); }
    const png = pngOf(d.png);
    if (!png) return push('exam-sign', { id: done.id, state: 'error', error: 'The phone sent something that is not a signature picture' });
    push('exam-sign', { id: done.id, state: 'done', from: m.from.name, png: `data:image/png;base64,${png.toString('base64')}`, w: num(d.w, 1, 8000), h: num(d.h, 1, 8000) });
  }

  function register() {
    ipcMain.handle('exam:phones', () => phones());
    // A resized photo / signature: Save As, starting in Downloads\DropWave\Exam.
    const imageFilter = (n) => {
      const ext = (/\.(png|webp)$/i.exec(String(n)) || [, 'jpg'])[1].toLowerCase();
      return { name: { png: 'PNG picture', webp: 'WebP picture', jpg: 'JPEG picture' }[ext], extensions: [ext] };
    };
    ipcMain.handle('exam:saveImage', async (e, name, data) => {
      const buf = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
      if (!buf.length || buf.length > 20 * 1024 * 1024) throw new Error('Nothing to save');
      const dir = path.join(settings().saveDir, 'Photo studio');
      await fsp.mkdir(dir, { recursive: true }).catch(() => {});
      const r = await dialog.showSaveDialog(winOf(e), { defaultPath: path.join(dir, clean(name) || 'photo.jpg'), filters: [imageFilter(name)] });
      if (r.canceled || !r.filePath) return null;
      await fsp.writeFile(r.filePath, buf);
      return r.filePath;
    });
    ipcMain.handle('exam:pickPdf', async (e, given) => {
      let p = typeof given === 'string' && /\.pdf$/i.test(given) ? given : null;
      if (!p) {
        const r = await dialog.showOpenDialog(winOf(e), { title: 'Pick the PDF to sign', properties: ['openFile'], filters: [{ name: 'PDF', extensions: ['pdf'] }] });
        if (r.canceled || !r.filePaths[0]) return null;
        p = r.filePaths[0];
      }
      const st = await fsp.stat(p);
      if (st.size > MAX_PDF) throw new Error('That PDF is too big (over 200 MB)');
      const id = crypto.randomBytes(8).toString('hex');
      pdfs.set(id, { path: p, name: path.basename(p) });
      const bytes = await fsp.readFile(p);
      return { id, name: path.basename(p), size: st.size, bytes: new Uint8Array(bytes) };
    });
    ipcMain.handle('exam:signAsk', (_e, phoneId, info = {}) => {
      const w = web();
      const id = crypto.randomBytes(8).toString('hex');
      const shape = num(info.shape, 0.5, 12);
      const doc = clean(info.doc, 80);
      if (!w || !w.sendPhone(String(phoneId), { type: 'sign-ask', id, doc, shape })) throw new Error('That phone is not connected right now. Open DropWave on the phone.');
      if (ask) w.sendPhone(ask.phone, { type: 'sign-cancel', id: ask.id });
      ask = { id, phone: String(phoneId) };
      return id;
    });
    ipcMain.handle('exam:signCancel', () => {
      if (ask) web()?.sendPhone(ask.phone, { type: 'sign-cancel', id: ask.id });
      ask = null;
    });
    // Save the signed copy next to the original: "Form (signed).pdf". Returns its path.
    ipcMain.handle('exam:saveSigned', async (e, pdfId, png, place, saveAs) => {
      const src = pdfs.get(String(pdfId));
      if (!src) throw new Error('Pick the PDF again');
      const sig = pngOf(png);
      if (!sig) throw new Error('No signature yet');
      const out = await signPdf(await fsp.readFile(src.path), sig, place || {});
      let target = path.join(path.dirname(src.path), await signedName(path.dirname(src.path), src.name));
      if (saveAs) {
        const r = await dialog.showSaveDialog(winOf(e), { defaultPath: target, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
        if (r.canceled || !r.filePath) return null;
        target = r.filePath;
      }
      if (path.resolve(target).toLowerCase() === path.resolve(src.path).toLowerCase()) throw new Error('Save the signed copy under a new name; the original stays as it is');
      try { await fsp.writeFile(target, out); } catch (err) {
        if (saveAs) throw err;
        // The PDF's folder may be read-only (a CD, a shared folder): fall back to Downloads\DropWave\Exam.
        const dir = path.join(settings().saveDir, 'Photo studio');
        await fsp.mkdir(dir, { recursive: true });
        target = path.join(dir, await signedName(dir, src.name));
        await fsp.writeFile(target, out);
      }
      return target;
    });
    ipcMain.handle('exam:show', (_e, p) => { if (typeof p === 'string' && p) shell.showItemInFolder(p); });
    ipcMain.handle('exam:openFile', (_e, p) => (typeof p === 'string' && /\.(pdf|jpe?g)$/i.test(p) ? shell.openPath(p) : ''));
  }

  return { register, gotSign };
}

module.exports = { setupExam, signPdf, pngOf, signedName };
