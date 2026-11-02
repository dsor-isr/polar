import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import { NavigationTelemetry } from './NavigationTelemetry';
import type { Vehicle } from './vehicles';

type Props = {
  vehicle: Vehicle;
  onClose: () => void;
  status: string;
  pinned: boolean;
  initialOffset: number;
  zIndex: number;
  onFocus: () => void;
  onTogglePin: () => void;
};

function readLayout(key: string, offset: number): { position: { x: number; y: number } | null; height: number } {
  const fallback = { position: null, height: 490 };
  try {
    const ownLayout = localStorage.getItem(key);
    // Carry forward the previous single-window preference for newly opened vehicles.
    const saved: unknown = JSON.parse(ownLayout ?? localStorage.getItem('apollo.telemetry-window.v1') ?? 'null');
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

export function VehicleTelemetry({ vehicle, onClose, status, pinned, initialOffset, zIndex, onFocus, onTogglePin }: Props) {
  const navigation = vehicle.navigation;
  const windowRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ pointerId: number; clientX: number; clientY: number; x: number; y: number } | null>(null);
  const resizeRef = useRef<{ pointerId: number; clientY: number; height: number } | null>(null);
  const layoutKey = `apollo.telemetry-window.v2:${encodeURIComponent(vehicle.id)}`;
  const [offset] = useState(initialOffset);
  const [savedLayout] = useState(() => readLayout(layoutKey, offset));
  const [position, setPosition] = useState(savedLayout.position);
  const [height, setHeight] = useState(savedLayout.height);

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
  }, []);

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
    <section ref={windowRef} className="vehicle-telemetry" aria-label={`Telemetry for ${vehicle.name}`} onPointerDownCapture={onFocus} onFocusCapture={onFocus} style={{ left: position?.x, top: position?.y, height, zIndex }}>
      <div className="telemetry-header">
        <button type="button" className="telemetry-drag-handle" aria-label="Move vehicle telemetry" title="Drag to move, or focus and use arrow keys" onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; }} onKeyDown={moveWithKeyboard}>⠿ <span className="eyebrow">VEHICLE TELEMETRY</span></button>
        <button type="button" className="telemetry-pin" aria-label="Pin vehicle telemetry" aria-pressed={pinned} title={pinned ? 'Unpin: dismiss on empty map click' : 'Pin: keep open on empty map click'} onClick={onTogglePin}>
          <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 3h8l-1 7 4 4v2H5v-2l4-4-1-7ZM12 16v6" fill={pinned ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" /></svg>
        </button>
        <button type="button" onClick={onClose} aria-label="Close vehicle telemetry">×</button>
      </div>
      <h2><span className="vehicle-color" style={{ background: vehicle.color }} />{vehicle.name}<span className="source-badge">ROS · {status}</span></h2>
      <div className="telemetry-content" tabIndex={0} aria-label="Navigation telemetry values">
        {navigation ? <NavigationTelemetry navigation={navigation} lastReceivedAtMs={vehicle.lastReceivedAtMs} /> : <p className="vehicle-empty">Waiting for navigation data.</p>}
      </div>
      <button type="button" className="telemetry-resize-handle" aria-label="Resize vehicle telemetry height" title="Drag to resize height, or focus and use up/down arrows" onPointerDown={startResize} onPointerMove={moveResize} onPointerUp={() => { resizeRef.current = null; }} onPointerCancel={() => { resizeRef.current = null; }} onLostPointerCapture={() => { resizeRef.current = null; }} onKeyDown={resizeWithKeyboard} />
    </section>
  );
}
