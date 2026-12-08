// Synthetic receipt-photo generator for image tests (no private images).
import { makeImage, rotateAngle, rotateQuarter } from '../src/image/ops.ts';

/** Tan background, bright paper rectangle with dark text-line bars. */
export function syntheticReceipt({ w = 400, h = 300, paper = { x: 60, y: 40, w: 280, h: 220 }, tilt = 0 } = {}) {
  let img = makeImage(w, h, [216, 186, 130, 255]);
  const set = (x: number, y: number, c: number[]) => { const i = (y * w + x) * 4; img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; };
  for (let y = paper.y; y < paper.y + paper.h; y++) for (let x = paper.x; x < paper.x + paper.w; x++) set(x, y, [235, 238, 245]);
  for (let y = paper.y + 15; y < paper.y + paper.h - 15; y += 14) {
    for (let yy = y; yy < y + 6; yy++) {
      for (let x = paper.x + 20; x < paper.x + paper.w - 20; x++) {
        if ((x >> 2) % 3 !== 0) set(x, yy, [30, 30, 30]); // broken like glyphs
      }
    }
  }
  if (tilt) img = rotateAngle(img, tilt, [216, 186, 130]);
  return img;
}

export { rotateQuarter };
