import { test } from 'vitest';
import assert from 'node:assert/strict';
import { matchKnownStore, knownStoreNames } from '../src/parse/stores.ts';
import { parseReceipt } from '../src/parse/parser.ts';

const L = (...t: string[]) => t.map((text) => ({ text, conf: 90 }));

test('known names are distinct, most-used first, most common spelling', () => {
  assert.deepEqual(knownStoreNames(['Meijer', 'kroger', 'Kroger', 'Kroger', ' ', '', 'KROGER']), ['Kroger', 'Meijer']);
});

test('exact, case-insensitive and embedded matches', () => {
  assert.equal(matchKnownStore(L('CORNER MARKET #12', '123 Main St'), ['Corner Market']), 'Corner Market');
  assert.equal(matchKnownStore(L('Welcome to', 'corner  market'), ['Corner Market']), 'Corner Market');
});

test('close (OCR-damaged) names match; unrelated ones do not', () => {
  assert.equal(matchKnownStore(L('C0RNER MARKFT', '123 Main St'), ['Corner Market']), 'Corner Market');
  assert.equal(matchKnownStore(L('Fresh Foods', '123 Main St'), ['Corner Market']), '');
  assert.equal(matchKnownStore(L('Total 12.00'), []), '');
});

test('short names need an exact match', () => {
  assert.equal(matchKnownStore(L('ALDX'), ['Aldi']), '');
  assert.equal(matchKnownStore(L('ALDI'), ['Aldi']), 'Aldi');
});

test('header beats a later line, and the best match wins', () => {
  const lines = L('Corner Market', 'x', 'y', 'z', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'Corner Mart');
  assert.equal(matchKnownStore(lines, ['Corner Mart', 'Corner Market']), 'Corner Market');
});

test('parseReceipt prefers a saved store, and keeps the saved spelling of a chain', () => {
  const ocr = { lines: L('CORNER MARKET', '01/02/2026', 'MILK 3.00', 'TOTAL 3.00') };
  assert.equal(parseReceipt(ocr, { knownStores: ['Corner Market'] }).receipt.store, 'Corner Market');
  const k = { lines: L('KROGER 0123', '01/02/2026', 'MILK 3.00', 'TOTAL 3.00') };
  assert.equal(parseReceipt(k, { knownStores: ['The Kroger'] }).receipt.store, 'Kroger');
  assert.equal(parseReceipt(k, { knownStores: ['KROGER'] }).receipt.store, 'KROGER');
});
