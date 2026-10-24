'use strict';

const SUPABASE_URL = 'https://cudktvjmvanwejtexuhe.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImN1ZGt0dmptdmFud2VqdGV4dWhlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTIzMTMxNTQsImV4cCI6MjEwNzg4OTE1NH0.BhOmwEFcp7on-tRoaeWmx3_dSedFOW3-Bd2wjLd83KQ';
const SIZES = ['S', 'M', 'L', 'XL', '2XL', '3XL'];
const SYNC_EVERY_MS = 30000;

const store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('flc.' + key); return v == null ? fallback : JSON.parse(v); }
    catch { return fallback; }
  },
  set(key, value) { localStorage.setItem('flc.' + key, JSON.stringify(value)); },
  del(key) { localStorage.removeItem('flc.' + key); },
};

const state = {
  password: null,
  seed: [],
  server: store.get('server', { items: [], marks: {} }),
  queue: store.get('queue', []),
  lastSync: store.get('lastSync', 0),
  syncing: false,
  syncError: null,
  device: store.get('device', null),
  filter: { q: '', status: 'all', ministry: '' },
};

const $ = (sel) => document.querySelector(sel);

// ---------- crypto: must match scripts/make_seed.py ----------

const b64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function decryptSeed(password) {
  const res = await fetch('/data.enc.json', { cache: 'no-cache' }).catch(() => caches.match('/data.enc.json'));
  if (!res || !res.ok) throw new Error('offline-no-data');
  const enc = await res.json();
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  const key = await crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: b64(enc.salt), iterations: enc.iterations, hash: 'SHA-256' },
    baseKey, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
  let plain;
  try {
    plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(enc.iv) }, key, b64(enc.data));
  } catch {
    throw new Error('wrong-password');
  }
  if (enc.gzip) {
    plain = await new Response(new Blob([plain]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return JSON.parse(new TextDecoder().decode(plain)).items;
}

// ---------- derived data ----------

function allItems() {
  const removed = new Set(state.queue.filter((o) => o.type === 'remove').map((o) => o.id));
  const seen = new Set();
  const out = [];
  const push = (item) => {
    if (seen.has(item.id) || removed.has(item.id)) return;
    seen.add(item.id);
    out.push(item);
  };
  state.seed.forEach(push);
  state.server.items.forEach(push);
  state.queue.filter((o) => o.type === 'add').forEach((o) => push({ ...o.item, source: 'app' }));
  return out;
}

function markFor(id) {
  let mark = state.server.marks[id] || null;
  for (const op of state.queue) {
    if (op.type === 'mark' && op.id === id && (!mark || op.at >= mark.t)) {
      mark = { d: op.delivered, t: op.at, by: op.device };
    }
  }
  return mark;
}

const isDelivered = (id) => !!(markFor(id) || {}).d;

function digitsVariants(s) {
  const d = String(s || '').replace(/\D/g, '');
  if (!d) return '';
  const local = d.startsWith('233') && d.length >= 12 ? '0' + d.slice(3) : d;
  return d + ' ' + local;
}

function haystack(item) {
  const text = [item.name, item.momoName, item.momoNumber, item.phone, item.reference, item.ticket,
    item.txid, item.ministry, item.size, item.note, item.paidAt].filter(Boolean).join(' ').toLowerCase();
  return text + ' ' + text.replace(/[^a-z0-9]/g, '') + ' ' + digitsVariants(item.momoNumber) + ' ' + digitsVariants(item.phone);
}

function matches(item, tokens) {
  if (!tokens.length) return true;
  const hay = item._hay || (item._hay = haystack(item));
  return tokens.every((t) => {
    if (hay.includes(t)) return true;
    const d = t.replace(/\D/g, '');
    if (d.length >= 4 && d.length === t.replace(/[\s+\-]/g, '').length) {
      const local = d.startsWith('233') && d.length >= 12 ? '0' + d.slice(3) : d;
      return hay.includes(d) || hay.includes(local);
    }
    const alnum = t.replace(/[^a-z0-9]/g, '');
    return alnum.length > 0 && hay.includes(alnum);
  });
}

// ---------- rendering ----------

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function fmtTime(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  return d.toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' });
}

function cardHtml(item) {
  const mark = markFor(item.id);
  const done = !!(mark && mark.d);
  const sub = item.source === 'momo' || item.source === 'manual' ? '<span class="mark" title="">°</span>'
    : item.source === 'app' ? '<span class="mark">+</span>' : '';
  const rows = [
    ['MoMo name', item.momoName],
    ['MoMo no.', item.momoNumber],
    ['Reference', item.reference],
    ['Ticket', item.ticket],
    ['Phone', item.phone],
    ['Paid', item.paid != null ? `GHS ${Number(item.paid).toFixed(2)}` : ''],
    ['Date', item.paidAt],
    ['Txn ID', item.txid],
  ].filter(([, v]) => v !== undefined && v !== null && v !== '');
  const action = done
    ? `<div class="given">✓ Given<small>${esc(fmtTime(mark.t))}${mark.by ? ' · ' + esc(mark.by) : ''}</small></div>
       <button class="btn link" data-undo="${esc(item.id)}">Undo</button>`
    : `<button class="btn deliver" data-deliver="${esc(item.id)}">Mark delivered</button>`;
  return `<li class="card${done ? ' done' : ''}">
    <div class="card-head">
      <div>
        <div class="name">${esc(item.name)}${sub}</div>
        <div class="shirt">
          <span class="tag">${esc(item.ministry)}</span>
          <span class="tag size">${esc(item.size)}</span>
          ${item.part ? `<span class="tag part">${esc(item.part)}</span>` : ''}
        </div>
      </div>
    </div>
    <dl class="details">${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
    ${item.note ? `<div class="note">${esc(item.note)}</div>` : ''}
    <div class="card-actions">${action}
      ${item.source === 'app' && !done ? `<button class="btn link" data-remove="${esc(item.id)}">Remove</button>` : ''}
    </div>
  </li>`;
}

function ministries(items) {
  return [...new Set(items.map((i) => i.ministry).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

function render() {
  const items = allItems();
  const { q, status, ministry } = state.filter;
  const tokens = q.toLowerCase().trim().split(/\s+/).filter(Boolean);
  const shown = items.filter((i) =>
    (!ministry || i.ministry === ministry) &&
    (status === 'all' || (status === 'done') === isDelivered(i.id)) &&
    matches(i, tokens));

  const given = items.filter((i) => isDelivered(i.id)).length;
  $('#stats').innerHTML = `<b>${given}</b> of <b>${items.length}</b> shirts given · <b>${items.length - given}</b> left`;
  $('#result-count').textContent = tokens.length || ministry || status !== 'all'
    ? `${shown.length} shirt${shown.length === 1 ? '' : 's'} found` : '';
  $('#list').innerHTML = shown.length
    ? shown.map(cardHtml).join('')
    : `<li class="empty">No shirts match “${esc(q)}”.</li>`;

  const sel = $('#ministry-filter');
  const opts = ['<option value="">All ministries</option>']
    .concat(ministries(items).map((m) => `<option${m === ministry ? ' selected' : ''}>${esc(m)}</option>`)).join('');
  if (sel.innerHTML !== opts) sel.innerHTML = opts;
  renderSync();
}

function renderSync() {
  const pill = $('#sync-pill');
  const waiting = state.queue.length;
  if (state.syncing) { pill.className = 'pill busy'; pill.textContent = 'Syncing…'; return; }
  if (waiting) {
    pill.className = 'pill wait';
    pill.textContent = `${navigator.onLine ? 'Not synced' : 'Offline'} · ${waiting} waiting`;
    return;
  }
  pill.className = 'pill ok';
  pill.textContent = state.lastSync
    ? `Synced ${new Date(state.lastSync).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
    : 'Not synced yet';
}

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast._t);
  toast._t = setTimeout(() => { t.hidden = true; }, 2600);
}

// ---------- changes + sync ----------

const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

function enqueue(op) {
  state.queue.push({ opId: uid(), ...op });
  store.set('queue', state.queue);
  render();
  scheduleSync(200);
}

function setDelivered(id, delivered) {
  enqueue({ type: 'mark', id, delivered, at: Date.now(), device: state.device || '' });
}

let syncTimer = null;
function scheduleSync(delay) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, delay);
}

async function sync() {
  if (!state.password || state.syncing) return;
  if (!navigator.onLine) { renderSync(); return; }
  state.syncing = true;
  renderSync();
  const sent = state.queue.slice();
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 20000);
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/flc_sync`, {
      method: 'POST',
      signal: ctrl.signal,
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_password: state.password, p_ops: sent.map(({ opId, ...op }) => op) }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const sentIds = new Set(sent.map((o) => o.opId));
    state.queue = state.queue.filter((o) => !sentIds.has(o.opId));
    state.server = { items: data.items || [], marks: data.marks || {} };
    state.lastSync = Date.now();
    state.syncError = null;
    store.set('queue', state.queue);
    store.set('server', state.server);
    store.set('lastSync', state.lastSync);
  } catch (e) {
    state.syncError = e.message;
  } finally {
    clearTimeout(timeout);
    state.syncing = false;
    render();
    if (state.syncError) scheduleSync(10000);
    else if (state.queue.length) scheduleSync(500);
  }
}

// ---------- unlock ----------

async function unlock(password) {
  state.seed = await decryptSeed(password);
  state.password = password;
  store.set('pw', password);
  $('#lock').hidden = true;
  $('#app').hidden = false;
  render();
  sync();
  setInterval(() => { if (document.visibilityState === 'visible') sync(); }, SYNC_EVERY_MS);
}

$('#lock-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const err = $('#lock-error');
  err.hidden = true;
  const name = $('#lock-name').value.trim();
  if (name) { state.device = name; store.set('device', name); }
  try {
    await unlock($('#lock-password').value);
  } catch (ex) {
    err.textContent = ex.message === 'wrong-password' ? 'Wrong password. Check the full stop at the end.'
      : 'Could not load the list. Connect to the internet once and try again.';
    err.hidden = false;
  }
});

// ---------- events ----------

$('#search').addEventListener('input', (e) => { state.filter.q = e.target.value; render(); });
$('#ministry-filter').addEventListener('change', (e) => { state.filter.ministry = e.target.value; render(); });
document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
  document.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b));
  state.filter.status = b.dataset.status;
  render();
}));
$('#sync-pill').addEventListener('click', () => {
  if (!navigator.onLine) toast('No internet. Changes are saved on this phone and will sync later.');
  else if (state.syncError && !state.syncing) toast('Last sync failed, retrying…');
  sync();
});

