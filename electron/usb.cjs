// USB connection: when the phone is plugged in with USB debugging on, `adb reverse` makes the
// phone's 127.0.0.1:<web port> (and the HTTPS port) reach this PC over the cable. The phone app
// then connects to 127.0.0.1 exactly like over Wi-Fi: same PIN, same pinned certificate.
// adb is Google's tool; we use an existing copy (Android SDK, PATH) or download it on request.
const { execFile, spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');

const ADB_ZIP = 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip';

function run(file, args, ms = 8000) {
  return new Promise((resolve) => {
    execFile(file, args, { timeout: ms, windowsHide: true }, (err, stdout, stderr) => resolve({ ok: !err, out: String(stdout || ''), err: String(stderr || err?.message || '') }));
  });
}

/**
 * Asks the adb server that is already running, over its own local port. The look for phones happens every few seconds,
 * and starting adb.exe for it each time meant tens of thousands of programs a day, which some antivirus programs
 * never let go of again. what = the same words adb.exe takes; null = not something this can ask.
 */
function direct(args, ms = 8000, port = +process.env.ANDROID_ADB_SERVER_PORT || 5037) {
  let serial = '', a = args; if (a[0] === '-s') { serial = a[1]; a = a.slice(2); }
  const [cmd, x, y] = a, rev = cmd === 'reverse';
  const ask = cmd === 'devices' ? 'host:devices' : cmd === 'mdns' ? 'host:mdns:services' : cmd === 'connect' ? `host:connect:${x}` : cmd === 'shell' ? `shell:${a.slice(1).join(' ')}`
    : rev && x === '--list' ? 'reverse:list-forward' : rev && x === '--remove' ? `reverse:killforward:${y}` : rev ? `reverse:forward:${x};${y}` : null;
  if (!ask) return Promise.resolve(null);
  const steps = [...(serial ? [`host:transport:${serial}`] : []), ask], sized = cmd !== 'shell' && !(rev && x !== '--list');
  return new Promise((resolve) => {
    const c = net.connect({ port, host: '127.0.0.1' }); let buf = Buffer.alloc(0), step = 0, okays = 0, over = false;
    const done = (r) => { if (over) return; over = true; clearTimeout(t); c.destroy(); resolve({ ok: false, out: '', err: '', ...r }); };
    const t = setTimeout(() => done({ err: 'timed out' }), ms);
    const send = () => { const b = Buffer.from(steps[step]); c.write(Buffer.concat([Buffer.from(b.length.toString(16).padStart(4, '0')), b])); };
    const text = () => { const n = parseInt(buf.toString('latin1', 0, 4), 16); return buf.length >= 4 && buf.length >= 4 + n ? buf.toString('utf8', 4, 4 + n) : null; };
    c.on('connect', send); c.on('error', (e) => done({ err: String(e.message), down: e.code === 'ECONNREFUSED' }));
    c.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        const last = step === steps.length - 1;
        if (last && okays && sized) { const s = text(); if (s != null) done({ ok: !/^(failed|cannot|unable)/i.test(s), out: s }); return; }
        if (last && okays && cmd === 'shell') return; // what it prints, until it ends
        if (buf.length < 4) return;
        const word = buf.toString('latin1', 0, 4);
        if (word === 'FAIL') { buf = buf.subarray(4); const s = text(); done({ err: s || 'failed' }); return; }
        if (word !== 'OKAY') { done({ err: 'not adb' }); return; }
        buf = buf.subarray(4);
        if (!last) { step++; send(); continue; }
        if (++okays === 2) { done({ ok: true }); return; } // a forward says it twice: heard, and done
      }
    });
    c.on('close', () => done(cmd === 'shell' && okays ? { ok: true, out: buf.toString('utf8') } : { ok: okays > 0 && !sized, err: okays ? '' : 'closed' }));
  });
}

