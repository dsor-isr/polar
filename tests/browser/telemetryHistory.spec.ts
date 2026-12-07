import { expect } from '@playwright/test';
import { test } from './telemetryFixture';
import { installRosFixture } from './rosFixture';

test('GCS retention is shared and persists when browsers reload; collection continues with plots closed', async ({ context, page, telemetry }) => {
  await installRosFixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Open sidebar' }).click();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true });
  await expect(dialog.getByLabel('Telemetry history on the GCS (seconds)', { exact: true })).toHaveValue('300');
  await dialog.getByLabel('Telemetry history on the GCS (seconds)', { exact: true }).fill('90');
  await dialog.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const other = await context.newPage();
  await installRosFixture(other);
  await other.goto('/');
  await other.getByRole('button', { name: 'Open sidebar' }).click();
  await other.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(other.getByLabel('Telemetry history on the GCS (seconds)', { exact: true })).toHaveValue('90');
  await other.reload();
  await other.getByRole('button', { name: 'Open sidebar' }).click();
  await other.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(other.getByLabel('Telemetry history on the GCS (seconds)', { exact: true })).toHaveValue('90');
  expect(telemetry.connections()).toBe(1);
  const response = await fetch(`${telemetry.origin}/api/telemetry/vehicles/medusa02`).then((value) => value.json());
  expect(response.channels[0].samples.length).toBeGreaterThan(1);
  expect(telemetry.requests.every((request) => request.op === 'subscribe' || (request.op === 'call_service' && request.service === '/rosapi/topics'))).toBe(true);
});
