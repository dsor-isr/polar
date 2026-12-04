import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, PointerEvent } from 'react';
import { missionStats, PRESETS } from './missions';
import type { Mission, Preset } from './missions';
import type { Vehicle } from '../vehicles/vehicles';

type Props = {
  missions: Mission[]; selected: Mission | undefined; vehicles: Vehicle[]; drawing: boolean; movePoints: boolean; message: string | null;
  onSelect: (id: string) => void; onNew: (custom?: boolean) => void; onClose: () => void; onDelete: () => void;
  onPatch: (patch: Partial<Mission>) => void; onPreset: (preset: Preset) => void; onCount: (delta: number) => void;
  onMovePoints: () => void; onFinish: () => void; onUpload: () => void; onImport: (event: ChangeEvent<HTMLInputElement>) => void;
  onSave: () => void; onExport: () => void;
};
function NumberField({ label, value, onCommit, min, step = 'any' }: { label: string; value: number; onCommit: (value: number) => void; min?: number; step?: string }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(Number(value.toFixed(3)))), [value]);
  return <label>{label}<input type="number" value={draft} min={min} step={step} onChange={(event) => setDraft(event.target.value)} onBlur={() => {
    const next = Number(draft);
    if (draft.trim() && Number.isFinite(next) && (min === undefined || next >= min)) onCommit(next);
    setDraft(String(Number(value.toFixed(3))));
  }} onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>;
}
export function MissionDesignPanel(props: Props) {
  const { selected: mission, missions, vehicles } = props;
  const [configuration, setConfiguration] = useState(false);
  const [position, setPosition] = useState({ x: 48, y: 46 });
  const panelRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const clamp = (x: number, y: number) => {
    const panel = panelRef.current, parent = panel?.parentElement;
    if (!panel || !parent) return { x, y };
    return { x: Math.max(0, Math.min(x, parent.clientWidth - panel.offsetWidth)), y: Math.max(0, Math.min(y, parent.clientHeight - Math.min(panel.offsetHeight, parent.clientHeight))) };
  };
  useEffect(() => {
    const observer = new ResizeObserver(() => setPosition((p) => { const next = clamp(p.x, p.y); return next.x === p.x && next.y === p.y ? p : next; }));
    if (panelRef.current) observer.observe(panelRef.current);
    if (panelRef.current?.parentElement) observer.observe(panelRef.current.parentElement);
    return () => observer.disconnect();
  }, []);
  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (drag) setPosition(clamp(drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y));
  };
  const stats = mission && missionStats(mission);
  const countLabel = mission?.preset === 'star' ? 'Edges' : mission?.preset.startsWith('lawnmower') ? 'Legs' : 'Turns';
  return <div ref={panelRef} className="mission-design-panel" role="region" aria-label="Mission design tools" style={{ left: position.x, top: position.y }}>
    <div className="mission-panel-header">
      <button type="button" className="mission-panel-drag" onPointerDown={(event) => {
        if (event.button !== 0) return;
        dragRef.current = { x: event.clientX, y: event.clientY, left: position.x, top: position.y }; event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={move} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }}
        onKeyDown={(event) => { if (event.key.startsWith('Arrow')) { event.preventDefault(); setPosition(clamp(position.x + (event.key === 'ArrowRight' ? 10 : event.key === 'ArrowLeft' ? -10 : 0), position.y + (event.key === 'ArrowDown' ? 10 : event.key === 'ArrowUp' ? -10 : 0))); } }}>⠿ Design Tools</button>
      <button type="button" className="panel-toggle" aria-label="Close mission designer" onClick={props.onClose}>×</button>
    </div>
    <div className="mission-panel-content">
      <div className="mission-actions"><button type="button" onClick={() => props.onNew()}>New preset</button><button type="button" onClick={() => props.onNew(true)}>Draw path</button>
        <label className="mission-file-button">Import<input type="file" accept=".json,.txt" aria-label="Import mission" onChange={props.onImport} /></label>
        <button type="button" onClick={props.onSave} disabled={!missions.length}>Save Polar</button></div>
      {missions.length > 0 && <label>Mission<select aria-label="Mission" value={mission?.id ?? ''} onChange={(event) => props.onSelect(event.target.value)}>{missions.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>}
      {mission && <>
        <label>Name<input value={mission.name} maxLength={200} onChange={(event) => props.onPatch({ name: event.target.value })} /></label>
        <label>Preset<select aria-label="Preset" value={mission.preset} disabled={props.drawing} onChange={(event) => props.onPreset(event.target.value as Preset)}>{PRESETS.map((preset) => <option key={preset.value} value={preset.value}>{preset.label}</option>)}</select></label>
        <div className="mission-actions">
          <button type="button" onClick={() => props.onCount(1)} disabled={mission.preset === 'custom' || props.drawing}>+ {countLabel.toLowerCase()}</button>
          <button type="button" onClick={() => props.onCount(-1)} disabled={mission.preset === 'custom' || props.drawing}>− {countLabel.toLowerCase()}</button>
          <button type="button" disabled={props.drawing} onClick={() => {
            const presets = PRESETS.filter((p) => p.value !== 'custom');
            const index = presets.findIndex((p) => p.value === mission.preset);
            props.onPreset(presets[(index + 1) % presets.length].value);
          }}>Next preset</button>
          <button type="button" aria-pressed={props.movePoints} onClick={props.onMovePoints} disabled={props.drawing || !mission.segments.length}>Edit points</button>
          <button type="button" aria-expanded={configuration} onClick={() => setConfiguration(!configuration)}>Configure</button>
          <button type="button" onClick={props.onDelete}>Delete mission</button>
        </div>
        {props.drawing ? <p className="mission-help">Click to add legs. Hold Shift and move to bend the previous leg into an arc. Click to keep the arc. Right-click or Escape finishes.</p>
          : <p className="mission-help">Drag the box to move; handles resize/rotate. Shift snaps dimensions/rotation. Arrows move; Shift + ←/→ rotates.</p>}
        {props.drawing && <button type="button" onClick={props.onFinish}>Finish drawing</button>}
        <p className="mission-stats">{mission.width.toFixed(1)} × {mission.height.toFixed(1)} m · {mission.rotation.toFixed(1)}° · {mission.segments.length} segments<br />{stats!.length.toFixed(1)} m · {(stats!.seconds / 60).toFixed(1)} min{mission.preset.startsWith('lawnmower') ? ` · ${(mission.width / (mission.count - 1)).toFixed(1)} m leg spacing` : ''}</p>
        {configuration && <div className="mission-configuration">
          <div className="mission-field-grid">
            <NumberField label="Width (m)" value={mission.width} min={0.1} onCommit={(width) => props.onPatch({ width })} />
            <NumberField label="Height (m)" value={mission.height} min={0.1} onCommit={(height) => props.onPatch({ height })} />
            <NumberField label="Rotation (° clockwise)" value={mission.rotation} onCommit={(rotation) => props.onPatch({ rotation })} />
            {mission.preset !== 'custom' && <NumberField label={countLabel} value={mission.count} min={1} step="1" onCommit={(count) => props.onPatch({ count })} />}
            <NumberField label="Common speed (m/s)" value={mission.speed} min={0.01} onCommit={(speed) => props.onPatch({ speed })} />
          </div>
          <details><summary>Segment speeds and legacy vehicle IDs</summary>{mission.segments.map((segment, i) => <div className="mission-field-grid" key={i}>
            <NumberField label={`Segment ${i + 1} speed (m/s)`} value={segment.speed} min={segment.kind === 'point' ? -1 : 0.01} onCommit={(speed) => props.onPatch({ preset: 'custom', segments: mission.segments.map((s, j) => i === j ? { ...s, speed } : s) })} />
            <NumberField label={`Segment ${i + 1} vehicle ID`} value={segment.vehicle} min={-1} step="1" onCommit={(vehicle) => props.onPatch({ preset: 'custom', segments: mission.segments.map((s, j) => i === j ? { ...s, vehicle } : s) })} />
          </div>)}</details>
          <details><summary>Legacy formation offsets</summary><p className="mission-help">IDs refer to the vehicle configuration in Farol2. Along/across offsets are meters.</p>
            {mission.formation.map((f, i) => <div key={i} className="mission-formation-row">
              <NumberField label={`Formation ${i + 1} vehicle ID`} value={f.vehicle} min={1} step="1" onCommit={(vehicle) => props.onPatch({ formation: mission.formation.map((a, j) => i === j ? { ...a, vehicle } : a) })} />
              <NumberField label={`Formation ${i + 1} along (m)`} value={f.along} onCommit={(along) => props.onPatch({ formation: mission.formation.map((a, j) => i === j ? { ...a, along } : a) })} />
              <NumberField label={`Formation ${i + 1} across (m)`} value={f.across} onCommit={(across) => props.onPatch({ formation: mission.formation.map((a, j) => i === j ? { ...a, across } : a) })} />
              <button type="button" onClick={() => props.onPatch({ formation: mission.formation.filter((_, j) => i !== j) })}>Remove formation member {i + 1}</button>
            </div>)}<button type="button" onClick={() => props.onPatch({ formation: [...mission.formation, { vehicle: mission.formation.length + 1, along: 0, across: 0 }] })}>Add formation member</button>
          </details>
        </div>}
        <label>Target vehicle<select aria-label="Target vehicle" value={mission.vehicleId} onChange={(event) => props.onPatch({ vehicleId: event.target.value })}>
          <option value="">Select vehicle</option>{mission.vehicleId && !vehicles.some((v) => v.id === mission.vehicleId) && <option value={mission.vehicleId}>{mission.vehicleId} (unavailable)</option>}
          {vehicles.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select></label>
        <div className="mission-actions"><button type="button" onClick={props.onExport} disabled={!mission.segments.length || props.drawing}>Export mission text</button>
          <button type="button" onClick={props.onUpload} disabled={!mission.vehicleId || !mission.segments.length || props.drawing}>Upload &amp; start</button></div>
      </>}
      {props.message && <p role="status" className="mission-message">{props.message}</p>}
    </div>
  </div>;
}
