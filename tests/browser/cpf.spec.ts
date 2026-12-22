import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { testVehicles } from '../fixtures/vehicles';
import type { CpfRequest } from '../../shared/cpf';
import { cpfGainKeys, isCpfRequest } from '../../shared/cpf';

async function installFleet(page: Page, online = true) {
  const actions: CpfRequest[] = [];
  let rejectVehicle: string | null = null;
  let generation = 'test';
  const gainValues = new Map(testVehicles.map(vehicle => [vehicle.id, [.01,.001,.01,1]]));
  // Each vehicle's latched CPF fleet, as its CPF node publishes it.
  const fleets = new Map(testVehicles.map(vehicle => [vehicle.id, { fleet: '', members: [] as string[], adjacency_matrix: [] as number[] }]));
  let publishFleets = () => {};
  await page.routeWebSocket('ws://127.0.0.1:9090', socket => {
    const topics = new Set<string>();
    const publish = () => { for (const vehicle of online ? testVehicles : []) if (topics.has(`/${vehicle.id}/nav/filter/state`)) socket.send(JSON.stringify({ op: 'publish', topic: `/${vehicle.id}/nav/filter/state`, msg: vehicle.navigation })); };
    publishFleets = () => { for (const [id, msg] of fleets) if (topics.has(`/${id}/cpf/fleet`)) socket.send(JSON.stringify({ op: 'publish', topic: `/${id}/cpf/fleet`, msg })); };
    socket.onMessage(raw => {
      const message = JSON.parse(raw.toString());
      if (message.op === 'call_service') socket.send(JSON.stringify({ op: 'service_response', id: message.id, result: true, values: online
        ? { topics: [...testVehicles.map(v => `/${v.id}/nav/filter/state`), ...testVehicles.map(v => `/${v.id}/cpf/fleet`)], types: [...testVehicles.map(() => 'farol2_interfaces/msg/NavigationState'), ...testVehicles.map(() => 'farol2_cpf/msg/CpfFleet')] }
        : { topics: [], types: [] } }));
      if (message.op === 'subscribe') { topics.add(message.topic); publish(); publishFleets(); }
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
      if (!isCpfRequest(body)) throw new Error('Invalid CPF request');
      actions.push(body);
      if (body.action === 'gains') for (const member of body.members) if (member.vehicleId !== rejectVehicle) { const current = gainValues.get(member.vehicleId)!; gainValues.set(member.vehicleId, cpfGainKeys.map((key,index) => body.gains?.[key] ?? current[index])); }
      const fleet = body.fleet;
      if (fleet && body.members.every(m => m.vehicleId !== rejectVehicle)) {
        for (const id of fleet.leave) fleets.set(id, { fleet: '', members: [], adjacency_matrix: [] });
        for (const member of body.members) fleets.set(member.vehicleId, { fleet: fleet.name, members: body.members.map(m => m.vehicleId), adjacency_matrix: fleet.topology });
        publishFleets();
      }
      await route.fulfill({ json: { results: [...body.members.map(m => ({ vehicleId: m.vehicleId, success: m.vehicleId !== rejectVehicle, message: m.vehicleId === rejectVehicle ? 'Path service rejected' : 'Acknowledged' })),
        ...(fleet?.leave ?? []).map(vehicleId => ({ vehicleId, success: true, message: 'Left the fleet' }))] } }); return;
    }
    const id = new URL(route.request().url()).searchParams.get('vehicle');
    await route.fulfill({ json: { generation, parameters: { values: (gainValues.get(id ?? '') ?? [.01,.001,.01,1]).map(double_value => ({ type: 3, double_value })) }, status: status() } });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'CPF', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Cooperative mission tool' });
  await expect(panel).toBeVisible();
  return { panel, actions, reject: (id: string | null) => { rejectVehicle = id; }, changeSource: () => { generation = 'new-source'; }, setGains: (id: string, values: number[]) => { gainValues.set(id, values); } };
}
async function selectThree(page: Page) {
  const panel = page.getByRole('region', { name: 'Cooperative mission tool' });
  for (const vehicle of testVehicles) await panel.getByRole('checkbox', { name: vehicle.name, exact: true }).check();
  await expect(page.locator('.cpf-paths .mission-drawing')).toHaveCount(3);
}

test('one preset generates the fleet, Upload uploads every generated path and Start launches the fleet', async ({ page }) => {
  const { panel, actions } = await installFleet(page);
  await expect(panel.getByLabel('Fleet mission template')).toHaveValue('lawnmower');
  await selectThree(page);
  await expect(panel).toContainText('10.0 m right'); await expect(panel).toContainText('10.0 m left');
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled();
  await expect(panel.getByRole('button', { name: 'Start PF for medusa01' })).toHaveCount(0);
  expect(actions).toHaveLength(0);
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  expect(actions).toHaveLength(1); expect(actions[0].action).toBe('upload'); expect(actions[0].members).toHaveLength(3);
  const members = actions[0].members;
  expect(members.every(m => m.sections.length === 3)).toBe(true);
  expect(members[0].sections[0].start[0] - members[1].sections[0].start[0]).toBeCloseTo(10);
  expect(members[1].sections[0].start[0] - members[2].sections[0].start[0]).toBeCloseTo(10);
  expect(members[0].sections[1].center).toEqual(members[1].sections[1].center);
  expect(members[0].sections[1].speed).not.toEqual(members[2].sections[1].speed);
  await panel.getByRole('button', { name: 'Start fleet', exact: false }).click();
  await expect(panel.getByText('PF + CPF start acknowledged', { exact: false })).toHaveCount(3);
  expect(actions[1].action).toBe('start-mission'); expect(actions[1].members).toHaveLength(3);
  await page.screenshot({ path: '/tmp/polar-cpf-formation-desktop.png' });
  const spacing = panel.getByLabel('Vehicle spacing (m)', { exact: true });
  await spacing.fill('15'); await spacing.press('Enter');
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled();
  await expect(panel).toContainText('Plan changed');
  await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: 'CPF', exact: true }).click();
  await expect(panel.getByLabel('Vehicle spacing (m)', { exact: true })).toHaveValue('15');
});

test('editing a fleet moves every path together, preserves the design and keeps individual controls in menus', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  await expect.poll(async () => page.locator('.cpf-paths').getAttribute('width')).toBe('100%');
  await page.waitForTimeout(300); // Allow the one-time map fit animation to finish.
  const paths = page.locator('.cpf-paths .mission-path');
  const before = await paths.evaluateAll(nodes => nodes.map(n => n.getAttribute('d')));
  const box = (await page.locator('.cpf-paths polygon.mission-box').boundingBox())!;
  await page.mouse.move(box.x + box.width * .5, box.y + box.height * .5); await page.mouse.down();
  await page.mouse.move(box.x + box.width * .5 + 35, box.y + box.height * .5 + 20); await page.mouse.up();
  await expect.poll(async () => paths.evaluateAll(nodes => nodes.map(n => n.getAttribute('d')))).not.toEqual(before);
  const after = await paths.evaluateAll(nodes => nodes.map(n => n.getAttribute('d')));
  for (let i=0;i<3;i++) expect(after[i]).not.toBe(before[i]);
  expect(actions).toHaveLength(0);
  await panel.getByLabel('Controls for medusa01', { exact: true }).click();
  await panel.getByRole('button', { name: 'Start PF for medusa01', exact: true }).click();
  await expect.poll(() => actions.length).toBe(1); expect(actions[0].action).toBe('start-pf'); expect(actions[0].members).toHaveLength(1);
  await page.reload(); await page.getByRole('button', { name: 'CPF', exact: true }).click();
  await expect(page.locator('.cpf-paths .mission-drawing')).toHaveCount(3);
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled(); // No assumed upload after reload.
});

