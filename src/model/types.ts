// Shared data shapes (architecture.md 3 and 4). Types only: nothing here exists at runtime.

/**
 * One receipt row, stored as an array (FR-14). Index it with `I` from receipt.ts.
 * Units: qty in thousandths, unit price in mills, total in cents.
 */
export type Item = [
  id: string,
  name: string,
  qty: number,
  unit: number,
  total: number,
  taxable: 0 | 1,
  edited: number, // CELL bits the user changed by hand
  flags: number,  // CELL bits to review, plus ROW_PARSE_FAIL
];

/** Totals as printed on the receipt, in cents; null where absent. */
export interface Printed {
  subtotal: number | null;
  tax: number | null;
  total: number | null;
}

export interface Receipt {
  v: number;
  id: string;
  date: string; // ISO YYYY-MM-DD, or ''
  store: string;
  purchaser: string;
  taxRate: number; // thousandths of a percent
  taxTotal: number | null; // cents; null = compute from taxRate
  printed: Printed;
  flags: number; // RFLAG bits
  items: Item[];
  created: number;
  updated: number;
  size?: number; // approximate stored bytes, set on save
}

export interface Purchaser {
  id: string;
  name: string;
}

export interface Settings {
  purchasers: Purchaser[];
  defaultPurchaserId: string | null;
  keepImages: boolean;
  lastTaxRate: number;
}

/** ImageData-like RGBA pixels, usable in Node as well as the browser. */
export interface RgbaImage {
  data: Uint8ClampedArray<ArrayBuffer>;
  width: number;
  height: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface OcrWord {
  text: string;
  conf: number; // 0-100
  bbox: BBox;
}

export interface OcrLine extends OcrWord {
  words: OcrWord[];
}

export interface OcrResult {
  width: number;
  height: number;
  lines: OcrLine[];
}

export interface RecognizeOptions {
  signal?: AbortSignal;
  psm?: number; // page segmentation mode
  onProgress?: (fraction: number) => void;
}

export interface OcrEngine {
  name?: string;
  readonly dead?: boolean;
  recognize(image: RgbaImage, options?: RecognizeOptions): Promise<OcrResult>;
  warmup?(): Promise<void>;
  terminate?(): Promise<void>;
}
