import { expect, test } from '@playwright/test';
import type { Page, WebSocketRoute } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';

const V = '/magicelectric0';
type Message = Record<string, unknown> & { topic?: string; msg?: Record<string, unknown> };

async function setup(page: Page, { supported = true } = {}) {
  let headingDeg = 355;
  let server: WebSocketRoute;
  const messages: Message[] = [];
  const ids = ['magicelectric0', 'mred1'];
  const send = (topic: string, msg: object) => server.send(JSON.stringify({ op: 'publish', topic, msg }));
  let live: ReturnType<typeof setInterval> | undefined;
  await page.routeWebSocket('ws://127.0.0.1:9090', (socket) => {
    server = socket;
    clearInterval(live);
    let tick = 0;
    live = setInterval(() => ids.forEach((id, index) => {
      const navigation = testVehicles[index].navigation!;
      send(`/${id}/nav/filter/state`, { ...navigation, attitude: { ...navigation.attitude, yaw: headingDeg }, header: { ...navigation.header, stamp: { sec: ++tick, nanosec: 0 } } });
    }), 500);
    socket.onClose(() => clearInterval(live));
    socket.onMessage((raw) => {
      const request: Message = JSON.parse(raw.toString());
      messages.push(request);
      const answer = (values: object) => socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values }));
      if (request.service === '/rosapi/topics') {
        answer({ topics: [...ids.map((id) => `/${id}/nav/filter/state`), `${V}/pause_status`, `${V}/inner_loop/status`],
          types: [...ids.map(() => 'farol2_interfaces/msg/NavigationState'), 'std_msgs/msg/Bool', 'farol2_inner_loop/msg/InnerLoopStatus'] });
      } else if (request.service === '/rosapi/services') answer({ services: [`${V}/unpause`] });
      else if (request.service === '/rosapi/subscribers') answer({ subscribers: supported ? [`${V}/actuator_allocation`] : [] });
      else if (request.service === `${V}/unpause`) answer({ success: true, message: 'ok' });
      else if (request.op === 'subscribe' && request.topic === `${V}/mission_status`) send(`${V}/mission_status`, { data: 0 });
      // rosbridge hands a client its own messages back, like any other subscriber's.
      else if (request.op === 'publish' && request.topic === `${V}/mission_status`) send(`${V}/mission_status`, request.msg!);
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Select magicelectric0 on map' }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for magicelectric0', exact: true });
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  const tab = telemetry.getByRole('button', { name: 'Pre-checks', exact: true });
  await tab.click();
  const panel = telemetry.getByRole('region', { name: 'Pre-checks', exact: true });
  const sent = (topic: string) => messages.filter((message) => message.op === 'publish' && message.topic === V + topic).map(({ msg }) => msg);
  return {
    telemetry, panel, send, messages, disconnect: () => server.close({ code: 1011, reason: 'Pre-check disconnect' }),
    start: panel.getByRole('button', { name: 'Start pre-check' }), end: panel.getByRole('button', { name: 'End pre-check' }),
    rudder: panel.getByRole('region', { name: 'Rudder', exact: true }), propellers: panel.getByRole('region', { name: 'Propellers', exact: true }),
    innerLoop: panel.getByRole('region', { name: 'Inner loop', exact: true }), turnTo: (deg: number) => { headingDeg = deg; },
    // Holds the button of a card until the returned function is called.
    hold: async (card: 'Rudder' | 'Propellers' | 'Inner loop', preset?: string) => {
      const region = panel.getByRole('region', { name: card, exact: true });
      if (preset) await region.getByRole('button', { name: preset, exact: true }).click();
      await region.getByRole('button', { name: /^Hold to/ }).hover();
      await page.mouse.down();
      return () => page.mouse.up();
    },
    check: (label: string) => panel.getByRole('listitem').filter({ hasText: label }),
    surge: () => sent('/inner_loop/ref/velocity'), heading: () => sent('/inner_loop/ref/attitude'),
    mission: () => sent('/mission_status').map((msg) => msg!.data),
    rpm: () => sent('/allocation/pre_check/rpm').map((msg) => msg!.rpm), angle: () => sent('/allocation/pre_check/control_surface_angle').map((msg) => msg!.angle),
  };
}

