import { expect } from '@playwright/test';
import { test } from './telemetryFixture';
import type { Page } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

async function openTelemetry(page: Page) {
  const commands: string[] = [];
  const vehicle = testVehicles[1];
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    socket.onMessage((raw) => {
      const request = JSON.parse(raw.toString());
      if (request.op === 'call_service' && request.service === '/rosapi/topics') {
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
          topics: [`/${vehicle.id}/nav/filter/state`], types: ['farol2_interfaces/msg/NavigationState'],
        } }));
      } else if (request.op === 'subscribe') {
        socket.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: vehicle.navigation }));
      } else if (request.op === 'publish' || request.op === 'call_service') commands.push(raw.toString());
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: `Select ${vehicle.name} on map` }).click();
  return { telemetry: page.getByRole('region', { name: `Telemetry for ${vehicle.name}`, exact: true }), commands };
}

test('expanded telemetry resizes from top and left with fixed opposite edges and preserves its compact layout', async ({ page }) => {
  const {telemetry}=await openTelemetry(page);
  const compact=await telemetry.boundingBox();
  await telemetry.getByRole('button',{name:'Expand vehicle telemetry',exact:true}).click();
  for(const [edge,dx,dy] of [['w',60,0],['n',0,30],['e',-100,0],['s',0,-60],['nw',25,20]] as const) {
    const before=(await telemetry.boundingBox())!;
    const handle=(await telemetry.locator(`[data-resize-edge="${edge}"]`).boundingBox())!;
    await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height*.3);await page.mouse.down();
    await page.mouse.move(handle.x+handle.width/2+dx,handle.y+handle.height*.3+dy,{steps:6});await page.mouse.up();
    const after=(await telemetry.boundingBox())!;
    if(edge.includes('w')){expect(after.x).toBeCloseTo(before.x+dx,0);expect(after.x+after.width).toBeCloseTo(before.x+before.width,0);}
    if(edge.includes('n')){expect(after.y).toBeCloseTo(before.y+dy,0);expect(after.y+after.height).toBeCloseTo(before.y+before.height,0);}
    if(edge==='e'){expect(after.x).toBe(before.x);expect(after.width).toBeCloseTo(before.width+dx,0);}
    if(edge==='s'){expect(after.y).toBe(before.y);expect(after.height).toBeCloseTo(before.height+dy,0);}
  }
  const expanded=await telemetry.boundingBox();
  await telemetry.getByRole('button',{name:'Collapse vehicle telemetry',exact:true}).click();
  await expect.poll(()=>telemetry.boundingBox()).toEqual(compact);
  await telemetry.getByRole('button',{name:'Expand vehicle telemetry',exact:true}).click();
  await expect.poll(()=>telemetry.boundingBox()).toEqual(expanded);
});

test('telemetry toolbar previews actions without vehicle commands and opens existing settings', async ({ page }) => {
  const { telemetry, commands } = await openTelemetry(page);
  await expect(telemetry.getByRole('group', { name: 'Telemetry views' })).toHaveCount(0);
  await expect(telemetry.getByText('VEHICLE TELEMETRY', { exact: true })).toHaveCount(0);
  await expect(telemetry.getByLabel('Heading · true reference unavailable')).toHaveText('—');
  await telemetry.getByRole('button', { name: 'Pause vehicle', exact: true }).click();
  await expect(telemetry.getByRole('status')).toHaveText(/Pause.*No command sent/);
  await telemetry.getByRole('button', { name: 'Dismiss control preview' }).click();
  await telemetry.getByRole('button', { name: 'Vehicle camera', exact: true }).click();
  await expect(telemetry.getByRole('region', { name: 'Vehicle camera preview' })).toContainText('Camera availability is not connected yet.');
  await telemetry.getByRole('button', { name: 'Vehicle camera', exact: true }).click();
  await expect(telemetry.getByRole('region', { name: 'Vehicle camera preview' })).toHaveCount(0);
  const settings = telemetry.getByRole('button', { name: 'Vehicle settings for medusa02', exact: true });
  await settings.click();
  const dialog = page.getByRole('dialog', { name: 'Vehicle settings', exact: true });
  await expect(dialog).toContainText('medusa02');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(settings).toBeFocused();
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  await expect(telemetry.locator('.telemetry-header-actions').getByRole('button', { name: 'Vehicle camera', exact: true })).toHaveCount(0);
  await telemetry.getByRole('group', { name: 'Telemetry views' }).getByRole('button', { name: 'Camera', exact: true }).click();
  const camera = telemetry.getByRole('region', { name: 'Vehicle camera', exact: true });
  await expect(camera).toBeVisible();
  await expect(camera).toContainText('Camera streaming is not connected yet.');
  expect((await camera.boundingBox())!.width).toBeGreaterThan(800);
  await telemetry.screenshot({ path: '/tmp/polar-telemetry-camera-tab.png' });
  await page.keyboard.press('Escape');
  await expect(telemetry.getByRole('button', { name: 'Vehicle camera', exact: true })).toBeVisible();
  expect(commands).toEqual([]);
  await telemetry.screenshot({ path: '/tmp/polar-telemetry-compact-preview.png' });
});

