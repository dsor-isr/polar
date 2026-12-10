import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { resizeWindow } from './windowResize';
import type { ResizeEdge, WindowRect } from './windowResize';

const edges: { edge: ResizeEdge; name: string }[] = [
  { edge: 'n', name: 'top edge' }, { edge: 'ne', name: 'top right corner' },
  { edge: 'e', name: 'right edge' }, { edge: 'se', name: 'bottom right corner' },
  { edge: 's', name: 'bottom edge' }, { edge: 'sw', name: 'bottom left corner' },
  { edge: 'w', name: 'left edge' }, { edge: 'nw', name: 'top left corner' },
];
type Props = {
  targetRef: RefObject<HTMLElement | null>; label: string; minWidth: number; minHeight: number; padding?: number;
  labels?: Partial<Record<ResizeEdge, string>>; onResize: (rect: WindowRect) => void;
};
export function WindowResizeHandles({ targetRef, label, minWidth, minHeight, padding = 0, labels, onResize }: Props) {
  const drag = useRef<{ pointerId: number; x: number; y: number; edge: ResizeEdge; rect: WindowRect; handle: HTMLButtonElement } | null>(null);
  const [resizing, setResizing] = useState(false);
  const callback = useRef(onResize); callback.current = onResize;
  const rect = (): WindowRect => {
    const element = targetRef.current!;
    return { x: element.offsetLeft, y: element.offsetTop, width: element.offsetWidth, height: element.offsetHeight };
  };
  const change = (start: WindowRect, edge: ResizeEdge, deltaX: number, deltaY: number) => {
    const parent = targetRef.current?.parentElement;
    if (parent) onResize(resizeWindow(start, edge, deltaX, deltaY, { width: parent.clientWidth, height: parent.clientHeight, minWidth, minHeight, padding }));
  };
  const finish = (cancel = false) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null; setResizing(false);
    if (cancel) callback.current(current.rect);
    if (current.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
  };
  useEffect(() => {
    const cancel = () => {
      const current = drag.current;
      if (!current) return;
      drag.current = null; setResizing(false); callback.current(current.rect);
      if (current.handle.hasPointerCapture(current.pointerId)) current.handle.releasePointerCapture(current.pointerId);
    };
    window.addEventListener('blur', cancel);
    return () => { window.removeEventListener('blur', cancel); drag.current = null; };
  }, []);
  return <span className="window-resize-handles" data-window-resizing={resizing ? 'true' : undefined}>
    {edges.map(({ edge, name }) => <button key={edge} type="button" className={`window-resize-handle window-resize-${edge}`} data-resize-edge={edge}
      aria-label={labels?.[edge] ?? `Resize ${label} ${name}`} title={`Resize ${name} · drag or use arrow keys`}
      onPointerDown={event => {
        if (event.button !== 0 || drag.current) return;
        event.preventDefault(); event.stopPropagation(); event.currentTarget.focus();
        drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, edge, rect: rect(), handle: event.currentTarget };
        event.currentTarget.setPointerCapture(event.pointerId); setResizing(true);
      }} onPointerMove={event => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        event.preventDefault(); event.stopPropagation();
        change(current.rect, current.edge, event.clientX - current.x, event.clientY - current.y);
      }} onPointerUp={event => { if (drag.current?.pointerId === event.pointerId) finish(); }}
      onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)} onKeyDown={event => {
        if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopPropagation(); finish(true); return; }
        if (!event.key.startsWith('Arrow')) return;
        event.preventDefault(); event.stopPropagation();
        const step = event.shiftKey ? 1 : 20;
        change(rect(), edge, event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0, event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0);
      }}>{edge === 'se' ? '◢' : null}</button>)}
  </span>;
}
