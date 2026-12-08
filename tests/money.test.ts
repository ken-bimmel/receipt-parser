import { test } from 'vitest';
import assert from 'node:assert/strict';
import { roundDiv, parseCents, parseMills, parseQty, parseRate, formatCents, formatMills, formatQty, formatRate, totalFromQtyUnit, unitFromTotalQty } from '../src/model/money.ts';

test('roundDiv rounds half away from zero', () => {
  assert.equal(roundDiv(5, 2), 3);
  assert.equal(roundDiv(-5, 2), -3);
  assert.equal(roundDiv(4, 3), 1);
  assert.equal(roundDiv(-1, 3), 0);
  assert.equal(roundDiv(7, -2), -4);
});

test('parseCents handles receipt formats', () => {
  assert.equal(parseCents('1.99'), 199);
  assert.equal(parseCents('$1,234.56'), 123456);
  assert.equal(parseCents('-1.00'), -100);
  assert.equal(parseCents('1.00-'), -100);
  assert.equal(parseCents('(2.50)'), -250);
  assert.equal(parseCents('.5'), 50);
  assert.equal(parseCents('3'), 300);
  assert.equal(parseCents('1.005'), 101);
  assert.equal(parseCents('abc'), null);
  assert.equal(parseCents(''), null);
  assert.equal(parseCents('1.2.3'), null);
  assert.equal(parseCents('-0.00'), 0);
});

test('parseMills / parseQty / parseRate', () => {
  assert.equal(parseMills('0.899'), 899);
  assert.equal(parseQty('1.305'), 1305);
  assert.equal(parseQty('2'), 2000);
  assert.equal(parseRate('8.25%'), 8250);
  assert.equal(parseRate('8.253'), 8253);
});

test('format functions', () => {
  assert.equal(formatCents(0), '0.00');
  assert.equal(formatCents(5), '0.05');
  assert.equal(formatCents(-150), '-1.50');
  assert.equal(formatCents(123456), '1234.56');
  assert.equal(formatMills(2000), '2.00');
  assert.equal(formatMills(899), '0.899');
  assert.equal(formatMills(1990), '1.99');
  assert.equal(formatQty(1000), '1');
  assert.equal(formatQty(1300), '1.3');
  assert.equal(formatQty(1305), '1.305');
  assert.equal(formatRate(8250), '8.25');
  assert.equal(formatRate(8253), '8.253');
});

test('qty/unit/total conversions', () => {
  assert.equal(totalFromQtyUnit(1300, 2000), 260); // 1.3 lb @ $2.00
  assert.equal(totalFromQtyUnit(2000, 1990), 398); // 2 @ 1.99
  assert.equal(unitFromTotalQty(398, 2000), 1990);
  assert.equal(unitFromTotalQty(100, 0), 0);
});
