import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type Map from 'ol/Map.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { isRecord } from '../../shared/telemetry';
import type { CpfAction, CpfMember } from '../../shared/cpf';
import { changePreset, localToLonLat, missionStats, PRESETS, regenerate, segmentPoints, transformMission } from '../missions/missions';
import type { Mission, Point2, Preset } from '../missions/missions';
import { downloadMission, missionDocument, readCpfMissionDocument, validateMission } from '../missions/missionFiles';
import { MissionMap } from '../missions/MissionMap';
import { vehicleColor } from '../vehicles/vehicles';
import type { Vehicle } from '../vehicles/vehicles';
import { cpfPresets, generateCpfFleet, newCpfReference, placeReferenceStart } from './cpfPlan';
import type { CpfPlan } from './cpfPlan';
import { cpfMemberFromMission, readCpfConfig, readCpfGeneration, sendCpfAction } from './cpfClient';
import type { CpfConfig } from './cpfClient';
import { CpfGainsDialog } from './CpfGainsDialog';
import { CpfVehicleList } from './CpfVehicleList';
import type { CpfOutcome } from './CpfVehicleList';
import { useCpfPanelDrag } from './useCpfPanelDrag';

const planKey = 'polar-cpf-plan.v2';
function loadPlan(): CpfPlan | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(planKey) ?? 'null');
    if (!isRecord(value) || !Array.isArray(value.vehicleIds) || value.vehicleIds.length > 16 || !value.vehicleIds.every(id => typeof id === 'string' && /^[\w-]+$/.test(id))
      || new Set(value.vehicleIds).size !== value.vehicleIds.length || typeof value.spacingM !== 'number' || !Number.isFinite(value.spacingM) || value.spacingM <= 0) return null;
    validateMission(value.reference);
    return { reference: value.reference, spacingM: value.spacingM, vehicleIds: value.vehicleIds };
  } catch { return null; }
}
function NumberField({ label, value, disabled, min, max, step = 'any', onChange }: { label: string; value: number; disabled: boolean; min?: number; max?: number; step?: string; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(Number(value.toFixed(3)))), [value]);
  return <label>{label}<input type="number" value={draft} disabled={disabled} min={min} max={max} step={step} onChange={event => setDraft(event.target.value)} onBlur={() => {
    const next = Number(draft);
    if (draft.trim() && Number.isFinite(next) && (min === undefined || next >= min) && (max === undefined || next <= max) && (step !== '1' || Number.isInteger(next))) onChange(next);
    setDraft(String(Number(value.toFixed(3))));
  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>;
}

type Props = { map: Map; active: boolean; vehicles: Vehicle[]; missions: Mission[]; onClose: () => void };
export function CpfTool({ map, active, vehicles, missions, onClose }: Props) {
  const [plan, setPlan] = useState<CpfPlan | null>(loadPlan);
  const [configs, setConfigs] = useState<Record<string, CpfConfig>>({});
  const [matrix, setMatrix] = useState<number[]>([]);
  const [outcomes, setOutcomes] = useState<Record<string, CpfOutcome>>({});
  const [uploaded, setUploaded] = useState<Record<string, { signature: string; generation: string }>>({});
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
  const panelDrag = useCpfPanelDrag(panelRef, active && !!plan);
  const fitted = useRef(false);
  const selected = plan?.vehicleIds ?? [];
  const signature = JSON.stringify(plan);
  const fleet = useMemo(() => {
    try { return { paths: plan ? generateCpfFleet(plan) : [], error: null }; }
    catch (failure) { return { paths: [], error: failure instanceof Error ? failure.message : 'Cannot generate parallel paths.' }; }
  }, [plan]);
  const generated = useMemo(() => fleet.paths.map(path => path.mission), [fleet.paths]);
  const colors = Object.fromEntries(generated.map(m => [m.id, vehicles.find(v => v.id === m.vehicleId)?.color ?? vehicleColor(m.vehicleId)]));
  const allUploaded = selected.length >= 2 && selected.every(id => uploaded[id]?.signature === signature && (!configs[id] || uploaded[id]?.generation === configs[id].generation));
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
    if (!active || plan) return;
    try {
      const nav = vehicles.find(v => v.navigation)?.navigation;
      const center = toLonLat(map.getView().getCenter()!);
      const reference = newCpfReference(nav?.global_position.longitude ?? center[0], nav?.global_position.latitude ?? center[1]);
      let vehicleIds: string[] = [];
      try { const legacy: unknown = JSON.parse(localStorage.getItem('polar-cpf-assignments.v1') ?? '{}'); if (isRecord(legacy)) vehicleIds = Object.keys(legacy).filter(id => /^[\w-]+$/.test(id)).slice(0, 16); } catch { /* Older optional selection. */ }
      setPlan({ reference: positionAtVehicles(reference, vehicleIds), vehicleIds, spacingM: 10 });
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place the mission.'); }
  }, [active, plan, vehicles, map]);
  useEffect(() => { if (plan) { try { localStorage.setItem(planKey, JSON.stringify(plan)); } catch { setError('The fleet design could not be saved in this browser.'); } } }, [plan]);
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
    if (checked && selected.length === 0) { try { reference = positionAtVehicles(reference, vehicleIds); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place mission.'); } }
    setPlan({ ...plan, reference, vehicleIds });
  };
  const fitFleet = () => {
    const points = generated.flatMap(m => m.segments.flatMap(s => segmentPoints(s).map(point => fromLonLat(localToLonLat(m, point)))));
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
    if (!active) { fitted.current = false; return; }
    // Reveal the fleet once, then leave the view stable during map edits.
    if (!fitted.current && generated.length >= 2) { fitFleet(); fitted.current = true; }
  }, [active, generated]);
  const loadConfigurations = async (ids: string[]) => {
    const loaded: Record<string, CpfConfig> = {};
    await Promise.all(ids.map(async id => { try { loaded[id] = await readCpfConfig(id); } catch (failure) { throw new Error(`${id}: ${failure instanceof Error ? failure.message : 'Cannot read CPF configuration.'}`); } }));
    const first = loaded[ids[0]];
    if (!first || new Set(ids.map(id => loaded[id].id)).size !== ids.length || ids.some(id => loaded[id].matrix.length !== first.matrix.length || loaded[id].generation !== first.generation)) throw new Error('CPF configurations need unique vehicle IDs, equal topology sizes and the same ROS source.');
    setConfigs(current => ({ ...current, ...loaded }));
    setMatrix(current => current.length ? current : first.matrix);
    return loaded;
  };
  const run = async (action: CpfAction, targets = selected, debug = false) => {
    if (operation.current || !targets.length) return;
    operation.current = true; setBusy(true); setError(null);
    setProgress(action === 'upload' ? 'Preparing fleet upload…' : 'Sending fleet command…');
    try {
      let generation: string;
      if (action === 'upload' || action === 'start-mission' || action === 'topology') {
        if (action !== 'topology' && (fleet.error || !generated.length)) throw new Error(fleet.error ?? 'Select the fleet vehicles first.');
        const loaded = await loadConfigurations(targets);
        generation = loaded[targets[0]].generation;
        if (action === 'start-mission' && !debug && targets.some(id => uploaded[id]?.signature !== signature || uploaded[id]?.generation !== generation)) throw new Error('The plan or ROS source changed. Upload fleet again before starting.');
      } else generation = await readCpfGeneration(targets[0]);
      const members: CpfMember[] = targets.map(vehicleId => {
        if (action !== 'upload') return { vehicleId, sections: [] };
        const mission = generated.find(m => m.vehicleId === vehicleId);
        const vehicle = vehicles.find(v => v.id === vehicleId);
        if (!mission || !vehicle?.isDiscovered || !vehicle.navigation || vehicle.lastReceivedAtMs === null || Date.now() - vehicle.lastReceivedAtMs > 5000) throw new Error(`${vehicleId}: fresh navigation is required to upload.`);
        if (mission.zone !== vehicle.navigation.utm_position.utm_zone || mission.north !== vehicle.navigation.utm_position.northp) throw new Error(`${vehicleId}: mission and navigation UTM frames must match. Use Place at vehicles.`);
        return cpfMemberFromMission(mission);
      });
      if (action === 'upload') setUploaded(current => Object.fromEntries(Object.entries(current).filter(([id]) => !targets.includes(id))));
      setProgress(action === 'upload' ? `Uploading ${targets.length} generated paths…` : action === 'start-mission' ? 'Starting PF, then CPF across the fleet…' : 'Waiting for acknowledgements…');
      const results = await sendCpfAction(generation, action, members, matrix);
      const text = action === 'upload' ? 'Path uploaded' : action === 'start-mission' ? 'PF + CPF start acknowledged' : action === 'stop-mission' ? 'Stop acknowledged' : action === 'topology' ? 'Topology applied' : `${action.replaceAll('-', ' ')} acknowledged`;
      setOutcomes(current => ({ ...current, ...Object.fromEntries(results.map(result => [result.vehicleId, { text: result.success ? text : 'Action failed', detail: result.message, failed: !result.success }])) }));
      if (action === 'upload') setUploaded(current => ({ ...current, ...Object.fromEntries(results.filter(r => r.success).map(r => [r.vehicleId, { signature, generation }])) }));
      if (action === 'stop-mission') setUploaded(current => Object.fromEntries(Object.entries(current).filter(([id]) => !targets.includes(id))));
      if (results.some(result => !result.success)) setError('Some vehicles did not acknowledge the action. Open their menu for details or retry.');
    } catch (failure) { setError(`${failure instanceof Error ? failure.message : 'Request failed; outcomes uncertain.'} No automatic retry.`); }
    finally { operation.current = false; setBusy(false); setProgress(null); }
  };
  const refreshConfiguration = async () => {
    if (operation.current || !selected.length) return;
    operation.current = true; setBusy(true); setError(null);
    try { const loaded = await loadConfigurations(selected); setMatrix(loaded[selected[0]].matrix); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Configuration unavailable.'); }
    finally { operation.current = false; setBusy(false); }
  };
  const importFile = async (file: File | undefined) => {
    if (!file || operation.current) return;
    operation.current = true; setBusy(true); setError(null); setFileMessage(null);
    try {
      if (file.size > 2_000_000) throw new Error('Mission files must be smaller than 2 MB.');
      const loaded = readCpfMissionDocument(await file.text());
      // Imported designs require a new upload and fresh configuration reads.
      // Loading a file never acknowledges or changes a running ROS mission.
      fitted.current = false;
      setPlan(loaded); setUploaded({}); setOutcomes({}); setConfigs({}); setMatrix([]);
      setFileMessage(`Loaded ${file.name}.`);
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot load this mission file.'); }
    finally { operation.current = false; setBusy(false); }
  };
  if (!plan) return null;
  const reference = plan.reference;
  const roster = [...vehicles, ...selected.filter(id => !vehicles.some(v => v.id === id)).map(id => ({ id, name: id, color: vehicleColor(id) }))];
  const n = Math.sqrt(matrix.length);
  const stats = generated[0] ? missionStats(generated[0]) : null;
  return <>
    <MissionMap map={map} label="CPF fleet paths" missions={generated.length ? generated : [reference]} selectedId={null} editingMission={reference} colors={generated.length ? colors : { [reference.id]: '#91a7ad' }} active={active && !busy} movePoints={false} drawing={false} drawingAnchor={null} preview={[]} onSelect={() => {}} onChange={edit} onError={setError} />
    {active && <section ref={panelRef} className="cpf-tool" data-workspace-window="planner" style={panelDrag.style} data-moving={panelDrag.moving ? 'true' : undefined} aria-label="Cooperative mission tool">
      <div className="cpf-heading" {...panelDrag.headerProps}><button type="button" className="cpf-panel-drag" aria-label="Move fleet planner" title="Drag to move the window, or use arrow keys" onKeyDown={panelDrag.onKeyDown}>⠿</button><div><span className="cpf-eyebrow">FLEET PLANNER</span><h2>Cooperative mission</h2></div><button disabled={busy} onClick={onClose} aria-label="Close CPF tool">×</button></div>
      <div className="cpf-content">
        <div className="cpf-file-actions"><input aria-label="Fleet mission name" maxLength={200} disabled={busy} value={reference.name} onChange={event => edit({ ...reference, name: event.target.value })} />
          <button disabled={busy || !!fleet.error} onClick={() => {
            try {
              const filename = `${reference.name.replace(/[^a-z0-9_-]/gi, '_') || 'cooperative-mission'}.json`;
              downloadMission(filename, missionDocument([], [plan])); setFileMessage(`Exported ${filename}.`); setError(null);
            } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot save this mission file.'); }
          }}>Save JSON</button>
          <button disabled={busy} onClick={() => fileInput.current?.click()}>Load JSON</button>
          <input ref={fileInput} hidden aria-label="Load CPF mission file" type="file" accept=".json,application/json" disabled={busy} onChange={event => {
            const file = event.target.files?.[0]; event.target.value = ''; void importFile(file);
          }} /></div>
        {fileMessage && <p className="cpf-file-message" role="status">{fileMessage}</p>}
        <section className="cpf-design" aria-label="Fleet mission design">
          <label className="cpf-template">Mission<select aria-label="Fleet mission template" disabled={busy} value={reference.preset === 'custom' ? 'custom' : reference.preset} onChange={event => {
            try {
              if (event.target.value.startsWith('saved:')) { const saved = missions.find(m => m.id === event.target.value.slice(6)); if (saved) edit({ ...saved, id: reference.id, preset: 'custom' }); }
              else edit(changePreset(reference, event.target.value as Preset));
            } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot use this mission.'); }
          }}>{PRESETS.filter(p => cpfPresets.some(value => value === p.value)).map(p => <option key={p.value} value={p.value}>{p.label}</option>)}{reference.preset === 'custom' && <option value="custom">Saved / custom route</option>}{missions.length > 0 && <optgroup label="Saved missions">{missions.map(m => <option key={m.id} value={`saved:${m.id}`}>{m.name}</option>)}</optgroup>}</select></label>
          <div className="cpf-design-fields">
            <NumberField label="Length (m)" value={reference.height} disabled={busy} min={1} onChange={height => patch({ height })} />
            <NumberField label="Width (m)" value={reference.width} disabled={busy} min={1} onChange={width => patch({ width })} />
            {reference.preset !== 'custom' && <NumberField label={reference.preset.startsWith('lawnmower') ? 'Legs' : 'Repeats'} value={reference.count} min={reference.preset.startsWith('lawnmower') ? 2 : 1} max={50} step="1" disabled={busy} onChange={count => patch({ count })} />}
            <NumberField label="Heading (°)" value={reference.rotation} disabled={busy} onChange={rotation => patch({ rotation })} />
            <NumberField label="Reference speed (m/s)" value={reference.speed} min={.01} disabled={busy} onChange={speed => { if (reference.preset === 'custom') edit({ ...reference, speed, segments: reference.segments.map(s => ({ ...s, speed: s.speed * speed / reference.speed })) }); else patch({ speed }); }} />
            <NumberField label="Vehicle spacing (m)" value={plan.spacingM} min={.1} disabled={busy} onChange={spacingM => setPlan({ ...plan, spacingM })} />
          </div>
          <div className="cpf-placement"><button disabled={busy} onClick={() => { try { edit(positionAtVehicles(reference, selected)); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place fleet.'); } }}>Place at vehicles</button><button disabled={!generated.length} onClick={fitFleet}>Show fleet</button></div>
          <p className="cpf-design-hint">Drag any path to move the fleet; use the handles to resize or rotate. Turn speeds adjust together.</p>
        </section>
        <CpfVehicleList vehicles={roster} vehicleIds={selected} spacingM={plan.spacingM} disabled={busy} uploadDisabled={!!fleet.error} configs={configs} outcomes={outcomes}
          changed={id => !!uploaded[id] && uploaded[id].signature !== signature} onSelect={selectVehicle}
          onReorder={vehicleIds => { if (!operation.current) setPlan(current => current ? { ...current, vehicleIds } : current); }}
          onAction={(action, id) => { void run(action, [id], true); }} />
        <details className="cpf-advanced"><summary>Topology & configuration</summary><button disabled={busy || selected.length < 2} onClick={() => { void refreshConfiguration(); }}>Read fleet configuration</button><p>Vehicles use their configured CPF fleet. Use Tune CPF to edit gains while the mission is running.</p>
          {!!matrix.length && <><div className="cpf-matrix">{Array.from({ length: n }, (_, row) => <div key={row}><span>ID {row}</span>{Array.from({ length: n }, (_, col) => <label key={col}><input type="checkbox" aria-label={`ID ${row} uses ID ${col}`} disabled={busy || row === col} checked={matrix[row * n + col] === 1} onChange={event => setMatrix(values => values.map((x, i) => i === row * n + col ? Number(event.target.checked) : x))} />{col}</label>)}</div>)}</div><p>Rows receive from columns.</p><button disabled={busy || selected.length < 2} onClick={() => { void run('topology'); }}>Apply topology to fleet</button>{selected.map(id => configs[id] && <p key={id}>{id}: kε {configs[id].gains[0]}, c₀ {configs[id].gains[1]}, c₁ {configs[id].gains[2]}, α {configs[id].gains[3]}</p>)}</>}
          <div className="cpf-actions"><button disabled={busy || !selected.length} onClick={() => { void run('start-pf'); }}>Start PF only</button><button disabled={busy || !selected.length} onClick={() => { void run('start-cpf'); }}>Start CPF only</button><button disabled={busy || !selected.length} onClick={() => { void run('stop-cpf'); }}>Stop CPF only</button></div>
        </details>
        {fleet.error && <p className="cpf-error" role="alert">{fleet.error}</p>}{error && <p className="cpf-error" role="alert">{error}</p>}
      </div>
      <footer className="cpf-footer"><div className="cpf-plan-status" role="status">{progress ?? (selected.length < 2 ? 'Select at least two vehicles to build the fleet.' : fleet.error ? 'Adjust the mission before uploading.' : allUploaded && selected.every(id => outcomes[id]?.text === 'PF + CPF start acknowledged') ? 'Fleet start acknowledged' : allUploaded ? 'Fleet uploaded · Ready to start' : uploadCount ? `${uploadCount} of ${selected.length} paths uploaded` : `${selected.length} paths generated${stats ? ` · ≈${Math.ceil(stats.seconds)} s` : ''}`)}</div>
        <div className="cpf-primary-actions"><button className="cpf-upload" disabled={busy || selected.length < 2 || !!fleet.error} onClick={() => { void run('upload'); }}>↑ Upload fleet</button><button className="cpf-start" disabled={busy || !allUploaded || !!fleet.error} onClick={() => { void run('start-mission'); }}>▶ Start fleet</button></div>
        <div className="cpf-footer-bottom"><button disabled={busy || !selected.length} onClick={() => { void run('stop-mission'); }}>■ Stop fleet</button><button className="cpf-tune" disabled={busy || !selected.length} onClick={() => setTuning(true)}>⚙ Tune CPF</button><small>Start runs PF, then CPF.</small></div>
      </footer>
    </section>}
    {active && tuning && <CpfGainsDialog vehicleIds={selected} vehicles={vehicles} onClose={() => setTuning(false)} onReadback={updateConfigs} />}
  </>;
}
