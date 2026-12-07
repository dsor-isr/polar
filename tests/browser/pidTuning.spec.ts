import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import { test } from './telemetryFixture';
import { installRosFixture } from './rosFixture';

async function openTelemetry(page: Page) {
  await installRosFixture(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Select medusa02 on map', exact: true }).click();
  const telemetry = page.getByRole('region', { name: 'Telemetry for medusa02', exact: true });
  await telemetry.getByRole('button', { name: 'Expand vehicle telemetry' }).click();
  return telemetry;
}

test('Tune reads actual gains and applies one namespaced update through the GCS with duplicate prevention', async ({ page, telemetry: gcs }) => {
  const telemetry = await openTelemetry(page);
  const tune = telemetry.getByRole('button', { name: 'Tune Depth', exact: true });
  await tune.click();
  const dialog = page.getByRole('dialog', { name: 'Tune Depth', exact: true });
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('2.5');
  await expect(dialog).toContainText('medusa02');
  const calls = () => gcs.requests.filter((request) => request.service === '/medusa02/inner_loop/change_pid_params');
  expect(calls()).toHaveLength(0);
  await dialog.getByLabel('Kp · Proportional', { exact: true }).fill('3.2');
  await dialog.getByLabel('Ki · Integral', { exact: true }).fill('0.3');
  await dialog.getByLabel('Kd · Derivative', { exact: true }).fill('0.4');
  await dialog.getByLabel('Minimum output', { exact: true }).fill('0');
  await dialog.getByLabel('Maximum output', { exact: true }).fill('8');
  gcs.setTuneResponse('hold');
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect.poll(() => calls().length).toBe(1);
  await expect(dialog.getByRole('button', { name: 'Applying…', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeVisible();
  gcs.releaseTune();
  await expect(dialog.getByRole('status')).toContainText('Gains updated; channel reset');
  expect(calls()[0]).toMatchObject({ type: 'farol2_inner_loop/srv/ChangePidParams', args: {
    controller: 'depth', kp: 3.2, ki: .3, kd: .4, tau_min: 0, tau_max: 8, lpf_wc: 0, w0: 0, xi: 0, mr: 0,
  } });
  await expect(dialog.getByLabel('Minimum output', { exact: true })).toHaveValue('-10');
  await dialog.getByRole('button', { name: 'Reload current', exact: true }).click();
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('3.2');
  await dialog.screenshot({ path: '/tmp/polar-pid-tuning.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(tune).toBeFocused();
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeVisible();
  expect(calls()).toHaveLength(1);
});

test('Tune validates limits, preserves rejected edits and never replays after disconnect', async ({ page, telemetry: gcs }) => {
  const telemetry = await openTelemetry(page);
  await telemetry.getByRole('button', { name: 'Tune Surge · u', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tune Surge · u', exact: true });
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('1.5');
  const calls = () => gcs.requests.filter((request) => request.service === '/medusa02/inner_loop/change_pid_params');
  await dialog.getByLabel('Minimum output', { exact: true }).fill('20');
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('Minimum output must be less');
  expect(calls()).toHaveLength(0);
  await dialog.getByLabel('Minimum output', { exact: true }).fill('-10');
  await dialog.getByLabel('Kp · Proportional', { exact: true }).fill('4');
  gcs.setTuneResponse('reject');
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect(dialog.getByRole('alert')).toHaveText('Unavailable channel');
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('4');
  expect(calls()).toHaveLength(1);
  gcs.setTuneResponse('disconnect');
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('may have executed; it will not be retried');
  await expect.poll(() => gcs.connections()).toBe(2);
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('4');
  expect(calls()).toHaveLength(2);
  await expect(dialog.getByRole('button', { name: 'Apply gains', exact: true })).toBeEnabled();
  gcs.setTuneResponse('success');
  // The GCS executes and acknowledges, but its HTTP response never reaches this browser.
  await page.route('**/api/telemetry/vehicles/medusa02/pid/surge', async (route) => {
    await route.fetch({ url: `${gcs.origin}/api/telemetry/vehicles/medusa02/pid/surge`, headers: { ...route.request().headers(), origin: gcs.origin, host: new URL(gcs.origin).host } });
    await route.abort();
  });
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('No tuning acknowledgement from the GCS');
  await expect(dialog.getByRole('alert')).toContainText('may have executed; it will not be retried');
  expect(calls()).toHaveLength(3);
});

test('frequency and damping mode previews gains, requires mr and sends the model fields without affecting direct tuning', async ({ page, telemetry: gcs }) => {
  const telemetry = await openTelemetry(page);
  await telemetry.getByRole('button', { name: 'Tune Depth', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tune Depth', exact: true });
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('2.5');
  await dialog.getByRole('radio', { name: 'Frequency / ξ', exact: true }).check();
  const calls = () => gcs.requests.filter((request) => request.service === '/medusa02/inner_loop/change_pid_params');
  await dialog.getByLabel('Frequency · ωc (rad/s)', { exact: true }).fill('2');
  await dialog.getByLabel('Damping ratio · ξ', { exact: true }).fill('0.5');
  await dialog.getByLabel('Model mass/inertia · mr', { exact: true }).fill('0');
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect(dialog.getByRole('alert')).toContainText('must be positive');
  expect(calls()).toHaveLength(0);
  await dialog.getByLabel('Model mass/inertia · mr', { exact: true }).fill('3');
  const preview = dialog.getByLabel('Computed PID gains');
  await expect(preview.getByText('72', { exact: true })).toBeVisible();
  await expect(preview.getByText('120', { exact: true })).toBeVisible();
  await expect(preview.getByText('36', { exact: true })).toBeVisible();
  await dialog.screenshot({ path: '/tmp/polar-pid-model-tuning.png' });
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect(dialog.locator('.pid-success')).toContainText('Gains updated');
  await expect(dialog.getByRole('button', { name: 'Apply gains', exact: true })).toBeEnabled();
  expect(calls()[0].args).toEqual({ controller: 'depth', kp: 72, ki: 120, kd: 36, tau_min: -10, tau_max: 10, lpf_wc: 0, w0: 2, xi: .5, mr: 3 });
  await dialog.getByRole('radio', { name: 'Kp / Ki / Kd', exact: true }).check();
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('72');
  await expect(dialog.getByLabel('Ki · Integral', { exact: true })).toHaveValue('120');
  await expect(dialog.getByLabel('Kd · Derivative', { exact: true })).toHaveValue('36');
  await dialog.getByRole('button', { name: 'Apply gains', exact: true }).click();
  await expect.poll(() => calls().length).toBe(2);
  expect(calls()[1].args).toMatchObject({ kp: 72, ki: 120, kd: 36, w0: 0, xi: 0, mr: 0 });
});

test('unavailable parameters stay uneditable, and nested tuning closes before the expanded plot', async ({ page, telemetry: gcs }) => {
  const telemetry = await openTelemetry(page);
  gcs.setParameterResponse({ values: Array(5).fill({ type: 0, double_value: 0 }) });
  await telemetry.getByRole('button', { name: 'Expand Heading · ψ plot', exact: true }).click();
  const plot = page.getByRole('dialog', { name: 'Expanded inner-loop plot', exact: true });
  await plot.getByRole('button', { name: 'Tune Heading · ψ', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Tune Heading · ψ', exact: true });
  await expect(dialog.getByRole('alert')).toContainText('PID may be unavailable');
  await expect(dialog.getByRole('button', { name: 'Apply gains', exact: true })).toBeDisabled();
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('');
  gcs.setParameterResponse(null);
  await dialog.getByRole('button', { name: 'Reload current', exact: true }).click();
  await expect(dialog.getByLabel('Kp · Proportional', { exact: true })).toHaveValue('1.5');
  await expect(dialog).toContainText('native radians');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(plot).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(plot).toHaveCount(0);
  await expect(telemetry.getByRole('button', { name: 'Collapse vehicle telemetry' })).toBeVisible();
});
