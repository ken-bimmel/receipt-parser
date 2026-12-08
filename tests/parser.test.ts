import { test } from 'vitest';
import assert from 'node:assert/strict';
import { parseReceipt } from '../src/parse/parser.ts';
import { I, CELL, RFLAG } from '../src/model/receipt.ts';
import { compute } from '../src/model/compute.ts';

/** Synthetic OCR result from plain text; every line gets the same confidence. */
export function ocrFromText(text: string, conf = 90) {
  const lines = text.split('\n').filter((l) => l.trim()).map((t, i) => ({
    text: t, conf,
    bbox: { x0: 0, y0: i * 30, x1: 1000, y1: i * 30 + 25 },
    words: t.trim().split(/\s+/).map((w) => ({ text: w, conf, bbox: { x0: 0, y0: i * 30, x1: 10, y1: i * 30 + 25 } })),
  }));
  return { width: 1000, height: lines.length * 30, lines };
}

const GROCERY = `
FRESHMART
100 Main Street
Springfield, IL 62701
11/14/26 01:49pm
GROCERY
5551 BANANAS
2.50 lb @ 1 lb / .59        1.48 F
071234567890 GREEN ONIONS     1.29 F
SC FRESHMART BRAND MILK     3.99 T
FRESHMART SAVINGS           0.50
x88692601208 CANNED PEACHES
12 @ 1.79
was 22.68 now 21.48 F
SPECIAL CEREAL
was 8.98 now 5.98 F
3 @ 1.50   4.50 F
TAX                         0.28
**** BALANCE               33.52
VISA                        33.52
YOU SAVED $ 1.00
`;

test('grocery receipt: store, date, items, discounts, weights and totals', () => {
  const { receipt: r, warnings } = parseReceipt(ocrFromText(GROCERY), { purchaser: 'Sam' });
  assert.equal(r.store, 'Freshmart');
  assert.equal(r.date, '2026-11-14');
  assert.equal(r.purchaser, 'Sam');
  assert.deepEqual(warnings, []);
  const rows = r.items.map((it) => [it[I.NAME], it[I.QTY], it[I.TOTAL], it[I.TAXABLE]]);
  assert.deepEqual(rows, [
    ['BANANAS', 2500, 148, 0],
    ['GREEN ONIONS', 1000, 129, 0],
    ['FRESHMART BRAND MILK', 1000, 399, 1],
    ['FRESHMART SAVINGS', 1000, -50, 1],           // discount inherits taxable flag of the item above
    ['CANNED PEACHES', 12000, 2148, 0],            // name, then qty line, then was/now price line
    ['SPECIAL CEREAL', 1000, 598, 0],
    ['', 3000, 450, 0],                            // no name printed: kept, flagged
  ]);
  assert.equal(r.printed.tax, 28);
  assert.equal(r.printed.total, 3352);
  assert.equal(r.taxTotal, 28);
});

test('weighed item keeps the printed unit price', () => {
  const { receipt: r } = parseReceipt(ocrFromText(GROCERY));
  assert.equal(r.items[0][I.UNIT], 590);
});

test('rows missing a name are flagged for review', () => {
  const { receipt: r } = parseReceipt(ocrFromText(GROCERY));
  const unnamed = r.items.find((it) => it[I.NAME] === '');
  assert.ok(unnamed![I.FLAGS] & CELL.NAME);
});

test('fuel receipt becomes a single item with volume and unit price', () => {
  const text = `
STATION FUEL #12
PUMP # 5
UNL
@ 2.979 /gal
VOLUME 6.424 gal
GAS TOTAL     19.14
TAX            0.00
VISA          19.14
11/14/26 01:55pm
`;
  const { receipt: r } = parseReceipt(ocrFromText(text));
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0][I.NAME], 'Fuel UNL');
  assert.equal(r.items[0][I.QTY], 6424);
  assert.equal(r.items[0][I.UNIT], 2979);
  assert.equal(r.items[0][I.TOTAL], 1914);
  assert.equal(r.items[0][I.TAXABLE], 0);
  assert.equal(r.date, '2026-11-14');
});

test('invalid US date is flagged and left blank, never re-guessed', () => {
  const { receipt: r, warnings } = parseReceipt(ocrFromText('SHOP\n25/12/26\nITEM A   1.00\nTOTAL  1.00'));
  assert.equal(r.date, '');
  assert.ok(r.flags & RFLAG.DATE);
  assert.ok(warnings.some((w) => /25\/12\/26/.test(w)));
});

test('no items yields an empty receipt and a warning', () => {
  const { receipt: r, warnings } = parseReceipt(ocrFromText('hello\nworld'));
  assert.equal(r.items.length, 0);
  assert.ok(warnings.some((w) => /No items/.test(w)));
});

test('parsed receipt reconciles with its printed totals', () => {
  const { receipt: r } = parseReceipt(ocrFromText(`
CORNER SHOP
01/02/26
WIDGET A      4.00 T
WIDGET B      6.00 T
SUBTOTAL     10.00
TAX           0.80
TOTAL        10.80
`));
  const c = compute(r);
  assert.equal(r.printed.subtotal, 1000);
  assert.equal(c.total, 1080);
  assert.ok(c.reconciliation.ok);
});

test('low-confidence price cells are flagged', () => {
  const { receipt: r } = parseReceipt(ocrFromText('SHOP\n01/02/26\nWIDGET   4.00 T\nTOTAL 4.00', 40));
  assert.ok(r.items[0][I.FLAGS] & CELL.TOTAL);
});
