import { useCallback, useEffect, useRef, useState } from 'react';
import Map from 'ol/Map.js';
import View from 'ol/View.js';
import TileLayer from 'ol/layer/Tile.js';
import XYZ from 'ol/source/XYZ.js';
import { defaults as defaultControls, ScaleLine } from 'ol/control.js';
import { defaults as defaultInteractions, DragPan } from 'ol/interaction.js';
import { fromLonLat, toLonLat, transform } from 'ol/proj.js';
import { formatDegrees, gridStep, normalizeLongitude, toUtm } from './coordinates';
import { vehicleStatus } from './vehicles';
import { WaypointMarker } from './WaypointMarker';
import { VehicleMarker } from './VehicleMarker';
import { VehicleTrail } from './VehicleTrail';
import { VehicleListPanel } from './VehicleListPanel';
import { VehicleTelemetry } from './VehicleTelemetry';
import { RosConnectionControls } from './RosConnectionControls';
import { MeasureTool } from './MeasureTool';
import { MapCommandMenu } from './MapCommandMenu';
import { SettingsWindow } from './SettingsWindow';
import { loadSettings, saveSettings } from './settings';
import type { Settings } from './settings';
import { useRosVehicles } from './useRosVehicles';

const INITIAL_CENTER = [-9.14, 38.70];
const INITIAL_ZOOM = 12;
type GridTick = { pixel: number; label: string };
type Grid = { width: number; height: number; longitude: GridTick[]; latitude: GridTick[] };
type TelemetryWindow = { vehicleId: string; pinned: boolean; initialOffset: number; zIndex: number };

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

