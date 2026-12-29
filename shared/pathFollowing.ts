import { isRecord } from './telemetry.js';
import type { CollectorState } from './telemetry.js';

export type PfMethod = {
  id: string; title: string; service: string; output: string;
  gains: readonly string[]; resetsTarget: boolean; note?: string;
};

// Gain order follows each Farol2 algorithm's setPFGains implementation, not YAML
// iteration order. This catalog describes the local stack, not vehicle discovery.
export const pfMethods: readonly PfMethod[] = [
  { id: 'ilos', title: 'ILOS', service: 'SetIlos', output: 'Surge + heading', gains: ['delta', 'ki'], resetsTarget: false },
  { id: 'ravi', title: 'Ravi', service: 'SetRavi', output: 'Surge + heading', gains: ['e_turn', 'min_corridor', 'xi', 'w0_min', 'epsilon_current'], resetsTarget: false },
  { id: 'pramod', title: 'Pramod', service: 'SetPramod', output: 'Surge + heading', gains: ['kp', 'ki'], resetsTarget: false, note: 'The service also accepts an optional third es gain; this first form preserves it.' },
  { id: 'breivik', title: 'Breivik', service: 'SetBreivik', output: 'Surge + heading', gains: [], resetsTarget: true, note: 'This implementation rejects runtime gain updates. Its lookahead is configured when the controller is created.' },
  { id: 'fossen', title: 'Fossen', service: 'SetFossen', output: 'Surge + heading', gains: ['Delta_h'], resetsTarget: false },
  { id: 'lapierre', title: 'Lapierre', service: 'SetLapierre', output: 'Surge + yaw rate', gains: ['k1', 'k2', 'k3', 'theta', 'k_delta'], resetsTarget: true },
  { id: 'samson', title: 'Samson', service: 'SetSamson', output: 'Surge + yaw rate', gains: ['k1', 'k2', 'k3', 'theta', 'k_delta'], resetsTarget: false },
  { id: 'aguiar', title: 'Aguiar', service: 'SetAguiar', output: 'Surge + yaw rate', gains: ['delta', 'kx', 'ky', 'kz', 'k_pos', 'k_currents'], resetsTarget: true },
  { id: 'marcelo', title: 'Marcelo', service: 'SetMarcelo', output: 'Surge + yaw rate', gains: ['delta', 'kx', 'ky', 'kz', 'k_pos', 'k_currents'], resetsTarget: true },
  { id: 'romulo', title: 'Romulo', service: 'SetRomulo', output: 'Surge + sway', gains: ['ke[0]', 'ke[1]', 'ke[2]', 'ke[3]', 'kz'], resetsTarget: true },
  { id: 'relative_heading', title: 'Relative heading', service: 'SetRelativeHeading', output: 'Surge + sway + heading', gains: ['kx', 'ky', 'kz', 'yaw_offset'], resetsTarget: true },
];

