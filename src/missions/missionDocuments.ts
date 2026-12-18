import { isRecord } from '../vehicles/navigation';
import { LEGACY_MISSION_FORMAT } from '../../shared/legacyNames';
import type { Mission } from './missions';
import { validateMission } from './missionValidation';
import { generateCpfFleet } from '../cpf/cpfPlan';
import type { CpfPlan } from '../cpf/cpfPlan';

export type MissionPlans = { missions: Mission[]; cpfPlans: CpfPlan[] };

// Store the geometry used for execution and the recipe needed for editing.
// Omit empty legacy fields; readers restore their domain defaults.
function savedMission(mission: Mission) {
  validateMission(mission);
  return {
    id: mission.id, name: mission.name,
    ...(mission.vehicleId ? { vehicleId: mission.vehicleId } : {}),
    origin: mission.origin, zone: mission.zone, north: mission.north,
    preset: mission.preset, width: mission.width, height: mission.height,
    rotation: mission.rotation, count: mission.count, speed: mission.speed,
    ...(mission.mirrored ? { mirrored: true } : {}),
    ...(mission.formation.length ? { formation: mission.formation } : {}),
    segments: mission.segments.map(({ vehicle, ...segment }) => ({ ...segment, ...(vehicle === -1 ? {} : { vehicle }) })),
  };
}

function restoredMission(value: unknown): Mission {
  if (!isRecord(value) || !Array.isArray(value.segments)) throw new Error('Invalid mission geometry.');
  const mission = {
    ...value,
    vehicleId: value.vehicleId === undefined ? '' : value.vehicleId,
    formation: value.formation === undefined ? [] : value.formation,
    segments: value.segments.map(segment => isRecord(segment) ? { ...segment, vehicle: segment.vehicle === undefined ? -1 : segment.vehicle } : segment),
  };
  validateMission(mission);
  // Select documented fields so file discriminators/unknown metadata never
  // leak into editor state or upload signatures.
  return {
    id: mission.id, name: mission.name, vehicleId: mission.vehicleId,
    origin: mission.origin, zone: mission.zone, north: mission.north,
    preset: mission.preset, width: mission.width, height: mission.height,
    rotation: mission.rotation, count: mission.count, speed: mission.speed,
    ...(mission.mirrored ? { mirrored: true } : {}),
    formation: mission.formation, segments: mission.segments,
  };
}

export function missionDocument(missions: Mission[], cpfPlans: CpfPlan[] = []): string {
  const entries = [
    ...missions.map(mission => ({ type: 'individual', ...savedMission(mission) })),
    ...cpfPlans.map(plan => {
      generateCpfFleet(plan);
      return {
        type: 'cpf', reference: savedMission({ ...plan.reference, vehicleId: '' }), spacingM: plan.spacingM,
        // Lane numbers, rather than JSON array order, determine assignments.
        // Lane 0 is rightmost on the initial leg; positive offsets lie left.
        assignments: plan.vehicleIds.map((vehicleId, lane) => ({ vehicleId, lane })),
      };
    }),
  ];
  const text = JSON.stringify({ format: 'polar-missions', version: 2, missions: entries }, null, 2);
  // Apply the same limits and validation when saving as when loading.
  readMissionPlans(text);
  return text;
}

function restoredCpfPlan(value: Record<string, unknown>): CpfPlan {
  if (typeof value.spacingM !== 'number' || !Array.isArray(value.assignments) || value.assignments.length > 16) throw new Error('Invalid CPF spacing or lane assignments.');
  const vehicleIds: string[] = new Array(value.assignments.length);
  for (const assignment of value.assignments) {
    if (!isRecord(assignment) || typeof assignment.vehicleId !== 'string' || !/^[\w-]+$/.test(assignment.vehicleId)
      || typeof assignment.lane !== 'number' || !Number.isSafeInteger(assignment.lane) || assignment.lane < 0 || assignment.lane >= vehicleIds.length
      || vehicleIds[assignment.lane] !== undefined) throw new Error('Assign each CPF lane exactly once, numbered from 0.');
    vehicleIds[assignment.lane] = assignment.vehicleId;
  }
  const reference = restoredMission(value.reference);
  if (reference.vehicleId) throw new Error('Assign CPF vehicles through lanes, not through the reference path.');
  const plan: CpfPlan = { reference, spacingM: value.spacingM, vehicleIds };
  generateCpfFleet(plan);
  return plan;
}

export function readMissionPlans(text: string): MissionPlans {
  if (new TextEncoder().encode(text).byteLength > 2_000_000) throw new Error('Mission files must be smaller than 2 MB.');
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || (value.format !== 'polar-missions' && value.format !== LEGACY_MISSION_FORMAT)
    || (value.version !== 1 && value.version !== 2) || !Array.isArray(value.missions) || value.missions.length > 100) throw new Error('Unsupported Polar mission document.');
  const result: MissionPlans = { missions: [], cpfPlans: [] };
  for (const entry of value.missions) {
    if (value.version === 1) { validateMission(entry); result.missions.push(entry); }
    else if (isRecord(entry) && entry.type === 'individual') result.missions.push(restoredMission(entry));
    else if (isRecord(entry) && entry.type === 'cpf') result.cpfPlans.push(restoredCpfPlan(entry));
    else throw new Error('Unsupported mission type.');
  }
  const ids = [...result.missions.map(mission => mission.id), ...result.cpfPlans.map(plan => plan.reference.id)];
  if (new Set(ids).size !== ids.length) throw new Error('Mission document contains duplicate IDs.');
  return result;
}

export function readMissionDocument(text: string): Mission[] {
  const plans = readMissionPlans(text);
  if (plans.cpfPlans.length) throw new Error('Open CPF mission files using Load JSON in the CPF tool.');
  return plans.missions;
}

export function readCpfMissionDocument(text: string): CpfPlan {
  const plans = readMissionPlans(text);
  if (plans.missions.length || plans.cpfPlans.length !== 1) throw new Error('Load a JSON file containing one CPF mission. Individual missions can be opened in the Mission tool.');
  return plans.cpfPlans[0];
}
