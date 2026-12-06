// App settings and the purchaser list (FR-8b). Pure, immutable.
import { newId } from './receipt.js';

export const DEFAULT_SETTINGS = Object.freeze({
  purchasers: [],            // [{ id, name }]
  defaultPurchaserId: null,  // exactly one default when the list is non-empty
  keepImages: false,         // opt-in image storage (FR-14)
  lastTaxRate: 0,            // thousandths of a percent, pre-fills new receipts
});

export function normalizeSettings(s) {
  const out = { ...DEFAULT_SETTINGS, ...(s ?? {}) };
  out.purchasers = (out.purchasers ?? []).map((p) => ({ id: p.id, name: p.name }));
  if (out.purchasers.length && !out.purchasers.some((p) => p.id === out.defaultPurchaserId)) {
    out.defaultPurchaserId = out.purchasers[0].id;
  }
  if (!out.purchasers.length) out.defaultPurchaserId = null;
  return out;
}

export function addPurchaser(settings, name) {
  const clean = name.trim();
  if (!clean) throw new Error('Name required');
  if (settings.purchasers.some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new Error('That name already exists');
  const p = { id: newId(), name: clean };
  return normalizeSettings({ ...settings, purchasers: [...settings.purchasers, p] });
}

export function renamePurchaser(settings, id, name) {
  const clean = name.trim();
  if (!clean) throw new Error('Name required');
  if (settings.purchasers.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) throw new Error('That name already exists');
  return normalizeSettings({ ...settings, purchasers: settings.purchasers.map((p) => (p.id === id ? { ...p, name: clean } : p)) });
}

/** Removing the default makes the first remaining purchaser the default. Saved receipts keep their text. */
export function removePurchaser(settings, id) {
  return normalizeSettings({ ...settings, purchasers: settings.purchasers.filter((p) => p.id !== id) });
}

export function setDefaultPurchaser(settings, id) {
  if (!settings.purchasers.some((p) => p.id === id)) throw new Error('Unknown purchaser');
  return { ...settings, defaultPurchaserId: id };
}

export function defaultPurchaserName(settings) {
  return settings.purchasers.find((p) => p.id === settings.defaultPurchaserId)?.name ?? '';
}
