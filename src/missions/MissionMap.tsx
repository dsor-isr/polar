import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { PointerEvent } from 'react';
import type Map from 'ol/Map.js';
import Layer from 'ol/layer/Layer.js';
import { fromLonLat, toLonLat } from 'ol/proj.js';
import { arcThrough, customBounds, distance, localToLonLat, lonLatToLocal, resizeMissionFromHandle, rotate, segmentPoints, transformMission } from './missions';
import type { Mission, PathSegment, Point2 } from './missions';

type Props = { map: Map; missions: Mission[]; selectedId: string | null; active: boolean; movePoints: boolean;
  drawing: boolean; drawingAnchor: Point2 | null; preview: PathSegment[]; onSelect: (id: string) => void; onChange: (mission: Mission) => void; onError: (message: string) => void;
  editingMission?: Mission; colors?: Record<string, string>; label?: string; selectable?: boolean; rotationSnapDegrees?: number };
type Drag = { mission: Mission; kind: 'move' | 'resize' | 'rotate' | 'point'; anchor: Point2; axis?: Point2; segment?: number; role?: 'start' | 'end' | 'middle' | 'position' };

function changePoint(mission: Mission, index: number, role: NonNullable<Drag['role']>, point: Point2): Mission {
  const segments = mission.segments.slice();
  const original = segments[index];
  if (original.kind === 'point') segments[index] = { ...original, position: point };
  else if (role === 'middle') segments[index] = arcThrough(original.start, point, original.end, original.speed, original.vehicle);
  else {
    const old = role === 'start' ? original.start : original.end;
    const update = (s: PathSegment, which: 'start' | 'end'): PathSegment => {
      if (s.kind === 'point') return s;
      const next = { ...s, [which]: point };
      if (s.kind !== 'arc') return next;
      const samples = segmentPoints(s);
      return arcThrough(next.start, samples[Math.floor(samples.length / 2)], next.end, s.speed, s.vehicle);
    };
    segments[index] = update(original, role === 'start' ? 'start' : 'end');
    const neighbor = role === 'start' ? index - 1 : index + 1;
    const adjacent = segments[neighbor];
    if (adjacent && adjacent.kind !== 'point' && adjacent.vehicle === original.vehicle && distance(role === 'start' ? adjacent.end : adjacent.start, old) < 0.001) {
      segments[neighbor] = update(adjacent, role === 'start' ? 'end' : 'start');
    }
  }
  return { ...mission, preset: 'custom', segments };
}
export function MissionMap({ map, missions, selectedId, active, movePoints, drawing, drawingAnchor, preview, onSelect, onChange, onError, editingMission, colors, label = 'Mission paths', selectable = false, rotationSnapDegrees = 5 }: Props) {
  const [layerElement] = useState(() => document.createElement('div'));
  useEffect(() => {
    // Participate in OpenLayers' layer order so trajectories can render above paths.
    layerElement.className = 'mission-render-layer';
    const layer = new Layer({ zIndex: 1, render: () => layerElement });
    map.addLayer(layer);
    return () => { map.removeLayer(layer); layer.dispose(); };
  }, [map, layerElement]);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragRef = useRef<Drag | null>(null);
  const pointerRef = useRef<number | null>(null);
  const lastRef = useRef<Mission | null>(null);
  useEffect(() => {
    const cancel = () => {
      dragRef.current = null;
      if (pointerRef.current !== null && svgRef.current?.hasPointerCapture(pointerRef.current)) svgRef.current.releasePointerCapture(pointerRef.current);
      pointerRef.current = null;
    };
    if (!active) cancel();
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('blur', cancel); cancel(); };
  }, [active]);
  const pixel = (m: Mission, p: Point2) => map.getPixelFromCoordinate(fromLonLat(localToLonLat(m, p)));
  const cursor = (m: Mission, event: PointerEvent): Point2 => lonLatToLocal(m, toLonLat(map.getEventCoordinate(event.nativeEvent)) as Point2);
  const begin = (event: PointerEvent, mission: Mission, kind: Drag['kind'], extra: Partial<Drag> = {}) => {
    if (drawing || event.button !== 0) return;
    if (!active) {
      if (selectable) { event.preventDefault(); event.stopPropagation(); onSelect(mission.id); }
      return;
    }
    mission = editingMission ?? mission;
    event.preventDefault(); event.stopPropagation(); onSelect(mission.id);
    dragRef.current = { mission, kind, anchor: cursor(mission, event), ...extra };
    lastRef.current = null;
    pointerRef.current = event.pointerId;
    map.getTargetElement()?.focus();
    svgRef.current?.setPointerCapture(event.pointerId);
  };
  const path = (mission: Mission, segments: PathSegment[]) => segments.map((s) => {
    const points = segmentPoints(s).map((p) => pixel(mission, p));
    return points.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
  }).join(' ');
  const selected = editingMission ?? missions.find((m) => m.id === selectedId);
  const viewport = map.getViewport();
  // Restored missions can render before OpenLayers has its first pixel transform.
  if (!viewport || !map.isRendered()) return null;
  return createPortal(<svg ref={svgRef} className={`mission-map-overlay${colors ? ' cpf-paths' : ''}`} data-editing={active} width="100%" height="100%" aria-label={label} role="group" onContextMenu={(event) => { if (active) event.preventDefault(); }}
    onPointerMove={(event) => {
      const drag = dragRef.current;
      if (!drag) return;
      event.stopPropagation();
      try {
        const m = drag.mission, p = cursor(m, event);
        let next: Mission;
        if (drag.kind === 'move') next = { ...m, origin: [m.origin[0] + p[0] - drag.anchor[0], m.origin[1] + p[1] - drag.anchor[1]] };
        else if (drag.kind === 'point') next = changePoint(m, drag.segment!, drag.role!, p);
        else if (drag.kind === 'resize') next = resizeMissionFromHandle(m, drag.axis!, p, event.shiftKey ? 10 : 0);
        else {
          let angle = Math.atan2(p[0], p[1]) * 180 / Math.PI;
          if (event.shiftKey) angle = Math.round(angle / rotationSnapDegrees) * rotationSnapDegrees;
          next = transformMission(m, m.width, m.height, angle);
        }
        lastRef.current = next; onChange(next);
      } catch (error) { onError(error instanceof Error ? error.message : 'Cannot edit this geometry.'); }
    }}
    onPointerUp={(event) => {
      if (!dragRef.current) return;
      if (dragRef.current.kind === 'point' && lastRef.current) onChange(customBounds(lastRef.current));
      dragRef.current = null;
      if (svgRef.current?.hasPointerCapture(event.pointerId)) svgRef.current.releasePointerCapture(event.pointerId);
    }}
    onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; pointerRef.current = null; }}>
    {missions.map((mission) => <g key={mission.id} className={`mission-drawing${mission.id === selectedId && active ? ' is-selected' : ''}`} data-mission-id={mission.id}>
      <path d={path(mission, mission.segments)} className="mission-path-halo" style={{ pointerEvents: selectable ? 'stroke' : undefined, cursor: selectable ? 'pointer' : undefined }} onPointerDownCapture={event => { if (selectable) begin(event, mission, 'move'); }} />
      <path d={path(mission, mission.segments)} className={`mission-path${mission.id === selectedId && active ? ' is-selected' : ''}`}
        style={{ stroke: colors?.[mission.id], pointerEvents: (active || selectable) && !drawing ? 'stroke' : 'none' }} onPointerDownCapture={(e) => begin(e, mission, 'move')}
        role={selectable ? 'button' : undefined} tabIndex={selectable ? 0 : undefined} aria-label={selectable ? `Edit ${mission.name}` : undefined}
        onKeyDown={event => { if (selectable && (event.key === 'Enter' || event.key === ' ')) { event.preventDefault(); event.stopPropagation(); onSelect(mission.id); } }}><title>{mission.name}</title></path>
      {mission.segments.map((s, i) => {
        if (s.kind === 'point') return null;
        const samples = segmentPoints(s), index = Math.max(1, Math.floor(samples.length / 2));
        const p = pixel(mission, s.kind === 'line' ? [(s.start[0] + s.end[0]) / 2, (s.start[1] + s.end[1]) / 2] : samples[index]);
        const before = pixel(mission, samples[index - 1]), after = pixel(mission, samples[index]);
        const angle = Math.atan2(after[1] - before[1], after[0] - before[0]) * 180 / Math.PI;
        return <path key={i} d="M-5,-4L5,0L-5,4Z" transform={`translate(${p[0]},${p[1]}) rotate(${angle})`} style={{ fill: colors?.[mission.id] }} className={`mission-arrow${mission.id === selectedId && active ? ' is-selected' : ''}`} />;
      })}
      {mission.segments.filter((s) => s.kind === 'point').map((s, i) => s.kind === 'point' && <circle key={i} cx={pixel(mission, s.position)[0]} cy={pixel(mission, s.position)[1]} r="5" className="mission-node" />)}
    </g>)}
    {selected && active && !drawing && (() => {
      const corners: Point2[] = [[-1, 1], [0, 1], [1, 1], [-1, 0], [1, 0], [-1, -1], [0, -1], [1, -1]];
      const cornersPx = corners.map(([x, y]) => pixel(selected, rotate([x * selected.width / 2, y * selected.height / 2], selected.rotation)));
      const outline = [cornersPx[0], cornersPx[2], cornersPx[7], cornersPx[5]].map((p) => p.join(',')).join(' ');
      const center = pixel(selected, [0, 0]);
      const top = cornersPx[1], delta = [top[0] - center[0], top[1] - center[1]], norm = Math.hypot(...delta) || 1;
      const rotationPoint = [top[0] + delta[0] / norm * 30, top[1] + delta[1] / norm * 30];
      return <g>
        {!movePoints && <>
          <polygon points={outline} className="mission-box" aria-label={`Move ${selected.name}`} onPointerDownCapture={(e) => begin(e, selected, 'move')} />
          {cornersPx.map((p, i) => <rect key={i} x={p[0] - 5} y={p[1] - 5} width="10" height="10" className="mission-handle" data-testid={`mission-resize-${i}`} onPointerDownCapture={(e) => begin(e, selected, 'resize', { axis: corners[i] })} />)}
          <line x1={top[0]} y1={top[1]} x2={rotationPoint[0]} y2={rotationPoint[1]} className="mission-box" />
          <circle cx={rotationPoint[0]} cy={rotationPoint[1]} r="6" className="mission-handle" data-testid="mission-rotate" onPointerDownCapture={(e) => begin(e, selected, 'rotate')} />
        </>}
        {movePoints && selected.segments.flatMap((s, i) => {
          const points: { point: Point2; role: NonNullable<Drag['role']> }[] = s.kind === 'point' ? [{ point: s.position, role: 'position' }]
            : [{ point: s.start, role: 'start' }, { point: s.end, role: 'end' }, ...(s.kind === 'arc' ? [{ point: segmentPoints(s)[Math.floor(segmentPoints(s).length / 2)], role: 'middle' as const }] : [])];
          return points.map(({ point, role }, j) => {
            const p = pixel(selected, point);
            return <g key={`${i}-${role}`}><circle cx={p[0]} cy={p[1]} r="6" className="mission-handle" data-testid={`mission-point-${i}-${role}`} onPointerDownCapture={(e) => begin(e, selected, 'point', { segment: i, role })} /><text x={p[0] + 9} y={p[1] - 9} className="mission-point-label">{i + 1}.{j + 1}</text></g>;
          });
        })}
      </g>;
    })()}
    {selected && drawing && drawingAnchor && <circle cx={pixel(selected, drawingAnchor)[0]} cy={pixel(selected, drawingAnchor)[1]} r="5" className="mission-node" />}
    {selected && preview.length > 0 && <path d={path(selected, preview)} className="mission-preview" />}
  </svg>, layerElement);
}
