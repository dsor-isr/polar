import { isRecord } from '../../shared/telemetry';
import { isPfSnapshot } from '../../shared/pathFollowing';
import type { CpfAction, CpfFleetAssignment, CpfMember, CpfResult } from '../../shared/cpf';
import type { CpfGains } from '../../shared/cpf';
import type { Mission } from '../missions/missions';

export type CpfConfig = { generation: string; gains: number[]; mission: number | null };
export async function readCpfConfig(id: string, signal?: AbortSignal): Promise<CpfConfig> {
  const response = await fetch(`/api/telemetry/cpf?vehicle=${encodeURIComponent(id)}`, { signal });
  const value: unknown = await response.json();
  if (!response.ok) throw new Error(isRecord(value) && typeof value.error === 'string' ? value.error : 'CPF configuration unavailable.');
  if (!isRecord(value) || typeof value.generation !== 'string' || !isRecord(value.parameters) || !Array.isArray(value.parameters.values) || !isPfSnapshot(value.status)) throw new Error('Invalid CPF configuration response.');
  const gains = value.parameters.values.map(p => isRecord(p) && p.type === 3 ? Number(p.double_value) : NaN);
  if (gains.length !== 4 || gains.some(x => !Number.isFinite(x))) throw new Error('CPF node configuration is unavailable or invalid.');
  return { generation: value.generation, gains, mission: value.status.missionStatus };
}

export async function readCpfGeneration(vehicleId: string): Promise<string> {
  const response = await fetch(`/api/telemetry/vehicles/${encodeURIComponent(vehicleId)}/path-following?metadata=1`);
  const input: unknown = await response.json();
  if (!response.ok || !isPfSnapshot(input)) throw new Error('GCS telemetry is unavailable.');
  return input.generation;
}

export function cpfMemberFromMission(mission: Mission): CpfMember {
  return { vehicleId: mission.vehicleId, sections: mission.segments.map(section => {
    if (section.kind === 'point') throw new Error('POINT tasks cannot be uploaded as CPF paths.');
    const absolute = (point: number[]) => [mission.origin[0] + point[0], mission.origin[1] + point[1]];
    return { kind: section.kind, start: absolute(section.start), end: absolute(section.end), speed: section.speed,
      ...(section.kind === 'arc' ? { center: absolute(section.center), direction: section.direction } : {}) };
  }) };
}

// Results cover the members and any vehicles the fleet assignment asks to leave.
export async function sendCpfAction(generation: string, action: CpfAction, members: CpfMember[], options: { fleet?: CpfFleetAssignment; gains?: Partial<CpfGains> } = {}): Promise<CpfResult[]> {
  let response: Response, input: unknown;
  try {
    response = await fetch('/api/telemetry/cpf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ generation, action, members, fleet: options.fleet, gains: options.gains }) });
    input = await response.json();
  } catch { throw new Error('Connection lost before acknowledgement. Commands may have executed; no automatic retry.'); }
  if (!response.ok || !isRecord(input) || !Array.isArray(input.results)) throw new Error(isRecord(input) && typeof input.error === 'string' ? input.error : 'Invalid acknowledgement; outcomes uncertain.');
  const results: CpfResult[] = [];
  for (const result of input.results) {
    if (!isRecord(result) || typeof result.vehicleId !== 'string' || typeof result.message !== 'string' || typeof result.success !== 'boolean') throw new Error('Invalid fleet result; outcomes uncertain.');
    results.push({ vehicleId: result.vehicleId, success: result.success, message: result.message });
  }
  const memberIds = members.map(m => m.vehicleId), leaving = options.fleet?.leave ?? [];
  const ids = new Set(results.map(r => r.vehicleId));
  if (ids.size !== results.length || memberIds.some(id => !ids.has(id)) || results.some(r => !memberIds.includes(r.vehicleId) && !leaving.includes(r.vehicleId))) throw new Error('Incomplete fleet acknowledgement; outcomes uncertain.');
  return results;
}
