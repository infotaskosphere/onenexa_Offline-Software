'use strict';
// The desktop agent inside this software, started the way the software starts it, puts entries into (a pretend) Tally.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const libraries = ['express', 'cors'].every((n) => { try { require.resolve(n); return true; } catch { return false; } });

test('Databridge entries reach Tally through the built-in agent', { skip: !libraries && 'libraries are not installed here' }, async (t) => {
  const books = { ledgers: ['Cash', 'Sales'], vouchers: [] };
  const tally = http.createServer((req, res) => {
    let b = '';
    req.on('data', (c) => { b += c; }).on('end', () => {
      const list = (rows) => `<ENVELOPE><BODY><DATA><COLLECTION>${rows.join('')}</COLLECTION></DATA></BODY></ENVELOPE>`;
      if (b.includes('<TYPE>Company<')) res.end(list(['<COMPANY NAME="Sample &amp; Co"></COMPANY>']));
      else if (b.includes('<TYPE>Ledger<')) res.end(list(books.ledgers.map((n) => `<LEDGER NAME="${n}"><PARENT>x</PARENT></LEDGER>`)));
      else if (b.includes('<TYPE>')) res.end(list([]));
      else { const m = /<LEDGER NAME="([^"]+)"/.exec(b); if (m) books.ledgers.push(m[1]); else books.vouchers.push(/<VOUCHERNUMBER>([^<]+)/.exec(b)[1]); res.end('<RESPONSE><CREATED>1</CREATED><ERRORS>0</ERRORS></RESPONSE>'); }
    });
  });
  await new Promise((r) => { tally.listen(0, '127.0.0.1', r); });
  const agentDir = path.join(__dirname, '..', 'agent');
  const child = spawn(process.execPath, [path.join(agentDir, 'agent.js')], { stdio: 'ignore', env: { ...process.env, NODE_PATH: path.join(__dirname, '..', 'node_modules'), TASKOSPHERE_AGENT_EMBEDDED: '1',
    TASKOSPHERE_AGENT_NO_BROWSER: '1', TASKOSPHERE_AGENT_DATA_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'agent-tally-')) } });
  t.after(() => { child.kill(); tally.close(); tally.closeAllConnections(); });
  const call = (p, body, origin = 'https://onenexa.in') => fetch(`http://127.0.0.1:7432${p}`, { method: body ? 'POST' : 'GET', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });
  let health = null;
  for (let i = 0; i < 60 && !health; i += 1) { await new Promise((r) => { setTimeout(r, 500); }); health = await call('/health').then((r) => r.json(), () => null); }
  assert.ok(health, 'the built-in agent did not start');
  assert.ok(health.features.includes('tally'), 'the built-in agent cannot reach Tally');
  const port = tally.address().port;
  assert.deepEqual((await (await call('/web/tally/status', { port })).json()).companies.map((c) => c.name), ['Sample & Co']);
  const job = { batch: 'b', company: 'Sample & Co', port, masters: [{ kind: 'ledger', name: 'Sales', xml: '<LEDGER NAME="Sales" ACTION="Create"></LEDGER>' }, { kind: 'ledger', name: 'Lotus', xml: '<LEDGER NAME="Lotus" ACTION="Create"></LEDGER>' }],
    vouchers: [{ id: '1', label: 'Sales 1', xml: '<VOUCHER ACTION="Create"><VOUCHERNUMBER>1</VOUCHERNUMBER></VOUCHER>' }] };
  const r = await (await call('/web/tally/send', job)).json();
  assert.deepEqual([r.masters.made, r.masters.there, r.answers[0].ok, r.stopped], [1, 1, true, '']);
  assert.deepEqual(books.vouchers, ['1']);
  assert.equal((await call('/web/tally/send', job, 'https://evil.example')).status, 403);
});
