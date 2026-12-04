import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';
import { savedTrailPointCount } from './trailStorageFixture';

async function sendWaypoint(page: Page, id: string) {
  await page.getByRole('button', { name: `Select ${id} on map`, exact: true }).click();
  await page.locator('.map').click({ button: 'right', position: { x: 450, y: 300 } });
  await page.getByRole('menuitem', { name: 'Go here', exact: true }).click();
}

test('Clear all clears every trail and waypoint, removes stale vehicles until fresh navigation, and preserves missions and live telemetry', async ({ page }) => {
  const start = Date.now();
  await page.clock.setFixedTime(start);
  const ids = ['live0', 'stale1', 'gone2'];
  let topics = [...ids];
  let socket: WebSocketRoute;
  const navigation = testVehicles.map((vehicle) => structuredClone(vehicle.navigation!));
  const commands: string[] = [];
  let connections = 0;
  await page.routeWebSocket('ws://127.0.0.1:9090', (peer) => {
    socket = peer; connections++;
    peer.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.service === '/rosapi/topics') peer.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
        topics: topics.map((id) => `/${id}/nav/filter/state`), types: topics.map(() => 'farol2_interfaces/msg/NavigationState'),
      } }));
      else if (request.op === 'subscribe') {
        const index = ids.findIndex((id) => request.topic === `/${id}/nav/filter/state`);
        peer.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: navigation[index] }));
      } else if (request.op === 'call_service') {
        commands.push(request.service);
        peer.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { success: true, message: 'Accepted' } }));
      } else if (request.op === 'publish') commands.push(request.topic);
    });
  });
  await page.goto('/');
  for (const id of ids) {
    await sendWaypoint(page, id);
    await expect(page.getByRole('img', { name: `Waypoint for ${id}`, exact: true })).toBeVisible();
    const telemetry = page.getByRole('region', { name: `Telemetry for ${id}`, exact: true });
    await telemetry.getByRole('button', { name: 'Pin vehicle telemetry', exact: true }).click();
  }
  await page.clock.setFixedTime(start + 1000);
  for (let index = 0; index < ids.length; index++) {
    navigation[index].global_position.longitude += 0.01;
    navigation[index].header.stamp.sec++;
    socket!.send(JSON.stringify({ op: 'publish', topic: `/${ids[index]}/nav/filter/state`, msg: navigation[index] }));
    await expect.poll(() => savedTrailPointCount(page, ids[index])).toBe(2);
  }
  topics = ['live0', 'stale1'];
  await page.clock.setFixedTime(start + 7000);
  navigation[0].header.stamp.sec++;
  socket!.send(JSON.stringify({ op: 'publish', topic: '/live0/nav/filter/state', msg: navigation[0] }));
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const list = page.getByRole('complementary', { name: 'Workspace sidebar' });
  await expect(list.getByRole('button', { name: 'stale1 Stale', exact: true })).toBeVisible();
  await expect(list.getByRole('button', { name: 'gone2 Unavailable', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await expect(page.locator('.mission-drawing')).toHaveCount(1);
  const tools = page.getByRole('group', { name: 'Map tools' });
  const labels = await tools.getByRole('button').allTextContents();
  expect(labels.map((label) => label.trim())).toEqual(['Logbook', 'Mission', 'Measure', 'Clear all']);
  const connectionsBeforeClear = connections;
  await tools.getByRole('button', { name: 'Clear all', exact: true }).click();
  for (const id of ids) {
    await expect(page.getByRole('img', { name: `Waypoint for ${id}`, exact: true })).toHaveCount(0);
    await expect.poll(() => savedTrailPointCount(page, id)).toBe(0);
  }
  for (const id of ['stale1', 'gone2']) {
    await expect(page.getByRole('button', { name: `Select ${id} on map`, exact: true })).toHaveCount(0);
    await expect(page.getByRole('region', { name: `Telemetry for ${id}`, exact: true })).toHaveCount(0);
  }
  await expect(list.getByRole('button', { name: 'live0 Live', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Telemetry for live0', exact: true })).toBeVisible();
  await expect(page.locator('.mission-drawing')).toHaveCount(1);
  await page.waitForTimeout(3300); // Another discovery must not resurrect the cleared stale vehicle.
  await expect(list.getByRole('button', { name: /^stale1\b/ })).toHaveCount(0);
  expect(commands).toHaveLength(3);
  expect(connections).toBe(connectionsBeforeClear);
  await page.screenshot({ path: '/tmp/polar-clear-all.png' });

  navigation[1].header.stamp.sec++;
  socket!.send(JSON.stringify({ op: 'publish', topic: '/stale1/nav/filter/state', msg: navigation[1] }));
  await expect(list.getByRole('button', { name: 'stale1 Live', exact: true })).toBeVisible();
  await expect.poll(() => savedTrailPointCount(page, 'stale1')).toBe(1);
  await expect(page.getByRole('img', { name: 'Waypoint for stale1', exact: true })).toHaveCount(0);
});

test('a waypoint acknowledgement arriving after Clear all does not restore the cleared marker or resend the command', async ({ page }) => {
  let socket: WebSocketRoute;
  let requestId = '';
  let commands = 0;
  await page.routeWebSocket('ws://127.0.0.1:9090', (peer) => {
    socket = peer;
    peer.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.service === '/rosapi/topics') peer.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
        topics: ['/live0/nav/filter/state'], types: ['farol2_interfaces/msg/NavigationState'],
      } }));
      else if (request.op === 'subscribe') peer.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: testVehicles[0].navigation }));
      else if (request.op === 'call_service') { requestId = request.id; commands++; }
    });
  });
  await page.goto('/');
  await sendWaypoint(page, 'live0');
  await expect.poll(() => commands).toBe(1);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  socket!.send(JSON.stringify({ op: 'service_response', id: requestId, result: true, values: { success: true, message: 'Accepted' } }));
  await expect(page.getByText('live0: waypoint accepted. Accepted')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Waypoint for live0', exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Select live0 on map', exact: true })).toBeVisible();
  expect(commands).toBe(1);
});
