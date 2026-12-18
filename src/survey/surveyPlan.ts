import type { CpfPlan } from '../cpf/cpfPlan';
import { generateCpfFleet } from '../cpf/cpfPlan';
import { missionDocument, readMissionPlans } from '../missions/missionDocuments';
import { validateMission } from '../missions/missionValidation';
import { mirrorMissionHorizontally, transformMission } from '../missions/missions';
import type { Mission } from '../missions/missions';

export function rotateSurvey90(plan: CpfPlan): CpfPlan {
  const reference = plan.reference;
  const rotation = ((reference.rotation + 90) % 360 + 360) % 360;
  return { ...plan, reference: transformMission(reference, reference.width, reference.height, rotation) };
}

export function mirrorSurveyHorizontally(plan: CpfPlan): CpfPlan {
  // Reflection reverses left/right offsets as well as turn handedness. Reverse
  // lane order so each vehicle's entire path is reflected with the reference.
  return { ...plan, reference: mirrorMissionHorizontally(plan.reference), vehicleIds: [...plan.vehicleIds].reverse() };
}

export function generateSurveyPaths(plan: CpfPlan): { mission: Mission; offsetM: number }[] {
  if (plan.vehicleIds.length > 1) return generateCpfFleet(plan);
  validateMission(plan.reference);
  if ((plan.vehicleIds.length === 1 && !/^[\w-]+$/.test(plan.vehicleIds[0])) || !Number.isFinite(plan.spacingM) || plan.spacingM <= 0) throw new Error('Choose a vehicle and a positive spacing.');
  if (!plan.reference.segments.length || plan.reference.segments.length > 500 || plan.reference.formation.length
    || plan.reference.segments.some(segment => segment.kind === 'point' || segment.vehicle !== -1)) {
    throw new Error('Survey supports up to 500 nominal line and arc sections, without POINT tasks or legacy formations.');
  }
  // A single vehicle needs no offset. Its imported route may have sharp joins;
  // smooth connected turns are required only when generating cooperative lanes.
  return plan.vehicleIds.length ? [{ offsetM: 0, mission: { ...plan.reference, id: `survey-${plan.reference.id}-${plan.vehicleIds[0]}`, vehicleId: plan.vehicleIds[0] } }] : [];
}

export function surveyDocument(plan: CpfPlan): string {
  generateSurveyPaths(plan);
  if (plan.vehicleIds.length <= 1) return missionDocument([{ ...plan.reference, vehicleId: plan.vehicleIds[0] ?? '' }]);
  return missionDocument([], [plan]);
}

export function surveyWorkspaceDocument(plans: CpfPlan[]): string {
  const individual: Mission[] = [], cooperative: CpfPlan[] = [];
  for (const plan of plans) {
    generateSurveyPaths(plan);
    if (plan.vehicleIds.length <= 1) individual.push({ ...plan.reference, vehicleId: plan.vehicleIds[0] ?? '' });
    else cooperative.push(plan);
  }
  return missionDocument(individual, cooperative);
}

export function readSurveyDocuments(text: string): CpfPlan[] {
  const plans = readMissionPlans(text);
  const result = [...plans.missions.map(mission => ({
    reference: { ...mission, vehicleId: '' }, vehicleIds: mission.vehicleId ? [mission.vehicleId] : [], spacingM: 10,
  })), ...plans.cpfPlans];
  if (!result.length) throw new Error('The file contains no surveys.');
  result.forEach(generateSurveyPaths);
  return result;
}

export function readSurveyDocument(text: string): CpfPlan {
  const plans = readMissionPlans(text);
  if (plans.missions.length + plans.cpfPlans.length !== 1) throw new Error('Load one individual or cooperative mission at a time.');
  const mission = plans.missions[0];
  const plan = plans.cpfPlans[0] ?? {
    reference: { ...mission, vehicleId: '' },
    vehicleIds: mission.vehicleId ? [mission.vehicleId] : [],
    spacingM: 10,
  };
  generateSurveyPaths(plan);
  return plan;
}
