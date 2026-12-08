// IndexedDB plumbing (architecture.md 9). Promise wrappers only; no app logic.
export const DB_NAME = 'receipt-parser';
export const DB_VERSION = 1;

/** Upgrade steps keyed by the version they upgrade TO. */
const UPGRADES: Record<number, (db: IDBDatabase) => void> = {
  1(db) {
    const receipts = db.createObjectStore('receipts', { keyPath: 'id' });
    receipts.createIndex('date', 'date');
    receipts.createIndex('store', 'store');
    receipts.createIndex('updated', 'updated');
    const drafts = db.createObjectStore('drafts', { keyPath: 'id' });
    drafts.createIndex('updated', 'updated');
    db.createObjectStore('images', { keyPath: 'recordId' });
    db.createObjectStore('settings', { keyPath: 'key' });
  },
};

export function openDb(name = DB_NAME, factory: IDBFactory = globalThis.indexedDB): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = (e) => {
      for (let v = e.oldVersion + 1; v <= DB_VERSION; v++) UPGRADES[v](req.result);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('Database upgrade blocked by another tab'));
  });
}

/** Promise for an IDBRequest. */
export const req = <T>(r: IDBRequest<T>) => new Promise<T>((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

/**
 * Run `fn(storesObject)` in a transaction. Resolves with fn's return value once
 * the transaction has committed; rejects if it aborts (e.g. QuotaExceededError).
 */
export function run<N extends string, T>(
  db: IDBDatabase,
  storeNames: N | N[],
  mode: IDBTransactionMode,
  fn: (stores: Record<N, IDBObjectStore>, transaction: IDBTransaction) => T | Promise<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const names = Array.isArray(storeNames) ? storeNames : [storeNames];
    const t = db.transaction(names, mode);
    const stores = Object.fromEntries(names.map((n) => [n, t.objectStore(n)])) as Record<N, IDBObjectStore>;
    let result: T;
    t.oncomplete = () => resolve(result);
    t.onabort = () => reject(t.error ?? new Error('Transaction aborted'));
    t.onerror = () => {}; // surfaced through onabort
    Promise.resolve(fn(stores, t)).then((r) => { result = r; }, (e) => { try { t.abort(); } catch { /* already finished */ } reject(e); });
  });
}
