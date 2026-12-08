// Image -> OcrResult pipeline (architecture.md 5): find paper, orient, scale,
// then OCR in overlapping chunks, each deskewed and thresholded on its own
// (crumpled or curled receipts are skewed differently along their length).
// Works on ImageData-like objects so it runs in Node tests as well as browsers.
import type { BBox, Box, OcrEngine, OcrLine, OcrResult, RgbaImage } from './model/types.ts';
import { crop, rotateQuarter, rotateAngle, toGray, stretchContrast, grayToImage, downscale, binarizeLocal } from './image/ops.ts';
import { findPaperBox, detectTextAxis, estimateSkew } from './image/analyze.ts';
import { readabilityScore } from './ocr/engine.ts';

export interface Binarize {
  radius: number;
  bias: number;
}
export interface PrepareOptions {
  deskew?: boolean;
  binarize?: Binarize | null;
}
type ChunkOptions = PrepareOptions & { signal?: AbortSignal; onProgress?: (fraction: number) => void };

export const TARGET_WIDTH = 1500;            // receipt width (px) handed to OCR
export const CHUNK = { height: 3200, step: 2900 }; // overlap = height - step
const ORIENT_STRIP_WIDTH = 900;
const MIN_ORIENT_SCORE = 4;                  // weighted readable words in the strip
const BORDER = 40;                         // white margin: Tesseract dislikes text touching the edge
export const BINARIZE: Binarize | null = null;               // local thresholding hurt on thin thermal print; kept as an option

/** Resize an RGBA image to a given width (box average down, bilinear up). */
export function resizeToWidth(img: RgbaImage, width: number): RgbaImage {
  if (img.width === width) return img;
  if (width < img.width) return downscale(img, Math.round(width * Math.max(img.width, img.height) / img.width)).img;
  const scale = width / img.width;
  const h = Math.round(img.height * scale);
  const out = new Uint8ClampedArray(width * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(img.height - 1.001, y / scale);
    const y0 = Math.floor(sy), fy = sy - y0;
    for (let x = 0; x < width; x++) {
      const sx = Math.min(img.width - 1.001, x / scale);
      const x0 = Math.floor(sx), fx = sx - x0;
      const o = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const a = img.data[(y0 * img.width + x0) * 4 + c], b = img.data[(y0 * img.width + x0 + 1) * 4 + c];
        const d = img.data[((y0 + 1) * img.width + x0) * 4 + c], e = img.data[((y0 + 1) * img.width + x0 + 1) * 4 + c];
        out[o + c] = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + d * (1 - fx) * fy + e * fx * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width, height: h };
}

/** Scale an upright image to the OCR width and stretch its contrast. */
export function scaleForOcr(img: RgbaImage, targetWidth = TARGET_WIDTH): RgbaImage {
  const out = resizeToWidth(img, targetWidth);
  return grayToImage(stretchContrast(toGray(out)), out.width, out.height);
}

/** Optionally straighten and threshold one chunk. Deskew is off by default: on crumpled receipts the estimate was often wrong and made OCR worse, and Tesseract copes with a few degrees itself. Local thresholding likewise hurt thin thermal print. */
export function prepareChunk(part: RgbaImage, { deskew = false, binarize = BINARIZE }: PrepareOptions = {}): RgbaImage {
  let out = part;
  if (deskew) out = rotateAngle(out, estimateSkew(out), [255, 255, 255]);
  if (binarize) {
    const g = binarizeLocal(toGray(out), out.width, out.height, binarize.radius, binarize.bias);
    out = grayToImage(g, out.width, out.height);
  }
  return addBorder(out, BORDER);
}

/** Surround an image with a white border of `px` pixels. */
export function addBorder(img: RgbaImage, px: number): RgbaImage {
  const w = img.width + 2 * px;
  const h = img.height + 2 * px;
  const out = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let y = 0; y < img.height; y++) {
    out.set(img.data.subarray(y * img.width * 4, (y + 1) * img.width * 4), ((y + px) * w + px) * 4);
  }
  return { data: out, width: w, height: h };
}

export interface Chunk {
  y0: number;
  y1: number;
  own0: number;
  own1: number;
}

/** Chunk rows plus the range of line centres each chunk owns. */
export function planChunks(height: number, { height: ch, step } = CHUNK): Chunk[] {
  if (height <= ch * 1.25) return [{ y0: 0, y1: height, own0: 0, own1: height }];
  const chunks: Chunk[] = [];
  const overlap = ch - step;
  for (let y0 = 0; y0 < height; y0 += step) {
    const y1 = Math.min(height, y0 + ch);
    chunks.push({ y0, y1, own0: y0 === 0 ? 0 : y0 + overlap / 2, own1: y1 >= height ? height : y1 - overlap / 2 });
    if (y1 >= height) break;
  }
  // a tiny tail chunk adds nothing: merge it into the previous one
  const last = chunks[chunks.length - 1];
  if (chunks.length > 1 && last.y1 - last.y0 < ch * 0.3) {
    chunks.pop();
    const prev = chunks[chunks.length - 1];
    prev.y1 = height; prev.own1 = height;
  }
  return chunks;
}

const PRICE_END = /\d[.,]\d{2}\s*[-A-Za-z]?\s*$/;
const MIN_PRICE_LINES = 3;

