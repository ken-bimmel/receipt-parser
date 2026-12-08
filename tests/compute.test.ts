import { test } from 'vitest';
import type { Receipt } from '../src/model/types.ts';
import assert from 'node:assert/strict';
import { createReceipt, createItem, addItem, setItemField, setTaxRate, setHeader, removeItem, cloneAsCopy, I, CELL, RFLAG } from '../src/model/receipt.ts';
import { compute } from '../src/model/compute.ts';

function sample() {
  let r = createReceipt({ taxRate: 8250, date: '2026-12-06', store: 'Market', purchaser: 'Sam', now: 1 });
  r = addItem(r, createItem({ name: 'Milk', total: 1000 }));
  r = addItem(r, createItem({ name: 'Bread', total: 500, taxable: 0 }));
  return r;
}

test('tax is rounded once per receipt and applied to taxable rows only', () => {
  const c = compute(sample());
  assert.equal(c.taxableSum, 1000);
  assert.equal(c.taxTotal, 83); // 82.5 rounds half up, once
  assert.equal(c.rows[0].totalWithTax, 1083);
  assert.equal(c.rows[1].totalWithTax, 500);
  assert.equal(c.total, 1583);
  assert.equal(c.rows.reduce((a, r) => a + r.tax, 0), c.taxTotal);
});

test('printed tax overrides the rate until the rate is edited', () => {
  let r: Receipt = { ...sample(), taxTotal: 80, printed: { subtotal: 1500, tax: 80, total: 1580 } };
  let c = compute(r);
  assert.equal(c.taxTotal, 80);
  assert.ok(c.rateDerived);
  assert.equal(c.effectiveRate, 8000);
  assert.ok(c.reconciliation.ok);
  r = setTaxRate(r, 10000);
  c = compute(r);
  assert.equal(r.taxTotal, null);
  assert.equal(c.taxTotal, 100);
  assert.ok(!c.reconciliation.ok);
  assert.equal(c.reconciliation.taxDiff, 20);
});

test('no taxable rows means no tax', () => {
  const r = setItemField(sample(), 0, 'taxable', false);
  const c = compute(r);
  assert.equal(c.taxTotal, 0);
  assert.equal(c.total, 1500);
});

test('editing qty and unit recompute the total; editing total recomputes unit', () => {
  let r = createReceipt();
  r = addItem(r, createItem({ name: 'Apples', qty: 1000, unit: 200 }));
  r = setItemField(r, 0, 'qty', 1300);
  assert.equal(r.items[0][I.TOTAL], 26);
  assert.ok(r.items[0][I.EDITED] & CELL.QTY);
  r = setItemField(r, 0, 'total', 30);
  assert.equal(r.items[0][I.UNIT], 231); // 0.30 / 1.3 = 0.2308 -> 231 mills
  assert.ok(r.items[0][I.EDITED] & CELL.TOTAL);
});

test('editing a cell clears its review flag', () => {
  let r = createReceipt();
  r = addItem(r, createItem({ name: 'x', total: 100, flags: CELL.NAME | 16 }));
  r = setItemField(r, 0, 'name', 'Item');
  assert.equal(r.items[0][I.FLAGS], 0);
});

test('invalid date sets the date flag, a valid one clears it', () => {
  let r = setHeader(createReceipt(), 'date', '12/06/2026');
  assert.ok(r.flags & RFLAG.DATE);
  r = setHeader(r, 'date', '2026-12-06');
  assert.equal(r.flags & RFLAG.DATE, 0);
});

test('edits are immutable; copies get fresh ids', () => {
  const r = sample();
  const r2 = setItemField(r, 0, 'name', 'Whole milk');
  assert.equal(r.items[0][I.NAME], 'Milk');
  assert.equal(r2.items[0][I.NAME], 'Whole milk');
  const copy = cloneAsCopy(r);
  assert.notEqual(copy.id, r.id);
  assert.notEqual(copy.items[0][I.ID], r.items[0][I.ID]);
  assert.equal(removeItem(r, 0).items.length, 1);
});
