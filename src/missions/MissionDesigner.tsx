import { useCallback, useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import type Map from 'ol/Map.js';
import { getPointResolution, toLonLat } from 'ol/proj.js';
import { MissionMap } from './MissionMap';
import { MissionDesignPanel } from './MissionDesignPanel';
import { arcThrough, changePreset, createMission, customBounds, distance, lonLatToLocal, newMissionId, regenerate, transformMission } from './missions';
import type { Mission, PathSegment, Point2 } from './missions';
import { downloadMission, exportMissionText, importMissionText, missionDocument, readMissionDocument, validateMission } from './missionFiles';
import type { Vehicle } from '../vehicles/vehicles';

const STORAGE_KEY = 'polar-missions-v1';
function loadMissions() {
  try { const saved = localStorage.getItem(STORAGE_KEY); return { missions: saved ? readMissionDocument(saved) : [], warning: null }; }
  catch { return { missions: [] as Mission[], warning: 'Saved missions could not be loaded. Import a saved file or create a new mission to continue.' }; }
}
type Props = { map: Map; active: boolean; onClose: () => void; vehicles: Vehicle[]; selectedVehicleId: string | null; onUpload: (mission: Mission) => void; onMissionsChange: (missions: Mission[]) => void; hidePaths?: boolean };
export function MissionDesigner({ map, active, onClose, vehicles, selectedVehicleId, onUpload, onMissionsChange, hidePaths }: Props) {
  const [loaded] = useState(loadMissions);
  const [missions, setMissions] = useState<Mission[]>(loaded.missions);
  useEffect(() => onMissionsChange(missions), [missions, onMissionsChange]);
  const [selectedId, setSelectedId] = useState<string | null>(loaded.missions[0]?.id ?? null);
  const [message, setMessage] = useState<string | null>(loaded.warning);
  const [movePoints, setMovePoints] = useState(false);
  const [drawingId, setDrawingId] = useState<string | null>(null);
  const [anchor, setAnchor] = useState<Point2 | null>(null);
  const [preview, setPreview] = useState<PathSegment[]>([]);
  const [, setRenderCount] = useState(0);
  const previousActive = useRef(false);
  const dirtyRef = useRef(false);
  const selected = missions.find((m) => m.id === selectedId);
  const change = useCallback((mission: Mission) => {
    try { validateMission(mission); }
    catch (error) { setMessage(error instanceof Error ? error.message : 'Invalid mission geometry.'); return; }
    dirtyRef.current = true;
    setMissions((current) => current.map((m) => m.id === mission.id ? mission : m));
  }, []);
  const finish = useCallback(() => {
    setDrawingId(null); setAnchor(null); setPreview([]);
    const empty = missions.find((m) => m.id === drawingId)?.segments.length === 0;
    setMissions((current) => current.filter((m) => !(m.id === drawingId && !m.segments.length)).map((m) => m.id === drawingId ? customBounds(m) : m));
    if (empty && selectedId === drawingId) setSelectedId(missions.find((m) => m.id !== drawingId)?.id ?? null);
  }, [drawingId, missions, selectedId]);
  const add = (custom = false) => {
    try {
      if (missions.length >= 100) throw new Error('Keep at most 100 missions in this workspace.');
      const center = map.getView().getCenter();
      if (!center) return;
      const [longitude, latitude] = toLonLat(center);
      const size = Math.max(5, Math.min(...(map.getSize() ?? [800, 600])) / 4 * getPointResolution(map.getView().getProjection(), map.getView().getResolution()!, center));
      const mission = createMission(longitude, latitude, size, `Mission ${missions.length + 1}`);
      mission.vehicleId = selectedVehicleId ?? '';
      if (custom) { mission.preset = 'custom'; mission.segments = []; }
      dirtyRef.current = true;
      setMissions((current) => [...current, mission]); setSelectedId(mission.id); setMovePoints(false); setMessage(null);
      setDrawingId(custom ? mission.id : null); setAnchor(null); setPreview([]);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Could not create mission.'); }
  };
  useEffect(() => {
    if (active && !previousActive.current && !missions.length) add();
    if (!active) { if (drawingId) finish(); else { setAnchor(null); setPreview([]); } }
    if (active) map.getTargetElement()?.focus();
    previousActive.current = active;
  }, [active]);
  useEffect(() => {
    if (!dirtyRef.current) return;
    try { localStorage.setItem(STORAGE_KEY, missionDocument(missions)); }
    catch { setMessage('Could not save missions in this browser. Use Save Polar to keep a file copy.'); }
  }, [missions]);
  useEffect(() => {
    const render = () => setRenderCount((value) => value + 1);
    map.on('postrender', render);
    return () => map.un('postrender', render);
  }, [map]);
  useEffect(() => {
    if (!active) return;
    const viewport = map.getViewport();
    const stopDoubleClick = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); };
    viewport?.addEventListener('dblclick', stopDoubleClick, true);
    return () => viewport?.removeEventListener('dblclick', stopDoubleClick, true);
  }, [active, map]);
  const patch = (patch: Partial<Mission>) => {
    if (!selected) return;
    try {
      let next = { ...selected, ...patch };
      if (patch.width !== undefined || patch.height !== undefined || patch.rotation !== undefined) next = transformMission(selected, next.width, next.height, next.rotation);
      else if (patch.count !== undefined) next = regenerate(next);
      else if (patch.speed !== undefined) next = next.preset === 'custom' ? { ...next, segments: next.segments.map((s) => ({ ...s, speed: next.speed })) } : regenerate(next);
      validateMission(next); change(next); setMessage(null);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Invalid mission setting.'); }
  };
  const remove = () => {
    if (!selected) return;
    dirtyRef.current = true;
    const next = missions.filter((m) => m.id !== selected.id);
    setMissions(next); setSelectedId(next[0]?.id ?? null); setDrawingId(null); setAnchor(null); setPreview([]);
  };
  const changeCount = (delta: number) => {
    if (!selected || selected.preset === 'custom') return;
    const min = selected.preset.startsWith('lawnmower') ? 2 : selected.preset === 'star' ? 3 : 1;
    patch({ count: Math.max(min, Math.min(selected.preset === 'star' ? 199 : 200, selected.count + delta * (selected.preset === 'star' ? 2 : 1))) });
  };
  useEffect(() => {
    if (!active) return;
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); finish(); onClose(); return; }
      if (event.target instanceof Element && event.target.closest('input,select,textarea,button,[contenteditable="true"]')) return;
      if (!selected || drawingId) return;
      if (event.key === 'Delete') { event.preventDefault(); remove(); return; }
      if (event.key === '+' || event.key === '=') { event.preventDefault(); changeCount(1); return; }
      if (event.key === '-') { event.preventDefault(); changeCount(-1); return; }
      if (!event.key.startsWith('Arrow')) return;
      event.preventDefault(); event.stopPropagation();
      try {
        if (event.shiftKey && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
          change(transformMission(selected, selected.width, selected.height, selected.rotation + (event.key === 'ArrowLeft' ? -0.1 : 0.1)));
        } else {
          const size = map.getSize() ?? [800, 600];
          const center = map.getView().getCenter()!;
          const step = getPointResolution(map.getView().getProjection(), map.getView().getResolution()!, center) * 0.005;
          change({ ...selected, origin: [selected.origin[0] + (event.key === 'ArrowRight' ? size[0] * step : event.key === 'ArrowLeft' ? -size[0] * step : 0), selected.origin[1] + (event.key === 'ArrowUp' ? size[1] * step : event.key === 'ArrowDown' ? -size[1] * step : 0)] });
        }
      } catch (error) { setMessage(error instanceof Error ? error.message : 'Cannot edit mission.'); }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  });
  useEffect(() => {
    if (!active || !drawingId || !selected) return;
    const viewport = map.getViewport();
    if (!viewport) return;
    let cursor: Point2 | null = null;
    const update = (shift: boolean) => {
      if (!cursor || !anchor) { setPreview([]); return; }
      const last = selected.segments.at(-1);
      if (shift && last && last.kind !== 'point') setPreview([arcThrough(last.start, cursor, last.end, last.speed, last.vehicle)]);
      else setPreview([{ kind: 'line', start: anchor, end: cursor, speed: selected.speed, vehicle: -1 }]);
    };
    const move = (event: PointerEvent) => { cursor = lonLatToLocal(selected, toLonLat(map.getEventCoordinate(event)) as Point2); update(event.shiftKey); };
    const down = (event: PointerEvent) => { if (event.button === 0) { event.preventDefault(); event.stopPropagation(); } };
    const up = (event: PointerEvent) => {
      if (event.button !== 0) return;
      event.preventDefault(); event.stopPropagation();
      const p = lonLatToLocal(selected, toLonLat(map.getEventCoordinate(event)) as Point2);
      if (!anchor) { setAnchor(p); return; }
      const last = selected.segments.at(-1);
      if (event.shiftKey && last && last.kind !== 'point') change({ ...selected, segments: [...selected.segments.slice(0, -1), arcThrough(last.start, p, last.end, last.speed, last.vehicle)] });
      else if (distance(anchor, p) > 0.01) { change({ ...selected, segments: [...selected.segments, { kind: 'line', start: anchor, end: p, speed: selected.speed, vehicle: -1 }] }); setAnchor(p); }
      setPreview([]);
    };
    const context = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); finish(); };
    const click = (event: MouseEvent) => { event.preventDefault(); event.stopPropagation(); };
    const shift = (event: KeyboardEvent) => { if (event.key === 'Shift') update(event.type === 'keydown'); };
    viewport.addEventListener('pointerdown', down, true); viewport.addEventListener('pointerup', up, true);
    viewport.addEventListener('pointermove', move); viewport.addEventListener('contextmenu', context, true); viewport.addEventListener('click', click, true); viewport.addEventListener('dblclick', click, true);
    window.addEventListener('keydown', shift); window.addEventListener('keyup', shift);
    return () => {
      viewport.removeEventListener('pointerdown', down, true); viewport.removeEventListener('pointerup', up, true);
      viewport.removeEventListener('pointermove', move); viewport.removeEventListener('contextmenu', context, true); viewport.removeEventListener('click', click, true); viewport.removeEventListener('dblclick', click, true);
      window.removeEventListener('keydown', shift); window.removeEventListener('keyup', shift);
    };
  }, [active, drawingId, selected, anchor, map, change, finish]);
  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]; event.target.value = '';
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw new Error('Mission files must be smaller than 2 MB.');
      const text = await file.text();
      const imported = file.name.endsWith('.json') ? readMissionDocument(text) : [importMissionText(text, file.name.replace(/\.txt$/i, ''))];
      if (missions.length + imported.length > 100) throw new Error('Keep at most 100 missions in this workspace.');
      const fresh = imported.map((m) => ({ ...m, id: newMissionId() }));
      dirtyRef.current = true; setMissions((current) => [...current, ...fresh]); setSelectedId(fresh[0]?.id ?? selectedId); setMovePoints(false); setDrawingId(null); setMessage(null);
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Cannot import mission.'); }
  };
  const perform = (action: () => void) => { try { action(); setMessage(null); } catch (error) { setMessage(error instanceof Error ? error.message : 'Mission action failed.'); } };
  return <>
    <MissionMap map={map} missions={hidePaths ? [] : missions} selectedId={selectedId} active={active} movePoints={movePoints} drawing={!!drawingId} drawingAnchor={anchor} preview={preview} onSelect={(id) => { if (id !== selectedId) { setSelectedId(id); setMovePoints(false); } }} onChange={change} onError={setMessage} />
    {active && <MissionDesignPanel missions={missions} selected={selected} vehicles={vehicles} drawing={!!drawingId} movePoints={movePoints} message={message}
      onSelect={(id) => { finish(); setSelectedId(id); setMovePoints(false); }} onNew={add} onClose={() => { finish(); onClose(); }} onDelete={remove}
      onPatch={patch} onPreset={(preset) => selected && perform(() => { change(changePreset(selected, preset)); setMovePoints(false); })} onCount={changeCount}
      onMovePoints={() => setMovePoints(!movePoints)} onFinish={finish} onUpload={() => selected && onUpload(selected)} onImport={(event) => void importFile(event)}
      onSave={() => perform(() => downloadMission('polar-missions.json', missionDocument(missions)))}
      onExport={() => selected && perform(() => downloadMission(`${selected.name.replace(/[^a-z0-9_-]/gi, '_') || 'mission'}.txt`, exportMissionText(selected)))} />}
  </>;
}
