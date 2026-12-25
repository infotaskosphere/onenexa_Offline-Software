'use strict';

/**
 * Sync between the offline copy on this computer and OneNexa (which keeps everything in the firm's MongoDB).
 *
 * The shared data lives in OneNexa, live: everyone on the web app, phones and other computers sees the same tasks and
 * to-dos. This computer keeps a copy so the work goes on without internet:
 *
 *   refresh()  fetches the tasks and to-dos this person can see (OneNexa applies the same permissions as on the web)
 *   change()   records an edit made here: saved at once in the copy, and queued in the outbox
 *   push()     sends the outbox to OneNexa in order, once it can be reached
 *
 * Clashes: an edit made here is not sent if someone changed that record in OneNexa after this computer last saw it.
 * OneNexa's version is kept, and the local edit goes to the conflicts list for the person to look at, so nobody's
 * work is overwritten silently. OneNexa refusing a change (no permission, a deleted record) also goes there.
 *
 * Uses only OneNexa's existing routes (/api/tasks, /api/todos), so whatever the web app allows, this allows.
 */

const crypto = require('crypto');

/** Every DSC, 500 at a time (OneNexa's page size for the register). */
async function allPages(api, path) {
  const out = [];
  for (let page = 1; page <= 100; page++) {
    const r = await api.get(`${path}?page=${page}&limit=500`);
    const rows = (r && (r.data || r.items)) || (Array.isArray(r) ? r : []);
    out.push(...rows);
    if (!r || Array.isArray(r) || rows.length < 500 || out.length >= (r.total || 0)) break;
  }
  return out;
}

// What this computer keeps a copy of, and how OneNexa changes each. PATCH sends only what changed; PUT sends the
// whole record (OneNexa's routes for those expect it).
const KIND_API = {
  tasks: { list: '/tasks', create: '/tasks', one: (id) => `/tasks/${encodeURIComponent(id)}`, update: 'PATCH' },
  todos: { list: '/todos', create: '/todos', one: (id) => `/todos/${encodeURIComponent(id)}`, update: 'PATCH' },
  // PUT routes that take the whole record, IN/OUT log included: an edit starts from OneNexa's latest copy, or the log
  // would be wiped.
  dsc: { list: (api) => allPages(api, '/dsc'), create: '/dsc', one: (id) => `/dsc/${encodeURIComponent(id)}`, update: 'PUT', fresh: true },
  documents: { list: '/documents', create: '/documents', one: (id) => `/documents/${encodeURIComponent(id)}`, update: 'PUT', fresh: true },
  clients: { list: '/clients', create: '/clients', one: (id) => `/clients/${encodeURIComponent(id)}`, update: 'PUT' },
};
const LOCAL_PREFIX = 'local-';
// Large lists that change rarely are downloaded less often than the rest: the client list alone is over 1 MB, and
// fetching it every minute used up the database's weekly allowance and slowed OneNexa for everyone.
const REFRESH_EVERY_MS = { clients: 30 * 60 * 1000 };
// Fields OneNexa sets itself: never sent back.
const SERVER_FIELDS = new Set(['id', '_id', 'created_at', 'updated_at', 'created_by', 'created_by_name', 'assigned_to_name',
  'company_id', 'user_id', 'comments', 'completed_at']);

class Offline extends Error {}

/** A record's version: its "updated at" time, or (for records OneNexa keeps no such time for, like the DSC Register)
 *  a fingerprint of its contents. Any difference from the version last seen means someone changed it. */
// Taking a DSC or document OUT and bringing it IN is an event, not an edit of the record: it never counts as a clash.
const MOVEMENT_FIELDS = new Set(['movement_log', 'current_status', 'current_location', 'taken_by', 'taken_date']);

function stamp(r) {
  if (!r) return '';
  if (r.updated_at) return String(r.updated_at);
  const keys = Object.keys(r).filter((k) => !k.startsWith('_') && !MOVEMENT_FIELDS.has(k)).sort();
  return 'h:' + crypto.createHash('sha1').update(JSON.stringify(keys.map((k) => [k, r[k]]))).digest('hex');
}

