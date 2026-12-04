import { expect } from '@playwright/test';
import { randomUUID, webcrypto } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from './logbookFixture';
import { installRosFixture } from './rosFixture';
import { testVehicles } from '../fixtures/vehicles';
import { appendTrail, emptyTrail } from '../../src/trails/trails';
import { savedTrailPointCount } from './trailStorageFixture';
import { createMission } from '../../src/missions/missions';
import { LEGACY_MISSION_FORMAT, LEGACY_STORAGE_PREFIX, LEGACY_TRAILS_DATABASE } from '../../shared/legacyNames';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

test('Polar uses the supplied header logo and browser icon with the full project name', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/');
  await expect(page).toHaveTitle('Polar · Ground Control');
  const logo = page.getByRole('heading', { name: 'Polar', exact: true }).getByRole('img', { name: 'Polar', exact: true });
  await expect(logo).toBeVisible();
  await expect.poll(() => logo.evaluate((element) => (element as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('.brand')).toHaveAttribute('title', 'Polar — Platform for Operations and Logistics of Autonomous Robots');
  const icon = await page.locator('link[rel="icon"]').getAttribute('href');
  const response = await page.request.get(icon!);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain('image/svg+xml');
  expect(await response.text()).toContain('POLAR');
  await page.screenshot({ path: '/tmp/polar-branding-desktop.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(logo).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-branding-mobile.png' });
});

test('renaming preserves previous settings, missions, layouts, logbook drafts and trail history without restoring cleared trails', async ({ page, logbook }) => {
  const id = randomUUID(), draftId = randomUUID(), now = new Date().toISOString();
  await writeFile(join(logbook.folder, `${id}.json`), JSON.stringify({ schemaVersion: 1, id, title: 'Preserved field trial', location: 'Lisbon', createdAt: now, updatedAt: now, revision: 1, entries: [] }));
  const navigation = structuredClone(testVehicles[0].navigation!);
  navigation.global_position.longitude -= 0.01;
  const point = appendTrail(emptyTrail(), navigation, Date.now() - 60000, 3600).points[0];
  const mission = createMission(-9.14, 38.7, 100, 'Preserved survey');
  await installRosFixture(page, [testVehicles[0]]);
  // Seed the previous release's storage before any application script executes.
  await page.goto('/branding/POLAR_logo.svg');
  await page.evaluate(async (data) => {
    const prefix = data.prefix;
    localStorage.setItem(`${prefix}-settings-v1`, JSON.stringify({ rosbridgeUrl: 'ws://127.0.0.1:9090', trailPointLimit: 4321 }));
    localStorage.setItem(`${prefix}-vehicle-settings-v1`, JSON.stringify({ medusa01: { color: '#1234ab' } }));
    localStorage.setItem(`${prefix}.telemetry-window.v2:medusa01`, JSON.stringify({ x: 100, y: 80, height: 520 }));
    localStorage.setItem(`${prefix}-missions-v1`, JSON.stringify({ format: data.format, version: 1, missions: [data.mission] }));
    localStorage.setItem(`${prefix}-map-layers-v1`, JSON.stringify({ bathymetryOpacity: 0.7 }));
    localStorage.setItem('polar-map-layers-v1', JSON.stringify({ bathymetryOpacity: 0.35 }));
    localStorage.setItem(`${prefix}.logbook.author`, 'Alice');
    localStorage.setItem(`${prefix}.logbook.selected`, data.id);
    sessionStorage.setItem(`${prefix}.logbook.draft:${data.id}`, JSON.stringify({ entry: { id: data.draftId, text: 'Preserved unsaved field note' }, edit: null }));
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(data.database, 1);
      request.onupgradeneeded = () => request.result.createObjectStore('trails');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('trails', 'readwrite');
      transaction.objectStore('trails').put({ points: [data.point], hidden: false, discardedPoints: 0 }, JSON.stringify(['ws://127.0.0.1:9090/', 'medusa01']));
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  }, { prefix: LEGACY_STORAGE_PREFIX, format: LEGACY_MISSION_FORMAT, database: LEGACY_TRAILS_DATABASE, point, mission, id, draftId });
  await page.goto('/');
  const marker = page.getByRole('button', { name: 'Select medusa01 on map', exact: true });
  await expect(marker).toHaveCSS('color', 'rgb(18, 52, 171)');
  await expect.poll(() => savedTrailPointCount(page, 'medusa01')).toBe(2);
  await marker.click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa01', exact: true });
  await expect(telemetry).toHaveCSS('left', '100px');
  await expect(telemetry).toHaveCSS('top', '80px');
  await expect(telemetry).toHaveCSS('height', '520px');
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
  await expect(page.locator('#bathymetry-opacity')).toHaveValue('35');
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('Trail buffer size (points per vehicle)', { exact: true })).toHaveValue('4321');
  await page.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Close sidebar', exact: true }).click();
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await expect(page.locator('.mission-drawing')).toHaveCount(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save Polar', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('polar-missions.json');
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Logbook', exact: true });
  await expect(panel.getByRole('heading', { name: 'Preserved field trial', exact: true })).toBeVisible();
  await expect(panel.getByLabel('Your name', { exact: true })).toHaveValue('Alice');
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Preserved unsaved field note');
  await panel.getByRole('button', { name: 'Close logbook', exact: true }).click();
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect.poll(() => savedTrailPointCount(page, 'medusa01')).toBe(0);
  await page.reload();
  await expect.poll(() => savedTrailPointCount(page, 'medusa01')).toBe(1);
});
