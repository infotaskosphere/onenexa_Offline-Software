'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const storeMod = require('../src/main/store');
const syncMod = require('../src/main/sync');

/** A pretend OneNexa: tasks and to-dos in memory, with the same routes. */
function fakeOneNexa() {
  const db = { tasks: {}, todos: {}, dsc: {}, documents: {}, clients: {} };
  let n = 0;
  let up = true;
  const calls = [];
  const stamp = () => new Date(Date.parse('2026-12-22T08:00:00Z') + (++n) * 1000).toISOString();
  const kindOf = (p) => p.split('?')[0].split('/')[1];
  const idOf = (p) => decodeURIComponent(p.split('/')[2] || '');
  async function request(method, p, body) {
    calls.push([method, p, body]);
    if (!up) throw new syncMod.Offline('no internet');
    const kind = kindOf(p);
    if (method === 'GET') return kind === 'dsc' ? { data: Object.values(db.dsc), total: Object.keys(db.dsc).length } : Object.values(db[kind]);
    if (method === 'POST' && !p.endsWith('/movement')) { const id = `srv-${n + 1}`; const at = stamp(); db[kind][id] = { ...body, id, created_at: at, updated_at: at }; return db[kind][id]; }
    const id = idOf(p);
    if (!db[kind][id]) throw Object.assign(new Error('Task not found'), { status: 404, detail: 'Task not found' });
    if (method === 'PATCH') { db[kind][id] = { ...db[kind][id], ...body, updated_at: stamp() }; return db[kind][id]; }
    if (method === 'POST' && p.endsWith('/movement')) {          // OneNexa's IN/OUT log
      const id = decodeURIComponent(p.split('/')[2]);
      if (!db[kind][id]) throw Object.assign(new Error('DSC not found'), { status: 404 });
      const log = [...(db[kind][id].movement_log || []), { ...body, recorded_at: stamp() }];
      db[kind][id] = { ...db[kind][id], current_status: body.movement_type, movement_log: log };
      return { message: 'ok' };
    }
    if (method === 'PUT') { db[kind][id] = { ...body, id }; return db[kind][id]; }        // the whole record, as OneNexa's PUT routes want
    if (method === 'DELETE') { delete db[kind][id]; return { ok: true }; }
  }
  return { db, calls, setUp: (v) => { up = v; }, stamp,
    api: { request, get: (p) => request('GET', p), post: (p, b) => request('POST', p, b) } };
}

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'onenexa-'));
  const one = fakeOneNexa();
  const store = storeMod.create(dir);
  const sync = syncMod.create({ store, api: one.api });
  return { one, store, sync, dir };
}

test('the copy is refreshed from OneNexa, and shows what everyone sees', async () => {
  const { one, store, sync } = setup();
  one.db.tasks.t1 = { id: 't1', title: 'GSTR-3B for Mehta', status: 'pending', updated_at: one.stamp() };
  one.db.todos.d1 = { id: 'd1', title: 'Call bank', is_completed: false, updated_at: one.stamp() };
  await sync.refresh();
  assert.deepEqual(store.list('tasks').map((r) => r.data.title), ['GSTR-3B for Mehta']);
  assert.deepEqual(store.list('todos').map((r) => r.data.title), ['Call bank']);
  assert.ok(store.meta().refreshed_at);
});

test('work done offline is kept on this computer and sent in order when the internet is back', async () => {
  const { one, store, sync } = setup();
  one.db.tasks.t1 = { id: 't1', title: 'Audit file', status: 'pending', updated_at: one.stamp() };
  await sync.refresh();
  one.setUp(false);
  const made = sync.change({ kind: 'tasks', action: 'create', fields: { title: 'New ROC filing', priority: 'high', status: 'pending' } });
  sync.change({ kind: 'tasks', action: 'update', id: made.id, fields: { status: 'in_progress' } });   // edited before it was ever sent
  sync.change({ kind: 'tasks', action: 'update', id: 't1', fields: { status: 'completed' } });
  sync.change({ kind: 'todos', action: 'create', fields: { title: 'Collect DSC' } });
  await assert.rejects(sync.push(), syncMod.Offline);                 // no internet: nothing lost
  assert.equal(store.outbox().length, 4);
  assert.equal(store.get('tasks', 't1').data.status, 'completed');    // shown at once on this computer
  one.setUp(true);
  const r = await sync.syncNow();
  assert.equal(r.sent, 4);
  assert.equal(r.waiting, 0);
  const created = Object.values(one.db.tasks).find((t) => t.title === 'New ROC filing');
  assert.equal(created.status, 'in_progress');                         // the later edit followed the new id
  assert.equal(one.db.tasks.t1.status, 'completed');
  assert.ok(Object.values(one.db.todos).some((t) => t.title === 'Collect DSC'));
  assert.ok(!store.list('tasks').some((r2) => r2.id.startsWith(syncMod.LOCAL_PREFIX)));   // real ids now
  // OneNexa's own fields are never sent back.
  assert.ok(one.calls.filter((c) => c[0] !== 'GET').every((c) => !c[2] || (!('updated_at' in c[2]) && !('id' in c[2]))));
});

