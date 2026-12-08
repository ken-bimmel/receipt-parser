// OcrResult -> receipt record (architecture.md 6). Pure: no DOM, no engine imports.
import type { Item, OcrLine, Printed, Receipt } from '../model/types.ts';
import { createReceipt, createItem, I, CELL, ROW_PARSE_FAIL, RFLAG } from '../model/receipt.ts';
import { parseUsDate } from '../model/date.ts';
import { matchKnownStore } from './stores.ts';
import { parseCents, parseMills, parseQty } from '../model/money.ts';
import {
  TRAILING_PRICE, DATE_RE, QTY_AT, AT_PRICE, TAXABLE_FLAGS, NONTAXABLE_FLAGS, END_OF_ITEMS,
  SUBTOTAL_RE, TAX_RE, TOTAL_RE, SAVINGS_SUMMARY, DISCOUNT_RE, NOISE, STORES, ADDRESS_OR_PHONE, PAYMENT_RE, SLOGAN,
} from './patterns.ts';

const LOW_CONF = 60;

interface Quantity {
  qty: number;
  unit?: number;
}

/** An OcrResult line; the parser can do without word detail. */
type Line = Pick<OcrLine, 'text' | 'conf'> & Partial<OcrLine>;

export interface ParseContext {
  taxRate?: number;
  purchaser?: string;
  now?: number;
  knownStores?: string[]; // names from saved receipts, tried first
}

export function parseReceipt(
  ocr: { lines: Line[] },
  { taxRate = 0, purchaser = '', now = Date.now(), knownStores = [] }: ParseContext = {},
): { receipt: Receipt; warnings: string[] } {
  const lines = ocr.lines
    .map((l) => ({ ...l, text: l.text.replace(/\s+/g, ' ').trim() }))
    .filter((l) => l.text.length > 1);
  const warnings: string[] = [];
  let receipt = createReceipt({ taxRate, purchaser, now });

  const store = matchKnownStore(lines, knownStores) || findStore(lines, knownStores);
  if (store) receipt.store = store; else { receipt.flags |= RFLAG.STORE; warnings.push('Store name not found'); }

  const date = findDate(lines);
  receipt.date = date.iso;
  if (!date.iso) { receipt.flags |= RFLAG.DATE; warnings.push(date.raw ? `Date "${date.raw}" is not a valid US date` : 'Date not found'); }

  const fuel = parseFuel(lines);
  const end = fuel ? fuel.endIndex : findEndOfItems(lines);
  const items = fuel ? [fuel.item] : parseItems(lines.slice(0, end));
  receipt = { ...receipt, items };

  const totals = findTotals(lines, fuel ? 0 : Math.max(0, end - 1));
  receipt.printed = { subtotal: totals.subtotal, tax: totals.tax, total: totals.total };
  if (totals.total === null) receipt.flags |= RFLAG.TOTAL;
  if (totals.tax !== null) receipt.taxTotal = totals.tax;
  if (!items.length) warnings.push('No items found: add them manually');
  return { receipt, warnings };
}