test('drives the actuators, sees the takeover and handback, and needs a new command afterwards', async ({ page }) => {
  const peer = await setup(page);
  peer.send(`${V}/pause_status`, { data: false });
  await expect(peer.panel.getByLabel('Control owner')).toHaveText('Computer');
  await expect(peer.rudder.getByRole('button', { name: /^Hold/ })).toBeDisabled();
  await peer.start.click();
  await expect(peer.panel.getByLabel('Pre-check mission status')).toHaveText('Pre-check · 9');
  expect(peer.mission()).toEqual([9]);
  await page.waitForTimeout(300);
  // Starting moves nothing by itself.
  expect(peer.rpm()).toHaveLength(0);
  expect(peer.angle()).toHaveLength(0);

  // Choosing a value sends nothing.
  await peer.rudder.getByRole('button', { name: '-15' }).click();
  await page.waitForTimeout(250);
  expect(peer.angle()).toHaveLength(0);
  const releaseRudder = await peer.hold('Rudder', '+15');
  await expect.poll(() => peer.angle().length).toBeGreaterThan(4);
  expect(peer.angle().at(-1)).toEqual([15]);
  peer.send(`${V}/sensor/control_surface_angle`, { angle: [14] });
  await expect(peer.rudder.getByLabel('Rudder measured')).toHaveText('14.0°');
  await expect(peer.check('Rudder follows to starboard')).toContainText('passed');
  await expect(peer.check('Rudder follows to port')).toContainText('not yet');
  await releaseRudder();
  // Letting go sends the measured angle once, and then nothing.
  await expect.poll(() => peer.angle().at(-1)).toEqual([14]);
  const angles = peer.angle().length;
  await page.waitForTimeout(300);
  expect(peer.angle()).toHaveLength(angles);

  await peer.propellers.getByLabel('Propellers', { exact: true }).selectOption('port');
  await peer.propellers.getByRole('spinbutton').fill('5000');
  await expect(peer.propellers.getByRole('button', { name: /^Hold/ })).toBeDisabled();
  await expect(peer.propellers.getByRole('alert')).toContainText('from -1000 to 1000 RPM');
  expect(peer.rpm()).toHaveLength(0);
  await peer.hold('Propellers', '+660');
  await expect.poll(() => peer.rpm().at(-1)).toEqual([660, 0]);
  peer.send(`${V}/sensor/thruster_rpm`, { rpm: [655, 0] });
  await expect(peer.check('Port propeller follows')).toContainText('passed');
  await expect(peer.check('Starboard propeller follows')).toContainText('not yet');
  await page.screenshot({ path: '/tmp/polar-pre-checks.png' });

  peer.send(`${V}/pause_status`, { data: true });
  await expect(peer.panel.getByLabel('Control owner')).toHaveText('Levers');
  await expect(peer.panel.getByLabel('Lever takeovers')).toHaveText('1');
  await expect(peer.rudder.getByRole('button', { name: /^Hold/ })).toBeDisabled();
  await expect.poll(() => peer.rpm().at(-1)).toEqual([0, 0]);
  await page.waitForTimeout(150);
  const [rpmCount, angleCount] = [peer.rpm().length, peer.angle().length];
  // Control comes back while the button is still held down: it must be pressed again.
  peer.send(`${V}/pause_status`, { data: false });
  await expect(peer.panel.getByLabel('Control owner')).toHaveText('Computer');
  await page.waitForTimeout(300);
  expect(peer.rpm()).toHaveLength(rpmCount);
  await page.mouse.up();
  peer.send(`${V}/pause_status`, { data: true });
  await peer.panel.getByRole('button', { name: 'Unpause…' }).click();
  await page.getByRole('dialog', { name: 'Unpause · magicelectric0' }).getByRole('button', { name: 'Unpause', exact: true }).click();
  await expect(peer.check('The computer takes it back')).toContainText('passed');
  await page.waitForTimeout(300);
  expect([peer.rpm().length, peer.angle().length]).toEqual([rpmCount, angleCount]);

  // Polar's own Pause is not a takeover.
  await peer.telemetry.getByRole('button', { name: 'Pause vehicle', exact: true }).click();
  peer.send(`${V}/pause_status`, { data: true });
  await expect(peer.panel.getByLabel('Control owner')).toHaveText('Levers');
  await expect(peer.panel.getByLabel('Lever takeovers')).toHaveText('2');
  await peer.end.click();
  await expect.poll(() => peer.mission()).toEqual([9, 0]);
});

