// App settings and the purchaser list (FR-8b). Pure, immutable.
import type { Settings } from './types.ts';
import { newId } from './receipt.ts';

export const DEFAULT_SETTINGS: Readonly<Settings> = Object.freeze<Settings>({
  purchasers: [],            // [{ id, name }]
  defaultPurchaserId: null,  // exactly one default when the list is non-empty
  keepImages: false,         // opt-in image storage (FR-14)
  lastTaxRate: 0,            // thousandths of a percent, pre-fills new receipts
});

export function normalizeSettings(s?: Partial<Settings> | null): Settings {
  const out = { ...DEFAULT_SETTINGS, ...(s ?? {}) };
  out.purchasers = (out.purchasers ?? []).map((p) => ({ id: p.id, name: p.name }));
  if (out.purchasers.length && !out.purchasers.some((p) => p.id === out.defaultPurchaserId)) {
    out.defaultPurchaserId = out.purchasers[0].id;
  }
  if (!out.purchasers.length) out.defaultPurchaserId = null;
  return out;
}

export function addPurchaser(settings: Settings, name: string): Settings {
  const clean = name.trim();
  if (!clean) throw new Error('Name required');
  if (settings.purchasers.some((p) => p.name.toLowerCase() === clean.toLowerCase())) throw new Error('That name already exists');
  const p = { id: newId(), name: clean };
  return normalizeSettings({ ...settings, purchasers: [...settings.purchasers, p] });
}

export function renamePurchaser(settings: Settings, id: string, name: string): Settings {
  const clean = name.trim();
  if (!clean) throw new Error('Name required');
  if (settings.purchasers.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) throw new Error('That name already exists');
  return normalizeSettings({ ...settings, purchasers: settings.purchasers.map((p) => (p.id === id ? { ...p, name: clean } : p)) });
}

/** Removing the default makes the first remaining purchaser the default. Saved receipts keep their text. */
export function removePurchaser(settings: Settings, id: string): Settings {
  return normalizeSettings({ ...settings, purchasers: settings.purchasers.filter((p) => p.id !== id) });
}

export function setDefaultPurchaser(settings: Settings, id: string): Settings {
  if (!settings.purchasers.some((p) => p.id === id)) throw new Error('Unknown purchaser');
  return { ...settings, defaultPurchaserId: id };
}

export function defaultPurchaserName(settings: Settings): string {
  return settings.purchasers.find((p) => p.id === settings.defaultPurchaserId)?.name ?? '';
}
