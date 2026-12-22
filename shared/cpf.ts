import { isRecord } from './telemetry.js';
export const cpfActions = ['upload', 'start-pf', 'start-cpf', 'start-mission', 'stop-pf', 'stop-cpf', 'stop-mission', 'fleet', 'gains'] as const;
export const cpfGainKeys = ['k_epsilon', 'c0', 'c1', 'alpha'] as const;
export type CpfGainKey = typeof cpfGainKeys[number];
export type CpfGains = Record<CpfGainKey, number>;
export function isCpfGainPatch(value: unknown): value is Partial<CpfGains> {
  return isRecord(value) && Object.keys(value).length > 0 && Object.entries(value).every(([key, gain]) => cpfGainKeys.some(known => known === key) && typeof gain === 'number' && Number.isFinite(gain) && gain >= 0);
}
export type CpfAction = typeof cpfActions[number];
export type CpfSection = { kind: 'line' | 'arc'; start: number[]; end: number[]; center?: number[]; direction?: number; speed: number };
export type CpfMember = { vehicleId: string; sections: CpfSection[] };
// A CPF fleet: its name, the members' topology in member order (row i uses the
// columns' progress), and the vehicles that must leave their old fleet. A
// member's CPF index is its place in the member list, never its vehicle ID.
export type CpfFleetAssignment = { name: string; topology: number[]; leave: string[] };
export type CpfRequest = { generation: string; action: CpfAction; members: CpfMember[]; fleet?: CpfFleetAssignment; gains?: Partial<CpfGains> };
// The name becomes the ROS topic /cpf/<name>/gamma.
export function isCpfFleetName(name: unknown): name is string {
  return typeof name === 'string' && name.length <= 64 && /^[A-Za-z][A-Za-z0-9_]*$/.test(name);
}
export type CpfResult = { vehicleId: string; success: boolean; message: string };
const vector = (v: unknown) => Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e8);
export function isCpfRequest(v: unknown): v is CpfRequest {
  if (!isRecord(v) || typeof v.generation !== 'string' || !cpfActions.includes(v.action as CpfAction) || !Array.isArray(v.members) || !v.members.length || v.members.length > 16) return false;
  if (!v.members.every(m => isRecord(m) && typeof m.vehicleId === 'string' && /^[\w-]+$/.test(m.vehicleId) && Array.isArray(m.sections) && m.sections.length <= 500 && m.sections.every(s => {
    if (!isRecord(s) || !vector(s.start) || !vector(s.end) || typeof s.speed !== 'number' || !Number.isFinite(s.speed) || s.speed <= 0) return false;
    if (s.kind === 'line') return true;
    return s.kind === 'arc' && vector(s.center) && (s.direction === 1 || s.direction === -1);
  }))) return false;
  if (new Set(v.members.map(m => m.vehicleId)).size !== v.members.length) return false;
  if (v.action === 'upload' && v.members.some(m => !m.sections.length)) return false;
  if (v.action === 'gains' && !isCpfGainPatch(v.gains)) return false;
  if (v.action === 'fleet' && v.fleet === undefined) return false;
  if (v.fleet !== undefined) {
    const fleet = v.fleet, n = v.members.length, memberIds: unknown[] = v.members.map((m: { vehicleId: string }) => m.vehicleId);
    if (!isRecord(fleet) || (v.action !== 'fleet' && v.action !== 'upload') || n < 2 || !isCpfFleetName(fleet.name)) return false;
    if (!Array.isArray(fleet.topology) || fleet.topology.length !== n * n || !fleet.topology.every((x, i) => (x === 0 || x === 1) && (Math.floor(i / n) !== i % n || x === 0))) return false;
    if (!Array.isArray(fleet.leave) || fleet.leave.length > 64 || !fleet.leave.every(id => typeof id === 'string' && /^[\w-]+$/.test(id))
      || new Set(fleet.leave).size !== fleet.leave.length || fleet.leave.some(id => memberIds.includes(id))) return false;
  }
  return true;
}
