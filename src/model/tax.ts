import { floorDivMod } from './money.ts';

/**
 * Distribute `totalTax` (cents) over rows in proportion to `weights` (cents)
 * using the largest-remainder method, so the shares sum exactly to totalTax.
 * Weights may be negative (discount rows) or 0 (non-taxable rows).
 * Returns zeros when the weights sum to <= 0. Ties go to the lower index.
 */
export function allocateTax(weights: number[], totalTax: number): number[] {
  const shares = weights.map(() => 0);
  const W = weights.reduce((a, b) => a + b, 0);
  if (W <= 0 || totalTax === 0) return shares;

  const rem = new Array<number>(weights.length).fill(0);
  let assigned = 0;
  weights.forEach((w, i) => {
    if (w === 0) return;
    const [q, r] = floorDivMod(totalTax * w, W);
    shares[i] = q;
    rem[i] = r;
    assigned += q;
  });

  let leftover = totalTax - assigned;
  const order = weights.map((_, i) => i).filter((i) => rem[i] > 0)
    .sort((a, b) => rem[b] - rem[a] || a - b);
  for (const i of order) {
    if (leftover <= 0) break;
    shares[i] += 1;
    leftover -= 1;
  }
  return shares;
}
