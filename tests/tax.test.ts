import { test } from 'vitest';
import assert from 'node:assert/strict';
import { allocateTax } from '../src/model/tax.ts';

const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);

test('shares sum exactly to the total tax', () => {
  const shares = allocateTax([1000, 2000, 3000], 100);
  assert.deepEqual(shares, [17, 33, 50]);
  assert.equal(sum(shares), 100);
});

test('ties go to the lower index', () => {
  assert.deepEqual(allocateTax([100, 100, 100], 100), [34, 33, 33]);
});

test('non-taxable (zero weight) rows get nothing', () => {
  assert.deepEqual(allocateTax([1000, 0, 1000], 3), [2, 0, 1]);
});

test('negative weights from discounts still sum exactly', () => {
  const shares = allocateTax([1000, -200], 80);
  assert.deepEqual(shares, [100, -20]);
  const odd = allocateTax([999, -101, 333], 77);
  assert.equal(sum(odd), 77);
});

test('no taxable value gives zeros', () => {
  assert.deepEqual(allocateTax([0, 0], 50), [0, 0]);
  assert.deepEqual(allocateTax([-100, 50], 10), [0, 0]);
  assert.deepEqual(allocateTax([], 10), []);
});

test('property: always sums to total for random inputs', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let n = 0; n < 500; n++) {
    const len = 1 + Math.floor(rnd() * 12);
    const w = Array.from({ length: len }, () => Math.floor(rnd() * 5000) - (rnd() < 0.1 ? 500 : 0));
    const T = Math.floor(rnd() * 2000);
    const W = sum(w);
    const shares = allocateTax(w, T);
    assert.equal(sum(shares), W > 0 ? T : 0, JSON.stringify({ w, T }));
  }
});