test('partial upload failures and source changes prevent fleet start; invalid offsets never upload', async ({ page }) => {
  const { panel, actions, reject, changeSource } = await installFleet(page); await selectThree(page);
  reject('medusa02'); await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel.getByRole('alert')).toContainText('Some vehicles');
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled();
  reject(null); await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  changeSource(); await panel.getByRole('button', { name: 'Start fleet', exact: false }).click();
  await expect(panel.getByRole('alert')).toContainText('source changed'); expect(actions).toHaveLength(2);
  await panel.getByLabel('Vehicle spacing (m)', { exact: true }).fill('40'); await panel.getByLabel('Vehicle spacing (m)', { exact: true }).press('Enter');
  await expect(panel).toContainText('spacing is too large');
  await expect(panel.getByRole('button', { name: 'Upload fleet', exact: false })).toBeDisabled();
  expect(actions).toHaveLength(2);
});

test('CPF planner keeps map preview and fleet buttons reachable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { panel } = await installFleet(page);
  const fleet = panel.getByRole('region', { name: 'Fleet vehicles' }); await fleet.scrollIntoViewIfNeeded();
  await selectThree(page);
  const bounds = (await panel.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x+bounds.width).toBeLessThanOrEqual(390);
  expect(bounds.height).toBeLessThan(450); expect(bounds.y).toBeGreaterThan(300);
  await expect(panel.getByRole('button', { name: 'Upload fleet', exact: false })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: '/tmp/polar-cpf-formation-mobile.png' });
  await panel.getByRole('button', { name: 'Tune CPF', exact: false }).click();
  const tuning = page.getByRole('dialog', { name: 'CPF gain tuning' });
  await expect(tuning.getByRole('spinbutton', { name: 'Progress correction', exact: true })).toHaveValue('0.01');
  await tuning.locator('summary').click();
  const decay = tuning.getByRole('spinbutton', { name: 'Threshold decay', exact: true });
  await decay.fill('2');
  await tuning.getByRole('button', { name: 'Apply to 3 vehicles', exact: true }).scrollIntoViewIfNeeded();
  const tuneBounds = (await tuning.boundingBox())!;
  expect(tuneBounds.x + tuneBounds.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: '/tmp/polar-cpf-tuning-mobile.png' });
  await page.keyboard.press('Escape');

});


