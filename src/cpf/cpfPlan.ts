import { createMission, distance, regenerate } from '../missions/missions';
import type { Mission, PathSegment, Point2 } from '../missions/missions';
import { validateMission } from '../missions/missionValidation';

export const cpfPresets = ['lawnmower', 'lawnmower-inverted', 'racetrack', 'circle', 'eight'] as const;
export type CpfPlan = { reference: Mission; vehicleIds: string[]; spacingM: number };

export function newCpfReference(longitude: number, latitude: number): Mission {
  return regenerate({ ...createMission(longitude, latitude, 120, 'Cooperative mission'), width: 60, height: 180, count: 2 });
}

export function placeReferenceStart(reference: Mission, position: Point2): Mission {
  const first = reference.segments[0];
  if (!first || first.kind === 'point') throw new Error('Choose a path with line or arc sections.');
  return { ...reference, origin: [position[0] - first.start[0], position[1] - first.start[1]] };
}

function tangent(segment: Exclude<PathSegment, { kind: 'point' }>, atEnd: boolean): Point2 {
  const vector: Point2 = segment.kind === 'line' ? [segment.end[0] - segment.start[0], segment.end[1] - segment.start[1]]
    : [-(atEnd ? segment.end[1] : segment.start[1]) + segment.center[1], (atEnd ? segment.end[0] : segment.start[0]) - segment.center[0]];
  const length = Math.hypot(...vector);
  const direction = segment.kind === 'arc' ? segment.direction : 1;
  return [direction * vector[0] / length, direction * vector[1] / length];
}

// Offset to the left of travel in local UTM easting/northing. Concentric turns
// change radius, not centre; translating whole missions would misalign U-turns.
export function offsetCpfPath(reference: Mission, offsetM: number, vehicleId: string): Mission {
  validateMission(reference);
  if (!Number.isFinite(offsetM) || !reference.segments.length || reference.formation.length) throw new Error('Choose a nominal line/arc mission without legacy formation records.');
  const sections = reference.segments;
  const segments = sections.map((section, index): PathSegment => {
    if (section.kind === 'point' || section.vehicle !== -1) throw new Error('CPF formation paths support nominal line and arc sections only.');
    const previous = sections[index - 1];
    if (previous && previous.kind !== 'point') {
      if (distance(previous.end, section.start) > .001 || distance(tangent(previous, true), tangent(section, false)) > 1e-5) {
        throw new Error('The reference path needs connected, smooth turns to generate parallel paths. Choose a smooth preset or edit the saved path.');
      }
    }
    if (section.kind === 'line') {
      const direction = tangent(section, false);
      const shift = (point: Point2): Point2 => [point[0] - direction[1] * offsetM, point[1] + direction[0] * offsetM];
      return { ...section, start: shift(section.start), end: shift(section.end) };
    }
    const radius = distance(section.start, section.center);
    const nextRadius = radius - section.direction * offsetM;
    if (nextRadius <= .1) throw new Error('Vehicle spacing is too large for these turns. Reduce spacing, widen the route, or use fewer legs/vehicles.');
    const ratio = nextRadius / radius;
    const scale = (point: Point2): Point2 => [section.center[0] + (point[0] - section.center[0]) * ratio, section.center[1] + (point[1] - section.center[1]) * ratio];
    // Keep corresponding gamma sections at the same nominal duration. Outer
    // vehicles travel faster through turns; inner vehicles travel slower.
    return { ...section, start: scale(section.start), end: scale(section.end), speed: section.speed * ratio };
  });
  const mission: Mission = { ...reference, id: `cpf-${reference.id}-${vehicleId}`, name: `${vehicleId} · ${reference.name}`, vehicleId, preset: 'custom', segments };
  validateMission(mission);
  return mission;
}

export function generateCpfFleet(plan: CpfPlan): { mission: Mission; offsetM: number }[] {
  if (!(plan.spacingM > 0) || !Number.isFinite(plan.spacingM)) throw new Error('Use a positive vehicle spacing.');
  if (plan.vehicleIds.some(id => !/^[\w-]+$/.test(id)) || plan.vehicleIds.length > 16 || new Set(plan.vehicleIds).size !== plan.vehicleIds.length) throw new Error('Choose up to 16 different vehicles.');
  if (plan.reference.segments.length > 500) throw new Error('Keep the reference path within 500 sections.');
  if (!plan.vehicleIds.length) offsetCpfPath(plan.reference, 0, 'reference');
  return plan.vehicleIds.map((id, index) => {
    const offsetM = (index - (plan.vehicleIds.length - 1) / 2) * plan.spacingM;
    return { offsetM, mission: offsetCpfPath(plan.reference, offsetM, id) };
  });
}
