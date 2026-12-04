// Roz ka hisab, the PC side. The register (hisab.json) lives on this PC; the PC page and the
// phones send small changes, the PC applies them and sends the whole register to everyone.
// Bills print on the PC's printer or save as a PDF. Nothing is sent to the internet.
const crypto = require('node:crypto');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const H = require('./web/hisab.js');

function setupHisab({ web, push, settings, load, save, docsDir }) {
  let h = H.sanitize(load('hisab.json', H.empty()));
  let saveTimer = null;
  const persist = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => save('hisab.json', h), 250); };
  const me = () => settings().deviceName || 'PC';
  const clients = () => web()?.clientList() || [];
  const state = () => ({ h, pc: me() });

  function change(op, who) {
    const r = H.applyOp(h, op, who, Date.now(), () => crypto.randomBytes(6).toString('hex'));
    if (r.error) throw new Error(r.error);
    if (r.changed) {
      h = r.h;
      persist();
      const w = web();
      for (const c of clients()) w?.sendPhone(c.id, { type: 'hisab-state', h });
      push('hisab', { type: 'state', h });
    }
    return h;
  }

  const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
  function pdfName(sids, month) {
    const names = sids.map((id) => h.services.find((s) => s.id === id)?.name).filter(Boolean);
    return `${safeName(names.length === 1 ? names[0] : 'Bills')} ${month}.pdf`;
  }
  function check(sids, month) {
    if (!H.isMonth(month)) throw new Error('Pick a month');
    const ok = (Array.isArray(sids) ? sids : []).filter((id) => h.services.some((s) => s.id === id));
    if (!ok.length) throw new Error('Nothing to print');
    return ok;
  }

  /** A hidden window with the bill in it (from a temp file, scripts off). */
  async function billWindow(sids, month, lang) {
    const { BrowserWindow } = require('electron');
    const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'dw-hisab-'));
    const file = path.join(dir, 'bill.html');
    await fsp.writeFile(file, H.billHtml(h, sids, month, Date.now(), { lang, home: '' }));
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false } });
    await w.loadFile(file);
    const done = () => { try { w.destroy(); } catch {} fsp.rm(dir, { recursive: true, force: true }).catch(() => {}); };
    return { w, done };
  }

  /** Saves the bill as a PDF. file = where (else asks with the save dialog on the PC). */
  async function savePdf({ sids, month, lang, file, parent }) {
    sids = check(sids, month);
    let target = file;
    if (!target) {
      const { dialog, BrowserWindow } = require('electron');
      const dir = docsDir();
      await fsp.mkdir(dir, { recursive: true }).catch(() => {});
      const r = await dialog.showSaveDialog(parent ? BrowserWindow.fromWebContents(parent) : undefined, {
        title: 'Save bill as PDF', defaultPath: path.join(dir, pdfName(sids, month)), filters: [{ name: 'PDF', extensions: ['pdf'] }],
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      target = r.filePath;
    }
    const { w, done } = await billWindow(sids, month, lang);
    try {
      const pdf = await w.webContents.printToPDF({ printBackground: true, pageSize: 'A5', margins: { marginType: 'none' } });
      await fsp.mkdir(path.dirname(target), { recursive: true });
      await fsp.writeFile(target, pdf);
      return { ok: true, path: target, bytes: pdf.length };
    } finally { done(); }
  }

  /** Prints the bill with the PC's print dialog (pick printer, copies, "Save as PDF"). */
  async function print({ sids, month, lang }) {
    sids = check(sids, month);
    const { w, done } = await billWindow(sids, month, lang);
    return new Promise((resolve) => {
      w.webContents.print({ silent: false, printBackground: true, pageSize: 'A5' }, (ok, why) => {
        setTimeout(done, 2000);
        resolve(ok ? { ok: true } : { ok: false, error: why === 'cancelled' ? '' : why || 'The printer didn’t take the job' });
      });
    });
  }

  // ---- from a phone (POST /api/phone {type:'hisab'}) ----
  async function onPhone(m) {
    const d = m?.data && typeof m.data === 'object' ? m.data : {};
    const from = { id: m.from.id, name: m.from.name };
    const reply = (x) => web()?.sendPhone(from.id, { type: 'hisab-reply', rid: String(d.rid || ''), ...x });
    try {
      if (d.op === 'state') reply({ ok: true, h, pc: me() });
      else if (d.op === 'change') reply({ ok: true, h: change(d.change, from.name) });
      else if (d.op === 'pdf') {
        // Saved straight into Documents\DropWave Bills on the PC (no dialog: nobody is at the PC).
        const sids = check(d.sids, d.month);
        let file = path.join(docsDir(), pdfName(sids, d.month));
        for (let i = 2; fs.existsSync(file) && i < 50; i++) file = file.replace(/( \(\d+\))?\.pdf$/, ` (${i}).pdf`);
        const r = await savePdf({ sids, month: d.month, lang: H.langOf(d.lang), file });
        push('hisab', { type: 'saved', path: r.path, from: from.name });
        reply({ ok: true, name: path.basename(r.path), pc: me() });
      } else reply({ ok: false, error: 'This PC’s DropWave needs an update for that' });
    } catch (e) { reply({ ok: false, error: e.message, h }); }
  }

  function register() {
    const { ipcMain, shell } = require('electron');
    ipcMain.handle('hisab:state', () => state());
    ipcMain.handle('hisab:change', (_e, op) => change(op, me()));
    ipcMain.handle('hisab:print', (_e, o) => print(o || {}));
    ipcMain.handle('hisab:pdf', async (e, o) => {
      const testDir = process.env.DROPWAVE_PROFILE && process.env.DROPWAVE_DOCS_TEST_DIR;
      const r = await savePdf({ ...(o || {}), file: testDir ? path.join(testDir, pdfName(check(o?.sids, o?.month), o.month)) : null, parent: e.sender });
      if (r.ok && !testDir) shell.showItemInFolder(r.path);
      return r;
    });
  }

  return { register, onPhone, change, state, savePdf };
}

module.exports = { setupHisab };
