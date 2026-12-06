// Merge duplicate rows (FR-12c). Pure functions over a receipt.
import { I, CELL, ROW_PARSE_FAIL } from './receipt.js';

const norm = (s) => s.toLowerCase().replace(/\s+/g, ' ').trim();

/**
 * Groups of rows with the same name and unit price (and taxable flag), plus names that match
 * but differ in price or taxable flag ("similar, not merged").
 * @returns {{groups:Array<{name,indexes:number[],qty:number,total:number}>, similar:Array<{name,indexes:number[]}>}}
 */
export function findDuplicates(receipt) {
  const byKey = new Map();
  const byName = new Map();
  receipt.items.forEach((it, i) => {
    const n = norm(it[I.NAME]);
    if (!n) return;
    const key = `${n}\u0000${it[I.UNIT]}\u0000${it[I.TAXABLE]}`;
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key).push(i);
    if (!byName.has(n)) byName.set(n, new Set());
    byName.get(n).add(key);
  });
  const groups = [];
  for (const idx of byKey.values()) {
    if (idx.length < 2) continue;
    groups.push({
      name: receipt.items[idx[0]][I.NAME], indexes: idx,
      qty: idx.reduce((a, i) => a + receipt.items[i][I.QTY], 0),
      total: idx.reduce((a, i) => a + receipt.items[i][I.TOTAL], 0),
    });
  }
  const similar = [];
  for (const [n, keys] of byName) {
    if (keys.size < 2) continue;
    const indexes = [...keys].flatMap((k) => byKey.get(k));
    similar.push({ name: receipt.items[indexes[0]][I.NAME] || n, indexes: indexes.sort((a, b) => a - b) });
  }
  return { groups, similar };
}

/** Merge every duplicate group. Quantities and totals are summed, so the receipt total is unchanged. */
export function mergeDuplicates(receipt, now = Date.now()) {
  const { groups } = findDuplicates(receipt);
  if (!groups.length) return receipt;
  const drop = new Set();
  const items = receipt.items.slice();
  for (const g of groups) {
    const [first, ...rest] = g.indexes;
    const m = items[first].slice();
    m[I.QTY] = g.qty;
    m[I.TOTAL] = g.total;
    m[I.EDITED] |= CELL.QTY | CELL.TOTAL;
    for (const i of g.indexes) m[I.FLAGS] |= receipt.items[i][I.FLAGS];
    if ((m[I.FLAGS] & 15) === 0) m[I.FLAGS] &= ~ROW_PARSE_FAIL;
    items[first] = m;
    rest.forEach((i) => drop.add(i));
  }
  return { ...receipt, items: items.filter((_, i) => !drop.has(i)), updated: now };
}
