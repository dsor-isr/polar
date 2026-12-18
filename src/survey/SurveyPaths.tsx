import { useMemo } from 'react';
import type Map from 'ol/Map.js';
import type { CpfPlan } from '../cpf/cpfPlan';
import { MissionMap } from '../missions/MissionMap';
import type { Mission } from '../missions/missions';
import type { Vehicle } from '../vehicles/vehicles';
import { vehicleColor } from '../vehicles/vehicles';
import { generateSurveyPaths } from './surveyPlan';

export function surveyDisplayPaths(plan: CpfPlan): Mission[] {
  try {
    const generated = generateSurveyPaths(plan);
    return generated.length ? generated.map(path => path.mission) : [plan.reference];
  } catch { return [plan.reference]; } // Keep an invalid draft visible for editing.
}

type Props = {
  map: Map; plans: CpfPlan[]; plan: CpfPlan | null; selectedPaths: Mission[]; active: boolean; selectable: boolean; vehicles: Vehicle[];
  onSelect: (id: string) => void; onChange: (mission: Mission) => void; onError: (message: string) => void;
};

export function SurveyPaths({ map, plans, plan, selectedPaths, active, selectable, vehicles, onSelect, onChange, onError }: Props) {
  const others = useMemo(() => plans.filter(item => item.reference.id !== plan?.reference.id).flatMap(item => surveyDisplayPaths(item).map(mission => ({ mission, owner: item.reference.id }))), [plans, plan?.reference.id]);
  const colors = (paths: Mission[]) => Object.fromEntries(paths.map(mission => [mission.id, vehicles.find(vehicle => vehicle.id === mission.vehicleId)?.color ?? (mission.vehicleId ? vehicleColor(mission.vehicleId) : '#a5e2c6')]));
  const pick = (id: string) => onSelect(others.find(item => item.mission.id === id)?.owner ?? plan?.reference.id ?? id);
  return <>
    {plan && <MissionMap map={map} label="Survey paths" missions={selectedPaths.length ? selectedPaths : [plan.reference]} selectedId={null} editingMission={plan.reference} colors={colors(selectedPaths.length ? selectedPaths : [plan.reference])}
      active={active} selectable={selectable} rotationSnapDegrees={45} movePoints={false} drawing={false} drawingAnchor={null} preview={[]} onSelect={() => onSelect(plan.reference.id)} onChange={onChange} onError={onError} />}
    {/* Put inactive strokes above the transparent selection box so overlapping
        surveys can still be selected by clicking their own paths. */}
    {others.length > 0 && <MissionMap map={map} label="Other survey paths" missions={others.map(item => item.mission)} selectedId={null} colors={colors(others.map(item => item.mission))}
      active={false} selectable={selectable} movePoints={false} drawing={false} drawingAnchor={null} preview={[]} onSelect={pick} onChange={onChange} onError={onError} />}
  </>;
}