test('an offline edit does not overwrite a newer change someone else made in OneNexa', async () => {
  const { one, store, sync } = setup();
  one.db.tasks.t1 = { id: 't1', title: 'TDS return', status: 'pending', updated_at: one.stamp() };
  await sync.refresh();
  sync.change({ kind: 'tasks', action: 'update', id: 't1', fields: { status: 'completed' } });   // offline here
  one.db.tasks.t1 = { ...one.db.tasks.t1, status: 'in_progress', assigned_to_name: 'Riya', updated_at: one.stamp() };   // a colleague, meanwhile
  await sync.refresh();                                                  // sees their version, keeps ours on top
  assert.equal(store.get('tasks', 't1').data.status, 'completed');
  const r = await sync.syncNow();
  assert.equal(one.db.tasks.t1.status, 'in_progress');                  // theirs kept
  assert.equal(r.conflicts, 1);
  assert.match(store.conflicts()[0].reason, /someone else/);
  assert.equal(store.get('tasks', 't1').data.status, 'in_progress');
});

test('a change OneNexa refuses is set aside, not retried for ever', async () => {
  const { one, store, sync } = setup();
  one.db.todos.d1 = { id: 'd1', title: 'Old to-do', updated_at: one.stamp() };
  await sync.refresh();
  sync.change({ kind: 'todos', action: 'update', id: 'd1', fields: { is_completed: true } });
  delete one.db.todos.d1;                                                // removed on the web meanwhile
  const r = await sync.syncNow();
  assert.equal(r.waiting, 0);
  assert.equal(store.conflicts().length, 1);
  assert.match(store.conflicts()[0].reason, /not found/i);
});

test('a to-do added and deleted while offline never reaches OneNexa', async () => {
  const { one, store, sync } = setup();
  const made = sync.change({ kind: 'todos', action: 'create', fields: { title: 'Typo' } });
  sync.change({ kind: 'todos', action: 'delete', id: made.id });
  assert.equal(store.outbox().length, 0);
  await sync.syncNow();
  assert.equal(Object.keys(one.db.todos).length, 0);
});

test('the copy survives a restart (files on this computer)', async () => {
  const { store, sync, dir } = setup();
  sync.change({ kind: 'todos', action: 'create', fields: { title: 'Survives' } });
  const again = storeMod.create(dir);
  assert.deepEqual(again.list('todos').map((r) => r.data.title), ['Survives']);
  assert.equal(again.outbox().length, 1);
  assert.ok(store);
});

test('the DSC Register, Document Register and clients are copied too; a DSC (no "updated at") still detects clashes', async () => {
  const { one, store, sync } = setup();
  one.db.dsc.k1 = { id: 'k1', holder_name: 'RITA MANISH GOSWAMI', dsc_type: 'Class 3', expiry_date: '2028-11-04', current_status: 'IN' };
  one.db.documents.c1 = { id: 'c1', document_name: 'Rent agreement', holder_name: 'Mehta' };
  one.db.clients.p1 = { id: 'p1', company_name: 'Mehta Traders', phone: '9825012345' };
  await sync.refresh();
  assert.equal(store.list('dsc')[0].data.holder_name, 'RITA MANISH GOSWAMI');
  assert.equal(store.list('documents').length, 1);
  assert.equal(store.list('clients')[0].data.phone, '9825012345');
  assert.equal(store.list('todos').length, 0);                      // nothing mixed between registers
  // An edit sends the whole DSC record (OneNexa's PUT), keeping fields not changed here.
  sync.change({ kind: 'dsc', action: 'update', id: 'k1', fields: { current_status: 'OUT' } });
  await sync.syncNow();
  assert.deepEqual(one.db.dsc.k1, { id: 'k1', holder_name: 'RITA MANISH GOSWAMI', dsc_type: 'Class 3', expiry_date: '2028-11-04', current_status: 'OUT', movement_log: [] });
  // Someone changes the same DSC on the web while this computer has an edit waiting: theirs is kept.
  sync.change({ kind: 'dsc', action: 'update', id: 'k1', fields: { notes: 'with Riya' } });
  one.db.dsc.k1 = { ...one.db.dsc.k1, expiry_date: '2029-01-01' };       // a real edit on the web
  await sync.refresh();
  const r = await sync.syncNow();
  assert.equal(r.conflicts, 1);
  assert.equal(one.db.dsc.k1.expiry_date, '2029-01-01');
  assert.equal(one.db.dsc.k1.notes, undefined);
});

