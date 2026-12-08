// Tesseract.js adapter (architecture.md 4). Runs Tesseract in its own Web Worker.
// The worker, WASM core and language data are self-hosted in public/vendor/tesseract/
// and resolved relative to the page, so the app works from any subpath (GitHub Pages).
// They must come from the same release as the tesseract.js package (pinned in package.json).
import type { OcrEngine, RecognizeOptions, RgbaImage } from '../model/types.ts';
import Tesseract from 'tesseract.js/dist/tesseract.esm.min.js';
import { registerEngine, linesFromBlocks } from './engine.ts';

const BASE = new URL('vendor/tesseract/', document.baseURI);
const IDLE_MS = 90_000; // free the worker (tens of MB of WASM) when idle

function toCanvas(image: RgbaImage): OffscreenCanvas | HTMLCanvasElement {
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(image.width, image.height)
    : Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
  (canvas.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D).putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return canvas;
}

async function canvasToBlob(canvas: OffscreenCanvas | HTMLCanvasElement): Promise<Blob> {
  return 'convertToBlob' in canvas ? canvas.convertToBlob({ type: 'image/png' }) : new Promise((res) => canvas.toBlob((b) => res(b!), 'image/png'));
}

export function createTesseractEngine() {
  let worker: Tesseract.Worker | null = null;
  let starting: Promise<Tesseract.Worker> | null = null;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let psm: number | null = null;
  let onProgress: ((fraction: number) => void) | null = null;
  let dead = false;

  async function ensureWorker() {
    clearTimeout(idleTimer);
    if (worker) return worker;
    if (!starting) {
      starting = Tesseract.createWorker('eng', 1, {
        workerPath: new URL('worker.min.js', BASE).href,
        corePath: new URL('core', BASE).href,
        langPath: new URL('lang', BASE).href,
        cacheMethod: 'none', // the service worker caches these files
        logger: (m) => { if (m.status === 'recognizing text' && onProgress) onProgress(m.progress); },
      }).then((w) => { worker = w; psm = null; starting = null; return w; }, (e) => { starting = null; throw e; });
    }
    return starting;
  }

  function scheduleIdle() {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => engine.terminate!(), IDLE_MS);
  }

  const engine: OcrEngine = {
    name: 'tesseract',
    get dead() { return dead; },
    /** Download and start the engine without recognizing anything (offline warm-up). */
    async warmup() { await ensureWorker(); scheduleIdle(); },
    async recognize(image: RgbaImage, opts: RecognizeOptions = {}) {
      const { signal, psm: wantPsm = 6 } = opts;
      if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
      const w = await ensureWorker();
      if (psm !== wantPsm) {
        await w.setParameters({ tessedit_pageseg_mode: String(wantPsm) as Tesseract.PSM, preserve_interword_spaces: '1', user_defined_dpi: '300' });
        psm = wantPsm;
      }
      const blob = await canvasToBlob(toCanvas(image));
      onProgress = opts.onProgress ?? null;
      const onAbort = () => { dead = true; w.terminate(); worker = null; };
      signal?.addEventListener('abort', onAbort, { once: true });
      try {
        const { data } = await w.recognize(blob, {}, { blocks: true });
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        return { width: image.width, height: image.height, lines: linesFromBlocks(data.blocks) };
      } catch (e) {
        if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
        throw e;
      } finally {
        signal?.removeEventListener('abort', onAbort);
        onProgress = null;
        scheduleIdle();
      }
    },
    async terminate() {
      clearTimeout(idleTimer);
      const w = worker;
      worker = null; starting = null; psm = null;
      if (w) await w.terminate();
    },
  };
  return engine;
}

registerEngine('tesseract', createTesseractEngine);
