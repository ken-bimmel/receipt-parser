import test from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from '../vendor/fflate/fflate.js';
import { buildZip, uniqueNames } from '../src/csv/export.js';
import { createReceipt, createItem, addItem } from '../src/model/receipt.js';

const rec = (id, store) => addItem(createReceipt({ id, store, date: '2026-12-01', now: 1 }), createItem({ id: `${id}-1`, name: 'Thing', total: 100 }));

test('ZIP holds one CSV per receipt, each with a header and its own rows', () => {
  const files = unzipSync(buildZip([rec('aaaaaaaa1', 'Alpha'), rec('bbbbbbbb2', 'Beta')]));
  const names = Object.keys(files);
  assert.deepEqual(names, ['2026-12-01_Alpha_aaaaaaaa.csv', '2026-12-01_Beta_bbbbbbbb.csv']);
  const text = strFromU8(files[names[0]]);
  assert.ok(text.includes('record_id,item_id'));
  assert.ok(text.includes('aaaaaaaa1,aaaaaaaa1-1,2026-12-01,Alpha,Thing'));
  assert.ok(!text.includes('Beta'));
});

test('colliding file names get numeric suffixes', () => {
  assert.deepEqual(uniqueNames(['a.csv', 'a.csv', 'b.csv', 'a.csv']), ['a.csv', 'a-2.csv', 'b.csv', 'a-3.csv']);
});
