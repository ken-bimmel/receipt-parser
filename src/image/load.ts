// Browser-only image I/O: File -> ImageData-like, and back to Blobs.
import type { RgbaImage } from '../model/types.ts';
export const MAX_SIDE = 3000; // cap before any pixel work (MR-7)

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  return typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), { width: w, height: h });
}

/** Both canvas kinds share the 2D drawing calls used here. */
function context2d(canvas: OffscreenCanvas | HTMLCanvasElement, options?: CanvasRenderingContext2DSettings) {
  return canvas.getContext('2d', options) as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
}

/** Decode a File/Blob (EXIF orientation applied) into { data, width, height }, downscaled to MAX_SIDE. */
export async function loadImage(file: Blob, maxSide = MAX_SIDE): Promise<RgbaImage> {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('This image format is not supported by your browser. Try a JPEG or PNG.');
  }
  try {
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = makeCanvas(w, h);
    const ctx = context2d(canvas, { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);
    return { data, width: w, height: h };
  } finally {
    bitmap.close?.();
  }
}

export function imageToCanvas(img: RgbaImage) {
  const canvas = makeCanvas(img.width, img.height);
  context2d(canvas).putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return canvas;
}

/** A real <canvas> element for display (OffscreenCanvas cannot be inserted into the page). */
export function imageToDomCanvas(img: RgbaImage): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
  context2d(canvas).putImageData(new ImageData(img.data, img.width, img.height), 0, 0);
  return canvas;
}

/** Encode as a (downscaled) JPEG blob. */
export async function imageToJpeg(img: RgbaImage, { maxWidth = 1000, quality = 0.7 } = {}): Promise<Blob> {
  const src = imageToCanvas(img);
  const scale = Math.min(1, maxWidth / img.width);
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);
  const out = makeCanvas(w, h);
  context2d(out).drawImage(src, 0, 0, w, h);
  return 'convertToBlob' in out ? out.convertToBlob({ type: 'image/jpeg', quality }) : new Promise<Blob>((res) => out.toBlob((b) => res(b!), 'image/jpeg', quality));
}
