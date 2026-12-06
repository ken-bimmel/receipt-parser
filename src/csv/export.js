// Download, share and ZIP helpers (architecture.md 8). Browser-facing but ZIP building is pure.
import { zipSync, strToU8 } from '../../vendor/fflate/fflate.js';
import { buildCsv, csvFileName } from './csv.js';

/** Unique file names: a numeric suffix is added on collisions. */
export function uniqueNames(names) {
  const seen = new Map();
  return names.map((n) => {
    const count = seen.get(n) ?? 0;
    seen.set(n, count + 1);
    return count === 0 ? n : n.replace(/\.csv$/, `-${count + 1}.csv`);
  });
}

/** One CSV per receipt, zipped. Returns Uint8Array. */
export function buildZip(receipts) {
  const names = uniqueNames(receipts.map(csvFileName));
  const files = {};
  receipts.forEach((r, i) => { files[names[i]] = strToU8(buildCsv([r])); });
  return zipSync(files);
}

export const csvBlob = (receipts) => new Blob([buildCsv(receipts)], { type: 'text/csv;charset=utf-8' });
export const zipBlob = (receipts) => new Blob([buildZip(receipts)], { type: 'application/zip' });

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** True when the browser can share files (Web Share API level 2). */
export function canShareFiles(blob, filename) {
  try { return !!navigator.canShare?.({ files: [new File([blob], filename, { type: blob.type })] }); } catch { return false; }
}

export async function shareBlob(blob, filename) {
  await navigator.share({ files: [new File([blob], filename, { type: blob.type })], title: filename });
}

export const combinedName = (today = new Date()) => `receipts_${today.toISOString().slice(0, 10)}.csv`;
export const zipName = (today = new Date()) => `receipts_${today.toISOString().slice(0, 10)}.zip`;
