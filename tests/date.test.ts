import { test } from 'vitest';
import assert from 'node:assert/strict';
import { parseUsDate, isIsoDate } from '../src/model/date.ts';

test('US dates parse to ISO', () => {
  assert.deepEqual(parseUsDate('12/06/2026'), { iso: '2026-12-06', valid: true });
  assert.deepEqual(parseUsDate('1/5/26'), { iso: '2026-01-05', valid: true });
  assert.deepEqual(parseUsDate('02-29-2024'), { iso: '2024-02-29', valid: true });
});

test('invalid US readings are flagged, not re-guessed', () => {
  assert.deepEqual(parseUsDate('13/01/2026'), { iso: '', valid: false });
  assert.deepEqual(parseUsDate('02/29/2025'), { iso: '', valid: false });
  assert.deepEqual(parseUsDate('garbage'), { iso: '', valid: false });
});

test('isIsoDate', () => {
  assert.ok(isIsoDate('2026-12-06'));
  assert.ok(!isIsoDate('2026-13-06'));
  assert.ok(!isIsoDate('12/06/2026'));
});
