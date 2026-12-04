import { LEGACY_STORAGE_PREFIX, LEGACY_TRAILS_DATABASE } from '../shared/legacyNames';

export function migrateBrowserBranding(): string | null {
  let failed = false;
  for (const access of [() => localStorage, () => sessionStorage]) {
    try {
      const storage = access();
      const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index));
      for (const key of keys) {
        if (!key || !(key.startsWith(`${LEGACY_STORAGE_PREFIX}-`) || key.startsWith(`${LEGACY_STORAGE_PREFIX}.`))) continue;
        const nextKey = 'polar' + key.slice(LEGACY_STORAGE_PREFIX.length);
        const value = storage.getItem(key);
        if (value !== null && storage.getItem(nextKey) === null) storage.setItem(nextKey, value);
      }
    } catch { failed = true; }
  }
  return failed ? 'Some saved browser data could not be carried over to Polar. The existing data has been kept.' : null;
}

async function readPreviousTrails(): Promise<{ keys: IDBValidKey[]; values: unknown[] }> {
  const source = await new Promise<IDBDatabase | null>((resolve, reject) => {
    const request = indexedDB.open(LEGACY_TRAILS_DATABASE);
    // Abort creation when there is no previous database to import.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => request.error?.name === 'AbortError' ? resolve(null) : reject(request.error);
    request.onblocked = () => reject(new Error('Previous trail history is blocked by another window.'));
  });
  if (!source) return { keys: [], values: [] };
  try {
    if (!source.objectStoreNames.contains('trails')) return { keys: [], values: [] };
    return await new Promise((resolve, reject) => {
      const transaction = source.transaction('trails');
      const store = transaction.objectStore('trails');
      const keys = store.getAllKeys(), values = store.getAll();
      transaction.oncomplete = () => resolve({ keys: keys.result, values: values.result });
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error ?? new Error('Previous trail read was aborted.'));
    });
  } finally { source.close(); }
}

export async function migratePreviousTrails(target: IDBDatabase): Promise<void> {
  const done = await new Promise<unknown>((resolve, reject) => {
    const request = target.transaction('metadata').objectStore('metadata').get('previous-name-imported');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (done) return;
  const previous = await readPreviousTrails();
  await new Promise<void>((resolve, reject) => {
    const transaction = target.transaction(['trails', 'metadata'], 'readwrite');
    const trails = transaction.objectStore('trails');
    previous.keys.forEach((key, index) => {
      const existing = trails.getKey(key);
      existing.onsuccess = () => { if (existing.result === undefined) trails.put(previous.values[index], key); };
    });
    transaction.objectStore('metadata').put(true, 'previous-name-imported');
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Trail migration was aborted.'));
  });
}
