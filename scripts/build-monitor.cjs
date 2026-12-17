// native/monitor -> build/monitor/DropWaveMonitor.exe, with the C# compiler that is part of Windows.
const fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), out = path.join(root, 'build', 'monitor');
fs.mkdirSync(out, { recursive: true });
execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/warn:1',
  `/out:${path.join(out, 'DropWaveMonitor.exe')}`, `/win32icon:${path.join(root, 'build', 'icon.ico')}`, path.join(root, 'native', 'monitor', 'Monitor.cs')], { stdio: 'inherit' });
console.log('build/monitor/DropWaveMonitor.exe');
