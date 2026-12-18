import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installRosFixture } from './rosFixture';
import { testVehicles } from '../fixtures/vehicles';
import { toUtm } from '../../src/map/coordinates';
import { readMissionDocument } from '../../src/missions/missionFiles';

const panel = (page: Page) => page.getByRole('region', { name: 'Mission design tools' });
async function stored(page: Page) {
  const text = await page.evaluate(() => localStorage.getItem('polar-missions-v1'));
  return text ? readMissionDocument(text) : [];
}
async function openDesigner(page: Page) {
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await expect(panel(page)).toBeVisible();
}
test('mission tool precedes Measure and supports presets, parameters, multiple missions, and editable save/reload', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/');
  await expect(page.getByRole('group', { name: 'Map tools' }).getByRole('button').nth(0)).toHaveText('Logbook');
  await expect(page.getByRole('group', { name: 'Map tools' }).getByRole('button').nth(1)).toHaveText('Mission');
  await expect(page.getByRole('group', { name: 'Map tools' }).getByRole('button').nth(2)).toHaveText('CPF');
  await expect(page.getByRole('group', { name: 'Map tools' }).getByRole('button').nth(3)).toHaveText('Survey');
  await expect(page.getByRole('group', { name: 'Map tools' }).getByRole('button').nth(4)).toHaveText('Measure');
  await openDesigner(page);
  await expect(panel(page)).toContainText('5 segments');
  await expect(page.locator('.mission-handle')).toHaveCount(9);
  await panel(page).getByRole('button', { name: '+ legs', exact: true }).click();
  await expect(panel(page)).toContainText('7 segments');
  await panel(page).getByRole('button', { name: '− legs', exact: true }).click();
  await expect(panel(page)).toContainText('5 segments');
  await panel(page).getByLabel('Preset', { exact: true }).selectOption('racetrack');
  await expect(panel(page)).toContainText('13 segments');
  await panel(page).getByLabel('Preset', { exact: true }).selectOption('circle');
  await expect(panel(page)).toContainText('6 segments');
  await panel(page).getByRole('button', { name: 'Configure', exact: true }).click();
  await panel(page).getByLabel('Common speed (m/s)', { exact: true }).fill('0.8');
  await panel(page).getByLabel('Common speed (m/s)', { exact: true }).press('Enter');
  await expect.poll(async () => (await stored(page))[0].speed).toBe(0.8);
  await panel(page).getByLabel('Name', { exact: true }).fill('Circle survey');
  await panel(page).getByRole('button', { name: 'New preset', exact: true }).click();
  await expect(panel(page).getByLabel('Mission', { exact: true }).locator('option')).toHaveCount(2);
  const downloadPromise = page.waitForEvent('download');
  await panel(page).getByRole('button', { name: 'Save Polar', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('polar-missions.json');
  await page.reload();
  await openDesigner(page);
  const all = await stored(page);
  await panel(page).getByLabel('Mission', { exact: true }).selectOption(all[0].id);
  await expect(panel(page).getByLabel('Preset', { exact: true })).toHaveValue('circle');
  await expect(panel(page).getByLabel('Name', { exact: true })).toHaveValue('Circle survey');
  await page.screenshot({ path: '/tmp/polar-mission-designer.png' });
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.mission-path')).toHaveCount(2);
});

test('map handles move, resize, rotate, and edit connected mission points without moving the map', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/');
  await openDesigner(page);
  const before = (await stored(page))[0];
  const initialScale = await page.locator('.ol-scale-line-inner').innerText();
  const box = page.getByLabel(`Move ${before.name}`, { exact: true });
  const bounds = (await box.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down(); await page.mouse.move(bounds.x + bounds.width / 2 + 65, bounds.y + bounds.height / 2 + 30, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => (await stored(page))[0].origin[0]).toBeGreaterThan(before.origin[0]);
  const moved = (await stored(page))[0];
  const anchoredBefore = (await page.getByTestId('mission-resize-0').boundingBox())!;
  const resize = (await page.getByTestId('mission-resize-7').boundingBox())!;
  await page.mouse.move(resize.x + 5, resize.y + 5); await page.mouse.down(); await page.mouse.move(resize.x + 40, resize.y + 45, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => (await stored(page))[0].width).toBeGreaterThan(moved.width);
  const anchoredAfter = (await page.getByTestId('mission-resize-0').boundingBox())!;
  expect(anchoredAfter.x).toBeCloseTo(anchoredBefore.x, 0); expect(anchoredAfter.y).toBeCloseTo(anchoredBefore.y, 0);
  const rotate = (await page.getByTestId('mission-rotate').boundingBox())!;
  await page.mouse.move(rotate.x + 6, rotate.y + 6); await page.mouse.down(); await page.mouse.move(rotate.x + 70, rotate.y + 40, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => Math.abs((await stored(page))[0].rotation)).toBeGreaterThan(5);
  await panel(page).getByRole('button', { name: 'Edit points', exact: true }).click();
  const point = page.getByTestId('mission-point-0-end');
  const pointBox = (await point.boundingBox())!;
  const old = (await stored(page))[0].segments[0].end;
  await page.mouse.move(pointBox.x + 3, pointBox.y + 3); await page.mouse.down(); await page.mouse.move(pointBox.x + 25, pointBox.y + 20, { steps: 5 }); await page.mouse.up();
  await expect.poll(async () => (await stored(page))[0].preset).toBe('custom');
  await expect(page.locator('.ol-scale-line-inner')).toHaveText(initialScale);
  const edited = (await stored(page))[0];
  expect(edited.segments[0].end).not.toEqual(old);
  expect(edited.segments[0].end).toEqual(edited.segments[1].start);
  await expect(panel(page).getByRole('button', { name: 'Edit points', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('section drawing commits connected legs and arcs, and finishing discards the live preview', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/');
  await openDesigner(page);
  await panel(page).getByRole('button', { name: 'Draw path', exact: true }).click();
  await page.locator('.map').click({ position: { x: 600, y: 250 } });
  await page.locator('.map').click({ position: { x: 800, y: 250 } });
  await expect(panel(page)).toContainText('1 segments');
  await page.keyboard.down('Shift');
  await page.mouse.move(700, 66 + 160);
  await expect(page.locator('.mission-preview')).toHaveCount(1);
  await page.locator('.map').click({ position: { x: 700, y: 160 }, modifiers: ['Shift'] });
  await page.keyboard.up('Shift');
  await page.locator('.map').click({ position: { x: 900, y: 380 } });
  await page.locator('.map').click({ button: 'right', position: { x: 900, y: 380 } });
  await expect(panel(page).getByRole('button', { name: 'Finish drawing', exact: true })).toHaveCount(0);
  const mission = (await stored(page))[1];
  expect(mission.segments).toHaveLength(2);
  expect(mission.segments[0].kind).toBe('arc');
  expect(mission.segments[0].end).toEqual(mission.segments[1].start);
  await expect(page.getByRole('menu')).toHaveCount(0);
  await expect(page.locator('.mission-preview')).toHaveCount(0);
});

test('legacy mission import/export validates records and keeps existing missions on an invalid import', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/'); await openDesigner(page);
  const text = '3\n480000 4280000 29S\nLINE 0 0 100 0 0.5 -1\nARC 100 0 100 25 100 50 0.5 1 25 -1\nLINE 100 50 0 50 0.5 -1\n';
  await panel(page).getByLabel('Import mission', { exact: true }).setInputFiles({ name: 'survey.txt', mimeType: 'text/plain', buffer: Buffer.from(text) });
  await expect(panel(page).getByLabel('Name', { exact: true })).toHaveValue('survey');
  await expect(panel(page)).toContainText('3 segments');
  const downloadPromise = page.waitForEvent('download');
  await panel(page).getByRole('button', { name: 'Export mission text', exact: true }).click();
  expect((await downloadPromise).suggestedFilename()).toBe('survey.txt');
  await panel(page).getByLabel('Import mission', { exact: true }).setInputFiles({ name: 'invalid.txt', mimeType: 'text/plain', buffer: Buffer.from('3\n480000 4280000 29S\nDEPTH 10 20 -1') });
  await expect(panel(page).getByRole('status')).toContainText('Unsupported or malformed DEPTH');
  expect(await stored(page)).toHaveLength(2);
});

test('mission upload targets the chosen vehicle once and is not replayed on reconnect', async ({ page }) => {
  let server: import('@playwright/test').WebSocketRoute;
  const published: { topic: string; msg: { data: string } }[] = [];
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const m = JSON.parse(raw.toString());
      if (m.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: m.id, result: true, values: { topics: ['/myellow0/nav/filter/state'], types: ['farol2_interfaces/msg/NavigationState'] } }));
      if (m.op === 'subscribe') socket.send(JSON.stringify({ op: 'publish', topic: m.topic, msg: testVehicles[0].navigation }));
      if (m.op === 'publish') published.push(m);
    });
  });
  await page.goto('/'); await openDesigner(page);
  await panel(page).getByLabel('Target vehicle', { exact: true }).selectOption('myellow0');
  await panel(page).getByRole('button', { name: 'Upload & start', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Vehicle execution is unconfirmed' })).toBeVisible();
  expect(published).toHaveLength(1);
  expect(published[0].topic).toBe('/myellow0/addons/Mission_String');
  expect(published[0].msg.data).toContain('\n3\n');
  expect(published[0].msg.data).toContain('LINE'); expect(published[0].msg.data).toContain('ARC');
  await expect(page.locator('.command-notice')).toHaveCount(0, { timeout: 6500 });
  await server!.close({ code: 1011 });
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('disconnected');
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toContainText('ROS connected', { timeout: 6000 });
  expect(published).toHaveLength(1);
});

