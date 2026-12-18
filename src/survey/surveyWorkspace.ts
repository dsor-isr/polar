import { isRecord } from '../../shared/telemetry';
import type { CpfPlan } from '../cpf/cpfPlan';
import { validateMission } from '../missions/missionValidation';
import { newMissionId } from '../missions/missions';

export type SurveyWorkspace = { plans: CpfPlan[]; selectedId: string | null };
export const surveyWorkspaceKey = 'polar-surveys.v1';

function readPlan(value: unknown): CpfPlan {
  if (!isRecord(value) || !Array.isArray(value.vehicleIds) || value.vehicleIds.length > 16
    || !value.vehicleIds.every(id => typeof id === 'string' && /^[\w-]+$/.test(id))
    || new Set(value.vehicleIds).size !== value.vehicleIds.length
    || typeof value.spacingM !== 'number' || !Number.isFinite(value.spacingM) || value.spacingM <= 0) throw new Error('Invalid saved survey.');
  validateMission(value.reference);
  return { reference: value.reference, vehicleIds: value.vehicleIds, spacingM: value.spacingM };
}

// Drafts may temporarily have invalid fleet offsets while the operator edits
// dimensions. Validate their stored structure without discarding such drafts.
export function readSurveyWorkspace(text: string): SurveyWorkspace {
  const value: unknown = JSON.parse(text);
  if (!isRecord(value) || value.version !== 1 || !Array.isArray(value.plans) || value.plans.length > 100) throw new Error('Invalid saved survey workspace.');
  const plans = value.plans.map(readPlan);
  const ids = plans.map(plan => plan.reference.id);
  if (new Set(ids).size !== ids.length || (plans.length ? typeof value.selectedId !== 'string' || !ids.includes(value.selectedId) : value.selectedId !== null)) throw new Error('Invalid survey selection.');
  return { plans, selectedId: plans.length ? String(value.selectedId) : null };
}

export function readLegacySurvey(text: string): SurveyWorkspace {
  const value: unknown = JSON.parse(text);
  const plan = readPlan(value);
  return { plans: [plan], selectedId: plan.reference.id };
}

export function appendSurveys(workspace: SurveyWorkspace, plans: CpfPlan[], freshIds: boolean): SurveyWorkspace {
  if (!plans.length || workspace.plans.length + plans.length > 100) throw new Error('Keep at most 100 surveys in the workspace.');
  const added = plans.map(plan => ({ ...plan, reference: { ...plan.reference, id: freshIds ? newMissionId() : plan.reference.id } }));
  const next = { plans: [...workspace.plans, ...added], selectedId: added[0].reference.id };
  return readSurveyWorkspace(JSON.stringify({ version: 1, ...next }));
}