test('a register this person may not see is left out, the others still refresh', async () => {
  const { one, store } = setup();
  one.db.tasks.t1 = { id: 't1', title: 'Mine', updated_at: one.stamp() };
  const api = { ...one.api, get: async (p) => { if (p.startsWith('/documents')) throw Object.assign(new Error('Forbidden'), { status: 403 }); return one.api.get(p); } };
  const sync = syncMod.create({ store, api });
  await sync.refresh();
  assert.equal(store.list('tasks').length, 1);
  assert.equal(store.list('documents').length, 0);
});

test('a DSC taken OUT and brought back IN offline is recorded in OneNexa\'s IN/OUT log, in order, with the real time', async () => {
  const { one, store, sync } = setup();
  one.db.dsc.k1 = { id: 'k1', holder_name: 'RITA MANISH GOSWAMI', current_status: 'IN', movement_log: [] };
  await sync.refresh();
  one.setUp(false);
  assert.throws(() => sync.change({ kind: 'dsc', action: 'movement', id: 'k1', fields: { movement_type: 'OUT' } }), /name/);
  sync.change({ kind: 'dsc', action: 'movement', id: 'k1', fields: { movement_type: 'OUT', person_name: 'Client: Rita', notes: 'For GST filing' } });
  assert.equal(store.get('dsc', 'k1').data.current_status, 'OUT');      // shown at once on this computer
  sync.change({ kind: 'dsc', action: 'movement', id: 'k1', fields: { movement_type: 'IN', person_name: 'Riya (office)' } });
  one.setUp(true);
  const r = await sync.syncNow();
  assert.equal(r.waiting, 0);
  assert.deepEqual(one.db.dsc.k1.movement_log.map((m) => m.movement_type), ['OUT', 'IN']);
  assert.equal(one.db.dsc.k1.current_status, 'IN');
  assert.match(one.db.dsc.k1.movement_log[0].notes, /For GST filing · Recorded offline at /);
  // A notes edit afterwards sends the record without the log (OneNexa keeps the log itself).
  sync.change({ kind: 'dsc', action: 'update', id: 'k1', fields: { notes: 'Kept in drawer 2' } });
  await sync.syncNow();
  assert.equal(one.db.dsc.k1.notes, 'Kept in drawer 2');
  assert.equal(one.db.dsc.k1.movement_log.length, 2);                     // the IN/OUT log is never wiped
  assert.equal(store.conflicts().length, 0);                              // our own IN/OUT is not a clash
});

test('client contact details edited offline go to OneNexa', async () => {
  const { one, sync } = setup();
  one.db.clients.p1 = { id: 'p1', company_name: 'Mehta Traders', phone: '9825012345', email: 'old@mehta.in', updated_at: one.stamp() };
  await sync.refresh();
  sync.change({ kind: 'clients', action: 'update', id: 'p1', fields: { phone: '9909011111', email: 'accounts@mehta.in' } });
  await sync.syncNow();
  assert.equal(one.db.clients.p1.phone, '9909011111');
  assert.equal(one.db.clients.p1.company_name, 'Mehta Traders');        // the rest of the record kept
});

test('the client list is fetched again only after half an hour, unless everything is asked for', async () => {
  const one = fakeOneNexa();
  const store = storeMod.create(fs.mkdtempSync(path.join(os.tmpdir(), 'onenexa-')));
  let t = 0;
  const sync = syncMod.create({ store, api: one.api, clock: () => t });
  const fetches = () => one.calls.filter(([m, p]) => m === 'GET' && p === '/clients').length;
  await sync.syncNow();
  t += 60 * 1000;
  await sync.syncNow();
  assert.equal(fetches(), 1);
  await sync.syncNow({ all: true });
  assert.equal(fetches(), 2);
  t += 31 * 60 * 1000;
  await sync.syncNow();
  assert.equal(fetches(), 3);
});
