// Puts the DropWave Hub setup window (native/setup) around the NSIS installer that electron-builder made:
//   release/DropWave-Setup-<version>.exe  (NSIS)  ->  the same name, with the new window, NSIS inside.
// Run after electron-builder --win nsis. --demo builds release/setup-demo.exe, which installs nothing.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.join(__dirname, '..'), src = path.join(root, 'native', 'setup'), release = path.join(root, 'release');
const demo = process.argv.includes('--demo');
const { version } = require('../package.json');
const fw = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dw-setup-'));
const file = (name, text) => { const f = path.join(tmp, name); fs.writeFileSync(f, text); return f; };
const du = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? du(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);

const name = `DropWave-Setup-${version}.exe`;
const out = path.join(release, demo ? 'setup-demo.exe' : name);
let core = file('none', 'demo'), size = '1';
if (!demo) {
  core = path.join(tmp, 'core.exe');
  if (fs.readFileSync(out).includes(Buffer.from('DropWaveHubSetup', 'utf16le'))) throw new Error(`${name} already has the window; run electron-builder first`);
  fs.copyFileSync(out, core);
  size = String(du(path.join(release, 'win-unpacked')));
}
const info = file('info.cs', `using System.Reflection;
[assembly: AssemblyTitle("DropWave Hub Setup")] [assembly: AssemblyProduct("DropWave Hub")] [assembly: AssemblyCompany("Lalit Aryan")]
[assembly: AssemblyVersion("${version}.0")] [assembly: AssemblyFileVersion("${version}.0")]`);
const manifest = file('app.manifest', `<?xml version="1.0" encoding="utf-8"?>
<assembly manifestVersion="1.0" xmlns="urn:schemas-microsoft-com:asm.v1"><assemblyIdentity version="1.0.0.0" name="DropWaveHub.Setup"/>
<trustInfo xmlns="urn:schemas-microsoft-com:asm.v2"><security><requestedPrivileges xmlns="urn:schemas-microsoft-com:asm.v3"><requestedExecutionLevel level="${demo ? 'asInvoker' : 'requireAdministrator'}" uiAccess="false"/></requestedPrivileges></security></trustInfo>
<compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1"><application><supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/></application></compatibility>
<application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware></windowsSettings></application></assembly>`);
const refs = [...['PresentationFramework', 'PresentationCore', 'WindowsBase'].map((r) => `/r:${fw}\\WPF\\${r}.dll`), `/r:${fw}\\System.Xaml.dll`, '/r:System.Windows.Forms.dll', '/r:System.dll', '/r:System.Core.dll'];
execFileSync(`${fw}\\csc.exe`, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', ...(demo ? ['/define:DEMO'] : []), '/nowarn:162,429', `/out:${out}`,
  `/win32icon:${path.join(root, 'build', 'icon.ico')}`, `/win32manifest:${manifest}`, ...refs,
  `/resource:${core},core`, `/resource:${file('size', size)},size`, `/resource:${path.join(src, 'window.xaml')},window`, `/resource:${path.join(root, 'build', 'icon.png')},icon`,
  path.join(src, 'Setup.cs'), info], { stdio: 'inherit' });
if (!demo) {
  fs.rmSync(`${out}.blockmap`, { force: true }); // it described the inner file; updates download the whole installer
  execFileSync(process.execPath, [path.join(__dirname, 'update-latest-yml.cjs'), release], { stdio: 'inherit' });
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(`${path.relative(root, out)}  ${(fs.statSync(out).size / 1e6).toFixed(1)} MB`);
