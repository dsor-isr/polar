import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

async function setup(page: Page) {
  let server: WebSocketRoute;
  let connections = 0;
  const operations: Record<string, unknown>[] = [];
  let visible = ['one0', 'two0'].flatMap((id) => [
    { topic: `/${id}/nav/filter/state`, type: 'farol2_interfaces/msg/NavigationState' },
    ...['velocity', 'attitude', 'angular_velocity'].map((kind) => ({ topic: `/${id}/inner_loop/ref/${kind}`, type: 'geometry_msgs/msg/Vector3' })),
    ...['depth', 'altitude'].map((kind) => ({ topic: `/${id}/inner_loop/ref/${kind}`, type: 'std_msgs/msg/Float32' })),
    { topic: `/${id}/inner_loop/status`, type: 'farol2_inner_loop/msg/InnerLoopStatus' },
  ]);
  const publish = (topic: string, msg: unknown) => server.send(JSON.stringify({ op: 'publish', topic, msg }));
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    connections++;
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      operations.push(request);
      if (request.op === 'call_service' && request.service === '/rosapi/topics') socket.send(JSON.stringify({
        op: 'service_response', id: request.id, result: true, values: { topics: visible.map(({ topic }) => topic), types: visible.map(({ type }) => type) },
      }));
      if (request.op === 'subscribe' && request.topic.endsWith('/nav/filter/state')) {
        publish(request.topic, testVehicles[0].navigation);
      }
    });
  });
  await page.goto('/');
  await expect.poll(() => operations.filter(({ op, topic }) => op === 'subscribe' && String(topic).includes('/inner_loop/')).length).toBe(12);
  await page.getByRole('button', { name: 'Select one0 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for one0', exact: true });
  const reference = (label: string) => telemetry.getByLabel(`${label} reference`, { exact: true });
  return { telemetry, reference, publish, operations, connections: () => connections,
    disconnect: () => server.close({ code: 1011, reason: 'Reference reconnect check' }),
    remove: (topic: string) => { visible = visible.filter((entry) => entry.topic !== topic); },
    restore: (topic: string, type: string) => { visible = [...visible, { topic, type }]; },
  };
}

