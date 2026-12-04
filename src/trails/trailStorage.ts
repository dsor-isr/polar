import { emptyTrail } from './trails';
import type { Trail, TrailPoint } from './trails';
import { isRecord } from '../vehicles/navigation';
import { migratePreviousTrails } from '../legacyMigration';

let database: Promise<IDBDatabase> | undefined;

function openDatabase(): Promise<IDBDatabase> {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('polar-trails', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('trails')) db.createObjectStore('trails');
      if (!db.objectStoreNames.contains('metadata')) db.createObjectStore('metadata');
    };
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Trail database is blocked by another tab'));
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); database = undefined; };
      void migratePreviousTrails(db).then(() => resolve(db), (error: unknown) => { db.close(); database = undefined; reject(error); });
    };
  });
  return database;
}

function key(url: string, vehicleId: string): string {
  return JSON.stringify([new URL(url).href, vehicleId]);
}

function isTrailPoint(value: unknown): value is TrailPoint {
  return isRecord(value)
    && ['longitude', 'latitude', 'receivedAtMs'].every((field) => typeof value[field] === 'number' && Number.isFinite(value[field]))
    && ['depthM', 'altitudeWgs84M', 'localAltitudeM'].every((field) => typeof value[field] === 'number' && (Number.isFinite(value[field]) || Number.isNaN(value[field])))
    && typeof value.longitude === 'number' && Math.abs(value.longitude) <= 180
    && typeof value.latitude === 'number' && Math.abs(value.latitude) <= 90
    && typeof value.localDatum === 'string' && typeof value.frameId === 'string' && typeof value.startsSegment === 'boolean'
    && isRecord(value.stamp) && Number.isInteger(value.stamp.sec) && typeof value.stamp.nanosec === 'number'
    && Number.isInteger(value.stamp.nanosec) && value.stamp.nanosec >= 0 && value.stamp.nanosec < 1_000_000_000;
}

export async function loadTrail(url: string, vehicleId: string, limit: number): Promise<Trail> {
  const db = await openDatabase();
  const value: unknown = await new Promise((resolve, reject) => {
    const request = db.transaction('trails').objectStore('trails').get(key(url, vehicleId));
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  if (value === undefined) return emptyTrail();
  if (!isRecord(value) || !Array.isArray(value.points) || !value.points.every(isTrailPoint)
    || typeof value.hidden !== 'boolean' || typeof value.discardedPoints !== 'number' || !Number.isSafeInteger(value.discardedPoints) || value.discardedPoints < 0) {
    throw new Error('Saved trail history is invalid');
  }
  return { ...emptyTrail(), points: value.points.slice(-limit), hidden: value.hidden,
    discardedPoints: value.discardedPoints + Math.max(0, value.points.length - limit) };
}

export async function saveTrail(url: string, vehicleId: string, trail: Trail): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction('trails', 'readwrite');
    transaction.objectStore('trails').put({ points: trail.points, hidden: trail.hidden, discardedPoints: trail.discardedPoints }, key(url, vehicleId));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error ?? new Error('Trail save was aborted'));
  });
}
