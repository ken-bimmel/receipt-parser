// "Pick records to delete" dialog (FR-16). Used when storage is full and from Settings.
import { h } from './h.js';
import { modal } from './dialog.js';
import { fmtBytes, fmtDate, fmtMoney } from './format.ts';

/** Resolves true if records were deleted, false if the user cancelled. */
export async function chooseRecordsToDelete(app, { reason } = {}) {
  const records = (await app.repo.listReceipts()).sort((a, b) => a.updated - b.updated);
  const result = await modal('Free up storage', (close) => {
    const checked = new Set();
    const del = h('button', { class: 'btn danger', disabled: true }, 'Delete selected');
    const summary = h('span', { class: 'muted grow' });
    const update = () => {
      const size = records.filter((r) => checked.has(r.id)).reduce((a, r) => a + r.size, 0);
      del.disabled = checked.size === 0;
      del.textContent = checked.size ? `Delete ${checked.size} record${checked.size > 1 ? 's' : ''}` : 'Delete selected';
      summary.textContent = checked.size ? `Frees about ${fmtBytes(size)}` : '';
    };
    const rows = records.map((r) => h('label', { class: 'pick', 'data-testid': 'pick-record' },
      h('input', { type: 'checkbox', onChange: (e) => { if (e.target.checked) checked.add(r.id); else checked.delete(r.id); update(); } }),
      h('span', { class: 'pick-main' },
        h('strong', null, r.store || 'Unknown store'),
        h('span', { class: 'muted' }, `${fmtDate(r.date)} · ${r.itemCount} items · ${fmtMoney(r.total)}`)),
      h('span', { class: 'muted' }, fmtBytes(r.size))));
    del.addEventListener('click', async () => {
      del.disabled = true;
      await app.repo.deleteReceipts([...checked]);
      close(true);
    });
    return h('div', null,
      h('p', null, reason ?? 'Choose saved receipts to delete. This cannot be undone, so download a CSV first if you want to keep the data.'),
      records.length ? h('div', { class: 'pick-list' }, rows) : h('p', { class: 'muted' }, 'There are no saved receipts to delete.'),
      h('div', { class: 'actions' }, summary,
        h('button', { class: 'btn', onClick: () => close(false) }, 'Cancel'), del));
  });
  return result === true;
}