export function MapView() {
  const [settings, setSettings] = useState(loadSettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsWarning, setSettingsWarning] = useState<string | null>(null);
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  const ros = useRosVehicles(settings.rosbridgeUrl, connectionAttempt, settings.trailPointLimit);
  const vehicles = ros.vehicles;
  const targetRef = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Map | null>(null);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const [measureEnabled, setMeasureEnabled] = useState(false);
  const measureEnabledRef = useRef(false);
  measureEnabledRef.current = measureEnabled;
  const disableMeasure = useCallback(() => setMeasureEnabled(false), []);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [commandMenu, setCommandMenu] = useState<{ vehicleId: string; longitude: number; latitude: number; x: number; y: number } | null>(null);
  const closeCommandMenu = useCallback(() => setCommandMenu(null), []);
  const commandVehicle = vehicles.find((vehicle) => vehicle.id === commandMenu?.vehicleId);
  const commandDisabledReason = ros.commandPending ? 'Waiting for command acknowledgement.'
    : !commandVehicle || vehicleStatus(commandVehicle, ros.status === 'connected', ros.now) !== 'Live' ? 'Fresh navigation and a ROS connection are required.' : null;
  const [telemetryWindows, setTelemetryWindows] = useState<TelemetryWindow[]>([]);
  const [position, setPosition] = useState(INITIAL_CENTER);
  const [positionSource, setPositionSource] = useState('Map center');
  const [grid, setGrid] = useState<Grid>({ width: 0, height: 0, longitude: [], latitude: [] });
  const [imageryError, setImageryError] = useState(false);
  const utm = toUtm(position[0], position[1]);

  useEffect(() => {
    const target = targetRef.current;
    if (!target) return;

    const source = new XYZ({
      url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      // Enlarge the best available tiles when the view zooms beyond imagery detail.
      maxZoom: 19,
      crossOrigin: 'anonymous',
      attributions: 'Imagery © <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" target="_blank" rel="noopener noreferrer">Esri World Imagery</a> · Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    });
    source.on('tileloaderror', () => setImageryError(true));
    const map = new Map({
      target,
      layers: [new TileLayer({ source })],
      view: new View({ center: fromLonLat(INITIAL_CENTER), zoom: INITIAL_ZOOM, minZoom: 2, maxZoom: 24, enableRotation: false }),
      controls: defaultControls({ zoom: false, rotate: false, attributionOptions: { collapsible: false } }).extend([
        new ScaleLine({ units: 'metric' }),
      ]),
      interactions: defaultInteractions({ dragPan: false, altShiftDragRotate: false, pinchRotate: false }).extend([
        new DragPan({
          condition: (event) => {
            const pointer = event.originalEvent;
            return pointer instanceof PointerEvent && (pointer.pointerType === 'touch' || (pointer.button === 0 && !measureEnabledRef.current) || pointer.button === 1);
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
      if (measureEnabledRef.current) return;
      if (event.originalEvent instanceof MouseEvent && event.originalEvent.button !== 0) return;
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
    setCommandMenu(null);
    setSelectedVehicleId(id);
    setTelemetryWindows((current) => {
      const existing = current.find((window) => window.vehicleId === id);
      const top = Math.max(1, ...current.map((window) => window.zIndex));
      if (existing) return existing.zIndex === top ? current : current.map((window) => window.vehicleId === id ? { ...window, zIndex: top + 1 } : window);
      return [...current, { vehicleId: id, pinned: false, initialOffset: (current.length % 6) * 24, zIndex: top + 1 }];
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
    if (navigation) {
      map?.getView().animate({ center: fromLonLat([navigation.global_position.longitude, navigation.global_position.latitude]), duration: 300 });
    }
  };

  return (
    <main className="app-shell">
      <header className="app-header">
        <div className="brand"><span className="brand-mark" aria-hidden="true">A</span><h1>apollo</h1><span className="brand-divider" /><span className="app-description">GROUND CONTROL</span></div>
        <div className="map-tools" role="group" aria-label="Map tools">
          <span className="eyebrow">TOOLS</span>
          <button type="button" className="panel-toggle measure-toggle" aria-pressed={measureEnabled} title="Measure distance and bearing. Drag on the map; hold Shift to snap to 45°." onClick={() => { closeCommandMenu(); setMeasureEnabled((enabled) => !enabled); }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M3 16L16 3L21 8L8 21ZM7 12L10 15M11 8L14 11M15 4L18 7" /></svg>
            Measure
          </button>
        </div>
        <RosConnectionControls status={ros.status} warning={[ros.warning, ros.trailWarning, settingsWarning].filter(Boolean).join(' ') || null} />
      </header>

      <div className="workspace-main">
      <VehicleListPanel open={isSidebarOpen} vehicles={vehicles} selectedId={selectedVehicleId} onSelect={selectVehicleFromList} connected={ros.status === 'connected'} now={ros.now} onToggleTrail={ros.toggleTrail} onClearTrail={ros.clearTrail} onOpenSettings={() => setSettingsOpen(true)} />
      <button type="button" className={`sidebar-handle${isSidebarOpen ? ' is-open' : ''}`} aria-label={isSidebarOpen ? 'Close sidebar' : 'Open sidebar'} title={isSidebarOpen ? 'Close sidebar' : 'Open sidebar'} aria-expanded={isSidebarOpen} aria-controls="workspace-sidebar" onClick={() => setIsSidebarOpen(!isSidebarOpen)}><span aria-hidden="true">{isSidebarOpen ? '«' : '»'}</span></button>
      <section className={`map-workspace${measureEnabled ? ' is-measuring' : ''}`} aria-label="Satellite map workspace">
        <div ref={targetRef} className="map" tabIndex={0} role="region" onContextMenu={(event) => {
          event.preventDefault();
          if (measureEnabled || !map || !selectedVehicleId) return;
          const [longitude, latitude] = toLonLat(map.getEventCoordinate(event.nativeEvent));
          const [x, y] = map.getEventPixel(event.nativeEvent);
          setCommandMenu({ vehicleId: selectedVehicleId, longitude: normalizeLongitude(longitude), latitude, x, y });
        }} aria-label="Interactive satellite map. Drag with the left or middle mouse button to pan. Scroll to zoom. Arrow keys pan; plus and minus zoom." />
        <CoordinateGrid grid={grid} />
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
        {imageryError && <div className="imagery-error" role="status">Some satellite tiles could not load. Check your internet connection. <button onClick={() => { setImageryError(false); const layer = map?.getLayers().item(0); if (layer instanceof TileLayer) layer.getSource()?.refresh(); }}>Retry</button></div>}
        {telemetryWindows.map((window) => {
          const vehicle = vehicles.find((entry) => entry.id === window.vehicleId);
          return vehicle && <VehicleTelemetry key={vehicle.id} vehicle={vehicle} status={vehicleStatus(vehicle, ros.status === 'connected', ros.now)}
            pinned={window.pinned} initialOffset={window.initialOffset} zIndex={window.zIndex}
            onFocus={() => focusTelemetry(vehicle.id)}
            onTogglePin={() => setTelemetryWindows((current) => current.map((entry) => entry.vehicleId === vehicle.id ? { ...entry, pinned: !entry.pinned } : entry))}
            onClose={() => { setTelemetryWindows((current) => current.filter((entry) => entry.vehicleId !== vehicle.id)); targetRef.current?.focus(); }} />;
        })}
      </section>
      </div>

      {settingsOpen && <SettingsWindow settings={settings} onClose={() => setSettingsOpen(false)} onSave={(next: Settings) => {
        setSettingsWarning(saveSettings(next) ? null : 'Settings apply for this session but could not be saved in this browser.');
        if (next.rosbridgeUrl !== settings.rosbridgeUrl) { setSelectedVehicleId(null); setCommandMenu(null); setTelemetryWindows([]); }
        setSettings(next);
        setSettingsOpen(false);
      }} onReconnect={() => setConnectionAttempt((attempt) => attempt + 1)} />}

      <footer className="coordinate-bar">
        <div className="coordinate-source"><span className="status-dot" /><span>{positionSource}</span></div>
        <div className="coordinate-group"><span className="eyebrow">LAT / LON</span><output data-testid="latlon">{formatDegrees(position[1], 'latitude')}<span className="coordinate-separator">/</span>{formatDegrees(normalizeLongitude(position[0]), 'longitude')}</output></div>
        <div className="coordinate-group"><span className="eyebrow">UTM · WGS 84</span><output data-testid="utm">{utm ? <><span className="utm-zone">{utm.zone}{utm.hemisphere}</span> {utm.eastingM.toFixed(1)} E <span className="coordinate-separator">/</span>{utm.northingM.toFixed(1)} N <span className="unit">m</span></> : 'Unavailable outside 80°S–84°N'}</output></div>
        <div className="interaction-hint">Left / middle drag to pan <span>·</span> Scroll to zoom</div>
      </footer>
    </main>
  );
}
