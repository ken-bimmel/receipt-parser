// Settings: purchasers, image storage, default tax rate, storage usage, offline engine.
import { h } from '../h.js';
import { fmtBytes } from '../format.js';
import { addPurchaser, renamePurchaser, removePurchaser, setDefaultPurchaser } from '../../model/settings.js';
import { formatRate, parseRate } from '../../model/money.js';
import { estimateUsage, requestPersistence, WARN_RATIO } from '../../storage/quota.js';
import { chooseRecordsToDelete } from '../storage-dialog.js';
import { confirmDialog } from '../dialog.js';

export async function settings(app) {
  const root = h('section', { class: 'screen settings', 'data-testid': 'screen-settings' });
  const err = h('p', { class: 'error', role: 'alert' });

  const apply = (fn) => {
    try { err.textContent = ''; app.setSettings(fn(app.settings)); renderPurchasers(); }
    catch (e) { err.textContent = e.message; }
  };

  // ---- purchasers ----
  const purchasers = h('ul', { class: 'list purchasers', 'aria-label': 'Purchasers' });
  const newName = h('input', { type: 'text', placeholder: 'Add a purchaser', 'aria-label': 'New purchaser name', enterkeyhint: 'done', onKeydown: (e) => { if (e.key === 'Enter') add(); } });
  function add() { if (!newName.value.trim()) return; apply((s) => addPurchaser(s, newName.value)); newName.value = ''; }

  function renderPurchasers() {
    const s = app.settings;
    purchasers.replaceChildren(...(s.purchasers.length ? s.purchasers.map((p) => h('li', null,
      h('input', { type: 'radio', name: 'default-purchaser', checked: p.id === s.defaultPurchaserId, 'aria-label': `Make ${p.name} the default`, onChange: () => apply((x) => setDefaultPurchaser(x, p.id)) }),
      h('input', { type: 'text', class: 'grow', value: p.name, 'aria-label': `Name of purchaser ${p.name}`, onChange: (e) => apply((x) => renamePurchaser(x, p.id, e.target.value)) }),
      p.id === s.defaultPurchaserId ? h('span', { class: 'badge' }, 'Default') : '',
      h('button', { class: 'btn small', 'aria-label': `Remove ${p.name}`, onClick: async () => {
        if (await confirmDialog('Remove purchaser?', `Remove ${p.name}? Saved receipts keep their purchaser name.`, 'Remove', true)) apply((x) => removePurchaser(x, p.id));
      } }, 'Remove'))) : [h('li', { class: 'muted' }, 'No purchasers yet. The first one you add becomes the default.')]));
  }
  renderPurchasers();

  // ---- tax + images ----
  const rate = h('input', { type: 'text', inputmode: 'decimal', value: formatRate(app.settings.lastTaxRate), 'aria-label': 'Default tax rate percent', onChange: (e) => {
    const v = parseRate(e.target.value);
    if (v === null || v < 0) { e.target.classList.add('invalid'); return; }
    e.target.classList.remove('invalid');
    app.setSettings({ ...app.settings, lastTaxRate: v });
  } });
  const keep = h('input', { type: 'checkbox', checked: app.settings.keepImages, onChange: (e) => app.setSettings({ ...app.settings, keepImages: e.target.checked }) });

  // ---- storage ----
  const usage = h('div', { class: 'usage' }, 'Checking storage…');
  const persistLine = h('p', { class: 'muted' });
  async function renderUsage() {
    const u = await estimateUsage();
    if (!u) { usage.textContent = 'Storage information is not available in this browser.'; return; }
    usage.replaceChildren(
      h('progress', { max: 1, value: u.ratio, class: u.ratio >= WARN_RATIO ? 'warn' : '' }),
      h('p', null, `${fmtBytes(u.usage)} used of about ${fmtBytes(u.quota)} (${Math.round(u.ratio * 100)}%)`));
    const persisted = await requestPersistence();
    persistLine.textContent = persisted
      ? 'This browser has agreed to keep your data. It will not be cleared automatically.'
      : 'This browser has not promised to keep your data. Safari in particular can clear it after a few weeks of not using the app, so download CSVs of anything important.';
  }
  renderUsage();

  // ---- offline engine ----
  const warmStatus = h('span', { class: 'muted' });
  const warm = h('button', { class: 'btn', onClick: async () => {
    warm.disabled = true;
    warmStatus.textContent = 'Downloading…';
    try {
      await import('../../ocr/tesseract-engine.js');
      const { getEngine } = await import('../../ocr/engine.js');
      await (await getEngine('tesseract')).warmup();
      warmStatus.textContent = 'Ready. Receipts can now be read offline.';
    } catch (e) { warmStatus.textContent = `Failed: ${e.message}`; }
    warm.disabled = false;
  } }, 'Download text reader for offline use');

  root.append(
    h('div', { class: 'review-top' }, h('a', { class: 'btn small', href: '#/' }, '← Home'), h('h1', null, 'Settings')),
    h('h2', null, 'Purchasers'),
    h('p', { class: 'muted' }, 'Choose who a receipt belongs to. The default is filled in for new receipts.'),
    purchasers, h('div', { class: 'row' }, newName, h('button', { class: 'btn', onClick: add }, 'Add')), err,
    h('h2', null, 'Tax'),
    h('label', { class: 'field' }, 'Default tax rate (%)', rate),
    h('p', { class: 'muted' }, 'New receipts start with the last rate you used. It can be changed on each receipt.'),
    h('h2', null, 'Photos'),
    h('label', { class: 'inline' }, keep, 'Keep a small copy of each receipt photo when saving'),
    h('p', { class: 'muted' }, 'Off by default. Photos use more space than the item data, about 100 to 200 KB each.'),
    h('h2', null, 'Storage'),
    usage, persistLine,
    h('button', { class: 'btn', onClick: async () => { if (await chooseRecordsToDelete(app)) renderUsage(); } }, 'Delete saved receipts…'),
    h('h2', null, 'Offline'),
    h('p', { class: 'muted' }, 'The first time you read a receipt, the app downloads its text reader (about 15 MB) once. After that it works without a connection.'),
    h('div', { class: 'row' }, warm, warmStatus),
    h('h2', null, 'Privacy'),
    h('p', { class: 'muted' }, 'Photos are read on this device. Nothing is uploaded, and the app contacts no servers after it loads.'));
  return root;
}
