import { isRecord } from './telemetry.js';
export const cpfActions = ['upload', 'start-pf', 'start-cpf', 'start-mission', 'stop-pf', 'stop-cpf', 'stop-mission', 'topology', 'gains'] as const;
export const cpfGainKeys = ['k_epsilon', 'c0', 'c1', 'alpha'] as const;
export type CpfGainKey = typeof cpfGainKeys[number];
export type CpfGains = Record<CpfGainKey, number>;
export function isCpfGainPatch(value: unknown): value is Partial<CpfGains> {
  return isRecord(value) && Object.keys(value).length > 0 && Object.entries(value).every(([key, gain]) => cpfGainKeys.some(known => known === key) && typeof gain === 'number' && Number.isFinite(gain) && gain >= 0);
}
export type CpfAction = typeof cpfActions[number];
export type CpfSection = { kind: 'line' | 'arc'; start: number[]; end: number[]; center?: number[]; direction?: number; speed: number };
export type CpfMember = { vehicleId: string; sections: CpfSection[] };
export type CpfRequest = { generation: string; action: CpfAction; members: CpfMember[]; topology?: number[]; gains?: Partial<CpfGains> };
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
  if (v.action === 'topology') {
    if (!Array.isArray(v.topology)) return false;
    const n = Math.sqrt(v.topology.length);
    if (!Number.isInteger(n) || n < 2 || n > 64 || !v.topology.every((x, i) => (x === 0 || x === 1) && (Math.floor(i / n) !== i % n || x === 0))) return false;
  }
  return true;
}