test('leaving the tab, or Stop, ends it; a mission that takes over is not stopped', async ({ page }) => {
  const peer = await setup(page);
  peer.send(`${V}/pause_status`, { data: false });
  await peer.start.click();
  await peer.hold('Propellers', '+330');
  await expect.poll(() => peer.rpm().at(-1)).toEqual([330, 330]);
  // Leave with the button still held.
  await peer.telemetry.getByRole('button', { name: 'Navigation', exact: true }).evaluate((button: HTMLButtonElement) => button.click());
  await expect.poll(() => peer.mission()).toEqual([9, 0]);
  const count = peer.rpm().length;
  await page.waitForTimeout(300);
  expect(peer.rpm()).toHaveLength(count);
  await page.mouse.up();

  await peer.telemetry.getByRole('button', { name: 'Pre-checks', exact: true }).click();
  await peer.start.click();
  await expect(peer.panel.getByLabel('Pre-check mission status')).toHaveText('Pre-check · 9');
  await page.waitForTimeout(200);
  peer.send(`${V}/mission_status`, { data: 6 });
  await expect(peer.panel.getByRole('alert')).toContainText('left the pre-check mode');
  await expect(peer.start).toBeDisabled();
  expect(peer.mission()).toEqual([9, 0, 9]);

  await peer.telemetry.getByRole('button', { name: 'Stop vehicle', exact: true }).click();
  await expect(peer.start).toBeEnabled();
  await peer.start.click();
  await page.waitForTimeout(200);
  await peer.telemetry.getByRole('button', { name: 'Stop vehicle', exact: true }).click();
  await expect(peer.panel.getByRole('alert')).toContainText('left the pre-check mode');
});

test('propellers stop on release, on lost focus and on key release', async ({ page }) => {
  const peer = await setup(page);
  peer.send(`${V}/pause_status`, { data: false });
  await peer.start.click();
  const button = peer.propellers.getByRole('button', { name: /^(Hold|Sending)/ });
  const stopped = async () => {
    await expect(button).toHaveText('Hold to send 330 RPM');
    await expect.poll(() => peer.rpm().at(-1)).toEqual([0, 0]);
    const count = peer.rpm().length;
    await page.waitForTimeout(300);
    expect(peer.rpm()).toHaveLength(count);
  };
  const running = () => expect.poll(() => peer.rpm().at(-1)).toEqual([330, 330]);
  const release = await peer.hold('Propellers');
  await running();
  await page.screenshot({ path: '/tmp/polar-pre-checks-hold.png' });
  // Still held after leaving the button: letting go anywhere stops it.
  await page.mouse.move(5, 5);
  await running();
  await release();
  await stopped();
  await peer.hold('Propellers');
  await running();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await stopped();
  await page.mouse.up();
  await button.focus();
  await page.keyboard.down(' ');
  await running();
  await page.keyboard.up(' ');
  await stopped();
});

