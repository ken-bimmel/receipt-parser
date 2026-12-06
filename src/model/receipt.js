// Receipt record factory and pure edit functions (see architecture.md 3).
// All edit functions are immutable: they return a new receipt.
import { totalFromQtyUnit, unitFromTotalQty } from './money.js';
import { isIsoDate } from './date.js';

export const SCHEMA_VERSION = 1;

/** Item array indexes. */
export const I = { ID: 0, NAME: 1, QTY: 2, UNIT: 3, TOTAL: 4, TAXABLE: 5, EDITED: 6, FLAGS: 7 };
/** Bits shared by Item `edited` and `flags` (per cell). */
export const CELL = { NAME: 1, QTY: 2, UNIT: 4, TOTAL: 8 };
/** Extra Item flag: the whole row failed to parse. */
export const ROW_PARSE_FAIL = 16;
/** Receipt-level flag bits. */
export const RFLAG = { DATE: 1, STORE: 2, TOTAL: 4 };

export const newId = () => globalThis.crypto.randomUUID();

/**
 * Build an Item. Give any two of qty/unit/total; the third is derived.
 * Defaults: qty 1, taxable.
 */
export function createItem({ id, name = '', qty = 1000, unit, total, taxable = 1, edited = 0, flags = 0 } = {}) {
  if (unit === undefined && total === undefined) { unit = 0; total = 0; }
  else if (total === undefined) total = totalFromQtyUnit(qty, unit);
  else if (unit === undefined) unit = unitFromTotalQty(total, qty);
  return [id ?? newId(), name, qty, unit, total, taxable ? 1 : 0, edited, flags];
}

export function createReceipt({ purchaser = '', taxRate = 0, date = '', store = '', now = Date.now(), id } = {}) {
  return {
    v: SCHEMA_VERSION,
    id: id ?? newId(),
    date, store, purchaser,
    taxRate,
    taxTotal: null,
    printed: { subtotal: null, tax: null, total: null },
    flags: 0,
    items: [],
    created: now,
    updated: now,
  };
}

const touch = (r, patch, now = Date.now()) => ({ ...r, ...patch, updated: now });

export function setHeader(receipt, field, value) {
  if (field === 'date') {
    const ok = value === '' || isIsoDate(value);
    return touch(receipt, { date: value, flags: ok ? receipt.flags & ~RFLAG.DATE : receipt.flags | RFLAG.DATE });
  }
  if (field === 'store') return touch(receipt, { store: value, flags: receipt.flags & ~RFLAG.STORE });
  if (field === 'purchaser') return touch(receipt, { purchaser: value });
  throw new Error(`unknown header field: ${field}`);
}

/** Set the receipt's printed total (cents, or null to clear). Clears the "not found" flag. */
export function setPrintedTotal(receipt, cents) {
  return touch(receipt, { printed: { ...receipt.printed, total: cents }, flags: receipt.flags & ~RFLAG.TOTAL });
}

/** Editing the rate makes the rate authoritative again (FR-10a). */
export function setTaxRate(receipt, rate) {
  return touch(receipt, { taxRate: rate, taxTotal: null });
}

export function addItem(receipt, item = createItem()) {
  return touch(receipt, { items: [...receipt.items, item] });
}

export function removeItem(receipt, index) {
  return touch(receipt, { items: receipt.items.filter((_, i) => i !== index) });
}

/**
 * Edit one cell of one item, applying the qty/unit/total rules (architecture 3.3).
 * field: 'name' | 'qty' | 'unit' | 'total' | 'taxable'
 */
export function setItemField(receipt, index, field, value) {
  const items = receipt.items.map((it, i) => {
    if (i !== index) return it;
    const n = it.slice();
    switch (field) {
      case 'name':
        n[I.NAME] = value; n[I.EDITED] |= CELL.NAME; n[I.FLAGS] &= ~CELL.NAME; break;
      case 'qty':
        n[I.QTY] = value; n[I.TOTAL] = totalFromQtyUnit(value, n[I.UNIT]);
        n[I.EDITED] |= CELL.QTY; n[I.FLAGS] &= ~(CELL.QTY | CELL.TOTAL); break;
      case 'unit':
        n[I.UNIT] = value; n[I.TOTAL] = totalFromQtyUnit(n[I.QTY], value);
        n[I.EDITED] |= CELL.UNIT; n[I.FLAGS] &= ~(CELL.UNIT | CELL.TOTAL); break;
      case 'total':
        n[I.TOTAL] = value; n[I.UNIT] = unitFromTotalQty(value, n[I.QTY]);
        n[I.EDITED] |= CELL.TOTAL; n[I.FLAGS] &= ~(CELL.TOTAL | CELL.UNIT); break;
      case 'taxable':
        n[I.TAXABLE] = value ? 1 : 0; break;
      default:
        throw new Error(`unknown item field: ${field}`);
    }
    if ((n[I.FLAGS] & 15) === 0) n[I.FLAGS] &= ~ROW_PARSE_FAIL;
    return n;
  });
  return touch(receipt, { items });
}

/** Mark a flagged cell as seen (the user clicked into it). No change if it isn't flagged. */
export function acknowledgeItemFlag(receipt, index, bit) {
  const it = receipt.items[index];
  if (!it || !(it[I.FLAGS] & bit)) return receipt;
  const n = it.slice();
  n[I.FLAGS] &= ~bit;
  if ((n[I.FLAGS] & 15) === 0) n[I.FLAGS] &= ~ROW_PARSE_FAIL;
  return touch(receipt, { items: receipt.items.map((x, i) => (i === index ? n : x)) });
}

/** Same for the receipt-level flags (date, store, total). */
export function acknowledgeHeaderFlag(receipt, bit) {
  return receipt.flags & bit ? touch(receipt, { flags: receipt.flags & ~bit }) : receipt;
}

/** Approximate stored size in bytes, for the delete list (FR-16). */
export function approxSize(receipt) {
  return JSON.stringify(receipt).length;
}

/** Copy with a fresh record id and fresh item ids ("Save as copy", FR-17). */
export function cloneAsCopy(receipt, now = Date.now()) {
  return {
    ...receipt,
    id: newId(),
    items: receipt.items.map((it) => { const n = it.slice(); n[I.ID] = newId(); return n; }),
    created: now,
    updated: now,
  };
}

/** Upgrade a stored record to the current schema. Only v1 exists so far. */
export function migrate(record) {
  if (!record || typeof record !== 'object') throw new Error('invalid receipt record');
  if (record.v === SCHEMA_VERSION) return record;
  throw new Error(`unsupported receipt schema version: ${record.v}`);
}
