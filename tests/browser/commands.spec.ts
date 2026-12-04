import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';
import { toUtm } from '../../src/map/coordinates';

type Request = { op: string; id: string; service: string; args: Record<string, number>; type: string };
async function setup(page: Page, respond: (socket: WebSocketRoute, request: Request) => void) {
  const calls: Request[] = [];
  let server: WebSocketRoute;
  let connections = 0;
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    connections++;
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.op === 'call_service' && request.service === '/rosapi/topics') {
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
          topics: ['/myellow0/nav/filter/state', '/mred1/nav/filter/state'],
          types: ['farol2_interfaces/msg/NavigationState', 'farol2_interfaces/msg/NavigationState'],
        } }));
      } else if (request.op === 'subscribe') {
        socket.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: testVehicles[0].navigation }));
      } else if (request.op === 'call_service') { calls.push(request); respond(socket, request); }
    });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Select myellow0 on map' })).toBeVisible();
  return { calls, server: () => server!, connections: () => connections };
}
async function select(page: Page, name = 'myellow0') {
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('complementary', { name: 'Workspace sidebar' }).getByRole('button', { name: new RegExp(`${name} Live`) }).click();
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await page.waitForTimeout(350); // Camera animation from selecting in the list.
}
async function openMenu(page: Page, x = 650, y = 380) {
  await page.locator('.map').click({ button: 'right', position: { x, y } });
  return page.getByRole('menu');
}

test('right-click commands address only the selected vehicle and use the clicked UTM target', async ({ page }) => {
  const peer = await setup(page, (socket, request) => socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { success: true, message: 'New waypoint reference' } })));
  await openMenu(page);
  await expect(page.getByRole('menu')).toHaveCount(0);
  expect(peer.calls).toHaveLength(0);
  await select(page, 'mred1');
  const menu = await openMenu(page);
  await expect(menu).toHaveAccessibleName('Commands for mred1');
  await expect(menu.getByRole('menuitem', { name: 'Point', exact: true })).toBeDisabled();
  await expect(menu.getByRole('menuitem', { name: 'Course line', exact: true })).toBeDisabled();
  expect(peer.calls).toHaveLength(0);
  // Read the independently displayed coordinates at the original map click.
  const coordinates = (await page.getByTestId('latlon').innerText()).match(/([\d.]+)° ([NS])\s*\/\s*([\d.]+)° ([EW])/)!;
  const latitude = Number(coordinates[1]) * (coordinates[2] === 'S' ? -1 : 1);
  const longitude = Number(coordinates[3]) * (coordinates[4] === 'W' ? -1 : 1);
  const expected = toUtm(longitude, latitude)!;
  await page.screenshot({ path: '/tmp/polar-waypoint-menu.png' });
  await menu.getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'mred1: waypoint accepted.' })).toBeVisible();
  expect(peer.calls).toHaveLength(1);
  expect(peer.calls[0].service).toBe('/mred1/waypoint/send_wp_standard');
  expect(peer.calls[0].type).toBe('farol2_waypoint/srv/SendWpType1');
  expect(peer.calls[0].args.yaw).toBe(0);
  expect(Math.abs(peer.calls[0].args.x - expected.northingM)).toBeLessThan(2);
  expect(Math.abs(peer.calls[0].args.y - expected.eastingM)).toBeLessThan(2);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await openMenu(page);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('menu')).toHaveCount(0);
  await openMenu(page);
  await page.locator('.map').click({ position: { x: 400, y: 200 } });
  await expect(page.getByRole('menu')).toHaveCount(0);
  await openMenu(page);
  await expect(page.getByRole('menu')).toHaveCount(0); // Empty left click cleared selection.
  expect(peer.calls).toHaveLength(1);
  await expect(page.locator('.command-notice')).toHaveCount(0, { timeout: 6500 });
});

test('service rejection is shown and stale navigation cannot send waypoints', async ({ page }) => {
  const peer = await setup(page, (socket, request) => socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { success: false, message: 'Controller not ready' } })));
  await select(page);
  await (await openMenu(page)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Controller not ready');
  await expect(page.getByRole('button', { name: 'Select myellow0 on map' })).toContainText('Stale', { timeout: 8000 });
  const menu = await openMenu(page);
  await expect(menu.getByRole('menuitem', { name: 'Go here', exact: true })).toBeDisabled();
  expect(peer.calls).toHaveLength(1);
});

