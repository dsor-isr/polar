import { isRecord } from '../vehicles/navigation';
import { LEGACY_MISSION_FORMAT } from '../../shared/legacyNames';
import { customBounds, distance, localToLonLat, newMissionId, PRESETS } from './missions';
import type { Mission, PathSegment, Point2 } from './missions';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const point = (value: unknown): value is Point2 => Array.isArray(value) && value.length === 2 && value.every((n) => finite(n) && Math.abs(n) <= 100_000_000);
function validSegment(value: unknown): value is PathSegment {
  if (!isRecord(value) || !finite(value.speed) || !Number.isInteger(value.vehicle) || !finite(value.vehicle)) return false;
  if (value.kind === 'point') return point(value.position) && finite(value.radius) && value.radius >= 0 && finite(value.heading) && finite(value.time) && value.speed >= -1;
  if (!(value.speed > 0) || !point(value.start) || !point(value.end)) return false;
  if (value.kind === 'line') return distance(value.start, value.end) > 1e-6;
  if (value.kind !== 'arc' || !point(value.center) || (value.direction !== 1 && value.direction !== -1)) return false;
  const radius = distance(value.start, value.center);
  return radius > 1e-6 && distance(value.start, value.end) > 1e-6 && Math.abs(radius - distance(value.end, value.center)) <= Math.max(0.05, radius * 0.001);
}
export function validateMission(value: unknown): asserts value is Mission {
  if (!isRecord(value) || typeof value.id !== 'string' || typeof value.name !== 'string' || value.name.length > 200 || typeof value.vehicleId !== 'string'
    || !point(value.origin) || !finite(value.zone) || !Number.isInteger(value.zone) || value.zone < 1 || value.zone > 60 || typeof value.north !== 'boolean'
    || !PRESETS.some((preset) => preset.value === value.preset) || !finite(value.width) || value.width <= 0 || !finite(value.height) || value.height <= 0
    || !finite(value.rotation) || !finite(value.speed) || value.speed <= 0 || !finite(value.count) || !Number.isInteger(value.count) || value.count < 1 || value.count > 200
    || !Array.isArray(value.segments) || value.segments.length > 10000 || !value.segments.every(validSegment)
    || !Array.isArray(value.formation) || !value.formation.every((f: unknown) => isRecord(f) && finite(f.vehicle) && Number.isInteger(f.vehicle) && f.vehicle > 0 && finite(f.along) && finite(f.across))) {
    throw new Error('Invalid mission document or segment geometry.');
  }
}
export function missionDocument(missions: Mission[]): string {
  missions.forEach(validateMission);
  return JSON.stringify({ format: 'polar-missions', version: 1, missions }, null, 2);
}
export function readMissionDocument(text: string): Mission[] {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || (value.format !== 'polar-missions' && value.format !== LEGACY_MISSION_FORMAT) || value.version !== 1 || !Array.isArray(value.missions) || value.missions.length > 100) throw new Error('Unsupported Polar mission document.');
  for (const mission of value.missions) validateMission(mission);
  const missions: Mission[] = value.missions;
  if (new Set(missions.map((mission) => mission.id)).size !== missions.length) throw new Error('Mission document contains duplicate IDs.');
  return missions;
}
export function exportMissionText(mission: Mission): string {
  validateMission(mission);
  if (!mission.segments.length) throw new Error('Mission has no segments.');
  const latitude = localToLonLat(mission, [0, 0])[1];
  if (latitude < -80 || latitude > 84) throw new Error('Mission reference is outside UTM coverage.');
  const band = 'CDEFGHJKLMNPQRSTUVWXX'[Math.floor((latitude + 80) / 8)];
  const number = (n: number) => n.toFixed(3);
  const values = (p: Point2) => p.map(number).join(' ');
  const lines = ['# Polar mission — UTM easting/northing offsets in meters', '3', `${values(mission.origin)} ${mission.zone}${band}`];
  if (mission.formation.length) lines.push(`FORMATION ${mission.formation.map((f) => `${f.vehicle} ${number(f.along)} ${number(f.across)}`).join(' ')}`);
  for (const s of mission.segments) {
    if (s.kind === 'line') lines.push(`LINE ${values(s.start)} ${values(s.end)} ${number(s.speed)} ${s.vehicle}`);
    else if (s.kind === 'arc') lines.push(`ARC ${values(s.start)} ${values(s.center)} ${values(s.end)} ${number(s.speed)} ${s.direction} ${number(distance(s.start, s.center))} ${s.vehicle}`);
    else lines.push(`POINT ${values(s.position)} ${number(s.radius)} ${number(s.speed)} ${number(s.heading)} ${number(s.time)} ${s.vehicle}`);
  }
  return lines.join('\n') + '\n';
}
export function importMissionText(text: string, name: string): Mission {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  if (lines[0] !== '3') throw new Error('Only version 3 mission text is supported.');
  const reference = lines[1]?.split(/\s+/);
  const zone = reference?.[2]?.match(/^(\d{1,2})([C-HJ-NP-X])$/i);
  if (!reference || reference.length !== 3 || !zone) throw new Error('Expected reference easting, northing, and UTM zone/latitude band (e.g. 29S).');
  const mission: Mission = { id: newMissionId(), name, vehicleId: '', origin: [Number(reference[0]), Number(reference[1])], zone: Number(zone[1]),
    north: zone[2].toUpperCase() >= 'N', preset: 'custom', width: 1, height: 1, rotation: 0, count: 3, speed: 0.3, formation: [], segments: [] };
  if (lines.length > 10003) throw new Error('Mission file exceeds 10,000 segments.');
  for (const line of lines.slice(2)) {
    const [kind, ...raw] = line.split(/\s+/);
    const n = raw.map(Number);
    if (n.some((value) => !Number.isFinite(value))) throw new Error(`Invalid number in ${kind} record.`);
    if (kind === 'FORMATION' && n.length > 0 && n.length % 3 === 0) {
      for (let i = 0; i < n.length; i += 3) mission.formation.push({ vehicle: n[i], along: n[i + 1], across: n[i + 2] });
    } else if (kind === 'LINE' && (n.length === 5 || n.length === 6)) {
      mission.segments.push({ kind: 'line', start: [n[0], n[1]], end: [n[2], n[3]], speed: n[4], vehicle: n[5] ?? -1 });
    } else if (kind === 'ARC' && (n.length === 9 || n.length === 10)) {
      const s = { kind: 'arc' as const, start: [n[0], n[1]] as Point2, center: [n[2], n[3]] as Point2, end: [n[4], n[5]] as Point2, speed: n[6], direction: n[7], vehicle: n[9] ?? -1 };
      if (Math.abs(distance(s.start, s.center) - n[8]) > Math.max(0.05, n[8] * 0.001)) throw new Error('ARC radius disagrees with its start/center geometry.');
      if (s.direction !== 1 && s.direction !== -1) throw new Error('ARC direction must be -1 or +1.');
      mission.segments.push({ ...s, direction: s.direction });
    } else if (kind === 'POINT' && (n.length === 6 || n.length === 7)) {
      mission.segments.push({ kind: 'point', position: [n[0], n[1]], radius: n[2], speed: n[3], heading: n[4], time: n[5], vehicle: n[6] ?? -1 });
    } else throw new Error(`Unsupported or malformed ${kind} record. Import stopped; no records were discarded.`);
  }
  if (!mission.segments.length) throw new Error('Mission file has no path segments.');
  mission.speed = Math.max(0.01, mission.segments[0].speed);
  validateMission(mission);
  return customBounds(mission);
}
export function downloadMission(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
