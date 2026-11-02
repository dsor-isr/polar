import { expect, test } from '@playwright/test';
import { installRosFixture } from './rosFixture';

test('ruler measures during a left drag, snaps with Shift, clears on release, and preserves the map camera', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/');
  const tool = page.getByRole('button', { name: 'Measure', exact: true });
  await tool.click();
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  const map = page.locator('.map');
  const bounds = (await map.boundingBox())!;
  await page.mouse.move(10, 20);
  const before = await page.getByTestId('latlon').innerText();
  await page.mouse.move(bounds.x + 400, bounds.y + 280);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 650, bounds.y + 480, { steps: 6 });
  await expect(page.getByTestId('measure-bearing')).toHaveText('128.7°');
  const distance = Number((await page.getByTestId('measure-distance').textContent())!.split(' ')[0]);
  expect(distance).toBeGreaterThan(0);
  // Check physical distance against the map's independently displayed scale.
  const scale = page.locator('.ol-scale-line-inner');
  const [scaleNumber, unit] = (await scale.innerText()).split(' ');
  const scaleM = Number(scaleNumber) * (unit === 'km' ? 1000 : 1);
  const scaleWidth = await scale.evaluate((element) => element.clientWidth);
  expect(distance / (Math.hypot(250, 200) * scaleM / scaleWidth)).toBeCloseTo(1, 1);
  await page.keyboard.down('Shift');
  await expect(page.getByTestId('measure-bearing')).toHaveText('135.0°');
  await page.keyboard.up('Shift');
  await expect(page.getByTestId('measure-bearing')).toHaveText('128.7°');
  await page.screenshot({ path: '/tmp/apollo-measure.png' });
  await page.mouse.up();
  await expect(page.getByRole('img', { name: 'Map measurement', exact: true })).toHaveCount(0);
  await expect(tool).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.move(10, 20);
  await expect(page.getByTestId('latlon')).toHaveText(before);

  await page.mouse.move(bounds.x + 400, bounds.y + 280);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(bounds.x + 550, bounds.y + 350, { steps: 10 });
  await page.mouse.up({ button: 'middle' });
  await page.mouse.move(10, 20);
  await expect(page.getByTestId('latlon')).not.toHaveText(before);
  await expect(page.getByRole('img', { name: 'Map measurement', exact: true })).toHaveCount(0);

  await page.mouse.move(bounds.x + 400, bounds.y + 280);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 600, bounds.y + 400);
  await expect(page.getByTestId('measure-distance')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tool).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByTestId('measure-distance')).toHaveCount(0);
  await page.mouse.up();
});

test('measuring over vehicle markers preserves selection and suppresses the waypoint menu', async ({ page }) => {
  await installRosFixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('button', { name: /medusa01 Live/ }).click();
  await page.getByRole('button', { name: 'Close sidebar' }).click();
  await page.waitForTimeout(350);
  const marker = page.getByRole('button', { name: 'Select medusa01 on map' });
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  const bounds = (await marker.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(bounds.x + 150, bounds.y + 100, { steps: 5 });
  await expect(page.getByTestId('measure-distance')).toBeVisible();
  await page.mouse.up();
  await expect(marker).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('region', { name: 'Telemetry for medusa01', exact: true })).toBeVisible();
  await page.locator('.map').click({ button: 'right', position: { x: 500, y: 300 } });
  await expect(page.getByRole('menu')).toHaveCount(0);
  await page.getByRole('button', { name: 'Measure', exact: true }).click();
  await page.locator('.map').click({ button: 'right', position: { x: 500, y: 300 } });
  await expect(page.getByRole('menu')).toBeVisible();
});
