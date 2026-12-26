// The look for USB phones talks to the adb server over its port and starts no program. A stand-in server, no phone.
//   node test/usb.test.cjs
const net = require('node:net'), assert = require('node:assert/strict'), { direct, UsbLink } = require('../electron/usb.cjs');
const heard = [], forwards = new Set();
const say = (s) => Buffer.from(Buffer.byteLength(s).toString(16).padStart(4, '0') + s);
const server = net.createServer((c) => {
  let buf = ''; c.on('error', () => {});
  c.on('data', (d) => {
    buf += d; const n = parseInt(buf.slice(0, 4), 16); if (buf.length < 4 + n) return; const q = buf.slice(4, 4 + n); buf = buf.slice(4 + n); heard.push(q);
    const list = (s) => { const b = Buffer.concat([Buffer.from('OKAY'), say(s)]); c.write(b.subarray(0, 6)); setTimeout(() => c.end(b.subarray(6)), 20); }; // in two pieces, as a network may
    if (q === 'host:devices') list('PHONE1\tdevice\nTV1\tdevice\nNEW1\tunauthorized\n');
    else if (q === 'host:mdns:services') list('adb-X\t_adb-tls-connect._tcp\t192.0.2.7:40001\n');
    else if (q.startsWith('host:connect:')) list('failed to connect');
    else if (q.startsWith('host:transport:')) { if (q.endsWith('GONE')) c.end(Buffer.concat([Buffer.from('FAIL'), say('device not found')])); else { c.write('OKAY'); c.tv = q.endsWith('TV1'); } }
    else if (q === 'shell:getprop ro.product.model') { c.write('OKAY'); setTimeout(() => c.end(c.tv ? 'Demo TV\n' : 'Demo Phone\n'), 20); }
    else if (q === 'shell:getprop ro.build.characteristics') { c.write('OKAY'); c.end(c.tv ? 'tv\n' : 'default\n'); }
    else if (q === 'reverse:list-forward') list([...forwards].map((p) => `UsbFfs tcp:${p} tcp:${p}\n`).join(''));
    else if (q.startsWith('reverse:forward:')) { forwards.add(q.match(/tcp:(\d+)/)[1]); c.write('OKAY'); c.end('OKAY'); }
    else if (q.startsWith('reverse:killforward:')) { forwards.delete(q.match(/tcp:(\d+)/)[1]); c.write('OKAY'); c.end('OKAY'); }
    else c.end(Buffer.concat([Buffer.from('FAIL'), say('unknown')]));
  });
});
server.listen(0, '127.0.0.1', async () => {
  const port = server.address().port, u = new UsbLink({ dir: '.', ports: () => [47841, 47842], port });
  try {
    u.findAdb = () => (u.adb = 'Z:\\no\\adb.exe'); // starting it would fail
    const met = []; u.on('connected', (d) => met.push(d.model)); u.timer = 1; await u.poll();
    assert.deepEqual(u.devices.map((d) => [d.serial, d.state, d.model, d.reversed]), [['PHONE1', 'device', 'Demo Phone', true], ['NEW1', 'unauthorized', '', false]]);
    assert.deepEqual([met, [...forwards]], [['Demo Phone'], ['47841', '47842']]); assert.equal(u.services[0].type, 'connect'); assert.ok(heard.includes('host:connect:192.0.2.7:40001'));
    forwards.clear(); await u.poll(); assert.equal(forwards.size, 2, 'forwards lost with the cable come back'); assert.equal(u.ready().serial, 'PHONE1');
    assert.equal((await direct(['-s', 'GONE', 'shell', 'x'], 3000, port)).ok, false); assert.equal(await direct(['install', 'a.apk'], 3000, port), null);
    await u.stop(); assert.equal(forwards.size, 0);
    server.close(); const down = await direct(['devices'], 3000, port); assert.deepEqual([down.ok, down.down], [false, true]);
    console.log('USB look without starting programs passed'); process.exit(0);
  } catch (e) { console.error('FAILED', e); process.exit(1); }
});