test('per-vehicle references update matching state values with correct units and feedback modes', async ({ page }) => {
  const peer = await setup(page);
  peer.publish('/one0/inner_loop/status', { velocity_mode: 'velocity_ground_2d', attitude_reference_mode: 'attitude' });
  peer.publish('/one0/inner_loop/ref/velocity', { x: 0.3, y: -0.2, z: 0 });
  peer.publish('/one0/inner_loop/ref/attitude', { x: -2, y: 3, z: 120 });
  peer.publish('/one0/inner_loop/ref/angular_velocity', { x: 0.5, y: -1, z: 2 });
  peer.publish('/one0/inner_loop/ref/depth', { data: 4.25 });
  peer.publish('/one0/inner_loop/ref/altitude', { data: 8.5 });
  peer.publish('/two0/inner_loop/ref/attitude', { x: 0, y: 0, z: 270 });
  await expect(peer.reference('Heading · true')).toHaveText('120.0°');
  await expect(peer.reference('Surge · ground')).toHaveText('0.30 m/s');
  await expect(peer.telemetry.getByRole('region', { name: 'Velocity over ground · body', exact: true }).getByLabel('Velocity Z reference', { exact: true })).toHaveText('0.00 m/s');
  await expect(peer.reference('Depth')).toHaveText('4.25 m');
  await expect(peer.reference('Altimeter')).toHaveText('8.50 m');
  await expect(peer.reference('Roll')).toHaveText('-2.0°');
  await expect(peer.reference('Pitch')).toHaveText('3.0°');
  await expect(peer.reference('Angular velocity Z · r')).toHaveText('2.0°/s');
  const water = peer.telemetry.getByRole('region', { name: 'Velocity through water · body', exact: true });
  await expect(water.getByLabel('Velocity X reference', { exact: true })).toHaveCount(0);
  peer.publish('/one0/inner_loop/status', { velocity_mode: 'velocity_water_3d', attitude_reference_mode: 'attitude' });
  await expect(water.getByLabel('Velocity X reference', { exact: true })).toHaveText('0.30 m/s');
  peer.publish('/one0/inner_loop/status', { velocity_mode: 'survey_speed_ground', attitude_reference_mode: 'survey_course_ground' });
  await expect(peer.reference('Speed over ground')).toHaveText('0.30 m/s');
  await expect(peer.reference('Course over ground')).toHaveText('120.0°');
  await expect(peer.reference('Heading · true')).toHaveCount(0);
  peer.publish('/one0/inner_loop/status', { velocity_mode: 'open_loop', attitude_reference_mode: 'attitude' });
  await expect(peer.reference('Surge input')).toHaveText('0.30');
  await expect(peer.telemetry.getByRole('region', { name: 'Open-loop velocity input · fraction', exact: true })).toBeAttached();
  await expect(peer.reference('Speed over ground')).toHaveCount(0);
  // Return to the regular layout for visual inspection.
  peer.publish('/one0/inner_loop/status', { velocity_mode: 'velocity_ground_2d', attitude_reference_mode: 'attitude' });
  await expect(peer.reference('Surge · ground')).toBeVisible();
  await peer.telemetry.screenshot({ path: '/tmp/polar-inner-loop-references.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(peer.reference('Heading · true')).toBeInViewport();
  await expect(peer.reference('Surge · ground')).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await peer.telemetry.screenshot({ path: '/tmp/polar-inner-loop-references-mobile.png' });
  expect(peer.operations.every(({ op, service }) => ['subscribe', 'unsubscribe'].includes(String(op)) || (op === 'call_service' && service === '/rosapi/topics'))).toBe(true);
});

test('references show a dash when unavailable, expired, removed, or disconnected and recover on new messages', async ({ page }) => {
  const peer = await setup(page);
  const topic = '/one0/inner_loop/ref/attitude';
  peer.publish(topic, { x: 1, y: 2, z: 90 });
  await expect(peer.reference('Heading · true')).toHaveText('90.0°');
  peer.publish(topic, { x: 1, y: 2, z: 'wrong' });
  await expect(page.getByRole('alert')).toContainText('Ignored invalid attitude reference');
  await expect(peer.reference('Heading · true')).toHaveText('90.0°');
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—', { timeout: 8000 });
  await expect(peer.telemetry.getByText('stale', { exact: true })).toHaveCount(0);
  await peer.telemetry.screenshot({ path: '/tmp/polar-reference-dash.png' });
  // References do not make silent navigation appear live.
  await expect(peer.telemetry.getByRole('img', { name: 'Vehicle telemetry · Stale', exact: true })).toBeVisible();
  peer.publish(topic, { x: 0, y: 0, z: 0 });
  await expect(peer.reference('Heading · true')).toHaveText('0.0°');
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveCount(0);
  peer.publish(topic, { x: 0, y: 0, z: null });
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  peer.publish(topic, { x: 0, y: 0, z: 45 });
  await expect(peer.reference('Heading · true')).toHaveText('45.0°');
  peer.remove(topic);
  await expect.poll(() => peer.operations.some(({ op, topic: name }) => op === 'unsubscribe' && name === topic), { timeout: 5000 }).toBe(true);
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  // Late publications from a removed subscription cannot restore its value.
  peer.publish(topic, { x: 0, y: 0, z: 60 });
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  peer.restore(topic, 'geometry_msgs/msg/Vector3');
  await expect.poll(() => peer.operations.filter(({ op, topic: name }) => op === 'subscribe' && name === topic).length, { timeout: 5000 }).toBe(2);
  peer.publish(topic, { x: 0, y: 0, z: 180 });
  await expect(peer.reference('Heading · true')).toHaveText('180.0°');
  const connections = peer.connections();
  peer.disconnect();
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  await expect.poll(peer.connections, { timeout: 5000 }).toBeGreaterThan(connections);
  await expect.poll(() => peer.operations.filter(({ op, topic: name }) => op === 'subscribe' && name === topic).length).toBe(3);
  await expect(peer.telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  peer.publish(topic, { x: 0, y: 0, z: 270 });
  await expect(peer.reference('Heading · true')).toHaveText('270.0°');
});
