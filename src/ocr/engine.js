// OCR engine interface and registry (architecture.md 4).
//
// An engine implements:
//   recognize(image, { onProgress, signal }) -> Promise<OcrResult>
//   terminate() -> Promise<void>           (optional, frees memory)
// where `image` is ImageData-like { data: Uint8ClampedArray RGBA, width, height }
// and OcrResult is:
//   { width, height, lines: [{ text, conf, bbox: {x0,y0,x1,y1}, words: [{ text, conf, bbox }] }] }
// The parser depends only on OcrResult, never on a particular engine.

const factories = new Map();
let active = null;

export function registerEngine(name, factory) { factories.set(name, factory); }

export async function getEngine(name = 'tesseract') {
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

/** Convert Tesseract-style blocks output into OcrResult lines. */
export function linesFromBlocks(blocks) {
  const lines = [];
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
export function readabilityScore(result) {
  let score = 0;
  for (const line of result.lines) {
    for (const w of line.words) {
      if (w.conf >= 60 && /^[A-Za-z]{3,}$/.test(w.text.replace(/[^A-Za-z]/g, '')) && w.text.length >= 3) score += w.conf / 100;
    }
  }
  return score;
}