test('CPF tuning reads live values and patches only edited gains for the selected target', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  await panel.getByRole('button', { name: 'Tune CPF', exact: false }).click();
  const dialog = page.getByRole('dialog', { name: 'CPF gain tuning' });
  const correction = dialog.getByRole('spinbutton', { name: 'Progress correction', exact: true });
  await expect(correction).toHaveValue('0.01');
  const apply = dialog.getByRole('button', { name: 'Apply to 3 vehicles', exact: true });
  await expect(apply).toBeDisabled(); expect(actions).toHaveLength(0);
  await correction.fill('-1'); await expect(apply).toBeDisabled();
  await correction.fill('0.02'); await apply.click();
  await expect(dialog.getByText('Updated · readback confirmed', { exact: false })).toHaveCount(3);
  expect(actions).toHaveLength(1); expect(actions[0].action).toBe('gains'); expect(actions[0].gains).toEqual({ k_epsilon: .02 }); expect(actions[0].members).toHaveLength(3);
  await expect(apply).toBeDisabled();
  await dialog.getByRole('button', { name: 'medusa02', exact: true }).click();
  await expect(correction).toHaveValue('0.02');
  await correction.fill('0.03'); await dialog.getByRole('button', { name: 'Apply to medusa02', exact: true }).click();
  await expect(dialog.getByRole('status')).toContainText('Updated');
  expect(actions[1].members.map(m => m.vehicleId)).toEqual(['medusa02']);
  await page.screenshot({ path: '/tmp/polar-cpf-live-tuning.png' });
  await page.keyboard.press('Escape'); await expect(dialog).toHaveCount(0); await expect(panel).toBeVisible();
});

test('mixed fleet gains stay mixed until edited and rejected updates preserve drafts with fresh readback', async ({ page }) => {
  const { panel, actions, reject, setGains } = await installFleet(page);
  setGains('medusa03',[.02,.001,.01,1]); await selectThree(page);
  await panel.getByRole('button', { name: 'Tune CPF', exact: false }).click();
  const dialog = page.getByRole('dialog', { name: 'CPF gain tuning' });
  const correction = dialog.getByRole('spinbutton', { name: 'Progress correction', exact: true });
  await expect(correction).toHaveAttribute('placeholder','Mixed'); await expect(correction).toHaveValue('');
  await correction.fill('0.04'); reject('medusa02');
  await dialog.getByRole('button', { name: 'Apply to 3 vehicles', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('edits are preserved');
  await expect(correction).toHaveValue('0.04'); await expect(correction).toBeEnabled();
  expect(actions).toHaveLength(1);
  await dialog.locator('summary').click();
  await expect(dialog.getByRole('spinbutton', { name: 'Threshold decay', exact: true })).toHaveValue('1');
  await page.screenshot({ path: '/tmp/polar-cpf-gains-mixed.png' });
});

async function savedFleet(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem('polar-cpf-plan.v2')!));
}

