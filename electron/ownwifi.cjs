// This PC's own Wi-Fi, so a phone and the PC can connect with no router and no internet at all.
// The work is done by native/ownwifi (a Wi-Fi Direct group any phone can join); this keeps it running,
// holds its name and password, and turns it off when nobody has used it for a while.
// (hotspot.cjs is Windows' Mobile hotspot, which needs this PC to be on a network already.)
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');

const IDLE_MS = 10 * 60 * 1000;
const PREFIX = '192.168.137.'; // Windows always uses this range for its own Wi-Fi

// Letters and digits that can't be mixed up when typed by hand.
const word = (n) => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[crypto.randomInt(31)]).join('');
const newWifi = () => ({ ssid: `DropWave-${crypto.randomInt(1000, 10000)}`, pass: word(10) });

function explain(code) {
  if (/RadioNotAvailable/i.test(code)) return 'Turn on Wi-Fi on this PC first. It needs a Wi-Fi card, but no network.';
  if (/ResourceInUse|sharing/i.test(code)) return 'This PC’s Mobile hotspot is on (from Windows, Print shop or Event photos). DropWave needs it off to make its own Wi-Fi.';
  if (/missing/i.test(code)) return 'A part of DropWave is missing. Install DropWave again; an antivirus may have removed it.';
  return 'Windows couldn’t start this PC’s own Wi-Fi. Turn Wi-Fi off and on, then try again.';
}

/** @param o {exe, wifi() -> {ssid, pass}, clients() -> number of devices using DropWave over it, onChange(state)} */
function createOwnWifi(o) {
  const s = { on: false, busy: false, ssid: '', pass: '', ip: '', joined: 0, error: '' };
  let child = null, starting = null, idleAt = 0, timer = null;
  const state = () => ({ ...s, connected: s.on ? o.clients() : 0 });
  const changed = () => o.onChange(state());
  const inUse = () => Object.values(os.networkInterfaces()).flat().some((a) => a?.family === 'IPv4' && a.address.startsWith(PREFIX));

  function down(error = '') {
    clearInterval(timer);
    Object.assign(s, { on: false, busy: false, ip: '', joined: 0, error: error && explain(error), sharing: /ResourceInUse|sharing/i.test(error) });
    changed();
  }

  function start() {
    if (s.on) return Promise.resolve(state());
    if (starting) return starting;
    // Failing before the helper even starts: outside the promise below, or that failed try would be remembered as still going.
    const no = !fs.existsSync(o.exe) ? 'missing' : inUse() ? 'sharing' : '';
    if (no) { down(no); return Promise.resolve(state()); }
    starting = new Promise((resolve) => {
      const end = (err) => { clearTimeout(limit); starting = null; if (err) { const c = child; child = null; c?.stdin.end(); down(err); } resolve(state()); };
      const limit = setTimeout(() => end('timeout'), 25000);
      Object.assign(s, o.wifi(), { busy: true, error: '' });
      changed();
      const c = child = spawn(o.exe, [s.ssid, s.pass], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      let buf = '';
      c.stdin.on('error', () => {});
      c.stdout.on('data', (d) => {
        buf += d;
        const lines = buf.split(/\r?\n/); buf = lines.pop();
        for (const line of lines) {
          if (c !== child) return;
          const [what, ...rest] = line.split(' '), value = rest.join(' ');
          if (what === 'started') {
            Object.assign(s, { on: true, busy: false, ip: value });
            idleAt = Date.now() + IDLE_MS;
            timer = setInterval(() => { if (s.joined || o.clients()) idleAt = Date.now() + IDLE_MS; else if (Date.now() > idleAt) stop(); }, 20000);
            changed(); end();
          } else if (what === 'joined' || what === 'left') { s.joined = Number(value) || 0; changed(); }
          else if (what === 'error') { if (starting) end(value); else { child = null; down(value); } }
        }
      });
      const gone = () => { if (c !== child) return; child = null; if (starting) end('stopped'); else down('stopped'); };
      c.on('error', gone); c.on('exit', gone);
    });
    return starting;
  }

  function stop() {
    const c = child;
    child = null;
    c?.stdin.end(); // the helper closes the Wi-Fi and leaves
    if (c || s.on || s.error) down();
    return state();
  }

  // The PC already shares a Wi-Fi (Windows' Mobile hotspot): turn that off, then start this one. Only on the user's tap.
  async function replace(stopSharing) {
    if (s.on || s.busy) return state();
    Object.assign(s, { busy: true, error: '', sharing: false }); changed();
    await stopSharing().catch(() => {});
    for (let i = 0; i < 40 && inUse(); i++) await new Promise((r) => setTimeout(r, 250));
    return start();
  }

  return { state, start, stop, replace, changed };
}

module.exports = { createOwnWifi, newWifi, PREFIX };
