import { expect, test } from '@playwright/test';
import type { Locator, Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

const idle = { state: 'idle', mode: 'idle', reference_active: false, reached: false, target: null, message: 'No vertical command' };
type Report = { state: string; mode: string; reference_active: boolean; reached: boolean; target: number | null; message: string };

async function setup(page: Page) {
  let server: WebSocketRoute;
  let connected = false, paused = false, connections = 0;
  let outcome: { success: boolean; message: string } | null = { success: true, message: 'Vertical mode accepted' };
  const reports: Record<string, Report> = { myellow0: { ...idle }, mred1: { ...idle } };
  const calls: Record<string, unknown>[] = [];
  const operations: Record<string, unknown>[] = [];
  const ids = Object.keys(reports);
  const publish = () => {
    if (!connected || paused || page.isClosed()) return;
    ids.forEach((id, index) => {
      server.send(JSON.stringify({ op: 'publish', topic: `/${id}/nav/filter/state`, msg: testVehicles[index].navigation }));
      server.send(JSON.stringify({ op: 'publish', topic: `/${id}/planning/vertical_status`, msg: reports[id] }));
    });
  };
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket; connected = true; connections++;
    socket.onClose(() => { if (server === socket) connected = false; });
    socket.onMessage((raw) => {
      const request: Record<string, unknown> = JSON.parse(raw.toString());
      operations.push(request);
      if (request.op === 'call_service' && request.service === '/rosapi/topics') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
        topics: ids.flatMap((id) => [`/${id}/nav/filter/state`, `/${id}/planning/vertical_status`]),
        types: ids.flatMap(() => ['farol2_interfaces/msg/NavigationState', 'farol2_planning/msg/VerticalManagerStatus']),
      } }));
      else if (request.op === 'call_service') {
        calls.push(request);
        if (outcome) socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: outcome }));
      }
    });
  });
  const timer = setInterval(publish, 200);
  page.once('close', () => clearInterval(timer));
  await page.goto('/');
  await page.getByRole('button', { name: 'Select myellow0 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for myellow0', exact: true });
  await expect(telemetry.getByRole('button', { name: 'Dive vehicle', exact: true })).toBeEnabled();
  return { telemetry, calls, operations, connections: () => connections,
    report: (id: string, value: Report) => { reports[id] = value; publish(); },
    pause: (value: boolean) => { paused = value; },
    outcome: (value: typeof outcome) => { outcome = value; },
    reply: (index: number, success: boolean) => server.send(JSON.stringify({ op: 'service_response', id: calls[index].id, result: true, values: { success, message: 'Vertical mode accepted' } })),
    disconnect: () => { connected = false; server.close({ code: 1011, reason: 'Dive connection check' }); },
  };
}

