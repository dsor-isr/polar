import { expect, test } from '@playwright/test';
import { installRosFixture } from './rosFixture';
import { testVehicles } from '../fixtures/vehicles';

const osmTiles = 'https://tile.openstreetmap.org/**';
const satelliteTiles = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/**';
const tile = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#e4e0cf"/></svg>';

test('base map switches independently, preserves the map and overlays, and remembers the choice', async ({ page }) => {
  let osmRequests = 0, satelliteRequests = 0;
  await page.route(osmTiles, async (route) => { osmRequests++; await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await page.route(satelliteTiles, async (route) => { satelliteRequests++; await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await page.route('https://tiles.openseamap.org/seamark/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await installRosFixture(page, [testVehicles[0]]);
  await page.goto('/');
  const marker = page.getByRole('button', { name: 'Select medusa01 on map' });
  await marker.click();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const base = page.getByRole('combobox', { name: 'Base map', exact: true });
  await expect(base).toHaveValue('satellite');
  expect(osmRequests).toBe(0);
  await expect.poll(() => satelliteRequests).toBeGreaterThan(0);
  await page.getByRole('checkbox', { name: 'OpenSeaMap', exact: true }).check();
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await expect(page.locator('.mission-render-layer')).toBeVisible();
  await page.mouse.move(10, 20);
  const coordinates = await page.getByTestId('latlon').innerText();
  const scale = await page.locator('.ol-scale-line-inner').innerText();
  const position = (await marker.boundingBox())!;

  await base.selectOption('osm');
  await expect.poll(() => osmRequests).toBeGreaterThan(0);
  await expect(page.getByRole('link', { name: 'Esri World Imagery', exact: true })).toHaveCount(0);
  await expect(page.locator('.ol-attribution')).toContainText('OpenStreetMap');
  await expect(page.getByTestId('latlon')).toHaveText(coordinates);
  await expect(page.locator('.ol-scale-line-inner')).toHaveText(scale);
  expect((await marker.boundingBox())!.x).toBeCloseTo(position.x);
  expect((await marker.boundingBox())!.y).toBeCloseTo(position.y);
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Telemetry for medusa01', exact: true })).toBeVisible();
  await expect(page.locator('.openseamap-layer')).toBeVisible();
  await expect(page.locator('.mission-render-layer')).toBeVisible();
  const order = await page.locator('.ol-layers').evaluate((element) => [...element.children].map((child) => child.className));
  expect(order[0]).toContain('base-map-layer');
  expect(order.findIndex((name) => name.includes('openseamap-layer'))).toBeLessThan(order.findIndex((name) => name.includes('mission-render-layer')));

  await base.selectOption('osm-dark');
  await expect(page.locator('.base-map-layer')).toHaveCSS('filter', 'invert(1) hue-rotate(180deg) brightness(0.92) contrast(0.9)');
  await expect(page.locator('.ol-attribution')).toContainText('OpenStreetMap');
  await expect(page.getByTestId('latlon')).toHaveText(coordinates);
  await expect(page.locator('.ol-scale-line-inner')).toHaveText(scale);
  expect((await marker.boundingBox())!.x).toBeCloseTo(position.x);
  expect((await marker.boundingBox())!.y).toBeCloseTo(position.y);
  await expect(marker).toHaveCSS('filter', 'none');
  await expect(page.locator('.openseamap-layer')).toHaveCSS('filter', 'none');
  await expect(page.locator('.mission-render-layer')).toHaveCSS('filter', 'none');

  satelliteRequests = 0;
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(base).toHaveValue('osm-dark');
  await expect(page.locator('.base-map-layer')).toHaveCSS('filter', 'invert(1) hue-rotate(180deg) brightness(0.92) contrast(0.9)');
  await expect(page.getByRole('checkbox', { name: 'OpenSeaMap', exact: true })).toBeChecked();
  expect(satelliteRequests).toBe(0);
  await base.selectOption('satellite');
  await expect(page.locator('.base-map-layer')).toHaveCSS('filter', 'none');
  await expect(page.getByRole('link', { name: 'Esri World Imagery', exact: true })).toBeVisible();
  await expect(page.locator('.openseamap-layer')).toBeVisible();
});

test('OpenStreetMap errors can be retried and do not follow the user back to satellite', async ({ page }) => {
  let fail = true;
  await page.addInitScript(() => localStorage.setItem('polar-map-layers-v1', JSON.stringify({ baseMap: 'osm' })));
  await page.route(osmTiles, async (route) => {
    if (fail) await route.abort();
    else await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await expect(page.locator('.imagery-error')).toContainText('Some OpenStreetMap tiles could not load');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const base = page.getByRole('combobox', { name: 'Base map', exact: true });
  await base.selectOption('satellite');
  await expect(page.locator('.imagery-error')).toHaveCount(0);
  await base.selectOption('osm');
  await expect(page.locator('.imagery-error')).toContainText('OpenStreetMap');
  await base.selectOption('osm-dark');
  await expect(page.locator('.imagery-error')).toContainText('OpenStreetMap');
  fail = false;
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('.imagery-error')).toHaveCount(0);
  await expect(page.locator('.ol-layers > .ol-layer canvas').first()).toBeVisible();
});

for (const baseMap of ['osm', 'osm-dark']) test(`live OpenStreetMap ${baseMap === 'osm-dark' ? 'dark' : 'standard'} base map renders and remains usable on a small screen`, async ({ page }) => {
  test.skip(!process.env.LIVE_OSM, 'Opt-in check against the public OpenStreetMap tile service');
  await page.setViewportSize({ width: 390, height: 844 });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const response = page.waitForResponse((item) => item.url().startsWith('https://tile.openstreetmap.org/') && item.ok());
  await page.getByRole('combobox', { name: 'Base map', exact: true }).selectOption(baseMap);
  const loaded = await response;
  expect(loaded.headers()['content-type']).toContain('image/');
  expect((await loaded.body()).length).toBeGreaterThan(1000);
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await expect(page.locator('#workspace-sidebar')).toBeHidden();
  await expect(page.locator('.ol-attribution')).toContainText('OpenStreetMap');
  await expect(page.locator('.imagery-error')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: baseMap === 'osm-dark' ? '/tmp/polar-openstreetmap-dark.png' : '/tmp/polar-openstreetmap.png' });
});