test('designer keeps middle pan and wheel zoom over mission shapes, and supports keyboard edits and a movable window', async ({ page }) => {
  await installRosFixture(page, []); await page.goto('/'); await openDesigner(page);
  const initial = (await stored(page))[0];
  await page.getByRole('region', { name: /^Interactive map/ }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await stored(page))[0].origin[0]).toBeGreaterThan(initial.origin[0]);
  await page.keyboard.press('Shift+ArrowRight');
  await expect.poll(async () => (await stored(page))[0].rotation).toBeCloseTo(0.1);
  const missionBeforePan = (await stored(page))[0];
  const box = page.getByLabel(`Move ${initial.name}`, { exact: true });
  const shape = (await box.boundingBox())!;
  await page.mouse.move(shape.x + shape.width / 2, shape.y + shape.height / 2);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(shape.x + shape.width / 2 + 100, shape.y + shape.height / 2 + 40, { steps: 10 });
  await page.mouse.up({ button: 'middle' });
  await expect.poll(async () => (await box.boundingBox())!.x).toBeGreaterThan(shape.x + 80);
  expect((await stored(page))[0]).toEqual(missionBeforePan);
  const scale = await page.locator('.ol-scale-line-inner').innerText();
  const moved = (await box.boundingBox())!;
  await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2);
  await page.mouse.wheel(0, -400);
  await expect(page.locator('.ol-scale-line-inner')).not.toHaveText(scale);
  const header = panel(page).getByRole('button', { name: '⠿ Design Tools', exact: true });
  const headerBox = (await header.boundingBox())!;
  const oldPanel = (await panel(page).boundingBox())!;
  await page.mouse.move(headerBox.x + 40, headerBox.y + 10); await page.mouse.down();
  await page.mouse.move(headerBox.x + 140, headerBox.y + 45, { steps: 5 }); await page.mouse.up();
  expect((await panel(page).boundingBox())!.x).toBeGreaterThan(oldPanel.x + 80);
  await page.getByRole('region', { name: /^Interactive map/ }).focus();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(page.locator('.mission-path')).toHaveCount(1);
});

