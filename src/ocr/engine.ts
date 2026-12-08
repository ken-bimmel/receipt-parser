// OCR engine interface and registry (architecture.md 4).
//
// An engine implements:
//   recognize(image, { onProgress, signal }) -> Promise<OcrResult>
//   terminate() -> Promise<void>           (optional, frees memory)
// where `image` is ImageData-like { data: Uint8ClampedArray RGBA, width, height }
// and OcrResult is:
//   { width, height, lines: [{ text, conf, bbox: {x0,y0,x1,y1}, words: [{ text, conf, bbox }] }] }
// The parser depends only on OcrResult, never on a particular engine.
import type { BBox, OcrEngine, OcrLine, OcrResult } from '../model/types.ts';


type EngineFactory = () => OcrEngine | Promise<OcrEngine>;

const factories = new Map<string, EngineFactory>();
let active: { name: string; engine: OcrEngine } | null = null;

export function registerEngine(name: string, factory: EngineFactory): void { factories.set(name, factory); }

export async function getEngine(name = 'tesseract'): Promise<OcrEngine> {
  if (active && active.name === name && !active.engine.dead) return active.engine;
  if (active) await active.engine.terminate?.();
  const factory = factories.get(name);
  if (!factory) throw new Error(`unknown OCR engine: ${name}`);
  active = { name, engine: await factory() };
  return active.engine;
}

export async function releaseEngine() {
  if (!active) return;
  const { engine } = active;
  active = null;
  await engine.terminate?.();
}

/** The parts of Tesseract's blocks output that are read here. */
interface TesseractWord {
  text: string;
  confidence: number;
  bbox: BBox;
}
export interface TesseractBlock {
  paragraphs?: Array<{ lines?: Array<TesseractWord & { words?: TesseractWord[] }> }>;
}

/** Convert Tesseract-style blocks output into OcrResult lines. */
export function linesFromBlocks(blocks: TesseractBlock[] | null | undefined): OcrLine[] {
  const lines: OcrLine[] = [];
  for (const block of blocks ?? []) {
    for (const para of block.paragraphs ?? []) {
      for (const line of para.lines ?? []) {
        const words = (line.words ?? []).map((w) => ({ text: w.text, conf: w.confidence, bbox: w.bbox }));
        lines.push({ text: line.text.replace(/\s+$/, ''), conf: line.confidence, bbox: line.bbox, words });
      }
    }
  }
  return lines;
}

/** Score an OCR result for "does this look like upright text?" (orientation choice). */
export function readabilityScore(result: OcrResult): number {
  let score = 0;
  for (const line of result.lines) {
    for (const w of line.words) {
      if (w.conf >= 60 && /^[A-Za-z]{3,}$/.test(w.text.replace(/[^A-Za-z]/g, '')) && w.text.length >= 3) score += w.conf / 100;
    }
  }
  return score;
}
