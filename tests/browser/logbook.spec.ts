import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from './logbookFixture';
import { installRosFixture } from './rosFixture';
import { isLogbook } from '../../shared/logbook';

const windowFor = (page: Page) => page.getByRole('region', { name: 'Logbook', exact: true });
async function open(page: Page) {
  await installRosFixture(page, []);
  await page.goto('/');
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(windowFor(page)).toBeVisible();
}

test('floating logbook resizes from every edge and retains its bounds after reopening', async ({ page }) => {
  await open(page);const panel=windowFor(page);
  for(const [edge,dx,dy] of [['w',25,0],['n',0,25],['e',-70,0],['s',0,-60],['nw',20,15]] as const) {
    const before=(await panel.boundingBox())!;
    const handle=(await panel.locator(`[data-resize-edge="${edge}"]`).boundingBox())!;
    await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height*.3);await page.mouse.down();
    await page.mouse.move(handle.x+handle.width/2+dx,handle.y+handle.height*.3+dy,{steps:6});await page.mouse.up();
    const after=(await panel.boundingBox())!;
    if(edge.includes('w')){expect(after.x).toBeCloseTo(before.x+dx,0);expect(after.x+after.width).toBeCloseTo(before.x+before.width,0);}
    if(edge.includes('n')){expect(after.y).toBeCloseTo(before.y+dy,0);expect(after.y+after.height).toBeCloseTo(before.y+before.height,0);}
    if(edge==='e'){expect(after.x).toBe(before.x);expect(after.width).toBeCloseTo(before.width+dx,0);}
    if(edge==='s'){expect(after.y).toBe(before.y);expect(after.height).toBeCloseTo(before.height+dy,0);}
  }
  const grip=panel.locator('[data-resize-edge="w"]');await grip.focus();
  const before=(await panel.boundingBox())!;await page.keyboard.press('ArrowLeft');
  expect((await panel.boundingBox())!.width).toBe(before.width+20);
  const saved=await panel.boundingBox();await page.keyboard.press('Escape');await expect(panel).toHaveCount(0);
  await page.getByRole('button',{name:'Logbook',exact:true}).click();await expect.poll(()=>panel.boundingBox()).toEqual(saved);
});
async function createTrial(page: Page) {
  const panel = windowFor(page);
  await panel.getByRole('button', { name: 'New logbook', exact: true }).click();
  await panel.getByLabel('Trial title', { exact: true }).fill('Lisbon field trial');
  await panel.getByLabel('Location (optional)', { exact: true }).fill('Doca dos Olivais');
  await panel.getByRole('button', { name: 'Create logbook', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Lisbon field trial', exact: true })).toBeVisible();
  return panel;
}
async function add(page: Page, text: string) {
  const panel = windowFor(page);
  await panel.getByLabel('New entry', { exact: true }).fill(text);
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('');
}
async function saved(folder: string) {
  const file = (await readdir(folder)).find((name) => name.endsWith('.json'));
  if (!file) throw new Error('No saved logbook');
  const value: unknown = JSON.parse(await readFile(join(folder, file), 'utf8'));
  if (!isLogbook(value)) throw new Error('Invalid saved logbook');
  return value;
}

test('detach transfers drafts into a logbook-only tab and keeps sharing saved entries', async ({ page, context, logbook }) => {
  await open(page);
  const panel = await createTrial(page);
  await panel.getByLabel('Your name', { exact: true }).fill('Alice');
  await add(page, 'Started mission');
  await panel.getByRole('button', { name: 'Edit entry', exact: true }).click();
  await panel.getByLabel('Entry text', { exact: true }).fill('Started PF mission');
  await panel.getByLabel('New entry', { exact: true }).fill('Vehicle recovered');
  let detachedSockets = 0;
  context.on('page', (tab) => tab.on('websocket', (socket) => { if (new URL(socket.url()).port === '9090') detachedSockets++; }));
  const popup = page.waitForEvent('popup');
  await panel.getByRole('button', { name: 'Detach', exact: true }).click();
  const tab = await popup;
  await expect(tab).toHaveURL(/\/logbook$/);
  await expect(tab).toHaveTitle('Logbook · Polar');
  await expect(panel).toHaveCount(0);
  const detached = windowFor(tab);
  await expect(detached.getByLabel('Your name', { exact: true })).toHaveValue('Alice');
  await expect(detached.getByLabel('New entry', { exact: true })).toHaveValue('Vehicle recovered');
  await expect(detached.getByLabel('Entry text', { exact: true })).toHaveValue('Started PF mission');
  await expect(tab.getByRole('group', { name: 'Map tools' })).toHaveCount(0);
  expect(detachedSockets).toBe(0);
  expect(await tab.evaluate(() => window.opener === null)).toBe(true);
  await detached.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(detached.getByLabel('Entry text', { exact: true })).toHaveCount(0);
  await detached.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(detached.getByLabel('New entry', { exact: true })).toHaveValue('');
  expect((await saved(logbook.folder)).entries.map((entry) => entry.text)).toEqual(['Started PF mission', 'Vehicle recovered']);
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('');
  await expect(panel.getByLabel('Entry text', { exact: true })).toHaveCount(0);
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await add(page, 'Stopping for lunch');
  await expect(detached.getByRole('listitem').filter({ hasText: 'Stopping for lunch' })).toBeVisible();
  await tab.reload();
  await expect(detached.getByRole('listitem')).toHaveCount(3);
  await tab.screenshot({ path: '/tmp/polar-logbook-detached.png' });
  await tab.setViewportSize({ width: 390, height: 844 });
  const bounds = (await detached.boundingBox())!;
  expect(bounds).toEqual({ x: 0, y: 0, width: 390, height: 844 });
  expect(await tab.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test('detach preserves a new trial form and a blocked tab keeps the original draft', async ({ page, logbook }) => {
  await open(page);
  const panel = await createTrial(page);
  await panel.getByLabel('New entry', { exact: true }).fill('Private unsaved note');
  await page.evaluate(() => { window.open = () => null; });
  await panel.getByRole('button', { name: 'Detach', exact: true }).click();
  await expect(panel.getByText(/The logbook tab was blocked/)).toBeVisible();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Private unsaved note');
  expect((await saved(logbook.folder)).entries).toHaveLength(0);
  await page.reload();
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  await panel.getByRole('button', { name: 'New logbook', exact: true }).click();
  await panel.getByLabel('Trial title', { exact: true }).fill('Afternoon trial');
  await panel.getByLabel('Location (optional)', { exact: true }).fill('Lisbon');
  const popup = page.waitForEvent('popup');
  await panel.getByRole('button', { name: 'Detach', exact: true }).click();
  const tab = await popup;
  const detached = windowFor(tab);
  await expect(panel).toHaveCount(0);
  await expect(detached.getByLabel('Trial title', { exact: true })).toHaveValue('Afternoon trial');
  await expect(detached.getByLabel('Location (optional)', { exact: true })).toHaveValue('Lisbon');
  await detached.getByRole('button', { name: 'Cancel new logbook', exact: true }).click();
  await expect(detached.getByLabel('New entry', { exact: true })).toHaveValue('Private unsaved note');
});

test('logbook saves field notes, retains drafts, edits and deletes entries, and exports persisted data', async ({ page, logbook }) => {
  await open(page);
  const labels = await page.getByRole('group', { name: 'Map tools' }).getByRole('button').allTextContents();
  expect(labels.slice(0, 2).map((label) => label.trim())).toEqual(['Logbook', 'Mission']);
  const panel = await createTrial(page);
  await panel.getByLabel('Your name', { exact: true }).fill('Alice');
  await add(page, 'Turning on myellow0.\nChecking sensors.');
  await expect(panel.getByRole('listitem')).toContainText('Turning on myellow0.');
  await expect(panel.locator('time')).toHaveAttribute('datetime', /T.*Z$/);
  await panel.getByLabel('New entry', { exact: true }).fill('Stopping for lunch');
  await panel.getByRole('button', { name: 'Close logbook', exact: true }).click();
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Stopping for lunch');
  await page.reload();
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(panel.getByLabel('Your name', { exact: true })).toHaveValue('Alice');
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Stopping for lunch');
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(2);
  await panel.getByLabel('Search entries', { exact: true }).fill('lunch');
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  await panel.getByLabel('Search entries', { exact: true }).fill('');
  const first = panel.getByRole('listitem').filter({ hasText: 'Turning on myellow0.' });
  await first.getByRole('button', { name: 'Edit entry', exact: true }).click();
  await panel.getByLabel('Entry text', { exact: true }).fill('Started PF mission.');
  await panel.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(panel.getByRole('listitem').filter({ hasText: 'Started PF mission.' })).toContainText('Edited by Alice');
  await page.screenshot({ path: '/tmp/polar-logbook.png' });
  const edited = panel.getByRole('listitem').filter({ hasText: 'Started PF mission.' });
  await edited.getByRole('button', { name: 'Delete entry', exact: true }).click();
  await edited.getByRole('button', { name: 'Confirm delete', exact: true }).click();
  await expect(panel.getByRole('listitem')).toHaveCount(1);
  const book = await saved(logbook.folder);
  expect(book.entries[0].deleted).toBe(true);
  expect(book.entries[0].history[0].text).toContain('Turning on myellow0.');
  const download = page.waitForEvent('download');
  await panel.getByRole('button', { name: 'Export text', exact: true }).click();
  const exported = await download;
  expect(exported.suggestedFilename()).toBe(`logbook_Lisbon_field_trial_${book.createdAt.slice(0, 10)}.txt`);
  const path = await exported.path();
  const text = await readFile(path!, 'utf8');
  expect(text).toContain('Stopping for lunch'); expect(text).not.toContain('Started PF mission.');
  await panel.getByRole('button', { name: 'New logbook', exact: true }).click();
  await panel.getByLabel('Trial title', { exact: true }).fill('Afternoon trial');
  await panel.getByRole('button', { name: 'Create logbook', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Afternoon trial', exact: true })).toBeVisible();
  await panel.getByLabel('Field-trial logbook', { exact: true }).selectOption(book.id);
  await expect(panel.getByRole('listitem')).toContainText('Stopping for lunch');
  const original = (await panel.boundingBox())!;
  await page.mouse.move(original.x + original.width - 3, original.y + original.height - 3);
  await page.mouse.down();
  await page.mouse.move(original.x + original.width - 100, original.y + original.height - 90, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await panel.boundingBox())!.width).toBeLessThan(original.width - 50);
  const resized = (await panel.boundingBox())!;
  const handle = panel.getByRole('button', { name: 'Move logbook window' });
  const dragBounds = (await handle.boundingBox())!;
  await page.mouse.move(dragBounds.x + 100, dragBounds.y + 10); await page.mouse.down();
  await page.mouse.move(dragBounds.x + 180, dragBounds.y + 50, { steps: 6 }); await page.mouse.up();
  expect((await panel.boundingBox())!.x).toBeGreaterThan(resized.x + 50);
});

test('two Polar windows share entries and preserve a conflicting edit instead of overwriting it', async ({ page, context, logbook }) => {
  await open(page);
  const alice = await createTrial(page);
  await alice.getByLabel('Your name', { exact: true }).fill('Alice');
  await add(page, 'Started PF mission');
  const other = await context.newPage();
  await open(other);
  const bob = windowFor(other);
  await expect(bob.getByRole('listitem')).toContainText('Started PF mission');
  await bob.getByLabel('Your name', { exact: true }).fill('Bob');
  await add(other, 'Stopping for lunch');
  await expect(alice.getByRole('listitem').filter({ hasText: 'Stopping for lunch' })).toBeVisible();
  const originalA = alice.getByRole('listitem').filter({ hasText: 'Started PF mission' });
  const originalB = bob.getByRole('listitem').filter({ hasText: 'Started PF mission' });
  await originalA.getByRole('button', { name: 'Edit entry', exact: true }).click();
  await alice.getByLabel('Entry text', { exact: true }).fill('Alice unsaved edit');
  await originalB.getByRole('button', { name: 'Edit entry', exact: true }).click();
  await bob.getByLabel('Entry text', { exact: true }).fill('Mission aborted by Bob');
  await bob.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(alice.getByText('This entry changed in another window. Your draft is kept. Copy it before loading the latest version.')).toBeVisible();
  await expect(alice.getByLabel('Entry text', { exact: true })).toHaveValue('Alice unsaved edit');
  await expect(alice.getByRole('button', { name: 'Save entry', exact: true })).toBeDisabled();
  await alice.getByRole('button', { name: 'Load latest entry', exact: true }).click();
  await expect(alice.getByLabel('Entry text', { exact: true })).toHaveValue('Mission aborted by Bob');
  await alice.getByLabel('Entry text', { exact: true }).fill('Mission aborted; vehicle recovered');
  await alice.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(bob.getByRole('listitem').filter({ hasText: 'Mission aborted; vehicle recovered' })).toBeVisible();
  await Promise.all([add(page, 'Alice simultaneous note'), add(other, 'Bob simultaneous note')]);
  await expect(alice.getByRole('listitem')).toHaveCount(4);
  await expect(bob.getByRole('listitem')).toHaveCount(4);
  expect((await saved(logbook.folder)).entries).toHaveLength(4);
  const deleteA = alice.getByRole('listitem').filter({ hasText: 'Bob simultaneous note' });
  const editB = bob.getByRole('listitem').filter({ hasText: 'Bob simultaneous note' });
  await deleteA.getByRole('button', { name: 'Delete entry', exact: true }).click();
  await editB.getByRole('button', { name: 'Edit entry', exact: true }).click();
  await bob.getByLabel('Entry text', { exact: true }).fill('Bob corrected his note');
  await bob.getByRole('button', { name: 'Save entry', exact: true }).click();
  await expect(alice.getByText('This entry changed. Cancel deletion and review it first.')).toBeVisible();
  await expect(alice.getByRole('button', { name: 'Confirm delete', exact: true })).toBeDisabled();
  expect((await saved(logbook.folder)).entries.filter((item) => !item.deleted)).toHaveLength(4);
});

test('unconfirmed saves can be retried without duplication and offline drafts survive reload', async ({ page, logbook }) => {
  await open(page);
  const panel = await createTrial(page);
  await panel.getByLabel('Your name', { exact: true }).fill('Alice');
  await panel.getByLabel('New entry', { exact: true }).fill('Started recording');
  logbook.loseNextSave();
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByText('Could not confirm the save. Your draft is kept; refresh to check the logbook before retrying.')).toBeVisible();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Started recording');
  expect((await saved(logbook.folder)).entries).toHaveLength(1);
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('');
  expect((await saved(logbook.folder)).entries).toHaveLength(1);
  await panel.getByLabel('New entry', { exact: true }).fill('Second original note');
  logbook.loseNextSave();
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByText('Could not confirm the save. Your draft is kept; refresh to check the logbook before retrying.')).toBeVisible();
  await panel.getByLabel('New entry', { exact: true }).fill('Revised note after lost response');
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click();
  await panel.getByRole('button', { name: 'Use text for a new entry', exact: true }).click();
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('');
  expect((await saved(logbook.folder)).entries).toHaveLength(3);
  logbook.offline(true);
  await panel.getByLabel('New entry', { exact: true }).fill('Offline recovery note');
  await panel.getByRole('button', { name: 'Add entry', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Offline recovery note');
  await page.reload();
  await page.getByRole('button', { name: 'Logbook', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).not.toBeVisible();
  logbook.offline(false);
  await panel.getByRole('button', { name: 'Refresh', exact: true }).click();
  await expect(panel.getByLabel('New entry', { exact: true })).toHaveValue('Offline recovery note');
  await add(page, 'Offline recovery note');
  expect((await saved(logbook.folder)).entries).toHaveLength(4);
});

test('logbook remains reachable on small screens and safely renders comments as text', async ({ page, logbook }) => {
  void logbook;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => Object.defineProperty(crypto, 'randomUUID', { value: undefined }));
  await open(page);
  const panel = await createTrial(page);
  await panel.getByLabel('Your name', { exact: true }).fill('João');
  await add(page, '<img src=x onerror=alert(1)> Almoço');
  await expect(panel.getByRole('listitem')).toContainText('<img src=x onerror=alert(1)> Almoço');
  await expect(panel.locator('img')).toHaveCount(0);
  const bounds = (await panel.boundingBox())!;
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  const drag = panel.getByRole('button', { name: 'Move logbook window' });
  await drag.focus(); await page.keyboard.press('ArrowRight');
  const moved = (await panel.boundingBox())!;
  expect(moved.x + moved.width).toBeLessThanOrEqual(390);
  await page.screenshot({ path: '/tmp/polar-logbook-mobile.png' });
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Logbook', exact: true })).toBeFocused();
});
