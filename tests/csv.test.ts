import { test } from 'vitest';
import type { NewItem, NewReceipt } from '../src/model/receipt.ts';
import assert from 'node:assert/strict';
import { createReceipt, createItem, addItem } from '../src/model/receipt.ts';
import { buildCsv, receiptRows, guardText, escapeCell, csvFileName, COLUMNS } from '../src/csv/csv.ts';

function receipt(id: string, date: string, items: NewItem[], extra: NewReceipt = {}) {
  let r = createReceipt({ id, date, store: 'Corner Market', purchaser: 'Sam', taxRate: 8250, now: 1, ...extra });
  for (const it of items) r = addItem(r, createItem(it));
  return r;
}

test('one row per item with the documented columns', () => {
  const r = receipt('rec-1', '2026-12-06', [{ id: 'i1', name: 'Milk', total: 1000 }, { id: 'i2', name: 'Bread', total: 500, taxable: 0 }]);
  const rows = receiptRows(r);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].length, COLUMNS.length);
  assert.deepEqual(rows[0], ['rec-1', 'i1', '2026-12-06', 'Corner Market', 'Milk', '1', '10.00', '10.00', 'true', '10.83', 'Sam']);
  assert.deepEqual(rows[1].slice(8, 10), ['false', '5.00']);
});

test('combined CSV has one header, CRLF, BOM, no separators, ordered by date', () => {
  const a = receipt('a', '2026-12-07', [{ id: 'a1', name: 'A', total: 100 }]);
  const b = receipt('b', '2026-12-01', [{ id: 'b1', name: 'B', total: 200 }]);
  const csv = buildCsv([a, b]);
  assert.ok(csv.startsWith('﻿record_id,item_id,date'));
  const lines = csv.split('\r\n');
  assert.equal(lines.length, 4); // header, 2 rows, trailing empty
  assert.equal(lines[3], '');
  assert.ok(lines[1].startsWith('b,b1,2026-12-01'));
  assert.ok(lines[2].startsWith('a,a1,2026-12-07'));
  assert.equal(csv.split('record_id').length - 1, 1);
});

test('quoting and formula-injection guard apply to text only', () => {
  assert.equal(guardText('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(guardText('@x'), "'@x");
  assert.equal(guardText('Milk'), 'Milk');
  assert.equal(escapeCell('a,b'), '"a,b"');
  assert.equal(escapeCell('say "hi"'), '"say ""hi"""');
  const r = receipt('r', '2026-12-06', [{ id: 'i', name: '=1+1, "x"', total: -250, taxable: 0 }]);
  const row = receiptRows(r)[0];
  assert.equal(row[4], "'=1+1, \"x\"");
  assert.equal(row[7], '-2.50'); // numbers are never prefixed
  assert.equal(row[9], '-2.50');
  assert.ok(buildCsv([r], { bom: false }).includes(`"'=1+1, ""x"""`));
});

test('file names', () => {
  const r = receipt('1a2b3c4d-0000', '2026-12-06', [], { store: "Joe's Café & Deli" });
  assert.equal(csvFileName(r), '2026-12-06_Joe-s-Cafe-Deli_1a2b3c4d.csv');
  assert.equal(csvFileName(receipt('abcdef123', '', [], { store: '' })), 'undated_receipt_abcdef12.csv');
});
