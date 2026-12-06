// Persistence API over IndexedDB (architecture.md 9).
import { run, req } from './db.js';
import { approxSize, migrate } from '../model/receipt.js';
import { compute } from '../model/compute.js';
import { normalizeSettings } from '../model/settings.js';

const SETTINGS_KEY = 'app';

export function createRepo(db) {
  return {
    /** Summaries for the saved list: one entry per receipt, including image size. */
    async listReceipts() {
      return run(db, ['receipts', 'images'], 'readonly', async ({ receipts, images }) => {
        const all = await req(receipts.getAll());
        const imgs = await req(images.getAll());
        const imageSize = new Map(imgs.map((i) => [i.recordId, i.size]));
        return all.map((r) => summarize(migrate(r), imageSize.get(r.id) ?? 0));
      });
    },

    async getReceipt(id) {
      const r = await run(db, 'receipts', 'readonly', ({ receipts }) => req(receipts.get(id)));
      return r ? migrate(r) : null;
    },

    async getReceipts(ids) {
      return run(db, 'receipts', 'readonly', async ({ receipts }) => {
        const out = [];
        for (const id of ids) { const r = await req(receipts.get(id)); if (r) out.push(migrate(r)); }
        return out;
      });
    },

    /** Save (insert or overwrite) a receipt and drop its draft in one transaction. image: Blob|null (null keeps any stored image). */
    /** `dropImage`: remove the stored photo (the draft's working copy) when it is not being kept. */
    async saveReceipt(receipt, image = null, { dropImage = false } = {}) {
      const rec = { ...receipt, size: 0 };
      rec.size = approxSize(rec);
      await run(db, ['receipts', 'drafts', 'images'], 'readwrite', ({ receipts, drafts, images }) => {
        receipts.put(rec);
        drafts.delete(rec.id);
        if (image) images.put({ recordId: rec.id, blob: image, size: image.size });
        else if (dropImage) images.delete(rec.id);
      });
      return rec;
    },

    /** Delete receipts with their images and drafts. */
    async deleteReceipts(ids) {
      await run(db, ['receipts', 'drafts', 'images'], 'readwrite', ({ receipts, drafts, images }) => {
        for (const id of ids) { receipts.delete(id); drafts.delete(id); images.delete(id); }
      });
    },

    /** Autosave a draft. The photo is written once, as a working copy that survives a refresh. */
    async putDraft(receipt, image = null) {
      await run(db, ['drafts', 'images'], 'readwrite', ({ drafts, images }) => {
        drafts.put(receipt);
        if (image) images.put({ recordId: receipt.id, blob: image, size: image.size });
      });
    },
    async getDraft(id) {
      const d = await run(db, 'drafts', 'readonly', ({ drafts }) => req(drafts.get(id)));
      return d ? migrate(d) : null;
    },
    async listDrafts() {
      const all = await run(db, 'drafts', 'readonly', ({ drafts }) => req(drafts.getAll()));
      return all.map((r) => summarize(migrate(r), 0)).sort((a, b) => b.updated - a.updated);
    },
    /** Delete a draft. Its working photo goes too, unless the receipt itself is saved. */
    async deleteDraft(id) {
      await run(db, ['drafts', 'images', 'receipts'], 'readwrite', async ({ drafts, images, receipts }) => {
        drafts.delete(id);
        if (!(await req(receipts.getKey(id)))) images.delete(id);
      });
    },

    async getImage(recordId) {
      const row = await run(db, 'images', 'readonly', ({ images }) => req(images.get(recordId)));
      return row?.blob ?? null;
    },
    async deleteImage(recordId) {
      await run(db, 'images', 'readwrite', ({ images }) => { images.delete(recordId); });
    },

    async getSettings() {
      const row = await run(db, 'settings', 'readonly', ({ settings }) => req(settings.get(SETTINGS_KEY)));
      return normalizeSettings(row?.value);
    },
    async putSettings(value) {
      await run(db, 'settings', 'readwrite', ({ settings }) => { settings.put({ key: SETTINGS_KEY, value }); });
    },
  };
}

function summarize(r, imageSize) {
  const c = compute(r);
  return {
    id: r.id, date: r.date, store: r.store, purchaser: r.purchaser,
    itemCount: r.items.length, total: c.total, totalDiff: c.reconciliation.totalDiff, updated: r.updated,
    size: (r.size ?? approxSize(r)) + imageSize,
  };
}
