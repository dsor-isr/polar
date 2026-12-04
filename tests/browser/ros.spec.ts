import { expect, test } from '@playwright/test';
import type { WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

const URL = 'ws://127.0.0.1:9090';
const TOPIC = '/myellow0/nav/filter/state';
const TYPE = 'farol2_interfaces/msg/NavigationState';

test('markers remain clickable when navigation updates during repeated selection', async ({ page }) => {
  let server: WebSocketRoute;
  let subscribed = 0;
  const topics = ['/myellow0/nav/filter/state', '/mvector1/nav/filter/state'];
  await page.routeWebSocket(URL, (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: { topics, types: [TYPE, TYPE] } }));
      if (message.op === 'subscribe') subscribed++;
    });
  });
  await page.goto('/');
  await expect.poll(() => subscribed).toBe(2);
  const firstNavigation = structuredClone(testVehicles[0].navigation!);
  server!.send(JSON.stringify({ op: 'publish', topic: topics[0], msg: firstNavigation }));
  server!.send(JSON.stringify({ op: 'publish', topic: topics[1], msg: testVehicles[1].navigation }));
  const firstMarker = page.getByRole('button', { name: 'Select myellow0 on map' });
  const secondMarker = page.getByRole('button', { name: 'Select mvector1 on map' });
  const telemetry = page.getByRole('region', { name: 'Telemetry for myellow0', exact: true });
  await firstMarker.click();
  await expect(telemetry.getByRole('heading', { name: /^myellow0\b/ })).toBeVisible();
  await telemetry.getByRole('button', { name: 'Close vehicle telemetry' }).click();
  await secondMarker.click();
  const secondTelemetry = page.getByRole('region', { name: 'Telemetry for mvector1', exact: true });
  await expect(secondTelemetry.getByRole('heading', { name: /^mvector1\b/ })).toBeVisible();

  const bounds = (await firstMarker.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  // A sub-pixel position change arrives between button press and release.
  firstNavigation.global_position.longitude += 0.0000001;
  firstNavigation.attitude.yaw = 180;
  server!.send(JSON.stringify({ op: 'publish', topic: topics[0], msg: firstNavigation }));
  await expect(firstMarker.locator('svg')).toHaveAttribute('style', 'transform: rotate(180deg);');
  await page.mouse.up();
  await expect(telemetry.getByRole('heading', { name: /^myellow0\b/ })).toBeVisible();
  await expect(secondTelemetry).toBeVisible();
  const secondNavigation = structuredClone(testVehicles[1].navigation!);
  secondNavigation.speed_over_ground = 4.2;
  server!.send(JSON.stringify({ op: 'publish', topic: topics[1], msg: secondNavigation }));
  await expect(secondTelemetry.getByRole('region', { name: 'Overview', exact: true })).toContainText('4.20 m/s');
  await expect(telemetry.getByRole('region', { name: 'Overview', exact: true })).toContainText('1.40 m/s');
  await telemetry.getByRole('button', { name: 'Close vehicle telemetry' }).click();
  await firstMarker.click();
  await expect(telemetry.getByRole('heading', { name: /^myellow0\b/ })).toBeVisible();
});

