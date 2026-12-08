import { test } from 'vitest';
import assert from 'node:assert/strict';
import { syntheticReceipt } from './helpers.ts';
import { findPaperBox, detectTextAxis, estimateSkew } from '../src/image/analyze.ts';
import { rotateQuarter, rotateAngle, crop, downscale, toGray, stretchContrast, binarizeLocal, makeImage } from '../src/image/ops.ts';

test('findPaperBox finds the bright paper and ignores the tan background', () => {
  const box = findPaperBox(syntheticReceipt());
  assert.ok(box, 'box found');
  assert.ok(Math.abs(box.x - 60) < 20 && Math.abs(box.y - 40) < 20, JSON.stringify(box));
  assert.ok(Math.abs(box.w - 280) < 40 && Math.abs(box.h - 220) < 40, JSON.stringify(box));
});

test('findPaperBox returns null with no paper', () => {
  assert.equal(findPaperBox(makeImage(200, 200, [216, 186, 130, 255])), null);
  assert.equal(findPaperBox(makeImage(200, 200, [240, 240, 245, 255])), null); // all paper
});

test('detectTextAxis distinguishes horizontal from vertical lines', () => {
  const img = syntheticReceipt();
  assert.equal(detectTextAxis(img).axis, 'horizontal');
  assert.equal(detectTextAxis(rotateQuarter(img, 1)).axis, 'vertical');
  assert.equal(detectTextAxis(rotateQuarter(img, 3)).axis, 'vertical');
});

test('estimateSkew returns the angle that straightens the lines', () => {
  for (const deg of [-6, -2, 3, 7]) {
    const tilt = (deg * Math.PI) / 180;
    const img = syntheticReceipt({ tilt });
    const fix = estimateSkew(img);
    const fixed = rotateAngle(img, fix, [216, 186, 130]);
    const residual = estimateSkew(fixed);
    assert.ok(Math.abs(residual) < (1.0 * Math.PI) / 180, `deg ${deg}: fix=${fix} residual=${residual}`);
    assert.ok(Math.abs(fix) > (Math.abs(deg) - 1) * Math.PI / 180, `deg ${deg}: fix=${fix}`);
  }
});

test('rotateQuarter is invertible and swaps dimensions', () => {
  const img = syntheticReceipt();
  const r = rotateQuarter(img, 1);
  assert.equal(r.width, img.height);
  assert.equal(r.height, img.width);
  assert.deepEqual(rotateQuarter(r, 3).data, img.data);
  assert.deepEqual(rotateQuarter(rotateQuarter(img, 2), 2).data, img.data);
});

test('crop, downscale, contrast and binarize basics', () => {
  const img = syntheticReceipt();
  const c = crop(img, { x: 10, y: 20, w: 100, h: 50 });
  assert.equal(c.width, 100); assert.equal(c.height, 50);
  const { img: d, scale } = downscale(img, 100);
  assert.equal(Math.max(d.width, d.height), 100);
  assert.ok(scale < 1);
  const g = toGray(img);
  const s = stretchContrast(g);
  let mn = 255, mx = 0;
  for (const v of s) { if (v < mn) mn = v; if (v > mx) mx = v; }
  assert.ok(mn === 0 && mx >= 250, `${mn} ${mx}`);
  const b = binarizeLocal(g, img.width, img.height);
  assert.ok(b.some((v) => v === 0) && b.some((v) => v === 255));
});
