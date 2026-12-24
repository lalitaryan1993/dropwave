// For AI apps that start a program instead of opening an address (Claude Desktop). It passes each line on to the
// DropWave that is running on this PC (mcp.cjs) and prints the answer. Run by DropWave.exe as plain Node.
const url = process.env.DROPWAVE_AI_URL || 'http://127.0.0.1:47829/mcp', key = process.env.DROPWAVE_AI_KEY || '';
const V = 'io.modelcontextprotocol/protocolVersion';
let legacy = '';

async function pass(line) {
  let m; try { m = JSON.parse(line); } catch { process.stdout.write('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Not JSON"}}\n'); return; }
  const say = (o) => process.stdout.write(`${JSON.stringify(o)}\n`), failed = (message) => { if (m.id !== undefined) say({ jsonrpc: '2.0', id: m.id, error: { code: -32000, message } }); };
  const v = m.params?._meta?.[V];
  const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: `Bearer ${key}` };
  if (v) { headers['MCP-Protocol-Version'] = v; headers['Mcp-Method'] = m.method; if (m.method === 'tools/call') headers['Mcp-Name'] = String(m.params?.name).replace(/[^\x21-\x7e]/g, '_'); } else if (legacy) headers['MCP-Protocol-Version'] = legacy;
  let r, text;
  try { r = await fetch(url, { method: 'POST', headers, body: line }); text = await r.text(); } catch { failed('DropWave is not answering. Open DropWave on this PC and turn on “AI apps”.'); return; }
  if (r.status === 401) { failed('DropWave has a new key. Copy the setup from DropWave › AI apps again.'); return; }
  if (r.status === 202) return;
  let a; try { a = JSON.parse(text); } catch { failed(`DropWave answered ${r.status}`); return; }
  if (m.method === 'initialize' && a.result) legacy = a.result.protocolVersion;
  say(a);
}

let rest = '', first = Promise.resolve(), busy = 0, ended = false;
const over = () => { if (ended && !busy) process.exit(0); };
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => {
  const lines = (rest + d).split('\n'); rest = lines.pop();
  for (const l of lines) {
    if (!l.trim()) continue;
    busy++;
    const run = () => pass(l).finally(() => { busy--; over(); });
    if (/"initialize"/.test(l)) first = first.then(run); else first.then(run); // what follows needs the version agreed there
  }
});
process.stdin.on('end', () => { ended = true; over(); });
