// Integer money helpers. Units (see architecture.md 3.1):
//   cents (totals), mills = 1/1000 $ (unit price), thousandths (quantity),
//   rate = thousandths of a percent (8250 = 8.25%).

/** Integer division rounded half away from zero. */
export function roundDiv(n: number, d: number): number {
  if (d === 0) throw new RangeError('division by zero');
  const sign = (n < 0) !== (d < 0) ? -1 : 1;
  const a = Math.abs(n);
  const b = Math.abs(d);
  let q = Math.floor(a / b);
  if ((a - q * b) * 2 >= b) q += 1;
  return q === 0 ? 0 : sign * q;
}

/** Floor division and non-negative remainder for integers (d > 0). */
export function floorDivMod(n: number, d: number): [quotient: number, remainder: number] {
  const q = Math.floor(n / d);
  return [q, n - q * d];
}

/**
 * Parse a decimal string into an integer scaled by 10^decimals.
 * Accepts "$1,234.56", "-1.00", "1.00-", "(1.00)". Returns null if invalid.
 */
export function parseScaled(input: unknown, decimals: number): number | null {
  if (typeof input !== 'string') return null;
  let s = input.trim();
  if (!s) return null;
  let negative = false;
  if (/^\(.*\)$/.test(s)) { negative = true; s = s.slice(1, -1).trim(); }
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1).trim(); }
  else if (s.endsWith('-')) { negative = !negative; s = s.slice(0, -1).trim(); }
  s = s.replace(/^\$\s*/, '');
  if (/^\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) s = s.replace(/,/g, '');
  if (!/^(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const [intPart = '', fracPart = ''] = s.split('.');
  let scaled = Number(intPart || '0') * 10 ** decimals
    + Number(fracPart.slice(0, decimals).padEnd(decimals, '0') || '0');
  if (fracPart.length > decimals && fracPart[decimals] >= '5') scaled += 1;
  if (!Number.isSafeInteger(scaled)) return null;
  return negative && scaled !== 0 ? -scaled : scaled;
}

export const parseCents = (s: unknown) => parseScaled(s, 2);
export const parseMills = (s: unknown) => parseScaled(s, 3);
export const parseQty = (s: unknown) => parseScaled(s, 3);
/** "8.25" or "8.25%" -> 8250 */
export const parseRate = (s: unknown) => parseScaled(typeof s === 'string' ? s.replace(/%\s*$/, '') : s, 3);

/** Format a scaled integer with at least minDecimals and at most `decimals`. */
export function formatScaled(n: number, decimals: number, minDecimals: number): string {
  const negative = n < 0;
  const digits = String(Math.abs(n)).padStart(decimals + 1, '0');
  const int = digits.slice(0, digits.length - decimals);
  let frac = digits.slice(digits.length - decimals);
  while (frac.length > minDecimals && frac.endsWith('0')) frac = frac.slice(0, -1);
  const body = frac ? `${int}.${frac}` : int;
  return negative ? `-${body}` : body;
}

export const formatCents = (n: number) => formatScaled(n, 2, 2);
export const formatMills = (n: number) => formatScaled(n, 3, 2);
export const formatQty = (n: number) => formatScaled(n, 3, 0);
export const formatRate = (n: number) => formatScaled(n, 3, 2);

/** line total in cents from quantity (thousandths) and unit price (mills). */
export const totalFromQtyUnit = (qty: number, unit: number) => roundDiv(qty * unit, 10000);
/** unit price in mills from a line total in cents and quantity (thousandths). */
export const unitFromTotalQty = (total: number, qty: number) => (qty === 0 ? 0 : roundDiv(total * 10000, qty));
