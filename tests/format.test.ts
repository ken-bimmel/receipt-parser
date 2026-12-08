import { test } from 'vitest';
import assert from 'node:assert/strict';
import { fmtMoney, fmtBytes } from '../src/ui/format.ts';

test('fmtMoney', () => {
  assert.equal(fmtMoney(0), '$0.00');
  assert.equal(fmtMoney(-50), '-$0.50');
  assert.equal(fmtMoney(123456), '$1,234.56');
  assert.equal(fmtMoney(100000000), '$1,000,000.00');
});

test('fmtBytes', () => {
  assert.equal(fmtBytes(500), '500 B');
  assert.equal(fmtBytes(2048), '2.0 KB');
  assert.equal(fmtBytes(5 * 1048576), '5.0 MB');
});
