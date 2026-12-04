import { isRecord } from './navigation';
import { vehicleStatus } from './vehicles';
import type { Vehicle } from './vehicles';

export const VERTICAL_STATUS_TYPE = 'farol2_planning/msg/VerticalManagerStatus';
export type VerticalStatus = {
  state: 'idle' | 'selecting' | 'waiting' | 'tracking' | 'reached' | 'failed';
  mode: 'idle' | 'depth' | 'altitude';
  referenceActive: boolean;
  reached: boolean;
  targetM: number;
  message: string;
};
export type VerticalStatusSample = { status: VerticalStatus; receivedAtMs: number };
export type VerticalCommand = { kind: 'depth' | 'altitude'; valueM: number } | { kind: 'surface' };
export type VerticalCommandResult = { success: boolean; message: string };
export type VerticalStatusTopic = { id: string; topic: string };

export function verticalStatusTopics(values: unknown, ids: ReadonlySet<string>): VerticalStatusTopic[] {
  if (!isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)
    || values.topics.length !== values.types.length) return [];
  const result: VerticalStatusTopic[] = [];
  for (let index = 0; index < values.topics.length; index++) {
    const topic: unknown = values.topics[index];
    const type: unknown = values.types[index];
    if (typeof topic !== 'string' || (type !== VERTICAL_STATUS_TYPE && type !== 'farol2_planning/VerticalManagerStatus')) continue;
    const match = /^\/([^/]+)\/planning\/vertical_status$/.exec(topic);
    if (match && ids.has(match[1]) && !result.some((entry) => entry.topic === topic)) result.push({ id: match[1], topic });
  }
  return result;
}

export function parseVerticalStatus(value: unknown): VerticalStatus | null {
  if (!isRecord(value)) return null;
  const state = value.state, mode = value.mode;
  if (state !== 'idle' && state !== 'selecting' && state !== 'waiting' && state !== 'tracking' && state !== 'reached' && state !== 'failed') return null;
  if (mode !== 'idle' && mode !== 'depth' && mode !== 'altitude') return null;
  if (typeof value.reference_active !== 'boolean' || typeof value.reached !== 'boolean' || typeof value.message !== 'string') return null;
  // Surface completion latches reached after releasing the reference to idle.
  if (value.reached && (state !== 'reached' || (!value.reference_active && mode !== 'idle'))) return null;
  if (value.reference_active && (state === 'idle' || state === 'failed')) return null;
  const targetM = value.target === null || value.target === 'NaN' ? NaN : value.target;
  if (typeof targetM !== 'number' || (!Number.isFinite(targetM) && !Number.isNaN(targetM))) return null;
  if (value.reference_active && (mode === 'idle' || !Number.isFinite(targetM) || targetM < 0 || (mode === 'altitude' && targetM === 0))) return null;
  return { state, mode, referenceActive: value.reference_active, reached: value.reached, targetM, message: value.message };
}

export function showSurfaceAction(sample: VerticalStatusSample | null): boolean {
  const status = sample?.status;
  if (!status?.referenceActive) return false;
  // Older managers can still report arrival while holding a zero-depth target.
  return status.mode === 'altitude' || status.targetM > 0 || !status.reached;
}

export function diveUnavailableReason(vehicle: Vehicle, connected: boolean, now: number): string | null {
  if (!connected) return 'Connect to ROS before diving.';
  if (vehicleStatus(vehicle, connected, now) !== 'Live') return 'Fresh navigation is required before diving.';
  if (!vehicle.verticalStatus || now - vehicle.verticalStatus.receivedAtMs > 5000) return 'Waiting for current vertical-manager status.';
  if (vehicle.verticalStatus.status.state === 'selecting') return 'The vertical manager is selecting a mode.';
  return null;
}

export function verticalTargetError(kind: 'depth' | 'altitude', valueM: number): string | null {
  if (!Number.isFinite(valueM) || !Number.isFinite(Math.fround(valueM))) return 'Enter a finite target in metres.';
  if (kind === 'depth' && valueM < 0) return 'Depth must be zero or greater.';
  if (kind === 'altitude' && (valueM <= 0 || Math.fround(valueM) <= 0)) return 'Altitude must be greater than zero.';
  return null;
}

export function verticalServiceRequest(command: VerticalCommand): { name: string; type: string; args: Record<string, number> } {
  if (command.kind === 'surface') return { name: 'surface', type: 'std_srvs/srv/Trigger', args: {} };
  const error = verticalTargetError(command.kind, command.valueM);
  if (error) throw new Error(error);
  return command.kind === 'depth'
    ? { name: 'dive_to_depth', type: 'farol2_planning/srv/DiveToDepth', args: { depth: command.valueM } }
    : { name: 'dive_to_altitude', type: 'farol2_planning/srv/DiveToAltitude', args: { altitude: command.valueM } };
}