function create({ store, api, now = () => new Date().toISOString(), newId = () => LOCAL_PREFIX + Math.random().toString(36).slice(2, 12), clock = () => Date.now() }) {
  let pushing = null;
  const fetchedAt = {};

  /** Refresh the copy from OneNexa. Local edits not yet sent are kept on top. */
  async function refresh({ all = false } = {}) {
    for (const kind of Object.keys(KIND_API)) {
      if (!all && REFRESH_EVERY_MS[kind] && fetchedAt[kind] !== undefined && clock() - fetchedAt[kind] < REFRESH_EVERY_MS[kind]) continue;
      const k = KIND_API[kind];
      let rows;
      try {
        rows = typeof k.list === 'function' ? await k.list(api) : await api.get(k.list);
      } catch (e) {
        if (e instanceof Offline || !e.status) throw e;
        continue;                  // this person can't see this register (no permission): leave it out
      }
      const list = Array.isArray(rows) ? rows : (rows && (rows.tasks || rows.items)) || [];
      const next = {};
      for (const row of list) {
        if (!row || !row.id) continue;
        const mine = store.get(kind, row.id);
        if (mine && mine.dirty) {
          next[row.id] = { ...mine, server: row };            // keep the local edit, remember OneNexa's version
        } else {
          next[row.id] = { id: row.id, data: row, base_updated_at: stamp(row), dirty: false };
        }
      }
      for (const rec of store.list(kind)) {                    // made here and not sent yet: still waiting
        if (rec.id.startsWith(LOCAL_PREFIX)) next[rec.id] = rec;
      }
      store.replaceAll(kind, next);
      fetchedAt[kind] = clock();
    }
    store.setMeta({ refreshed_at: now() });
  }

  /**
   * An edit made on this computer: { kind, action: 'create' | 'update' | 'delete', id?, fields? }.
   * Returns the record as it is now in the copy.
   */
  function change({ kind, action, id, fields = {} }) {
    if (!KIND_API[kind]) throw new Error(`Unknown kind: ${kind}`);
    const at = now();
    let rec;
    if (action === 'create') {
      const tmp = newId();
      rec = store.put(kind, { id: tmp, data: { ...fields, id: tmp, created_at: at, updated_at: at }, base_updated_at: '', dirty: true });
      store.setOutbox([...store.outbox(), { kind, action, id: tmp, fields, at }]);
      return rec;
    }
    const cur = store.get(kind, id);
    if (!cur) throw new Error('Not in the offline copy.');
    if (action === 'update') {
      rec = store.put(kind, { ...cur, data: { ...cur.data, ...fields, updated_at: at }, dirty: true });
      // Several edits to one record merge into one change, sent with the version it started from.
      const out = store.outbox();
      const same = out.find((o) => o.kind === kind && o.id === id && o.action === 'update');
      if (same) same.fields = { ...same.fields, ...fields };
      else out.push({ kind, action, id, fields, base: cur.base_updated_at, at });
      store.setOutbox(out);
      return rec;
    }
    if (action === 'movement') {
      // A DSC or document taken OUT or brought back IN: an event, recorded in OneNexa's movement log when sent.
      if (!['dsc', 'documents'].includes(kind)) throw new Error('Only DSCs and documents move IN and OUT.');
      const type = String(fields.movement_type || '').toUpperCase();
      if (!['IN', 'OUT'].includes(type)) throw new Error('Choose IN or OUT.');
      if (!String(fields.person_name || '').trim()) throw new Error('Whose hands is it in? Enter the person\'s name.');
      const entry = { movement_type: type, person_name: String(fields.person_name).trim(), notes: fields.notes || null, timestamp: at, offline: true };
      rec = store.put(kind, { ...cur, data: { ...cur.data, current_status: type,
        current_location: type === 'IN' ? 'with_company' : 'taken_by_client',
        movement_log: [...(cur.data.movement_log || []), entry] }, dirty: true });
      store.setOutbox([...store.outbox(), { kind, action, id, fields: entry, at }]);
      return rec;
    }
    if (action === 'delete') {
      if (id.startsWith(LOCAL_PREFIX)) {                       // never reached OneNexa: just drop it
        store.remove(kind, id);
        store.setOutbox(store.outbox().filter((o) => o.id !== id));
        return null;
      }
      store.put(kind, { ...cur, deleted: true, dirty: true });
      store.setOutbox([...store.outbox().filter((o) => !(o.id === id && o.action === 'update')),
        { kind, action, id, base: cur.base_updated_at, at }]);
      return null;
    }
    throw new Error(`Unknown action: ${action}`);
  }

  function clean(fields) {
    const out = {};
    for (const [k, v] of Object.entries(fields || {})) if (!SERVER_FIELDS.has(k)) out[k] = v;
    return out;
  }

  function conflict(op, reason, server) {
    store.setConflicts([...store.conflicts(), { ...op, reason, server: server || null, noted_at: now() }]);
  }

  /** Send the outbox. Stops (and keeps the rest) when OneNexa can't be reached. */
  async function pushOnce() {
    let sent = 0;
    const latest = {};                       // OneNexa's current records of a kind, fetched once per push when needed
    const current = async (kind, id) => {
      if (!latest[kind]) {
        const k = KIND_API[kind];
        const rows = typeof k.list === 'function' ? await k.list(api) : await api.get(k.list);
        latest[kind] = new Map((Array.isArray(rows) ? rows : []).map((r) => [r.id, r]));
      }
      return latest[kind].get(id) || null;
    };
    for (;;) {
      const out = store.outbox();
      if (!out.length) break;
      const op = out[0];
      const k = KIND_API[op.kind];
      try {
        if (op.action === 'create') {
          const made = await api.post(k.create, clean(op.fields));
          const realId = made && made.id;
          if (!realId) throw Object.assign(new Error('OneNexa did not return the new record.'), { status: 500 });
          store.rename(op.kind, op.id, realId);
          const rec = store.get(op.kind, realId);
          store.put(op.kind, { ...rec, data: { ...rec.data, ...made }, base_updated_at: stamp(made), dirty: false });
          // Later edits of this record were queued under its temporary id.
          store.setOutbox(out.slice(1).map((o) => (o.id === op.id ? { ...o, id: realId, base: stamp(made) } : o)));
        } else if (op.action === 'movement') {
          // An event, not an edit: always recorded (no clash), with when it really happened.
          const when = new Date(op.at);
          const note = [op.fields.notes, `Recorded offline at ${isNaN(when) ? op.at : when.toLocaleString('en-IN')}`].filter(Boolean).join(' · ');
          await api.post(`${k.one(op.id)}/movement`, { movement_type: op.fields.movement_type, person_name: op.fields.person_name, notes: note });
          delete latest[op.kind];
          const rec = store.get(op.kind, op.id);
          if (rec) store.put(op.kind, { ...rec, dirty: store.outbox().slice(1).some((o) => o.id === op.id) });
          store.setOutbox(out.slice(1));
        } else {
          const rec = store.get(op.kind, op.id);
          let theirs = rec && rec.server;
          if (k.fresh && op.action === 'update') {
            theirs = await current(op.kind, op.id);
            if (!theirs) throw Object.assign(new Error('Not found in OneNexa (removed on the web?)'), { status: 404 });
          }
          if (theirs && op.base && stamp(theirs) !== op.base) {
            // Someone changed it in OneNexa after this computer last saw it: keep theirs, show ours.
            conflict(op, 'Changed by someone else in OneNexa after you edited it offline. Their version was kept.', theirs);
            store.put(op.kind, { id: op.id, data: theirs, base_updated_at: stamp(theirs), dirty: false });
          } else if (op.action === 'update') {
            const base = k.fresh ? theirs : (rec ? rec.data : {});
            const body = k.update === 'PUT' ? clean({ ...base, ...op.fields }) : clean(op.fields);
            if (k.fresh) body.movement_log = theirs.movement_log || [];       // OneNexa's own IN/OUT log, unchanged
            await api.request(k.update, k.one(op.id), body);
            if (rec) store.put(op.kind, { ...rec, dirty: false, server: undefined });
          } else {
            await api.request('DELETE', k.one(op.id));
            store.remove(op.kind, op.id);
          }
          store.setOutbox(out.slice(1));
        }
        sent += 1;
      } catch (e) {
        if (e instanceof Offline || !e.status) throw e;          // can't reach OneNexa: try again later
        // OneNexa answered and refused (no permission, removed record): don't retry for ever.
        conflict(op, (e.detail || e.message || 'Refused by OneNexa').toString().slice(0, 300));
        const rec = store.get(op.kind, op.id);
        if (rec && rec.id.startsWith(LOCAL_PREFIX)) store.remove(op.kind, op.id);
        else if (rec) store.put(op.kind, { ...rec, dirty: false, deleted: false });
        store.setOutbox(store.outbox().slice(1));
      }
    }
    return sent;
  }

  async function push() {
    if (!pushing) pushing = pushOnce().finally(() => { pushing = null; });
    return pushing;
  }

  /** Push what is waiting, then refresh. */
  async function syncNow(opts = {}) {
    const sent = await push();
    await refresh({ all: opts.all || sent > 0 });           // "Sync now", or something was just sent: fetch everything
    return { sent, waiting: store.outbox().length, conflicts: store.conflicts().length };
  }

  return { refresh, change, push, syncNow, status: () => ({ waiting: store.outbox().length, conflicts: store.conflicts().length, ...store.meta() }) };
}

module.exports = { create, Offline, LOCAL_PREFIX };
