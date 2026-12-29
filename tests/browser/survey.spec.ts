import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { testVehicles } from '../fixtures/vehicles';
import { cpfGainKeys, isCpfRequest } from '../../shared/cpf';
import type { CpfRequest } from '../../shared/cpf';
import { readSurveyDocuments } from '../../src/survey/surveyPlan';

const panelFor = (page: Page) => page.getByRole('region', { name: 'Survey planner', exact: true });
const pathsFor = (page: Page) => page.getByRole('group', { name: 'Survey paths', exact: true });
async function saved(page: Page) {
  return page.evaluate(() => {
    const workspace = JSON.parse(localStorage.getItem('polar-surveys.v1') ?? '{"plans":[]}');
    return workspace.plans.find((plan: { reference: { id: string } }) => plan.reference.id === workspace.selectedId) ?? null;
  });
}

async function workspacePlans(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('polar-surveys.v1') ?? '{"plans":[]}').plans);
}

async function installSurvey(page: Page, online = true) {
  const actions: CpfRequest[] = [];
  const configReads: string[] = [];
  const published: string[] = [];
  let generation = 'survey-test';
  let rejectId: string | null = null;
  const gains = new Map(testVehicles.map(vehicle => [vehicle.id, [.01, .001, .01, 1]]));
  // Each vehicle's latched CPF fleet, as its CPF node publishes it.
  const fleets = new Map(testVehicles.map(vehicle => [vehicle.id, { fleet: '', members: [] as string[], adjacency_matrix: [] as number[] }]));
  let publishFleets = () => {};
  await page.routeWebSocket('ws://127.0.0.1:9090', socket => {
    const subscriptions = new Set<string>();
    const publish = () => { for (const vehicle of online ? testVehicles : []) if (subscriptions.has(`/${vehicle.id}/nav/filter/state`)) socket.send(JSON.stringify({ op: 'publish', topic: `/${vehicle.id}/nav/filter/state`, msg: vehicle.navigation })); };
    publishFleets = () => { for (const [id, msg] of fleets) if (subscriptions.has(`/${id}/cpf/fleet`)) socket.send(JSON.stringify({ op: 'publish', topic: `/${id}/cpf/fleet`, msg })); };
    socket.onMessage(raw => {
      const request = JSON.parse(raw.toString());
      if (request.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: online
        ? { topics: testVehicles.flatMap(vehicle => [`/${vehicle.id}/nav/filter/state`, `/${vehicle.id}/cpf/fleet`]), types: testVehicles.flatMap(() => ['farol2_interfaces/msg/NavigationState', 'farol2_cpf/msg/CpfFleet']) }
        : { topics: [], types: [] } }));
      if (request.op === 'subscribe') { subscriptions.add(request.topic); publish(); publishFleets(); }
      if (request.op === 'publish') published.push(request.topic);
    });
    const timer = setInterval(publish, 1000);
    socket.onClose(() => clearInterval(timer));
  });
  const status = () => ({ generation, cursor: 0, reset: true, nowMs: Date.now(), connection: 'connected', missionStatus: 0, revision: 0, method: null, debugReceivedAtMs: null, debugError: null, services: [], serviceError: null, run: null, samples: [] });
  await page.route('**/api/telemetry/vehicles/*/path-following?*', route => route.fulfill({ json: status() }));
  await page.route('**/api/telemetry/cpf**', async route => {
    if (route.request().method() === 'POST') {
      const body: unknown = route.request().postDataJSON();
      expect(isCpfRequest(body)).toBe(true);
      if (!isCpfRequest(body)) throw new Error('Invalid planner request.');
      actions.push(body);
      if (body.action === 'gains') for (const member of body.members) if (member.vehicleId !== rejectId) {
        const previous = gains.get(member.vehicleId)!;
        gains.set(member.vehicleId, cpfGainKeys.map((key, index) => body.gains?.[key] ?? previous[index]));
      }
      const fleet = body.fleet;
      if (fleet && body.members.every(member => member.vehicleId !== rejectId)) {
        for (const id of fleet.leave) fleets.set(id, { fleet: '', members: [], adjacency_matrix: [] });
        for (const member of body.members) fleets.set(member.vehicleId, { fleet: fleet.name, members: body.members.map(item => item.vehicleId), adjacency_matrix: fleet.topology });
        publishFleets();
      }
      await route.fulfill({ json: { results: [...body.members.map(member => ({ vehicleId: member.vehicleId, success: member.vehicleId !== rejectId, message: member.vehicleId === rejectId ? 'Path service rejected' : 'Acknowledged' })),
        ...(fleet?.leave ?? []).map(vehicleId => ({ vehicleId, success: true, message: 'Left the fleet' }))] } });
    } else {
      const id = new URL(route.request().url()).searchParams.get('vehicle')!;
      configReads.push(id);
      await route.fulfill({ json: { generation, parameters: { values: (gains.get(id) ?? [.01, .001, .01, 1]).map(double_value => ({ type: 3, double_value })) }, status: status() } });
    }
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  const panel = panelFor(page);
  await expect(panel).toBeVisible();
  const minimumPreviewHeight = page.viewportSize()!.width < 700 ? 30 : 100;
  await expect.poll(async () => (await pathsFor(page).locator('polygon.mission-box').boundingBox())?.height ?? 0).toBeGreaterThan(minimumPreviewHeight);
  return { panel, actions, configReads, published, changeSource: () => { generation = 'changed-source'; }, reject: (id: string | null) => { rejectId = id; }, setGains: (id: string, values: number[]) => { gains.set(id, values); } };
}

async function assign(page: Page, count: number) {
  const panel = panelFor(page);
  await panel.getByRole('button', { name: 'Assign vehicles', exact: false }).click();
  for (const vehicle of testVehicles.slice(0, count)) await panel.getByRole('checkbox', { name: vehicle.name, exact: true }).check();
  await expect(pathsFor(page).locator('.mission-drawing')).toHaveCount(count);
}

test('Survey designs offline, keeps the Mission tool intact and saves an ordinary individual JSON mission', async ({ page }) => {
  const { panel, actions, published } = await installSurvey(page, false);
  await expect(panel.getByRole('button', { name: 'Lawnmower', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await panel.getByLabel('Survey name', { exact: true }).fill('Estuary survey');
  await panel.getByRole('button', { name: 'Circle', exact: true }).click();
  const diameter = panel.getByRole('spinbutton', { name: 'Diameter (m)', exact: true });
  await diameter.fill('90'); await diameter.press('Enter');
  await expect.poll(async () => (await saved(page)).reference.width).toBe(90);
  const original = await saved(page);
  await panel.getByRole('button', { name: 'Lawnmower', exact: true }).click();
  await page.screenshot({ path: '/tmp/polar-survey-design.png' });
  await panel.getByRole('button', { name: 'Circle', exact: true }).click();
  const downloadEvent = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save survey', exact: true }).click();
  const download = await downloadEvent;
  const text = await readFile((await download.path())!, 'utf8');
  expect(readSurveyDocuments(text)).toEqual([original]);
  expect(JSON.parse(text).missions[0].type).toBe('individual');
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await expect(panel).toHaveCount(0);
  const mission = page.getByRole('region', { name: 'Mission design tools' });
  await mission.getByLabel('Name', { exact: true }).fill('Original mission');
  const oldMission = await page.evaluate(() => localStorage.getItem('polar-missions-v1'));
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByLabel('Survey name', { exact: true })).toHaveValue('Estuary survey');
  expect(await saved(page)).toEqual(original);
  await panel.getByLabel('Load survey file', { exact: true }).setInputFiles({ name: 'invalid.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"polar-missions","version":99,"missions":[]}') });
  await expect(panel.getByRole('alert')).toContainText('Unsupported');
  expect(await saved(page)).toEqual(original);
  expect(await page.evaluate(() => localStorage.getItem('polar-missions-v1'))).toBe(oldMission);
  await page.reload(); await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByLabel('Survey name', { exact: true })).toHaveValue('Estuary survey');
  expect(actions).toHaveLength(0); expect(published).toHaveLength(0);
});

test('assigning vehicles leaves the survey where it was designed; only Place at vehicles moves it', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await expect(panel.getByRole('button', { name: 'Place at vehicles', exact: true })).toBeEnabled();
  const designed = (await saved(page)).reference;
  await assign(page, 1);
  expect((await saved(page)).reference).toEqual(designed);
  // Swapping the only vehicle for others does not move it either.
  await panel.getByRole('checkbox', { name: testVehicles[0].name, exact: true }).uncheck();
  for (const vehicle of testVehicles.slice(1, 3)) await panel.getByRole('checkbox', { name: vehicle.name, exact: true }).check();
  await expect.poll(async () => (await saved(page)).vehicleIds).toEqual(testVehicles.slice(1, 3).map(vehicle => vehicle.id));
  expect((await saved(page)).reference).toEqual(designed);
  // The uploaded path starts at the first point of the design, not at the vehicle.
  await panel.getByRole('checkbox', { name: testVehicles[2].name, exact: true }).uncheck();
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  const start = designed.segments[0].start;
  const uploaded = JSON.stringify(actions[0].members[0].sections[0]);
  for (const axis of [0, 1]) expect(uploaded).toContain(String(designed.origin[axis] + start[axis]));
  await panel.getByRole('button', { name: 'Design', exact: false }).first().click();
  await panel.getByRole('button', { name: 'Place at vehicles', exact: true }).click();
  await expect.poll(async () => (await saved(page)).reference.origin).not.toEqual(designed.origin);
});

