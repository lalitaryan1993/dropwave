// native/splash -> build/splash/DropWaveStart.exe, with the C# compiler that is part of Windows.
const fs = require('node:fs'), path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..'), out = path.join(root, 'build', 'splash');
fs.mkdirSync(out, { recursive: true });
execFileSync('C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe', ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', `/out:${path.join(out, 'DropWaveStart.exe')}`,
  `/win32icon:${path.join(root, 'build', 'icon.ico')}`, '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', '/r:System.dll', `/resource:${path.join(root, 'build', 'icon.png')},icon`,
  path.join(root, 'native', 'splash', 'Splash.cs')], { stdio: 'inherit' });
console.log('build/splash/DropWaveStart.exe');
