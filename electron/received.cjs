// Received files on this PC: the list behind "Received files" in Transfers, and the
// dwfile:// protocol that lets the built-in viewer read them (and only them).
const path = require('node:path');
const fs = require('node:fs');
const { Readable } = require('node:stream');

const SCHEME = 'dwfile';
const MAX_FILES = 600;

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.jpe': 'image/jpeg', '.jfif': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.avif': 'image/avif', '.ico': 'image/x-icon', '.apng': 'image/apng',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg', '.mkv': 'video/x-matroska', '.3gp': 'video/3gpp',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.oga': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac',
  '.opus': 'audio/ogg', '.weba': 'audio/webm',
  '.pdf': 'application/pdf', '.json': 'application/json', '.mjs': 'text/javascript', '.js': 'text/javascript',
  '.vtt': 'text/vtt', '.srt': 'text/plain; charset=utf-8',
};
const mimeOf = (p) => MIME[path.extname(p).toLowerCase()] || 'text/plain; charset=utf-8';

const norm = (p) => path.resolve(String(p || '')).toLowerCase();

// Completed incoming transfers, newest first -> one entry per file that is still on disk.
function listReceived(items, { limit = MAX_FILES } = {}) {
  const out = [];
  const seen = new Set();
  const add = (file, st, t, top) => {
    const key = norm(file);
    if (seen.has(key) || out.length >= limit) return;
    seen.add(key);
    out.push({
      path: file,
      name: path.basename(file),
      // Inside a received folder: "Folder/sub/file.txt", so same-named files stay apart.
      rel: top ? path.relative(path.dirname(top), file).split(path.sep).join('/') : path.basename(file),
      size: st.size,
      mtime: st.mtimeMs,
      at: t.finishedAt || st.mtimeMs,
      from: t.from?.name || '',
      tid: t.id,
    });
  };
  const walk = (dir, t, top, depth) => {
    if (depth > 8 || out.length >= limit) return;
    let ents = [];
    try { ents = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    ents.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    for (const e of ents) {
      if (out.length >= limit) return;
      if (e.name.endsWith('.dwpart') || e.name.startsWith('.')) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p, t, top, depth + 1);
      else if (e.isFile()) { try { add(p, fs.statSync(p), t, top); } catch { /* gone */ } }
    }
  };
  for (const t of items || []) {
    if (t.direction !== 'in' || t.status !== 'completed' || !Array.isArray(t.savedTo)) continue;
    for (const p of t.savedTo) {
      let st;
      try { st = fs.statSync(p); } catch { continue; }
      if (st.isDirectory()) walk(p, t, p, 0);
      else if (st.isFile()) add(p, st, t, null);
    }
    if (out.length >= limit) break;
  }
  return out;
}

// Is `file` one of the received files (the file itself or inside a received folder)?
function isReceived(items, file) {
  const f = norm(file);
  for (const t of items || []) {
    if (t.direction !== 'in' || t.status !== 'completed' || !Array.isArray(t.savedTo)) continue;
    for (const p of t.savedTo) {
      const top = norm(p);
      if (f === top || f.startsWith(top.endsWith(path.sep) ? top : top + path.sep)) return true;
    }
  }
  return false;
}

const fileUrl = (p) => `${SCHEME}://file/${encodeURIComponent(p)}`;

// Call before app 'ready'.
function registerScheme(protocol) {
  protocol.registerSchemesAsPrivileged([{
    scheme: SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
  }]);
}

function serveFile(file, req, extra = {}) {
  let st;
  try { st = fs.statSync(file); } catch { return new Response('Not found', { status: 404 }); }
  if (!st.isFile()) return new Response('Not found', { status: 404 });
  const headers = { 'Content-Type': mimeOf(file), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store', ...extra };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
  let start = 0, end = st.size - 1, status = 200;
  if (m && st.size > 0) {
    if (m[1] === '') { start = Math.max(0, st.size - Number(m[2] || 0)); }
    else { start = Number(m[1]); if (m[2] !== '') end = Math.min(end, Number(m[2])); }
    if (start > end || start >= st.size) {
      return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${st.size}` } });
    }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
  }
  headers['Content-Length'] = String(st.size ? end - start + 1 : 0);
  if (req.method === 'HEAD' || st.size === 0) return new Response(null, { status, headers });
  const body = Readable.toWeb(fs.createReadStream(file, { start, end }));
  return new Response(body, { status, headers });
}

// dwfile://file/<encoded absolute path>  -> a received file or a home camera clip (anything else: 403)
// dwfile://app/pdfjs/<name>              -> the PDF viewer's library
function handleProtocol(protocol, { getHistory, vendorDir, also }) {
  protocol.handle(SCHEME, (req) => {
    let u;
    try { u = new URL(req.url); } catch { return new Response('Bad request', { status: 400 }); }
    if (u.hostname === 'app') {
      const name = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (!/^pdfjs\/[\w.-]+\.mjs$/.test(name)) return new Response('Not found', { status: 404 });
      return serveFile(path.join(vendorDir, name.slice('pdfjs/'.length)), req);
    }
    if (u.hostname !== 'file') return new Response('Not found', { status: 404 });
    const file = decodeURIComponent(u.pathname.replace(/^\//, ''));
    if (!path.isAbsolute(file) || !(isReceived(getHistory(), file) || also?.(file))) return new Response('Forbidden', { status: 403 });
    return serveFile(file, req);
  });
}

module.exports = { SCHEME, listReceived, isReceived, fileUrl, registerScheme, handleProtocol, serveFile, mimeOf };