test('one vehicle uploads an acknowledged path and starts and stops PF without reading or starting CPF', async ({ page }) => {
  const { panel, actions, configReads, published } = await installSurvey(page);
  await assign(page, 1);
  await expect(panel).toContainText('Single vehicle survey');
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  expect(actions[0].action).toBe('upload'); expect(actions[0].members).toHaveLength(1);
  await panel.getByRole('button', { name: 'Start survey', exact: false }).click();
  await expect(panel).toContainText('Survey start acknowledged');
  await panel.getByRole('button', { name: 'Stop survey', exact: false }).click();
  await expect.poll(() => actions.map(action => action.action)).toEqual(['upload', 'start-pf', 'stop-pf']);
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  expect(actions.map(action => action.action)).toEqual(['upload', 'start-pf', 'stop-pf']);
  expect(configReads).toHaveLength(0); expect(published).toHaveLength(0);
});

test('one design generates reordered fleet lanes, launches PF then CPF and exposes topology and live gain tuning', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 3);
  await expect(panel).toContainText('10.0 m right'); await expect(panel).toContainText('10.0 m left');
  const before = (await saved(page)).vehicleIds;
  const handle = panel.getByRole('button', { name: `Reorder ${testVehicles[2].name}`, exact: true });
  await handle.focus(); await page.keyboard.press('Home');
  await expect.poll(async () => (await saved(page)).vehicleIds).toEqual([before[2], before[0], before[1]]);
  await page.screenshot({ path: '/tmp/polar-survey-vehicles.png' });
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  expect(actions[0].members.map(member => member.vehicleId)).toEqual([before[2], before[0], before[1]]);
  expect(actions[0].members.every(member => member.sections.length === 5)).toBe(true);
  expect(actions[0].members[0].sections[1].center).toEqual(actions[0].members[2].sections[1].center);
  await panel.getByRole('button', { name: 'Start survey', exact: false }).click();
  await expect(panel).toContainText('Survey start acknowledged');
  expect(actions[1].action).toBe('start-mission'); expect(actions[1].members).toHaveLength(3);
  await page.screenshot({ path: '/tmp/polar-survey-launch.png' });
  await panel.getByRole('button', { name: 'Tune CPF', exact: false }).click();
  const gains = page.getByRole('dialog', { name: 'CPF gain tuning' });
  await gains.getByRole('spinbutton', { name: 'Progress correction', exact: true }).fill('0.02');
  await gains.getByRole('button', { name: 'Apply to 3 vehicles', exact: true }).click();
  await expect(gains.getByText('Updated · readback confirmed', { exact: false })).toHaveCount(3);
  expect(actions[2].action).toBe('gains'); expect(actions[2].gains).toEqual({ k_epsilon: .02 });
  await page.keyboard.press('Escape'); await expect(panel).toBeVisible();
  await panel.locator('.survey-advanced > summary').click();
  // Rows and columns are the vehicles in lane order, named rather than numbered.
  const link = panel.getByRole('checkbox', { name: `${before[2]} uses ${before[0]}`, exact: true });
  await expect(link).toBeChecked(); await link.uncheck();
  await panel.getByRole('button', { name: 'Apply topology', exact: true }).click();
  await expect.poll(() => actions.length).toBe(4);
  expect(actions[3].action).toBe('fleet'); expect(actions[3].fleet).toEqual({ name: 'fleet1', topology: [0, 0, 1, 1, 0, 1, 1, 1, 0], leave: [] });
  await expect(panel).toContainText('Survey start acknowledged'); // Still running after a topology change.
  expect(actions[0].fleet).toEqual({ name: 'fleet1', topology: [0, 1, 1, 1, 0, 1, 1, 1, 0], leave: [] });
});

