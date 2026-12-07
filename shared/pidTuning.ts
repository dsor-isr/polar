import { isRecord } from './telemetry.js';
import type { LoopChannel } from './telemetry.js';

export const pidFields = ['kp', 'ki', 'kd', 'tau_min', 'tau_max'] as const;
export type PidSettings = Record<typeof pidFields[number], number>;
export type PidResult = { success: boolean; message: string };
export type PidParameters = { settings: PidSettings; generation: string };
export type PidModel = { w0: number; xi: number; mr: number };
export type PidUpdate = PidParameters & { model?: PidModel };

export function isPidModel(value: unknown): value is PidModel {
  return isRecord(value) && ['w0', 'xi', 'mr'].every((field) => typeof value[field] === 'number' && Number.isFinite(value[field]) && Number(value[field]) > 0);
}
export function pidModelGains(model: PidModel): Pick<PidSettings, 'kp' | 'ki' | 'kd'> | null {
  if (!isPidModel(model)) return null;
  // Match InnerLoopNode::tune; keep full precision until displaying the preview.
  const { w0, xi, mr } = model;
  const gains = { kp: mr * w0 * w0 * (1 + 20 * xi * xi), ki: mr * 10 * xi * w0 ** 3, kd: mr * 12 * xi * w0 };
  return Object.values(gains).every((value) => Number.isFinite(value) && value >= 0) ? gains : null;
}
export function isPidUpdate(value: unknown): value is PidUpdate {
  return isPidParameters(value) && (!('model' in value) || isPidModel(value.model) && pidModelGains(value.model) !== null);
}

export function isPidParameters(value: unknown): value is PidParameters {
  return isRecord(value) && typeof value.generation === 'string' && value.generation.length > 0 && value.generation.length <= 128 && isPidSettings(value.settings);
}

export function isPidSettings(value: unknown): value is PidSettings {
  return isRecord(value) && pidFields.every((field) => typeof value[field] === 'number' && Number.isFinite(value[field]))
    && Number(value.kp) >= 0 && Number(value.ki) >= 0 && Number(value.kd) >= 0;
}
export function pidLimitsValid(value: PidSettings, current?: PidSettings): boolean {
  // Farol's service interprets each zero bound as "keep its existing value".
  const min = value.tau_min === 0 ? current?.tau_min : value.tau_min;
  const max = value.tau_max === 0 ? current?.tau_max : value.tau_max;
  return min === undefined || max === undefined || min < max;
}
export function parsePidParameters(input: unknown): PidSettings {
  if (!isRecord(input) || !Array.isArray(input.values) || input.values.length !== pidFields.length) throw new Error('Invalid PID parameter response.');
  const numbers = input.values.map((entry: unknown, index: number) => {
    if (isRecord(entry)) {
      if (entry.type === 3 && typeof entry.double_value === 'number' && Number.isFinite(entry.double_value)) return entry.double_value;
      if (entry.type === 2 && (typeof entry.integer_value === 'number' || typeof entry.integer_value === 'string')) {
        if (typeof entry.integer_value === 'string' && !/^-?\d+$/.test(entry.integer_value)) throw new Error(`Invalid integer PID parameter: ${pidFields[index]}.`);
        const integer = Number(entry.integer_value);
        if (Number.isSafeInteger(integer) && String(entry.integer_value).trim() !== '') return integer;
      }
    }
    throw new Error(`Could not read ${pidFields[index]}. This PID may be unavailable on this vehicle.`);
  });
  const result = { kp: numbers[0], ki: numbers[1], kd: numbers[2], tau_min: numbers[3], tau_max: numbers[4] };
  if (!isPidSettings(result) || result.tau_min >= result.tau_max) throw new Error('The vehicle returned invalid PID gains or limits.');
  return result;
}
export function pidServiceArgs(controller: LoopChannel, value: PidSettings, model?: PidModel) {
  if (!isPidSettings(value) || !pidLimitsValid(value)) throw new Error('Enter nonnegative finite gains and valid output limits.');
  const gains = model === undefined ? value : pidModelGains(model);
  if (!gains) throw new Error('Frequency, damping ratio and model mass/inertia must be positive and produce finite gains.');
  // Positive model fields activate Farol's frequency/damping calculation.
  // Explicit zeros keep direct-gain requests out of that branch; lpf_wc is ignored.
  return { controller, kp: gains.kp, ki: gains.ki, kd: gains.kd, tau_min: value.tau_min, tau_max: value.tau_max, lpf_wc: 0,
    w0: model?.w0 ?? 0, xi: model?.xi ?? 0, mr: model?.mr ?? 0 };
}
export function parsePidResult(value: unknown): PidResult {
  if (!isRecord(value) || typeof value.success !== 'boolean' || typeof value.message !== 'string') throw new Error('Invalid tuning acknowledgement. The update may have executed; it will not be retried.');
  return { success: value.success, message: value.message };
}
