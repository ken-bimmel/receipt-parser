// Saved receipts: search, sort, open, download (single, combined, ZIP), delete (FR-17 to FR-20).
import { h } from '../h.js';
import { fmtBytes, fmtDate, fmtMoney } from '../format.js';
import { confirmDialog } from '../dialog.js';
import { csvBlob, zipBlob, downloadBlob, combinedName, zipName } from '../../csv/export.js';
import { csvFileName } from '../../csv/csv.js';

const SORTS = {
  newest: ['Purchase date, newest', (a, b) => (b.date || '').localeCompare(a.date || '') || b.updated - a.updated],
  oldest: ['Purchase date, oldest', (a, b) => (a.date || '9999').localeCompare(b.date || '9999') || a.updated - b.updated],
  store: ['Store A to Z', (a, b) => a.store.localeCompare(b.store)],
  recent: ['Recently edited', (a, b) => b.updated - a.updated],
};

export async function saved(app) {
  const all = await app.repo.listReceipts();
  const root = h('section', { class: 'screen saved', 'data-testid': 'screen-saved' });
  const selected = new Set();
  let query = '';
  let sort = 'newest';
  let onlyMismatch = false;

  const list = h('ul', { class: 'list selectable', 'data-testid': 'saved-list' });
  const count = h('span', { class: 'muted' });
  const selectAll = h('input', { type: 'checkbox', 'aria-label': 'Select all shown', onChange: (e) => {
    for (const r of visible()) { if (e.target.checked) selected.add(r.id); else selected.delete(r.id); }
    render();
  } });

  const btn = (label, onClick, cls = 'btn') => h('button', { class: cls, onClick }, label);
  const bCsv = btn('Download CSV (one file)', () => download('csv'));
  const bZip = btn('Download ZIP (file per receipt)', () => download('zip'));
  const bAll = btn('Download all', () => download('all'));
  const bDel = btn('Delete', deleteSelected, 'btn danger');

  function visible() {
    const q = query.trim().toLowerCase();
    return all
      .filter((r) => !onlyMismatch || (r.totalDiff != null && r.totalDiff !== 0))
      .filter((r) => !q || `${r.store} ${r.purchaser} ${r.date}`.toLowerCase().includes(q))
      .sort(SORTS[sort][1]);
  }

  function render() {
    const rows = visible();
    list.replaceChildren(...rows.map((r) => h('li', null,
      h('input', { type: 'checkbox', 'aria-label': `Select ${r.store || 'receipt'} ${r.date}`, checked: selected.has(r.id), onChange: (e) => { if (e.target.checked) selected.add(r.id); else selected.delete(r.id); render(); } }),
      h('a', { class: 'list-main', 'data-testid': 'saved-link', href: `#/review/${r.id}` },
        h('strong', null, r.store || 'Unknown store'),
        h('span', { class: 'muted' }, `${fmtDate(r.date)}${r.purchaser ? ` · ${r.purchaser}` : ''} · ${r.itemCount} items`)),
      r.totalDiff != null && r.totalDiff !== 0 ? h('span', { class: 'badge warn', title: 'Items do not add up to the total printed on the receipt' }, `⚠ ${r.totalDiff < 0 ? '−' : '+'}${fmtMoney(Math.abs(r.totalDiff))}`) : '',
      h('span', { class: 'amount' }, fmtMoney(r.total)),
      h('span', { class: 'muted size' }, fmtBytes(r.size)))));
    if (!rows.length) list.replaceChildren(h('li', { class: 'muted empty' }, all.length ? onlyMismatch && !query ? 'Every saved receipt matches its printed total (or has none).' : 'No receipts match your search.' : 'No saved receipts yet.'));
    const n = selected.size;
    count.textContent = n ? `${n} selected` : `${rows.length} receipt${rows.length === 1 ? '' : 's'}`;
    selectAll.checked = rows.length > 0 && rows.every((r) => selected.has(r.id));
    for (const b of [bCsv, bZip, bDel]) b.disabled = n === 0;
    bAll.disabled = all.length === 0;
  }

  async function download(kind) {
    const ids = kind === 'all' ? all.map((r) => r.id) : [...selected];
    const receipts = await app.repo.getReceipts(ids);
    if (!receipts.length) return;
    if (kind === 'zip') downloadBlob(zipBlob(receipts), zipName());
    else if (receipts.length === 1) downloadBlob(csvBlob(receipts), csvFileName(receipts[0]));
    else downloadBlob(csvBlob(receipts), combinedName());
  }

  async function deleteSelected() {
    const n = selected.size;
    if (!(await confirmDialog('Delete receipts?', `Delete ${n} saved receipt${n > 1 ? 's' : ''}? This cannot be undone.`, 'Delete', true))) return;
    await app.repo.deleteReceipts([...selected]);
    for (const id of selected) { const i = all.findIndex((r) => r.id === id); if (i >= 0) all.splice(i, 1); }
    selected.clear();
    render();
    app.toast('Deleted');
  }

  root.append(
    h('div', { class: 'review-top' }, h('a', { class: 'btn small', href: '#/' }, '← Home'), h('h1', null, 'Saved receipts')),
    h('div', { class: 'toolbar' },
      h('input', { type: 'search', placeholder: 'Search store, person or date', 'aria-label': 'Search receipts', onInput: (e) => { query = e.target.value; render(); } }),
      h('select', { 'aria-label': 'Sort', onChange: (e) => { sort = e.target.value; render(); } },
        Object.entries(SORTS).map(([k, [label]]) => h('option', { value: k }, label)))),
    h('div', { class: 'selbar' }, h('label', { class: 'inline' }, selectAll, 'Select all'),
      h('label', { class: 'inline' }, h('input', { type: 'checkbox', onChange: (e) => { onlyMismatch = e.target.checked; render(); } }), 'Only totals that don\'t match'), count),
    list,
    h('div', { class: 'actions wrap' }, bCsv, bZip, bAll, bDel));
  render();
  return root;
}
