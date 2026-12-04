import { useEffect, useState } from 'react';
import type Map from 'ol/Map.js';
import { measure } from './measurement';
import type { MapPoint } from './measurement';

type Props = { map: Map; onDisable: () => void };

export function MeasureTool({ map, onDisable }: Props) {
  const [measurement, setMeasurement] = useState<ReturnType<typeof measure> | null>(null);
  const [, setRender] = useState(0);
  useEffect(() => {
    const viewport = map.getViewport();
    if (!viewport) return;
    let start: MapPoint | null = null;
    let cursor: MapPoint | null = null;
    let pointerId: number | null = null;
    const update = (snap: boolean) => { if (start && cursor) setMeasurement(measure(start, cursor, snap)); };
    const finish = () => {
      if (pointerId !== null && viewport.hasPointerCapture(pointerId)) viewport.releasePointerCapture(pointerId);
      pointerId = null; start = null; cursor = null; setMeasurement(null);
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || !event.isPrimary || (event.target instanceof Element && event.target.closest('.ol-control'))) return;
      event.preventDefault(); event.stopPropagation();
      pointerId = event.pointerId;
      start = map.getEventCoordinate(event) as MapPoint;
      cursor = start;
      viewport.setPointerCapture(pointerId);
      update(event.shiftKey);
    };
    const move = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      event.preventDefault(); event.stopPropagation();
      cursor = map.getEventCoordinate(event) as MapPoint;
      update(event.shiftKey);
    };
    const up = (event: PointerEvent) => {
      if (event.pointerId !== pointerId) return;
      event.stopPropagation(); finish();
    };
    const click = (event: MouseEvent) => {
      if (event.target instanceof Element && event.target.closest('.ol-control')) return;
      event.preventDefault(); event.stopPropagation();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); finish(); onDisable(); }
      if (event.key === 'Shift') update(event.type === 'keydown');
    };
    const render = () => setRender((count) => count + 1);
    viewport.addEventListener('pointerdown', down, true);
    viewport.addEventListener('pointermove', move, true);
    viewport.addEventListener('pointerup', up, true);
    viewport.addEventListener('pointercancel', up, true);
    viewport.addEventListener('lostpointercapture', finish);
    viewport.addEventListener('click', click, true);
    viewport.addEventListener('dblclick', click, true);
    viewport.addEventListener('contextmenu', click, true);
    window.addEventListener('keydown', key);
    window.addEventListener('keyup', key);
    window.addEventListener('blur', finish);
    map.on('postrender', render);
    return () => {
      finish();
      viewport.removeEventListener('pointerdown', down, true);
      viewport.removeEventListener('pointermove', move, true);
      viewport.removeEventListener('pointerup', up, true);
      viewport.removeEventListener('pointercancel', up, true);
      viewport.removeEventListener('lostpointercapture', finish);
      viewport.removeEventListener('click', click, true);
      viewport.removeEventListener('dblclick', click, true);
      viewport.removeEventListener('contextmenu', click, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('keyup', key);
      window.removeEventListener('blur', finish);
      map.un('postrender', render);
    };
  }, [map, onDisable]);

  const start = measurement && map.getPixelFromCoordinate(measurement.start);
  const end = measurement && map.getPixelFromCoordinate(measurement.end);
  const [width, height] = map.getSize() ?? [0, 0];
  const labelX = end ? Math.max(8, Math.min(end[0] + (end[0] > width - 130 ? -120 : 16), width - 120)) : 0;
  const labelY = end ? Math.max(20, Math.min(end[1] - 10, height - 30)) : 0;
  return <>
    <div className="measure-hint">Drag to measure · Shift: snap 45° · Middle drag: pan · Esc: exit</div>
    {measurement && start && end && <svg className="measure-overlay" width="100%" height="100%" aria-label="Map measurement" role="img">
      <line x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} className="measure-halo" />
      <line x1={start[0]} y1={start[1]} x2={end[0]} y2={end[1]} className="measure-line" />
      <circle cx={start[0]} cy={start[1]} r="5" /><circle cx={end[0]} cy={end[1]} r="5" />
      <text x={labelX} y={labelY} data-testid="measure-distance">{measurement.distanceM.toFixed(1)} m</text>
      <text x={labelX} y={labelY + 19} data-testid="measure-bearing">{measurement.bearingDeg.toFixed(1)}°</text>
    </svg>}
  </>;
}
