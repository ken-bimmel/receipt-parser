// RFC 4180 CSV writer for receipts (see architecture.md 8).
import type { Receipt } from '../model/types.ts';
import { compute } from '../model/compute.ts';
import { formatCents, formatMills, formatQty } from '../model/money.ts';

export const COLUMNS = [
  'record_id', 'item_id', 'date', 'store', 'item_name', 'quantity', 'unit_price',
  'line_total', 'taxable', 'line_total_with_tax', 'purchaser',
];

/** Guard free-text cells against spreadsheet formula injection (FR-6). Text columns only. */
export function guardText(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function escapeCell(s: string): string {
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Rows (arrays of strings) for one receipt, one per item. */
export function receiptRows(receipt: Receipt): string[][] {
  const { rows } = compute(receipt);
  return rows.map((r) => [
    receipt.id,
    r.id,
    receipt.date,
    guardText(receipt.store),
    guardText(r.name),
    formatQty(r.qty),
    formatMills(r.unit),
    formatCents(r.total),
    r.taxable ? 'true' : 'false',
    formatCents(r.totalWithTax),
    guardText(receipt.purchaser),
  ]);
}

/** Receipts ordered by date, then creation time (FR-19). Undated receipts sort last. */
export function sortReceipts(receipts: Receipt[]): Receipt[] {
  return receipts.slice().sort((a, b) =>
    (a.date || '9999').localeCompare(b.date || '9999') || a.created - b.created);
}

/**
 * Build CSV text for one or many receipts: a single header row, no separators
 * between receipts, CRLF line endings. Pass { bom: false } to omit the UTF-8 BOM.
 */
export function buildCsv(receipts: Receipt[], { bom = true } = {}): string {
  const lines = [COLUMNS.join(',')];
  for (const r of sortReceipts(receipts)) {
    for (const row of receiptRows(r)) lines.push(row.map(escapeCell).join(','));
  }
  return (bom ? '﻿' : '') + lines.join('\r\n') + '\r\n';
}

/** e.g. 2026-12-06_Corner-Market_1a2b3c4d.csv (FR-20). */
export function csvFileName(receipt: Receipt): string {
  const slug = receipt.store.normalize('NFKD').replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${receipt.date || 'undated'}_${slug || 'receipt'}_${receipt.id.slice(0, 8)}.csv`;
}
