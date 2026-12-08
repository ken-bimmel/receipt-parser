import 'fake-indexeddb/auto';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { IDBFactory } from 'fake-indexeddb';
import { openDb } from '../src/storage/db.ts';
import { createRepo } from '../src/storage/repo.ts';
import { withQuotaRecovery, isQuotaError, QuotaCancelled, estimateUsage, requestPersistence } from '../src/storage/quota.ts';
import { createReceipt, createItem, addItem } from '../src/model/receipt.ts';

async function freshRepo() {
  const db = await openDb(`test-${Math.random()}`, new IDBFactory());
  return createRepo(db);
}
function receipt(id: string, store: string, total: number, date = '2026-12-01') {
  return addItem(createReceipt({ id, store, date, now: Number(id.slice(-1)) || 1, taxRate: 8250 }), createItem({ name: 'x', total }));
}

test('save, list, get, overwrite and delete receipts', async () => {
  const repo = await freshRepo();
  await repo.saveReceipt(receipt('r1', 'Alpha', 1000));
  await repo.saveReceipt(receipt('r2', 'Beta', 500));
  let list = await repo.listReceipts();
  assert.equal(list.length, 2);
  const alpha = list.find((r) => r.id === 'r1');
  assert.equal(alpha!.store, 'Alpha');
  assert.equal(alpha!.total, 1000 + 83);
  assert.ok(alpha!.size > 0);

  const loaded = await repo.getReceipt('r1');
  await repo.saveReceipt({ ...loaded!, store: 'Alpha Renamed' }); // same id: overwrite
  list = await repo.listReceipts();
  assert.equal(list.length, 2);
  assert.equal((await repo.getReceipt('r1'))!.store, 'Alpha Renamed');

  await repo.deleteReceipts(['r1']);
  assert.equal((await repo.listReceipts()).length, 1);
  assert.equal(await repo.getReceipt('r1'), null);
});

test('saving removes the draft in the same transaction', async () => {
  const repo = await freshRepo();
  const r = receipt('r1', 'Alpha', 100);
  await repo.putDraft(r);
  assert.equal((await repo.listDrafts()).length, 1);
  await repo.saveReceipt(r);
  assert.equal((await repo.listDrafts()).length, 0);
  assert.equal((await repo.getDraft('r1')), null);
});

test('drafts are separate from saved records until saved', async () => {
  const repo = await freshRepo();
  await repo.saveReceipt(receipt('r1', 'Alpha', 100));
  await repo.putDraft({ ...(await repo.getReceipt('r1'))!, store: 'Edited' });
  assert.equal((await repo.getReceipt('r1'))!.store, 'Alpha');
  assert.equal((await repo.getDraft('r1'))!.store, 'Edited');
});

test('images are stored only when given, sized in the list, and deleted with the receipt', async () => {
  const repo = await freshRepo();
  const r = receipt('r1', 'Alpha', 100);
  await repo.saveReceipt(r);
  const noImage = (await repo.listReceipts())[0].size;
  assert.equal(await repo.getImage('r1'), null);
  await repo.saveReceipt(r, new Blob([new Uint8Array(5000)]));
  assert.ok((await repo.listReceipts())[0].size >= noImage + 5000);
  assert.equal((await repo.getImage('r1'))!.size, 5000);
  await repo.deleteReceipts(['r1']);
  assert.equal(await repo.getImage('r1'), null);
});

test('settings round-trip and are normalized', async () => {
  const repo = await freshRepo();
  assert.deepEqual((await repo.getSettings()).purchasers, []);
  await repo.putSettings({ purchasers: [{ id: 'a', name: 'Sam' }], defaultPurchaserId: 'gone', keepImages: true });
  const s = await repo.getSettings();
  assert.equal(s.defaultPurchaserId, 'a');
  assert.equal(s.keepImages, true);
});

test('quota recovery: retries after the user frees space, or gives up when cancelled', async () => {
  const quotaErr = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
  assert.ok(isQuotaError(quotaErr));
  let attempts = 0, freed = 0;
  const result = await withQuotaRecovery(async () => { if (++attempts < 3) throw quotaErr; return 'saved'; }, async () => { freed++; return true; });
  assert.equal(result, 'saved');
  assert.equal(attempts, 3);
  assert.equal(freed, 2);
  await assert.rejects(withQuotaRecovery(async () => { throw quotaErr; }, async () => false), QuotaCancelled);
  await assert.rejects(withQuotaRecovery(async () => { throw new Error('other'); }, async () => true), /other/);
});

test('estimateUsage and requestPersistence tolerate missing or failing storage APIs', async () => {
  assert.equal(await estimateUsage({}), null);
  assert.deepEqual(await estimateUsage({ estimate: async () => ({ usage: 50, quota: 200 }) }), { usage: 50, quota: 200, ratio: 0.25 });
  assert.equal(await requestPersistence({}), false);
  assert.equal(await requestPersistence({ persisted: async () => false, persist: async () => true }), true);
  assert.equal(await requestPersistence({ persist: async () => { throw new Error('x'); } }), false);
});

test('a draft keeps its photo across a reload; saving without "keep images" drops it', async () => {
  const repo = await freshRepo();
  const photo = new Blob(['jpegbytes'], { type: 'image/jpeg' });
  const r = receipt('r1', 'Alpha', 1000);
  await repo.putDraft(r, photo);
  assert.equal((await repo.getImage('r1'))!.size, photo.size);

  await repo.saveReceipt(r, null, { dropImage: true }); // setting off, was never saved before
  assert.equal(await repo.getImage('r1'), null);

  await repo.putDraft(r, photo);
  await repo.saveReceipt(r, photo);                      // setting on
  await repo.putDraft(r);                                 // later edit, no new image
  await repo.deleteDraft('r1');                           // discarding a draft of a saved receipt
  assert.ok(await repo.getImage('r1'), 'saved receipt keeps its photo');

  await repo.putDraft(receipt('r2', 'Beta', 5), photo);
  await repo.deleteDraft('r2');
  assert.equal(await repo.getImage('r2'), null, 'discarded unsaved draft leaves no photo');
});