test('designer stays reachable on small screens and JSON import restores preset recipes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await installRosFixture(page, []); await page.goto('/'); await openDesigner(page);
  await panel(page).getByLabel('Preset', { exact: true }).selectOption('star');
  const mission = (await stored(page))[0];
  const documentText = JSON.stringify({ format: 'polar-missions', version: 1, missions: [mission] });
  await panel(page).getByLabel('Import mission', { exact: true }).setInputFiles({ name: 'saved.json', mimeType: 'application/json', buffer: Buffer.from(documentText) });
  await expect(panel(page).getByLabel('Preset', { exact: true })).toHaveValue('star');
  await expect.poll(async () => (await stored(page)).length).toBe(2);
  const restored = await stored(page);
  expect(restored).toHaveLength(2); expect(restored[0].id).not.toBe(restored[1].id);
  expect(restored[0].segments).toEqual(restored[1].segments);
  const bounds = (await panel(page).boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  expect(bounds.y).toBeGreaterThanOrEqual(0); expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-mission-mobile.png' });
});


test('unselected missions fade and vehicle trails render above editable mission paths', async ({ page }) => {
  const navigation = structuredClone(testVehicles[0].navigation!);
  navigation.global_position = { longitude: -9.145, latitude: 38.7 };
  const start = toUtm(-9.145, 38.7)!, end = toUtm(-9.135, 38.7)!;
  navigation.utm_position = { easting: start.eastingM, northing: start.northingM, utm_zone: start.zone, northp: true };
  const mission = { id: 'first', name: 'Survey one', vehicleId: '', zone: 29, north: true, origin: [start.eastingM, start.northingM], preset: 'custom',
    width: 2000, height: 200, rotation: 0, count: 3, speed: 0.3, formation: [],
    segments: [{ kind: 'line', start: [0, 0], end: [end.eastingM - start.eastingM, end.northingM - start.northingM], speed: 0.3, vehicle: -1 }] };
  await page.addInitScript((missions) => localStorage.setItem('polar-missions-v1', JSON.stringify({ format: 'polar-missions', version: 1, missions })),
    [mission, { ...mission, id: 'second', name: 'Survey two', origin: [start.eastingM, start.northingM + 100] }]);
  let server: import('@playwright/test').WebSocketRoute;
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const m = JSON.parse(raw.toString());
      if (m.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: m.id, result: true,
        values: { topics: ['/mred1/nav/filter/state'], types: ['farol2_interfaces/msg/NavigationState'] } }));
      if (m.op === 'subscribe') socket.send(JSON.stringify({ op: 'publish', topic: m.topic, msg: navigation }));
    });
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: 'Select mred1 on map' })).toBeVisible();
  const first = page.locator('.mission-drawing[data-mission-id="first"]');
  const second = page.locator('.mission-drawing[data-mission-id="second"]');
  await expect(first).toHaveCSS('opacity', '0.35');
  await expect(second).toHaveCSS('opacity', '0.35');
  await openDesigner(page);
  await expect(first).toHaveCSS('opacity', '1');
  await expect(second).toHaveCSS('opacity', '0.35');
  await panel(page).getByLabel('Mission', { exact: true }).selectOption('second');
  await expect(first).toHaveCSS('opacity', '0.35');
  await expect(second).toHaveCSS('opacity', '1');
  await panel(page).getByLabel('Mission', { exact: true }).selectOption('first');
  await page.waitForTimeout(550);
  navigation.global_position.longitude = -9.135;
  navigation.utm_position.easting = end.eastingM; navigation.utm_position.northing = end.northingM;
  navigation.header.stamp.sec++;
  server!.send(JSON.stringify({ op: 'publish', topic: '/mred1/nav/filter/state', msg: navigation }));
  const canvas = page.locator('.vehicle-trail-mred1 canvas');
  await expect(canvas).toBeVisible();
  await expect.poll(() => canvas.evaluate((node) => {
    const canvas = node as HTMLCanvasElement;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    return pixels.some((value, index) => index % 4 === 3 && value > 0);
  })).toBe(true);
  const layers = await page.evaluate(() => {
    const mission = document.querySelector('.mission-render-layer')!;
    const trail = document.querySelector('.vehicle-trail-mred1')!;
    const children = Array.from(mission.parentElement!.children);
    return { sameParent: mission.parentElement === trail.parentElement, missionIndex: children.indexOf(mission), trailIndex: children.indexOf(trail),
      missionZ: getComputedStyle(mission).zIndex, trailZ: getComputedStyle(trail).zIndex, trailPointerEvents: getComputedStyle(trail).pointerEvents };
  });
  expect(layers.sameParent).toBe(true);
  expect(layers.trailIndex).toBeGreaterThan(layers.missionIndex);
  expect(layers.missionZ).toBe(layers.trailZ);
  expect(layers.trailPointerEvents).toBe('none');
  // Zoom in so the crossing is clear of the vehicle marker's hit area.
  await panel(page).getByRole('button', { name: 'Close mission designer', exact: true }).click();
  await page.getByRole('region', { name: /^Interactive map/ }).focus();
  for (let i = 0; i < 3; i++) { await page.keyboard.press('+'); await page.waitForTimeout(250); }
  await openDesigner(page);
  // A trail crossing must not intercept handles or the mission's drag surface.
  expect(await first.locator('.mission-path').evaluate((node) => {
    const path = node as SVGPathElement;
    const p = path.getPointAtLength(path.getTotalLength() / 2);
    const screen = new DOMPoint(p.x, p.y).matrixTransform(path.getScreenCTM()!);
    return document.elementFromPoint(screen.x, screen.y)?.classList.contains('mission-box');
  })).toBe(true);
  await page.screenshot({ path: '/tmp/polar-mission-trail-order.png' });
  await panel(page).getByRole('button', { name: 'Close mission designer', exact: true }).click();
  await expect(first).toHaveCSS('opacity', '0.35');
  await expect(second).toHaveCSS('opacity', '0.35');
});
