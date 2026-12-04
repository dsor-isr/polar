import { expect, test } from '@playwright/test';
import type { WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';
import { savedTrailPointCount } from './trailStorageFixture';
import { installRosFixture } from './rosFixture';

async function paintedTrailPixels(page: import('@playwright/test').Page) {
  return page.locator('.vehicle-trail-myellow0 canvas').evaluate((element) => {
    if (!(element instanceof HTMLCanvasElement)) return 0;
    const data = element.getContext('2d')!.getImageData(0, 0, element.width, element.height).data;
    let painted = 0;
    for (let index = 3; index < data.length; index += 4) if (data[index] > 0) painted++;
    return painted;
  });
}

test('ROS trails draw, keep recording while hidden, survive reload, and clear independently', async ({ page }) => {
  let server: WebSocketRoute;
  let subscriptions = 0;
  const topic = '/myellow0/nav/filter/state';
  const navigation = structuredClone(testVehicles[0].navigation!);
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true,
        values: { topics: [topic, '/mvector1/nav/filter/state'], types: ['farol2_interfaces/msg/NavigationState', 'farol2_interfaces/msg/NavigationState'] } }));
      if (message.op === 'subscribe') {
        subscriptions++;
        socket.send(JSON.stringify({ op: 'publish', topic: message.topic, msg: navigation }));
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const trail = page.getByRole('group', { name: 'Trail for myellow0', exact: true });
  const other = page.getByRole('group', { name: 'Trail for mvector1', exact: true });
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(1);
  await expect(other.getByRole('button', { name: 'Clear trail' })).toBeEnabled();
  await expect(trail).not.toContainText(/\d+ points?/);
  await expect(page.getByText(/Trail limit:/)).toHaveCount(0);
  const publish = async (longitude: number) => {
    await page.waitForTimeout(550);
    navigation.global_position.longitude = longitude;
    navigation.header.stamp.nanosec = 0;
    navigation.header.stamp.sec += 1;
    server!.send(JSON.stringify({ op: 'publish', topic, msg: navigation }));
  };
  await publish(-9.16);
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(2);
  const canvas = page.locator('.vehicle-trail-myellow0 canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => paintedTrailPixels(page)).toBeGreaterThan(20);
  await trail.getByRole('button', { name: 'Hide trail', exact: true }).click();
  await expect(page.locator('.vehicle-trail-myellow0')).not.toBeVisible();
  await publish(-9.15);
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(3);
  await trail.getByRole('button', { name: 'Show trail', exact: true }).click();
  await expect(canvas).toBeVisible();
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await publish(-9.14);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(4);
  await page.waitForTimeout(2200); // Periodic IndexedDB flush.
  const beforeReload = subscriptions;
  await page.reload();
  await expect.poll(() => subscriptions).toBeGreaterThan(beforeReload);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(5); // Saved history plus a new segment anchor.
  await expect(page.locator('.vehicle-trail-myellow0 canvas')).toBeVisible();
  await page.waitForTimeout(220);
  await page.screenshot({ path: '/tmp/polar-vehicle-trails.png' });
  await trail.getByRole('button', { name: 'Clear trail', exact: true }).click();
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(0);
  await expect(other.getByRole('button', { name: 'Clear trail' })).toBeEnabled();
  await page.waitForTimeout(300);
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(1);
});

test('reconnection keeps the trail but does not draw across the missing interval', async ({ page }) => {
  let server: WebSocketRoute;
  let subscriptions = 0;
  const topic = '/myellow0/nav/filter/state';
  const navigation = structuredClone(testVehicles[0].navigation!);
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true,
        values: { topics: [topic], types: ['farol2_interfaces/msg/NavigationState'] } }));
      if (message.op === 'subscribe') { subscriptions++; socket.send(JSON.stringify({ op: 'publish', topic, msg: navigation })); }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const trail = page.getByRole('group', { name: 'Trail for myellow0', exact: true });
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(1);
  await page.waitForTimeout(550);
  navigation.global_position.longitude = -9.16;
  navigation.header.stamp.sec++;
  server!.send(JSON.stringify({ op: 'publish', topic, msg: navigation }));
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(2);
  await expect.poll(() => paintedTrailPixels(page)).toBeGreaterThan(20);
  const beforeGap = await paintedTrailPixels(page);
  navigation.global_position.longitude = -9.10;
  navigation.header.stamp.sec++;
  await server!.close({ code: 1011, reason: 'Test gap' });
  await expect.poll(() => subscriptions, { timeout: 6000 }).toBe(2);
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(3);
  await expect.poll(() => paintedTrailPixels(page)).toBe(beforeGap);
  await page.waitForTimeout(550);
  navigation.global_position.longitude = -9.09;
  navigation.header.stamp.sec++;
  server!.send(JSON.stringify({ op: 'publish', topic, msg: navigation }));
  await expect.poll(() => savedTrailPointCount(page, 'myellow0')).toBe(4);
  await expect.poll(() => paintedTrailPixels(page)).toBeGreaterThan(beforeGap + 20);
});

