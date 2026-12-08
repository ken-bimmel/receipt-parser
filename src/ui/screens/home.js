import { h } from '../h.js';
import { fmtDate, fmtMoney } from '../format.ts';
import { createReceipt } from '../../model/receipt.ts';
import { defaultPurchaserName } from '../../model/settings.ts';
import { estimateUsage, WARN_RATIO } from '../../storage/quota.ts';
import { chooseRecordsToDelete } from '../storage-dialog.js';

export async function home(app) {
  const root = h('section', { class: 'screen home', 'data-testid': 'screen-home' });

  const pick = (capture) => h('input', {
    type: 'file', 'data-testid': capture ? 'camera-input' : 'upload-input', accept: 'image/*', capture: capture ? 'environment' : null, hidden: true,
    onChange: (e) => {
      const file = e.target.files[0];
      if (!file) return;
      app.pending = { file };
      app.nav('#/capture');
    },
  });
  const camera = pick(true);
  const upload = pick(false);

  root.append(
    h('div', { class: 'hero' },
      h('h1', null, 'Receipt to CSV'),
      h('p', { class: 'muted' }, 'Photograph a receipt, check the items, and download a CSV. Everything stays on this device.')),
    h('div', { class: 'big-actions' },
      h('button', { class: 'btn primary big', onClick: () => camera.click() }, 'Take photo'),
      h('button', { class: 'btn big', onClick: () => upload.click() }, 'Upload image'),
      h('button', { class: 'btn big', onClick: () => startManual(app) }, 'Enter manually'),
      camera, upload),
  );

  const banner = h('div');
  root.append(banner);
  estimateUsage().then((u) => {
    if (u && u.ratio >= WARN_RATIO) {
      banner.append(h('div', { class: 'notice warn' },
        `Storage is ${Math.round(u.ratio * 100)}% full. `,
        h('button', { class: 'btn small', onClick: async () => { if (await chooseRecordsToDelete(app)) app.nav('#/'); } }, 'Free up space')));
    }
  });

  const drafts = await app.repo.listDrafts();
  if (drafts.length) {
    root.append(h('h2', null, 'Unsaved drafts'), h('ul', { class: 'list' }, drafts.map((d) => h('li', null,
      h('a', { href: `#/review/${d.id}`, class: 'list-main' },
        h('strong', null, d.store || 'Untitled receipt'),
        h('span', { class: 'muted' }, `${fmtDate(d.date)} · ${d.itemCount} items · ${fmtMoney(d.total)}`)),
      h('button', { class: 'btn small', 'aria-label': `Discard draft ${d.store}`, onClick: async () => { await app.repo.deleteDraft(d.id); app.rerender(); } }, 'Discard')))));
  }

  const saved = await app.repo.listReceipts();
  root.append(h('div', { class: 'links' },
    h('a', { class: 'btn', href: '#/saved' }, `Saved receipts (${saved.length})`),
    h('a', { class: 'btn', href: '#/settings' }, 'Settings')));
  return root;
}

export function startManual(app) {
  const s = app.settings;
  const receipt = createReceipt({ purchaser: defaultPurchaserName(s), taxRate: s.lastTaxRate });
  app.session.open(receipt, { dirty: true });
  app.nav(`#/review/${receipt.id}`);
}