test('fleet window moves by header and keyboard, remains bounded and remembers its position', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  const initial = (await panel.boundingBox())!, originalPlan = await savedFleet(page);
  const header = (await panel.getByRole('button', { name: 'Move fleet planner', exact: true }).boundingBox())!;
  await page.mouse.move(header.x + header.width / 2, header.y + header.height / 2); await page.mouse.down();
  await page.mouse.move(header.x + header.width / 2 + 450, header.y + header.height / 2 + 70, { steps: 8 }); await page.mouse.up();
  const moved = (await panel.boundingBox())!;
  expect(moved.x - initial.x).toBeGreaterThan(400);
  expect(moved.y).toBeGreaterThanOrEqual(64); expect(moved.y + moved.height).toBeLessThanOrEqual(900);
  expect((await savedFleet(page)).reference).toEqual(originalPlan.reference); expect(actions).toHaveLength(0);
  await panel.getByRole('button', { name: 'Move fleet planner', exact: true }).focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await panel.boundingBox())!.x).toBeGreaterThan(moved.x + 5);
  const saved = (await panel.boundingBox())!;
  await page.screenshot({path:'/tmp/polar-cpf-moved-window.png'});
  await page.keyboard.press('Escape'); await expect(panel).toHaveCount(0);
  await page.getByRole('button', { name: 'CPF', exact: true }).click();
  expect((await panel.boundingBox())!.x).toBeCloseTo(saved.x, 0);
  await page.reload(); await page.getByRole('button', { name: 'CPF', exact: true }).click();
  expect((await panel.boundingBox())!.x).toBeCloseTo(saved.x, 0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => { const b=(await panel.boundingBox())!; return b.x+b.width; }).toBeLessThanOrEqual(390);
  const phone = (await panel.boundingBox())!; expect(phone.y).toBeGreaterThanOrEqual(0); expect(phone.y+phone.height).toBeLessThanOrEqual(844);
});

test('dragging and keyboard reordering changes lanes, never vehicle identities or topology, and requires re-upload', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  const original = await savedFleet(page);
  const row = (id: string) => panel.locator(`[data-cpf-vehicle="${id}"]`);
  await row('medusa03').scrollIntoViewIfNeeded();
  const grip = (await panel.getByRole('button', { name: 'Reorder medusa01', exact: true }).boundingBox())!;
  const last = (await row('medusa03').boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2); await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, last.y + last.height / 2, { steps: 8 }); await page.mouse.up();
  await expect.poll(async () => (await savedFleet(page)).vehicleIds).toEqual(['medusa02','medusa03','medusa01']);
  await expect(row('medusa01')).toContainText('10.0 m left'); await expect(row('medusa03')).toContainText('Centre');
  expect((await savedFleet(page)).reference).toEqual(original.reference);
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled(); expect(actions).toHaveLength(1);
  await panel.getByLabel('Controls for medusa01', { exact: true }).click();
  await expect(row('medusa01')).toContainText('In fleet fleet1');
  await panel.getByLabel('Controls for medusa01', { exact: true }).click();
  await panel.getByRole('button', { name: 'Reorder medusa01', exact: true }).focus(); await page.keyboard.press('ArrowUp');
  await expect.poll(async () => (await savedFleet(page)).vehicleIds).toEqual(['medusa02','medusa01','medusa03']);
  await expect(panel.getByRole('button', { name: 'Reorder medusa01', exact: true })).toBeFocused();
  await expect(row('medusa01')).toContainText('Centre'); expect((await savedFleet(page)).reference).toEqual(original.reference);
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  expect(actions[1].members.map(m => m.vehicleId)).toEqual(['medusa02','medusa01','medusa03']);
  expect(actions[1].fleet).toEqual(actions[0].fleet);
  expect(actions.map(action => action.action)).toEqual(['upload','upload']);
  const before = actions[0].members.find(m => m.vehicleId === 'medusa01')!.sections[0].start;
  const after = actions[1].members.find(m => m.vehicleId === 'medusa01')!.sections[0].start;
  expect(before[0]-after[0]).toBeCloseTo(10);
  await page.screenshot({ path: '/tmp/polar-cpf-reordered.png' });
  await page.reload(); await page.getByRole('button', { name: 'CPF', exact: true }).click();
  expect((await savedFleet(page)).vehicleIds).toEqual(['medusa02','medusa01','medusa03']);
});

