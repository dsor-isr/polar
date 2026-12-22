import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type Map from 'ol/Map.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { isRecord } from '../../shared/telemetry';
import { isCpfFleetName } from '../../shared/cpf';
import type { CpfAction, CpfFleetAssignment, CpfMember } from '../../shared/cpf';
import { localToLonLat, regenerate, segmentPoints, transformMission } from './missions';
import type { Mission, Point2 } from './missions';
import { readCpfMissionDocument, validateMission } from './missionFiles';
import type { Vehicle } from '../vehicles/vehicles';
import { vehicleColor } from '../vehicles/vehicles';
import { generateCpfFleet, newCpfReference, placeReferenceStart } from '../cpf/cpfPlan';
import type { CpfPlan } from '../cpf/cpfPlan';
import { cpfMemberFromMission, readCpfConfig, readCpfGeneration, sendCpfAction } from '../cpf/cpfClient';
import type { CpfConfig } from '../cpf/cpfClient';
import type { CpfOutcome } from '../cpf/CpfVehicleList';
import { useCpfPanelDrag } from '../cpf/useCpfPanelDrag';
import { currentTopology, reorderTopology, suggestFleetName, vehiclesToLeave } from '../cpf/cpfFleet';
import { generateSurveyPaths, readSurveyDocument } from '../survey/surveyPlan';

function loadPlan(storageKey: string): CpfPlan | null {
  try {
    const saved = localStorage.getItem(storageKey);
    if (!saved) return null;
    const value: unknown = JSON.parse(saved);
    if (!isRecord(value) || !Array.isArray(value.vehicleIds) || value.vehicleIds.length > 16 || !value.vehicleIds.every(id => typeof id === 'string' && /^[\w-]+$/.test(id))
      || new Set(value.vehicleIds).size !== value.vehicleIds.length || typeof value.spacingM !== 'number' || !Number.isFinite(value.spacingM) || value.spacingM <= 0) return null;
    validateMission(value.reference);
    return { reference: value.reference, spacingM: value.spacingM, vehicleIds: value.vehicleIds };
  } catch { return null; }
}

type Options = {
  map: Map; active: boolean; vehicles: Vehicle[]; onClose: () => void;
  storageKey?: string; positionKey?: string; allowSingleVehicle?: boolean; initialVehicleId?: string | null;
  invalidateUploads?: boolean;
  planState?: { plan: CpfPlan | null; setPlan: Dispatch<SetStateAction<CpfPlan | null>> };
  onImportPlans?: (text: string) => number;
};

// CPF and Survey share acknowledged path preparation and fleet sequencing;
// each tool keeps its own draft, window position and session acknowledgements.
// Outcome text of a started cooperative mission; a topology applied mid-mission extends it.
export const FLEET_STARTED = 'PF + CPF start acknowledged';

export function usePathPlanner({ map, active, vehicles, onClose, storageKey = 'polar-cpf-plan.v2',
  positionKey = 'polar-cpf-panel-position.v1', allowSingleVehicle = false, initialVehicleId, invalidateUploads = false, planState, onImportPlans }: Options) {
  const [storedPlan, setStoredPlan] = useState<CpfPlan | null>(() => planState ? null : loadPlan(storageKey));
  const plan = planState ? planState.plan : storedPlan;
  const setPlan = planState?.setPlan ?? setStoredPlan;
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
  const panelDrag = useCpfPanelDrag(panelRef, active && (!!plan || !!planState), positionKey);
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
    try { return { paths: plan ? allowSingleVehicle ? generateSurveyPaths(plan) : generateCpfFleet(plan) : [], error: null }; }
    catch (failure) { return { paths: [], error: failure instanceof Error ? failure.message : 'Cannot generate parallel paths.' }; }
  }, [plan, allowSingleVehicle]);
  const generated = useMemo(() => fleet.paths.map(path => path.mission), [fleet.paths]);
  const colors = Object.fromEntries(generated.map(m => [m.id, vehicles.find(v => v.id === m.vehicleId)?.color ?? vehicleColor(m.vehicleId)]));
  const minimumVehicles = allowSingleVehicle ? 1 : 2;
  const cooperative = !allowSingleVehicle || selected.length > 1;
  const allUploaded = selected.length >= minimumVehicles && selected.every(id => uploaded[id]?.signature === signature && (!cooperative || !configs[id] || uploaded[id]?.generation === configs[id].generation));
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
    if (!active || plan || planState) return;
    try {
      const nav = vehicles.find(v => v.navigation)?.navigation;
      const center = toLonLat(map.getView().getCenter()!);
      let reference = newCpfReference(nav?.global_position.longitude ?? center[0], nav?.global_position.latitude ?? center[1]);
      if (allowSingleVehicle) reference = regenerate({ ...reference, name: 'Survey 1', count: 3 });
      let vehicleIds: string[] = [];
      try { const legacy: unknown = JSON.parse(allowSingleVehicle ? '{}' : localStorage.getItem('polar-cpf-assignments.v1') ?? '{}'); if (isRecord(legacy)) vehicleIds = Object.keys(legacy).filter(id => /^[\w-]+$/.test(id)).slice(0, 16); } catch { /* Older optional selection. */ }
      if (allowSingleVehicle && initialVehicleId && vehicles.some(v => v.id === initialVehicleId)) vehicleIds = [initialVehicleId];
      setPlan({ reference: positionAtVehicles(reference, vehicleIds), vehicleIds, spacingM: 10 });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place the mission.'); }
  }, [active, plan, vehicles, map]);
  useEffect(() => { if (plan && !planState) { try { localStorage.setItem(storageKey, JSON.stringify(plan)); } catch { setError('The design could not be saved in this browser. Use Save JSON to keep a copy.'); } } }, [plan, storageKey, planState]);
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
      try { reference = positionAtVehicles(reference, vehicleIds); if (allowSingleVehicle) fitted.current = false; }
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
    const needsFit = !fitted.current || (allowSingleVehicle && (fittedVehicleCount.current !== selected.length || fittedPlanId.current !== plan?.reference.id));
    if (plan && needsFit && (generated.length >= minimumVehicles || allowSingleVehicle)) {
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
      const starting = action === 'start-mission' || (allowSingleVehicle && !cooperative && action === 'start-pf');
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
      const text = await file.text();
      let added = 0;
      if (onImportPlans) added = onImportPlans(text);
      else {
        const loaded = allowSingleVehicle ? readSurveyDocument(text) : readCpfMissionDocument(text);
        setPlan(loaded);
      }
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
    cooperative, minimumVehicles, edit, patch, selectVehicle, positionAtVehicles, fitFleet, run, importFile };
}

export type PathPlanner = ReturnType<typeof usePathPlanner>;
