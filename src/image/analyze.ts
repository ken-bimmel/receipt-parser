// Pure image analysis for receipt photos: find the paper, text orientation, skew.
import type { Box, RgbaImage } from '../model/types.ts';
import { downscale, toGray, binarizeLocal } from './ops.ts';

/**
 * Find the bounding box of the paper (bright, low-saturation region) in a photo.
 * Returns {x, y, w, h} in full-image pixels, or null if nothing paper-like is found.
 */
export function findPaperBox(img: RgbaImage, { maxSide = 320, margin = 0.02, minArea = 0.04 } = {}): Box | null {
  const { img: s, scale } = downscale(img, maxSide);
  const { width: w, height: h, data } = s;
  let mask = new Uint8Array(w * h);
  for (let p = 0, i = 0; p < mask.length; p++, i += 4) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    // Paper photographs bluish-white; wooden tables are warm (red well above blue).
    mask[p] = Math.max(r, g, b) >= 110 && b >= r - 10 ? 1 : 0;
  }
  mask = erode(dilate(mask, w, h, 2), w, h, 2); // close text gaps

  // largest 4-connected component
  const label = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  let best: { area: number; x0: number; y0: number; x1: number; y1: number } | null = null;
  let next = 0;
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || label[start]) continue;
    next++;
    let sp = 0, area = 0, x0 = w, y0 = h, x1 = 0, y1 = 0;
    stack[sp++] = start; label[start] = next;
    while (sp) {
      const p = stack[--sp];
      const x = p % w, y = (p - x) / w;
      area++;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (x > 0 && mask[p - 1] && !label[p - 1]) { label[p - 1] = next; stack[sp++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !label[p + 1]) { label[p + 1] = next; stack[sp++] = p + 1; }
      if (y > 0 && mask[p - w] && !label[p - w]) { label[p - w] = next; stack[sp++] = p - w; }
      if (y < h - 1 && mask[p + w] && !label[p + w]) { label[p + w] = next; stack[sp++] = p + w; }
    }
    if (!best || area > best.area) best = { area, x0, y0, x1, y1 };
  }
  if (!best || best.area < minArea * w * h) return null;
  if (best.area > 0.95 * w * h) return null; // everything is "paper": no background to remove
  const mx = (best.x1 - best.x0 + 1) * margin + 2;
  const my = (best.y1 - best.y0 + 1) * margin + 2;
  const bx0 = Math.max(0, best.x0 - mx), by0 = Math.max(0, best.y0 - my);
  const bx1 = Math.min(w, best.x1 + 1 + mx), by1 = Math.min(h, best.y1 + 1 + my);
  return { x: bx0 / scale, y: by0 / scale, w: (bx1 - bx0) / scale, h: (by1 - by0) / scale };
}

function dilate(m: Uint8Array, w: number, h: number, r: number) { return morph(m, w, h, r, true); }
function erode(m: Uint8Array, w: number, h: number, r: number) { return morph(m, w, h, r, false); }
function morph(m: Uint8Array, w: number, h: number, r: number, grow: boolean) {
  // separable box max/min
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = grow ? 0 : 1;
      for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++) {
        if (grow ? m[y * w + k] : !m[y * w + k]) { v = grow ? 1 : 0; break; }
      }
      tmp[y * w + x] = v;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = grow ? 0 : 1;
      for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++) {
        if (grow ? tmp[k * w + x] : !tmp[k * w + x]) { v = grow ? 1 : 0; break; }
      }
      out[y * w + x] = v;
    }
  }
  return out;
}

/** Ink map (1 = ink) of a downscaled copy, used by the orientation and skew estimators. */
function inkMap(img: RgbaImage, maxSide: number) {
  const { img: s } = downscale(img, maxSide);
  const gray = toGray(s);
  const bin = binarizeLocal(gray, s.width, s.height, 8, 0.85);
  const ink = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) ink[i] = bin[i] === 0 ? 1 : 0;
  return { ink, w: s.width, h: s.height };
}

/**
 * Strength of periodic striping in an ink profile: the spread of the profile
 * around its own moving average (band-pass), relative to its mean. Large-scale
 * structure (blank margins, logos) is removed by the moving average.
 */
function profileScore(profile: Float64Array, window = 41): number {
  const n = profile.length;
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + profile[i];
  const half = window >> 1;
  let sum = prefix[n];
  const mean = sum / n;
  if (mean === 0) return 0;
  let varsum = 0;
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - half), hi = Math.min(n, i + half + 1);
    const local = (prefix[hi] - prefix[lo]) / (hi - lo);
    varsum += (profile[i] - local) ** 2;
  }
  return Math.sqrt(varsum / n) / mean;
}

/**
 * Do text lines run horizontally or vertically? Lines of text make the row
 * (or column) ink profile strongly striped.
 */
export function detectTextAxis(img: RgbaImage, maxSide = 900): { axis: 'horizontal' | 'vertical'; ratio: number } {
  const { ink, w, h } = inkMap(img, maxSide);
  const rows = new Float64Array(h);
  const cols = new Float64Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) if (ink[y * w + x]) { rows[y]++; cols[x]++; }
  }
  const rs = profileScore(rows);
  const cs = profileScore(cols);
  return { axis: cs > rs ? 'vertical' : 'horizontal', ratio: Math.max(rs, cs) / Math.max(1e-9, Math.min(rs, cs)) };
}

/**
 * Estimate skew of horizontal text lines. Returns the angle in radians that
 * rotateAngle() should be given (clockwise positive) to straighten the lines.
 */
export function estimateSkew(img: RgbaImage, { maxDeg = 10, maxSide = 900 } = {}): number {
  const { ink, w, h } = inkMap(img, maxSide);
  const pts: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) pts.push(x, y);
  if (pts.length < 200) return 0;
  const stride = pts.length > 400000 ? 4 : 2; // subsample very dense images
  const bins = w + h;
  const score = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    const sin = Math.sin(a), cos = Math.cos(a);
    const hist = new Float64Array(bins + 2);
    for (let i = 0; i < pts.length; i += 2 * stride) {
      const y2 = pts[i + 1] * cos - pts[i] * sin + w; // shift positive
      hist[Math.max(0, Math.min(bins + 1, Math.round(y2)))]++;
    }
    let s = 0;
    for (const v of hist) s += v * v;
    return s;
  };
  let bestDeg = 0, bestScore = -1;
  for (let d = -maxDeg; d <= maxDeg + 1e-9; d += 0.5) {
    const sc = score(d);
    if (sc > bestScore) { bestScore = sc; bestDeg = d; }
  }
  for (let d = bestDeg - 0.5; d <= bestDeg + 0.5 + 1e-9; d += 0.1) {
    const sc = score(d);
    if (sc > bestScore) { bestScore = sc; bestDeg = d; }
  }
  return -(bestDeg * Math.PI) / 180; // negated: rotateAngle() takes the correcting angle
}