test('expanded telemetry shows state/ref history without PID debug and restores the compact layout', async ({ page, telemetry: gcs }) => {
  const { telemetry, commands } = await openTelemetry(page);
  await telemetry.getByRole('button', { name: 'Move vehicle telemetry' }).focus();
  await page.keyboard.press('ArrowLeft');
  const before = (await telemetry.boundingBox())!;
  const saved = await page.evaluate(() => localStorage.getItem('polar.telemetry-window.v2:medusa02'));
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  const charts = telemetry.getByRole('region', { name: 'Inner-loop telemetry', exact: true });
  await expect(charts).toBeVisible();
  await expect(charts.getByRole('img')).toHaveCount(11);
  await expect(charts.getByRole('complementary', { name: 'Inner-loop status' })).toContainText('velocity_water_3d');
  await expect(charts.getByText('Fallback mode', { exact: true })).toHaveCount(0);
  const surge = charts.getByRole('region', { name: 'Surge · u plot', exact: true });
  await expect.poll(() => surge.locator('.telemetry-chart-state').getAttribute('d')).toMatch(/^M/);
  await expect.poll(() => surge.locator('.telemetry-chart-reference').getAttribute('d')).toMatch(/^M/);
  const depth = charts.getByRole('region', { name: 'Depth plot', exact: true });
  await expect.poll(() => depth.locator('.telemetry-chart-state').getAttribute('d')).toMatch(/^M/);
  await expect.poll(() => depth.locator('.telemetry-chart-reference').getAttribute('d')).toMatch(/^M/);
  await expect(surge.getByRole('button', { name: 'Tune Surge · u', exact: true })).toBeEnabled();
  await charts.getByRole('button', { name: 'Freeze', exact: false }).click();
  const frozen = await surge.locator('.telemetry-chart-state').getAttribute('d');
  await page.waitForTimeout(1100);
  expect(await surge.locator('.telemetry-chart-state').getAttribute('d')).toBe(frozen);
  await charts.getByRole('button', { name: 'Live', exact: false }).click();
  await expect.poll(() => surge.locator('.telemetry-chart-state').getAttribute('d')).not.toBe(frozen);
  await surge.getByRole('button', { name: 'Expand Surge · u plot', exact: true }).click();
  const plot = page.getByRole('dialog', { name: 'Expanded inner-loop plot', exact: true });
  await expect(plot).toBeVisible();
  const graph = plot.getByRole('img');
  const bounds = (await graph.boundingBox())!;
  expect(bounds.height).toBeGreaterThan(450);
  const x = bounds.x + 82, width = bounds.width - 104, y = bounds.y + 22, height = bounds.height - 64;
  await page.mouse.move(x + width * .25, y + height * .25);
  await page.mouse.down();
  await page.mouse.move(x + width * .75, y + height * .75, { steps: 8 });
  await expect(plot.locator('.loop-zoom-selection')).toBeVisible();
  await page.mouse.up();
  await expect(graph).toHaveAccessibleName(/over 30 seconds/);
  await expect(plot.getByRole('button', { name: 'Back', exact: true })).toBeEnabled();
  await plot.getByRole('button', { name: 'Back', exact: true }).click();
  await expect(graph).toHaveAccessibleName(/over 60 seconds/);
  await graph.focus();
  await page.keyboard.press('+');
  await expect(graph).toHaveAccessibleName(/over 48 seconds/);
  await plot.getByRole('button', { name: 'Reset view' }).click();
  await expect(plot.getByRole('img')).toHaveAccessibleName(/over 60 seconds/);
  await plot.screenshot({ path: '/tmp/polar-inner-loop-plot.png' });
  await page.keyboard.press('Escape');
  await expect(plot).toHaveCount(0);
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeVisible();
  await expect(surge.getByRole('button', { name: 'Expand Surge · u plot', exact: true })).toBeFocused();
  expect(gcs.connections()).toBe(1);
  expect(gcs.requests.filter((request) => request.op === 'subscribe')).toHaveLength(7);
  expect(gcs.requests.some((request) => String(request.topic).includes('/pid/'))).toBe(false);
  expect((await telemetry.boundingBox())!.width).toBeGreaterThan(before.width);
  expect(await page.evaluate(() => localStorage.getItem('polar.telemetry-window.v2:medusa02'))).toBe(saved);
  await telemetry.screenshot({ path: '/tmp/polar-telemetry-expanded-preview.png' });
  await page.keyboard.press('Escape');
  await expect(telemetry.getByRole('group', { name: 'Telemetry views' })).toHaveCount(0);
  await expect(telemetry.getByRole('heading', { name: 'Overview', exact: true })).toBeVisible();
  await expect(charts).toHaveCount(0);
  await expect.poll(async () => telemetry.boundingBox()).toEqual(before);
  await page.keyboard.press('Escape');
  await expect(telemetry).toHaveCount(0);
  expect(commands).toEqual([]);
});