test('the fleet name is suggested and editable, stays when vehicles are removed, and removed vehicles leave', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  const name = panel.getByLabel('Fleet name', { exact: true });
  await expect(name).toHaveValue('fleet1');
  await name.fill('medusas');
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  expect(actions[0].fleet).toEqual({ name: 'medusas', topology: [0,1,1,1,0,1,1,1,0], leave: [] });
  await expect(panel.locator('.cpf-fleet-tag', { hasText: 'medusas' })).toHaveCount(3);
  await panel.getByRole('checkbox', { name: 'medusa03', exact: true }).uncheck();
  await expect(name).toHaveValue('medusas');
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect.poll(() => actions.length).toBe(2);
  expect(actions[1].members.map(m => m.vehicleId)).toEqual(['medusa01', 'medusa02']);
  expect(actions[1].fleet).toEqual({ name: 'medusas', topology: [0,1,1,0], leave: ['medusa03'] });
  await expect(panel.locator('.cpf-fleet-tag', { hasText: 'medusas' })).toHaveCount(2);
  await page.reload(); await page.getByRole('button', { name: 'CPF', exact: true }).click();
  await expect(name).toHaveValue('medusas'); // Suggested from the vehicles' own fleet after a reload.
  await panel.locator('.cpf-advanced > summary').click();
  const link = panel.getByRole('checkbox', { name: 'medusa01 uses medusa02', exact: true });
  await expect(link).toBeChecked(); await link.uncheck();
  await panel.getByRole('button', { name: 'Apply topology', exact: true }).click();
  await expect.poll(() => actions.length).toBe(3);
  expect(actions[2]).toMatchObject({ action: 'fleet', fleet: { name: 'medusas', topology: [0,0,1,0], leave: [] } });
});

test('Escape cancels a vehicle drag instead of closing CPF or changing the mission', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  const last = panel.locator('[data-cpf-vehicle="medusa03"]'); await last.scrollIntoViewIfNeeded();
  const from = (await panel.getByRole('button', { name: 'Reorder medusa01', exact: true }).boundingBox())!, to = (await last.boundingBox())!;
  await page.mouse.move(from.x + from.width/2, from.y+from.height/2); await page.mouse.down();
  await page.mouse.move(from.x+from.width/2,to.y+to.height/2,{steps:6});
  await expect.poll(async () => (await savedFleet(page)).vehicleIds).not.toEqual(['medusa01','medusa02','medusa03']);
  await page.keyboard.press('Escape'); await page.mouse.up();
  await expect(panel).toBeVisible(); expect((await savedFleet(page)).vehicleIds).toEqual(['medusa01','medusa02','medusa03']); expect(actions).toHaveLength(0);
});

test('CPF corner resizing anchors the opposite corner and regenerates all vehicle routes', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  await page.waitForTimeout(300);
  const old = await savedFleet(page);
  const opposite = (await page.locator('.cpf-paths [data-testid="mission-resize-0"]').boundingBox())!;
  const handle = (await page.locator('.cpf-paths [data-testid="mission-resize-7"]').boundingBox())!;
  await page.mouse.move(handle.x+5,handle.y+5);await page.mouse.down();await page.mouse.move(handle.x+40,handle.y+35,{steps:6});await page.mouse.up();
  await expect.poll(async () => (await savedFleet(page)).reference.width).toBeGreaterThan(old.reference.width);
  const next = await savedFleet(page);
  expect(next.reference.origin).not.toEqual(old.reference.origin);
  const anchored = (await page.locator('.cpf-paths [data-testid="mission-resize-0"]').boundingBox())!;
  expect(anchored.x).toBeCloseTo(opposite.x,0);expect(anchored.y).toBeCloseTo(opposite.y,0);
  await expect(page.locator('.cpf-paths .mission-drawing')).toHaveCount(3);expect(actions).toHaveLength(0);
  await page.screenshot({path:'/tmp/polar-cpf-anchored-resize.png'});
});

