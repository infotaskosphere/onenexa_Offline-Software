'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const agentHost = require('../src/main/agentHost');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test('the agent inside the software is started embedded, connected with the sign-in, and its DSCs read', async () => {
  // A stand-in agent: answers like the real one and writes down how it was started.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onx-agent-'));
  const seen = path.join(dir, 'env.json');
  fs.writeFileSync(path.join(dir, 'agent.js'), `
    const http = require('http'); const fs = require('fs');
    fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ embedded: process.env.TASKOSPHERE_AGENT_EMBEDDED, data: process.env.TASKOSPHERE_AGENT_DATA_DIR }));
    let connected = false;
    http.createServer((req, res) => {
      const j = (o) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/health') return j({ ok: true });
      if (req.url === '/web/setup') return j({ ok: true, connected, user_name: connected ? 'Manthan' : null });
      if (req.url === '/pair/pending') { connected = true; return j({ code: 'ABCD2345' }); }
      if (req.url === '/dsc-status') return j({ plugged: true, certs: [{ holder_name: 'RITA MANISH GOSWAMI' }, { holder_name: 'PARTHESHKUMAR MANISH GOSWAMI' }] });
      res.writeHead(404); res.end();
    }).listen(${agentHost.PORT}, '127.0.0.1');
  `);
  const approved = [];
  const host = agentHost.create({
    agentDir: dir, dataDir: path.join(dir, 'data'), execPath: process.execPath, logger: { log() {} },
    api: () => ({ post: async (p) => { approved.push(p); return { ok: true }; } }),
  });
  await host.start();
  try {
    for (let i = 0; i < 50 && !fs.existsSync(seen); i++) await wait(100);
    await wait(300);
    const env = JSON.parse(fs.readFileSync(seen, 'utf8'));
    assert.equal(env.embedded, '1');                       // no own tray, no self-update, no browser
    assert.equal(env.data, path.join(dir, 'data'));
    await host.connect();
    assert.deepEqual(approved, ['/desktop/pair/ABCD2345/approve']);   // approved with the person's sign-in
    await host.connect();
    assert.equal(host.state().connected, true);
    assert.equal(approved.length, 1);                     // once connected, nothing more to approve
    await host.refresh();
    assert.deepEqual(host.state().dsc.map((c) => c.holder_name), ['RITA MANISH GOSWAMI', 'PARTHESHKUMAR MANISH GOSWAMI']);
    // A second copy of the software (or the separate agent installed) finds this one running and does not start another.
    const second = agentHost.create({ agentDir: dir, dataDir: dir, execPath: process.execPath, logger: { log() {} }, api: () => null });
    await second.start();
    assert.equal(second._external(), true);
  } finally {
    host.stop();
    await wait(300);
  }
});

test('changes on this computer become short notices; nothing is announced at start-up', () => {
  const { notices } = require('../src/main/agentHost');
  const base = { dsc: [{ holder_name: 'RITA MANISH GOSWAMI' }], folder: null, connected: true, user: 'Parth' };
  assert.deepEqual(notices(null, base), []);
  const next = { ...base, dsc: [{ holder_name: 'PARTHESHKUMAR MANISH GOSWAMI' }], folder: 'D:\\Clients' };
  assert.deepEqual(notices(base, next).map((n) => n.kind), ['dsc_in', 'dsc_out', 'folder']);
  assert.match(notices(base, next)[0].text, /PARTHESHKUMAR/);
  assert.deepEqual(notices(next, { ...next, connected: false }).map((n) => n.kind), ['cut_off']);
  assert.deepEqual(notices(next, next), []);
});
