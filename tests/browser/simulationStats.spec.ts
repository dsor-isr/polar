import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';

const topic = '/simulation/stats';
const type = 'diagnostic_msgs/msg/DiagnosticArray';
function stats(realTimeFactor: string, physicsHz: string, renderFps: string) {
  return { status: [{ name: 'farol_isaac/performance', level: 0, hardware_id: 'simulation', message: 'Measured simulation performance', values: [
    { key: 'real_time_factor', value: realTimeFactor }, { key: 'physics_hz', value: physicsHz }, { key: 'render_fps', value: renderFps },
  ] }] };
}

async function setup(page: Page, initialAvailable = true) {
  let server: WebSocketRoute;
  let available = initialAvailable;
  let connections = 0;
  const operations: Record<string, unknown>[] = [];
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    connections++;
    socket.onMessage((raw) => {
      const request: Record<string, unknown> = JSON.parse(raw.toString());
      operations.push(request);
      if (request.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { topics: available ? [topic] : [], types: available ? [type] : [] } }));
    });
  });
  await page.goto('/');
  return { operations, readout: page.getByRole('group', { name: 'Simulation performance', exact: true }),
    available: (value: boolean) => { available = value; }, connections: () => connections,
    subscribed: () => operations.filter(({ op, topic: name }) => op === 'subscribe' && name === topic).length,
    publish: (message: unknown) => server.send(JSON.stringify({ op: 'publish', topic, msg: message })),
    disconnect: () => server.close({ code: 1011, reason: 'Stats reconnect check' }),
  };
}

test('simulation rates appear quietly in the footer and fit on desktop and phone without vehicles', async ({ page }) => {
  const peer = await setup(page);
  await expect.poll(peer.subscribed).toBe(1);
  await expect(peer.readout).toHaveCount(0);
  peer.publish(stats('0.97', '59.9', '19.7'));
  await expect(peer.readout).toContainText('0.97×');
  await expect(peer.readout).toContainText('59.9 Hz');
  await expect(peer.readout).toContainText('19.7 FPS');
  await expect(page.getByRole('button', { name: /Select .* on map/ })).toHaveCount(0);
  await page.locator('footer').screenshot({ path: '/tmp/polar-simulation-stats-desktop.png' });
  peer.publish(stats('1.01', '60', '0'));
  await expect(peer.readout).toContainText('1.01×');
  await expect(peer.readout).toContainText('0.0 FPS');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(peer.readout).toBeInViewport();
  const bounds = (await peer.readout.boundingBox())!;
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('footer').screenshot({ path: '/tmp/polar-simulation-stats-mobile.png' });
  expect(peer.operations.every(({ op }) => ['subscribe', 'call_service'].includes(String(op)))).toBe(true);
});

test('stats discovery, expiry, validation, removal, and reconnect never retain old rates as current', async ({ page }) => {
  const peer = await setup(page, false);
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('ROS connected');
  await expect(peer.readout).toHaveCount(0);
  peer.available(true);
  await expect.poll(peer.subscribed, { timeout: 5000 }).toBe(1);
  peer.publish(stats('0.5', '30', '10'));
  await expect(peer.readout).toContainText('0.50×');
  peer.publish(stats('NaN', '30', '10'));
  await expect(page.getByRole('alert')).toContainText('Ignored invalid simulation performance data.');
  await expect(peer.readout).toContainText('0.50×');
  await expect(peer.readout.getByText('—', { exact: true })).toHaveCount(3, { timeout: 8000 });
  peer.publish(stats('0', '0', '0'));
  await expect(peer.readout).toContainText('0.00×');
  peer.available(false);
  await expect(peer.readout).toHaveCount(0, { timeout: 5000 });
  expect(peer.operations.some(({ op, topic: name }) => op === 'unsubscribe' && name === topic)).toBe(true);
  peer.publish(stats('2', '120', '40'));
  await expect(peer.readout).toHaveCount(0);
  peer.available(true);
  await expect.poll(peer.subscribed, { timeout: 5000 }).toBe(2);
  peer.publish(stats('0.8', '48', '16'));
  await expect(peer.readout).toContainText('0.80×');
  const connections = peer.connections();
  peer.disconnect();
  await expect(peer.readout).toHaveCount(0);
  await expect.poll(peer.connections, { timeout: 5000 }).toBeGreaterThan(connections);
  await expect.poll(peer.subscribed).toBe(3);
  await expect(peer.readout).toHaveCount(0);
  peer.publish(stats('1', '60', '20'));
  await expect(peer.readout).toContainText('1.00×');
});
