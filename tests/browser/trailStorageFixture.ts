import type { Page } from '@playwright/test';

// Inspect persisted history now that counts are no longer part of the operator UI.
export async function savedTrailPointCount(page: Page, vehicleId: string) {
  return page.evaluate(async (id) => {
    window.dispatchEvent(new Event('pagehide')); // Exercise the normal save-on-leave path.
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('apollo-trails', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    try {
      return await new Promise<number | null>((resolve, reject) => {
        const request = db.transaction('trails').objectStore('trails').get(JSON.stringify(['ws://127.0.0.1:9090/', id]));
        request.onsuccess = () => resolve(request.result?.points.length ?? null);
        request.onerror = () => reject(request.error);
      });
    } finally { db.close(); }
  }, vehicleId);
}
