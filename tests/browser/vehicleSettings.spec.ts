import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';
import { toUtm } from '../../src/map/coordinates';

async function setup(page: Page) {
  let server: WebSocketRoute;
  let connections = 0;
  const navigation = structuredClone(testVehicles[0].navigation!);
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket; connections++;
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.service === '/rosapi/topics') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true,
        values: { topics: ['/myellow0/nav/filter/state', '/mred1/nav/filter/state'], types: ['farol2_interfaces/msg/NavigationState', 'farol2_interfaces/msg/NavigationState'] } }));
      else if (request.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { success: true, message: 'Waypoint accepted' } }));
      if (request.op === 'subscribe') socket.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: request.topic.startsWith('/myellow0/') ? navigation : testVehicles[1].navigation }));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Select myellow0 on map' })).toBeVisible();
  return { server: () => server!, navigation, connections: () => connections };
}
async function trailHasColor(page: Page, color: number[]) {
  return page.locator('.vehicle-trail-myellow0 canvas').evaluate((element, rgb) => {
    const canvas = element as HTMLCanvasElement;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    for (let i = 0; i < data.length; i += 4) if (data[i] === rgb[0] && data[i + 1] === rgb[1] && data[i + 2] === rgb[2] && data[i + 3] > 0) return true;
    return false;
  }, color);
}

test('vehicle settings apply one saved color to its marker, trail, waypoint, and indicators without reconnecting', async ({ page }) => {
  const peer = await setup(page);
  const marker = page.getByRole('button', { name: 'Select myellow0 on map' });
  const other = page.getByRole('button', { name: 'Select mred1 on map' });
  const originalColor = await marker.evaluate((element) => getComputedStyle(element).color);
  const otherColor = await other.evaluate((element) => getComputedStyle(element).color);
  await page.waitForTimeout(550);
  peer.navigation.global_position.longitude = -9.14;
  const utm = toUtm(-9.14, peer.navigation.global_position.latitude)!;
  peer.navigation.utm_position = { easting: utm.eastingM, northing: utm.northingM, utm_zone: utm.zone, northp: true };
  peer.navigation.header.stamp.sec++;
  peer.server().send(JSON.stringify({ op: 'publish', topic: '/myellow0/nav/filter/state', msg: peer.navigation }));
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const list = page.getByRole('complementary', { name: 'Workspace sidebar' });
  const vehicleRow = list.getByRole('button', { name: /^myellow0\b/ }).locator('..');
  await list.getByRole('button', { name: /^myellow0\b/ }).click();
  await page.waitForTimeout(350);
  await page.locator('.map').click({ button: 'right', position: { x: 600, y: 300 } });
  await page.getByRole('menuitem', { name: 'Go here', exact: true }).click();
  const waypoint = page.getByRole('img', { name: 'Waypoint for myellow0', exact: true });
  await expect(waypoint).toBeVisible();

  const connectionsBeforeSettings = peer.connections();
  const gear = list.getByRole('button', { name: 'Vehicle settings for myellow0', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Vehicle settings', exact: true });
  await gear.click();
  await expect(dialog).toContainText('myellow0');
  await dialog.getByLabel('Color', { exact: true }).fill('#1234ab');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(marker).toHaveCSS('color', originalColor);
  await expect(gear).toBeFocused();
  await gear.click();
  await dialog.getByLabel('Color', { exact: true }).fill('#1234ab');
  await page.screenshot({ path: '/tmp/polar-vehicle-settings.png' });
  await dialog.getByRole('button', { name: 'Save vehicle settings', exact: true }).click();
  await expect(marker).toHaveCSS('color', 'rgb(18, 52, 171)');
  await expect(waypoint).toHaveCSS('color', 'rgb(18, 52, 171)');
  await expect(vehicleRow.locator('.vehicle-color')).toHaveCSS('background-color', 'rgb(18, 52, 171)');
  await expect(page.getByRole('region', { name: 'Telemetry for myellow0', exact: true }).locator('.vehicle-color')).toHaveCSS('background-color', 'rgb(18, 52, 171)');
  await expect.poll(() => trailHasColor(page, [18, 52, 171])).toBe(true);
  await expect(other).toHaveCSS('color', otherColor);
  expect(peer.connections()).toBe(connectionsBeforeSettings);

  await page.reload();
  await expect(marker).toHaveCSS('color', 'rgb(18, 52, 171)');
  await expect(other).toHaveCSS('color', otherColor);
  await expect.poll(() => trailHasColor(page, [18, 52, 171])).toBe(true);
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await gear.click();
  await expect(dialog.getByLabel('Color', { exact: true })).toHaveValue('#1234ab');
  await dialog.getByLabel('Color', { exact: true }).fill('#abcdef');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(marker).toHaveCSS('color', 'rgb(18, 52, 171)');
  await gear.click();
  await dialog.getByRole('button', { name: 'Use default color', exact: true }).click();
  await dialog.getByRole('button', { name: 'Save vehicle settings', exact: true }).click();
  await expect(marker).toHaveCSS('color', originalColor);
});

test('invalid saved colors fall back individually and storage failure keeps session settings usable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    localStorage.setItem('polar-vehicle-settings-v1', JSON.stringify({ myellow0: { color: 'invalid' }, mred1: { color: '#45aa67' } }));
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'polar-vehicle-settings-v1') throw new Error('Storage unavailable for test');
      return write.call(this, key, value);
    };
  });
  await setup(page);
  await expect(page.getByRole('button', { name: 'Select mred1 on map' })).toHaveCSS('color', 'rgb(69, 170, 103)');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('button', { name: 'Vehicle settings for myellow0', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Vehicle settings', exact: true });
  await expect(dialog.getByLabel('Color', { exact: true })).toHaveValue('#f1c979');
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await dialog.getByLabel('Color', { exact: true }).fill('#abcdef');
  await dialog.getByRole('button', { name: 'Save vehicle settings', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Select myellow0 on map' })).toHaveCSS('color', 'rgb(171, 205, 239)');
  await expect(page.getByRole('alert')).toContainText('Vehicle settings apply for this session');
  await expect(page.getByRole('button', { name: 'Select mred1 on map' })).toHaveCSS('color', 'rgb(69, 170, 103)');
});