test('plot inspector zooms both axes, pans, fits samples, resizes and closes with Escape in fullscreen', async ({ page }) => {
  const { telemetry } = await openTelemetry(page);
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  await telemetry.getByRole('button', { name: 'Expand Surge · u plot', exact: true }).click();
  const plot = page.getByRole('dialog', { name: 'Expanded inner-loop plot', exact: true });
  const graph = plot.getByRole('img');
  await plot.getByRole('button', { name: 'Fit data', exact: true }).click();
  await expect(plot.getByRole('button', { name: 'Back', exact: true })).toBeEnabled();
  const before = await graph.getAttribute('aria-label');
  const bounds = (await graph.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width * .55, bounds.y + bounds.height * .5);
  await page.mouse.wheel(0, -180);
  await expect.poll(() => graph.getAttribute('aria-label')).not.toBe(before);
  const path = await plot.locator('.telemetry-chart-state').getAttribute('d');
  await plot.getByRole('button', { name: 'Pan', exact: true }).click();
  await page.mouse.move(bounds.x + bounds.width * .55, bounds.y + bounds.height * .5);
  await page.mouse.down(); await page.mouse.move(bounds.x + bounds.width * .65, bounds.y + bounds.height * .55, { steps: 8 }); await page.mouse.up();
  await expect.poll(() => plot.locator('.telemetry-chart-state').getAttribute('d')).not.toBe(path);
  expect(await plot.locator('clipPath rect').getAttribute('height')).not.toBe('0');
  await plot.getByRole('button', { name: 'Reset view', exact: true }).click();
  await expect(graph).toHaveAccessibleName(/over 60 seconds/);
  await graph.dblclick();
  await expect(graph).toHaveAccessibleName(/over 60 seconds/);
  await page.setViewportSize({ width: 900, height: 700 });
  await expect.poll(async () => (await graph.boundingBox())!.width).toBeLessThan(bounds.width);
  await page.keyboard.press('Escape');
  await expect(plot).toHaveCount(0);
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeVisible();
  await page.getByRole('button', { name: 'Enter fullscreen', exact: true }).click();
  await telemetry.getByRole('button', { name: 'Expand Surge · u plot', exact: true }).click();
  await expect(plot).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(plot).toHaveCount(0);
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeVisible();
  expect(await page.evaluate(() => !!document.fullscreenElement)).toBe(true);
});