test('ROS discovers topics, updates telemetry and markers, marks stale, and reconnects', async ({ page }) => {
  let server: WebSocketRoute;
  let connections = 0;
  let topics = [TOPIC, '/wrong0/nav/filter/state', '/debug'];
  let types = [TYPE, 'std_msgs/msg/String', TYPE];
  const operations: Record<string, unknown>[] = [];
  await page.routeWebSocket(URL, (socket) => {
    server = socket;
    connections++;
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      operations.push(message);
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, service: message.service, result: true, values: { topics, types } }));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('ROS connected');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const list = page.getByRole('complementary', { name: 'Workspace sidebar' });
  await expect(list.getByRole('button', { name: /^myellow0\b/ })).toContainText('Waiting');
  await expect(list.getByRole('button', { name: /^myellow0\b/ })).toHaveCount(1);
  await expect(page.getByRole('button', { name: /Select Medusa/ })).toHaveCount(0);
  await expect.poll(() => operations.filter((message) => message.op === 'subscribe').length).toBe(1);

  const navigation = structuredClone(testVehicles[0].navigation!);
  navigation.speed_over_ground = 2.5;
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  const marker = page.getByRole('button', { name: 'Select myellow0 on map' });
  await expect(marker).toBeVisible();
  await marker.click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for myellow0', exact: true });
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Live', exact: true })).toBeVisible();
  await expect(telemetry.getByRole('region', { name: 'Overview', exact: true })).toContainText('2.50 m/s');
  const before = (await marker.boundingBox())!;
  navigation.global_position.longitude += 0.02;
  navigation.attitude.yaw = 180;
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  await expect.poll(async () => (await marker.boundingBox())!.x).toBeGreaterThan(before.x + 20);
  await expect(marker.locator('svg')).toHaveAttribute('style', 'transform: rotate(180deg);');

  const connectionsBeforePause = connections;
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: { global_position: { latitude: 99 } } }));
  await expect(page.getByRole('alert')).toContainText('Ignored invalid navigation');
  await expect(telemetry).toContainText('2.50 m/s');
  await expect(list.getByRole('button', { name: /^myellow0\b/ })).toContainText('Stale', { timeout: 8000 });
  await expect(marker).toContainText('Stale');
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Stale', exact: true })).toHaveCSS('color', 'rgb(240, 149, 141)');
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('ROS connected');
  await telemetry.screenshot({ path: '/tmp/polar-vehicle-telemetry-stale.png' });
  // Publishing can resume on the same bridge connection after a quiet period.
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Live', exact: true })).toHaveCSS('color', 'rgb(165, 226, 198)');
  expect(connections).toBe(connectionsBeforePause);

  topics = [TOPIC, '/mvector1/nav/filter/state'];
  types = [TYPE, TYPE];
  await expect(list.getByRole('button', { name: /^mvector1\b/ })).toContainText('Waiting', { timeout: 5000 });
  topics = ['/mvector1/nav/filter/state'];
  types = [TYPE];
  await expect(list.getByRole('button', { name: /^myellow0\b/ })).toContainText('Unavailable', { timeout: 5000 });
  await expect.poll(() => operations.some((message) => message.op === 'unsubscribe' && message.topic === TOPIC)).toBe(true);
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Unavailable', exact: true })).toHaveCSS('color', 'rgb(240, 149, 141)');
  await expect(marker).toBeVisible();

  topics = [TOPIC];
  types = [TYPE];
  server!.close({ code: 1011, reason: 'Test interruption' });
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('disconnected');
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Unavailable', exact: true })).toHaveCSS('color', 'rgb(240, 149, 141)');
  await expect.poll(() => connections, { timeout: 6000 }).toBeGreaterThan(connectionsBeforePause);
  await expect.poll(() => operations.filter((message) => message.op === 'subscribe' && message.topic === TOPIC).length).toBe(2);
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Live', exact: true })).toBeVisible();
  expect(operations.every((message) => ['call_service', 'subscribe', 'unsubscribe'].includes(String(message.op)))).toBe(true);
  await page.screenshot({ path: '/tmp/polar-ros-connected.png' });
  await page.routeWebSocket('ws://127.0.0.1:9092', (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: { topics: [], types: [] } }));
    });
  });
  const subscriptionsBefore = operations.length;
  if (await page.getByRole('button', { name: 'Open sidebar' }).isVisible()) await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Rosbridge URL', { exact: true }).fill('ws://127.0.0.1:9092');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(marker).toHaveCount(0);
  await expect(list).toContainText('Waiting for vehicle navigation topics.');
  await page.waitForTimeout(3200);
  expect(operations.length).toBe(subscriptionsBefore);
});

