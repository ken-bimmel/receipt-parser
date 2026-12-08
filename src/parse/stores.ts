// Match a receipt's header against store names the user has already saved.
// Pure: no DOM, no storage. The caller supplies the names.

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

const similarity = (a: string, b: string) => (a === b ? 1 : 1 - levenshtein(a, b) / Math.max(a.length, b.length));

/** Distinct saved store names, most-used first. Spelling is that of the most common variant. */
export function knownStoreNames(storeNames: Array<string | null | undefined>): string[] {
  const byKey = new Map<string, { variants: Map<string, number>; count: number }>();
  for (const raw of storeNames) {
    const name = (raw ?? '').trim();
    const key = norm(name);
    if (!key) continue;
    const e = byKey.get(key) ?? { variants: new Map<string, number>(), count: 0 };
    e.count++;
    e.variants.set(name, (e.variants.get(name) ?? 0) + 1);
    byKey.set(key, e);
  }
  return [...byKey.values()]
    .sort((a, b) => b.count - a.count)
    .map((e) => [...e.variants].sort((a, b) => b[1] - a[1])[0][0]);
}

/** Best similarity (0..1) of a store name to any run of words in a line. */
function scoreLine(storeKey: string, lineText: string): number {
  const words = norm(lineText).split(' ').filter(Boolean);
  if (!words.length) return 0;
  const n = storeKey.split(' ').length;
  let best = 0;
  for (let k = Math.max(1, n - 1); k <= n + 1; k++) {
    for (let i = 0; i + k <= words.length; i++) {
      best = Math.max(best, similarity(storeKey, words.slice(i, i + k).join(' ')));
    }
  }
  return best;
}

/**
 * @param lines  OCR lines, top to bottom
 * @param known  saved store names
 * @returns {string} the saved spelling of the best match, or ''
 */
export function matchKnownStore(lines: Array<{ text: string }>, known: string[], { headLines = 14 } = {}): string {
  const names = knownStoreNames(known);
  let best = { score: 0, name: '', line: Infinity, rank: Infinity };
  names.forEach((name, rank) => {
    const key = norm(name);
    // short names must match exactly; longer ones tolerate OCR slips
    const need = key.length < 5 ? 1 : key.length < 8 ? 0.8 : 0.75;
    lines.forEach((l, li) => {
      const s = scoreLine(key, l.text) - (li >= headLines ? 0.05 : 0); // prefer the header
      if (s < need - (li >= headLines ? 0.05 : 0)) return;
      const better = s > best.score + 1e-9
        || (Math.abs(s - best.score) < 1e-9 && (li < best.line || (li === best.line && rank < best.rank)));
      if (better) best = { score: s, name, line: li, rank };
    });
  });
  return best.name;
}
