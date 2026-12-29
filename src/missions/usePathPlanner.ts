import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type Map from 'ol/Map.js';
import { fromLonLat } from 'ol/proj.js';
import { isCpfFleetName } from '../../shared/cpf';
import type { CpfAction, CpfFleetAssignment, CpfMember } from '../../shared/cpf';
import { localToLonLat, regenerate, segmentPoints, transformMission } from './missions';
import type { Mission, Point2 } from './missions';
import type { Vehicle } from '../vehicles/vehicles';
import { vehicleColor } from '../vehicles/vehicles';
import { placeReferenceStart } from '../cpf/cpfPlan';
import type { CpfPlan } from '../cpf/cpfPlan';
import { cpfMemberFromMission, readCpfConfig, readCpfGeneration, sendCpfAction } from '../cpf/cpfClient';
import type { CpfConfig } from '../cpf/cpfClient';
import type { CpfOutcome } from '../cpf/CpfVehicleList';
import { useCpfPanelDrag } from '../cpf/useCpfPanelDrag';
import { currentTopology, reorderTopology, suggestFleetName, vehiclesToLeave } from '../cpf/cpfFleet';
import { generateSurveyPaths } from '../survey/surveyPlan';

type Options = {
  map: Map; active: boolean; vehicles: Vehicle[]; onClose: () => void;
  invalidateUploads: boolean;
  plan: CpfPlan | null; setPlan: Dispatch<SetStateAction<CpfPlan | null>>;
  onImportPlans: (text: string) => number;
};

// Outcome text of a started cooperative mission; a topology applied mid-mission extends it.
export const FLEET_STARTED = 'PF + CPF start acknowledged';

