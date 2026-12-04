import { expect, test } from '@playwright/test';
import { installRosFixture } from './rosFixture';

test('EXPO GeoTIFF renders as an independent survey layer and remembers its checkbox', async ({ page }) => {
  await installRosFixture(page, []);
  const errors: string[] = [];
  let surveyRequests = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('request', (request) => { if (request.resourceType() === 'fetch' && request.url().includes('Expo_multibeam') && request.url().includes('.tif')) surveyRequests++; });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  const toggle = page.getByRole('checkbox', { name: 'EXPO bathymetry', exact: true });
  await expect(toggle).not.toBeChecked();
  expect(surveyRequests).toBe(0);
  await toggle.check();
  await page.getByRole('button', { name: 'Zoom to survey', exact: true }).click();
  await expect.poll(() => surveyRequests).toBeGreaterThan(0);
  await expect(page.getByText('Loading EXPO bathymetry…', { exact: true })).toHaveCount(0);
  await expect(page.getByText('EXPO bathymetry could not load.', { exact: false })).toHaveCount(0);
  await expect(page.locator('canvas.expo-bathymetry-layer')).toBeVisible();
  await expect(page.getByLabel('Survey Z colour scale')).toContainText('−2.66 m');
  await expect(page.getByRole('checkbox', { name: 'EMODnet bathymetry', exact: true })).not.toBeChecked();
  await page.waitForTimeout(1000); // Let reprojection and GeoTIFF tiles finish before visual inspection.
  await page.screenshot({ path: '/tmp/polar-expo-bathymetry.png' });
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await expect(page.locator('canvas.expo-bathymetry-layer')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(toggle).toBeChecked();
  await page.getByRole('button', { name: 'Zoom to survey', exact: true }).click();
  await expect(page.locator('canvas.expo-bathymetry-layer')).toBeVisible();
  await toggle.uncheck();
  await expect(page.locator('.expo-bathymetry-layer')).toBeHidden();
  await page.reload();
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await expect(toggle).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('a failed EXPO GeoTIFF shows a retry and leaves the base map available', async ({ page }) => {
  await installRosFixture(page, []);
  let fail = true;
  await page.route('**/*Expo_multibeam*.tif*', async (route) => {
    if (fail && route.request().resourceType() === 'fetch') await route.abort();
    else await route.continue();
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('checkbox', { name: 'EXPO bathymetry', exact: true }).check();
  const retry = page.getByRole('button', { name: 'Retry EXPO bathymetry', exact: true });
  await expect(retry).toBeVisible();
  await expect(page.locator('.ol-layers > .ol-layer').first()).toBeVisible();
  fail = false;
  await retry.click();
  await expect(retry).toHaveCount(0);
  await page.getByRole('button', { name: 'Zoom to survey', exact: true }).click();
  await expect(page.locator('canvas.expo-bathymetry-layer')).toBeVisible();
  await expect(page.getByText('Loading EXPO bathymetry…', { exact: true })).toHaveCount(0);
});
