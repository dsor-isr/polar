import { expect, test } from '@playwright/test';
import { installRosFixture } from './rosFixture';
import { testVehicles } from '../fixtures/vehicles';

const seamarkTiles = 'https://tiles.openseamap.org/seamark/**';
const overpassApi = 'https://ovp.dresel.systems/api/interpreter';
const tile = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#367ea5"/></svg>';
const objects = { elements: [
  { type: 'node', id: 101, lon: -9.14, lat: 38.7, tags: { 'seamark:type': 'buoy_lateral', 'seamark:name': 'Lisbon buoy A', 'seamark:buoy_lateral:colour': 'red', 'seamark:light:period': '5' } },
  { type: 'node', id: 102, lon: -9.08, lat: 38.72, tags: { 'seamark:type': 'beacon_cardinal', 'seamark:beacon_cardinal:colour': 'black;yellow' } },
  { type: 'way', id: 103, center: { lon: -9.18, lat: 38.74 }, tags: { leisure: 'marina', name: 'Test marina' } },
] };

test('independent nautical layers render, persist, and expose named and unnamed objects without changing vehicle selection', async ({ page }) => {
  const queries: string[] = [];
  let tileRequests = 0;
  await page.route(seamarkTiles, async (route) => { tileRequests++; await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } }); });
  await page.route(overpassApi, async (route) => {
    queries.push(new URLSearchParams(route.request().postData()!).get('data')!);
    await route.fulfill({ json: objects, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await installRosFixture(page, [testVehicles[0]]);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const osm = page.getByRole('checkbox', { name: 'OpenSeaMap', exact: true });
  const overpass = page.getByRole('checkbox', { name: 'Overpass', exact: true });
  await expect(osm).not.toBeChecked(); await expect(overpass).not.toBeChecked();
  expect(queries).toHaveLength(0); expect(tileRequests).toBe(0);
  await osm.check();
  await expect.poll(() => tileRequests).toBeGreaterThan(0);
  expect(queries).toHaveLength(0);
  await overpass.check();
  await expect(page.getByRole('button', { name: 'Inspect markers' })).toBeVisible();
  expect(queries).toHaveLength(1);
  expect(queries[0]).toContain('nwr["seamark:type"]');
  expect(queries[0]).not.toContain('["name"]');
  await expect(page.locator('.overpass-layer canvas')).toBeVisible();
  await page.getByRole('button', { name: 'Inspect markers' }).click();
  const popup = page.getByRole('region', { name: 'Nautical marker information' });
  await expect(popup).toBeVisible();
  const selector = popup.getByLabel('Marker', { exact: true });
  await expect(selector.locator('option')).toHaveCount(3);
  await selector.selectOption('node/102');
  await expect(popup).toContainText('Unnamed beacon cardinal');
  await expect(popup).toContainText('black;yellow');
  await selector.selectOption('way/103');
  await expect(popup).toContainText('Representative center');
  await popup.getByRole('button', { name: 'Close nautical information' }).click();
  const vehicle = page.getByRole('button', { name: 'Select medusa01 on map' });
  await vehicle.click();
  await page.waitForTimeout(300); // Keep this independent selection separate from the following map click.
  const map = page.locator('.map');
  const bounds = (await map.boundingBox())!;
  await map.click({ position: { x: bounds.width / 2, y: bounds.height / 2 - 12 } });
  await expect(popup).toContainText('Lisbon buoy A');
  await expect(popup).toContainText('seamark:light:period');
  await expect(vehicle).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Telemetry for medusa01', exact: true })).toBeVisible();
  await page.screenshot({ path: '/tmp/polar-nautical-overpass.png' });
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  await map.click({ position: { x: bounds.width / 2, y: bounds.height / 2 - 12 } });
  await expect(popup).toHaveCount(0);
  await page.getByRole('button', { name: 'Measure', exact: true }).click();

  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await osm.uncheck();
  await expect(page.locator('.openseamap-layer')).toHaveCount(0);
  await expect(page.locator('.overpass-layer')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(osm).not.toBeChecked(); await expect(overpass).toBeChecked();
  await expect(page.getByRole('button', { name: 'Inspect markers' })).toBeVisible();
  const requestsBeforeToggle = queries.length;
  await overpass.uncheck();
  await expect(page.locator('.overpass-layer')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Overpass API', exact: true })).toHaveCount(0);
  await overpass.check();
  await expect(page.getByRole('button', { name: 'Inspect markers' })).toBeVisible();
  expect(queries).toHaveLength(requestsBeforeToggle);
});

test('nautical network failures are distinct from empty data and recover with retry', async ({ page }) => {
  let tileFail = true, attempt = 0;
  await page.route(seamarkTiles, async (route) => {
    if (tileFail) await route.abort();
    else await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await page.route(overpassApi, async (route) => {
    attempt++;
    if (attempt === 1) await route.fulfill({ status: 429, body: 'busy', headers: { 'Access-Control-Allow-Origin': '*' } });
    else await route.fulfill({ json: attempt === 2 ? { elements: [], remark: 'runtime error' } : { elements: [] }, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('checkbox', { name: 'OpenSeaMap', exact: true }).check();
  await expect(page.getByText('Some OpenSeaMap tiles could not load.')).toBeVisible();
  tileFail = false;
  await page.getByRole('button', { name: 'Retry OpenSeaMap' }).click();
  await expect(page.getByText('Loading OpenSeaMap…')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry OpenSeaMap' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Overpass', exact: true }).check();
  await expect(page.getByText('Overpass is busy. Wait a moment and retry.')).toBeVisible();
  await expect(page.getByText('No nautical markers in this area.')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry Overpass' }).click();
  await expect(page.getByText('Overpass could not complete the query. Try again or zoom in.')).toBeVisible();
  await page.getByRole('button', { name: 'Retry Overpass' }).click();
  await expect(page.getByText('No nautical markers in this area.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Retry Overpass' })).toHaveCount(0);
});

test('Overpass cancels stale viewport requests, reuses nearby coverage, and avoids queries when zoomed out', async ({ page }) => {
  let requests = 0;
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route(overpassApi, async (route) => {
    requests++;
    if (requests === 1) await held;
    await route.fulfill({ json: objects, headers: { 'Access-Control-Allow-Origin': '*' } }).catch(() => {}); // The held request is intentionally aborted by a pan.
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('checkbox', { name: 'Overpass', exact: true }).check();
  await expect.poll(() => requests).toBe(1);
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  const map = page.locator('.map');
  await map.focus(); await page.keyboard.press('ArrowRight');
  await expect.poll(() => requests).toBe(2);
  release();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByRole('button', { name: 'Inspect markers' })).toBeVisible();
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await map.focus(); await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(1100);
  expect(requests).toBe(2);
  await map.focus(); await page.keyboard.press('-'); await page.keyboard.press('-');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(page.getByText('Zoom in to load nautical markers.')).toBeVisible();
  expect(requests).toBe(2);
  await expect(page.getByRole('button', { name: 'Inspect markers' })).toHaveCount(0);
});

test('nautical information stays reachable on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(overpassApi, (route) => route.fulfill({ json: objects, headers: { 'Access-Control-Allow-Origin': '*' } }));
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('checkbox', { name: 'Overpass', exact: true }).check();
  await page.getByRole('button', { name: 'Inspect markers' }).click();
  const popup = page.getByRole('region', { name: 'Nautical marker information' });
  await expect(popup).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open sidebar' })).toBeVisible();
  const bounds = (await popup.boundingBox())!;
  const map = (await page.locator('.map').boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(map.x);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(map.x + map.width);
  expect(bounds.y).toBeGreaterThanOrEqual(map.y);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(map.y + map.height);
  await popup.getByLabel('Marker', { exact: true }).selectOption('node/102');
  await expect(popup).toContainText('Unnamed beacon cardinal');
  await page.screenshot({ path: '/tmp/polar-nautical-mobile.png' });
  await popup.getByRole('button', { name: 'Close nautical information' }).click();
  await expect(popup).toHaveCount(0);
});

test('live nautical services render OpenSeaMap tiles and Overpass objects', async ({ page }) => {
  test.skip(!process.env.LIVE_NAUTICAL, 'Opt-in check against external nautical services');
  test.setTimeout(60000);
  const tileStatuses: number[] = [];
  page.on('response', (response) => { if (response.url().startsWith('https://tiles.openseamap.org/seamark/')) tileStatuses.push(response.status()); });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('checkbox', { name: 'OpenSeaMap', exact: true }).check();
  await expect.poll(() => tileStatuses.length, { timeout: 20000 }).toBeGreaterThan(0);
  await expect(page.getByText('Loading OpenSeaMap…')).toHaveCount(0, { timeout: 20000 });
  expect(tileStatuses.every((status) => status === 200)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-openseamap-live.png' });
  await page.getByRole('checkbox', { name: 'OpenSeaMap', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Overpass', exact: true }).check();
  await expect(page.getByRole('button', { name: 'Inspect markers' })).toBeVisible({ timeout: 35000 });
  await expect(page.getByRole('button', { name: 'Retry Overpass' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Inspect markers' }).click();
  await expect(page.getByRole('region', { name: 'Nautical marker information' })).toBeVisible();
  await page.screenshot({ path: '/tmp/polar-overpass-live.png' });
});
