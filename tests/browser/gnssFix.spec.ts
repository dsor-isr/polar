import { expect, test } from '@playwright/test';
import type { WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

test('the telemetry overview follows the GNSS fix quality', async ({ page }) => {
  let server: WebSocketRoute;
  const { gnss_fix_quality: _omitted, ...older } = testVehicles[0].navigation!;
  const topic = '/boat0/nav/filter/state';
  const publish = (msg: unknown) => server.send(JSON.stringify({ op: 'publish', topic, msg }));
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true,
        values: { topics: [topic], types: ['farol2_interfaces/msg/NavigationState'] } }));
      if (request.op === 'subscribe') publish({ ...older, gnss_fix_quality: 4 });
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Select boat0 on map' }).click();
  const overview = page.getByRole('region', { name: 'Telemetry for boat0', exact: true }).getByRole('region', { name: 'Overview', exact: true });
  const fix = overview.locator('dl > div').filter({ has: page.getByText('GNSS fix', { exact: true }) }).locator('dd');
  await expect(fix).toHaveText('RTK fixed');
  await expect(fix).toBeInViewport();
  for (const [quality, name] of [[5, 'RTK float'], [-1, 'No fix'], [-2, 'No GNSS data']] as const) {
    publish({ ...older, gnss_fix_quality: quality });
    await expect(fix).toHaveText(name);
  }
  // A vehicle with an older farol2 stays usable.
  publish({ ...older, attitude: { ...older.attitude, yaw: 123 } });
  await expect(fix).toHaveText('-');
  await expect(overview).toContainText('123.0°');
});
