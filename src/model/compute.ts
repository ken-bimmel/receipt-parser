// Derived values for a receipt: row tax shares, totals, reconciliation.
// Nothing here is stored; recompute whenever the record changes (FR-10, FR-10a).
import type { Printed, Receipt } from './types.ts';
import { roundDiv } from './money.ts';
import { allocateTax } from './tax.ts';
import { I } from './receipt.ts';

export interface ComputedRow {
  id: string;
  name: string;
  qty: number;
  unit: number;
  total: number;
  taxable: boolean;
  tax: number;
  totalWithTax: number;
}

/** Computed minus printed, in cents; null where nothing is printed. */
export interface Reconciliation {
  subtotalDiff: number | null;
  taxDiff: number | null;
  totalDiff: number | null;
  ok: boolean;
}

export interface Computed {
  rows: ComputedRow[];
  subtotal: number;
  taxableSum: number;
  taxTotal: number;
  total: number;
  effectiveRate: number;
  rateDerived: boolean;
  reconciliation: Reconciliation;
}

export type TotalCheck = { ok: boolean; items: number } & (
  | { checked: false; diff: null; printed: null }
  | { checked: true; diff: number; printed: number });

export function compute(receipt: Receipt): Computed {
  const items = receipt.items;
  const weights = items.map((it) => (it[I.TAXABLE] ? it[I.TOTAL] : 0));
  const taxableSum = weights.reduce((a, b) => a + b, 0);
  const subtotal = items.reduce((a, it) => a + it[I.TOTAL], 0);

  let taxTotal = 0;
  if (taxableSum > 0) {
    taxTotal = receipt.taxTotal ?? roundDiv(taxableSum * receipt.taxRate, 100000);
  }
  const shares = allocateTax(weights, taxTotal);

  const rows: ComputedRow[] = items.map((it, i) => ({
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

  const p: Partial<Printed> = receipt.printed ?? {};
  const diff = (mine: number, printed: number | null | undefined) => (printed == null ? null : mine - printed);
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
 *  diff = items - printed (negative: items fall short of the receipt)
 */
export function totalCheck(receipt: Receipt): TotalCheck {
  const c = compute(receipt);
  const printed = receipt.printed?.total ?? null;
  if (printed === null) return { checked: false, ok: false, diff: null, items: c.total, printed };
  const diff = c.total - printed;
  return { checked: true, ok: diff === 0, diff, items: c.total, printed };
}
