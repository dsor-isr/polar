import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { NavigationTelemetry } from './NavigationTelemetry';
import { TelemetryChartPreview } from './TelemetryChartPreview';
import type { Vehicle } from './vehicles';

type Props = {
  vehicle: Vehicle;
  onClose: () => void;
  status: string;
  now: number;
  pinned: boolean;
  initialOffset: number;
  zIndex: number;
  onFocus: () => void;
  onTogglePin: () => void;
  onOpenSettings: () => void;
  onStop: () => void;
  canStop: boolean;
  onDive: () => void;
  surfaceAction: boolean;
  diveDisabledReason: string | null;
};

function readLayout(key: string, offset: number): { position: { x: number; y: number } | null; height: number } {
  const fallback = { position: null, height: 490 };
  try {
    const ownLayout = localStorage.getItem(key);
    // Carry forward the previous single-window preference for newly opened vehicles.
    const saved: unknown = JSON.parse(ownLayout ?? localStorage.getItem('polar.telemetry-window.v1') ?? 'null');
    if (!saved || typeof saved !== 'object'
      || !('x' in saved) || typeof saved.x !== 'number' || !Number.isFinite(saved.x) || saved.x < 0
      || !('y' in saved) || typeof saved.y !== 'number' || !Number.isFinite(saved.y) || saved.y < 0
      || !('height' in saved) || typeof saved.height !== 'number' || !Number.isFinite(saved.height) || saved.height < 180) return fallback;
    return { position: { x: Math.max(0, saved.x - (ownLayout ? 0 : offset)), y: saved.y + (ownLayout ? 0 : offset) }, height: saved.height };
  } catch {
    // Layout preferences are optional if browser storage is unavailable or invalid.
    return fallback;
  }
}

function boundedPosition(element: HTMLElement, x: number, y: number) {
  const parent = element.parentElement!;
  return {
    x: Math.max(0, Math.min(x, parent.clientWidth - element.offsetWidth)),
    y: Math.max(0, Math.min(y, parent.clientHeight - element.offsetHeight)),
  };
}

