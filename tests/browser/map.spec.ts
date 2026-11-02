import { expect, test } from '@playwright/test';
import { installRosFixture } from './rosFixture';

test.beforeEach(async ({ page }) => { await installRosFixture(page, []); });

const IMAGERY_URL = 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/';

test('satellite map supports coordinate readout, wheel zoom and both drag buttons', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const tileResponse = page.waitForResponse((response) => response.url().startsWith(IMAGERY_URL) && response.ok());
  await page.goto('/');
  await tileResponse;
  await expect(page.getByRole('heading', { name: 'apollo' })).toBeVisible();
  await expect(page.getByTestId('utm')).toContainText('29N');
  await expect(page.locator('.coordinate-grid text').first()).toBeVisible();
  const map = page.getByRole('region', { name: /^Interactive satellite map/ });
  const bounds = (await map.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;

  await page.mouse.move(x, y);
  await expect(page.locator('.coordinate-source')).toContainText('Cursor');
  const initialPosition = await page.getByTestId('latlon').innerText();
  await page.mouse.move(x + 100, y + 80);
  await expect(page.getByTestId('latlon')).not.toHaveText(initialPosition);

  const zoomedTile = page.waitForResponse((response) => response.url().startsWith(`${IMAGERY_URL}13/`) && response.ok());
  await page.mouse.wheel(0, -400);
  await zoomedTile;
  await page.waitForTimeout(400);

  for (const button of ['left', 'middle'] as const) {
    await page.mouse.move(x, y);
    await page.mouse.move(10, 20);
    const before = await page.getByTestId('latlon').innerText();
    await page.mouse.move(x, y);
    await page.mouse.down({ button });
    await page.mouse.move(x + 180, y + 100, { steps: 12 });
    await page.mouse.up({ button });
    await page.mouse.move(10, 20);
    await expect(page.getByTestId('latlon')).not.toHaveText(before);
  }

  await expect(page.getByRole('group', { name: 'Map controls' })).toHaveCount(0);
  await expect(page.getByText('BASEMAP', { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
  await page.screenshot({ path: '/tmp/apollo-map-desktop.png' });
});

test('small screens keep map and coordinates usable', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const tileResponse = page.waitForResponse((response) => response.url().startsWith(IMAGERY_URL) && response.ok());
  await page.goto('/');
  await tileResponse;
  await page.waitForTimeout(700);
  await expect(page.getByTestId('latlon')).toBeVisible();
  await expect(page.getByTestId('utm')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Zoom in', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/apollo-map-mobile.png' });
});

test('failed imagery requests show a retry message', async ({ page }) => {
  await page.route(`${IMAGERY_URL}**`, (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('.imagery-error')).toContainText('Some satellite tiles could not load');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
});

test('close zoom loads detail through level 19 and enlarges it through level 24', async ({ page }) => {
  const requestedZooms: number[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(IMAGERY_URL)) requestedZooms.push(Number(request.url().slice(IMAGERY_URL.length).split('/')[0]));
  });
  await page.goto('/');
  // Inspect detail on land rather than the river at the initial map center.
  await page.getByRole('region', { name: /^Interactive satellite map/ }).focus();
  for (let step = 0; step < 2; step++) {
    await page.keyboard.press('ArrowUp');
    await page.waitForTimeout(250);
  }
  for (let zoom = 13; zoom <= 19; zoom++) {
    const detailedTile = page.waitForResponse((response) => response.url().startsWith(`${IMAGERY_URL}${zoom}/`) && response.ok());
    await page.keyboard.press('+');
    const response = await detailedTile;
    await page.waitForTimeout(250);
    expect(response.headers()['content-type']).toContain('image/');
    expect((await response.body()).length).toBeGreaterThan(2000);
  }
  await page.waitForTimeout(1000);
  const scale = page.locator('.ol-scale-line-inner');
  const scaleMeters = async () => {
    const [value, unit] = (await scale.innerText()).split(' ');
    return Number(value) * (unit === 'mm' ? 0.001 : unit === 'cm' ? 0.01 : unit === 'km' ? 1000 : 1);
  };
  const imageryScale = await scaleMeters();
  const bounds = (await page.locator('.map').boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  for (let zoom = 20; zoom <= 24; zoom++) {
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(350);
  }
  expect(await scaleMeters()).toBeLessThan(imageryScale / 16);
  expect(Math.max(...requestedZooms)).toBe(19);
  const maximumScale = await scale.innerText();
  await page.mouse.wheel(0, -400);
  await page.waitForTimeout(350);
  await expect(scale).toHaveText(maximumScale);
  await page.screenshot({ path: '/tmp/apollo-map-close-zoom.png' });
  await expect(page.locator('.imagery-error')).not.toBeVisible();
});