test('partial uploads and changed ROS sources cannot start a survey; reloading JSON requires a fresh upload', async ({ page }) => {
  const { panel, actions, reject, changeSource } = await installSurvey(page);
  await assign(page, 3);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  reject(testVehicles[1].id);
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel.getByRole('alert')).toContainText('Some vehicles');
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  reject(null);
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  changeSource();
  await panel.getByRole('button', { name: 'Start survey', exact: false }).click();
  await expect(panel.getByRole('alert')).toContainText('ROS source changed');
  expect(actions.map(action => action.action)).toEqual(['upload', 'upload']);
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  await panel.getByRole('button', { name: 'Design', exact: false }).click();
  const downloadEvent = page.waitForEvent('download'); await panel.getByRole('button', { name: 'Save survey', exact: true }).click();
  const download = await downloadEvent; const file = (await download.path())!;
  const text = await readFile(file, 'utf8'); expect(JSON.parse(text).missions[0].type).toBe('cpf');
  const original = await saved(page);
  await panel.getByLabel('Survey name', { exact: true }).fill('Changed survey');
  await panel.getByLabel('Load survey file', { exact: true }).setInputFiles(file);
  await expect.poll(async () => (await saved(page)).reference.name).toBe(original.reference.name);
  const imported = await saved(page);
  expect(imported.reference.id).not.toBe(original.reference.id);
  expect(imported).toEqual({ ...original, reference: { ...original.reference, id: imported.reference.id } });
  expect(await workspacePlans(page)).toHaveLength(2);
  await panel.getByRole('button', { name: 'Launch', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  expect(actions).toHaveLength(3);
});

test('Survey moves and respects sidebar space; Escape retains dimmed paths and empty map clicks dismiss telemetry', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 3);
  const before = (await panel.boundingBox())!;
  const grip = panel.getByRole('button', { name: 'Move survey planner', exact: true });
  await grip.focus(); await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await panel.boundingBox())!.x).toBe(before.x + 10);
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).click();
  const sidebar = page.getByRole('complementary', { name: 'Workspace sidebar' });
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThanOrEqual((await sidebar.boundingBox())!.width);
  await sidebar.locator('.vehicle-select').filter({ hasText: testVehicles[0].name }).click();
  await expect(page.getByRole('region', { name: `Telemetry for ${testVehicles[0].name}`, exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Close sidebar', exact: true }).click();
  const map = (await page.locator('.map').boundingBox())!;
  await page.mouse.click(map.x + map.width * .55, map.y + map.height - 70);
  await expect(page.getByRole('region', { name: `Telemetry for ${testVehicles[0].name}`, exact: true })).toHaveCount(0);
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0);
  await expect(pathsFor(page).locator('.mission-drawing')).toHaveCount(3);
  await expect(pathsFor(page).locator('.mission-drawing').first()).toHaveCSS('opacity', '0.35');
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Review & launch', exact: false })).toBeVisible();
  expect(actions).toHaveLength(0);
});