/**
 * Recognize a tall upright image in chunks. Page segmentation mode 6 (one
 * uniform block) keeps item and price on the same line, which suits receipts;
 * if that finds almost no price-like lines, retry with mode 4 (columns) and
 * keep whichever found more.
 */
export async function recognizeChunked(image: RgbaImage, engine: OcrEngine, opts: ChunkOptions = {}): Promise<OcrResult> {
  const first = await recognizePass(image, engine, { ...opts, psm: 6 });
  if (countPriceLines(first) >= MIN_PRICE_LINES) return first;
  const second = await recognizePass(image, engine, { ...opts, psm: 4 });
  return countPriceLines(second) > countPriceLines(first) ? second : first;
}

export function countPriceLines(ocr: { lines: Array<{ text: string }> }): number {
  return ocr.lines.filter((l) => PRICE_END.test(l.text)).length;
}

async function recognizePass(image: RgbaImage, engine: OcrEngine, { signal, onProgress = () => {}, psm, ...prep }: ChunkOptions & { psm?: number } = {}): Promise<OcrResult> {
  const chunks = planChunks(image.height);
  const lines: OcrLine[] = [];
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const part = prepareChunk(crop(image, { x: 0, y: c.y0, w: image.width, h: c.y1 - c.y0 }), prep);
    const res = await engine.recognize(part, { signal, psm, onProgress: (p) => onProgress((i + p) / chunks.length) });
    for (const l of res.lines) {
      const centre = c.y0 - BORDER + (l.bbox.y0 + l.bbox.y1) / 2;
      if (centre < c.own0 || centre >= c.own1) continue;
      const shift = (b: BBox) => ({ x0: b.x0 - BORDER, x1: b.x1 - BORDER, y0: b.y0 - BORDER + c.y0, y1: b.y1 - BORDER + c.y0 });
      lines.push({ ...l, bbox: shift(l.bbox), words: l.words.map((w) => ({ ...w, bbox: shift(w.bbox) })) });
    }
    if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  }
  lines.sort((a, b) => a.bbox.y0 - b.bbox.y0);
  return { width: image.width, height: image.height, lines };
}

function middleStrip(img: RgbaImage): RgbaImage {
  const h = Math.max(40, Math.round(img.height * 0.3));
  const y = Math.max(0, Math.round((img.height - h) / 2));
  return crop(img, { x: 0, y, w: img.width, h });
}

export interface ProcessOptions {
  crop?: Box | null | 'auto';
  turns?: number | 'auto'; // quarter turns clockwise
  signal?: AbortSignal;
  onProgress?: (status: { stage: string; progress: number }) => void;
  prep?: PrepareOptions;
}

export interface OrientScore {
  turns: number;
  score: number;
}

export interface Processed {
  image: RgbaImage;
  ocr: OcrResult;
  info: { box: Box | null; turns: number; orientScores: OrientScore[] | null };
}

/** `img` is the full photo, already EXIF-oriented and size-capped. */
export async function processImage(img: RgbaImage, engine: OcrEngine, opts: ProcessOptions = {}): Promise<Processed> {
  const { onProgress = () => {}, signal } = opts;
  const check = () => { if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError'); };

  onProgress({ stage: 'Finding receipt', progress: 0.05 });
  const box = opts.crop === undefined || opts.crop === 'auto' ? findPaperBox(img) : opts.crop;
  const cropped = box ? crop(img, box) : img;
  check();

  let turns = opts.turns ?? 'auto';
  let orientScores: OrientScore[] | null = null;
  if (turns === 'auto') {
    onProgress({ stage: 'Checking orientation', progress: 0.15 });
    const { axis } = detectTextAxis(cropped);
    const likely = axis === 'horizontal' ? [0, 2] : [1, 3];
    const other = axis === 'horizontal' ? [1, 3] : [0, 2];
    const scores: OrientScore[] = [];
    orientScores = scores;
    const tryTurns = async (list: number[]) => {
      for (const t of list) {
        const strip = middleStrip(rotateQuarter(cropped, t));
        const small = resizeToWidth(strip, Math.min(ORIENT_STRIP_WIDTH, Math.max(strip.width, 600)));
        const res = await engine.recognize(grayToImage(stretchContrast(toGray(small)), small.width, small.height), { signal });
        scores.push({ turns: t, score: readabilityScore(res) });
        check();
      }
    };
    await tryTurns(likely);
    // The axis heuristic can be fooled by clutter; if neither candidate reads
    // as text, try the other two rotations too.
    if (Math.max(...scores.map((o) => o.score)) < MIN_ORIENT_SCORE) await tryTurns(other);
    turns = scores.reduce((a, b) => (b.score > a.score ? b : a)).turns;
  }

  onProgress({ stage: 'Preparing image', progress: 0.3 });
  const image = scaleForOcr(rotateQuarter(cropped, turns));
  check();

  onProgress({ stage: 'Reading text', progress: 0.4 });
  const ocr = await recognizeChunked(image, engine, {
    signal,
    onProgress: (p) => onProgress({ stage: 'Reading text', progress: 0.4 + 0.55 * p }),
    ...opts.prep,
  });
  return { image, ocr, info: { box, turns, orientScores } };
}