test('CPF JSON download and load restore the design, lane assignments and paths, requiring a fresh upload', async ({ page }) => {
  const { panel, actions } = await installFleet(page); await selectThree(page);
  await panel.getByLabel('Fleet mission name', { exact: true }).fill('Trial fleet');
  await panel.getByLabel('Vehicle spacing (m)', { exact: true }).fill('12');
  await panel.getByLabel('Vehicle spacing (m)', { exact: true }).press('Enter');
  await panel.getByRole('button', { name: 'Reorder medusa01', exact: true }).focus(); await page.keyboard.press('End');
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  const original = await savedFleet(page);
  const downloadPromise = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Save JSON', exact: true }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toBe('Trial_fleet.json');
  const text = await readFile((await download.path())!, 'utf8');
  const document = JSON.parse(text);
  expect(document.version).toBe(2); expect(document.missions[0].type).toBe('cpf');
  expect(document.missions[0].assignments).toEqual([{vehicleId:'medusa02',lane:0},{vehicleId:'medusa03',lane:1},{vehicleId:'medusa01',lane:2}]);
  expect(document.missions[0].reference.formation).toBeUndefined();
  await panel.getByLabel('Vehicle spacing (m)', { exact: true }).fill('15');
  await panel.getByLabel('Vehicle spacing (m)', { exact: true }).press('Enter');
  await panel.getByLabel('Fleet mission name', { exact: true }).fill('Unsaved edit');
  await panel.getByLabel('Load CPF mission file', { exact: true }).setInputFiles({name:'Trial_fleet.json',mimeType:'application/json',buffer:Buffer.from(text)});
  await expect(panel).toContainText('Loaded Trial_fleet.json.');
  expect(await savedFleet(page)).toEqual(original);
  await expect(page.locator('.cpf-paths .mission-drawing')).toHaveCount(3);
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled();
  expect(actions).toHaveLength(1);
  await page.screenshot({path:'/tmp/polar-cpf-json-loaded.png'});
  await panel.getByRole('button', { name: 'Upload fleet', exact: false }).click();
  await expect(panel).toContainText('Fleet uploaded · Ready to start');
  expect(actions[1].members).toEqual(actions[0].members);
  await page.reload(); await page.getByRole('button', { name: 'CPF', exact: true }).click();
  expect(await savedFleet(page)).toEqual(original);
  await expect(panel.getByRole('button', { name: 'Start fleet', exact: false })).toBeDisabled();
});

test('CPF JSON loads offline and invalid or wrong-tool files preserve the current design without ROS commands', async ({ page }) => {
  const { panel, actions } = await installFleet(page, false);
  const { missionDocument } = await import('../../src/missions/missionDocuments');
  const reference = (await savedFleet(page)).reference;
  const text = missionDocument([], [{reference,vehicleIds:['myellow2','myellow0','myellow1'],spacingM:10}]);
  const input = panel.getByLabel('Load CPF mission file', { exact: true });
  await input.setInputFiles({name:'offline.json',mimeType:'application/json',buffer:Buffer.from(text)});
  await expect(panel.getByRole('checkbox', {name:'myellow2',exact:true})).toBeChecked();
  await expect(panel.locator('[data-cpf-vehicle="myellow0"]')).toContainText('Centre');
  await expect(page.locator('.cpf-paths .mission-drawing')).toHaveCount(3);
  const original = await savedFleet(page);
  const invalid = JSON.parse(text); invalid.missions[0].assignments[1].lane=0;
  await input.setInputFiles({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalid))});
  await expect(panel.getByRole('alert')).toContainText('each CPF lane');
  expect(await savedFleet(page)).toEqual(original);
  await input.setInputFiles({name:'individual.json',mimeType:'application/json',buffer:Buffer.from(missionDocument([reference]))});
  await expect(panel.getByRole('alert')).toContainText('Individual missions');
  expect(await savedFleet(page)).toEqual(original); expect(actions).toHaveLength(0);
  await page.getByRole('button', { name: 'Mission', exact: true }).click();
  const designer = page.getByRole('region', {name:'Mission design tools'});
  const regularBefore = await page.evaluate(() => localStorage.getItem('polar-missions-v1'));
  await page.getByLabel('Import mission', {exact:true}).setInputFiles({name:'cpf.json',mimeType:'application/json',buffer:Buffer.from(text)});
  await expect(page.getByText('Open CPF mission files using Load JSON in the CPF tool.',{exact:true})).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('polar-missions-v1'))).toEqual(regularBefore);
  expect(actions).toHaveLength(0); await expect(designer).toBeVisible();
});