class UsbLink extends EventEmitter {
  /** @param {{ dir: string, ports: () => number[] }} o  dir = where a downloaded adb lives */
  constructor(o) {
    super();
    this.o = o;
    this.adb = null;
    this.devices = []; // { serial, state, model, reversed }
    this.timer = null;
    this.busy = false;
    this.downloading = false;
    this.error = null;
    this.services = []; // Wireless debugging services seen on the network: { name, type: 'pair'|'connect', addr }
    this.ticks = 0;
  }

  candidates() {
    const env = process.env;
    const list = [
      path.join(this.o.dir, 'platform-tools', 'adb.exe'),
      env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', 'adb.exe'),
      env.ANDROID_HOME && path.join(env.ANDROID_HOME, 'platform-tools', 'adb.exe'),
      env.ANDROID_SDK_ROOT && path.join(env.ANDROID_SDK_ROOT, 'platform-tools', 'adb.exe'),
    ];
    for (const d of String(env.PATH || '').split(path.delimiter)) if (d) list.push(path.join(d, 'adb.exe'));
    return list.filter(Boolean);
  }

  findAdb() {
    this.adb = this.candidates().find((p) => { try { return fs.statSync(p).isFile(); } catch { return false; } }) || null;
    return this.adb;
  }

  status() {
    return { running: !!this.timer, adb: this.adb, downloading: this.downloading, error: this.error, devices: this.devices, pairable: this.services.filter((x) => x.type === 'pair') };
  }

  /** Like run(), without starting a program. Only when no adb server runs is adb.exe started, once, to bring it up. */
  async ask(args, ms) {
    let r = await direct(args, ms, this.o.port); if (!r) return run(this.adb, args, ms);
    if (r.down) {
      if (Date.now() < (this.again || 0)) return r;
      this.again = Date.now() + 30000; await run(this.adb, ['start-server'], 15000); r = await direct(args, ms, this.o.port);
    }
    return r;
  }

  #emit() { this.emit('status', this.status()); }

  start() {
    if (this.timer) return;
    this.findAdb();
    this.timer = setInterval(() => this.poll(), 4000);
    this.poll();
    this.#emit();
  }

  async stop() {
    clearInterval(this.timer);
    this.timer = null;
    // Undo our own port forwards (not another program's) so nothing is left behind on the phone.
    if (this.adb) for (const d of this.devices.filter((x) => x.reversed)) for (const p of String(d.ports || '').split(',').filter(Boolean)) await this.ask(['-s', d.serial, 'reverse', '--remove', `tcp:${p}`]);
    this.devices = [];
    this.#emit();
  }