test('the inner loop gets surge and heading only while its button is held', async ({ page }) => {
  const peer = await setup(page);
  peer.send(`${V}/pause_status`, { data: false });
  await peer.start.click();
  const button = peer.innerLoop.getByRole('button', { name: /^(Hold|Sending)/ });
  await expect(peer.innerLoop).toContainText('not reporting its status');
  await expect(button).toBeDisabled();
  // Holding a speed while moored would wind the propellers up.
  peer.send(`${V}/inner_loop/status`, { velocity_mode: 'velocity_water_2d', attitude_reference_mode: 'attitude' });
  await expect(peer.innerLoop).toContainText('open-loop surge');
  await expect(button).toBeDisabled();
  peer.send(`${V}/inner_loop/status`, { velocity_mode: 'open_loop', attitude_reference_mode: 'attitude' });
  await expect(button).toBeEnabled();
  await expect(peer.innerLoop.getByLabel('Heading', { exact: true })).toHaveText('355.0° / —°');
  await peer.innerLoop.getByRole('group', { name: 'Surge reference' }).getByRole('button', { name: '+30' }).click();
  await peer.innerLoop.getByRole('group', { name: 'Heading change reference' }).getByRole('spinbutton').fill('10');
  await page.waitForTimeout(250);
  expect([peer.surge(), peer.heading(), peer.mission()]).toEqual([[], [], [9]]);

  const release = await peer.hold('Inner loop');
  await expect.poll(() => peer.heading().length).toBeGreaterThan(4);
  // The heading target is fixed when the button is pressed, and wraps through north.
  expect(peer.surge().at(-1)).toEqual({ x: .3, y: 0, z: 0 });
  expect(peer.heading().at(-1)).toEqual({ x: 0, y: 0, z: 5 });
  expect(peer.mission()).toEqual([9, 10]);
  // The references are already there when the inner loop starts.
  const order = peer.messages.filter(({ op }) => op === 'publish').map(({ topic, msg }) => [topic, msg?.data]);
  expect(order.findIndex(([, data]) => data === 10)).toBeGreaterThan(order.findIndex(([topic]) => topic === `${V}/inner_loop/ref/attitude`));
  expect([peer.rpm(), peer.angle()]).toEqual([[], []]);
  await page.waitForTimeout(600);
  peer.send(`${V}/allocation/rpm_command`, { rpm: [660, 660] });
  peer.send(`${V}/allocation/control_surface_angle`, { angle: [48] });
  peer.send(`${V}/sensor/thruster_rpm`, { rpm: [655, 650] });
  peer.send(`${V}/sensor/control_surface_angle`, { angle: [29] });
  await expect(peer.innerLoop.getByLabel('Inner loop port RPM')).toHaveText('660 / 655');
  await expect(peer.check('Surge command turns both propellers')).toContainText('passed');
  await expect(peer.check('Heading command turns the rudder')).toContainText('passed');
  await expect(peer.check('The boat turns to the new heading')).toContainText('not yet');
  await page.screenshot({ path: '/tmp/polar-pre-checks-inner-loop.png' });
  peer.turnTo(4);
  await expect(peer.check('The boat turns to the new heading')).toContainText('passed');
  expect(peer.heading().at(-1)).toEqual({ x: 0, y: 0, z: 5 });

  await release();
  await expect.poll(() => peer.mission()).toEqual([9, 10, 9]);
  expect(peer.surge().at(-1)).toEqual({ x: 0, y: 0, z: 0 });
  const count = peer.surge().length;
  await page.waitForTimeout(300);
  expect(peer.surge()).toHaveLength(count);
  await expect(peer.panel.getByRole('button', { name: 'End pre-check' })).toBeVisible();

  // A lever takeover stops it, and leaving the tab with the button held goes straight to idle.
  await peer.hold('Inner loop');
  await expect.poll(() => peer.mission().at(-1)).toBe(10);
  peer.send(`${V}/pause_status`, { data: true });
  await expect.poll(() => peer.mission()).toEqual([9, 10, 9, 10, 9]);
  await page.mouse.up();
  peer.send(`${V}/pause_status`, { data: false });
  await peer.hold('Inner loop');
  await expect.poll(() => peer.mission().at(-1)).toBe(10);
  await peer.telemetry.getByRole('button', { name: 'Navigation', exact: true }).evaluate((tab: HTMLButtonElement) => tab.click());
  await expect.poll(() => peer.mission().slice(-2)).toEqual([10, 0]);
  await page.mouse.up();
});

test('a lost connection ends it and nothing is sent again after reconnecting', async ({ page }) => {
  const peer = await setup(page);
  peer.send(`${V}/pause_status`, { data: false });
  await peer.start.click();
  await peer.hold('Propellers', '+330');
  await expect.poll(() => peer.rpm().length).toBeGreaterThan(2);
  peer.disconnect();
  await expect(peer.panel.getByRole('alert')).toContainText('connection was lost');
  const count = peer.messages.filter(({ op }) => op === 'publish').length;
  await expect(peer.start).toBeEnabled({ timeout: 8000 });
  expect(peer.messages.filter(({ op }) => op === 'publish')).toHaveLength(count);
});

test('an older Farol2 without the mode is refused, and other vehicles have no tab', async ({ page }) => {
  const peer = await setup(page, { supported: false });
  await peer.start.click();
  await expect(peer.panel.getByRole('alert')).toContainText('no pre-check mode');
  expect(peer.mission()).toHaveLength(0);
  await peer.telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' }).click();
  await page.getByRole('button', { name: 'Select mred1 on map' }).click();
  const other = page.getByRole('region', { name: 'Telemetry for mred1', exact: true });
  await other.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  await expect(other.getByRole('button', { name: 'Camera', exact: true })).toBeVisible();
  await expect(other.getByRole('button', { name: 'Pre-checks', exact: true })).toHaveCount(0);
});
