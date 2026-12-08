// Pure pixel operations on RGBA images shaped like ImageData:
//   { data: Uint8ClampedArray (RGBA), width, height }
// No DOM access, so they run in Node tests and in the browser alike.
import type { Box, RgbaImage } from '../model/types.ts';

export function makeImage(width: number, height: number, fill = [255, 255, 255, 255]): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = fill[0]; data[i + 1] = fill[1]; data[i + 2] = fill[2]; data[i + 3] = fill[3];
  }
  return { data, width, height };
}

/** Luminance as a Uint8Array of width*height. */
export function toGray(img: RgbaImage) {
  const { data, width, height } = img;
  const g = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < g.length; p++, i += 4) {
    g[p] = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
  }
  return g;
}

/** Box-average downscale of an RGBA image so the long side is <= maxSide. */
export function downscale(img: RgbaImage, maxSide: number): { img: RgbaImage; scale: number } {
  const { width, height, data } = img;
  const scale = Math.min(1, maxSide / Math.max(width, height));
  if (scale === 1) return { img, scale: 1 };
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * height) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * height) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * width) / w));
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y0; yy < y1; yy++) {
        let i = (yy * width + x0) * 4;
        for (let xx = x0; xx < x1; xx++, i += 4) { r += data[i]; g += data[i + 1]; b += data[i + 2]; n++; }
      }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
    }
  }
  return { img: { data: out, width: w, height: h }, scale: w / width };
}

/** Crop to box {x, y, w, h}, clamped to the image. */
export function crop(img: RgbaImage, box: Box): RgbaImage {
  const x0 = Math.max(0, Math.floor(box.x));
  const y0 = Math.max(0, Math.floor(box.y));
  const x1 = Math.min(img.width, Math.ceil(box.x + box.w));
  const y1 = Math.min(img.height, Math.ceil(box.y + box.h));
  const w = Math.max(1, x1 - x0);
  const h = Math.max(1, y1 - y0);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const src = ((y0 + y) * img.width + x0) * 4;
    out.set(img.data.subarray(src, src + w * 4), y * w * 4);
  }
  return { data: out, width: w, height: h };
}

/** Rotate by quarter turns clockwise (1 = 90° cw, 2 = 180°, 3 = 90° ccw). */
export function rotateQuarter(img: RgbaImage, turns: number): RgbaImage {
  const t = ((turns % 4) + 4) % 4;
  if (t === 0) return img;
  const { width: W, height: H, data } = img;
  const w = t === 2 ? W : H;
  const h = t === 2 ? H : W;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let nx, ny;
      if (t === 1) { nx = H - 1 - y; ny = x; }
      else if (t === 2) { nx = W - 1 - x; ny = H - 1 - y; }
      else { nx = y; ny = W - 1 - x; }
      const s = (y * W + x) * 4;
      const d = (ny * w + nx) * 4;
      out[d] = data[s]; out[d + 1] = data[s + 1]; out[d + 2] = data[s + 2]; out[d + 3] = data[s + 3];
    }
  }
  return { data: out, width: w, height: h };
}

/** Rotate by a small angle (radians, clockwise positive) about the centre, bilinear, same size. */
export function rotateAngle(img: RgbaImage, angle: number, fill = [255, 255, 255]): RgbaImage {
  if (angle === 0) return img;
  const { width: W, height: H, data } = img;
  const out = new Uint8ClampedArray(W * H * 4);
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const cx = (W - 1) / 2;
  const cy = (H - 1) / 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // inverse map: destination -> source
      const dx = x - cx;
      const dy = y - cy;
      const sx = cos * dx + sin * dy + cx;
      const sy = -sin * dx + cos * dy + cy;
      const o = (y * W + x) * 4;
      if (sx < 0 || sy < 0 || sx > W - 1 || sy > H - 1) {
        out[o] = fill[0]; out[o + 1] = fill[1]; out[o + 2] = fill[2]; out[o + 3] = 255;
        continue;
      }
      const x0 = Math.floor(sx), y0 = Math.floor(sy);
      const x1 = Math.min(W - 1, x0 + 1), y1 = Math.min(H - 1, y0 + 1);
      const fx = sx - x0, fy = sy - y0;
      for (let c = 0; c < 3; c++) {
        const a = data[(y0 * W + x0) * 4 + c], b = data[(y0 * W + x1) * 4 + c];
        const d = data[(y1 * W + x0) * 4 + c], e = data[(y1 * W + x1) * 4 + c];
        out[o + c] = a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + d * (1 - fx) * fy + e * fx * fy;
      }
      out[o + 3] = 255;
    }
  }
  return { data: out, width: W, height: H };
}

/** Percentile contrast stretch on gray values; returns a new Uint8Array. */
export function stretchContrast(gray: Uint8Array, lowPct = 0.01, highPct = 0.995): Uint8Array {
  const hist = new Uint32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
  const lowTarget = gray.length * lowPct;
  const highTarget = gray.length * highPct;
  let acc = 0, lo = 0, hi = 255;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= lowTarget) { lo = v; break; } }
  acc = 0;
  for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc >= highTarget) { hi = v; break; } }
  if (hi <= lo) return gray.slice();
  const out = new Uint8Array(gray.length);
  const k = 255 / (hi - lo);
  for (let i = 0; i < gray.length; i++) out[i] = Math.max(0, Math.min(255, (gray[i] - lo) * k));
  return out;
}

/** Summed-area table (Float64Array of (w+1)*(h+1)). */
export function integral(gray: Uint8Array, w: number, h: number) {
  const s = new Float64Array((w + 1) * (h + 1));
  for (let y = 1; y <= h; y++) {
    let row = 0;
    for (let x = 1; x <= w; x++) {
      row += gray[(y - 1) * w + (x - 1)];
      s[y * (w + 1) + x] = s[(y - 1) * (w + 1) + x] + row;
    }
  }
  return s;
}

/** Local-mean threshold: returns Uint8Array, 0 for ink and 255 for paper. */
export function binarizeLocal(gray: Uint8Array, w: number, h: number, radius = 12, bias = 0.9): Uint8Array {
  const s = integral(gray, w, h);
  const out = new Uint8Array(w * h);
  const W1 = w + 1;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - radius), y1 = Math.min(h, y + radius + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - radius), x1 = Math.min(w, x + radius + 1);
      const sum = s[y1 * W1 + x1] - s[y0 * W1 + x1] - s[y1 * W1 + x0] + s[y0 * W1 + x0];
      const mean = sum / ((x1 - x0) * (y1 - y0));
      out[y * w + x] = gray[y * w + x] < mean * bias ? 0 : 255;
    }
  }
  return out;
}

/** Wrap a gray array as an opaque RGBA image. */
export function grayToImage(gray: Uint8Array, width: number, height: number): RgbaImage {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    data[i] = data[i + 1] = data[i + 2] = gray[p];
    data[i + 3] = 255;
  }
  return { data, width, height };
}
