import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { NavigationTelemetry } from './NavigationTelemetry';
import { InnerLoopPanel } from '../telemetry/InnerLoopPanel';
import { PathFollowingPanel } from '../telemetry/PathFollowingPanel';
import { usePathFollowingHistory } from '../telemetry/usePathFollowingHistory';
import { missionStatusName } from '../../shared/pathFollowing';
import { WindowResizeHandles } from '../windows/WindowResizeHandles';
import { useWorkspaceWindow, windowPosition, windowRectFromLocal } from '../windows/WindowWorkspace';
import type { Vehicle } from './vehicles';
import { UnpauseDialog } from './UnpauseDialog';
import type { PauseCommandResult } from './vehiclePause';
import { PreChecksPanel } from '../preChecks/PreChecksPanel';
import { supportsPreChecks } from '../preChecks/preChecks';
import type { PreCheckLink } from '../preChecks/usePreCheck';

type Props = {
  vehicle: Vehicle;
  onClose: () => void;
  status: string;
  now: number;
  pinned: boolean;
  zIndex: number;
  escapeEnabled: boolean;
  onFocus: () => void;
  onTogglePin: () => void;
  onOpenSettings: () => void;
  onStop: () => void;
  canStop: boolean;
  onPause: () => void;
  onUnpause: () => Promise<PauseCommandResult>;
  preCheckLink: PreCheckLink;
  onDive: () => void;
  surfaceAction: boolean;
  diveDisabledReason: string | null;
};

function readLayout(key: string): { position: { x: number; y: number } | null; height: number; width: number } {
  const fallback = { position: null, height: 340, width: 370 };
  try {
    const ownLayout = localStorage.getItem(key);
    // Carry forward the previous single-window preference for newly opened vehicles.
    const saved: unknown = JSON.parse(ownLayout ?? localStorage.getItem('polar.telemetry-window.v1') ?? 'null');
    if (!saved || typeof saved !== 'object'
      || !('x' in saved) || typeof saved.x !== 'number' || !Number.isFinite(saved.x) || saved.x < 0
      || !('y' in saved) || typeof saved.y !== 'number' || !Number.isFinite(saved.y) || saved.y < 0
      || !('height' in saved) || typeof saved.height !== 'number' || !Number.isFinite(saved.height) || saved.height < 180) return fallback;
    return { position: { x: Math.max(0, saved.x), y: saved.y }, height: saved.height, width: 'width' in saved && typeof saved.width === 'number' && Number.isFinite(saved.width) && saved.width >= 180 ? saved.width : 370 };
  } catch {
    // Layout preferences are optional if browser storage is unavailable or invalid.
    return fallback;
  }
}

function VehicleCameraView({ expanded = false }: { expanded?: boolean }) {
  return <section className={`telemetry-camera${expanded ? ' telemetry-camera-expanded' : ''}`} aria-label={expanded ? 'Vehicle camera' : 'Vehicle camera preview'}>
    <div className="telemetry-camera-screen"><svg width={expanded ? 48 : 30} height={expanded ? 48 : 30} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="4" /></svg><span>{expanded ? 'Camera view' : 'Camera preview'}</span><small>{expanded ? 'Camera streaming is not connected yet.' : 'Camera availability is not connected yet.'}</small></div>
  </section>;
}

