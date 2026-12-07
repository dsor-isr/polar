import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { NavigationTelemetry } from './NavigationTelemetry';
import { InnerLoopPanel } from '../telemetry/InnerLoopPanel';
import type { Vehicle } from './vehicles';

type Props = {
  vehicle: Vehicle;
  onClose: () => void;
  status: string;
  now: number;
  pinned: boolean;
  initialOffset: number;
  zIndex: number;
  escapeEnabled: boolean;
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

function VehicleCameraView({ expanded = false }: { expanded?: boolean }) {
  return <section className={`telemetry-camera${expanded ? ' telemetry-camera-expanded' : ''}`} aria-label={expanded ? 'Vehicle camera' : 'Vehicle camera preview'}>
    <div className="telemetry-camera-screen"><svg width={expanded ? 48 : 30} height={expanded ? 48 : 30} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><circle cx="12" cy="12" r="4" /></svg><span>{expanded ? 'Camera view' : 'Camera preview'}</span><small>{expanded ? 'Camera streaming is not connected yet.' : 'Camera availability is not connected yet.'}</small></div>
  </section>;
}

export function VehicleTelemetry({ vehicle, onClose, status, now, pinned, initialOffset, zIndex, escapeEnabled, onFocus, onTogglePin, onOpenSettings, onStop, canStop, onDive, surfaceAction, diveDisabledReason }: Props) {
  const navigation = vehicle.navigation;
  const windowRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ pointerId: number; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const resizeRef = useRef<{ pointerId: number; clientY: number; height: number } | null>(null);
  const expandedResizeRef = useRef<{ pointerId: number; clientX: number; clientY: number; width: number; height: number } | null>(null);
  const layoutKey = `polar.telemetry-window.v2:${encodeURIComponent(vehicle.id)}`;
  const [offset] = useState(initialOffset);
  const [savedLayout] = useState(() => readLayout(layoutKey, offset));
  const [position, setPosition] = useState(savedLayout.position);
  const [height, setHeight] = useState(savedLayout.height);
  const [expanded, setExpanded] = useState(false);
  const [expandedLayout, setExpandedLayout] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [tab, setTab] = useState<'inner-loops' | 'navigation' | 'camera'>('inner-loops');
  const [cameraOpen, setCameraOpen] = useState(false);
  const [previewNotice, setPreviewNotice] = useState<string | null>(null);
  const telemetryLive = status === 'Live';
  const connectionLabel = `Vehicle telemetry · ${status}`;

  useEffect(() => {
    if (!escapeEnabled) return;
    const dismiss = (event: globalThis.KeyboardEvent) => {
      // Dialogs handle their own Escape first. A held key must not also close
      // the compact window immediately after collapsing the expanded view.
      if (event.key !== 'Escape' || event.repeat || document.querySelector('dialog[open]')) return;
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
      localStorage.setItem(layoutKey, JSON.stringify({ ...position, height }));
    } catch {
      // Dragging and resizing still work when preferences cannot be saved.
    }
  }, [position, height, layoutKey]);

  useLayoutEffect(() => {
    const element = windowRef.current!;
    // Keep the window reachable after resizing the browser or toggling the list.
    const fitWindow = () => {
      if (expanded) {
        const parent = element.parentElement!;
        setExpandedLayout((current) => {
          const margin = parent.clientWidth < 380 ? 0 : 16;
          const width = Math.min(current?.width ?? 1160, parent.clientWidth - margin * 2);
          const height = Math.min(current?.height ?? 740, parent.clientHeight - 32);
          const x = Math.max(0, Math.min(current?.x ?? margin, parent.clientWidth - width));
          const y = Math.max(0, Math.min(current?.y ?? 16, parent.clientHeight - height));
          return current?.x === x && current.y === y && current.width === width && current.height === height ? current : { x, y, width, height };
        });
        return;
      }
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
    moveTo(drag.x + event.clientX - drag.clientX, drag.y + event.clientY - drag.clientY);
  };

  const moveTo = (x: number, y: number) => {
    const next = boundedPosition(windowRef.current!, x, y);
    if (expanded) setExpandedLayout((current) => current ? { ...current, ...next } : current);
    else setPosition(next);
  };

  const moveWithKeyboard = (event: KeyboardEvent<HTMLButtonElement>) => {
    const offsets: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    const element = windowRef.current!;
    moveTo(element.offsetLeft + offset[0], element.offsetTop + offset[1]);
  };

  const changeExpandedSize = (requestedWidth: number, requestedHeight: number) => {
    const element = windowRef.current!;
    const parent = element.parentElement!;
    setExpandedLayout((current) => current ? { ...current,
      width: Math.min(Math.max(Math.min(640, parent.clientWidth), requestedWidth), parent.clientWidth - element.offsetLeft),
      height: Math.min(Math.max(Math.min(300, parent.clientHeight), requestedHeight), parent.clientHeight - element.offsetTop),
    } : current);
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
    <section ref={windowRef} className={`vehicle-telemetry${expanded ? ' is-expanded' : ''}`} aria-label={`Telemetry for ${vehicle.name}`} onPointerDownCapture={onFocus} onFocusCapture={onFocus} style={expanded ? { left: expandedLayout?.x ?? 16, top: expandedLayout?.y ?? 16, width: expandedLayout?.width, height: expandedLayout?.height ?? 'calc(100% - 32px)', zIndex } : { left: position?.x, top: position?.y, height, zIndex }}>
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
        <button type="button" className="telemetry-pause" aria-label="Pause vehicle" title="Pause vehicle · UI preview" onClick={() => setPreviewNotice('Pause · design preview only. No command sent.')}>
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M9 8v8m6-8v8" strokeWidth="2.5" /></svg>
          {expanded && <span>Pause</span>}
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
      {previewNotice && <div className="telemetry-preview-notice" role="status"><span>{previewNotice}</span><button type="button" aria-label="Dismiss control preview" onClick={() => setPreviewNotice(null)}>×</button></div>}
      {expanded && <div className="telemetry-tabs" role="group" aria-label="Telemetry views"><button type="button" aria-pressed={tab === 'inner-loops'} onClick={() => setTab('inner-loops')}>Inner loops</button><button type="button" aria-pressed={tab === 'navigation'} onClick={() => setTab('navigation')}>Navigation</button><button type="button" aria-pressed={tab === 'camera'} onClick={() => setTab('camera')}>Camera</button></div>}
      <div className={`telemetry-body${expanded ? ' telemetry-expanded-body' : ''}`}>
        {(!expanded || tab === 'navigation') && <div className="telemetry-content" tabIndex={0} aria-label="Navigation telemetry values">
          {!expanded && cameraOpen && <VehicleCameraView />}
          {navigation ? <NavigationTelemetry navigation={navigation} lastReceivedAtMs={vehicle.lastReceivedAtMs} references={vehicle.references} innerLoopStatus={vehicle.innerLoopStatus} now={now} /> : <p className="vehicle-empty">Waiting for navigation data.</p>}
        </div>}
        {expanded && tab === 'inner-loops' && <InnerLoopPanel vehicleId={vehicle.id} vehicleName={vehicle.name} />}
        {expanded && tab === 'camera' && <VehicleCameraView expanded />}
      </div>
      {!expanded && <button type="button" className="telemetry-resize-handle" aria-label="Resize vehicle telemetry height" title="Drag to resize height, or focus and use up/down arrows" onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={() => { resizeRef.current = null; }} onPointerCancel={() => { resizeRef.current = null; }} onLostPointerCapture={() => { resizeRef.current = null; }} onKeyDown={resizeWithKeyboard} />}
      {expanded && <button type="button" className="telemetry-corner-resize" aria-label="Resize expanded vehicle telemetry" title="Drag to resize, or focus and use arrow keys" onPointerDown={(event) => {
        if (event.button !== 0) return;
        const element = windowRef.current!;
        expandedResizeRef.current = { pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, width: element.offsetWidth, height: element.offsetHeight };
        event.currentTarget.setPointerCapture(event.pointerId); event.preventDefault();
      }} onPointerMove={(event) => {
        const resize = expandedResizeRef.current;
        if (resize?.pointerId === event.pointerId) changeExpandedSize(resize.width + event.clientX - resize.clientX, resize.height + event.clientY - resize.clientY);
      }} onPointerUp={() => { expandedResizeRef.current = null; }} onPointerCancel={() => { expandedResizeRef.current = null; }} onLostPointerCapture={() => { expandedResizeRef.current = null; }} onKeyDown={(event) => {
        const offsets: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
        const delta = offsets[event.key];
        if (!delta) return;
        event.preventDefault(); const element = windowRef.current!;
        changeExpandedSize(element.offsetWidth + delta[0], element.offsetHeight + delta[1]);
      }}>◢</button>}
    </section>
  );
}
