import { test } from 'vitest';
import type { Item } from '../src/model/types.ts';
import assert from 'node:assert/strict';
import { createReceipt, createItem, setPrintedTotal, acknowledgeItemFlag, acknowledgeHeaderFlag, CELL, ROW_PARSE_FAIL, RFLAG, I } from '../src/model/receipt.ts';
import { findDuplicates, mergeDuplicates } from '../src/model/merge.ts';
import { compute, totalCheck } from '../src/model/compute.ts';

const mk = (items: Item[], taxRate = 8000) => ({ ...createReceipt({ taxRate }), items });

test('merges same name and price, sums qty and total, keeps total with tax', () => {
  const r = mk([
    createItem({ id: 'a', name: 'Milk', qty: 1000, unit: 2500 }),
    createItem({ id: 'b', name: 'Bread', qty: 1000, unit: 3000 }),
    createItem({ id: 'c', name: '  milk ', qty: 2000, unit: 2500 }),
  ]);
  const before = compute(r);
  const m = mergeDuplicates(r);
  assert.equal(m.items.length, 2);
  assert.deepEqual([m.items[0][I.ID], m.items[0][I.QTY], m.items[0][I.TOTAL]], ['a', 3000, 750]);
  const after = compute(m);
  assert.equal(after.total, before.total);
  assert.equal(after.subtotal, before.subtotal);
});

test('different price or taxable flag is similar, not merged', () => {
  const r = mk([
    createItem({ name: 'Eggs', qty: 1000, unit: 3000 }),
    createItem({ name: 'Eggs', qty: 1000, unit: 2000 }),
    createItem({ name: 'Soap', qty: 1000, unit: 1000, taxable: 1 }),
    createItem({ name: 'Soap', qty: 1000, unit: 1000, taxable: 0 }),
  ]);
  const d = findDuplicates(r);
  assert.equal(d.groups.length, 0);
  assert.equal(d.similar.length, 2);
  assert.equal(mergeDuplicates(r), r);
});

test('blank names never merge', () => {
  const r = mk([createItem({ name: '', total: 100 }), createItem({ name: '', total: 100 })]);
  assert.equal(findDuplicates(r).groups.length, 0);
});

test('totalCheck: not checked without a printed total, diff when it differs', () => {
  const r = mk([createItem({ name: 'A', total: 1000 })], 0);
  assert.equal(totalCheck(r).checked, false);
  const short = setPrintedTotal(r, 1085);
  assert.deepEqual([totalCheck(short).ok, totalCheck(short).diff], [false, -85]);
  assert.equal(totalCheck(setPrintedTotal(r, 1000)).ok, true);
  assert.equal(setPrintedTotal({ ...r, flags: RFLAG.TOTAL }, 1000).flags & RFLAG.TOTAL, 0);
});

test('acknowledging a flag clears only that cell and the row mark once none remain', () => {
  const it = createItem({ name: 'X', total: 100, flags: CELL.NAME | CELL.TOTAL | ROW_PARSE_FAIL });
  const r = mk([it]);
  const a = acknowledgeItemFlag(r, 0, CELL.NAME);
  assert.equal(a.items[0][I.FLAGS], CELL.TOTAL | ROW_PARSE_FAIL);
  const b = acknowledgeItemFlag(a, 0, CELL.TOTAL);
  assert.equal(b.items[0][I.FLAGS], 0);
  assert.equal(acknowledgeItemFlag(b, 0, CELL.NAME), b);
  assert.equal(acknowledgeHeaderFlag({ ...r, flags: RFLAG.DATE }, RFLAG.DATE).flags, 0);
});
