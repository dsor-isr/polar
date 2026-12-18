import type Map from 'ol/Map.js';
import { toLonLat } from 'ol/proj.js';
import { toUtm } from '../map/coordinates';
import { changePreset } from '../missions/missions';
import type { Mission, Preset } from '../missions/missions';
import type { PathPlanner } from '../missions/usePathPlanner';
import { PlannerNumberField } from '../missions/PlannerNumberField';
import type { CpfPlan } from '../cpf/cpfPlan';
import type { Vehicle } from '../vehicles/vehicles';

const patterns: { value: Preset; label: string; path: string }[] = [
  { value: 'lawnmower', label: 'Lawnmower', path: 'M12 32V10a8 8 0 0 1 16 0v20a8 8 0 0 0 16 0V8' },
  { value: 'racetrack', label: 'Racetrack', path: 'M18 29V13a10 10 0 0 1 20 0v16a10 10 0 0 1-20 0V13' },
  { value: 'circle', label: 'Circle', path: 'M43 21a15 15 0 1 1-30 0 15 15 0 1 1 30 0Z' },
  { value: 'eight', label: 'Figure-eight', path: 'M28 21C7 0 8 41 28 21S49 0 28 21 7 42 28 21 49 42 28 21' },
];

type Props = { map: Map; plan: CpfPlan; planner: PathPlanner; missions: Mission[]; vehicles: Vehicle[]; onRotate: () => void; onMirror: () => void };

export function SurveyDesign({ map, plan, planner, missions, vehicles, onRotate, onMirror }: Props) {
  const { reference } = plan;
  const { busy, edit, patch, setError } = planner;
  const pattern = reference.preset === 'lawnmower-inverted' ? 'lawnmower' : reference.preset;
  const usePreset = (preset: Preset) => {
    try { edit(changePreset(reference, preset)); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot use this pattern.'); }
  };
  const hasVehiclePosition = vehicles.some(vehicle => (!plan.vehicleIds.length || plan.vehicleIds.includes(vehicle.id)) && vehicle.navigation);
  return <section className="survey-design" aria-label="Survey design">
    <div className="survey-section-heading"><h3>Choose a pattern</h3><span>One design for the whole survey</span></div>
    <div className="survey-patterns" role="group" aria-label="Survey pattern">
      {patterns.map(item => <button key={item.value} type="button" aria-pressed={pattern === item.value} disabled={busy} onClick={() => usePreset(item.value)}>
        <svg viewBox="0 0 56 44" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.path} /></svg><span>{item.label}</span>
      </button>)}
    </div>
    {(missions.length > 0 || reference.preset === 'custom') && <label className="survey-saved-route">Use an existing route<select aria-label="Existing mission route" value={reference.preset === 'custom' ? 'custom' : ''} disabled={busy} onChange={event => {
      const saved = missions.find(mission => mission.id === event.target.value);
      if (saved) edit({ ...saved, id: reference.id, name: reference.name, vehicleId: '', preset: 'custom' });
    }}><option value="" disabled>Choose from Mission designs…</option>{reference.preset === 'custom' && <option value="custom">Current imported route</option>}{missions.map(mission => <option key={mission.id} value={mission.id}>{mission.name}</option>)}</select></label>}
    <div className="survey-section-heading"><h3>Size & movement</h3><span>Drag the handles on the map, too</span></div>
    <div className="cpf-design-fields survey-fields">
      {reference.preset === 'circle' ? <PlannerNumberField label="Diameter (m)" value={Math.min(reference.width, reference.height)} disabled={busy} min={1} onChange={diameter => patch({ width: diameter, height: diameter })} /> : <>
        <PlannerNumberField label="Length (m)" value={reference.height} disabled={busy} min={1} onChange={height => patch({ height })} />
        <PlannerNumberField label="Width (m)" value={reference.width} disabled={busy} min={1} onChange={width => patch({ width })} />
      </>}
      {reference.preset !== 'custom' && <PlannerNumberField label={reference.preset.startsWith('lawnmower') ? 'Legs' : 'Repeats'} value={reference.count} min={reference.preset.startsWith('lawnmower') ? 2 : 1} max={50} step="1" disabled={busy} onChange={count => patch({ count })} />}
      <PlannerNumberField label="Heading (°)" value={reference.rotation} disabled={busy} onChange={rotation => patch({ rotation })} />
      <PlannerNumberField label="Survey speed (m/s)" value={reference.speed} min={.01} disabled={busy} onChange={speed => {
        if (reference.preset === 'custom') edit({ ...reference, speed, segments: reference.segments.map(segment => ({ ...segment, speed: segment.speed * speed / reference.speed })) });
        else patch({ speed });
      }} />
      {pattern === 'lawnmower' && <label className="survey-flip"><input type="checkbox" disabled={busy} checked={reference.preset === 'lawnmower-inverted'} onChange={event => usePreset(event.target.checked ? 'lawnmower-inverted' : 'lawnmower')} />Reverse first leg</label>}
    </div>
    <div className="survey-transform-actions"><button type="button" disabled={busy} onClick={onRotate} aria-keyshortcuts="Control+r Meta+r" title="Rotate 90° clockwise · Ctrl+R">↻ Rotate 90°</button><button type="button" disabled={busy} onClick={onMirror} aria-keyshortcuts="Control+m Meta+m" title="Mirror east/west about the survey centre · Ctrl+M" aria-pressed={!!reference.mirrored}>↔ Mirror horizontally</button></div>
    <div className="survey-placement">
      <button type="button" disabled={busy || !hasVehiclePosition} onClick={() => { try { edit(planner.positionAtVehicles(reference, plan.vehicleIds)); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Cannot place the survey.'); } }}>Place at vehicles</button>
      <button type="button" disabled={busy} onClick={() => {
        const center = map.getView().getCenter();
        const utm = center && toUtm(...toLonLat(center) as [number, number]);
        if (!utm) { setError('Choose a map position within UTM coverage.'); return; }
        edit({ ...reference, origin: [utm.eastingM, utm.northingM], zone: utm.zone, north: utm.hemisphere === 'N' });
      }}>Place at map centre</button>
    </div>
    <p className="survey-help">Drag the survey to move it. Ctrl+R rotates 90°; Ctrl+M mirrors. Hold Shift while rotating to snap to 45°.</p>
  </section>;
}