export function VehicleTelemetry({ vehicle, onClose, status, now, pinned, initialOffset, zIndex, onFocus, onTogglePin, onOpenSettings, onStop, canStop, onDive, surfaceAction, diveDisabledReason }: Props) {
  const navigation = vehicle.navigation;
  const windowRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ pointerId: number; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const resizeRef = useRef<{ pointerId: number; clientY: number; height: number } | null>(null);
  const layoutKey = `polar.telemetry-window.v2:${encodeURIComponent(vehicle.id)}`;
  const [offset] = useState(initialOffset);
  const [savedLayout] = useState(() => readLayout(layoutKey, offset));
  const [position, setPosition] = useState(savedLayout.position);
  const [height, setHeight] = useState(savedLayout.height);
  const [expanded, setExpanded] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const telemetryLive = status === 'Live';
  const connectionLabel = `Vehicle telemetry · ${status}`;

  useEffect(() => {
    if (!position) return;
    try {
      localStorage.setItem(layoutKey, JSON.stringify({ ...position, height }));
    } catch {
      // Dragging and resizing still work when preferences cannot be saved.
    }
  }, [position, height, layoutKey]);

  useLayoutEffect(() => {
    if (expanded) return;
    const element = windowRef.current!;
    // Keep the window reachable after resizing the browser or toggling the list.
    const fitWindow = () => {
      setPosition((current) => {
        const next = boundedPosition(element, current?.x ?? element.parentElement!.clientWidth - element.offsetWidth - 26 - offset, current?.y ?? 44 + offset);
        return current?.x === next.x && current?.y === next.y ? current : next;
      });
    };
    fitWindow();
    const observer = new ResizeObserver(fitWindow);
    observer.observe(element.parentElement!);
    observer.observe(element);
    return () => observer.disconnect();
  }, [expanded]);

  const startDrag = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    const element = windowRef.current!;
    dragRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, x: element.offsetLeft, y: element.offsetTop };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveDrag = (event: PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    setPosition(boundedPosition(windowRef.current!, drag.x + event.clientX - drag.clientX, drag.y + event.clientY - drag.clientY));
  };

  const moveWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const offsets: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const element = windowRef.current!;
    setPosition(boundedPosition(element, element.offsetLeft + offset[0], element.offsetTop + offset[1]));
  };

  const changeHeight = (requestedHeight: number) => {
    const element = windowRef.current!;
    const availableHeight = element.parentElement!.clientHeight - element.offsetTop;
    setHeight(Math.min(Math.max(180, requestedHeight), availableHeight));
  };

  const startResize = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    resizeRef.current = { pointerId: event.pointerId, clientY: event.clientY, height: windowRef.current!.offsetHeight };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const moveResize = (event: PointerEvent<HTMLButtonElement>) => {
    const resize = resizeRef.current;
    if (!resize || resize.pointerId !== event.pointerId) return;
    changeHeight(resize.height + event.clientY - resize.clientY);
  };

  const resizeWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    changeHeight(windowRef.current!.offsetHeight + (event.key === 'ArrowDown' ? 20 : -20));
  };

  return (
    <section ref={windowRef} className={`vehicle-telemetry${expanded ? ' is-expanded' : ''}`} aria-label={`Telemetry for ${vehicle.name}`} onPointerDownCapture={onFocus} onFocusCapture={onFocus} style={expanded ? { left: 16, top: 16, height: 'calc(100% - 32px)', zIndex } : { left: position?.x, top: position?.y, height, zIndex }}>
      <div className="telemetry-header">
        <button type="button" className="telemetry-drag-handle" aria-label="Move vehicle telemetry" disabled={expanded} title="Drag to move, or focus and use arrow keys" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; }} onKeyDown={moveWithKeyboard}>⠿</button>
        <span className={`telemetry-network${telemetryLive ? ' is-connected' : ' is-unavailable'}`} role="img" aria-label={connectionLabel} title={connectionLabel}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M3 8a14 14 0 0 1 18 0M6 12a9 9 0 0 1 12 0M9 16a4.5 4.5 0 0 1 6 0" /><circle cx="12" cy="20" r="1" fill="currentColor" stroke="none" /></svg>
        </span>
        <button type="button" className="telemetry-pin" aria-label="Pin vehicle telemetry" aria-pressed={pinned} title={pinned ? 'Unpin: dismiss on empty map click' : 'Pin: keep open on empty map click'} onClick={onTogglePin}>
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l-1 7 4 4v2H5v-2l4-4-1-7ZM12 16v6" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        </button>
        <span className="telemetry-toolbar-divider" />
        <button type="button" aria-label="Vehicle camera" aria-expanded={cameraOpen} title="Camera preview" onClick={() => setCameraOpen(!cameraOpen)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 6h4l2-3h4l2 3h4v14H4z" strokeLinejoin="round" /><circle cx="12" cy="13" r="4" /></svg>
        </button>
        <button type="button" className="telemetry-dive" aria-label={surfaceAction ? 'Surface vehicle' : 'Dive vehicle'} title={diveDisabledReason ?? (surfaceAction ? 'Surface: request zero depth; horizontal motion continues' : 'Dive to depth or altitude')} disabled={diveDisabledReason !== null} onClick={onDive}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 5c2-2 4 2 6 0s4 2 6 0 4 2 6 0" />{surfaceAction ? <path d="M12 21V10m-4 4 4-4 4 4" /> : <path d="M12 9v12m-4-4 4 4 4-4" />}</svg>
        </button>
        <button type="button" className="telemetry-pause" aria-label="Pause vehicle" title="Pause vehicle · UI preview" onClick={() => setPreviewNotice('Pause · design preview only. No command sent.')}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9 8v8m6-8v8" strokeWidth="2.5" /></svg>
        </button>
        <button type="button" className="telemetry-stop" aria-label="Stop vehicle" disabled={!canStop} title={canStop ? 'Stop vehicle: request idle' : 'ROS disconnected; idle request unavailable'} onClick={onStop}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="m8 3-5 5v8l5 5h8l5-5V8l-5-5z" fill="currentColor" fillOpacity=".15" /><rect x="8" y="8" width="8" height="8" rx="1" fill="currentColor" stroke="none" /></svg>
        </button>
        <button type="button" aria-label={`Vehicle settings for ${vehicle.name}`} title="Vehicle settings" onClick={onOpenSettings}>
          <span aria-hidden="true">⚙</span>
        </button>
        <button type="button" className="telemetry-expand" aria-label={expanded ? 'Collapse vehicle telemetry' : 'Expand vehicle telemetry'} aria-expanded={expanded} title={expanded ? 'Return to compact telemetry' : 'Expand telemetry and inner-loop charts'} onClick={() => setExpanded(!expanded)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{expanded ? <path d="M3 9h6V3m12 6h-6V3M3 15h6v6m12-6h-6v6" /> : <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" />}</svg>
        </button>
        <button type="button" className="telemetry-close" onClick={onClose} aria-label="Close vehicle telemetry" title="Close telemetry">×</button>
      </div>
      <div className="telemetry-identity">
        <h2><span className="vehicle-color" style={{ background: vehicle.color }} />{vehicle.name}</h2>
      </div>
      {previewNotice && <div className="telemetry-preview-notice" role="status"><span>{previewNotice}</span><button type="button" aria-label="Dismiss control preview" onClick={() => setPreviewNotice(null)}>×</button></div>}
      <div className={`telemetry-body${expanded ? ' telemetry-expanded-body' : ''}`}>
        <div className="telemetry-content" tabIndex={0} aria-label="Navigation telemetry values">
          {cameraOpen && <section className="telemetry-camera" aria-label="Vehicle camera preview">
            <div className="telemetry-camera-screen"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="4" /></svg><span>Camera preview</span><small>Camera availability is not connected yet.</small></div>
          </section>}
          {navigation ? <NavigationTelemetry navigation={navigation} lastReceivedAtMs={vehicle.lastReceivedAtMs} references={vehicle.references} innerLoopStatus={vehicle.innerLoopStatus} now={now} /> : <p className="vehicle-empty">Waiting for navigation data.</p>}
        </div>
        {expanded && <TelemetryChartPreview />}
      </div>
      {!expanded && <button type="button" className="telemetry-resize-handle" aria-label="Resize vehicle telemetry height" title="Drag to resize height, or focus and use up/down arrows" onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={() => { resizeRef.current = null; }} onPointerCancel={() => { resizeRef.current = null; }} onLostPointerCapture={() => { resizeRef.current = null; }} onKeyDown={resizeWithKeyboard} />}
    </section>
  );
}