test('Survey keeps workflow and launch controls reachable on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { panel } = await installSurvey(page);
  await assign(page, 3);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  for (const name of ['Upload survey', 'Start survey', 'Stop survey', 'Tune CPF']) await expect(panel.getByRole('button', { name, exact: false })).toBeInViewport();
  const box = (await panel.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(390); expect(box.y + box.height).toBeLessThanOrEqual(844);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-survey-mobile.png' });
});

test('opening Mission keeps the survey but requires a new upload before Start', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 1);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeEnabled();
  const survey = await saved(page);
  await panel.getByRole('button', { name: 'Close Survey tool', exact: true }).click();
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeEnabled();
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  expect(await saved(page)).toEqual(survey);
  expect(actions.map(action => action.action)).toEqual(['upload']);
});

test('the fleet name is suggested and editable, and vehicles taken out of the survey leave the fleet', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 3);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  const name = panel.getByLabel('Fleet name', { exact: true });
  await expect(name).toHaveValue('fleet1');
  await name.fill('medusas');
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  expect(actions[0].fleet).toEqual({ name: 'medusas', topology: [0, 1, 1, 1, 0, 1, 1, 1, 0], leave: [] });
  await panel.getByRole('button', { name: 'Vehicles', exact: false }).click();
  await expect(panel.locator('.cpf-fleet-tag', { hasText: 'medusas' })).toHaveCount(3);
  await panel.getByRole('checkbox', { name: testVehicles[2].name, exact: true }).uncheck();
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect.poll(() => actions.length).toBe(2);
  expect(actions[1].fleet).toEqual({ name: 'medusas', topology: [0, 1, 1, 0], leave: [testVehicles[2].id] });
});

test('dragging a vehicle reassigns lanes and requires a new upload; Escape cancels the drag', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 3);
  const [first, second, third] = testVehicles.map(vehicle => vehicle.id);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel).toContainText('Survey uploaded · Ready to start');
  await panel.getByRole('button', { name: 'Vehicles', exact: false }).click();
  const original = await saved(page);
  const dragFirstToLast = async () => {
    const last = panel.locator(`[data-cpf-vehicle="${third}"]`); await last.scrollIntoViewIfNeeded();
    const grip = (await panel.getByRole('button', { name: `Reorder ${testVehicles[0].name}`, exact: true }).boundingBox())!, target = (await last.boundingBox())!;
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, target.y + target.height / 2, { steps: 8 });
    await expect.poll(async () => (await saved(page)).vehicleIds).toEqual([second, third, first]);
  };
  await dragFirstToLast();
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(panel).toBeVisible(); expect(await saved(page)).toEqual(original);
  await dragFirstToLast(); await page.mouse.up();
  expect(await saved(page)).toEqual({ ...original, vehicleIds: [second, third, first] });
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  expect(actions).toHaveLength(1);
});

