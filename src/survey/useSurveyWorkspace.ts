import { useCallback, useEffect, useRef, useState } from 'react';
import type { SetStateAction } from 'react';
import type Map from 'ol/Map.js';
import { toLonLat } from 'ol/proj.js';
import type { CpfPlan } from '../cpf/cpfPlan';
import { newCpfReference } from '../cpf/cpfPlan';
import { newMissionId, regenerate } from '../missions/missions';
import type { Vehicle } from '../vehicles/vehicles';
import { readSurveyDocuments } from './surveyPlan';
import { appendSurveys, readLegacySurvey, readSurveyWorkspace, surveyWorkspaceKey } from './surveyWorkspace';
import type { SurveyWorkspace } from './surveyWorkspace';

function loadWorkspace(): { workspace: SurveyWorkspace; warning: string | null; migrated: boolean } {
  try {
    const saved = localStorage.getItem(surveyWorkspaceKey);
    if (saved !== null) return { workspace: readSurveyWorkspace(saved), warning: null, migrated: false };
    const legacy = localStorage.getItem('polar-survey-plan.v1');
    if (legacy !== null) return { workspace: readLegacySurvey(legacy), warning: null, migrated: true };
    return { workspace: { plans: [], selectedId: null }, warning: null, migrated: false };
  } catch { return { workspace: { plans: [], selectedId: null }, warning: 'Saved surveys could not be loaded. Load a JSON copy or create a new survey.', migrated: false }; }
}

type Options = { map: Map; active: boolean; vehicles: Vehicle[]; selectedVehicleId: string | null };

export function useSurveyWorkspace({ map, active, vehicles, selectedVehicleId }: Options) {
  const [loaded] = useState(loadWorkspace);
  const [workspace, setWorkspace] = useState(loaded.workspace);
  const [warning, setWarning] = useState(loaded.warning);
  const dirty = useRef(loaded.migrated);
  const previouslyActive = useRef(false);
  const plan = workspace.plans.find(item => item.reference.id === workspace.selectedId) ?? null;
  useEffect(() => {
    if (!dirty.current) return;
    try { localStorage.setItem(surveyWorkspaceKey, JSON.stringify({ version: 1, ...workspace })); }
    catch { setWarning('Surveys could not be saved in this browser. Use Save workspace to keep a JSON copy.'); }
  }, [workspace]);

  const setPlan = useCallback((update: SetStateAction<CpfPlan | null>) => {
    dirty.current = true;
    setWorkspace(current => {
      const selected = current.plans.find(item => item.reference.id === current.selectedId) ?? null;
      const next = typeof update === 'function' ? update(selected) : update;
      if (!next) {
        const plans = current.plans.filter(item => item.reference.id !== current.selectedId);
        return { plans, selectedId: plans[0]?.reference.id ?? null };
      }
      return { plans: selected ? current.plans.map(item => item.reference.id === current.selectedId ? next : item) : [...current.plans, next], selectedId: next.reference.id };
    });
  }, []);
  const select = (id: string) => {
    if (!workspace.plans.some(item => item.reference.id === id)) return;
    dirty.current = true;
    setWorkspace(current => ({ ...current, selectedId: id }));
  };
  const add = () => {
    if (workspace.plans.length >= 100) { setWarning('Keep at most 100 surveys in the workspace.'); return; }
    try {
      const center = map.getView().getCenter();
      if (!center) throw new Error('The map is not ready yet.');
      const [longitude, latitude] = toLonLat(center);
      let number = workspace.plans.length + 1;
      while (workspace.plans.some(item => item.reference.name === `Survey ${number}`)) number += 1;
      const reference = regenerate({ ...newCpfReference(longitude, latitude), name: `Survey ${number}`, count: 3 });
      const vehicleIds = selectedVehicleId && vehicles.some(vehicle => vehicle.id === selectedVehicleId) ? [selectedVehicleId] : [];
      const next = appendSurveys(workspace, [{ reference, vehicleIds, spacingM: 10 }], false);
      dirty.current = true; setWorkspace(next); setWarning(null);
    } catch (failure) { setWarning(failure instanceof Error ? failure.message : 'Cannot create a survey.'); }
  };
  useEffect(() => {
    if (active && !previouslyActive.current && !workspace.plans.length) add();
    previouslyActive.current = active;
  }, [active]);

  const duplicate = () => {
    if (!plan) return;
    try {
      const reference = { ...plan.reference, id: newMissionId(), name: `${plan.reference.name.slice(0, 195)} copy`,
        origin: [plan.reference.origin[0] + 20, plan.reference.origin[1] - 20] as [number, number] };
      const next = appendSurveys(workspace, [{ ...plan, reference }], false);
      dirty.current = true; setWorkspace(next); setWarning(null);
    } catch (failure) { setWarning(failure instanceof Error ? failure.message : 'Cannot duplicate this survey.'); }
  };
  const importPlans = (text: string, replace = false): number => {
    const imported = readSurveyDocuments(text);
    const next = appendSurveys(replace ? { plans: [], selectedId: null } : workspace, imported, !replace);
    dirty.current = true; setWorkspace(next); setWarning(null);
    return imported.length;
  };
  return { workspace, plan, setPlan, select, add, duplicate, remove: () => setPlan(null), importPlans, warning };
}
