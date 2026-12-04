import { expect, test } from '@playwright/test';
import { installRosFixture } from './rosFixture';

test('Escape closes measure and mission tools while staying fullscreen', async ({ page }) => {
  await page.addInitScript(() => {
    const request = Element.prototype.requestFullscreen;
    Element.prototype.requestFullscreen = function (options) {
      sessionStorage.setItem('test.fullscreen.options', JSON.stringify(options));
      return request.call(this, options);
    };
  });
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Enter fullscreen', exact: true }).click();
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem('test.fullscreen.options')!))).toEqual({ keyboardLock: 'browser' });
  for (const name of ['Measure', 'Mission']) {
    const tool = page.getByRole('group', { name: 'Map tools' }).getByRole('button', { name, exact: true });
    await tool.click();
    await expect(tool).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(tool).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  }
  await page.getByRole('button', { name: 'Exit fullscreen', exact: true }).click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
});

test('fullscreen toggles the entire UI and follows fullscreen changes made outside the button', async ({ page }) => {
  await installRosFixture(page, []);
  await page.goto('/');
  const enter = page.getByRole('button', { name: 'Enter fullscreen', exact: true });
  const exit = page.getByRole('button', { name: 'Exit fullscreen', exact: true });
  await enter.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === document.documentElement)).toBe(true);
  await expect(exit).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Polar', exact: true })).toBeVisible();
  await exit.click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  await expect(enter).toHaveAttribute('aria-pressed', 'false');
  await enter.focus();
  await page.keyboard.press('Enter');
  await expect(exit).toBeVisible();
  await page.evaluate(() => document.exitFullscreen()); // Exercise the same event as browser/Escape exit.
  await expect(enter).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: '/tmp/polar-header-controls.png' });
});

test('ROS badge sits immediately before fullscreen and changes from green to amber on disconnect', async ({ page }) => {
  let disconnect = () => {};
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    disconnect = () => socket.close({ code: 1011, reason: 'Test disconnect' });
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.service === '/rosapi/topics') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { topics: [], types: [] } }));
    });
  });
  await page.goto('/');
  const badge = page.getByRole('status', { name: 'ROS connection status' });
  const button = page.getByRole('button', { name: 'Enter fullscreen', exact: true });
  await expect(badge).toHaveAttribute('title', 'ROS connected');
  await expect(badge.locator('[aria-hidden="true"]')).toHaveText('ROS');
  await expect(badge).toHaveCSS('background-color', 'rgb(36, 63, 53)');
  const badgeBounds = (await badge.boundingBox())!, buttonBounds = (await button.boundingBox())!;
  expect(buttonBounds.x - badgeBounds.x - badgeBounds.width).toBe(8);
  expect(badgeBounds.height).toBe(buttonBounds.height);
  expect(badgeBounds.y).toBe(buttonBounds.y);
  disconnect();
  await expect(badge).toContainText('disconnected');
  await expect(badge).toHaveCSS('background-color', 'rgb(64, 56, 33)');
  await page.screenshot({ path: '/tmp/polar-ros-disconnected.png' });
});

test('fullscreen errors are visible and header controls stay reachable on small screens', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = async () => { throw new DOMException('Fullscreen denied'); };
  });
  await installRosFixture(page, []);
  await page.goto('/');
  const enter = page.getByRole('button', { name: 'Enter fullscreen', exact: true });
  await expect(enter).toBeInViewport();
  await expect(page.getByRole('status', { name: 'ROS connection status' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await enter.click();
  await expect(page.getByRole('alert')).toHaveText('Could not enter fullscreen. Try again.');
  await expect(enter).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({ path: '/tmp/polar-header-mobile.png' });
});