async function holdMouse(page: Page, button: Locator, durationMs = 2200) {
  const bounds = (await button.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(durationMs);
  await page.mouse.up();
}

test('depth dive requires a full hold and repeated dive/surface cycles accept released-control completion', async ({ page }) => {
  const peer = await setup(page);
  expect((await peer.telemetry.boundingBox())!.width).toBe(370);
  await peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Dive · myellow0', exact: true });
  await dialog.getByLabel('Target depth (m)', { exact: true }).fill('2.5');
  const confirm = dialog.getByRole('button', { name: 'Hold to confirm dive' });
  await expect(dialog).toHaveCSS('width', '420px');
  await expect(confirm).toHaveCSS('min-height', '48px');
  await dialog.screenshot({ path: '/tmp/polar-dive-dialog.png' });
  await confirm.click();
  await holdMouse(page, confirm, 350);
  expect(peer.calls).toHaveLength(0);
  await holdMouse(page, confirm);
  await expect(dialog).toHaveCount(0);
  expect(peer.calls).toHaveLength(1);
  expect(peer.calls[0]).toMatchObject({ service: '/myellow0/planning/dive_to_depth', type: 'farol2_planning/srv/DiveToDepth', args: { depth: 2.5 } });
  await expect(peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true })).toBeVisible();
  peer.report('myellow0', { ...idle, state: 'tracking', mode: 'depth', reference_active: true, target: 2.5 });
  const surface = peer.telemetry.getByRole('button', { name: 'Surface vehicle', exact: true });
  await expect(surface).toBeEnabled();
  await peer.telemetry.screenshot({ path: '/tmp/polar-surface-toolbar.png' });
  await surface.click();
  await expect.poll(() => peer.calls.length).toBe(2);
  expect(peer.calls[1]).toMatchObject({ service: '/myellow0/planning/surface', type: 'std_srvs/srv/Trigger', args: {} });
  peer.report('myellow0', { ...idle, state: 'tracking', mode: 'depth', reference_active: true, target: 0 });
  await expect(surface).toBeVisible();
  const completed = { ...idle, state: 'reached', reached: true, message: 'Surface reached; vertical control released' };
  peer.report('myellow0', completed);
  const dive = peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true });
  await expect(dive).toBeEnabled();
  await expect(page.getByText('Ignored invalid vertical-manager status from myellow0.', { exact: true })).toHaveCount(0);
  await peer.telemetry.screenshot({ path: '/tmp/polar-dive-after-surface.png' });
  await dive.click();
  await dialog.getByLabel('Target depth (m)', { exact: true }).fill('3');
  await holdMouse(page, dialog.getByRole('button', { name: 'Hold to confirm dive' }));
  await expect(dialog).toHaveCount(0);
  expect(peer.calls).toHaveLength(3);
  expect(peer.calls[2]).toMatchObject({ service: '/myellow0/planning/dive_to_depth', type: 'farol2_planning/srv/DiveToDepth', args: { depth: 3 } });
  peer.report('myellow0', { ...idle, state: 'tracking', mode: 'depth', reference_active: true, target: 3 });
  await surface.click();
  await expect.poll(() => peer.calls.length).toBe(4);
  expect(peer.calls[3]).toMatchObject({ service: '/myellow0/planning/surface', type: 'std_srvs/srv/Trigger', args: {} });
  peer.report('myellow0', completed);
  await expect(dive).toBeEnabled();
  expect(peer.operations.some(({ op }) => op === 'publish' || op === 'advertise')).toBe(false);
});

