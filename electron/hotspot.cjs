// This PC's own Wi-Fi: Windows Mobile Hotspot, driven through the WinRT tethering API from a short
// PowerShell run (no native module). Used by the Print shop so a counter poster keeps working for
// years: on the hotspot the PC is always 192.168.137.1, whatever the shop's router does.
//
// The Wi-Fi name and password go to PowerShell in environment variables, never on the command line.
const { execFile } = require('node:child_process');
const os = require('node:os');

const HOTSPOT_PREFIX = '192.168.137.';
const DEFAULT_IP = '192.168.137.1';

const PS = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager,Windows.Networking.NetworkOperators,ContentType=WindowsRuntime]
$ext = [System.WindowsRuntimeSystemExtensions].GetMethods()
$opT = ($ext | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation` + '`' + String.raw`1' })[0]
$actT = ($ext | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncAction' })[0]
function AwaitOp($op, $t) { $k = $opT.MakeGenericMethod($t).Invoke($null, @($op)); $null = $k.Wait(-1); $k.Result }
function AwaitAct($op) { $k = $actT.Invoke($null, @($op)); $null = $k.Wait(-1) }
$out = @{ supported = $false; on = $false; clients = 0; ssid = ''; error = '' }
try {
  $NI = [Windows.Networking.Connectivity.NetworkInformation]
  $TM = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]
  $p = $NI::GetInternetConnectionProfile()
  if ($p -eq $null) { $p = $NI::GetConnectionProfiles() | ? { $TM::GetTetheringCapabilityFromConnectionProfile($_) -eq 'Enabled' } | Select-Object -First 1 }
  if ($p -eq $null) { $out.error = 'noconnection' }
  else {
    $cap = [string]$TM::GetTetheringCapabilityFromConnectionProfile($p)
    if ($cap -ne 'Enabled') { $out.error = 'cap:' + $cap }
    else {
      $m = $TM::CreateFromConnectionProfile($p)
      $out.supported = $true
      $act = $env:DW_HS_ACTION
      if ($act -eq 'start') {
        $c = $m.GetCurrentAccessPointConfiguration()
        if ($env:DW_HS_SSID -and ($c.Ssid -ne $env:DW_HS_SSID -or $c.Passphrase -ne $env:DW_HS_PASS)) {
          if ([string]$m.TetheringOperationalState -eq 'On') { $null = AwaitOp ($m.StopTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]) }
          $c.Ssid = $env:DW_HS_SSID; $c.Passphrase = $env:DW_HS_PASS
          AwaitAct ($m.ConfigureAccessPointAsync($c))
        }
        if ([string]$m.TetheringOperationalState -ne 'On') {
          $r = AwaitOp ($m.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
          if ([string]$r.Status -ne 'Success') { $out.error = 'start:' + $r.Status + ':' + $r.AdditionalErrorMessage }
        }
      } elseif ($act -eq 'stop') {
        if ([string]$m.TetheringOperationalState -eq 'On') { $null = AwaitOp ($m.StopTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]) }
      }
      $out.on = ([string]$m.TetheringOperationalState -eq 'On')
      $out.clients = [int]$m.ClientCount
      $out.ssid = [string]$m.GetCurrentAccessPointConfiguration().Ssid
    }
  }
} catch { $out.error = 'fail:' + $_.Exception.Message }
[Console]::Out.Write(($out | ConvertTo-Json -Compress))
`;

const ENCODED = Buffer.from(PS, 'utf16le').toString('base64');

// What a failure means, in words a shop owner can act on.
function explain(code) {
  if (!code) return '';
  if (code === 'noconnection') return 'Windows needs this PC to be on a network (Wi-Fi, cable or a phone’s hotspot) before it can start its own Wi-Fi.';
  if (code.startsWith('cap:')) return 'This PC can’t make its own Wi-Fi (no Wi-Fi card, or Mobile hotspot is turned off by the PC’s owner or admin).';
  if (/WiFiDeviceOff/i.test(code)) return 'Turn on Wi-Fi on this PC first.';
  if (/OperationInProgress/i.test(code)) return 'Windows is still switching the Wi-Fi. Try again in a few seconds.';
  if (code.startsWith('start:')) return 'Windows could not start Mobile hotspot. Open Settings › Network › Mobile hotspot to see why.';
  return 'Mobile hotspot did not answer. Open Settings › Network › Mobile hotspot to check it.';
}

let queue = Promise.resolve();
function run(action, ssid, pass) {
  const job = () => new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve({ supported: false, on: false, clients: 0, ssid: '', error: 'cap:NotWindows' });
    const env = { ...process.env, DW_HS_ACTION: action || 'status', DW_HS_SSID: ssid || '', DW_HS_PASS: pass || '' };
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', ENCODED],
      { env, windowsHide: true, timeout: 45000, maxBuffer: 1 << 16 }, (err, stdout) => {
        let r;
        try { r = JSON.parse(String(stdout).trim()); } catch { r = { supported: false, on: false, clients: 0, ssid: '', error: `fail:${err?.message || 'no answer'}` }; }
        resolve({ ...r, message: explain(r.error) });
      });
  });
  // One at a time: Windows refuses a second switch while the first is still going.
  const p = queue.then(job, job);
  queue = p.catch(() => {});
  return p;
}

/** This PC's address on its own hotspot (Windows uses 192.168.137.1 unless someone changed it). */
function hotspotIp() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && a.address.startsWith(HOTSPOT_PREFIX)) return a.address;
  return DEFAULT_IP;
}

// A Wi-Fi QR in the format phone cameras understand (WIFI:T:WPA;S:name;P:password;;).
const wifiEsc = (s) => String(s).replace(/([\\;,:"])/g, '\\$1');
const wifiQrText = (ssid, pass) => `WIFI:T:WPA;S:${wifiEsc(ssid)};P:${wifiEsc(pass)};;`;

module.exports = {
  status: () => run('status'),
  start: (ssid, pass) => run('start', ssid, pass),
  stop: () => run('stop'),
  hotspotIp, wifiQrText, HOTSPOT_PREFIX,
};