  async poll() {
    if (this.busy || !this.timer) return;
    this.busy = true;
    try {
      if (!this.adb && !this.findAdb()) { this.devices = []; return; }
      // Wireless debugging: every ~12 s look for phones on the Wi-Fi and reconnect the paired ones
      // (their port changes after a reboot or a Wi-Fi change).
      if (this.ticks++ % 3 === 0) await this.scan();
      const r = await this.ask(['devices']);
      if (!r.ok) { this.error = 'adb did not start'; return; }
      this.error = null;
      const seen = r.out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 2 && p[0]);
      const ports = this.o.ports().filter(Boolean);
      const next = [];
      for (const [serial, state] of seen) {
        const old = this.devices.find((d) => d.serial === serial);
        const d = { serial, state, wireless: serial.includes(':') || serial.includes('._adb-tls'), model: old?.model || '', tv: old?.tv, reversed: !!old?.reversed && old.state === 'device' && state === 'device' && old.ports === ports.join(','), ports: ports.join(',') };
        if (state === 'device') {
          if (!d.model) d.model = (await this.ask(['-s', serial, 'shell', 'getprop', 'ro.product.model'])).out.trim();
          // A TV with adb on (e.g. to install DropWave TV) is not a phone: leave it alone.
          if (d.tv == null) d.tv = /\btv\b/i.test((await this.ask(['-s', serial, 'shell', 'getprop', 'ro.build.characteristics'])).out);
          if (d.tv) continue;
          // A cable that dropped for a moment (between two looks) takes the forwards with it: check they are still there.
          if (d.reversed) {
            const l = await this.ask(['-s', serial, 'reverse', '--list']);
            if (l.ok && !ports.every((p) => new RegExp(`tcp:${p}\\b`).test(l.out))) d.reversed = false;
          }
          if (!d.reversed && ports.length) {
            let ok = true;
            for (const p of ports) ok = (await this.ask(['-s', serial, 'reverse', `tcp:${p}`, `tcp:${p}`])).ok && ok;
            d.reversed = ok;
            if (ok) this.emit('connected', d);
          }
        }
        next.push(d);
      }
      const changed = JSON.stringify(next) !== JSON.stringify(this.devices);
      this.devices = next;
      if (changed) this.#emit();
    } finally {
      this.busy = false;
    }
  }

  /** Install an APK from this PC on the phone (adb install -r). The phone may show its own check first. */
  async install(serial, apk) {
    const r = await run(this.adb, ['-s', serial, 'install', '-r', apk], 180000);
    const out = (r.out + r.err).trim();
    if (/Success/.test(out)) return { ok: true };
    const why = (out.match(/Failure \[([^\]]+)\]/) || [])[1] || out.split(/\r?\n/).pop() || 'install failed';
    return { ok: false, error: why.replace(/^INSTALL_FAILED_/, '').replace(/_/g, ' ').toLowerCase() };
  }

  /** Quick phone settings over USB (shell user): Wi-Fi and Bluetooth on/off, and their state. */
  async radios(serial) {
    const wifi = (await run(this.adb, ['-s', serial, 'shell', 'settings get global wifi_on'])).out.trim();
    const bt = (await run(this.adb, ['-s', serial, 'shell', 'settings get global bluetooth_on'])).out.trim();
    return { wifi: wifi !== '0' && wifi !== '', bluetooth: bt !== '0' && bt !== '' };
  }
  async setRadio(serial, which, on) {
    const cmd = which === 'wifi' ? `cmd wifi set-wifi-enabled ${on ? 'enabled' : 'disabled'}` : `cmd bluetooth_manager ${on ? 'enable' : 'disable'}`;
    const r = await run(this.adb, ['-s', serial, 'shell', cmd], 15000);
    return { ok: r.ok && !/Exception|Security|not allowed|Unknown/i.test(r.out + r.err), error: (r.out + r.err).trim().split(/\r?\n/).pop() };
  }

  /** Phones with Wireless debugging on, seen over mDNS. Connects the ones already paired. */
  async scan() {
    const r = await this.ask(['mdns', 'services'], 6000);
    const list = r.out.split(/\r?\n/).map((l) => l.trim().split(/\s+/)).filter((p) => p.length >= 3 && /_adb-tls-(pairing|connect)\._tcp/.test(p[1]))
      .map(([name, t, addr]) => ({ name, type: t.includes('pairing') ? 'pair' : 'connect', addr }));
    const before = JSON.stringify(this.services);
    this.services = list;
    for (const c of list.filter((x) => x.type === 'connect')) {
      if (this.devices.some((d) => d.serial === c.addr || d.serial.startsWith(c.name))) continue;
      await this.ask(['connect', c.addr], 8000); // fails quietly for phones that never paired with this PC
    }
    if (JSON.stringify(list) !== before) this.emit('status', this.status());
  }

  /**
   * Pair with a phone over Wi-Fi: on the phone, Developer options > Wireless debugging > Pair device
   * with pairing code shows a 6-digit code (and an address). We find the address over mDNS if not given.
   */
  async pair(code, addr) {
    if (!this.adb && !this.findAdb()) return { ok: false, error: 'adb isn’t installed yet' };
    code = String(code || '').replace(/\D/g, '');
    if (code.length !== 6) return { ok: false, error: 'The pairing code has 6 digits' };
    let target = String(addr || '').trim();
    for (let i = 0; !target && i < 5; i++) {
      await this.scan();
      target = this.services.find((x) => x.type === 'pair')?.addr || '';
      if (!target) await new Promise((r) => setTimeout(r, 1500));
    }
    if (!/^[\w.:[\]-]+:\d+$/.test(target)) return { ok: false, error: 'Couldn’t find the phone. Keep “Pair device with pairing code” open on the phone, or type the IP address and port it shows.' };
    const r = await run(this.adb, ['pair', target, code], 20000);
    const out = (r.out + r.err).trim();
    if (!/Successfully paired/i.test(out)) {
      const error = /wrong|incorrect|protocol fault/i.test(out) ? 'Wrong code, or the code expired. Try again with the new code.'
        : /Command failed|unable to connect|cannot connect|refused|timed out/i.test(out) ? `Couldn’t reach the phone at ${target}. Check the address and that “Pair device with pairing code” is still open.`
          : out.split(/\r?\n/).pop() || 'Pairing failed';
      return { ok: false, error };
    }
    // Connect now (the connect port is different from the pairing port).
    const host = target.replace(/:\d+$/, '');
    for (let i = 0; i < 5; i++) {
      await this.scan();
      const c = this.services.find((x) => x.type === 'connect' && x.addr.startsWith(host + ':'));
      if (c) { await run(this.adb, ['connect', c.addr], 8000); break; }
      await new Promise((res) => setTimeout(res, 1500));
    }
    this.poll();
    return { ok: true };
  }

  /** A phone connected over USB with our ports forwarded, if any. */
  ready() { return this.devices.find((d) => d.state === 'device' && d.reversed) || null; }

  /**
   * Run a class from DropWave's own APK on the phone as Android's shell user (app_process), the way
   * scrcpy does. Only DropWave's code, only with USB debugging the user turned on.
   */
  helper(serial, cls, args) {
    const safe = args.map((a) => String(a)).filter((a) => /^[\w.:/-]+$/.test(a));
    if (safe.length !== args.length || !/^[\w.]+$/.test(cls)) throw new Error('bad helper arguments');
    const cmd = `CLASSPATH=$(pm path com.dropwave.app | head -1 | cut -d: -f2) exec app_process / ${cls} ${safe.join(' ')}`;
    return spawn(this.adb, ['-s', serial, 'shell', cmd], { windowsHide: true });
  }

  /** Copy one file to the phone. hold(child) gets the running adb, to cancel it. */
  push(serial, file, to, hold) {
    return new Promise((resolve) => {
      const c = spawn(this.adb, ['-s', serial, 'push', file, to], { windowsHide: true });
      let err = ''; hold?.(c);
      c.stdout.on('data', () => {}); c.stderr.on('data', (b) => { err = (err + b).slice(-800); });
      c.on('error', (e) => resolve({ ok: false, err: e.message }));
      c.on('close', (code) => resolve({ ok: code === 0, err: err.trim() }));
    });
  }
  /** A fixed command of ours on the phone (never with text from outside in it). */
  sh(serial, cmd, ms) { return run(this.adb, ['-s', serial, 'shell', cmd], ms); }

  // Google's platform-tools (adb) into our own folder, only when the user asks for it.
  async download() {
    if (this.downloading) return this.status();
    this.downloading = true; this.error = null; this.#emit();
    try {
      fs.mkdirSync(this.o.dir, { recursive: true });
      const zip = path.join(this.o.dir, 'platform-tools.zip');
      const res = await fetch(ADB_ZIP);
      if (!res.ok) throw new Error(`download failed (${res.status})`);
      fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
      const x = await run('tar', ['-xf', zip, '-C', this.o.dir], 60000);
      fs.rmSync(zip, { force: true });
      if (!x.ok) throw new Error('could not unpack adb');
      this.findAdb();
      if (!this.adb) throw new Error('adb not found after download');
    } catch (e) {
      this.error = String(e.message || e);
    } finally {
      this.downloading = false;
      this.#emit();
      this.poll();
    }
    return this.status();
  }
}

module.exports = { direct, UsbLink };
