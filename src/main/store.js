'use strict';

/**
 * The offline copy on this computer, one folder per person signed in.
 *
 *   tasks.json, todos.json   the records as OneNexa last sent them, plus local edits not yet synced
 *   outbox.json              changes made here, in order, waiting to go to OneNexa
 *   conflicts.json           changes OneNexa refused or that clashed with a newer edit by someone else
 *   meta.json                when the copy was last refreshed
 *
 * Plain JSON files written atomically (write to .tmp, then rename), so a power cut never leaves half a file. The
 * interface (get/put/list/remove) is all the rest of the app uses, so this can become SQLite later without changes
 * elsewhere.
 */

const fs = require('fs');
const path = require('path');

const KINDS = ['tasks', 'todos', 'dsc', 'documents', 'clients'];

function create(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const file = (name) => path.join(dir, `${name}.json`);
  const cache = {};

  function read(name, fallback) {
    if (name in cache) return cache[name];
    try { cache[name] = JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { cache[name] = fallback; }
    return cache[name];
  }
  function write(name, value) {
    cache[name] = value;
    const tmp = file(name) + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(value));
    fs.renameSync(tmp, file(name));
  }

  const records = (kind) => {
    if (!KINDS.includes(kind)) throw new Error(`Unknown kind: ${kind}`);
    return read(kind, {});
  };

  return {
    dir,
    /** Every record of a kind, newest first. Each is { id, data, base_updated_at, dirty, deleted }. */
    list(kind) {
      return Object.values(records(kind)).filter((r) => !r.deleted)
        .sort((a, b) => String(b.data.updated_at || b.data.created_at || '').localeCompare(String(a.data.updated_at || a.data.created_at || '')));
    },
    get(kind, id) { return records(kind)[id] || null; },
    put(kind, rec) { const all = records(kind); all[rec.id] = rec; write(kind, all); return rec; },
    remove(kind, id) { const all = records(kind); delete all[id]; write(kind, all); },
    replaceAll(kind, map) { write(kind, map); },
    /** A record created here got its real id from OneNexa. */
    rename(kind, oldId, newId) {
      const all = records(kind);
      if (!all[oldId]) return;
      all[newId] = { ...all[oldId], id: newId, data: { ...all[oldId].data, id: newId } };
      delete all[oldId];
      write(kind, all);
    },
    outbox() { return read('outbox', []); },
    setOutbox(list) { write('outbox', list); },
    conflicts() { return read('conflicts', []); },
    setConflicts(list) { write('conflicts', list.slice(-200)); },
    meta() { return read('meta', {}); },
    setMeta(m) { write('meta', { ...read('meta', {}), ...m }); },
  };
}

module.exports = { create, KINDS };
