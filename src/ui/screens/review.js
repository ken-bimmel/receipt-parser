// Review and edit a receipt (FR-7 to FR-12, FR-17, FR-18).
import { h } from '../h.js';
import { fmtMoney } from '../format.ts';
import { chooseRecordsToDelete } from '../storage-dialog.js';
import { compute, totalCheck } from '../../model/compute.ts';
import { I, CELL, ROW_PARSE_FAIL, RFLAG, addItem, removeItem, setHeader, setPrintedTotal, acknowledgeItemFlag, acknowledgeHeaderFlag, setItemField, setTaxRate, createItem, cloneAsCopy } from '../../model/receipt.ts';
import { formatCents, formatMills, formatQty, formatRate, parseCents, parseMills, parseQty, parseRate } from '../../model/money.ts';
import { csvBlob, downloadBlob, canShareFiles, shareBlob } from '../../csv/export.ts';
import { csvFileName } from '../../csv/csv.ts';
import { knownStoreNames } from '../../parse/stores.ts';
import { findDuplicates, mergeDuplicates } from '../../model/merge.ts';
import { modal } from '../dialog.js';

const STATUS_TEXT = {
  idle: '', dirty: 'Saving draft…', draft: 'Draft saved on this device', saved: 'Saved',
  quota: 'Storage full: draft not saved', error: 'Could not save draft',
};

