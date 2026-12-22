'use strict';
/* global onenexaOffline */

const $ = (id) => document.getElementById(id);
let tab = 'tasks';
const STATUSES = [['pending', 'Pending'], ['in_progress', 'In progress'], ['completed', 'Completed']];

function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids) if (k != null) n.append(k.nodeType ? k : document.createTextNode(String(k)));
  return n;
}
const day = (v) => { if (!v) return ''; const d = new Date(v); return isNaN(d) ? '' : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }); };

async function render() {
  const rows = await onenexaOffline.list(tab);
  const list = $('list');
  list.replaceChildren();
  if (!rows.length) { list.append(el('li', { class: 'empty' }, tab === 'tasks' ? 'No tasks in your offline copy.' : 'No to-dos in your offline copy.')); return; }
  for (const r of rows) {
    const done = tab === 'tasks' ? r.status === 'completed' : !!r.is_completed;
    const info = [r.due_date ? `Due ${day(r.due_date)}` : null, tab === 'tasks' && r.priority ? r.priority : null,
      tab === 'tasks' && r.assigned_to_name ? `For ${r.assigned_to_name}` : null].filter(Boolean).join(' · ');
    const li = el('li', { class: done ? 'done' : '' },
      tab === 'todos'
        ? el('input', { type: 'checkbox', checked: done, 'aria-label': 'Done', onchange: (e) => change('update', r.id, { is_completed: e.target.checked, status: e.target.checked ? 'completed' : 'pending' }) })
        : null,
      el('div', { class: 'title' }, el('b', {}, r.title || '(no title)'), info ? el('div', { class: 'meta' }, info) : null),
      r._dirty ? el('span', { class: 'wait', title: 'Saved on this computer; goes to OneNexa when you are online' }, 'Waiting to sync') : null,
      tab === 'tasks'
        ? el('select', { class: 'status', 'aria-label': 'Status', onchange: (e) => change('update', r.id, { status: e.target.value }) },
          ...STATUSES.map(([v, label]) => el('option', { value: v, selected: (r.status || 'pending') === v }, label)))
        : el('button', { title: 'Delete', onclick: () => { if (confirm('Delete this to-do?')) change('delete', r.id); } }, 'Delete'));
    list.append(li);
  }
}

async function change(action, id, fields) {
  try { await onenexaOffline.change({ kind: tab, action, id, fields }); } catch (e) { alert(e.message); }
  render(); status();
}

async function status(s) {
  s = s || await onenexaOffline.status();
  const notes = $('notes');
  notes.replaceChildren();
  $('pill').textContent = s.online ? (s.waiting ? `Syncing ${s.waiting}…` : 'Online') : 'Offline';
  $('pill').className = 'pill' + (s.online ? ' ok' : '');
  $('back').hidden = !s.online;
  if (!s.signedIn) notes.append(el('div', { class: 'note red' }, 'Sign in to OneNexa once while online, so this computer keeps a copy of your tasks and to-dos.'));
  if (s.waiting) notes.append(el('div', { class: 'note amber' }, `${s.waiting} change${s.waiting === 1 ? '' : 's'} saved on this computer, waiting to go to OneNexa.`));
  if (s.conflicts) {
    const list = await onenexaOffline.conflicts();
    notes.append(el('div', { class: 'note red' },
      el('b', {}, `${s.conflicts} offline change${s.conflicts === 1 ? ' was' : 's were'} not applied. `),
      ...list.slice(-5).map((c) => el('div', {}, `${c.fields && c.fields.title ? c.fields.title + ': ' : ''}${c.reason}`)),
      el('button', { style: 'margin-top:6px', onclick: async () => { await onenexaOffline.clearConflicts(); status(); } }, 'Dismiss')));
  }
  if (s.refreshed_at) $('sub').textContent = `${s.online ? 'Back online.' : "You're not connected to the internet."} Your copy was last updated ${new Date(s.refreshed_at).toLocaleString()}.`;
}

for (const b of document.querySelectorAll('.tabs button')) {
  b.addEventListener('click', () => {
    tab = b.dataset.tab;
    for (const x of document.querySelectorAll('.tabs button')) x.setAttribute('aria-selected', String(x === b));
    $('add').elements.title.placeholder = tab === 'tasks' ? 'Add a task…' : 'Add a to-do…';
    $('priority').hidden = tab !== 'tasks';
    render();
  });
}
$('add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const fields = { title: f.elements.title.value.trim() };
  if (!fields.title) return;
  if (f.elements.due_date.value) fields.due_date = new Date(f.elements.due_date.value + 'T00:00:00').toISOString();
  if (tab === 'tasks') { fields.priority = f.elements.priority.value; fields.status = 'pending'; }
  await change('create', null, fields);
  f.reset();
});
$('back').addEventListener('click', () => onenexaOffline.goOnline());
onenexaOffline.onStatus((s) => { status(s); render(); });
render(); status();
