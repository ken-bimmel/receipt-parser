// Quota handling (FR-15, FR-16).

export function isQuotaError(error: unknown): boolean {
  const err = error as { name?: string; message?: string; inner?: { name?: string } } | null | undefined;
  return !!err && (err.name === 'QuotaExceededError' || err.inner?.name === 'QuotaExceededError' || /quota/i.test(err.message ?? ''));
}

export class QuotaCancelled extends Error {
  constructor() { super('Not enough storage space and no records were deleted'); this.name = 'QuotaCancelled'; }
}

export interface Usage {
  usage: number;
  quota: number;
  ratio: number;
}

export async function estimateUsage(storage: Partial<StorageManager> | undefined = globalThis.navigator?.storage): Promise<Usage | null> {
  if (!storage?.estimate) return null;
  const { usage = 0, quota = 0 } = await storage.estimate();
  return { usage, quota, ratio: quota ? usage / quota : 0 };
}

/** Ask the browser not to evict our data. Returns true if persistence is granted. */
export async function requestPersistence(storage: Partial<StorageManager> | undefined = globalThis.navigator?.storage): Promise<boolean> {
  if (!storage?.persist) return false;
  try {
    if (await storage.persisted?.()) return true;
    return await storage.persist();
  } catch { return false; }
}

export const WARN_RATIO = 0.8;

/**
 * Run a write; if the browser reports it is out of space, hold the write in
 * memory and ask the user to free space, then retry. `freeSpace()` resolves
 * true when something was deleted and false if the user cancelled.
 */
export async function withQuotaRecovery<T>(write: () => Promise<T>, freeSpace: () => Promise<boolean>): Promise<T> {
  for (;;) {
    try { return await write(); }
    catch (err) {
      if (!isQuotaError(err)) throw err;
      if (!(await freeSpace())) throw new QuotaCancelled();
    }
  }
}
