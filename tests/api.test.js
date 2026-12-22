'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const apiMod = require('../src/main/api');
const { Offline } = require('../src/main/sync');

test('calls OneNexa with the sign-in, and sorts "can\'t reach" from "refused"', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push([req.method, req.url, req.headers.authorization]);
    if (req.url === '/api/tasks') { res.writeHead(200, { 'Content-Type': 'application/json' }); return res.end('[{"id":"t1"}]'); }
    if (req.url === '/api/todos/x') { res.writeHead(403); return res.end('{"detail":"Not authorized"}'); }
    if (req.url === '/api/busy') { res.writeHead(503); return res.end(''); }
    res.writeHead(401); res.end('{}');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  let signedOut = false;
  const api = apiMod.create({ getToken: () => 'tok', base: `http://127.0.0.1:${srv.address().port}/api`, onUnauthorized: () => { signedOut = true; } });
  try {
    assert.deepEqual(await api.get('/tasks'), [{ id: 't1' }]);
    assert.equal(seen[0][2], 'Bearer tok');
    await assert.rejects(api.request('PATCH', '/todos/x', {}), (e) => e.status === 403 && /Not authorized/.test(e.message));
    await assert.rejects(api.get('/busy'), Offline);            // busy: try again later
    await assert.rejects(api.get('/other'), Offline);           // signed out: keep the changes, sign in again
    assert.equal(signedOut, true);
    const none = apiMod.create({ getToken: () => null });
    await assert.rejects(none.get('/tasks'), Offline);
  } finally { srv.close(); }
});

test('the person signed in is read from the sign-in token', () => {
  const tok = ['x', Buffer.from(JSON.stringify({ sub: 'user-42' })).toString('base64url'), 'sig'].join('.');
  assert.equal(apiMod.userFromToken(tok), 'user-42');
  assert.equal(apiMod.userFromToken('garbage'), null);
});
