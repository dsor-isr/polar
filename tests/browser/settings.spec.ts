import { expect, test } from '@playwright/test';
import { savedTrailPointCount } from './trailStorageFixture';
import { installRosFixture } from './rosFixture';

test('settings validate, cancel, persist, and move endpoint controls out of the header', async ({ page }) => {
  await installRosFixture(page);
  await page.goto('/');
  await expect(page.locator('header input')).toHaveCount(0);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const gear = page.getByRole('button', { name: 'Settings', exact: true });
  await gear.click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  const buffer = dialog.getByLabel('Trail buffer size (points per vehicle)', { exact: true });
  await expect(buffer).toHaveValue('3600');
  await buffer.fill('200');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(gear).toBeFocused();
  await gear.click();
  await expect(buffer).toHaveValue('3600');
  await buffer.fill('99');
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog).toBeVisible();
  await buffer.fill('200');
  await dialog.getByLabel('Rosbridge URL', { exact: true }).fill('https://example.com');
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog.getByRole('alert')).toContainText('ws:// or wss://');
  await dialog.getByLabel('Rosbridge URL', { exact: true }).fill('ws://127.0.0.1:9090');
  await page.screenshot({ path: '/tmp/apollo-settings.png' });
  await dialog.getByRole('button', { name: 'Save settings' }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await gear.click();
  await expect(buffer).toHaveValue('200');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
});

test('changing buffer size trims existing history without reconnecting ROS', async ({ page }) => {
  let connections = 0;
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    connections++;
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true,
        values: { topics: ['/test0/nav/filter/state'], types: ['farol2_interfaces/msg/NavigationState'] } }));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('connected');
  // Seed a previously recorded trail, then restore it through the normal startup path.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('apollo-trails', 1);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const points = Array.from({ length: 150 }, (_, index) => ({ longitude: -9.14 + index * .00001, latitude: 38.7,
      depthM: 0, altitudeWgs84M: 0, localAltitudeM: 0, localDatum: '', frameId: '',
      stamp: { sec: index, nanosec: 0 }, receivedAtMs: index * 500, startsSegment: index === 0 }));
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('trails', 'readwrite');
      transaction.objectStore('trails').put({ points, hidden: false, discardedPoints: 0 }, JSON.stringify(['ws://127.0.0.1:9090/', 'test0']));
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  });
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const trail = page.getByRole('group', { name: 'Trail for test0', exact: true });
  await expect(trail.getByRole('button', { name: 'Clear trail' })).toBeEnabled();
  await expect.poll(() => savedTrailPointCount(page, 'test0')).toBe(150);
  const before = connections;
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Trail buffer size (points per vehicle)', { exact: true }).fill('100');
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect.poll(() => savedTrailPointCount(page, 'test0')).toBe(100);
  expect(connections).toBe(before);
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect.poll(() => savedTrailPointCount(page, 'test0')).toBe(100);
  await expect(page.getByText(/Trail limit:/)).toHaveCount(0);
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('Trail buffer size (points per vehicle)', { exact: true })).toHaveValue('100');
});
