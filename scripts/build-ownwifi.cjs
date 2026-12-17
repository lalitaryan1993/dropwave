// native/ownwifi -> build/ownwifi/DropWaveWifi.exe, with the C# compiler that is part of Windows.
const fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), out = path.join(root, 'build', 'ownwifi');
const net = 'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319', meta = 'C:\\Windows\\System32\\WinMetadata';
fs.mkdirSync(out, { recursive: true });
execFileSync(path.join(net, 'csc.exe'), ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', `/out:${path.join(out, 'DropWaveWifi.exe')}`, `/win32icon:${path.join(root, 'build', 'icon.ico')}`,
  ...['System.Runtime', 'System.Runtime.InteropServices.WindowsRuntime', 'System.Runtime.WindowsRuntime'].map((n) => `/r:${path.join(net, n + '.dll')}`),
  ...['Windows.Foundation', 'Windows.Devices', 'Windows.Security'].map((n) => `/r:${path.join(meta, n + '.winmd')}`),
  path.join(root, 'native', 'ownwifi', 'OwnWifi.cs')], { stdio: 'inherit' });
console.log('build/ownwifi/DropWaveWifi.exe');
