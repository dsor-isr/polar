import { isRecord } from '../../shared/telemetry';
import { isPfSnapshot } from '../../shared/pathFollowing';
import type { CpfAction, CpfMember, CpfResult } from '../../shared/cpf';
import type { CpfGains } from '../../shared/cpf';
import type { Mission } from '../missions/missions';

export type CpfConfig = { generation: string; id: number; matrix: number[]; gains: number[]; mission: number | null };
export async function readCpfConfig(id: string, signal?: AbortSignal): Promise<CpfConfig> {
  const response = await fetch(`/api/telemetry/cpf?vehicle=${encodeURIComponent(id)}`, { signal });
  const value: unknown = await response.json();
  if (!response.ok) throw new Error(isRecord(value) && typeof value.error === 'string' ? value.error : 'CPF configuration unavailable.');
  if (!isRecord(value) || typeof value.generation !== 'string' || !isRecord(value.parameters) || !Array.isArray(value.parameters.values) || !isPfSnapshot(value.status)) throw new Error('Invalid CPF configuration response.');
  const parameters = value.parameters.values;
  const vehicleId = isRecord(parameters[0]) && parameters[0].type === 2 ? Number(parameters[0].integer_value) : NaN;
  const matrix = isRecord(parameters[1]) && parameters[1].type === 7 && Array.isArray(parameters[1].integer_array_value) ? parameters[1].integer_array_value.map(Number) : [];
  const gains = parameters.slice(2).map(p => isRecord(p) && p.type === 3 ? Number(p.double_value) : NaN);
  const n = Math.sqrt(matrix.length);
  if (!Number.isInteger(vehicleId) || vehicleId < 0 || vehicleId >= n || !Number.isInteger(n) || n < 2 || n > 64
    || matrix.some((x, i) => (x !== 0 && x !== 1) || (Math.floor(i / n) === i % n && x !== 0))
    || gains.length !== 4 || gains.some(x => !Number.isFinite(x))) throw new Error('CPF node configuration is unavailable or invalid.');
  return { generation: value.generation, id: vehicleId, matrix, gains, mission: value.status.missionStatus };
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

export async function sendCpfAction(generation: string, action: CpfAction, members: CpfMember[], topology: number[], gains?: Partial<CpfGains>): Promise<CpfResult[]> {
  let response: Response, input: unknown;
  try {
    response = await fetch('/api/telemetry/cpf', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ generation, action, members, topology: action === 'topology' ? topology : undefined, gains }) });
    input = await response.json();
  } catch { throw new Error('Connection lost before acknowledgement. Commands may have executed; no automatic retry.'); }
  if (!response.ok || !isRecord(input) || !Array.isArray(input.results)) throw new Error(isRecord(input) && typeof input.error === 'string' ? input.error : 'Invalid acknowledgement; outcomes uncertain.');
  const results: CpfResult[] = [];
  for (const result of input.results) {
    if (!isRecord(result) || typeof result.vehicleId !== 'string' || typeof result.message !== 'string' || typeof result.success !== 'boolean') throw new Error('Invalid fleet result; outcomes uncertain.');
    results.push({ vehicleId: result.vehicleId, success: result.success, message: result.message });
  }
  if (results.length !== members.length || new Set(results.map(r => r.vehicleId)).size !== members.length || results.some(r => !members.some(m => m.vehicleId === r.vehicleId))) throw new Error('Incomplete fleet acknowledgement; outcomes uncertain.');
  return results;
}
