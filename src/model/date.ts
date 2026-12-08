/**
 * Parse a receipt date as US format (MM/DD/YY or MM/DD/YYYY, separators / - .).
 * Returns { iso, valid }. Invalid input yields { iso: '', valid: false } so the
 * caller can keep the raw text and flag it (FR-5b). Never guesses another format.
 */
export function parseUsDate(input: string | null | undefined): { iso: string; valid: boolean } {
  const m = /^\s*(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})\s*$/.exec(input ?? '');
  if (!m) return { iso: '', valid: false };
  const month = Number(m[1]);
  const day = Number(m[2]);
  const year = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return isValidYmd(year, month, day)
    ? { iso: toIso(year, month, day), valid: true }
    : { iso: '', valid: false };
}

export function isValidYmd(y: number, m: number, d: number): boolean {
  if (m < 1 || m > 12 || d < 1) return false;
  const dim = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return d <= dim;
}

const pad = (n: number, w: number) => String(n).padStart(w, '0');
export const toIso = (y: number, m: number, d: number) => `${pad(y, 4)}-${pad(m, 2)}-${pad(d, 2)}`;

/** True for a real ISO calendar date (YYYY-MM-DD). */
export function isIsoDate(s: string | null | undefined): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s ?? '');
  return !!m && isValidYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}