test('startup connects to ROS automatically and never inserts sample vehicles', async ({ page }) => {
  let discoveryRequests = 0;
  await page.routeWebSocket(URL, (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') {
        discoveryRequests++;
        socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: { topics: [], types: [] } }));
      }
    });
  });
  await page.goto('/');
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('ROS connected');
  await expect.poll(() => discoveryRequests).toBeGreaterThan(0);
  await expect(page.getByLabel('Data source', { exact: true })).toHaveCount(0);
  await expect(page.getByText('SIMULATED DATA', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const list = page.getByRole('complementary', { name: 'Workspace sidebar' });
  await expect(list.getByRole('button', { name: 'Settings', exact: true })).toHaveCount(1);
  await expect(list).toContainText('Waiting for vehicle navigation topics.');
});

test('discovery failures are visible and can recover without reconnecting', async ({ page }) => {
  let fail = true;
  await page.routeWebSocket(URL, (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: !fail, values: { topics: [TOPIC], types: [TYPE] } }));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Topic discovery failed');
  fail = false;
  await expect(page.getByRole('alert')).toHaveCount(0, { timeout: 5000 });
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByRole('button', { name: /myellow0 Waiting/ })).toBeVisible();
});

test('a missing rosapi response times out and an endpoint override recovers on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.routeWebSocket(URL, (socket) => { socket.onMessage(() => {}); });
  await page.routeWebSocket('ws://127.0.0.1:9091', (socket) => {
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: { topics: [TOPIC], types: [TYPE] } }));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Topic discovery timed out', { timeout: 7000 });
  if (await page.getByRole('button', { name: 'Open sidebar' }).isVisible()) await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByLabel('Rosbridge URL', { exact: true }).fill('ws://127.0.0.1:9091');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /myellow0 Waiting/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-ros-mobile.png' });
});

test('unavailable navigation quantities show dashes and recover on later updates', async ({ page }) => {
  let server: WebSocketRoute;
  let subscribed = false;
  await page.routeWebSocket(URL, (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: { topics: [TOPIC], types: [TYPE] } }));
      if (message.op === 'subscribe') subscribed = true;
    });
  });
  await page.goto('/');
  await expect.poll(() => subscribed).toBe(true);
  const navigation = structuredClone(testVehicles[0].navigation!);
  navigation.depth = NaN;
  navigation.attitude.yaw = NaN;
  navigation.velocity_through_water.x = NaN;
  navigation.thruster_rpm = [NaN, 1200];
  // JSON.stringify encodes nonfinite numbers as null.
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  const marker = page.getByRole('button', { name: 'Select myellow0 on map' });
  await marker.click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for myellow0', exact: true });
  const value = (label: string) => telemetry.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd > span').first();
  await expect(telemetry.getByRole('img', { name: 'Vehicle telemetry · Live', exact: true })).toBeVisible();
  await expect(value('Depth')).toHaveText('-');
  await expect(value('Heading · true')).toHaveText('-');
  await expect(value('Thruster 1')).toHaveText('-');
  await expect(value('Thruster 2')).toHaveText('1200 rpm');
  await expect(value('Speed over ground')).toHaveText('1.40 m/s');
  await expect(marker.locator('circle')).toHaveCount(1);
  // Also exercise the bare NaN wire representation.
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }).replace('"depth":null', '"depth":NaN'));
  await expect(value('Depth')).toHaveText('-');
  await page.screenshot({ path: '/tmp/polar-unavailable-navigation.png' });
  navigation.depth = 3.25;
  navigation.attitude.yaw = 90;
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  await expect(value('Depth')).toHaveText('3.25 m');
  await expect(value('Heading · true')).toHaveText('90.0°');
  navigation.global_position.latitude = NaN;
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  await expect(value('Latitude')).toHaveText('-');
  await expect(marker).not.toBeVisible();
  navigation.global_position.latitude = testVehicles[0].navigation!.global_position.latitude;
  server!.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: navigation }));
  await expect(marker).toBeVisible();
});