test('pending commands time out without automatic replay or duplicate sends', async ({ page }) => {
  const peer = await setup(page, () => {});
  await select(page);
  await (await openMenu(page)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'sending waypoint' })).toBeVisible();
  await expect((await openMenu(page)).getByRole('menuitem', { name: 'Go here', exact: true })).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('may have executed', { timeout: 7000 });
  expect(peer.calls).toHaveLength(1);
});

test('disconnect rejects a pending command and reconnect does not resend it', async ({ page }) => {
  const peer = await setup(page, () => {});
  await select(page);
  await (await openMenu(page)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect.poll(() => peer.calls.length).toBe(1);
  await peer.server().close({ code: 1011, reason: 'Test interruption' });
  await expect(page.getByRole('alert')).toContainText('may have executed');
  await expect.poll(peer.connections, { timeout: 6000 }).toBe(2);
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('ROS connected');
  expect(peer.calls).toHaveLength(1);
});

test('accepted waypoints show independent vehicle-colored crosses and rejected requests keep the previous target', async ({ page }) => {
  let accepted = true;
  const peer = await setup(page, (socket, request) => socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true,
    values: { success: accepted, message: accepted ? 'Waypoint accepted' : 'Waypoint rejected' } })));
  const first = page.getByRole('img', { name: 'Waypoint for myellow0', exact: true });
  const second = page.getByRole('img', { name: 'Waypoint for mred1', exact: true });
  await select(page);
  await expect(first).toHaveCount(0);
  await (await openMenu(page, 600, 300)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect(first).toBeVisible();
  await expect(first).toHaveText('');
  const mapBounds = (await page.locator('.map').boundingBox())!;
  const original = (await first.boundingBox())!;
  expect(Math.abs(original.x + original.width / 2 - (mapBounds.x + 600))).toBeLessThan(1);
  expect(Math.abs(original.y + original.height / 2 - (mapBounds.y + 300))).toBeLessThan(1);
  const firstColor = await page.getByRole('button', { name: 'Select myellow0 on map' }).evaluate((element) => getComputedStyle(element).color);
  await expect(first).toHaveCSS('color', firstColor);

  accepted = false;
  await (await openMenu(page, 450, 200)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Waypoint rejected');
  expect(await first.boundingBox()).toEqual(original);
  accepted = true;
  await (await openMenu(page, 500, 250)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect.poll(async () => (await first.boundingBox())!.x).toBeCloseTo(mapBounds.x + 500 - 15, 0);
  await expect(first).toHaveCount(1);
  const replaced = (await first.boundingBox())!;

  peer.server().send(JSON.stringify({ op: 'publish', topic: '/mred1/nav/filter/state', msg: testVehicles[0].navigation }));
  await select(page, 'mred1');
  await (await openMenu(page, 800, 350)).getByRole('menuitem', { name: 'Go here', exact: true }).click();
  await expect(second).toBeVisible();
  await expect(first).toBeVisible();
  expect(await first.boundingBox()).toEqual(replaced);
  const secondColor = await page.getByRole('button', { name: 'Select mred1 on map' }).evaluate((element) => getComputedStyle(element).color);
  await expect(second).toHaveCSS('color', secondColor);
  expect(secondColor).not.toBe(firstColor);
  await page.screenshot({ path: '/tmp/polar-waypoint-crosses.png' });

  // Markers stay on geographic targets when the map is moved and selection is cleared.
  await page.locator('.map').click({ position: { x: 400, y: 100 } });
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
  await page.mouse.move(mapBounds.x + 400, mapBounds.y + 200);
  await page.mouse.down();
  await page.mouse.move(mapBounds.x + 500, mapBounds.y + 240, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => (await first.boundingBox())!.x).toBeGreaterThan(replaced.x + 80);
  await peer.server().close({ code: 1011, reason: 'Test reconnect' });
  await expect.poll(peer.connections, { timeout: 6000 }).toBe(2);
  await expect(first).toBeVisible();
  await expect(second).toBeVisible();
});