export async function review(app, id) {
  const { session } = app;
  if (!session.receipt || session.receipt.id !== id) {
    const draft = await app.repo.getDraft(id);
    const stored = draft ?? await app.repo.getReceipt(id);
    if (!stored) { app.toast('That receipt no longer exists'); app.nav('#/'); return h('div'); }
    const imageBlob = await app.repo.getImage(id);
    session.open(stored, { saved: !!(await app.repo.getReceipt(id)), imageBlob, dirty: false });
    if (draft) { session.status = 'draft'; app.toast('Restored your unsaved changes'); }
  }

  const root = h('section', { class: 'screen review', 'data-testid': 'screen-review' });
  const statusEl = h('span', { class: 'status', role: 'status', 'data-testid': 'save-status' });
  const fixSpace = h('button', { class: 'btn small', hidden: true, onClick: async () => { if (await chooseRecordsToDelete(app)) { session.status = 'dirty'; await session.flush(); } } }, 'Free up space');

  // ---- receipt-level fields ----
  const dateIn = h('input', { type: 'date', id: 'f-date', onChange: (e) => session.update((r) => setHeader(r, 'date', e.target.value)) });
  const storeIn = h('input', { type: 'text', id: 'f-store', autocomplete: 'off', list: 'known-stores', onChange: (e) => session.update((r) => setHeader(r, 'store', e.target.value.trim())) });
  const storeList = h('datalist', { id: 'known-stores' });
  app.repo.listReceipts().then((all) => storeList.replaceChildren(...knownStoreNames(all.map((r) => r.store)).map((n) => h('option', { value: n })))).catch(() => {});
  const purchSel = h('select', { id: 'f-purchaser', onChange: (e) => session.update((r) => setHeader(r, 'purchaser', e.target.value)) });
  const rateIn = h('input', { type: 'text', id: 'f-rate', inputmode: 'decimal', 'aria-describedby': 'rate-note', onChange: (e) => {
    const v = parseRate(e.target.value);
    if (v === null || v < 0) { e.target.classList.add('invalid'); return; }
    e.target.classList.remove('invalid');
    app.setSettings({ lastTaxRate: v });
    session.update((r) => setTaxRate(r, v));
  } });
  const totalIn = h('input', { type: 'text', id: 'f-printed', inputmode: 'decimal', placeholder: 'from the receipt', onChange: (e) => {
    const t = e.target.value.trim();
    const v = t === '' ? null : parseCents(t);
    if (t !== '' && v === null) { e.target.classList.add('invalid'); return; }
    e.target.classList.remove('invalid');
    session.update((r) => setPrintedTotal(r, v));
  } });
  for (const [el, bit] of [[dateIn, RFLAG.DATE], [storeIn, RFLAG.STORE], [totalIn, RFLAG.TOTAL]]) {
    el.addEventListener('focus', () => { if (session.receipt.flags & bit) session.update((r) => acknowledgeHeaderFlag(r, bit)); });
  }
  const rateNote = h('small', { id: 'rate-note', class: 'muted' });

  const meta = h('div', { class: 'meta' },
    field('Date', dateIn, 'date'), field('Store', storeIn, 'store', storeList),
    field('Purchaser', purchSel, 'purchaser'), field('Tax rate %', rateIn, 'rate', rateNote),
    field('Total on receipt', totalIn, 'printed'));

  // ---- items ----
  const itemsEl = h('div', { class: 'items', role: 'table', 'aria-label': 'Items' });
  const header = h('div', { class: 'items-head', role: 'row', 'aria-hidden': true },
    ...['Item', 'Qty', 'Price each', 'Total', 'Taxable?', 'Total + tax', ''].map((t) => h('span', null, t)));
  const rowsEl = h('div', { class: 'rows' });
  itemsEl.append(header, rowsEl);
  let rowRefs = [];

  function buildRows() {
    rowRefs = session.receipt.items.map((_, i) => buildRow(i));
    rowsEl.replaceChildren(...rowRefs.map((r) => r.el));
  }

  function buildRow(i) {
    const mk = (label, cls, input) => h('label', { class: `cell ${cls}` }, h('span', { class: 'cell-label' }, label), input);
    const num = (label, cls, parse, fieldName, fmt) => {
      const input = h('input', { type: 'text', inputmode: 'decimal', 'aria-label': `${label} for item ${i + 1}`, onChange: (e) => {
        const v = parse(e.target.value);
        if (v === null) { e.target.classList.add('invalid'); return; }
        e.target.classList.remove('invalid');
        session.update((r) => setItemField(r, i, fieldName, v));
      } });
      input.addEventListener('focus', () => session.update((r) => acknowledgeItemFlag(r, i, CELL[fieldName.toUpperCase()])));
      return { input, fmt, cell: mk(label, cls, input) };
    };
    const name = h('input', { type: 'text', autocomplete: 'off', 'aria-label': `Item name for item ${i + 1}`, onChange: (e) => session.update((r) => setItemField(r, i, 'name', e.target.value.trim())) });
    name.addEventListener('focus', () => session.update((r) => acknowledgeItemFlag(r, i, CELL.NAME)));
    const qty = num('Qty', 'c-qty', parseQty, 'qty', formatQty);
    const unit = num('Price each', 'c-unit', parseMills, 'unit', formatMills);
    const total = num('Total', 'c-total', parseCents, 'total', formatCents);
    const taxable = h('input', { type: 'checkbox', 'aria-label': `Taxable, item ${i + 1}`, onChange: (e) => session.update((r) => setItemField(r, i, 'taxable', e.target.checked)) });
    const withTax = h('output', { class: 'with-tax', 'data-testid': 'with-tax' });
    const del = h('button', { class: 'btn icon', 'aria-label': `Delete item ${i + 1}`, onClick: () => session.update((r) => removeItem(r, i)) }, '✕');
    const el = h('div', { class: 'item', role: 'row', 'data-testid': 'item-row' },
      nameCell(name, i), qty.cell, unit.cell, total.cell,
      h('label', { class: 'cell c-tax' }, h('span', { class: 'cell-label' }, 'Taxable'), taxable),
      h('div', { class: 'cell c-withtax' }, h('span', { class: 'cell-label' }, 'Total + tax'), withTax),
      h('div', { class: 'cell c-del' }, del));
    return { el, name, qty, unit, total, taxable, withTax };
  }

  // FR-12d: the field edits by hand; the small button offers the other names on this receipt.
  function nameCell(input, i) {
    const wrap = h('div', { class: 'cell c-name' }, h('span', { class: 'cell-label' }, 'Item'));
    const pick = h('button', { type: 'button', class: 'btn icon name-pick', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': `Choose from this receipt's items, for item ${i + 1}`, title: "Choose from this receipt's items", onClick: (e) => { e.stopPropagation(); toggleMenu(wrap, input, pick, i); } }, '▾');
    wrap.append(h('div', { class: 'name-wrap' }, input, pick));
    return wrap;
  }
  let openMenu = null;
  function closeMenu() { if (!openMenu) return; openMenu.menu.remove(); openMenu.btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', closeMenu); document.removeEventListener('keydown', onMenuKey); openMenu = null; }
  function onMenuKey(e) { if (e.key === 'Escape') { const b = openMenu?.btn; closeMenu(); b?.focus(); } }
  function toggleMenu(wrap, input, btn, i) {
    const was = openMenu?.btn === btn;
    closeMenu();
    if (was) return;
    const own = session.receipt.items[i][I.NAME];
    const names = [...new Set(session.receipt.items.map((it) => it[I.NAME].trim()).filter(Boolean))].filter((n) => n !== own.trim());
    const menu = h('ul', { class: 'name-menu', role: 'listbox', 'aria-label': 'Other items on this receipt' },
      names.length ? names.map((n) => h('li', { role: 'option' }, h('button', { type: 'button', 'data-testid': 'name-option', onClick: () => { closeMenu(); session.update((r) => setItemField(r, i, 'name', n)); } }, n)))
        : h('li', { class: 'muted empty-menu' }, 'No other items yet'));
    wrap.append(menu);
    btn.setAttribute('aria-expanded', 'true');
    openMenu = { menu, btn };
    document.addEventListener('click', closeMenu);
    document.addEventListener('keydown', onMenuKey);
    menu.querySelector('button')?.focus();
  }

  async function onMerge() {
    const { groups, similar } = findDuplicates(session.receipt);
    if (!groups.length) {
      app.toast(similar.length ? 'No exact duplicates. Some items have the same name but a different price or tax setting.' : 'No duplicate items found.');
      return;
    }
    const ok = await modal('Merge duplicate items?', (close) => h('div', null,
      h('ul', { class: 'merge-list' }, groups.map((g) => h('li', null, h('strong', null, g.name), ` (${g.indexes.length} rows): quantity ${formatQty(g.qty)}, total ${fmtMoney(g.total)}`))),
      similar.length ? h('p', { class: 'muted' }, `Not merged (different price or tax setting): ${similar.map((s) => s.name).join(', ')}.`) : '',
      h('p', { class: 'muted' }, 'The receipt total stays the same.'),
      h('div', { class: 'actions' },
        h('button', { class: 'btn', onClick: () => close(false) }, 'Cancel'),
        h('button', { class: 'btn primary', onClick: () => close(true) }, 'Merge'))));
    if (!ok) return;
    const before = session.receipt;
    session.update((r) => mergeDuplicates(r));
    app.toast(`Merged ${groups.length} item${groups.length > 1 ? 's' : ''}.`, { action: 'Undo', onAction: () => session.update(() => before), ms: 10000 });
  }

  const mergeBtn = h('button', { class: 'btn', onClick: onMerge }, 'Merge duplicates');
  const addBtn = h('button', { class: 'btn', onClick: () => {
    closeMenu();
    session.update((r) => addItem(r, createItem({ name: '', total: 0, taxable: 1 })));
    rowRefs.at(-1)?.name.focus();
  } }, '+ Add item');

  // ---- image pane ----
  const imgPane = h('details', { class: 'image-pane' }, h('summary', null, 'Receipt photo'));
  const imgBody = h('div', { class: 'image-body' });
  imgPane.append(imgBody);
  // Open by default so the photo is visible after a refresh; remember if the user closes it.
  imgPane.open = sessionStorage.getItem('photoPane') !== 'closed';
  imgPane.addEventListener('toggle', () => sessionStorage.setItem('photoPane', imgPane.open ? 'open' : 'closed'));

  // ---- totals + actions ----
  const totals = h('div', { class: 'totals-line', 'data-testid': 'totals' });
  const recon = h('div', { class: 'recon', role: 'status', 'data-testid': 'recon' });
  const saveBtn = h('button', { class: 'btn primary', onClick: onSave }, 'Save');
  const copyBtn = h('button', { class: 'btn', onClick: onCopy }, 'Save as copy');
  const dlBtn = h('button', { class: 'btn', onClick: onDownload }, 'Download CSV');
  const shareBtn = h('button', { class: 'btn', hidden: true, onClick: onShare }, 'Share…');
  const footer = h('footer', { class: 'review-foot' },
    h('div', { class: 'foot-info' }, totals, recon),
    h('div', { class: 'foot-actions' }, saveBtn, copyBtn, dlBtn, shareBtn));

  root.append(
    h('div', { class: 'review-top' }, h('a', { class: 'btn small', href: '#/' }, '← Home'), h('h1', null, 'Review receipt'), h('span', { class: 'grow' }), statusEl, fixSpace),
    h('div', { class: 'review-body' }, h('div', { class: 'review-main' }, meta, h('div', { class: 'warnings' }), itemsEl, h('div', { class: 'list-actions' }, addBtn, mergeBtn)), imgPane),
    footer);

  const warnEl = root.querySelector('.warnings');

  async function onSave() {
    saveBtn.disabled = true;
    try {
      await session.save(() => chooseRecordsToDelete(app, { reason: 'Your device has no room left for this receipt. Pick saved receipts to delete (download them first if you want to keep the data).' }));
      app.toast('Saved');
    } catch (e) {
      app.toast(e.name === 'QuotaCancelled' ? 'Not saved: no space was freed. Your draft is kept.' : `Could not save: ${e.message}`);
    } finally { saveBtn.disabled = false; }
  }

  async function onCopy() {
    session.replaceReceipt(cloneAsCopy(session.receipt));
    await session.flush();
    history.replaceState(null, '', `#/review/${session.receipt.id}`);
    app.toast('Now editing a copy. Press Save to keep it.');
  }

  function currentCsv() { return { blob: csvBlob([session.receipt]), name: csvFileName(session.receipt) }; }
  function onDownload() { const { blob, name } = currentCsv(); downloadBlob(blob, name); }
  async function onShare() { const { blob, name } = currentCsv(); try { await shareBlob(blob, name); } catch (e) { if (e.name !== 'AbortError') app.toast('Sharing failed'); } }

  // ---- render from state ----
  function refresh() {
    const r = session.receipt;
    if (!r) return;
    const c = compute(r);
    const active = document.activeElement;
    const setVal = (el, v) => { if (el !== active && el.value !== v) el.value = v; };

    setVal(dateIn, r.date);
    setVal(storeIn, r.store);
    flag(dateIn, r.flags & RFLAG.DATE); flag(storeIn, r.flags & RFLAG.STORE);
    const names = new Set(app.settings.purchasers.map((p) => p.name));
    if (r.purchaser) names.add(r.purchaser);
    const opts = ['', ...names];
    if (purchSel.options.length !== opts.length || [...purchSel.options].some((o, i) => o.value !== opts[i])) {
      purchSel.replaceChildren(...opts.map((n) => h('option', { value: n }, n || '(none)')));
    }
    purchSel.value = r.purchaser;
    setVal(rateIn, formatRate(c.effectiveRate));
    rateNote.textContent = c.rateDerived ? 'Worked out from the tax printed on the receipt. Edit to override.' : '';

    if (rowRefs.length !== r.items.length) buildRows();
    c.rows.forEach((row, i) => {
      const it = r.items[i];
      const ref = rowRefs[i];
      setVal(ref.name, it[I.NAME]);
      setVal(ref.qty.input, formatQty(it[I.QTY]));
      setVal(ref.unit.input, formatMills(it[I.UNIT]));
      setVal(ref.total.input, formatCents(it[I.TOTAL]));
      ref.taxable.checked = it[I.TAXABLE] === 1;
      ref.withTax.textContent = formatCents(row.totalWithTax);
      for (const [cell, bit] of [[ref.name, CELL.NAME], [ref.qty.input, CELL.QTY], [ref.unit.input, CELL.UNIT], [ref.total.input, CELL.TOTAL]]) {
        flag(cell, it[I.FLAGS] & bit);
        cell.classList.toggle('edited', !!(it[I.EDITED] & bit));
      }
      ref.el.classList.toggle('row-fail', !!(it[I.FLAGS] & ROW_PARSE_FAIL));
    });

    totals.replaceChildren(
      h('span', null, 'Items ', h('strong', null, fmtMoney(c.subtotal))),
      h('span', null, 'Tax ', h('strong', null, fmtMoney(c.taxTotal))),
      h('span', null, 'Total ', h('strong', null, fmtMoney(c.total))));
    recon.className = 'recon';
    const chk = totalCheck(r);
    setVal(totalIn, r.printed.total === null ? '' : formatCents(r.printed.total));
    flag(totalIn, r.flags & RFLAG.TOTAL);
    if (chk.ok) { recon.classList.add('ok'); recon.textContent = '✓ Items add up to the total on the receipt'; }
    else if (chk.checked) {
      recon.classList.add('warn');
      recon.textContent = `⚠ Items add up to ${fmtMoney(chk.items)}; receipt says ${fmtMoney(chk.printed)} (${chk.diff < 0 ? 'short' : 'over'} by ${fmtMoney(Math.abs(chk.diff))})`;
    } else recon.textContent = 'Total check not done: enter the total printed on the receipt.';

    const flagged = r.items.filter((it) => it[I.FLAGS]).length;
    warnEl.replaceChildren(flagged ? h('div', { class: 'notice warn' }, `${flagged} item${flagged > 1 ? 's' : ''} may need checking (highlighted).`) : '');

    statusEl.textContent = STATUS_TEXT[session.status] ?? '';
    statusEl.classList.toggle('bad', session.status === 'quota' || session.status === 'error');
    fixSpace.hidden = session.status !== 'quota';
    copyBtn.hidden = !session.saved;
    saveBtn.textContent = session.saved ? 'Save changes' : 'Save';

    if (session.imageUrl) {
      if (imgBody.dataset.url !== session.imageUrl) { imgBody.dataset.url = session.imageUrl; imgBody.replaceChildren(h('img', { src: session.imageUrl, alt: 'Photo of the receipt' })); }
      imgPane.hidden = false;
    } else {
      imgPane.hidden = !session.saved;
      imgBody.dataset.url = '';
      imgBody.replaceChildren(h('p', { class: 'muted' }, app.settings.keepImages ? 'No photo for this receipt.' : 'Photos are not kept by default. You can turn this on in Settings.'));
    }
  }

  shareBtn.hidden = !canShareFiles(new Blob(['x'], { type: 'text/csv' }), 'x.csv');
  buildRows();
  refresh();
  const off = session.subscribe(refresh);
  root.cleanup = () => { off(); session.flush(); };
  return root;
}

function field(label, input, id, note) {
  return h('div', { class: `field f-${id}` }, h('label', { for: input.id }, label), input, note ?? '');
}
const flag = (el, on) => { el.classList.toggle('flag', !!on); el.toggleAttribute('data-flagged', !!on); };
