import { test } from 'vitest';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS, addPurchaser, renamePurchaser, removePurchaser, setDefaultPurchaser, defaultPurchaserName, normalizeSettings } from '../src/model/settings.ts';

test('the first purchaser becomes the default; exactly one default at a time', () => {
  let s = addPurchaser(DEFAULT_SETTINGS, 'Sam');
  s = addPurchaser(s, 'Alex');
  assert.equal(defaultPurchaserName(s), 'Sam');
  s = setDefaultPurchaser(s, s.purchasers[1].id);
  assert.equal(defaultPurchaserName(s), 'Alex');
  assert.equal(s.purchasers.filter((p) => p.id === s.defaultPurchaserId).length, 1);
});

test('removing the default promotes another; removing the last clears it', () => {
  let s = addPurchaser(addPurchaser(DEFAULT_SETTINGS, 'Sam'), 'Alex');
  s = removePurchaser(s, s.defaultPurchaserId!);
  assert.equal(defaultPurchaserName(s), 'Alex');
  s = removePurchaser(s, s.defaultPurchaserId!);
  assert.equal(s.defaultPurchaserId, null);
  assert.equal(defaultPurchaserName(s), '');
});

test('names are trimmed, required and unique (case-insensitive)', () => {
  const s = addPurchaser(DEFAULT_SETTINGS, '  Sam ');
  assert.equal(s.purchasers[0].name, 'Sam');
  assert.throws(() => addPurchaser(s, 'sam'), /exists/);
  assert.throws(() => addPurchaser(s, '  '), /required/);
  const s2 = addPurchaser(s, 'Alex');
  assert.throws(() => renamePurchaser(s2, s2.purchasers[1].id, 'SAM'), /exists/);
  assert.equal(renamePurchaser(s2, s2.purchasers[1].id, 'Alexa').purchasers[1].name, 'Alexa');
});

test('normalizeSettings repairs a bad default', () => {
  const s = normalizeSettings({ purchasers: [{ id: 'a', name: 'Sam' }], defaultPurchaserId: 'zzz' });
  assert.equal(s.defaultPurchaserId, 'a');
});
