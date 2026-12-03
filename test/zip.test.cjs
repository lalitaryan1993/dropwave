// Tests for electron/zipstore.cjs. Verified with Windows' bsdtar (tar.exe) and, for
// non-ASCII names, with .NET's ZipFile via PowerShell (bsdtar on Windows cannot decode
// names outside the ANSI code page, which is a reader limitation, not an archive problem).
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const { writeZip, crc32 } = require('../electron/zipstore.cjs');

// Prefer the Windows tar; a GNU tar earlier on PATH misreads 'C:' paths as hosts.
const sysTar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
const TAR = fs.existsSync(sysTar) ? sysTar : 'tar';
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ziptest-'));

function extractWithDotNet(zip, dest) {
  execFileSync('powershell', ['-NoProfile', '-Command',
    'Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::ExtractToDirectory($env:ZIP_SRC, $env:ZIP_DEST)'],
    { env: { ...process.env, ZIP_SRC: zip, ZIP_DEST: dest } });
}

async function main() {
  assert.strictEqual(crc32('123456789'), 0xCBF43926);
  console.log('ok  crc32 check value');

  const src = path.join(tmp, 'src');
  fs.mkdirSync(path.join(src, 'Neha Mausi'), { recursive: true });
  const files = [
    ['शादी फ़ोटो.jpg', crypto.randomBytes(5000)],
    ['Neha Mausi/IMG_1.jpg', crypto.randomBytes(123457)],
    ['empty.bin', Buffer.alloc(0)],
    ['big.mp4', crypto.randomBytes(3 * 1024 * 1024 + 17)],
  ];
  const entries = [];
  for (const [name, data] of files) {
    const p = path.join(src, name);
    fs.writeFileSync(p, data);
    entries.push({ path: p, name });
  }
  entries.push({ path: path.join(src, 'missing.jpg'), name: 'missing.jpg' }); // skipped, not an error

  const isAscii = (s) => [...s].every((ch) => ch.charCodeAt(0) < 128);

  async function roundTrip(label, useTar, opts) {
    const list = files.map((f) => f[0]).filter((n) => !useTar || isAscii(n));
    const ents = entries.filter((e) => list.includes(e.name) || e.name === 'missing.jpg');
    const wantBytes = files.filter((f) => list.includes(f[0])).reduce((n, f) => n + f[1].length, 0);
    const out = path.join(tmp, label + '.zip');
    let last = null;
    const r = await writeZip(out, ents, { ...opts, onProgress: (d, t) => { last = [d, t]; } });
    assert.strictEqual(r.files, list.length);
    assert.strictEqual(r.bytes, wantBytes);
    assert.deepStrictEqual(last, [wantBytes, wantBytes]);
    const dest = path.join(tmp, 'x-' + label);
    fs.mkdirSync(dest);
    if (useTar) {
      const listed = execFileSync(TAR, ['-tf', out], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean).sort();
      assert.deepStrictEqual(listed, list.slice().sort());
      execFileSync(TAR, ['-xf', out, '-C', dest]);
    } else {
      extractWithDotNet(out, dest);
    }
    for (const name of list) assert.strictEqual(sha(path.join(dest, name)), sha(path.join(src, name)), name);
    console.log(`ok  ${label}: ${list.length} files byte-identical`);
  }

  await roundTrip('plain via tar (ASCII names)', true, {});
  await roundTrip('zip64 via tar (ASCII names)', true, { forceZip64: true });
  await roundTrip('plain via .NET (incl. Hindi name)', false, {});
  await roundTrip('zip64 via .NET (incl. Hindi name)', false, { forceZip64: true });

  // Abort before start
  const ab1 = path.join(tmp, 'abort1.zip');
  const c1 = new AbortController();
  c1.abort();
  await assert.rejects(writeZip(ab1, entries, { signal: c1.signal }), (e) => e.name === 'AbortError');
  assert.ok(!fs.existsSync(ab1));

  // Abort mid-way (from the first progress callback, after data has been written)
  const ab2 = path.join(tmp, 'abort2.zip');
  const c2 = new AbortController();
  await assert.rejects(
    writeZip(ab2, entries, { signal: c2.signal, onProgress: () => c2.abort() }),
    (e) => e.name === 'AbortError',
  );
  assert.ok(!fs.existsSync(ab2));
  console.log('ok  aborted signal removes the partial file');
}

main().then(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('\nAll zip tests passed');
  process.exit(0);
}).catch((e) => {
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ }
  console.error('FAIL', e);
  process.exit(1);
});