test('mixed fleet gains stay mixed until edited, and a rejected update keeps the edit', async ({ page }) => {
  const { panel, actions, reject, setGains } = await installSurvey(page);
  setGains(testVehicles[2].id, [.02, .001, .01, 1]);
  await assign(page, 3);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Tune CPF', exact: false }).click();
  const dialog = page.getByRole('dialog', { name: 'CPF gain tuning' });
  const correction = dialog.getByRole('spinbutton', { name: 'Progress correction', exact: true });
  await expect(correction).toHaveAttribute('placeholder', 'Mixed'); await expect(correction).toHaveValue('');
  await correction.fill('0.04'); reject(testVehicles[1].id);
  await dialog.getByRole('button', { name: 'Apply to 3 vehicles', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('edits are preserved');
  await expect(correction).toHaveValue('0.04');
  expect(actions).toHaveLength(1);
});

test('resizing a corner keeps the opposite one in place and moves every vehicle path', async ({ page }) => {
  const { actions } = await installSurvey(page);
  await assign(page, 3);
  await page.waitForTimeout(300); // Let the map finish fitting the new paths.
  const old = await saved(page);
  const corner = (index: number) => pathsFor(page).getByTestId(`mission-resize-${index}`);
  const opposite = (await corner(0).boundingBox())!, handle = (await corner(7).boundingBox())!;
  await page.mouse.move(handle.x + 5, handle.y + 5); await page.mouse.down();
  await page.mouse.move(handle.x + 40, handle.y + 35, { steps: 6 }); await page.mouse.up();
  await expect.poll(async () => (await saved(page)).reference.width).toBeGreaterThan(old.reference.width);
  const anchored = (await corner(0).boundingBox())!;
  expect(anchored.x).toBeCloseTo(opposite.x, 0); expect(anchored.y).toBeCloseTo(opposite.y, 0);
  await expect(pathsFor(page).locator('.mission-drawing')).toHaveCount(3);
  expect(actions).toHaveLength(0);
});

test('the Survey window moves by its header, stays on screen and remembers its position', async ({ page }) => {
  const { panel } = await installSurvey(page);
  const initial = (await panel.boundingBox())!;
  const grip = (await panel.getByRole('button', { name: 'Move survey planner', exact: true }).boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 450, grip.y + grip.height / 2 + 70, { steps: 8 }); await page.mouse.up();
  const moved = (await panel.boundingBox())!;
  expect(moved.x - initial.x).toBeGreaterThan(400);
  expect(moved.y + moved.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.reload(); await page.getByRole('button', { name: 'Survey', exact: true }).click();
  expect((await panel.boundingBox())!.x).toBeCloseTo(moved.x, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => { const box = (await panel.boundingBox())!; return box.x + box.width; }).toBeLessThanOrEqual(390);
});

test('multiple named surveys retain their vehicles, remain faded on the map, and reopen by clicking a path', async ({ page }) => {
  const { panel, actions, published } = await installSurvey(page);
  await panel.getByLabel('Survey name', { exact: true }).fill('Reef survey');
  await assign(page, 3);
  const spacing = panel.getByLabel('Vehicle spacing (m)', { exact: true });
  await spacing.fill('5'); await spacing.press('Enter');
  const reef = await saved(page);
  await panel.getByRole('button', { name: '+ New', exact: true }).click();
  await panel.getByLabel('Survey name', { exact: true }).fill('Harbour circle');
  await panel.getByRole('button', { name: 'Circle', exact: true }).click();
  const diameter = panel.getByRole('spinbutton', { name: 'Diameter (m)', exact: true });
  await diameter.fill('300'); await diameter.press('Enter');
  await panel.getByRole('button', { name: 'Assign vehicles', exact: false }).click();
  await panel.getByRole('checkbox', { name: testVehicles[1].name, exact: true }).check();
  const harbour = await saved(page);
  expect((await workspacePlans(page))[0]).toEqual(reef);
  await expect(panel.getByLabel('Selected survey', { exact: true }).locator('option')).toHaveCount(2);
  await expect(page.getByRole('group', { name: 'Other survey paths', exact: true }).locator('.mission-drawing')).toHaveCount(3);
  await expect(page.getByRole('group', { name: 'Other survey paths', exact: true }).locator('.mission-drawing').first()).toHaveCSS('opacity', '0.35');
  await panel.getByRole('button', { name: 'Show all', exact: true }).click();
  await page.waitForTimeout(250); // Wait for the fit animation before clicking the SVG stroke.
  const clickPath = async (label: string) => {
    const point = await page.getByRole('button', { name: label, exact: true }).evaluate(element => {
      const path = element as SVGPathElement;
      for (const fraction of [.4, .6, .2, .8, .3, .7, .5, .9, .1]) {
        const point = path.getPointAtLength(path.getTotalLength() * fraction);
        const screen = new DOMPoint(point.x, point.y).matrixTransform(path.getScreenCTM()!);
        // Vehicle icons deliberately render above paths. Click an exposed
        // part of the survey instead of the vehicle at its start point.
        // All lanes in this background layer belong to the same other survey;
        // at overview scales their wider hit strokes may overlap each other.
        if (document.elementFromPoint(screen.x, screen.y)?.closest('.mission-drawing')?.closest('svg') === path.ownerSVGElement) return { x: screen.x, y: screen.y };
      }
      throw new Error('No exposed path point is available to click.');
    });
    await page.mouse.click(point.x, point.y);
  };
  await clickPath(`Edit ${testVehicles[0].id} · Reef survey`);
  await expect(panel.getByLabel('Survey name', { exact: true })).toHaveValue('Reef survey');
  await expect.poll(() => saved(page)).toEqual(reef);
  await panel.getByRole('button', { name: 'Assign vehicles', exact: false }).click();
  for (const vehicle of testVehicles) await expect(panel.getByRole('checkbox', { name: vehicle.name, exact: true })).toBeChecked();
  await expect(panel.getByLabel('Vehicle spacing (m)', { exact: true })).toHaveValue('5');
  await panel.getByRole('button', { name: 'Show all', exact: true }).click();
  await page.waitForTimeout(250);
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  for (const label of ['Survey paths', 'Other survey paths']) await expect(page.getByRole('group', { name: label, exact: true }).locator('.mission-drawing').first()).toHaveCSS('opacity', '0.35');
  await clickPath('Edit Harbour circle');
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel('Survey name', { exact: true })).toHaveValue('Harbour circle');
  expect(await saved(page)).toEqual(harbour);
  await page.reload(); await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByLabel('Selected survey', { exact: true })).toHaveValue(harbour.reference.id);
  expect(await workspacePlans(page)).toEqual([reef, harbour]);
  await panel.getByRole('button', { name: 'Show all', exact: true }).click();
  await page.waitForTimeout(250);
  await page.screenshot({ path: '/tmp/polar-multiple-surveys.png' });
  expect(actions).toHaveLength(0); expect(published).toHaveLength(0);
});

test('workspace JSON appends multiple individual and cooperative missions without replacing existing surveys', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await panel.getByLabel('Survey name', { exact: true }).fill('Original');
  await assign(page, 3);
  const original = await saved(page);
  await panel.getByRole('button', { name: '+ New', exact: true }).click();
  await panel.getByLabel('Survey name', { exact: true }).fill('Solo');
  await panel.getByRole('button', { name: 'Assign vehicles', exact: false }).click();
  await panel.getByRole('checkbox', { name: testVehicles[0].name, exact: true }).check();
  const solo = await saved(page);
  const event = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save workspace', exact: true }).click();
  const download = await event;
  expect(download.suggestedFilename()).toBe('polar-surveys.json');
  const file = (await download.path())!;
  const document = JSON.parse(await readFile(file, 'utf8'));
  expect(document.missions).toHaveLength(2);
  expect(document.missions.map((entry: { type: string }) => entry.type).sort()).toEqual(['cpf', 'individual']);
  await panel.getByLabel('Load survey file', { exact: true }).setInputFiles(file);
  await expect.poll(async () => (await workspacePlans(page)).length).toBe(4);
  const loaded = await workspacePlans(page);
  expect(loaded.slice(0, 2)).toEqual([original, solo]);
  expect(new Set(loaded.map((plan: { reference: { id: string } }) => plan.reference.id)).size).toBe(4);
  expect(loaded.map((plan: { reference: { name: string } }) => plan.reference.name).sort()).toEqual(['Original', 'Original', 'Solo', 'Solo']);
  await panel.getByLabel('Load survey file', { exact: true }).setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"format":"polar-missions","version":2,"missions":[{"type":"cpf"}]}') });
  await expect(panel.getByRole('alert')).toBeVisible();
  expect(await workspacePlans(page)).toEqual(loaded);
  await page.reload(); await page.getByRole('button', { name: 'Survey', exact: true }).click();
  expect(await workspacePlans(page)).toEqual(loaded);
  expect(actions).toHaveLength(0);
});

