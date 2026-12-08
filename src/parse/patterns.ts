// Patterns and keyword lists for the receipt parser. Data-driven so new store
// layouts are handled by adding entries here (architecture.md 6).

/** Money at the end of a line, optional trailing tax flag letter, tolerant of OCR specks. */
export const TRAILING_PRICE = /(-?\$?\s?\d{1,5}[.,]\d{2}-?)(?:\s*([A-Za-z1|!]))?[\s|!:;.'"`\])]*$/;
export const ANY_MONEY = /-?\$?\d{0,5}[.,]\d{2,3}-?/g;

export const DATE_RE = /\b(\d{1,2})\s?[/\-.]\s?(\d{1,2})\s?[/\-.]\s?(\d{4}|\d{2})\b/;

/** "7.45 lb @ 1 lb / .99", "12 @ 1.79", "2 @ 2.99" */
export const QTY_AT = /^[^A-Za-z0-9@]*(\d+(?:\.\d+)?)\s*([A-Za-z]{1,3})?\s*@\s*\$?\s*(\d*[.,]?\d+)/;
/** Trailing "@ 2.979 /gal" on a fuel line: the unit price is the figure after "@". */
export const AT_PRICE = /@\s*\$?\s*(\d*[.,]\d{2,3})/;

/** Tax-flag letters printed after prices on many grocery receipts. */
export const TAXABLE_FLAGS = new Set(['T', 'Y', 'A', 'B']);
export const NONTAXABLE_FLAGS = new Set(['F', 'N', 'E']);

/** Lines that end the item list. */
export const END_OF_ITEMS = /^[\W_]*(sub\s?-?total|tax\b|total\b|balance\b|amount\s+due|gas\s+total|fuel\s+total|\*+\s*bal)/i;
/** Payment lines: once these appear the item list is over. */
export const PAYMENT_RE = /\b(visa|mastercard|discover|amex|debit|credit|cash|tender|change|payment|capital\s+one|ref\s?#)\b/i;
/** Slogans that look like store names. */
export const SLOGAN = /\beveryone\b|\bfresh\b|\bwelcome\b|\bthank\b/i;

/** Totals-section keywords (searched after the item list). */
export const SUBTOTAL_RE = /sub\s?-?total/i;
export const TAX_RE = /^[\W_]*(?:total\s+)?(?:sales\s+)?tax\b(?!\s*(?:rate|id))/i;
export const TOTAL_RE = /\b(?:gas|fuel)\s+total\b|^[\W_]*(?:grand\s+total|balance(?:\s+due)?|amount\s+due|total(?!\s+(?:tax|savings?|number|items|points|due\s+tax))|gas\s+total|fuel\s+total|\*+\s*bal|\W*x+\s*bal)/i;

/** Summary lines that mention savings but are not discounts on an item. */
export const SAVINGS_SUMMARY = /\bsavings?\b.*\btotal\b|\btotal\b.*\bsavings?\b|you\s+saved|\bsaved\b|card\s+savings|^\W*specials?\s*(?:[:$\d]|$)/i;
export const DISCOUNT_RE = /\b(savings?|sav\s?ings|disc(?:ount)?|coupon|promo|mfr|manuf|member\s+price|reward|off)\b/i;

/** Lines that are never items. */
export const NOISE = /^(?:[\W\d_]*$|.*\b(?:thank\s+you|visa|mastercard|amex|debit|credit|approval|auth|aid\b|tc\b|ref\s?#|cvm|tender|change|cash|payment|points|entry\s+id|feedback|survey|www\.|\.com)\b.*)/i;

/** Known chains (OCR-tolerant) used to pick the store name from a noisy header. */
export const STORES: Array<[pattern: RegExp, name: string | null]> = [
  [/kroger/i, 'Kroger'],
  [/m[ei]{1,3}j[ec]?r|meijer/i, 'Meijer'],
  [/wal\s?-?mart/i, 'Walmart'],
  [/target/i, 'Target'],
  [/costco/i, 'Costco'],
  [/\baldi\b/i, 'Aldi'],
  [/walgreens/i, 'Walgreens'],
  [/\bcvs\b/i, 'CVS'],
  [/safeway/i, 'Safeway'],
  [/publix/i, 'Publix'],
  [/trader\s+joe/i, "Trader Joe's"],
  [/whole\s+foods/i, 'Whole Foods'],
  [/home\s+depot/i, 'The Home Depot'],
  [/lowe'?s/i, "Lowe's"],
  [/speedway|shell\b|marathon|bp\b|exxon|chevron|sunoco/i, null],
];

export const ADDRESS_OR_PHONE = /\b\d{3}[-.)\s]{1,2}\d{3,4}[-.\s]?\d{0,4}\b|\b(?:st|ave|rd|dr|blvd|ln|hwy|suite|ste)\b\.?|\b[A-Z]{2}\s+\d{5}\b|\bwww\.|\.com\b/i;