$('#list').addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.deliver) {
    setDelivered(t.dataset.deliver, true);
    toast('Marked as delivered');
  } else if (t.dataset.undo) {
    if (confirm('Undo this delivery? The shirt will show as not given.')) setDelivered(t.dataset.undo, false);
  } else if (t.dataset.remove) {
    if (confirm('Remove this added order?')) enqueue({ type: 'remove', id: t.dataset.remove });
  }
});

// add order
const addOverlay = $('#add');
function openAdd() {
  const sel = $('#add-ministry');
  sel.innerHTML = '<option value="">Choose…</option>' +
    ministries(allItems()).map((m) => `<option>${esc(m)}</option>`).join('') +
    '<option value="__other">Other…</option>';
  $('#add-form').reset();
  $('#add-ministry-other-wrap').hidden = true;
  addOverlay.hidden = false;
}
$('#add-btn').addEventListener('click', openAdd);
addOverlay.addEventListener('click', (e) => {
  if (e.target === addOverlay || e.target.hasAttribute('data-close')) addOverlay.hidden = true;
});
$('#add-ministry').addEventListener('change', (e) => {
  const other = e.target.value === '__other';
  $('#add-ministry-other-wrap').hidden = !other;
  $('#add-form').ministryOther.required = other;
});
$('#add-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const val = (k) => String(f.get(k) || '').trim();
  const ministry = val('ministry') === '__other' ? val('ministryOther') : val('ministry');
  const qty = Math.max(1, Math.min(20, parseInt(val('qty'), 10) || 1));
  const paid = val('paid') ? Number(val('paid')) : null;
  const group = uid().slice(0, 8);
  for (let i = 1; i <= qty; i++) {
    const item = {
      id: `a-${group}-${i}`, name: val('name'), ministry, size: val('size'),
      momoName: val('momoName'), momoNumber: val('momoNumber'), reference: val('reference'), note: val('note'),
      paid: paid != null ? Math.round((paid / qty) * 100) / 100 : null,
      paidAt: new Date().toLocaleString([], { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }),
      addedBy: state.device || '',
    };
    if (qty > 1) item.part = `${i} of ${qty}`;
    Object.keys(item).forEach((k) => (item[k] === '' || item[k] == null) && delete item[k]);
    enqueue({ type: 'add', item });
  }
  addOverlay.hidden = true;
  toast(qty > 1 ? `Added ${qty} shirts` : 'Order added');
});

window.addEventListener('online', () => sync());
window.addEventListener('offline', renderSync);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sync(); });

// ---------- boot ----------

if ('serviceWorker' in navigator) {
  // A new version was installed: reload once so the page runs the new files.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) location.reload(); });
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

(async function boot() {
  const saved = store.get('pw', null);
  if (saved) {
    try { await unlock(saved); return; } catch (ex) { if (ex.message === 'wrong-password') store.del('pw'); }
  }
  $('#lock').hidden = false;
  if (state.device) $('#lock-name').value = state.device;
})();