export function missionStatusName(value: number | null): string {
  return value === null ? '—' : `${value === 0 ? 'Idle' : value === 4 ? 'Waypoint' : value === 6 ? 'Path following' : value === 9 ? 'Pre-check' : value === 10 ? 'Inner loop check' : 'Unknown mode'} · ${value}`;
}
export function parseMissionStatus(input: unknown): number | null {
  return isRecord(input) && Number.isInteger(input.data) && Number(input.data) >= -128 && Number(input.data) <= 127 ? Number(input.data) : null;
}
export type PfDebug = {
  algorithm: string; cross_track_error: number | null; along_track_error: number | null;
  yaw: number | null; psi: number | null; gamma: number | null;
};
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export function parsePfDebug(input: unknown): PfDebug | null {
  if (!isRecord(input) || typeof input.algorithm !== 'string' || !input.algorithm.trim() || input.algorithm.length > 80
    || !['cross_track_error', 'along_track_error', 'yaw', 'psi', 'gamma'].every((key) => input[key] === null || finite(input[key]))) return null;
  return { algorithm: input.algorithm.trim().toLowerCase().replace(/\s+/g, '_'), cross_track_error: input.cross_track_error as number | null,
    along_track_error: input.along_track_error as number | null, yaw: input.yaw as number | null, psi: input.psi as number | null, gamma: input.gamma as number | null };
}
export type PfSample = PfDebug & { sequence: number; receivedAtMs: number; startsSegment: boolean };
export type PfRun = {
  id: string; startedAtMs: number; startObserved: boolean; endedAtMs: number | null; interrupted: boolean;
  version: number; downsampled: boolean; sampleCount: number; crossTrackRms: number | null;
};
export type PfSnapshot = {
  generation: string; cursor: number; reset: boolean; nowMs: number; connection: CollectorState;
  missionStatus: number | null; revision: number; method: string | null; debugReceivedAtMs: number | null;
  debugError: string | null;
  services: string[]; serviceError: string | null; run: PfRun | null; samples: PfSample[];
};
export function isPfSnapshot(input: unknown): input is PfSnapshot {
  if (!isRecord(input) || typeof input.generation !== 'string' || !Number.isSafeInteger(input.cursor) || Number(input.cursor) < 0
    || typeof input.reset !== 'boolean' || !finite(input.nowMs) || !['connecting', 'connected', 'disconnected'].includes(String(input.connection))
    || !(input.missionStatus === null || parseMissionStatus({ data: input.missionStatus }) !== null)
    || !Number.isSafeInteger(input.revision) || !(input.method === null || typeof input.method === 'string')
    || !(input.debugReceivedAtMs === null || finite(input.debugReceivedAtMs)) || !(input.debugError === null || typeof input.debugError === 'string') || !(input.serviceError === null || typeof input.serviceError === 'string')
    || !Array.isArray(input.services) || !input.services.every((value) => typeof value === 'string') || !Array.isArray(input.samples)) return false;
  const run = input.run;
  if (run !== null && (!isRecord(run) || typeof run.id !== 'string' || !finite(run.startedAtMs) || !(run.endedAtMs === null || finite(run.endedAtMs))
    || typeof run.startObserved !== 'boolean' || typeof run.interrupted !== 'boolean' || !Number.isSafeInteger(run.version)
    || typeof run.downsampled !== 'boolean' || !Number.isSafeInteger(run.sampleCount) || !(run.crossTrackRms === null || finite(run.crossTrackRms)))) return false;
  return input.samples.every((sample) => isRecord(sample) && parsePfDebug(sample) !== null && Number.isSafeInteger(sample.sequence)
    && finite(sample.receivedAtMs) && typeof sample.startsSegment === 'boolean');
}

export type PfCommand = { generation: string; revision: number } & (
  { action: 'start' } | { action: 'stop' } | { action: 'method'; method: string } |
  { action: 'gains'; method: string; gains: number[] } | { action: 'target'; method: string; value: number }
);
export function isPfCommand(input: unknown): input is PfCommand {
  if (!isRecord(input) || typeof input.generation !== 'string' || !Number.isSafeInteger(input.revision)) return false;
  if (input.action === 'start' || input.action === 'stop') return true;
  const method = pfMethods.find((entry) => entry.id === input.method);
  if (!method) return false;
  if (input.action === 'method') return true;
  if (input.action === 'target') return method.resetsTarget && finite(input.value) && Number.isFinite(Math.fround(input.value)) && input.value >= 0;
  if (input.action !== 'gains' || !Array.isArray(input.gains) || !method.gains.length || input.gains.length !== method.gains.length || !input.gains.every(finite)) return false;
  const gains = input.gains;
  // Guard the explicit divisors in the local control laws; signed observer gains
  // remain allowed. ROS still decides whether it accepts the update.
  if (['ilos', 'fossen', 'ravi'].includes(method.id) && gains[0] <= 0) return false;
  if (['aguiar', 'marcelo'].includes(method.id) && gains[0] === 0) return false;
  if (method.id === 'ravi' && (gains[1] < 0 || gains[2] <= 0 || gains[3] <= 0 || gains[4] < 0 || gains[4] > 1)) return false;
  return true;
}

