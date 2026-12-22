import type Map from 'ol/Map.js';
import { changePreset, missionStats, PRESETS } from '../missions/missions';
import type { Mission, Preset } from '../missions/missions';
import { downloadMission, missionDocument } from '../missions/missionFiles';
import { MissionMap } from '../missions/MissionMap';
import { FLEET_STARTED, usePathPlanner } from '../missions/usePathPlanner';
import { vehicleColor } from '../vehicles/vehicles';
import type { Vehicle } from '../vehicles/vehicles';
import { cpfPresets } from './cpfPlan';
import { CpfGainsDialog } from './CpfGainsDialog';
import { CpfVehicleList } from './CpfVehicleList';
import { CpfTopologyEditor } from './CpfTopologyEditor';
import { PlannerNumberField as NumberField } from '../missions/PlannerNumberField';

type Props = { map: Map; active: boolean; vehicles: Vehicle[]; missions: Mission[]; onClose: () => void; hidePaths?: boolean; invalidateUploads?: boolean };
export function CpfTool({ map, active, vehicles, missions, onClose, hidePaths, invalidateUploads }: Props) {
  const { plan, setPlan, configs, matrix, setMatrix, fleetNameDraft, setFleetName, suggestedFleetName, outcomes, uploaded, busy, progress, error, setError,
    tuning, setTuning, fileMessage, setFileMessage, fileInput, updateConfigs, panelRef, panelDrag, selected,
    signature, fleet, generated, colors, allUploaded, uploadCount, edit, patch, selectVehicle,
    positionAtVehicles, fitFleet, run, importFile } = usePathPlanner({ map, active, vehicles, onClose, invalidateUploads });
  if (!plan) return null;
  const reference = plan.reference;
  const roster = [...vehicles, ...selected.filter(id => !vehicles.some(v => v.id === id)).map(id => ({ id, name: id, color: vehicleColor(id) }))];
  const name = (id: string) => roster.find(v => v.id === id)?.name ?? id;
  const stats = generated[0] ? missionStats(generated[0]) : null;
  return <>
    {!hidePaths && <MissionMap map={map} label="CPF fleet paths" missions={generated.length ? generated : [reference]} selectedId={null} editingMission={reference} colors={generated.length ? colors : { [reference.id]: '#91a7ad' }} active={active && !busy} movePoints={false} drawing={false} drawingAnchor={null} preview={[]} onSelect={() => {}} onChange={edit} onError={setError} />}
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
          <div className="cpf-placement"><button disabled={busy} onClick={() => { try { edit(positionAtVehicles(reference, selected)); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place fleet.'); } }}>Place at vehicles</button><button disabled={!generated.length} onClick={() => fitFleet()}>Show fleet</button></div>
          <p className="cpf-design-hint">Drag any path to move the fleet; use the handles to resize or rotate. Turn speeds adjust together.</p>
        </section>
        <CpfVehicleList vehicles={roster} vehicleIds={selected} spacingM={plan.spacingM} disabled={busy} uploadDisabled={!!fleet.error} configs={configs} outcomes={outcomes}
          changed={id => !!uploaded[id] && uploaded[id].signature !== signature} onSelect={selectVehicle}
          onReorder={vehicleIds => { if (!busy) setPlan(current => current ? { ...current, vehicleIds } : current); }}
          onAction={(action, id) => { void run(action, [id], true); }} />
        <label className="cpf-fleet-name">Fleet name<input maxLength={64} spellCheck={false} disabled={busy} value={fleetNameDraft ?? suggestedFleetName} placeholder={suggestedFleetName} onChange={event => setFleetName(event.target.value)} /></label>
        <p className="cpf-design-hint">Upload fleet puts the selected vehicles in this fleet. Vehicles taken out of it leave.</p>
        <details className="cpf-advanced"><summary>Topology & configuration</summary>
          {selected.length >= 2 ? <><CpfTopologyEditor members={selected} matrix={matrix} name={name} disabled={busy} onChange={next => setMatrix(() => next)} /><p>Each vehicle uses the progress of the vehicles checked in its row. Upload fleet sends this topology; Apply topology changes it, also during a mission.</p><button disabled={busy} onClick={() => { void run('fleet'); }}>Apply topology</button></> : <p>Select at least two vehicles to edit their topology.</p>}
          <p>Use Tune CPF to edit gains while the mission is running.</p>
          <div className="cpf-actions"><button disabled={busy || !selected.length} onClick={() => { void run('start-pf'); }}>Start PF only</button><button disabled={busy || !selected.length} onClick={() => { void run('start-cpf'); }}>Start CPF only</button><button disabled={busy || !selected.length} onClick={() => { void run('stop-cpf'); }}>Stop CPF only</button></div>
        </details>
        {fleet.error && <p className="cpf-error" role="alert">{fleet.error}</p>}{error && <p className="cpf-error" role="alert">{error}</p>}
      </div>
      <footer className="cpf-footer"><div className="cpf-plan-status" role="status">{progress ?? (selected.length < 2 ? 'Select at least two vehicles to build the fleet.' : fleet.error ? 'Adjust the mission before uploading.' : allUploaded && selected.every(id => outcomes[id]?.text.startsWith(FLEET_STARTED)) ? 'Fleet start acknowledged' : allUploaded ? 'Fleet uploaded · Ready to start' : uploadCount ? `${uploadCount} of ${selected.length} paths uploaded` : `${selected.length} paths generated${stats ? ` · ≈${Math.ceil(stats.seconds)} s` : ''}`)}</div>
        <div className="cpf-primary-actions"><button className="cpf-upload" disabled={busy || selected.length < 2 || !!fleet.error} onClick={() => { void run('upload'); }}>↑ Upload fleet</button><button className="cpf-start" disabled={busy || !allUploaded || !!fleet.error} onClick={() => { void run('start-mission'); }}>▶ Start fleet</button></div>
        <div className="cpf-footer-bottom"><button disabled={busy || !selected.length} onClick={() => { void run('stop-mission'); }}>■ Stop fleet</button><button className="cpf-tune" disabled={busy || !selected.length} onClick={() => setTuning(true)}>⚙ Tune CPF</button><small>Start runs PF, then CPF.</small></div>
      </footer>
    </section>}
    {active && tuning && <CpfGainsDialog vehicleIds={selected} vehicles={vehicles} onClose={() => setTuning(false)} onReadback={updateConfigs} />}
  </>;
}