export function VehicleTelemetry({ vehicle, onClose, status, now, pinned, zIndex, escapeEnabled, onFocus, onTogglePin, onOpenSettings, onStop, canStop, onPause, onUnpause, preCheckLink, onDive, surfaceAction, diveDisabledReason }: Props) {
  const navigation = vehicle.navigation;
  const windowRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ pointerId: number; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const layoutKey = `polar.telemetry-window.v2:${encodeURIComponent(vehicle.id)}`;
  const [savedLayout] = useState(() => readLayout(layoutKey));
  const [position, setPosition] = useState(savedLayout.position);
  const [height, setHeight] = useState(savedLayout.height);
  const [width, setWidth] = useState(savedLayout.width);
  const [expanded, setExpanded] = useState(false);
  const [expandedLayout, setExpandedLayout] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [tab, setTab] = useState<'inner-loops' | 'path-following' | 'navigation' | 'camera' | 'pre-checks'>('inner-loops');
  const mission = usePathFollowingHistory(vehicle.id, false, !expanded || tab === 'navigation' || tab === 'pre-checks', true);
  const missionStatus = !mission.error && mission.data?.connection === 'connected' ? mission.data.missionStatus : null;
  const [cameraOpen, setCameraOpen] = useState(false);
  const [unpauseOpen, setUnpauseOpen] = useState(false);
  const { pauseStatus } = vehicle;
  const pausedHereAtMsRef = useRef(0);
  const wasPausedHere = useCallback(() => Date.now() - pausedHereAtMsRef.current < 2000, []);
  const pause = () => { pausedHereAtMsRef.current = Date.now(); onPause(); };
  const pauseAction = pauseStatus === 'paused' ? 'Unpause' : 'Pause';
  const canPause = canStop && pauseStatus !== null;
  const pauseTitle = !canStop ? 'ROS disconnected; pause unavailable' : pauseStatus === null ? 'This vehicle has no pause'
    : pauseStatus === 'unpaused' ? 'Pause: bring the motors to zero; the mission is not stopped'
      : pauseStatus === 'paused' ? 'Paused. Unpause: let the computer drive the motors' : 'Pause or unpause; current state unknown';
  const telemetryLive = status === 'Live';
  const connectionLabel = `Vehicle telemetry · ${status}`;

  useEffect(() => {
    if (!escapeEnabled) return;
    const dismiss = (event: globalThis.KeyboardEvent) => {
      // Dialogs handle their own Escape first. A held key must not also close
      // the compact window immediately after collapsing the expanded view.
      if (event.key !== 'Escape' || event.repeat || document.querySelector('dialog[open]') || windowRef.current?.querySelector('[data-window-resizing=true]')) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (expanded) {
        setExpanded(false);
        windowRef.current?.querySelector<HTMLButtonElement>('.telemetry-expand')?.focus();
      } else onClose();
    };
    window.addEventListener('keydown', dismiss);
    return () => window.removeEventListener('keydown', dismiss);
  }, [escapeEnabled, expanded, onClose]);

  useEffect(() => {
    if (!position) return;
    try {
      localStorage.setItem(layoutKey, JSON.stringify({ ...position, width, height }));
    } catch {
      // Dragging and resizing still work when preferences cannot be saved.
    }
  }, [position, width, height, layoutKey]);

  const area = useWorkspaceWindow(windowRef, true, {
    kind: expanded ? 'expanded' : 'compact', position: expanded ? expandedLayout : position,
    size: expanded ? { width: expandedLayout?.width ?? 1160, height: expandedLayout?.height ?? 740 } : { width, height },
    minimum: { width: expanded ? 640 : 370, height: expanded ? 300 : 180 }, placement: expanded ? 'center' : 'right',
    onLayout: rect => {
      if (expanded) setExpandedLayout(rect);
      else { setPosition({ x: rect.x, y: rect.y }); setWidth(rect.width); setHeight(rect.height); }
    },
  });

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const element = windowRef.current!;
    dragRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x: element.offsetLeft + element.parentElement!.offsetLeft, y: element.offsetTop + element.parentElement!.offsetTop };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    moveTo(drag.x + event.clientX - drag.clientX, drag.y + event.clientY - drag.clientY);
  };

  const moveTo = (x: number, y: number) => {
    const next = windowPosition(windowRef.current!, x, y);
    if (expanded) setExpandedLayout((current) => current ? { ...current, ...next } : current);
    else setPosition(next);
  };

  const moveWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const offsets: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const element = windowRef.current!;
    moveTo(element.offsetLeft + element.parentElement!.offsetLeft + offset[0], element.offsetTop + element.parentElement!.offsetTop + offset[1]);
  };

  return (
    <section ref={windowRef} className={`vehicle-telemetry${expanded ? ' is-expanded' : ''}`} data-workspace-window={expanded ? 'expanded' : 'compact'} aria-label={`Telemetry for ${vehicle.name}`} onPointerDownCapture={onFocus} onFocusCapture={onFocus} style={expanded ? { left: expandedLayout ? expandedLayout.x - area.x : 16, top: expandedLayout ? expandedLayout.y - area.y : 16, width: expandedLayout?.width, height: expandedLayout?.height ?? 'calc(100% - 32px)', zIndex } : { left: position ? position.x - area.x : undefined, top: position ? position.y - area.y : undefined, width, height, zIndex }}>
      <div className="telemetry-header">
        <button type="button" className="telemetry-drag-handle" aria-label="Move vehicle telemetry" title="Drag to move, or focus and use arrow keys" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; }} onKeyDown={moveWithKeyboard}>⠿</button>
        {expanded && <h2 className="telemetry-header-name" title={vehicle.name}><span className="vehicle-color" style={{ background: vehicle.color }} /><span>{vehicle.name}</span></h2>}
        <div className="telemetry-header-actions">
        <span className={`telemetry-network${telemetryLive ? ' is-connected' : ' is-unavailable'}`} role="img" aria-label={connectionLabel} title={connectionLabel}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3 8a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0M9 16a4.5 4.5 0 0 1 6 0" /><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none" /></svg>
        </span>
        <button type="button" className="telemetry-pin" aria-label="Pin vehicle telemetry" aria-pressed={pinned} title={pinned ? 'Unpin: dismiss on empty map click' : 'Pin: keep open on empty map click'} onClick={onTogglePin}>
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l-1 7 4 4v2H5v-2l4-4-1-7ZM12 16v6" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          {expanded && <span>{pinned ? 'Unpin' : 'Pin'}</span>}
        </button>
        <span className="telemetry-toolbar-divider" />
        {!expanded && <button type="button" aria-label="Vehicle camera" aria-expanded={cameraOpen} title="Camera preview" onClick={() => setCameraOpen(!cameraOpen)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 6h4l2-3h4l2 3h4v14H4z" strokeLinejoin="round" /><circle cx="12" cy="13" r="4" /></svg>
        </button>}
        <button type="button" className="telemetry-dive" aria-label={surfaceAction ? 'Surface vehicle' : 'Dive vehicle'} title={diveDisabledReason ?? (surfaceAction ? 'Surface: request zero depth; horizontal motion continues' : 'Dive to depth or altitude')} disabled={diveDisabledReason !== null} onClick={onDive}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5c2-2 4 2 6 0s4 2 6 0 4 2 6 0" />{surfaceAction ? <path d="M12 21V10m-4 4 4-4 4 4" /> : <path d="M12 9v12m-4-4 4 4 4-4" />}</svg>
          {expanded && <span>{surfaceAction ? 'Surface' : 'Dive'}</span>}
        </button>
        <button type="button" className="telemetry-pause" aria-label={`${pauseAction} vehicle`} disabled={!canPause} title={pauseTitle} onClick={() => { if (pauseStatus === 'unpaused') pause(); else setUnpauseOpen(true); }}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9" />{pauseStatus === 'paused' ? <path d="m10 8 6 4-6 4z" fill="currentColor" strokeLinejoin="round" /> : <path d="M9 8v8m6-8v8" strokeWidth="2.5" />}</svg>
          {expanded && <span>{pauseAction}</span>}
        </button>
        <button type="button" className="telemetry-stop" aria-label="Stop vehicle" disabled={!canStop} title={canStop ? 'Stop vehicle: request idle' : 'ROS disconnected; idle request unavailable'} onClick={onStop}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m8 3-5 5v8l5 5h8l5-5V8l-5-5z" fill="currentColor" fillOpacity=".15" /><rect x="8" y="8" width="8" height="8" rx="1" fill="currentColor" stroke="none" /></svg>
          {expanded && <span>Stop</span>}
        </button>
        <button type="button" aria-label={`Vehicle settings for ${vehicle.name}`} title="Vehicle settings" onClick={onOpenSettings}>
          <span className="telemetry-settings-symbol" aria-hidden="true">⚙</span>{expanded && <span>Settings</span>}
        </button>
        <button type="button" className="telemetry-expand" aria-label={expanded ? 'Collapse vehicle telemetry' : 'Expand vehicle telemetry'} aria-expanded={expanded} title={expanded ? 'Return to compact telemetry' : 'Expand telemetry and inner-loop charts'} onClick={() => setExpanded(!expanded)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{expanded ? <path d="M3 9h6V3m12 6h-6V3M3 15h6v6m12-6h-6v6" /> : <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" />}</svg>
          {expanded && <span>Compact</span>}
        </button>
        <button type="button" className="telemetry-close" onClick={onClose} aria-label="Close vehicle telemetry" title="Close telemetry"><span className="telemetry-close-symbol" aria-hidden="true">×</span>{expanded && <span>Close</span>}</button>
        </div>
      </div>
      {!expanded && <div className="telemetry-identity">
        <h2><span className="vehicle-color" style={{ background: vehicle.color }} />{vehicle.name}</h2>
      </div>}
      {expanded && <div className="telemetry-tabs" role="group" aria-label="Telemetry views"><button type="button" aria-pressed={tab === 'inner-loops'} onClick={() => setTab('inner-loops')}>Inner loops</button><button type="button" aria-pressed={tab === 'path-following'} onClick={() => setTab('path-following')}>Path following</button><button type="button" aria-pressed={tab === 'navigation'} onClick={() => setTab('navigation')}>Navigation</button><button type="button" aria-pressed={tab === 'camera'} onClick={() => setTab('camera')}>Camera</button>{supportsPreChecks(vehicle.id) && <button type="button" aria-pressed={tab === 'pre-checks'} onClick={() => setTab('pre-checks')}>Pre-checks</button>}</div>}
      <div className={`telemetry-body${expanded ? ' telemetry-expanded-body' : ''}`}>
        {(!expanded || tab === 'navigation') && <div className="telemetry-content" tabIndex={0} aria-label="Navigation telemetry values">
          <div className="telemetry-mission-status"><span>Mission</span><strong aria-label="Vehicle mission status">{missionStatusName(missionStatus)}</strong></div>
          {pauseStatus && <div className="telemetry-mission-status"><span>Motor control</span><strong aria-label="Vehicle pause status">{pauseStatus === 'paused' ? 'Paused' : pauseStatus === 'unpaused' ? 'Unpaused' : 'Unknown'}</strong></div>}
          {!expanded && cameraOpen && <VehicleCameraView />}
          {navigation ? <NavigationTelemetry navigation={navigation} lastReceivedAtMs={vehicle.lastReceivedAtMs} references={vehicle.references} innerLoopStatus={vehicle.innerLoopStatus} now={now} /> : <p className="vehicle-empty">Waiting for navigation data.</p>}
        </div>}
        {expanded && tab === 'inner-loops' && <InnerLoopPanel vehicleId={vehicle.id} vehicleName={vehicle.name} />}
        {expanded && tab === 'path-following' && <PathFollowingPanel vehicleId={vehicle.id} vehicleName={vehicle.name} />}
        {expanded && tab === 'camera' && <VehicleCameraView expanded />}
        {expanded && tab === 'pre-checks' && <PreChecksPanel vehicleId={vehicle.id} link={preCheckLink} connected={canStop} live={telemetryLive} now={now}
          pauseStatus={pauseStatus} headingDeg={telemetryLive && navigation && Number.isFinite(navigation.attitude.yaw) ? navigation.attitude.yaw : null} innerLoopStatus={vehicle.innerLoopStatus} knownMissionStatus={missionStatus} wasPausedHere={wasPausedHere} onUnpause={() => setUnpauseOpen(true)} />}
      </div>
      {unpauseOpen && pauseStatus && <UnpauseDialog vehicleName={vehicle.name} pauseStatus={pauseStatus} missionStatus={missionStatus} connected={canStop}
        onClose={() => setUnpauseOpen(false)} onPause={pause} onUnpause={onUnpause} />}
      <WindowResizeHandles key={expanded ? 'expanded' : 'compact'} targetRef={windowRef} label={expanded ? 'expanded vehicle telemetry' : 'vehicle telemetry'}
        minWidth={expanded ? 640 : 370} minHeight={expanded ? 300 : 180}
        labels={expanded ? { se: 'Resize expanded vehicle telemetry' } : { s: 'Resize vehicle telemetry height' }}
        onResize={local => {
          const rect = windowRectFromLocal(windowRef.current!, local);
          if (expanded) setExpandedLayout(rect);
          else { setPosition({ x: rect.x, y: rect.y }); setWidth(rect.width); setHeight(rect.height); }
        }} />
    </section>
  );
}
