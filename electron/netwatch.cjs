// The network changes while DropWave runs: a new PC's Wi-Fi goes from Public to Private, the firewall starts to
// allow DropWave, another Wi-Fi is joined, the PC wakes up. The ports and searches opened at the start belong to
// the network as it was then, so they are opened again here: what quitting and starting DropWave would do,
// without breaking what is being sent.
const os = require('node:os');
const { execFile } = require('node:child_process');

const TICK_MS = 5000;       // addresses: free to look at
const START_MS = 3 * 60e3;  // Windows' own answer (a small program, 0.7 s) is asked in the first minutes…
const run = (file, args) => new Promise((r) => execFile(file, args, { windowsHide: true, timeout: 15000, maxBuffer: 8e6 }, (e, out) => r(e ? '' : String(out))));

const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([n, l]) => (l || []).filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')).map((a) => `${n}=${a.address}`)).sort().join(' ');

/** Which networks Windows calls Private / Public, and this program's firewall rules, as text to compare. '' = no answer. */
async function windowsSays(exe) {
  if (process.platform !== 'win32') return '';
  const [nets, rules] = await Promise.all([
    run('netsh.exe', ['advfirewall', 'monitor', 'show', 'currentprofile']),
    run('reg.exe', ['query', 'HKLM\\SYSTEM\\CurrentControlSet\\Services\\SharedAccess\\Parameters\\FirewallPolicy\\FirewallRules']),
  ]);
  if (!nets.trim() || !rules.trim()) return '';
  const mine = `app=${exe.toLowerCase()}|`;
  return [nets.trim(), ...rules.split(/\r?\n/).filter((l) => l.toLowerCase().includes(mine)).sort()].join('\n');
}

/** Listens again on the same port. Connections that are open stay open. */
function relisten(server, port, host = '0.0.0.0') {
  if (!server?.listening) return Promise.resolve(false);
  server.close();
  return new Promise((done) => {
    const go = (left) => {
      const bad = () => { server.off('listening', good); if (left) setTimeout(() => go(left - 1), 500); else done(false); };
      const good = () => { server.off('error', bad); done(true); };
      server.once('error', bad); server.once('listening', good);
      server.listen(port, host);
    };
    go(20);
  });
}

class NetWatch {
  /**
   * @param {object} o
   * @param {() => Promise} o.reopen   opens the ports and searches again
   * @param {() => boolean} o.trouble  the network check found something Windows blocks: …and for as long as that lasts
   * @param {() => void} [o.changed]   Windows changed its mind: check again
   */
  constructor(o) { this.o = { exe: process.execPath, tick: TICK_MS, startFor: START_MS, addresses, says: windowsSays, ...o }; this.runs = 0; }

  async start() {
    this.from = Date.now(); this.addr = this.o.addresses();
    this.timer = setInterval(() => this.look(), this.o.tick);
    this.last = await this.o.says(this.o.exe);
  }
  stop() { clearInterval(this.timer); this.stopped = true; }

  async look() {
    if (this.busy || this.stopped) return;
    this.busy = true;
    try {
      let why = '';
      const addr = this.o.addresses();
      // Only one that is new here counts: Windows' own hotspot goes off by itself every few minutes, and nothing is lost by that.
      if (addr !== this.addr) { const had = this.addr.split(' '); if (addr.split(' ').some((a) => a.includes('=') && !had.includes(a))) why = 'address'; this.addr = addr; }
      if (Date.now() - this.from < this.o.startFor || this.o.trouble()) {
        const says = await this.o.says(this.o.exe);
        if (says && this.last && says !== this.last) why = 'windows';
        if (says) this.last = says;
      }
      if (why) await this.now(why);
    } catch (e) { console.log('[net]', e.message); } finally { this.busy = false; }
  }

  /** Right now: after a fix from the page, or when the PC woke up. */
  async now(why) {
    if (this.stopped) return;
    if (this.opening) { this.again = why; return this.opening; }
    this.opening = (async () => { this.runs++; console.log('[net] opening again:', why); await this.o.reopen(why); if (why === 'windows') this.o.changed?.(); })();
    try { await this.opening; } finally { this.opening = null; }
    if (this.again) { const w = this.again; this.again = ''; await this.now(w); }
  }
}

module.exports = { NetWatch, relisten, windowsSays };
