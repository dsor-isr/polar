import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { installRosFixture } from './rosFixture';

const bathymetryUrl = 'https://ows.emodnet-bathymetry.eu/wms*';
const tile = '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#367ea5"/></svg>';

async function renderedAlpha(page: Page) {
  return page.locator('.bathymetry-layer canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    return canvas.getContext('2d')!.getImageData(Math.floor(canvas.width / 2), Math.floor(canvas.height / 2), 1, 1).data[3];
  });
}

test('bathymetry toggles above satellite and below missions, saves opacity, and survives closing the sidebar', async ({ page }) => {
  const requests: URL[] = [];
  await page.route(bathymetryUrl, async (route) => {
    requests.push(new URL(route.request().url()));
    await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const layers = page.getByRole('region', { name: 'Map layers', exact: true });
  const toggle = layers.getByRole('checkbox', { name: 'EMODnet bathymetry' });
  const opacity = layers.getByRole('slider', { name: /Bathymetry opacity/ });
  await expect(toggle).not.toBeChecked();
  await expect(opacity).toBeDisabled();
  expect(requests).toHaveLength(0);

  await toggle.check();
  await expect.poll(() => requests.length).toBeGreaterThan(0);
  await expect(layers.getByText('Loading bathymetry…')).toHaveCount(0);
  expect(requests[0].searchParams.get('LAYERS')).toBe('emodnet:mean_multicolour');
  expect(requests[0].searchParams.get('TRANSPARENT')).toBe('true');
  expect(requests[0].searchParams.get('SRS')).toBe('EPSG:3857');
  await expect(page.getByRole('link', { name: 'EMODnet Bathymetry', exact: true })).toBeVisible();
  await opacity.focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < 7; i++) await page.keyboard.press('ArrowRight');
  await expect(opacity).toHaveValue('35');
  await expect(layers.locator('output')).toHaveText('35%');
  await expect.poll(() => renderedAlpha(page)).toBe(89);

  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await expect(page.locator('.bathymetry-layer')).toBeVisible();
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  const order = await page.locator('.ol-layers').evaluate((element) => [...element.children].map((child) => child.className));
  expect(order.findIndex((name) => name.includes('bathymetry-layer'))).toBeGreaterThan(0);
  expect(order.findIndex((name) => name.includes('bathymetry-layer'))).toBeLessThan(order.findIndex((name) => name.includes('mission-render-layer')));

  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(toggle).toBeChecked();
  await expect(opacity).toHaveValue('35');
  await expect.poll(() => renderedAlpha(page)).toBe(89);
  await toggle.uncheck();
  await expect(page.locator('.bathymetry-layer')).toBeHidden();
  await expect(page.getByRole('link', { name: 'EMODnet Bathymetry', exact: true })).toHaveCount(0);
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(toggle).not.toBeChecked();
  await expect(opacity).toHaveValue('35');
});

test('failed bathymetry tiles leave satellite usable and can be retried', async ({ page }) => {
  let fail = true;
  await page.route(bathymetryUrl, async (route) => {
    if (fail) await route.abort();
    else await route.fulfill({ contentType: 'image/svg+xml', body: tile, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const toggle = page.getByRole('checkbox', { name: 'EMODnet bathymetry' });
  await toggle.check();
  await expect(page.getByText('Some bathymetry tiles could not load.')).toBeVisible();
  await expect(page.locator('.ol-layers > .ol-layer').first()).toBeVisible();
  await toggle.uncheck();
  await expect(page.getByText('Some bathymetry tiles could not load.')).toHaveCount(0);
  await toggle.check();
  await expect(page.getByRole('button', { name: 'Retry bathymetry' })).toBeVisible();
  fail = false;
  await page.getByRole('button', { name: 'Retry bathymetry' }).click();
  await expect(page.getByRole('button', { name: 'Retry bathymetry' })).toHaveCount(0);
  await expect(page.getByText('Loading bathymetry…')).toHaveCount(0);
  await expect(page.locator('.bathymetry-layer canvas')).toBeVisible();
});

test('live EMODnet tiles load in the browser', async ({ page }) => {
  test.skip(!process.env.LIVE_EMODNET, 'Opt-in check against the external WMS service');
  const tiles: number[] = [];
  page.on('response', (response) => {
    if (response.url().startsWith('https://ows.emodnet-bathymetry.eu/wms?')) tiles.push(response.status());
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('checkbox', { name: 'EMODnet bathymetry' }).check();
  await expect.poll(() => tiles.length, { timeout: 25000 }).toBeGreaterThan(0);
  await expect(page.getByText('Loading bathymetry…')).toHaveCount(0, { timeout: 25000 });
  await expect(page.getByRole('button', { name: 'Retry bathymetry' })).toHaveCount(0);
  expect(tiles.every((status) => status === 200)).toBe(true);
  const drawn = await page.locator('.bathymetry-layer canvas').evaluate((element) => {
    const canvas = element as HTMLCanvasElement;
    const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    return data.some((value, index) => index % 4 === 3 && value > 0);
  });
  expect(drawn).toBe(true);
  await page.waitForTimeout(350); // Allow the tile fade-in to finish before visual inspection.
  await page.screenshot({ path: '/tmp/polar-map-layers.png' });
});