function findStore(lines: Line[], knownStores: string[]): string {
  const head = lines.slice(0, 14);
  for (const scope of [head, lines]) {
    for (const [re, name] of STORES) {
      if (name && scope.some((l) => re.test(l.text))) {
        // use the spelling the user already saved, if it is the same name
        return knownStores.find((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '') === name.toLowerCase().replace(/[^a-z0-9]/g, '')) ?? name;
      }
    }
  }
  // fall back to the first mostly-alphabetic line that isn't an address, phone or date
  for (const l of head) {
    const letters = (l.text.match(/[A-Za-z]/g) ?? []).length;
    if (letters >= 4 && letters / l.text.length > 0.6 && !ADDRESS_OR_PHONE.test(l.text) && !DATE_RE.test(l.text) && !NOISE.test(l.text) && !SLOGAN.test(l.text)) {
      return titleCase(l.text.replace(/[^A-Za-z0-9&' .-]/g, '').trim());
    }
  }
  return '';
}

function titleCase(s: string): string {
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function findDate(lines: Line[]) {
  let raw = '';
  for (const l of lines.slice(0, 25).concat(lines.slice(25))) {
    const m = DATE_RE.exec(l.text);
    if (!m) continue;
    raw = m[0].replace(/\s/g, '');
    const d = parseUsDate(raw);
    if (d.valid) return { iso: d.iso, raw };
  }
  return { iso: '', raw };
}

function findEndOfItems(lines: Line[]): number {
  // The first totals-like line after at least one priced line ends the item list.
  let sawPrice = false;
  for (let i = 0; i < lines.length; i++) {
    const t = lines[i].text;
    if (TRAILING_PRICE.test(t) && !SAVINGS_SUMMARY.test(t)) sawPrice = true;
    if (sawPrice && (END_OF_ITEMS.test(t) || PAYMENT_RE.test(t)) && !SAVINGS_SUMMARY.test(t)) return i;
  }
  return lines.length;
}

function parseItems(lines: Line[]): Item[] {
  const items: Item[] = [];
  let pendingName: { name: string; conf: number } | null = null; // a name seen without its price
  let pendingQty: Quantity | null = null;  // from an "N @ price" line
  let lastTaxable: 0 | 1 = 1;

  for (const l of lines) {
    const text = l.text;
    if (SAVINGS_SUMMARY.test(text)) continue;
    let price = TRAILING_PRICE.exec(text);
    const qtyInText = QTY_AT.exec(text);
    // "12 @ 1.79" ends in a money figure, but it is the unit price, not a line total
    if (price && qtyInText && price.index < qtyInText.index + qtyInText[0].length) price = null;
    const body = price ? text.slice(0, price.index).trim() : text;
    const qty = QTY_AT.exec(body) ?? qtyInText;
    const isDiscount = DISCOUNT_RE.test(body) && !qty;
    const nameText = cleanName(body);
    const hasName = /[A-Za-z]{3,}/.test(nameText) && !isFragment(nameText);

    if (!price) {
      if (qty) pendingQty = readQty(text);
      else if (hasName && !NOISE.test(text)) { pendingName = { name: nameText, conf: l.conf }; pendingQty = null; }
      continue;
    }

    const cents = parseCents(price[1].replace(/\s/g, '').replace(',', '.'));
    if (cents === null) continue;
    const flag = price[2]?.toUpperCase();
    const taxable = TAXABLE_FLAGS.has(flag!) ? 1 : NONTAXABLE_FLAGS.has(flag!) ? 0 : null;
    const priceConf = l.words?.length ? l.words[l.words.length - 1].conf : l.conf;

    if (isDiscount) {
      items.push(makeItem({ name: nameText || 'Discount', qty: 1000, total: -Math.abs(cents), taxable: taxable ?? lastTaxable, conf: l.conf, priceConf }));
      pendingName = null; pendingQty = null;
      continue;
    }

    if (hasName && !qty) {
      // "NAME ........ 1.99 T"
      const q = pendingQty;
      items.push(makeItem({ name: nameText, qty: q?.qty, unit: q?.unit, total: cents, taxable: taxable ?? 1, conf: l.conf, priceConf }));
      lastTaxable = taxable ?? 1;
      pendingName = null; pendingQty = null;
    } else if (pendingName || pendingQty || qty) {
      // price completes an earlier name-only line ("was 3.69 now 2.49 F", "2 @ 2.99 ... 5.98")
      const q = qty ? readQty(text) : pendingQty;
      const name = pendingName?.name ?? (hasName ? nameText : '');
      items.push(makeItem({ name, qty: q?.qty, unit: q?.unit, total: cents, taxable: taxable ?? 1, conf: pendingName?.conf ?? l.conf, priceConf }));
      lastTaxable = taxable ?? 1;
      pendingName = null; pendingQty = null;
    }
    // a lone price with no name or quantity context is skipped
  }
  return items;
}

/** "was", "now", "lb", "ea" and similar fragments are not item names. */
function isFragment(name: string): boolean {
  const words = name.toLowerCase().replace(/[^a-z\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 3);
  return words.length > 0 && words.every((w) => ['was', 'now', 'ea', 'each', 'lbs', 'reg', 'sale', 'qty'].includes(w));
}

function cleanName(s: string): string {
  return s
    .replace(QTY_AT, '')
    .replace(/^[\s*#x]*\d{4,}\s*/i, '')          // leading UPC/PLU code
    .replace(/^(?:SC|SF)\s+(?=[A-Z])/, '')       // department/section prefix
    .replace(/[|_~=]+/g, ' ')
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function readQty(text: string): Quantity | null {
  const m = QTY_AT.exec(text);
  if (!m) return null;
  const qty = parseQty(m[1]);
  // for "7.45 lb @ 1 lb / .99" the unit price is the last decimal before any trailing total
  const body = TRAILING_PRICE.test(text) ? text.slice(0, TRAILING_PRICE.exec(text)!.index) : text;
  const nums = body.slice(body.indexOf('@')).match(/\d*[.,]\d{1,3}/g);
  const unit = nums ? parseMills(nums[nums.length - 1].replace(',', '.')) : parseMills(m[3].replace(',', '.'));
  if (!qty || qty <= 0) return null;
  return { qty, unit: unit ?? undefined };
}

interface ParsedCells {
  name: string;
  qty?: number;
  unit?: number;
  total: number;
  taxable: number;
  conf?: number;
  priceConf?: number;
}

function makeItem({ name, qty, unit, total, taxable, conf, priceConf }: ParsedCells): Item {
  let flags = 0;
  if (!name) flags |= CELL.NAME;
  else if (conf !== undefined && conf < LOW_CONF) flags |= CELL.NAME;
  if (priceConf !== undefined && priceConf < LOW_CONF) flags |= CELL.TOTAL;
  let q = qty ?? 1000;
  let u = unit;
  // trust the printed line total; if the printed unit price disagrees by more than a cent, derive it
  if (u !== undefined) {
    const calc = Math.round((q * u) / 10000);
    if (Math.abs(calc - total) > 2) { u = undefined; flags |= CELL.UNIT; }
  }
  const item = createItem({ name, qty: q, unit: u, total, taxable, flags });
  if (!name) item[I.FLAGS] |= ROW_PARSE_FAIL;
  return item;
}

/** Fuel receipts: a product line, "@ price /gal", "VOLUME x gal", then a GAS TOTAL. */
function parseFuel(lines: Line[]) {
  const volIdx = lines.findIndex((l) => /\bvolume\b/i.test(l.text) && /\d+[.,]\d{2,3}/.test(l.text));
  const totIdx = lines.findIndex((l) => /\b(gas|fuel)\s+total\b/i.test(l.text) && TRAILING_PRICE.test(l.text));
  if (volIdx < 0 || totIdx < 0) return null;
  const vol = /(\d+[.,]\d{2,3})/.exec(lines[volIdx].text.replace(/volume/i, ''));
  const atLine = lines.slice(Math.max(0, volIdx - 3), volIdx + 2).find((l) => AT_PRICE.test(l.text));
  const unitMatch = atLine ? AT_PRICE.exec(atLine.text) : null;
  const total = parseCents(TRAILING_PRICE.exec(lines[totIdx].text)![1].replace(',', '.'));
  if (!vol || total === null) return null;
  const qty = parseQty(vol[1].replace(',', '.'));
  const unit = unitMatch ? parseMills(unitMatch[1].replace(',', '.')) ?? undefined : undefined;
  // product grade is the short all-caps line near the "@" line (UNL, PLUS, PREMIUM...)
  const grade = lines.slice(Math.max(0, volIdx - 4), volIdx + 1).map((l) => l.text.match(/\b(UNL|REG(?:ULAR)?|PLUS|PREMIUM|DIESEL|SUPER)\b/i)).find(Boolean);
  const name = grade ? `Fuel ${grade[1].toUpperCase()}` : 'Fuel';
  const item = makeItem({ name, qty: qty ?? undefined, unit, total, taxable: 0, conf: 90, priceConf: 90 });
  return { item, endIndex: totIdx };
}

function findTotals(lines: Line[], from: number): Printed {
  const out: Printed = { subtotal: null, tax: null, total: null };
  for (let i = from; i < lines.length; i++) {
    const t = lines[i].text;
    const p = TRAILING_PRICE.exec(t);
    if (!p) continue;
    const cents = parseCents(p[1].replace(/\s/g, '').replace(',', '.'));
    if (cents === null) continue;
    if (SAVINGS_SUMMARY.test(t)) continue;
    if (out.subtotal === null && SUBTOTAL_RE.test(t)) out.subtotal = cents;
    else if (out.tax === null && TAX_RE.test(t)) out.tax = cents;
    else if (out.total === null && TOTAL_RE.test(t)) out.total = cents;
  }
  return out;
}
