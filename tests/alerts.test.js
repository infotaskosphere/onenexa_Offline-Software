'use strict';
const test = require('node:test');
const assert = require('node:assert');
const alerts = require('../src/main/alerts');
const { Offline } = require('../src/main/sync');

test('new tasks and reminders pop up once; nothing old pops up when the computer starts', async () => {
  const asked = [];
  const answers = [
    { now: 'T0', alerts: [] },
    { now: 'T1', alerts: [{ kind: 'task', id: 't1', title: 'File GSTR-3B' }, { kind: 'reminder', id: 'r1', title: 'Call Mehta' }] },
    { now: 'T2', alerts: [{ kind: 'task', id: 't1', title: 'File GSTR-3B' }] },
  ];
  const shown = [];
  let saved = null;
  const a = alerts.create({
    api: () => ({ get: async (p) => { asked.push(p); return answers.shift(); } }),
    show: (x) => shown.push(x.title), save: (v) => { saved = v; }, logger: { warn() {} },
  });
  await a.tick(); await a.tick(); await a.tick();
  assert.deepEqual(asked, ['/desktop/alerts', '/desktop/alerts?since=T0', '/desktop/alerts?since=T1']);
  assert.deepEqual(shown, ['File GSTR-3B', 'Call Mehta']);
  assert.equal(saved, 'T2');
});

test('without internet it asks again later from the same point; signed out it does not ask', async () => {
  let fail = true;
  const asked = [];
  const a = alerts.create({
    load: () => 'T5',
    api: () => ({ get: async (p) => { asked.push(p); if (fail) throw new Offline('no internet'); return { now: 'T6', alerts: [] }; } }),
    show: () => {}, logger: { warn() {} },
  });
  await a.tick(); fail = false; await a.tick();
  assert.deepEqual(asked, ['/desktop/alerts?since=T5', '/desktop/alerts?since=T5']);
  const none = alerts.create({ api: () => null, show: () => {} });
  assert.equal(await none.tick(), 0);
});
