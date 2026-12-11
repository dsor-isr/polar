import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { fitWindow, placeWindow, tileTelemetryWindows } from './windowLayout';
import type { WindowPlacement, WindowSize } from './windowLayout';
import type { WindowRect } from './windowResize';

type Options = {
  kind: 'compact' | 'expanded' | 'planner' | 'logbook'; position: { x: number; y: number } | null;
  size?: WindowSize; minimum: WindowSize; placement: WindowPlacement; onLayout: (rect: WindowRect) => void;
};
type Entry = { element: HTMLElement; options: RefObject<Options>; pending: WindowRect | null };
type Workspace = { area: WindowRect; register: (element: HTMLElement, options: RefObject<Options>) => () => void };
const Context = createContext<Workspace | null>(null);
const sameRect = (a: WindowRect, b: WindowRect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;

export function WindowWorkspace({ sidebarOpen, arrangeVersion, children }: { sidebarOpen: boolean; arrangeVersion: number; children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const entries = useRef(new Map<HTMLElement, Entry>());
  const frame = useRef<number | null>(null);
  const [area, setArea] = useState<WindowRect>({ x: 32, y: 0, width: 0, height: 0 });
  const measure = (): WindowRect => ({ x: root.current!.offsetLeft, y: root.current!.offsetTop, width: root.current!.clientWidth, height: root.current!.clientHeight });
  const currentRect = (entry: Entry): WindowRect => entry.pending ?? {
    x: entry.options.current.position?.x ?? entry.element.offsetLeft + root.current!.offsetLeft,
    y: entry.options.current.position?.y ?? entry.element.offsetTop,
    width: entry.options.current.size?.width ?? entry.element.offsetWidth,
    height: entry.options.current.size?.height ?? entry.element.offsetHeight,
  };
  const apply = (entry: Entry, rect: WindowRect) => {
    entry.pending = rect; entry.options.current.onLayout(rect);
    if (frame.current === null) frame.current = requestAnimationFrame(() => { frame.current = null; for (const item of entries.current.values()) item.pending = null; });
  };
  const fallback = (entry: Entry, bounds: WindowRect, index: number) => {
    const rect = currentRect(entry), offset = Math.min(index, 8) * 28;
    return fitWindow({ ...rect, x: entry.options.current.placement === 'right' ? bounds.x + bounds.width - rect.width - 12 - offset : bounds.x + 12 + offset, y: bounds.y + 12 + offset }, bounds, entry.options.current.minimum);
  };
  const register = useCallback((element: HTMLElement, options: RefObject<Options>) => {
    const entry: Entry = { element, options, pending: null };
    const occupied = [...entries.current.values()].map(currentRect);
    entries.current.set(element, entry);
    const bounds = measure();
    const rect = placeWindow(currentRect(entry), bounds, occupied, options.current.minimum, options.current.placement, options.current.position)
      ?? fallback(entry, bounds, entries.current.size - 1);
    apply(entry, rect);
    // Fixed-size planners grow/shrink with their content. Only their position
    // is fitted here; owned window sizes are never echoed from an older frame.
    const observer = new ResizeObserver(() => {
      if (options.current.size) return;
      const current = currentRect(entry), next = fitWindow(current, measure(), options.current.minimum, 0);
      if (current.x !== next.x || current.y !== next.y) apply(entry, next);
    });
    observer.observe(element);
    return () => { observer.disconnect(); entries.current.delete(element); };
  }, []);
  const fitArea = () => {
    const bounds = measure();
    setArea(previous => sameRect(previous, bounds) ? previous : bounds);
    const displaced: Entry[] = [], occupied: WindowRect[] = [];
    for (const entry of entries.current.values()) {
      const rect = currentRect(entry), fitted = fitWindow(rect, bounds, entry.options.current.minimum, 0);
      if (sameRect(rect, fitted)) occupied.push(rect); else displaced.push(entry);
    }
    for (const entry of displaced) {
      const rect = currentRect(entry), options = entry.options.current;
      const next = placeWindow(rect, bounds, occupied, options.minimum, options.placement, rect) ?? fitWindow(rect, bounds, options.minimum);
      apply(entry, next); occupied.push(next);
    }
  };
  useLayoutEffect(() => { fitArea(); }, [sidebarOpen]);
  useEffect(() => {
    const observer = new ResizeObserver(fitArea); observer.observe(root.current!);
    return () => { observer.disconnect(); if (frame.current !== null) cancelAnimationFrame(frame.current); };
  }, []);
  useLayoutEffect(() => {
    if (!arrangeVersion) return;
    const bounds = measure();
    const ordered = [...entries.current.values()].sort((a,b) => {
      const priority = { planner: 0, logbook: 1, expanded: 2, compact: 3 };
      return priority[a.options.current.kind] - priority[b.options.current.kind];
    });
    const fixed = ordered.filter(entry => entry.options.current.kind !== 'compact');
    const compact = ordered.filter(entry => entry.options.current.kind === 'compact').sort((a,b) => {
      const left = currentRect(a), right = currentRect(b);
      return right.x - left.x || left.y - right.y;
    });
    const occupied: WindowRect[] = [];
    for (const entry of fixed) {
      const options = entry.options.current;
      const rect = placeWindow(currentRect(entry), bounds, occupied, options.minimum, options.placement) ?? fallback(entry, bounds, occupied.length);
      apply(entry, rect); occupied.push(rect);
    }
    const tiles = tileTelemetryWindows(compact.length, bounds, occupied);
    if (tiles) { compact.forEach((entry,index) => apply(entry, tiles[index])); return; }
    // Irregular gaps may not hold one rectangular dock. Use separate free
    // regions before falling back to overlapping windows on crowded screens.
    let best: { entry: Entry; rect: WindowRect }[] = [];
    for (const compactHeight of [340, 300, 260, 220, 180]) {
      const spaces = [...occupied], placements: typeof best = [];
      let allFit = true;
      for (const entry of compact) {
        const options = entry.options.current;
        const next = placeWindow({ width: 370, height: compactHeight }, bounds, spaces, options.minimum, 'right');
        const rect = next ?? fallback(entry, bounds, placements.length);
        if (!next) allFit = false;
        placements.push({ entry, rect }); spaces.push(rect);
      }
      best = placements;
      if (allFit) break;
    }
    for (const { entry, rect } of best) apply(entry, rect);
  }, [arrangeVersion]);
  const value = useMemo(() => ({ area, register }), [area, register]);
  return <Context.Provider value={value}><div ref={root} className="window-workspace" data-sidebar-open={sidebarOpen} aria-label="Window workspace">{children}</div></Context.Provider>;
}

export function useWorkspaceWindow(target: RefObject<HTMLElement | null>, active: boolean, options: Options) {
  const workspace = useContext(Context);
  const latest = useRef(options); latest.current = options;
  const ready = !!workspace && workspace.area.width > 0 && workspace.area.height > 0;
  useLayoutEffect(() => {
    if (!active || !ready || !workspace || !target.current) return;
    return workspace.register(target.current, latest);
  }, [workspace?.register, ready, target, active, options.kind]);
  return workspace?.area ?? { x: 0, y: 0, width: 0, height: 0 };
}

// Window state and saved layouts use coordinates in the full map workspace;
// DOM dragging/resizing uses coordinates within its reserved window area.
export function windowPosition(element: HTMLElement, x: number, y: number) {
  const parent = element.parentElement!;
  return { x: parent.offsetLeft + Math.max(0, Math.min(x - parent.offsetLeft, parent.clientWidth - element.offsetWidth)),
    y: parent.offsetTop + Math.max(0, Math.min(y - parent.offsetTop, parent.clientHeight - element.offsetHeight)) };
}

export function windowRectFromLocal(element: HTMLElement, rect: WindowRect): WindowRect {
  return { ...rect, x: rect.x + element.parentElement!.offsetLeft, y: rect.y + element.parentElement!.offsetTop };
}
