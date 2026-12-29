import { WindowWorkspace } from '../windows/WindowWorkspace';
import { CpfTool } from '../cpf/CpfTool';
import { SurveyTool } from '../survey/SurveyTool';
import type { Mission } from '../missions/missions';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import { defaults as defaultControls, ScaleLine } from 'ol/control.js';
import { defaults as defaultInteractions, DragPan } from 'ol/interaction.js';
import { fromLonLat, toLonLat, transform } from 'ol/proj.js';
import { formatDegrees, gridStep, normalizeLongitude, toUtm } from './coordinates';
import { VehicleSettingsWindow } from '../vehicles/VehicleSettingsWindow';
import { loadVehicleSettings, saveVehicleSettings } from '../vehicles/vehicleSettings';
import { vehicleStatus } from '../vehicles/vehicles';
import { WaypointMarker } from '../vehicles/WaypointMarker';
import { VehicleMarker } from '../vehicles/VehicleMarker';
import { VehicleTrail } from '../trails/VehicleTrail';
import { VehicleListPanel } from '../vehicles/VehicleListPanel';
import { VehicleTelemetry } from '../vehicles/VehicleTelemetry';
import { RosConnectionControls } from '../ros/RosConnectionControls';
import { FullscreenButton } from './FullscreenButton';
import { LogbookWindow } from '../logbook/LogbookWindow';
import polarLogo from '../../branding/POLAR_logo_text.svg';
import { MissionDesigner } from '../missions/MissionDesigner';
import { MeasureTool } from '../measurement/MeasureTool';
import { MapCommandMenu } from './MapCommandMenu';
import { SettingsWindow } from '../settings/SettingsWindow';
import { loadSettings, saveSettings } from '../settings/settings';
import type { Settings } from '../settings/settings';
import { BathymetryLayer } from './BathymetryLayer';
import { ExpoBathymetryLayer, zoomToExpoSurvey } from './ExpoBathymetryLayer';
import { BaseMapLayer } from './BaseMapLayer';
import { OpenSeaMapLayer } from './OpenSeaMapLayer';
import { OverpassLayer } from './OverpassLayer';
import { MapLayersPanel } from './MapLayersPanel';
import { WorkspaceSidebar } from './WorkspaceSidebar';
import { loadMapLayers, saveMapLayers } from './mapLayers';
import type { TileLoadStatus, OverpassStatus } from './mapLayers';
import { useRosVehicles } from '../ros/useRosVehicles';
import { SimulationStatsReadout } from './SimulationStatsReadout';
import { DiveDialog } from '../vehicles/DiveDialog';
import { diveUnavailableReason, showSurfaceAction } from '../vehicles/vehicleVertical';

const INITIAL_CENTER = [-9.14, 38.70];
const INITIAL_ZOOM = 12;
type GridTick = { pixel: number; label: string };
type Grid = { width: number; height: number; longitude: GridTick[]; latitude: GridTick[] };
type TelemetryWindow = { vehicleId: string; pinned: boolean; zIndex: number };

function getGrid(map: Map): Grid {
  const [width, height] = map.getSize() ?? [0, 0];
  const extent = map.getView().calculateExtent([width, height]);
  // Keep longitudes unwrapped here so grid lines continue across the dateline.
  const [west, south] = transform([extent[0], extent[1]], 'EPSG:3857', 'EPSG:4326');
  const [east, north] = transform([extent[2], extent[3]], 'EPSG:3857', 'EPSG:4326');
  const longitude: GridTick[] = [];
  const latitude: GridTick[] = [];
  const lonStep = gridStep(east - west, width);
  const latStep = gridStep(north - south, height);
  for (let lon = Math.ceil(west / lonStep) * lonStep; lon <= east; lon += lonStep) {
    const [pixel] = map.getPixelFromCoordinate(fromLonLat([lon, 0]));
    if (pixel > 70 && pixel < width - 70) {
      longitude.push({ pixel, label: formatDegrees(normalizeLongitude(lon), 'longitude') });
    }
  }
  for (let lat = Math.ceil(south / latStep) * latStep; lat <= north; lat += latStep) {
    const [, pixel] = map.getPixelFromCoordinate(fromLonLat([0, lat]));
    if (pixel > 35 && pixel < height - 35) {
      latitude.push({ pixel, label: formatDegrees(lat, 'latitude') });
    }
  }
  return { width, height, longitude, latitude };
}

