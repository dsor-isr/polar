import { isRecord } from '../vehicles/navigation';
import { distance, PRESETS } from './missions';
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
    || (value.mirrored !== undefined && typeof value.mirrored !== 'boolean')
    || !Array.isArray(value.segments) || value.segments.length > 10000 || !value.segments.every(validSegment)
    || !Array.isArray(value.formation) || !value.formation.every((f: unknown) => isRecord(f) && finite(f.vehicle) && Number.isInteger(f.vehicle) && f.vehicle > 0 && finite(f.along) && finite(f.across))) {
    throw new Error('Invalid mission document or segment geometry.');
  }
}
