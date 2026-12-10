import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, RefObject } from 'react';

type Position = { x: number; y: number };
const storageKey = 'polar-cpf-panel-position.v1';
function readPosition(): Position | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
    if (value && typeof value === 'object' && 'x' in value && 'y' in value && typeof value.x === 'number' && typeof value.y === 'number'
      && Number.isFinite(value.x) && Number.isFinite(value.y)) return { x: value.x, y: value.y };
  } catch { /* Optional display preference. */ }
  return null;
}

export function useCpfPanelDrag(panelRef: RefObject<HTMLElement | null>, active: boolean) {
  const [position, setPosition] = useState<Position | null>(readPosition);
  const [moving, setMoving] = useState(false);
  const drag = useRef<{ pointerId: number; element: HTMLElement; clientX: number; clientY: number; start: Position; original: Position | null } | null>(null);
  const clamp = useCallback((value: Position): Position => {
    const panel = panelRef.current, parent = panel?.parentElement;
    return panel && parent ? { x: Math.max(0, Math.min(value.x, parent.clientWidth - panel.offsetWidth)), y: Math.max(0, Math.min(value.y, parent.clientHeight - panel.offsetHeight)) } : value;
  }, [panelRef]);
  const currentPosition = (): Position => {
    const panel = panelRef.current!, parent = panel.parentElement!;
    const box = panel.getBoundingClientRect(), container = parent.getBoundingClientRect();
    return { x: box.left - container.left, y: box.top - container.top };
  };
  const finish = useCallback((cancel: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (cancel) setPosition(current.original);
    setMoving(false);
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
  }, []);
  useEffect(() => {
    if (!active) return;
    const panel = panelRef.current, parent = panel?.parentElement;
    if (!panel || !parent) return;
    const resize = () => setPosition(previous => {
      if (!previous) return previous;
      const next = clamp(previous);
      return next.x === previous.x && next.y === previous.y ? previous : next;
    });
    resize();
    const observer = new ResizeObserver(resize); observer.observe(panel); observer.observe(parent);
    const blur = () => finish(true);
    window.addEventListener('blur', blur);
    return () => { observer.disconnect(); window.removeEventListener('blur', blur); finish(true); };
  }, [active, panelRef, clamp, finish]);
  useEffect(() => {
    try { if (position) localStorage.setItem(storageKey, JSON.stringify(position)); else localStorage.removeItem(storageKey); } catch { /* Movement still works without persistence. */ }
  }, [position]);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || drag.current || (event.target instanceof Element && event.target.closest('button:not(.cpf-panel-drag)'))) return;
    event.preventDefault(); event.stopPropagation();
    event.currentTarget.querySelector<HTMLButtonElement>('.cpf-panel-drag')?.focus();
    const start = currentPosition();
    drag.current = { pointerId: event.pointerId, element: event.currentTarget, clientX: event.clientX, clientY: event.clientY, start, original: position };
    event.currentTarget.setPointerCapture(event.pointerId);
    setPosition(start); setMoving(true);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId) return;
    event.preventDefault(); event.stopPropagation();
    setPosition(clamp({ x: current.start.x + event.clientX - current.clientX, y: current.start.y + event.clientY - current.clientY }));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'Escape' && drag.current) { event.preventDefault(); event.stopPropagation(); finish(true); }
    else if (event.key.startsWith('Arrow')) {
      event.preventDefault(); event.stopPropagation();
      const previous = currentPosition(), step = event.shiftKey ? 1 : 10;
      setPosition(clamp({ x: previous.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), y: previous.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0) }));
    }
  };
  return { moving, style: position ? { left: position.x, top: position.y, bottom: 'auto' as const } : undefined,
    headerProps: { onPointerDown, onPointerMove, onPointerUp: () => finish(false), onPointerCancel: () => finish(true), onLostPointerCapture: () => finish(true) }, onKeyDown };
}
