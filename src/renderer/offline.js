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

// The registers and clients: look things up, take a DSC or document OUT / bring it IN, edit notes and contact details.
const READ_ONLY = {
  dsc: { empty: 'No DSCs in your offline copy.', title: (r) => r.holder_name,
    info: (r) => [r.dsc_type, r.associated_with, r.expiry_date ? `Expires ${day(r.expiry_date)}` : null, r.current_status ? `Status: ${r.current_status}` : null] },
  documents: { empty: 'No documents in your offline copy.', title: (r) => r.document_name || r.name || r.document_type,
    info: (r) => [r.holder_name, r.document_type, r.valid_upto ? `Valid to ${day(r.valid_upto)}` : null, r.current_status ? `Status: ${r.current_status}` : null] },
  clients: { empty: 'No clients in your offline copy.', title: (r) => r.company_name || r.name,
    info: (r) => [r.client_type, r.phone || r.mobile, r.email, r.gstin || r.pan] },
};
const matches = (r, q) => !q || JSON.stringify(r).toLowerCase().includes(q);

async function render() {
  const q = ($('search').value || '').trim().toLowerCase();
  const rows = (await onenexaOffline.list(tab)).filter((r) => matches(r, q));
  const list = $('list');
  list.replaceChildren();
  $('add').hidden = !!READ_ONLY[tab];
  const ro = READ_ONLY[tab];
  if (!rows.length) {
    list.append(el('li', { class: 'empty' }, q ? 'Nothing matches.' : ro ? ro.empty : tab === 'tasks' ? 'No tasks in your offline copy.' : 'No to-dos in your offline copy.'));
    return;
  }
  if (ro) {
    for (const r of rows.slice(0, 500)) {
      const info = ro.info(r).filter(Boolean).join(' · ');
      const moves = tab === 'dsc' || tab === 'documents';
      const st = String(r.current_status || 'IN').toUpperCase();
      list.append(el('li', {},
        el('div', { class: 'title' }, el('b', {}, ro.title(r) || '(no name)'), info ? el('div', { class: 'meta' }, info) : null),
        r._dirty ? el('span', { class: 'wait', title: 'Saved on this computer; goes to OneNexa when you are online' }, 'Waiting to sync') : null,
        moves ? el('span', { class: `pillst ${st === 'OUT' ? 'out' : 'in'}` }, st) : null,
        moves ? el('button', { onclick: () => moveDialog(r, st === 'OUT' ? 'IN' : 'OUT') }, st === 'OUT' ? 'Mark IN' : 'Mark OUT') : null,
        el('button', { onclick: () => editDialog(r) }, 'Edit')));
    }
    if (rows.length > 500) list.append(el('li', { class: 'empty' }, `${rows.length - 500} more: search to find them.`));
    return;
  }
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

// ── Small forms (IN/OUT, notes, contact details) ──
function ask({ title, sub, fields, ok = 'Save' }) {
  return new Promise((resolve) => {
    const dlg = $('edit');
    $('editTitle').textContent = title;
    $('editSub').textContent = sub || '';
    $('editOk').textContent = ok;
    const body = $('editBody');
    body.replaceChildren(...fields.map((f) => el('label', {}, f.label,
      f.type === 'textarea' ? el('textarea', { name: f.name, rows: 3 }, f.value || '')
        : el('input', { name: f.name, value: f.value || '', type: f.type || 'text', required: !!f.required, placeholder: f.placeholder || '' }))));
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return resolve(null);
      const out = {};
      for (const f of fields) out[f.name] = body.querySelector(`[name="${f.name}"]`).value.trim();
      resolve(out);
    };
    dlg.returnValue = '';
    dlg.showModal();
  });
}

async function moveDialog(r, type) {
  const v = await ask({
    title: type === 'OUT' ? 'Mark OUT' : 'Mark IN', sub: READ_ONLY[tab].title(r), ok: type === 'OUT' ? 'Mark OUT' : 'Mark IN',
    fields: [{ name: 'person_name', label: type === 'OUT' ? 'Given to' : 'Received from', required: true, placeholder: 'Name' },
             { name: 'notes', label: 'Notes', type: 'textarea' }],
  });
  if (v) await change('movement', r.id, { movement_type: type, person_name: v.person_name, notes: v.notes || null });
}

async function editDialog(r) {
  const fields = tab === 'clients'
    ? [{ name: 'phone', label: 'Phone', value: r.phone || r.mobile || '', type: 'tel' }, { name: 'email', label: 'E-mail', value: r.email || '', type: 'email' },
       { name: 'notes', label: 'Notes', value: r.notes || '', type: 'textarea' }]
    : [{ name: 'notes', label: 'Notes', value: r.notes || '', type: 'textarea' }];
  const v = await ask({ title: 'Edit', sub: READ_ONLY[tab].title(r), fields });
  if (!v) return;
  const changed = {};
  for (const [k, val] of Object.entries(v)) if ((r[k] || '') !== val) changed[k] = val;
  if (Object.keys(changed).length) await change('update', r.id, changed);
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
    $('search').value = '';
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
$('search').addEventListener('input', () => render());
onenexaOffline.onStatus((s) => { status(s); render(); });
render(); status();
