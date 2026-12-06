// Derived values for a receipt: row tax shares, totals, reconciliation.
// Nothing here is stored; recompute whenever the record changes (FR-10, FR-10a).
import { roundDiv } from './money.js';
import { allocateTax } from './tax.js';
import { I } from './receipt.js';

/**
 * @returns {{
 *  rows: Array<{id,name,qty,unit,total,taxable,tax,totalWithTax}>,
 *  subtotal:number, taxableSum:number, taxTotal:number, total:number,
 *  effectiveRate:number, rateDerived:boolean,
 *  reconciliation:{subtotalDiff:number|null, taxDiff:number|null, totalDiff:number|null, ok:boolean}
 * }}
 */
export function compute(receipt) {
  const items = receipt.items;
  const weights = items.map((it) => (it[I.TAXABLE] ? it[I.TOTAL] : 0));
  const taxableSum = weights.reduce((a, b) => a + b, 0);
  const subtotal = items.reduce((a, it) => a + it[I.TOTAL], 0);

  let taxTotal = 0;
  if (taxableSum > 0) {
    taxTotal = receipt.taxTotal ?? roundDiv(taxableSum * receipt.taxRate, 100000);
  }
  const shares = allocateTax(weights, taxTotal);

  const rows = items.map((it, i) => ({
    id: it[I.ID],
    name: it[I.NAME],
    qty: it[I.QTY],
    unit: it[I.UNIT],
    total: it[I.TOTAL],
    taxable: it[I.TAXABLE] === 1,
    tax: shares[i],
    totalWithTax: it[I.TOTAL] + shares[i],
  }));

  const total = subtotal + taxTotal;
  const rateDerived = receipt.taxTotal !== null;
  const effectiveRate = rateDerived
    ? (taxableSum > 0 ? roundDiv(taxTotal * 100000, taxableSum) : 0)
    : receipt.taxRate;

  const p = receipt.printed ?? {};
  const diff = (mine, printed) => (printed == null ? null : mine - printed);
  const subtotalDiff = diff(subtotal, p.subtotal);
  const taxDiff = diff(taxTotal, p.tax);
  const totalDiff = diff(total, p.total);
  const checks = [subtotalDiff, taxDiff, totalDiff].filter((d) => d !== null);

  return {
    rows, subtotal, taxableSum, taxTotal, total, effectiveRate, rateDerived,
    reconciliation: { subtotalDiff, taxDiff, totalDiff, ok: checks.length > 0 && checks.every((d) => d === 0) },
  };
}

/**
 * FR-11b: items-with-tax against the printed total.
 * @returns {{checked:boolean, ok:boolean, diff:number|null, items:number, printed:number|null}}
 *  diff = items - printed (negative: items fall short of the receipt)
 */
export function totalCheck(receipt) {
  const c = compute(receipt);
  const printed = receipt.printed?.total ?? null;
  if (printed === null) return { checked: false, ok: false, diff: null, items: c.total, printed };
  const diff = c.total - printed;
  return { checked: true, ok: diff === 0, diff, items: c.total, printed };
}