test('rotation and mirror shortcuts transform only the selected survey and Shift rotation snaps to 45 degrees', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 3);
  const original = await saved(page);
  await panel.getByRole('button', { name: '+ New', exact: true }).click();
  const other = await saved(page);
  await panel.getByLabel('Selected survey', { exact: true }).selectOption(original.reference.id);
  await page.locator('.map').focus();
  await page.keyboard.press('Control+r');
  await expect.poll(async () => (await saved(page)).reference.rotation).toBe(90);
  const rotated = await saved(page);
  await panel.getByLabel('Survey name', { exact: true }).focus();
  await page.keyboard.press('Control+m');
  await expect.poll(async () => (await saved(page)).reference.mirrored).toBe(true);
  const mirrored = await saved(page);
  expect(mirrored.reference.rotation).toBe(-90);
  expect(mirrored.vehicleIds).toEqual([...original.vehicleIds].reverse());
  expect(mirrored.reference.preset).toBe(original.reference.preset);
  expect(mirrored.reference.segments[1].direction).toBe(-rotated.reference.segments[1].direction);
  expect((await workspacePlans(page))[1]).toEqual(other);
  await page.keyboard.press('Control+m');
  for (let turn = 0; turn < 3; turn += 1) await page.keyboard.press('Control+r');
  await expect.poll(async () => (await saved(page)).reference.rotation).toBe(0);
  await panel.getByRole('button', { name: 'Show survey', exact: false }).click();
  await page.waitForTimeout(250);
  const box = (await pathsFor(page).locator('polygon.mission-box').boundingBox())!;
  const handle = (await pathsFor(page).getByTestId('mission-rotate').boundingBox())!;
  const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const grip = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
  const radius = Math.hypot(grip.x - center.x, grip.y - center.y), angle = 31 * Math.PI / 180;
  await page.mouse.move(grip.x, grip.y); await page.mouse.down();
  await page.keyboard.down('Shift'); await page.mouse.move(center.x + radius * Math.sin(angle), center.y - radius * Math.cos(angle), { steps: 6 }); await page.mouse.up(); await page.keyboard.up('Shift');
  await expect.poll(async () => (await saved(page)).reference.rotation).toBe(45);
  expect((await workspacePlans(page))[1]).toEqual(other);
  await expect(panel.getByRole('button', { name: 'Lawnmower', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(actions).toHaveLength(0);
  await page.screenshot({ path: '/tmp/polar-survey-transforms.png' });
});

test('previous single-survey storage migrates once and deleting all surveys does not resurrect it', async ({ page }) => {
  const { panel, actions } = await installSurvey(page, false);
  await panel.getByLabel('Survey name', { exact: true }).fill('Previous survey');
  const previous = await saved(page);
  await page.evaluate(plan => { localStorage.setItem('polar-survey-plan.v1', JSON.stringify(plan)); localStorage.removeItem('polar-surveys.v1'); }, previous);
  await page.reload(); await page.getByRole('button', { name: 'Survey', exact: true }).click();
  await expect(panel.getByLabel('Survey name', { exact: true })).toHaveValue('Previous survey');
  expect(await workspacePlans(page)).toEqual([previous]);
  await panel.getByRole('button', { name: 'Duplicate survey', exact: true }).click();
  await expect(panel.getByLabel('Survey name', { exact: true })).toHaveValue('Previous survey copy');
  await expect(panel.getByLabel('Selected survey', { exact: true }).locator('option')).toHaveCount(2);
  for (let remaining = 1; remaining >= 0; remaining -= 1) {
    await panel.getByRole('button', { name: 'Delete survey', exact: true }).click();
    await expect.poll(async () => (await workspacePlans(page)).length).toBe(remaining);
  }
  await expect(panel).toContainText('Create a survey or load');
  await panel.getByRole('button', { name: 'Close Survey tool', exact: true }).click();
  await page.reload();
  expect(await workspacePlans(page)).toEqual([]);
  expect(actions).toHaveLength(0);
});

test('starting a selected survey requires that vehicle to still have that survey uploaded', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await assign(page, 1);
  const first = await saved(page);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeEnabled();
  await panel.getByRole('button', { name: '+ New', exact: true }).click();
  await panel.getByRole('button', { name: 'Circle', exact: true }).click();
  await assign(page, 1);
  const second = await saved(page);
  await panel.getByRole('button', { name: 'Review & launch', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  await panel.getByRole('button', { name: 'Upload survey', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeEnabled();
  await panel.getByLabel('Selected survey', { exact: true }).selectOption(first.reference.id);
  await panel.getByRole('button', { name: 'Launch', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeDisabled();
  await panel.getByLabel('Selected survey', { exact: true }).selectOption(second.reference.id);
  await panel.getByRole('button', { name: 'Launch', exact: false }).click();
  await expect(panel.getByRole('button', { name: 'Start survey', exact: false })).toBeEnabled();
  expect(actions.map(action => action.action)).toEqual(['upload', 'upload']);
});


test('Survey permits background and middle-button panning without changing the draft', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  const original = await saved(page);
  const drawing = pathsFor(page).locator('.mission-path');
  for (const button of ['left', 'middle'] as const) {
    const before = await drawing.getAttribute('d');
    const box = (await page.locator('.map').boundingBox())!;
    await page.mouse.move(box.x + box.width - 100, box.y + box.height - 100);
    await page.mouse.down({ button });
    await page.mouse.move(box.x + box.width - 180, box.y + box.height - 140, { steps: 8 });
    await page.mouse.up({ button });
    await expect.poll(() => drawing.getAttribute('d')).not.toBe(before);
    expect(await saved(page)).toEqual(original);
  }
  await expect(panel).toBeVisible(); expect(actions).toHaveLength(0);
});

test('Delete removes only the selected survey and keeps text editing intact', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  const first = await saved(page);
  await panel.getByRole('button', { name: '+ New', exact: true }).click();
  const name = panel.getByLabel('Survey name', { exact: true });
  await name.fill('Keep'); await name.press('Home'); await name.press('Delete');
  await expect(name).toHaveValue('eep');
  expect(await workspacePlans(page)).toHaveLength(2);
  await page.locator('.map').focus(); await page.keyboard.press('Delete');
  await expect.poll(() => workspacePlans(page)).toEqual([first]);
  await expect(panel.getByLabel('Selected survey')).toHaveValue(first.reference.id);
  for (const label of ['Save workspace', 'Load workspace', 'Import survey', 'Save survey', 'Duplicate survey', 'Delete survey']) await expect(panel.getByRole('button', { name: label, exact: true })).toBeVisible();
  await expect(panel.locator('.survey-library-menu')).toHaveCount(0);
  await page.screenshot({ path: '/tmp/polar-survey-actions.png' });
  expect(actions).toHaveLength(0);
});

test('Load workspace replaces the collection while Import survey adds to it', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  const first = await saved(page);
  const downloadEvent = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save workspace', exact: true }).click();
  const file = (await (await downloadEvent).path())!;
  await panel.getByRole('button', { name: '+ New', exact: true }).click();
  const loadChooser = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Load workspace', exact: true }).click();
  await (await loadChooser).setFiles(file);
  await expect.poll(() => workspacePlans(page)).toEqual([first]);
  const importChooser = page.waitForEvent('filechooser');
  await panel.getByRole('button', { name: 'Import survey', exact: true }).click();
  await (await importChooser).setFiles(file);
  await expect.poll(async () => (await workspacePlans(page)).length).toBe(2);
  expect((await workspacePlans(page))[0]).toEqual(first);
  expect(actions).toHaveLength(0);
});

test('Alt+Shift+T tiles windows while Ctrl+A and Ctrl+T retain browser behavior', async ({ page }) => {
  const { panel, actions } = await installSurvey(page);
  await page.getByRole('button', { name: 'Tile windows', exact: true }).click();
  const arranged = await panel.boundingBox();
  const grip = panel.getByRole('button', { name: 'Move survey planner', exact: true });
  await grip.focus();
  await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
  await expect.poll(() => panel.boundingBox()).not.toEqual(arranged);
  const name = panel.getByLabel('Survey name', { exact: true });
  await name.fill('Arrangement test');
  await name.evaluate(element => { (element as HTMLInputElement).setSelectionRange(3, 3); window.getSelection()?.removeAllRanges(); });
  const moved = await panel.boundingBox();
  await page.keyboard.press('Control+a');
  expect(await name.evaluate(element => { const input = element as HTMLInputElement; return [input.selectionStart, input.selectionEnd]; })).toEqual([0, 'Arrangement test'.length]);
  expect(await panel.boundingBox()).toEqual(moved);
  await name.evaluate(element => (element as HTMLInputElement).setSelectionRange(3, 3));
  expect(await page.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, cancelable: true, bubbles: true })))).toBe(true);
  expect(await panel.boundingBox()).toEqual(moved);
  await page.keyboard.press('Alt+Shift+t');
  await expect.poll(() => panel.boundingBox()).toEqual(arranged);
  expect(await name.evaluate(element => { const input = element as HTMLInputElement; return [input.selectionStart, input.selectionEnd]; })).toEqual([3, 3]);
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('');
  await expect(name).toHaveValue('Arrangement test');
  expect(actions).toHaveLength(0);
});