function CoordinateGrid({ grid }: { grid: Grid }) {
  return (
    <svg className="coordinate-grid" width="100%" height="100%" aria-hidden="true">
      {grid.longitude.map(({ pixel, label }) => (
        <g key={label}>
          <line x1={pixel} y1={26} x2={pixel} y2={grid.height - 26} className="grid-line" />
          <path d={`M${pixel},0v26 M${pixel},${grid.height - 26}v26`} className="grid-tick" />
          <text x={pixel} y={17} textAnchor="middle">{label}</text>
          <text x={pixel} y={grid.height - 10} textAnchor="middle">{label}</text>
        </g>
      ))}
      {grid.latitude.map(({ pixel, label }) => (
        <g key={label}>
          <line x1={18} y1={pixel} x2={grid.width - 18} y2={pixel} className="grid-line" />
          <path d={`M0,${pixel}h18 M${grid.width - 18},${pixel}h18`} className="grid-tick" />
          <text x={24} y={pixel - 7}>{label}</text>
          <text x={grid.width - 24} y={pixel - 7} textAnchor="end">{label}</text>
        </g>
      ))}
    </svg>
  );
}

export function MapView({ startupWarning }: { startupWarning?: string | null }) {
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsWarning, setSettingsWarning] = useState<string | null>(null);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const ros = useRosVehicles(settings.rosbridgeUrl, connectionAttempt, settings.trailPointLimit);
  const [vehicleSettings, setVehicleSettings] = useState(loadVehicleSettings);
  const [vehicleSettingsId, setVehicleSettingsId] = useState<string | null>(null);
  const vehicles = useMemo(() => ros.vehicles.map((vehicle) => ({ ...vehicle, color: vehicleSettings[vehicle.id]?.color ?? vehicle.color })), [ros.vehicles, vehicleSettings]);
  const settingsVehicle = vehicles.find((vehicle) => vehicle.id === vehicleSettingsId);
  const [diveVehicleId, setDiveVehicleId] = useState<string | null>(null);
  const diveVehicle = vehicles.find((vehicle) => vehicle.id === diveVehicleId);
  useEffect(() => { if (diveVehicleId && !diveVehicle) setDiveVehicleId(null); }, [diveVehicleId, diveVehicle]);
  const targetRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Map | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [cpfEnabled, setCpfEnabled] = useState(false);
  const [surveyEnabled, setSurveyEnabled] = useState(false);
  const [cpfMissions, setCpfMissions] = useState<Mission[]>([]);
  const [missionEnabled, setMissionEnabled] = useState(false);
  const [logbookOpen, setLogbookOpen] = useState(false);
  const closeLogbook = useCallback(() => setLogbookOpen(false), []);
  const closeMissionDesigner = useCallback(() => setMissionEnabled(false), []);
  const [measureEnabled, setMeasureEnabled] = useState(false);
  const mapToolActiveRef = useRef(false);
  mapToolActiveRef.current = measureEnabled || missionEnabled || cpfEnabled || surveyEnabled;
  const drawingToolActiveRef = useRef(false);
  drawingToolActiveRef.current = measureEnabled || missionEnabled;
  const disableMeasure = useCallback(() => setMeasureEnabled(false), []);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const sidebarHandleRef = useRef<HTMLButtonElement>(null);
  const sidebarWasOpen = useRef(false);
  useEffect(() => {
    if (sidebarWasOpen.current && !isSidebarOpen) sidebarHandleRef.current?.focus();
    sidebarWasOpen.current = isSidebarOpen;
  }, [isSidebarOpen]);
  const [arrangeVersion, setArrangeVersion] = useState(0);
  useEffect(() => {
    const tileShortcut = (event: KeyboardEvent) => {
      if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.key.toLowerCase() !== 't') return;
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) setArrangeVersion(version => version + 1);
    };
    window.addEventListener('keydown', tileShortcut, true);
    return () => { window.removeEventListener('keydown', tileShortcut, true); };
  }, []);
  const revealNauticalPopup = useCallback(() => setIsSidebarOpen(false), []);
  const [commandMenu, setCommandMenu] = useState<{ vehicleId: string; longitude: number; latitude: number; x: number; y: number } | null>(null);
  const closeCommandMenu = useCallback(() => setCommandMenu(null), []);
  const commandVehicle = vehicles.find((vehicle) => vehicle.id === commandMenu?.vehicleId);
  const commandDisabledReason = ros.commandPending ? 'Waiting for command acknowledgement.'
    : !commandVehicle || vehicleStatus(commandVehicle, ros.status === 'connected', ros.now) !== 'Live' ? 'Fresh navigation and a ROS connection are required.' : null;
  const [telemetryWindows, setTelemetryWindows] = useState<TelemetryWindow[]>([]);
  const topTelemetryZIndex = Math.max(0, ...telemetryWindows.map((window) => window.zIndex));
  const [position, setPosition] = useState(INITIAL_CENTER);
  const [positionSource, setPositionSource] = useState('Map center');
  const [grid, setGrid] = useState<Grid>({ width: 0, height: 0, longitude: [], latitude: [] });
  const [mapLayers, setMapLayers] = useState(loadMapLayers);
  const [bathymetryStatus, setBathymetryStatus] = useState<TileLoadStatus>('idle');
  const [bathymetryRetry, setBathymetryRetry] = useState(0);
  const [expoStatus, setExpoStatus] = useState<TileLoadStatus>('idle');
  const [expoRetry, setExpoRetry] = useState(0);
  const [openSeaMapStatus, setOpenSeaMapStatus] = useState<TileLoadStatus>('idle');
  const [openSeaMapRetry, setOpenSeaMapRetry] = useState(0);
  const [overpassStatus, setOverpassStatus] = useState<OverpassStatus>({ state: 'idle', count: 0 });
  const [overpassRetry, setOverpassRetry] = useState(0);
  const [inspectMarkers, setInspectMarkers] = useState(0);
  const [layerSettingsWarning, setLayerSettingsWarning] = useState<string | null>(null);
  const utm = toUtm(position[0], position[1]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;

    const map = new Map({
      target,
      layers: [],
      view: new View({ center: fromLonLat(INITIAL_CENTER), zoom: INITIAL_ZOOM, minZoom: 2, maxZoom: 24, enableRotation: false }),
      controls: defaultControls({ zoom: false, rotate: false, attributionOptions: { collapsible: false } }).extend([
        new ScaleLine({ units: 'metric' }),
      ]),
      interactions: defaultInteractions({ dragPan: false, altShiftDragRotate: false, pinchRotate: false }).extend([
        new DragPan({
          condition: (event) => {
            const pointer = event.originalEvent;
            return pointer instanceof PointerEvent && (pointer.pointerType === 'touch' || (pointer.button === 0 && !drawingToolActiveRef.current) || pointer.button === 1);
          },
        }),
      ]),
    });
    setMap(map);

    const showCenter = () => {
      const center = map.getView().getCenter();
      if (center) {
        setPosition(toLonLat(center));
        setPositionSource('Map center');
      }
    };
    map.on('pointermove', (event) => {
      if (event.dragging) return;
      setPosition(toLonLat(event.coordinate));
      setPositionSource('Cursor');
    });
    map.on('postrender', () => {
      setGrid(getGrid(map));
    });
    map.on('movestart', showCenter);
    map.on('moveend', showCenter);
    map.on('click', (event) => {
      if (drawingToolActiveRef.current) return;
      if (event.originalEvent instanceof MouseEvent && event.originalEvent.button !== 0) return;
      if (event.originalEvent.target instanceof Element && event.originalEvent.target.closest('.mission-path, .mission-box, .mission-handle')) return;
      // Nautical markers have their own click action; preserve vehicle selection and telemetry.
      if (map.hasFeatureAtPixel(event.pixel, { layerFilter: (layer) => layer.get('isOverpass') === true, hitTolerance: 8 })) return;
      setTelemetryWindows((current) => current.filter((window) => window.pinned));
      setSelectedVehicleId(null);
    });
    target.addEventListener('pointerleave', showCenter);
    // Suppress browser autoscroll while retaining middle-button map dragging.
    const preventAutoscroll = (event: MouseEvent) => {
      if (event.button === 1) event.preventDefault();
    };
    target.addEventListener('mousedown', preventAutoscroll);
    target.addEventListener('auxclick', preventAutoscroll);

    return () => {
      target.removeEventListener('pointerleave', showCenter);
      target.removeEventListener('mousedown', preventAutoscroll);
      target.removeEventListener('auxclick', preventAutoscroll);
      map.dispose();
    };
  }, []);

  const selectVehicle = (id: string) => {
    if (matchMedia('(max-width: 700px)').matches) setIsSidebarOpen(false);
    setCommandMenu(null);
    setSelectedVehicleId(id);
    setTelemetryWindows((current) => {
      const existing = current.find((window) => window.vehicleId === id);
      const top = Math.max(1, ...current.map((window) => window.zIndex));
      if (existing) return existing.zIndex === top ? current : current.map((window) => window.vehicleId === id ? { ...window, zIndex: top + 1 } : window);
      return [...current, { vehicleId: id, pinned: false, zIndex: top + 1 }];
    });
  };

  const focusTelemetry = (id: string) => {
    setCommandMenu(null);
    setSelectedVehicleId(id);
    setTelemetryWindows((current) => {
      const window = current.find((entry) => entry.vehicleId === id);
      const top = Math.max(1, ...current.map((entry) => entry.zIndex));
      if (!window || window.zIndex === top) return current;
      return current.map((entry) => entry.vehicleId === id ? { ...entry, zIndex: top + 1 } : entry);
    });
  };

  const selectVehicleFromList = (id: string) => {
    selectVehicle(id);
    const navigation = vehicles.find((vehicle) => vehicle.id === id)?.navigation;
    if (navigation && Number.isFinite(navigation.global_position.longitude) && Number.isFinite(navigation.global_position.latitude)) {
      map?.getView().animate({ center: fromLonLat([navigation.global_position.longitude, navigation.global_position.latitude]), duration: 300 });
    }
  };

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand" title="Polar — Platform for Operations and Logistics of Autonomous Robots"><h1 className="brand-logo"><img src={polarLogo} alt="Polar" /></h1><span className="brand-divider" /><span className="app-description">GROUND CONTROL</span></div>
        <div className="map-tools" role="group" aria-label="Map tools">
          <button type="button" className="panel-toggle logbook-toggle" aria-pressed={logbookOpen} title="Open the shared field-trial logbook" onClick={() => setLogbookOpen((value) => !value)}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 3H19V21H5ZM8 3V21M11 7H16M11 11H16M11 15H15M3 7H6M3 12H6M3 17H6" /></svg>Logbook
          </button>
          <button type="button" className="panel-toggle mission-toggle" aria-pressed={missionEnabled} title="Design and edit missions" onClick={() => { closeCommandMenu(); setSurveyEnabled(false); setCpfEnabled(false); setMeasureEnabled(false); setMissionEnabled((enabled) => !enabled); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M4 4H18A3 3 0 0 1 18 10H6A3 3 0 0 0 6 16H20M4 20H16" /></svg>Mission
          </button>
          <button type="button" className="panel-toggle" aria-pressed={cpfEnabled} onClick={() => { closeCommandMenu(); setSurveyEnabled(false); setMeasureEnabled(false); setMissionEnabled(false); setCpfEnabled(v => !v); }}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M6 17 12 6l6 11M6 17h12"/><circle cx="12" cy="5" r="3"/><circle cx="5" cy="18" r="3"/><circle cx="19" cy="18" r="3"/></svg>CPF</button>
          <button type="button" className="panel-toggle survey-toggle" aria-pressed={surveyEnabled} title="Plan a survey for one vehicle or a cooperative fleet" onClick={() => { closeCommandMenu(); setMeasureEnabled(false); setMissionEnabled(false); setCpfEnabled(false); setSurveyEnabled(enabled => !enabled); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M5 19V6a3 3 0 0 1 6 0v12a3 3 0 0 0 6 0V5M2 3h3M19 21h3" /></svg>Survey
          </button>
          <button type="button" className="panel-toggle measure-toggle" aria-pressed={measureEnabled} title="Measure distance and bearing. Drag on the map; hold Shift to snap to 45°." onClick={() => { closeCommandMenu(); setSurveyEnabled(false); setCpfEnabled(false); setMissionEnabled(false); setMeasureEnabled((enabled) => !enabled); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 16L16 3L21 8L8 21ZM7 12L10 15M11 8L14 11M15 4L18 7" /></svg>
            Measure
          </button>
          <button type="button" className="panel-toggle" aria-label="Tile windows" aria-keyshortcuts="Alt+Shift+t" title="Tile open windows in the available workspace · Alt+Shift+T" disabled={!telemetryWindows.length && !missionEnabled && !cpfEnabled && !surveyEnabled && !logbookOpen} onClick={() => setArrangeVersion(version => version + 1)}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><rect x="3" y="3" width="10" height="18" rx="1"/><rect x="16" y="3" width="5" height="8" rx="1"/><rect x="16" y="14" width="5" height="7" rx="1"/></svg>
            Tile
          </button>
          <button type="button" className="panel-toggle" title="Clear all vehicle trails and waypoint markers, and remove stale or unavailable vehicles" onClick={() => {
            const removed = ros.clearAll();
            closeCommandMenu();
            if (selectedVehicleId && removed.has(selectedVehicleId)) setSelectedVehicleId(null);
            if (vehicleSettingsId && removed.has(vehicleSettingsId)) setVehicleSettingsId(null);
            setTelemetryWindows((current) => current.filter((window) => !removed.has(window.vehicleId)));
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M4 7H20M9 7V4H15V7M6 7L7 21H17L18 7M10 10V18M14 10V18" /></svg>
            Clear all
          </button>
        </div>
        <div className="header-controls">
          <RosConnectionControls status={ros.status} warning={[startupWarning, ros.warning, ros.trailWarning, settingsWarning, layerSettingsWarning].filter(Boolean).join(' ') || null} />
          <FullscreenButton />
        </div>
      </header>

      <div className="workspace-main">
      <WorkspaceSidebar open={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} onOpenSettings={() => setSettingsOpen(true)}>
        <VehicleListPanel vehicles={vehicles} selectedId={selectedVehicleId} onSelect={selectVehicleFromList} connected={ros.status === 'connected'} now={ros.now} onToggleTrail={ros.toggleTrail} onClearTrail={ros.clearTrail} onOpenVehicleSettings={setVehicleSettingsId} />
        <MapLayersPanel settings={mapLayers} status={bathymetryStatus} onChange={(next) => {
          setMapLayers(next);
          setLayerSettingsWarning(saveMapLayers(next) ? null : 'Map layer settings apply for this session but could not be saved in this browser.');
        }} onRetry={() => setBathymetryRetry((count) => count + 1)}
          expoStatus={expoStatus} onRetryExpo={() => setExpoRetry((count) => count + 1)} onZoomToExpo={() => { if (map) zoomToExpoSurvey(map); }}
          openSeaMapStatus={openSeaMapStatus} onRetryOpenSeaMap={() => setOpenSeaMapRetry((count) => count + 1)}
          overpassStatus={overpassStatus} onRetryOverpass={() => setOverpassRetry((count) => count + 1)} onInspectMarkers={() => setInspectMarkers((count) => count + 1)} />
      </WorkspaceSidebar>
      {!isSidebarOpen && <button ref={sidebarHandleRef} type="button" className="sidebar-handle" aria-label="Open sidebar" title="Open sidebar" aria-expanded={false} aria-controls="workspace-sidebar" onClick={() => setIsSidebarOpen(true)}><span aria-hidden="true">»</span></button>}
      <section className={`map-workspace${measureEnabled ? ' is-measuring' : ''}`} data-base-map={mapLayers.baseMap} aria-label="Map workspace">
        <div ref={targetRef} className="map" tabIndex={0} role="region" onContextMenu={(event) => {
          event.preventDefault();
          if (measureEnabled || missionEnabled || !map || !selectedVehicleId) return;
          const [longitude, latitude] = toLonLat(map.getEventCoordinate(event.nativeEvent));
          const [x, y] = map.getEventPixel(event.nativeEvent);
          setCommandMenu({ vehicleId: selectedVehicleId, longitude: normalizeLongitude(longitude), latitude, x, y });
        }} aria-label="Interactive map. Drag with the left or middle mouse button to pan. Scroll to zoom. Arrow keys pan; plus and minus zoom." />
        <CoordinateGrid grid={grid} />
        {map && <BaseMapLayer map={map} baseMap={mapLayers.baseMap} />}
        {map && <BathymetryLayer map={map} enabled={mapLayers.bathymetry} opacity={mapLayers.bathymetryOpacity} retryKey={bathymetryRetry} onStatus={setBathymetryStatus} />}
        {map && <ExpoBathymetryLayer map={map} enabled={mapLayers.expoBathymetry} retryKey={expoRetry} onStatus={setExpoStatus} />}
        {map && <OpenSeaMapLayer map={map} enabled={mapLayers.openSeaMap} retryKey={openSeaMapRetry} onStatus={setOpenSeaMapStatus} />}
        {map && <OverpassLayer map={map} enabled={mapLayers.overpass} interactive={!measureEnabled && !missionEnabled && !cpfEnabled && !surveyEnabled} retryKey={overpassRetry} inspectKey={inspectMarkers} onOpen={revealNauticalPopup} onStatus={setOverpassStatus} />}
        <WindowWorkspace sidebarOpen={isSidebarOpen} arrangeVersion={arrangeVersion}>
        {map && <MissionDesigner map={map} active={missionEnabled} hidePaths={cpfEnabled || surveyEnabled} onClose={closeMissionDesigner} vehicles={vehicles} selectedVehicleId={selectedVehicleId} onUpload={ros.uploadMission} onMissionsChange={setCpfMissions} />}
        {map && <CpfTool map={map} active={cpfEnabled} hidePaths={surveyEnabled} invalidateUploads={surveyEnabled || missionEnabled} vehicles={vehicles} missions={cpfMissions} onClose={() => setCpfEnabled(false)} />}
        {map && <SurveyTool map={map} active={surveyEnabled} hidePaths={missionEnabled || cpfEnabled} vehicles={vehicles} missions={cpfMissions} selectedVehicleId={selectedVehicleId} canSelectPaths={!measureEnabled} onOpen={() => { closeCommandMenu(); setSurveyEnabled(true); }} onClose={() => setSurveyEnabled(false)} />}
        {telemetryWindows.map((window) => {
          const vehicle = vehicles.find((entry) => entry.id === window.vehicleId);
          const surfaceAction = showSurfaceAction(vehicle?.verticalStatus ?? null);
          const diveDisabledReason = ros.verticalPending.has(window.vehicleId) ? 'Waiting for vertical command acknowledgement.'
            : surfaceAction ? (ros.status === 'connected' ? null : 'Connect to ROS before surfacing.')
              : vehicle ? diveUnavailableReason(vehicle, ros.status === 'connected', ros.now) : 'Vehicle unavailable.';
          return vehicle && <VehicleTelemetry key={vehicle.id} vehicle={vehicle} status={vehicleStatus(vehicle, ros.status === 'connected', ros.now)} now={ros.now}
            pinned={window.pinned} zIndex={window.zIndex}
            escapeEnabled={window.zIndex === topTelemetryZIndex && !missionEnabled && !cpfEnabled && !surveyEnabled && !measureEnabled && !commandMenu && !logbookOpen}
            onFocus={() => focusTelemetry(vehicle.id)}
            onOpenSettings={() => setVehicleSettingsId(vehicle.id)}
            onStop={() => ros.stopVehicle(vehicle.id)} canStop={ros.status === 'connected'}
            onPause={() => ros.pauseVehicle(vehicle.id)} onUnpause={() => ros.unpauseVehicle(vehicle.id)} preCheckLink={ros.preCheckLink}
            surfaceAction={surfaceAction} diveDisabledReason={diveDisabledReason}
            onDive={() => { if (surfaceAction) void ros.requestVertical(vehicle.id, { kind: 'surface' }); else setDiveVehicleId(vehicle.id); }}
            onTogglePin={() => setTelemetryWindows((current) => current.map((entry) => entry.vehicleId === vehicle.id ? { ...entry, pinned: !entry.pinned } : entry))}
            onClose={() => { setTelemetryWindows((current) => current.filter((entry) => entry.vehicleId !== vehicle.id)); targetRef.current?.focus(); }} />;
        })}
        <LogbookWindow open={logbookOpen} onClose={closeLogbook} />
        </WindowWorkspace>
        {map && measureEnabled && <MeasureTool map={map} onDisable={disableMeasure} />}
        {map && vehicles.map((vehicle) => <VehicleTrail key={vehicle.id} map={map} color={vehicle.color} vehicleId={vehicle.id} trail={vehicle.trail} />)}
        {map && vehicles.map((vehicle) => {
          const waypoint = ros.waypoints[vehicle.id];
          return waypoint && <WaypointMarker key={vehicle.id} map={map} vehicleName={vehicle.name} color={vehicle.color} longitude={waypoint.longitude} latitude={waypoint.latitude} />;
        })}
        {map && vehicles.map((vehicle) => (
          <VehicleMarker key={vehicle.id} map={map} vehicle={vehicle} selected={vehicle.id === selectedVehicleId} onSelect={selectVehicle} status={vehicleStatus(vehicle, ros.status === 'connected', ros.now)} />
        ))}

        {commandMenu && commandVehicle && map && <MapCommandMenu map={map} x={commandMenu.x} y={commandMenu.y} vehicleName={commandVehicle.name}
          disabledReason={commandDisabledReason} onClose={closeCommandMenu} onGoHere={() => {
            void ros.goHere(commandMenu.vehicleId, commandMenu.longitude, commandMenu.latitude);
            closeCommandMenu(); targetRef.current?.focus();
          }} />}
        {ros.commandNotice && <div className={`command-notice${ros.commandNotice.error ? ' is-error' : ''}`} role={ros.commandNotice.error ? 'alert' : 'status'}>
          <span>{ros.commandNotice.text}</span><button type="button" aria-label="Dismiss command message" onClick={ros.dismissCommandNotice}>×</button>
        </div>}

      </section>
      </div>

      {diveVehicle && <DiveDialog key={diveVehicle.id} vehicleName={diveVehicle.name}
        disabledReason={diveUnavailableReason(diveVehicle, ros.status === 'connected', ros.now)}
        onClose={() => setDiveVehicleId(null)} onConfirm={(command) => ros.requestVertical(diveVehicle.id, command)} />}

      {settingsVehicle && <VehicleSettingsWindow key={settingsVehicle.id} vehicle={settingsVehicle} onClose={() => setVehicleSettingsId(null)} onSave={(next) => {
        const updated = { ...vehicleSettings, [settingsVehicle.id]: next };
        setVehicleSettings(updated);
        setSettingsWarning(saveVehicleSettings(updated) ? null : 'Vehicle settings apply for this session but could not be saved in this browser.');
        setVehicleSettingsId(null);
      }} />}

      {settingsOpen && <SettingsWindow settings={settings} onClose={() => setSettingsOpen(false)} onSave={(next: Settings) => {
        setSettingsWarning(saveSettings(next) ? null : 'Settings apply for this session but could not be saved in this browser.');
        if (next.rosbridgeUrl !== settings.rosbridgeUrl) { setSelectedVehicleId(null); setVehicleSettingsId(null); setCommandMenu(null); setTelemetryWindows([]); }
        setSettings(next);
        setSettingsOpen(false);
      }} onReconnect={() => setConnectionAttempt((attempt) => attempt + 1)} />}

      <footer className="coordinate-bar">
        <div className="coordinate-source"><span className="status-dot" /><span>{positionSource}</span></div>
        <div className="coordinate-group"><span className="eyebrow">LAT / LON</span><output data-testid="latlon">{formatDegrees(position[1], 'latitude')}<span className="coordinate-separator">/</span>{formatDegrees(normalizeLongitude(position[0]), 'longitude')}</output></div>
        <div className="coordinate-group"><span className="eyebrow">UTM · WGS 84</span><output data-testid="utm">{utm ? <><span className="utm-zone">{utm.zone}{utm.hemisphere}</span> {utm.eastingM.toFixed(1)} E <span className="coordinate-separator">/</span>{utm.northingM.toFixed(1)} N <span className="unit">m</span></> : 'Unavailable outside 80°S–84°N'}</output></div>
        {ros.simulationStats ? <SimulationStatsReadout sample={ros.simulationStats} now={ros.now} /> : <div className="interaction-hint">Left / middle drag to pan <span>·</span> Scroll to zoom</div>}
      </footer>
    </main>
  );
}
