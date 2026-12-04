import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

async function setup(page: Page) {
  let server: WebSocketRoute;
  let connections = 0;
  const messages: Record<string, unknown>[] = [];
  const ids = ['myellow0', 'mred1'];
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    connections++;
    socket.onMessage((raw) => {
      const request: Record<string, unknown> = JSON.parse(raw.toString());
      messages.push(request);
      if (request.op === 'call_service' && request.service === '/rosapi/topics') {
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
          topics: ids.map((id) => `/${id}/nav/filter/state`), types: ids.map(() => 'farol2_interfaces/msg/NavigationState'),
        } }));
      } else if (request.op === 'subscribe') {
        const index = ids.findIndex((id) => request.topic === `/${id}/nav/filter/state`);
        if (index >= 0) socket.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: testVehicles[index].navigation }));
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Select myellow0 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for myellow0', exact: true });
  return { telemetry, messages, stop: telemetry.getByRole('button', { name: 'Stop vehicle', exact: true }),
    publications: () => messages.filter(({ op }) => op === 'publish'), connections: () => connections,
    disconnect: () => server.close({ code: 1011, reason: 'Stop reconnect check' }),
  };
}

test('Stop sends one non-latched idle request to its own vehicle, including with stale telemetry', async ({ page }) => {
  const peer = await setup(page);
  expect(peer.publications()).toHaveLength(0);
  await expect(peer.stop).toBeEnabled();
  await peer.stop.click();
  await expect.poll(() => peer.publications().length).toBe(1);
  expect(peer.publications()[0]).toMatchObject({ topic: '/myellow0/mission_status', msg: { data: 0 }, latch: false });
  expect(peer.messages.filter(({ op }) => op === 'advertise')).toEqual([
    { op: 'advertise', topic: '/myellow0/mission_status', type: 'std_msgs/msg/Int8', latch: false, queue_size: 1 },
  ]);
  await expect(page.getByRole('status').filter({ hasText: 'myellow0: idle request sent to rosbridge.' })).toContainText('Vehicle execution is unconfirmed.');
  await page.screenshot({ path: '/tmp/polar-stop-vehicle.png' });
  await expect(peer.telemetry.getByRole('img', { name: 'Vehicle telemetry · Stale', exact: true })).toBeVisible({ timeout: 8000 });
  await expect(peer.stop).toBeEnabled();
  // Keyboard activation sends once and reuses the publisher on this connection.
  await peer.stop.focus();
  await page.keyboard.press('Enter');
  await expect.poll(() => peer.publications().length).toBe(2);
  expect(peer.messages.filter(({ op }) => op === 'advertise')).toHaveLength(1);
  await page.getByRole('button', { name: 'Select mred1 on map' }).click();
  await page.getByRole('region', { name: 'Telemetry for mred1', exact: true }).getByRole('button', { name: 'Stop vehicle', exact: true }).click();
  await expect.poll(() => peer.publications().length).toBe(3);
  expect(peer.publications()[2]).toMatchObject({ topic: '/mred1/mission_status', msg: { data: 0 }, latch: false });
  expect(peer.publications().every(({ topic }) => topic === '/myellow0/mission_status' || topic === '/mred1/mission_status')).toBe(true);
  expect(peer.messages.filter(({ op, service }) => op === 'call_service' && service !== '/rosapi/topics')).toHaveLength(0);
});

test('Stop is disabled offline and reconnecting does not replay an idle request', async ({ page }) => {
  const peer = await setup(page);
  await peer.stop.click();
  await expect.poll(() => peer.publications().length).toBe(1);
  const connections = peer.connections();
  peer.disconnect();
  await expect(peer.stop).toBeDisabled();
  await expect.poll(peer.connections, { timeout: 5000 }).toBeGreaterThan(connections);
  await expect(peer.stop).toBeEnabled();
  expect(peer.publications()).toHaveLength(1);
  expect(peer.messages.filter(({ op }) => op === 'advertise')).toHaveLength(1);
  await peer.stop.click();
  await expect.poll(() => peer.publications().length).toBe(2);
  expect(peer.messages.filter(({ op }) => op === 'advertise')).toHaveLength(2);
  expect(peer.publications()[1]).toMatchObject({ topic: '/myellow0/mission_status', msg: { data: 0 }, latch: false });
});

test('a failed Stop send reports an error and only an explicit click retries it', async ({ page }) => {
  const peer = await setup(page);
  await page.evaluate(() => {
    const send = WebSocket.prototype.send;
    let fail = true;
    WebSocket.prototype.send = function (data) {
      if (typeof data === 'string') {
        const message = JSON.parse(data);
        if (fail && message.op === 'publish' && message.topic.endsWith('/mission_status')) {
          fail = false;
          throw new Error('Test idle request send failure');
        }
      }
      send.call(this, data);
    };
  });
  await peer.stop.click();
  await expect(page.getByRole('alert')).toContainText('Test idle request send failure');
  expect(peer.publications()).toHaveLength(0);
  await peer.stop.click();
  await expect.poll(() => peer.publications().length).toBe(1);
  expect(peer.publications()[0]).toMatchObject({ topic: '/myellow0/mission_status', msg: { data: 0 } });
});