test('CPF paths remain visible and follow map pan and zoom after closing the planner', async ({ page }) => {
  const {panel,actions}=await installFleet(page);await selectThree(page);
  await page.waitForTimeout(300);
  const paths=page.locator('.cpf-paths .mission-path');
  const before=await paths.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')));
  const plan=await savedFleet(page);
  const opacity=()=>page.locator('.cpf-paths .mission-drawing').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).opacity));
  expect(await opacity()).toEqual(['1','1','1']);
  await panel.getByRole('button',{name:'Close CPF tool',exact:true}).click();
  await expect(panel).toHaveCount(0);await expect(paths).toHaveCount(3);
  expect(await opacity()).toEqual(['0.35','0.35','0.35']);
  await expect(page.locator('.cpf-paths .mission-handle')).toHaveCount(0);
  await page.screenshot({path:'/tmp/polar-cpf-closed-faded.png'});
  const map=(await page.getByRole('region',{name:/^Interactive map/}).boundingBox())!;
  await page.mouse.move(map.x+map.width*.45,map.y+map.height*.45);await page.mouse.down();
  await page.mouse.move(map.x+map.width*.45+70,map.y+map.height*.45+20,{steps:6});await page.mouse.up();
  await expect.poll(()=>paths.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('d')))).not.toEqual(before);
  const panned=await paths.first().getAttribute('d');await page.mouse.wheel(0,-150);
  await expect.poll(()=>paths.first().getAttribute('d')).not.toBe(panned);
  expect(await savedFleet(page)).toEqual(plan);expect(actions).toHaveLength(0);
  await page.getByRole('button',{name:'CPF',exact:true}).click();
  await expect(page.locator('.cpf-paths .mission-handle')).toHaveCount(9);
  expect(await opacity()).toEqual(['1','1','1']);
});

test('empty map clicks dismiss only unpinned telemetry while CPF is selected', async ({ page }) => {
  const {panel,actions}=await installFleet(page);
  // The markers can be selected while editing, independently of the CPF panel.
  const first=page.getByRole('region',{name:'Telemetry for medusa02',exact:true});
  await page.getByRole('button',{name:'Select medusa02 on map',exact:true}).click();
  await first.getByRole('button',{name:'Pin vehicle telemetry',exact:true}).click();
  await page.getByRole('button',{name:'Select medusa03 on map',exact:true}).click();
  const second=page.getByRole('region',{name:'Telemetry for medusa03',exact:true});await expect(second).toBeVisible();
  await selectThree(page);await page.waitForTimeout(300);
  const plan=await savedFleet(page);
  await page.locator('.cpf-paths polygon.mission-box').click({position:{x:10,y:40}});
  await expect(second).toBeVisible();
  const map=(await page.getByRole('region',{name:/^Interactive map/}).boundingBox())!;
  await page.mouse.click(map.x+map.width*.45,map.y+30);
  await expect(first).toBeVisible();await expect(second).toHaveCount(0);await expect(panel).toBeVisible();
  expect(await savedFleet(page)).toEqual(plan);expect(actions).toHaveLength(0);
});

test('sidebar reservation and window arrangement move the CPF panel without changing its mission', async ({ page }) => {
  const {panel,actions}=await installFleet(page);await selectThree(page);
  const plan=await savedFleet(page);
  await page.getByRole('button',{name:'Open sidebar',exact:true}).click();
  const free=(await page.locator('.window-workspace').boundingBox())!;
  await expect.poll(async()=>(await panel.boundingBox())!.x).toBeGreaterThanOrEqual(free.x);
  await page.getByRole('button',{name:'Tile windows',exact:true}).click();
  expect(await savedFleet(page)).toEqual(plan);expect(actions).toHaveLength(0);
  const bounds=(await panel.boundingBox())!;expect(bounds.x).toBeGreaterThanOrEqual(free.x);expect(bounds.x+bounds.width).toBeLessThanOrEqual(free.x+free.width);
});
