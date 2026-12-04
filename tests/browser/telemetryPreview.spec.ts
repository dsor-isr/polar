import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

async function openTelemetry(page: Page) {
  const commands: string[] = [];
  const vehicle = testVehicles[1];
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.op === 'call_service' && request.service === '/rosapi/topics') {
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
          topics: [`/${vehicle.id}/nav/filter/state`], types: ['farol2_interfaces/msg/NavigationState'],
        } }));
      } else if (request.op === 'subscribe') {
        socket.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: vehicle.navigation }));
      } else if (request.op === 'publish' || request.op === 'call_service') commands.push(raw.toString());
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: `Select ${vehicle.name} on map` }).click();
  return { telemetry: page.getByRole('region', { name: `Telemetry for ${vehicle.name}`, exact: true }), commands };
}

test('telemetry toolbar previews actions without vehicle commands and opens existing settings', async ({ page }) => {
  const { telemetry, commands } = await openTelemetry(page);
  await expect(telemetry.getByText('VEHICLE TELEMETRY', { exact: true })).toHaveCount(0);
  await expect(telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  await telemetry.getByRole('button', { name: 'Pause vehicle', exact: true }).click();
  await expect(telemetry.getByRole('status')).toHaveText(/Pause.*No command sent/);
  await telemetry.getByRole('button', { name: 'Dismiss control preview' }).click();
  await telemetry.getByRole('button', { name: 'Vehicle camera', exact: true }).click();
  await expect(telemetry.getByRole('region', { name: 'Vehicle camera preview' })).toContainText('Camera availability is not connected yet.');
  await telemetry.getByRole('button', { name: 'Vehicle camera', exact: true }).click();
  await expect(telemetry.getByRole('region', { name: 'Vehicle camera preview' })).toHaveCount(0);
  const settings = telemetry.getByRole('button', { name: 'Vehicle settings for medusa02', exact: true });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: 'Vehicle settings', exact: true });
  await expect(dialog).toContainText('medusa02');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(settings).toBeFocused();
  expect(commands).toEqual([]);
  await telemetry.screenshot({ path: '/tmp/polar-telemetry-compact-preview.png' });
});

test('expanded telemetry shows chart examples and restores the compact layout', async ({ page }) => {
  const { telemetry, commands } = await openTelemetry(page);
  await telemetry.getByRole('button', { name: 'Move vehicle telemetry' }).focus();
  await page.keyboard.press('ArrowLeft');
  const before = (await telemetry.boundingBox())!;
  const saved = await page.evaluate(() => localStorage.getItem('polar.telemetry-window.v2:medusa02'));
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  const charts = telemetry.getByRole('region', { name: 'Inner-loop chart design preview' });
  await expect(charts).toBeVisible();
  await expect(charts.getByRole('img')).toHaveCount(6);
  await expect(charts).toContainText('Example traces · not live vehicle data');
  expect((await telemetry.boundingBox())!.width).toBeGreaterThan(before.width);
  expect(await page.evaluate(() => localStorage.getItem('polar.telemetry-window.v2:medusa02'))).toBe(saved);
  await telemetry.screenshot({ path: '/tmp/polar-telemetry-expanded-preview.png' });
  await telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' }).click();
  await expect(charts).toHaveCount(0);
  await expect.poll(async () => telemetry.boundingBox()).toEqual(before);
  expect(commands).toEqual([]);
});

test('compact toolbar and expanded charts remain reachable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { telemetry } = await openTelemetry(page);
  for (const button of ['Pause vehicle', 'Stop vehicle', 'Dive vehicle', 'Vehicle camera', 'Vehicle settings for medusa02', 'Expand vehicle telemetry', 'Close vehicle telemetry']) {
    await expect(telemetry.getByRole('button', { name: button, exact: true })).toBeInViewport();
  }
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  await telemetry.getByRole('region', { name: 'Yaw rate · r chart preview', exact: true }).scrollIntoViewIfNeeded();
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-telemetry-mobile-preview.png' });
  await telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' }).click();
  await expect(telemetry.getByRole('button', { name: 'Stop vehicle', exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(telemetry.getByRole('button', { name: 'Dive vehicle', exact: true })).toBeInViewport();
  await expect(telemetry.getByRole('button', { name: 'Close vehicle telemetry', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