// Acknowledged path uploads and PF/CPF sequencing for the survey being edited.
export function usePathPlanner({ map, active, vehicles, onClose, invalidateUploads, plan, setPlan, onImportPlans }: Options) {
  const [configs, setConfigs] = useState<Record<string, CpfConfig>>({});
  // Fleet name and topology edits; without them, the suggestion and the members' current topology apply.
  const [fleetNameDraft, setFleetName] = useState<string | null>(null);
  const [topologyDraft, setTopologyDraft] = useState<{ members: string[]; matrix: number[] } | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, CpfOutcome>>({});
  const [uploaded, setUploaded] = useState<Record<string, { signature: string; generation: string }>>({});
  const uploadContext = useRef(0);
  useEffect(() => {
    // Another planner can replace these same vehicle paths. Keep the draft,
    // but require a new acknowledgement before this planner starts them.
    if (invalidateUploads) { uploadContext.current += 1; setUploaded({}); }
  }, [invalidateUploads]);
  const [busy, setBusy] = useState(false);
  const operation = useRef(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tuning, setTuning] = useState(false);
  const [fileMessage, setFileMessage] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const updateConfigs = useCallback((values: Record<string, CpfConfig>) => setConfigs(current => ({ ...current, ...values })), []);
  const [, render] = useState(0);
  const panelRef = useRef<HTMLElement>(null);
  const panelDrag = useCpfPanelDrag(panelRef, active, 'polar-survey-panel-position.v1');
  const fitted = useRef(false);
  const fittedVehicleCount = useRef<number | null>(null);
  const fittedPlanId = useRef<string | null>(null);
  const selected = plan?.vehicleIds ?? [];
  const signature = JSON.stringify(plan);
  const suggestedFleetName = suggestFleetName(selected, vehicles);
  const fleetName = fleetNameDraft?.trim() || suggestedFleetName;
  // Members are in lane order; reordering lanes keeps an edited topology's links.
  const matrix = (topologyDraft && reorderTopology(topologyDraft.members, topologyDraft.matrix, selected)) ?? currentTopology(fleetName, selected, vehicles);
  const setMatrix = (update: (values: number[]) => number[]) => setTopologyDraft({ members: selected, matrix: update(matrix) });
  const resetFleet = () => { setFleetName(null); setTopologyDraft(null); };
  const fleet = useMemo(() => {
    try { return { paths: plan ? generateSurveyPaths(plan) : [], error: null }; }
    catch (failure) { return { paths: [], error: failure instanceof Error ? failure.message : 'Cannot generate parallel paths.' }; }
  }, [plan]);
  const generated = useMemo(() => fleet.paths.map(path => path.mission), [fleet.paths]);
  const colors = Object.fromEntries(generated.map(m => [m.id, vehicles.find(v => v.id === m.vehicleId)?.color ?? vehicleColor(m.vehicleId)]));
  const cooperative = selected.length > 1;
  const allUploaded = selected.length > 0 && selected.every(id => uploaded[id]?.signature === signature && (!cooperative || !configs[id] || uploaded[id]?.generation === configs[id].generation));
  const uploadCount = selected.filter(id => uploaded[id]?.signature === signature).length;

  const positionAtVehicles = (reference: Mission, ids: string[]): Mission => {
    const members = vehicles.filter(v => (ids.length ? ids.includes(v.id) : true) && v.navigation);
    const first = members[0]?.navigation;
    if (!first) return placeReferenceStart(reference, reference.origin);
    if (members.some(v => v.navigation!.utm_position.utm_zone !== first.utm_position.utm_zone || v.navigation!.utm_position.northp !== first.utm_position.northp)) throw new Error('Choose vehicles using the same UTM frame.');
    const position: Point2 = [members.reduce((sum, v) => sum + v.navigation!.utm_position.easting, 0) / members.length,
      members.reduce((sum, v) => sum + v.navigation!.utm_position.northing, 0) / members.length];
    return placeReferenceStart({ ...reference, zone: first.utm_position.utm_zone, north: first.utm_position.northp }, position);
  };
  useEffect(() => {
    if (!plan) return;
    const redraw = () => render(value => value + 1);
    map.on('postrender', redraw);
    return () => { map.un('postrender', redraw); };
  }, [map, plan !== null]);
  useEffect(() => {
    if (!active) return;
    const close = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('dialog[open], [data-window-resizing=true]') || panelRef.current?.dataset.moving === 'true' || panelRef.current?.querySelector('[data-cpf-reordering=true]')) return;
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) { event.preventDefault(); event.stopPropagation(); if (!operation.current) onClose(); }
      else if (event.key.startsWith('Arrow') && !operation.current && !(event.target instanceof Element && event.target.closest('input,select,textarea,button,summary,[contenteditable="true"]'))) {
        event.preventDefault(); event.stopPropagation();
        const stepM = event.shiftKey ? 10 : 1;
        setPlan(current => current ? { ...current, reference: { ...current.reference, origin: [current.reference.origin[0] + (event.key === 'ArrowRight' ? stepM : event.key === 'ArrowLeft' ? -stepM : 0), current.reference.origin[1] + (event.key === 'ArrowUp' ? stepM : event.key === 'ArrowDown' ? -stepM : 0)] } } : current);
      }
    };
    window.addEventListener('keydown', close, true);
    return () => { window.removeEventListener('keydown', close, true); };
  }, [active, map, onClose]);

  const edit = (reference: Mission) => { if (!operation.current) { setPlan(current => current ? { ...current, reference } : current); setError(null); } };
  const patch = (change: Partial<Mission>) => {
    if (!plan) return;
    try {
      const reference = { ...plan.reference, ...change };
      edit(plan.reference.preset === 'custom' ? transformMission(plan.reference, reference.width, reference.height, reference.rotation)
        : regenerate(reference));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Invalid mission dimensions.'); }
  };
  const selectVehicle = (id: string, checked: boolean) => {
    if (!plan) return;
    const vehicleIds = checked ? [...selected, id] : selected.filter(value => value !== id);
    if (vehicleIds.length > 16) { setError('Choose up to 16 vehicles.'); return; }
    let reference = plan.reference;
    if (checked && selected.length === 0) {
      try { reference = positionAtVehicles(reference, vehicleIds); fitted.current = false; }
      catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place mission.'); }
    }
    setPlan({ ...plan, reference, vehicleIds });
  };
  const fitFleet = (pathsToFit?: Mission[]) => {
    const paths = pathsToFit ?? (generated.length ? generated : plan ? [plan.reference] : []);
    const points = paths.flatMap(m => m.segments.flatMap(s => segmentPoints(s).map(point => fromLonLat(localToLonLat(m, point)))));
    if (!points.length) return;
    const size = map.getSize() ?? [800, 600], mobile = size[0] < 700;
    const bounds = [Infinity, Infinity, -Infinity, -Infinity];
    for (const point of points) { bounds[0] = Math.min(bounds[0], point[0]); bounds[1] = Math.min(bounds[1], point[1]); bounds[2] = Math.max(bounds[2], point[0]); bounds[3] = Math.max(bounds[3], point[1]); }
    const panel = panelRef.current;
    const box = panel?.getBoundingClientRect(), parentBox = map.getViewport()?.getBoundingClientRect();
    // Leave room for the bottom map attribution and the rotation handle above.
    const padding = [40, 40, 65, 40];
    if (box && parentBox) {
      const left = box.left - parentBox.left, top = box.top - parentBox.top;
      if (mobile) {
        if (top + box.height / 2 < size[1] / 2) padding[0] = Math.min(size[1] - 100, top + box.height + 35);
        else padding[2] = Math.min(size[1] - 100, size[1] - top + 35);
      } else if (left + box.width / 2 < size[0] / 2) padding[3] = Math.min(size[0] - 100, left + box.width + 65);
      else padding[1] = Math.min(size[0] - 100, size[0] - left + 65);
    }
    map.getView().fit(bounds, { padding, duration: 200, maxZoom: 21 });
  };
  useEffect(() => {
    if (!active) { fitted.current = false; fittedVehicleCount.current = null; fittedPlanId.current = null; return; }
    // Reveal newly assigned lanes, then leave the view stable during map edits.
    const needsFit = !fitted.current || fittedVehicleCount.current !== selected.length || fittedPlanId.current !== plan?.reference.id;
    if (plan && needsFit) {
      fitFleet(); fitted.current = true; fittedVehicleCount.current = selected.length; fittedPlanId.current = plan.reference.id;
    }
  }, [active, generated]);
  const loadConfigurations = async (ids: string[]) => {
    const loaded: Record<string, CpfConfig> = {};
    await Promise.all(ids.map(async id => { try { loaded[id] = await readCpfConfig(id); } catch (failure) { throw new Error(`${id}: ${failure instanceof Error ? failure.message : 'Cannot read CPF configuration.'}`); } }));
    if (ids.some(id => loaded[id].generation !== loaded[ids[0]].generation)) throw new Error('CPF configurations must come from the same ROS source.');
    setConfigs(current => ({ ...current, ...loaded }));
    return loaded;
  };
  const run = async (action: CpfAction, targets = selected, debug = false) => {
    if (operation.current || !targets.length) return;
    const context = uploadContext.current;
    operation.current = true; setBusy(true); setError(null);
    setProgress(action === 'upload' ? 'Preparing fleet upload…' : 'Sending fleet command…');
    try {
      let generation: string;
      const starting = action === 'start-mission' || (!cooperative && action === 'start-pf');
      if (action === 'upload' || starting || action === 'fleet') {
        if (action !== 'fleet' && (fleet.error || !generated.length)) throw new Error(fleet.error ?? 'Select the fleet vehicles first.');
        if (cooperative || action === 'fleet') {
          const loaded = await loadConfigurations(targets);
          generation = loaded[targets[0]].generation;
        } else generation = await readCpfGeneration(targets[0]);
        if (starting && !debug && targets.some(id => uploaded[id]?.signature !== signature || uploaded[id]?.generation !== generation)) {
          setUploaded(current => Object.fromEntries(Object.entries(current).filter(([id]) => !targets.includes(id))));
          throw new Error('The plan or ROS source changed. Upload the paths again before starting.');
        }
      } else generation = await readCpfGeneration(targets[0]);
      const members: CpfMember[] = targets.map(vehicleId => {
        if (action !== 'upload') return { vehicleId, sections: [] };
        const mission = generated.find(m => m.vehicleId === vehicleId);
        const vehicle = vehicles.find(v => v.id === vehicleId);
        if (!mission || !vehicle?.isDiscovered || !vehicle.navigation || vehicle.lastReceivedAtMs === null || Date.now() - vehicle.lastReceivedAtMs > 5000) throw new Error(`${vehicleId}: fresh navigation is required to upload.`);
        if (mission.zone !== vehicle.navigation.utm_position.utm_zone || mission.north !== vehicle.navigation.utm_position.northp) throw new Error(`${vehicleId}: mission and navigation UTM frames must match. Use Place at vehicles.`);
        return cpfMemberFromMission(mission);
      });
      // Uploading or applying the whole fleet assigns it: its name, its members
      // in lane order and their topology. Individual vehicle actions keep the fleet.
      let assignment: CpfFleetAssignment | undefined;
      if (cooperative && !debug && (action === 'upload' || action === 'fleet')) {
        if (!isCpfFleetName(fleetName)) throw new Error('Name the fleet with a letter, then letters, digits or _.');
        assignment = { name: fleetName, topology: matrix, leave: vehiclesToLeave(fleetName, targets, vehicles) };
      }
      if (action === 'upload') setUploaded(current => Object.fromEntries(Object.entries(current).filter(([id]) => !targets.includes(id))));
      setProgress(action === 'upload' ? `Uploading ${targets.length} generated paths…` : action === 'start-mission' ? 'Starting PF, then CPF across the fleet…' : 'Waiting for acknowledgements…');
      const results = await sendCpfAction(generation, action, members, { fleet: assignment });
      const text = action === 'upload' ? 'Path uploaded' : action === 'start-mission' ? FLEET_STARTED : action === 'start-pf' && !cooperative ? 'PF start acknowledged' : action === 'stop-mission' ? 'Stop acknowledged' : action === 'fleet' ? `Fleet ${fleetName} applied` : `${action.replaceAll('-', ' ')} acknowledged`;
      setOutcomes(current => ({ ...current, ...Object.fromEntries(results.filter(result => targets.includes(result.vehicleId)).map(result => {
        // A topology applied mid-mission leaves the mission shown as started.
        const running = action === 'fleet' && !!current[result.vehicleId]?.text.startsWith(FLEET_STARTED);
        return [result.vehicleId, { text: result.success ? (running ? `${FLEET_STARTED} · topology applied` : text) : 'Action failed', detail: result.message, failed: !result.success }];
      })) }));
      if (action === 'upload' && context === uploadContext.current) setUploaded(current => ({ ...current, ...Object.fromEntries(results.filter(r => r.success && targets.includes(r.vehicleId)).map(r => [r.vehicleId, { signature, generation }])) }));
      if (action === 'stop-mission' || action === 'stop-pf') setUploaded(current => Object.fromEntries(Object.entries(current).filter(([id]) => !targets.includes(id))));
      // A vehicle leaving the fleet is not in the list, so report it here.
      const notLeft = results.filter(result => !targets.includes(result.vehicleId) && !result.success);
      if (notLeft.length) setError(`Fleet not changed. ${notLeft.map(result => `${result.vehicleId}: ${result.message}`).join(' ')}`);
      else if (results.some(result => !result.success)) setError('Some vehicles did not acknowledge the action. Open their menu for details or retry.');
    } catch (failure) { setError(`${failure instanceof Error ? failure.message : 'Request failed; outcomes uncertain.'} No automatic retry.`); }
    finally { operation.current = false; setBusy(false); setProgress(null); }
  };
  const importFile = async (file: File | undefined) => {
    if (!file || operation.current) return;
    operation.current = true; setBusy(true); setError(null); setFileMessage(null);
    try {
      if (file.size > 2_000_000) throw new Error('Mission files must be smaller than 2 MB.');
      const added = onImportPlans(await file.text());
      // Imported designs require a new upload and fresh configuration reads.
      // Loading a file never acknowledges or changes a running ROS mission.
      fitted.current = false;
      setUploaded({}); setOutcomes({}); setConfigs({}); resetFleet();
      setFileMessage(added ? `Added ${added} ${added === 1 ? 'survey' : 'surveys'} from ${file.name}.` : `Loaded ${file.name}.`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot load this mission file.'); }
    finally { operation.current = false; setBusy(false); }
  };
  return { plan, setPlan, configs, matrix, setMatrix, fleetNameDraft, setFleetName, fleetName, suggestedFleetName, resetFleet,
    outcomes, uploaded, busy, progress, error, setError, tuning, setTuning, fileMessage, setFileMessage, fileInput,
    updateConfigs, panelRef, panelDrag, selected, signature, fleet, generated, colors, allUploaded, uploadCount,
    cooperative, edit, patch, selectVehicle, positionAtVehicles, fitFleet, run, importFile };
}

export type PathPlanner = ReturnType<typeof usePathPlanner>;