test('altitude validation, keyboard holding, rejection, and the dialog work on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const peer = await setup(page);
  await peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Dive · myellow0', exact: true });
  await dialog.getByRole('radio', { name: 'Altitude', exact: true }).check();
  const target = dialog.getByLabel('Target altitude (m)', { exact: true });
  const confirm = dialog.getByRole('button', { name: 'Hold to confirm dive' });
  for (const value of ['0', '-1']) { await target.fill(value); await expect(confirm).toBeDisabled(); }
  await target.fill('3.75');
  await target.press('Enter');
  expect(peer.calls).toHaveLength(0);
  await dialog.screenshot({ path: '/tmp/polar-dive-mobile.png' });
  const bounds = (await dialog.boundingBox())!;
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  peer.outcome({ success: false, message: 'Vertical mode unavailable for this vehicle' });
  await confirm.focus();
  await page.keyboard.down('Space');
  await page.waitForTimeout(300);
  await page.keyboard.up('Space');
  expect(peer.calls).toHaveLength(0);
  await page.keyboard.down('Space');
  await page.waitForTimeout(2200);
  await page.keyboard.up('Space');
  await expect(dialog.getByRole('alert')).toContainText('Vertical mode unavailable');
  await expect(target).toHaveValue('3.75');
  expect(peer.calls[0]).toMatchObject({ service: '/myellow0/planning/dive_to_altitude', type: 'farol2_planning/srv/DiveToAltitude', args: { altitude: 3.75 } });
  peer.outcome({ success: true, message: 'Altitude accepted' });
  await confirm.focus();
  await page.keyboard.down('Enter');
  await page.waitForTimeout(2200);
  await page.keyboard.up('Enter');
  await expect(dialog).toHaveCount(0);
  expect(peer.calls).toHaveLength(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('leaving the hold button, blur, editing the target, and closing cancel the hold', async ({ page }) => {
  const peer = await setup(page);
  await peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Dive · myellow0', exact: true });
  const target = dialog.getByLabel('Target depth (m)', { exact: true });
  await target.fill('2');
  const confirm = dialog.getByRole('button', { name: 'Hold to confirm dive' });
  const bounds = (await confirm.boundingBox())!;
  await page.mouse.move(bounds.x + 30, bounds.y + 20);
  await page.mouse.down();
  await page.mouse.move(bounds.x - 20, bounds.y);
  await page.waitForTimeout(2200);
  await page.mouse.up();
  expect(peer.calls).toHaveLength(0);
  await confirm.focus();
  await page.keyboard.down('Space');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(2200);
  await page.keyboard.up('Space');
  expect(peer.calls).toHaveLength(0);
  await page.mouse.move(bounds.x + 30, bounds.y + 20);
  await page.mouse.down();
  await target.fill('4');
  await page.waitForTimeout(2200);
  await page.mouse.up();
  expect(peer.calls).toHaveLength(0);
  await confirm.focus();
  await page.keyboard.down('Space');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(2200);
  await page.keyboard.up('Space');
  await expect(dialog).toHaveCount(0);
  expect(peer.calls).toHaveLength(0);
});

test('freshness loss cancels a hold and recovery requires another explicit confirmation', async ({ page }) => {
  const peer = await setup(page);
  peer.pause(true);
  await page.waitForTimeout(4100);
  await peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Dive · myellow0', exact: true });
  await dialog.getByLabel('Target depth (m)', { exact: true }).fill('2');
  const confirm = dialog.getByRole('button', { name: 'Hold to confirm dive' });
  await holdMouse(page, confirm);
  await expect(confirm).toBeDisabled();
  expect(peer.calls).toHaveLength(0);
  peer.pause(false);
  await expect(confirm).toBeEnabled();
  expect(peer.calls).toHaveLength(0);
  await holdMouse(page, confirm);
  await expect(dialog).toHaveCount(0);
  expect(peer.calls).toHaveLength(1);
});

test('pending requests do not duplicate or replay after disconnect, and late replies do not close a failed dialog', async ({ page }) => {
  const peer = await setup(page);
  peer.outcome(null);
  await peer.telemetry.getByRole('button', { name: 'Dive vehicle', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Dive · myellow0', exact: true });
  await dialog.getByLabel('Target depth (m)', { exact: true }).fill('2');
  const confirm = dialog.getByRole('button', { name: 'Hold to confirm dive' });
  await holdMouse(page, confirm);
  await expect(confirm).toBeDisabled();
  expect(peer.calls).toHaveLength(1);
  await expect(dialog.getByRole('alert')).toContainText('may have executed', { timeout: 7000 });
  peer.reply(0, true);
  await expect(dialog).toBeVisible();
  await expect(confirm).toBeEnabled();
  const connections = peer.connections();
  peer.disconnect();
  await expect(confirm).toBeDisabled();
  await expect.poll(peer.connections, { timeout: 5000 }).toBeGreaterThan(connections);
  await expect(confirm).toBeEnabled();
  expect(peer.calls).toHaveLength(1);
  peer.outcome({ success: true, message: 'Depth accepted' });
  await holdMouse(page, confirm);
  await expect(dialog).toHaveCount(0);
  expect(peer.calls).toHaveLength(2);
});

test('a dive reported by another client exposes Surface for that vehicle even with stale navigation', async ({ page }) => {
  const peer = await setup(page);
  peer.report('mred1', { ...idle, state: 'reached', mode: 'altitude', reference_active: true, reached: true, target: 3 });
  peer.pause(true);
  await page.waitForTimeout(6000);
  await page.getByRole('button', { name: 'Select mred1 on map' }).click();
  const other = page.getByRole('region', { name: 'Telemetry for mred1', exact: true });
  await expect(other.getByRole('img', { name: 'Vehicle telemetry · Stale', exact: true })).toBeVisible();
  const surface = other.getByRole('button', { name: 'Surface vehicle', exact: true });
  await expect(surface).toBeEnabled();
  await surface.click();
  await expect.poll(() => peer.calls.length).toBe(1);
  expect(peer.calls[0]).toMatchObject({ service: '/mred1/planning/surface', type: 'std_srvs/srv/Trigger', args: {} });
});
