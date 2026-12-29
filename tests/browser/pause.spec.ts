import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

const TOPIC = '/myellow0/pause_status';

async function setup(page: Page) {
  let server: WebSocketRoute;
  let outcome: { success: boolean; message: string } | null = { success: true, message: 'Succesfully unpaused' };
  const messages: Record<string, unknown>[] = [];
  const ids = ['myellow0', 'mred1'];
  let services = ['/myellow0/unpause', '/mred1/path_following/Start'];
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    socket.onMessage((raw) => {
      const request: Record<string, unknown> = JSON.parse(raw.toString());
      messages.push(request);
      if (request.op === 'call_service' && request.service === '/rosapi/topics') {
        // Farol2 listens to pause_status everywhere, but only myellow0 has a driver that can pause.
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
          topics: [...ids.map((id) => `/${id}/nav/filter/state`), ...ids.map((id) => `/${id}/pause_status`)],
          types: [...ids.map(() => 'farol2_interfaces/msg/NavigationState'), ...ids.map(() => 'std_msgs/msg/Bool')],
        } }));
      } else if (request.op === 'call_service' && request.service === '/rosapi/services') {
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: { services } }));
      } else if (request.op === 'call_service') {
        socket.send(JSON.stringify(outcome
          ? { op: 'service_response', id: request.id, result: true, values: outcome }
          : { op: 'service_response', id: request.id, result: false, values: 'Service does not exist' }));
      } else if (request.op === 'subscribe') {
        const index = ids.findIndex((id) => request.topic === `/${id}/nav/filter/state`);
        if (index >= 0) socket.send(JSON.stringify({ op: 'publish', topic: request.topic, msg: testVehicles[index].navigation }));
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Select myellow0 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for myellow0', exact: true });
  return {
    telemetry, status: telemetry.getByLabel('Vehicle pause status'), dialog: page.getByRole('dialog', { name: 'Unpause · myellow0' }),
    pause: telemetry.getByRole('button', { name: 'Pause vehicle', exact: true }),
    unpause: telemetry.getByRole('button', { name: 'Unpause vehicle', exact: true }),
    report: (paused: boolean) => server.send(JSON.stringify({ op: 'publish', topic: TOPIC, msg: { data: paused } })),
    answer: (next: typeof outcome) => { outcome = next; },
    stopDriver: () => { services = services.filter((service) => service !== '/myellow0/unpause'); },
    pauses: () => messages.filter(({ op }) => op === 'publish'),
    calls: () => messages.filter(({ op, service }) => op === 'call_service' && !String(service).startsWith('/rosapi/')),
    messages, disconnect: () => server.close({ code: 1011, reason: 'Pause reconnect check' }),
  };
}

test('Unpause asks first, then calls the service once; Pause publishes at once', async ({ page }) => {
  const peer = await setup(page);
  await expect(peer.status).toHaveText('Unknown');
  peer.report(true);
  await expect(peer.status).toHaveText('Paused');
  await peer.unpause.click();
  await expect(peer.dialog).toContainText('Put every throttle lever at zero first.');
  await expect(peer.dialog).toContainText('If a mission is active, the vehicle continues it at once.');
  await page.screenshot({ path: '/tmp/polar-unpause-dialog.png' });
  expect(peer.calls()).toHaveLength(0);
  await peer.dialog.getByRole('button', { name: 'Unpause', exact: true }).click();
  await expect(peer.dialog).toHaveCount(0);
  expect(peer.calls()).toMatchObject([{ service: '/myellow0/unpause', type: 'std_srvs/srv/Trigger', args: {} }]);
  // The service answer is enough, even if the driver's own message is lost.
  await expect(peer.status).toHaveText('Unpaused');
  expect(peer.pauses()).toHaveLength(0);

  await peer.pause.click();
  await expect.poll(() => peer.pauses()).toMatchObject([{ topic: TOPIC, msg: { data: true } }]);
  await expect(peer.dialog).toHaveCount(0);
  await expect(page.getByRole('status').filter({ hasText: 'pause sent to rosbridge' })).toContainText('The mission is not stopped.');
  const advertised = peer.messages.findIndex(({ op, topic }) => op === 'advertise' && topic === TOPIC);
  expect(advertised).toBeGreaterThanOrEqual(0);
  expect(advertised).toBeLessThan(peer.messages.findIndex(({ service }) => service === '/myellow0/unpause'));
});

test('a refused or failed unpause stays paused and shows why', async ({ page }) => {
  const peer = await setup(page);
  peer.report(true);
  await peer.unpause.click();
  peer.answer({ success: false, message: 'not possible to unpause, levers are still in control' });
  await peer.dialog.getByRole('button', { name: 'Unpause', exact: true }).click();
  await expect(peer.dialog.getByRole('alert')).toHaveText('not possible to unpause, levers are still in control');
  peer.answer(null);
  await peer.dialog.getByRole('button', { name: 'Unpause', exact: true }).click();
  await expect(peer.dialog.getByRole('alert')).toHaveText('Rosbridge rejected the service call.');
  await peer.dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(peer.status).toHaveText('Paused');
  expect(peer.calls()).toHaveLength(2);
  expect(peer.pauses()).toHaveLength(0);
});

test('an unknown state offers both, a lever takeover shows up, and nothing is replayed on reconnect', async ({ page }) => {
  const peer = await setup(page);
  await expect(peer.status).toHaveText('Unknown');
  await peer.pause.click();
  await expect(peer.dialog).toContainText('Polar has not received the pause state yet.');
  await peer.dialog.getByRole('button', { name: 'Pause', exact: true }).click();
  await expect.poll(() => peer.pauses().length).toBe(1);
  peer.report(false);
  await expect(peer.status).toHaveText('Unpaused');
  peer.report(true);
  await expect(peer.unpause).toBeEnabled();
  peer.disconnect();
  await expect(peer.telemetry.getByRole('button', { name: 'Pause vehicle', exact: true })).toBeDisabled();
  await expect(peer.status).toHaveText('Unknown', { timeout: 8000 });
  expect(peer.pauses()).toHaveLength(1);
  expect(peer.calls()).toHaveLength(0);
});

test('Pause is disabled once the driver that can pause stops', async ({ page }) => {
  const peer = await setup(page);
  peer.report(false);
  await expect(peer.pause).toBeEnabled();
  peer.stopDriver();
  await expect(peer.telemetry.getByRole('button', { name: /^(Pause|Unpause) vehicle$/ })).toBeDisabled({ timeout: 8000 });
});

test('a vehicle whose driver cannot pause has the button disabled', async ({ page }) => {
  await setup(page);
  await page.getByRole('button', { name: 'Select mred1 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for mred1', exact: true });
  await expect(telemetry.getByRole('button', { name: 'Pause vehicle', exact: true })).toBeDisabled();
  await expect(telemetry.getByLabel('Vehicle pause status')).toHaveCount(0);
});
