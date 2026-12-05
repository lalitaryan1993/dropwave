// File tools, the PC side: the tools themselves run in the page (no upload). This saves what they
// make (Save dialog, Downloads by default), puts files somewhere a phone can be sent them from,
// reads a recent file back by its path, and unpacks a ZIP into a folder.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const MAX = 2 * 1024 * 1024 * 1024; // 2 GB: bigger than any file the tools make in memory
const cleanName = (n) => String(n || 'file').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 180) || 'file';
const bytesOf = (d) => (d instanceof Uint8Array ? Buffer.from(d.buffer, d.byteOffset, d.byteLength) : Buffer.from(d || []));

/** "name.pdf", or "name (2).pdf" when that's taken. */
function freeName(dir, name) {
  let p = path.join(dir, name);
  const ext = path.extname(name), base = name.slice(0, name.length - ext.length);
  for (let i = 2; fs.existsSync(p) && i < 1000; i++) p = path.join(dir, `${base} (${i})${ext}`);
  return p;
}

function setupKit({ app, tempDir = () => path.join(os.tmpdir(), 'dropwave-kit') }) {
  const recentPaths = new Set(); // paths the page may read back (files it was given or saved)

  async function save(win, name, data, { dialogFn, testDir } = {}) {
    const buf = bytesOf(data);
    if (buf.length > MAX) throw new Error('That file is too big to save from here');
    name = cleanName(name);
    let target;
    if (testDir) target = freeName(testDir, name);
    else {
      const r = await dialogFn(win, { title: 'Save', defaultPath: path.join(app.getPath('downloads'), name) });
      if (r.canceled || !r.filePath) return null;
      target = r.filePath;
    }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, buf);
    recentPaths.add(target);
    return target;
  }

  /** Writes files into a folder (the unzip): names made safe, nothing overwritten. */
  async function saveAll(dir, files) {
    const root = path.resolve(dir);
    const out = [];
    for (const f of files) {
      const rel = String(f.name).split('/').map(cleanName).join(path.sep);
      const p = path.resolve(root, rel);
      if (!p.startsWith(root + path.sep)) continue; // never outside the folder
      await fsp.mkdir(path.dirname(p), { recursive: true });
      const t = freeName(path.dirname(p), path.basename(p));
      await fsp.writeFile(t, bytesOf(f.data));
      out.push(t);
    }
    return out;
  }

  /** A made file in the temp folder, so it can be sent to a phone like any other file. */
  async function temp(name, data) {
    const dir = path.join(tempDir(), String(Date.now()));
    await fsp.mkdir(dir, { recursive: true });
    const p = path.join(dir, cleanName(name));
    await fsp.writeFile(p, bytesOf(data));
    return p;
  }

  async function read(p) {
    if (typeof p !== 'string' || !path.isAbsolute(p)) throw new Error('No file');
    const st = await fsp.stat(p).catch(() => null);
    if (!st || !st.isFile()) throw new Error('That file isn’t there any more');
    if (st.size > 512 * 1024 * 1024) throw new Error('That file is too big to open in the tools (over 512 MB)');
    return { name: path.basename(p), size: st.size, data: await fsp.readFile(p) };
  }

  function register() {
    const { ipcMain, dialog, shell, BrowserWindow } = require('electron');
    const testDir = () => (process.env.DROPWAVE_PROFILE && process.env.DROPWAVE_DOCS_TEST_DIR) || null;
    ipcMain.handle('kit:save', (e, name, data) => save(BrowserWindow.fromWebContents(e.sender), name, data, { dialogFn: dialog.showSaveDialog, testDir: testDir() }));
    ipcMain.handle('kit:saveAll', async (e, files, folderName) => {
      let dir = testDir();
      if (!dir) {
        const r = await dialog.showOpenDialog(BrowserWindow.fromWebContents(e.sender), { title: 'Unpack into…', defaultPath: app.getPath('downloads'), properties: ['openDirectory', 'createDirectory'] });
        if (r.canceled || !r.filePaths[0]) return null;
        dir = r.filePaths[0];
      }
      const into = folderName ? freeName(dir, cleanName(folderName)) : dir;
      const paths = await saveAll(into, files || []);
      return { dir: into, count: paths.length };
    });
    ipcMain.handle('kit:temp', (_e, name, data) => temp(name, data));
    ipcMain.handle('kit:read', (_e, p) => read(p));
    ipcMain.handle('kit:show', (_e, p) => { if (typeof p === 'string' && p && fs.existsSync(p)) shell.showItemInFolder(p); });
    ipcMain.handle('kit:open', (_e, p) => (typeof p === 'string' && fs.existsSync(p) ? shell.openPath(p) : ''));
    // Old temp files (sent long ago) are cleared on start.
    fsp.readdir(tempDir()).then((ds) => ds.forEach((d) => { if (Date.now() - Number(d) > 86400e3) fsp.rm(path.join(tempDir(), d), { recursive: true, force: true }).catch(() => {}); })).catch(() => {});
  }

  return { register, save, saveAll, temp, read };
}

module.exports = { setupKit, freeName, cleanName };