test('unavailable browser persistence is reported while recording continues in memory', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'indexedDB', { get: () => { throw new Error('Storage disabled for test'); } }));
  await installRosFixture(page);
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Could not restore trail history');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const trail = page.getByRole('group', { name: 'Trail for medusa01', exact: true });
  await expect(trail.getByRole('button', { name: 'Clear trail' })).toBeEnabled();
  await expect(page.getByRole('button', { name: 'Select medusa01 on map' })).toBeVisible();
  await trail.getByRole('button', { name: 'Clear trail', exact: true }).click();
  await expect(trail.getByRole('button', { name: 'Clear trail' })).toBeDisabled();
});

function trailCoverageFrames(page: import('@playwright/test').Page, durationMs: number) {
  return page.evaluate((duration) => new Promise<boolean[]>((resolve) => {
    const samples: boolean[] = [];
    const started = performance.now();
    const frame = () => {
      const canvas = document.querySelector<HTMLCanvasElement>('.vehicle-trail-myellow0 canvas');
      const map = document.querySelector('.map');
      if (!canvas || !map) samples.push(false);
      else {
        const bounds = canvas.getBoundingClientRect(), viewport = map.getBoundingClientRect();
        const row = Math.round((viewport.top + viewport.height / 2 - bounds.top) / bounds.height * canvas.height);
        const visible = [viewport.left + 20, viewport.right - 20].every((screenX) => {
          const column = Math.round((screenX - bounds.left) / bounds.width * canvas.width);
          const data = canvas.getContext('2d')!.getImageData(column - 2, row - 4, 5, 9).data;
          return data.some((value, index) => index % 4 === 3 && value > 0);
        });
        samples.push(visible);
      }
      if (performance.now() - started < duration) requestAnimationFrame(frame);
      else resolve(samples);
    };
    requestAnimationFrame(frame);
  }), durationMs);
}

test('newly exposed trail stays drawn throughout zoom animations and panning', async ({ page }) => {
  let discovered = false;
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => socket.onMessage((raw) => {
    const request = JSON.parse(raw.toString());
    if (request.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true,
      values: { topics: discovered ? ['/myellow0/nav/filter/state'] : [], types: discovered ? ['farol2_interfaces/msg/NavigationState'] : [] } }));
  }));
  await page.goto('/');
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('polar-trails');
      request.onupgradeneeded = () => request.result.createObjectStore('trails');
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    // A long, already-recorded horizontal trail extends past both edges of the view.
    const points = Array.from({ length: 1001 }, (_, i) => ({ longitude: -10.2 + i * 0.0021, latitude: 38.7, depthM: 0,
      altitudeWgs84M: 0, localAltitudeM: 0, localDatum: '', frameId: '', stamp: { sec: i + 1, nanosec: 0 }, receivedAtMs: i * 1000, startsSegment: i === 0 }));
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('trails', 'readwrite');
      transaction.objectStore('trails').put({ points, hidden: false, discardedPoints: 0 }, JSON.stringify(['ws://127.0.0.1:9090/', 'myellow0']));
      transaction.oncomplete = () => resolve(); transaction.onerror = () => reject(transaction.error);
    });
    db.close();
  });
  discovered = true;
  await page.reload();
  await expect(page.locator('.vehicle-trail-myellow0 canvas')).toBeVisible();
  await expect.poll(async () => (await trailCoverageFrames(page, 20)).every(Boolean)).toBe(true);
  const bounds = (await page.locator('.map').boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  for (const delta of [400, -400, 400]) {
    const recording = trailCoverageFrames(page, 550);
    await page.mouse.wheel(0, delta);
    const samples = await recording;
    expect(samples.length).toBeGreaterThan(3);
    expect(samples.every(Boolean), 'Trail must cover newly visible map edges during every zoom frame').toBe(true);
  }
  const recording = trailCoverageFrames(page, 550);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(bounds.x + bounds.width / 2 + 250, bounds.y + bounds.height / 2, { steps: 25 });
  await page.mouse.up({ button: 'middle' });
  expect((await recording).every(Boolean), 'Trail must remain drawn while panning exposes more history').toBe(true);
  await page.screenshot({ path: '/tmp/polar-trail-continuous-rendering.png' });
});