test('expanded telemetry moves, resizes and filters plots independently of the compact window', async ({ page, telemetry: gcs }) => {
  const { telemetry } = await openTelemetry(page);
  const compact = await telemetry.boundingBox();
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  const before = (await telemetry.boundingBox())!;
  const handle = (await telemetry.getByRole('button', { name: 'Move vehicle telemetry' }).boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await page.mouse.down(); await page.mouse.move(handle.x + handle.width / 2 + 50, handle.y + handle.height / 2 + 8, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => (await telemetry.boundingBox())!.x).toBeGreaterThan(before.x + 40);
  const resize = telemetry.getByRole('button', { name: 'Resize expanded vehicle telemetry', exact: true });
  const corner = (await resize.boundingBox())!;
  await page.mouse.move(corner.x + 10, corner.y + 10); await page.mouse.down();
  await page.mouse.move(corner.x - 190, corner.y - 150, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => (await telemetry.boundingBox())!.width).toBeLessThan(before.width - 150);
  await expect.poll(async () => (await telemetry.boundingBox())!.height).toBeLessThan(before.height - 100);
  const resized = (await telemetry.boundingBox())!;
  await resize.focus(); await page.keyboard.press('ArrowLeft');
  await expect.poll(async () => (await telemetry.boundingBox())!.width).toBe(resized.width - 20);
  const filters = telemetry.getByRole('group', { name: 'Show inner loops', exact: true });
  await filters.getByLabel('Surge · u', { exact: true }).uncheck();
  await expect(telemetry.getByRole('region', { name: 'Surge · u plot', exact: true })).toHaveCount(0);
  await expect(telemetry.getByRole('region', { name: 'Depth plot', exact: true })).toHaveCount(1);
  await filters.getByRole('button', { name: 'None', exact: true }).click();
  await expect(telemetry.getByText('Choose an inner loop to show its plot.')).toBeVisible();
  await filters.getByLabel('Depth', { exact: true }).check();
  await expect(telemetry.getByRole('region', { name: / plot$/ })).toHaveCount(1);
  await expect(telemetry.getByRole('region', { name: 'Depth plot', exact: true })).toBeInViewport();
  const status = { velocity_mode: 'velocity_water_3d', attitude_mode: 'angular_velocity', attitude_reference_mode: 'attitude', vertical_mode: 'depth', vertical_reason: '', source: ['surge', 'sway', 'depth', 'roll_rate', 'pitch_rate', 'yaw_rate'], active: [true, true, true, true, true, true], reason: Array(6).fill('tracking'), rpm_active: false, rpm_reason: '' };
  gcs.pause(); gcs.publish('/medusa02/inner_loop/status', status);
  await expect(telemetry.getByText('Fallback mode', { exact: true })).toBeVisible();
  await telemetry.screenshot({ path: '/tmp/polar-inner-loop-filtered.png' });
  await telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' }).click();
  await expect.poll(() => telemetry.boundingBox()).toEqual(compact);
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  await expect(telemetry.getByRole('region', { name: / plot$/ })).toHaveCount(1);
  expect(gcs.connections()).toBe(1);
});

test('compact toolbar and expanded charts remain reachable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { telemetry } = await openTelemetry(page);
  for (const button of ['Pause vehicle', 'Stop vehicle', 'Dive vehicle', 'Vehicle camera', 'Vehicle settings for medusa02', 'Expand vehicle telemetry', 'Close vehicle telemetry']) {
    await expect(telemetry.getByRole('button', { name: button, exact: true })).toBeInViewport();
  }
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  await telemetry.getByRole('region', { name: 'Yaw rate · r plot', exact: true }).scrollIntoViewIfNeeded();
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-telemetry-mobile-preview.png' });
  await telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' }).click();
  await expect(telemetry.getByRole('button', { name: 'Stop vehicle', exact: true })).toBeInViewport();
  await page.setViewportSize({ width: 320, height: 844 });
  await expect(telemetry.getByRole('button', { name: 'Dive vehicle', exact: true })).toBeInViewport();
  await expect(telemetry.getByRole('button', { name: 'Close vehicle telemetry', exact: true })).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
