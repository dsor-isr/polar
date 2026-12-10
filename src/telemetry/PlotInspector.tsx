import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { PlotDefinition, PlotHistory } from './plotTypes';
import { plotPath, plotRange } from './plotGeometry';
import { boxZoom, panPlot, plotTick, zoomPlot } from './plotViewport';
import type { PlotPoint, PlotView } from './plotViewport';

type Props = { history: PlotHistory; definition: PlotDefinition; endMs: number; seconds: number; timeOriginMs?: number; onTune?: () => void; canTune?: boolean };
type Gesture = { pointerId: number; kind: 'zoom' | 'pan'; start: PlotPoint; view: PlotView; moved: boolean };

export function PlotInspector({ history, definition, endMs, seconds, timeOriginMs, onTune, canTune }: Props) {
  const [stateLabel, referenceLabel] = definition.labels ?? ['State', 'Ref'];
  const canvasRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const wheelTime = useRef<number | null>(null);
  const [size, setSize] = useState({ width: 800, height: 450 });
  const [viewport, setViewport] = useState<PlotView | null>(null);
  const [undo, setUndo] = useState<PlotView[]>([]);
  const [mode, setMode] = useState<'zoom' | 'pan'>('zoom');
  const [selection, setSelection] = useState<{ from: PlotPoint; to: PlotPoint } | null>(null);
  const [hover, setHover] = useState<PlotPoint | null>(null);
  const clipId = useId();
  const helpId = useId();
  const full = useMemo(() => ({ startMs: timeOriginMs ?? endMs - seconds * 1000, endMs, ...plotRange(history.samples, timeOriginMs ?? endMs - seconds * 1000, endMs) }), [history.samples, endMs, seconds, timeOriginMs]);
  const view = viewport ?? full;
  const frame = useMemo(() => ({ left: size.width < 500 ? 64 : 82, right: size.width - 22, top: 22, bottom: size.height - 42 }), [size]);
  const width = frame.right - frame.left, height = frame.bottom - frame.top;
  const remember = (previous: PlotView) => { wheelTime.current = null; setUndo((current) => [...current.slice(-49), previous]); };
  const reset = () => { wheelTime.current = null; setViewport(null); setUndo([]); setHover(null); setSelection(null); gesture.current = null; };
  const back = () => { const previous = undo.at(-1); if (previous) { wheelTime.current = null; setViewport(previous); setUndo((current) => current.slice(0, -1)); } };
  const point = (clientX: number, clientY: number): PlotPoint => {
    const box = svgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(1, (clientX - box.left - frame.left) / width)), y: Math.max(0, Math.min(1, (clientY - box.top - frame.top) / height)) };
  };
  useEffect(() => {
    const canvas = canvasRef.current!;
    const resize = () => { const bounds = canvas.getBoundingClientRect(); setSize({ width: Math.max(200, bounds.width), height: Math.max(160, bounds.height) }); };
    resize(); const observer = new ResizeObserver(resize); observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const svg = svgRef.current!;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      if (gesture.current) return;
      if (wheelTime.current === null || performance.now() - wheelTime.current > 250) remember(view);
      wheelTime.current = performance.now();
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1);
      setViewport(zoomPlot(view, point(event.clientX, event.clientY), Math.exp(Math.max(-1, Math.min(1, delta * .002))), full));
    };
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  });
  const paths = useMemo(() => ({ state: plotPath(history.samples, 'state', view.startMs, view.endMs, view.min, view.max, frame),
    reference: plotPath(history.samples, 'reference', view.startMs, view.endMs, view.min, view.max, frame) }), [history.samples, view, frame]);
  const hoverTime = hover ? view.startMs + hover.x * (view.endMs - view.startMs) : null;
  const nearest = hoverTime === null ? null : history.samples.reduce<typeof history.samples[number] | null>((best, sample) => sample.receivedAtMs >= view.startMs && sample.receivedAtMs <= view.endMs
    && (!best || Math.abs(sample.receivedAtMs - hoverTime) < Math.abs(best.receivedAtMs - hoverTime)) ? sample : best, null);
  const value = (input: number | null | undefined) => input === null || input === undefined ? '—' : Number(input.toPrecision(8)).toString();
  const latest = history.samples.at(-1);
  const spanSeconds = (view.endMs - view.startMs) / 1000;
  const relativeTime = (time: number) => {
    if (timeOriginMs !== undefined) return `${((time - timeOriginMs) / 1000).toFixed(spanSeconds < 2 ? 3 : spanSeconds < 20 ? 2 : 1)} s`;
    const ago = (endMs - time) / 1000;
    return Math.abs(ago) < .0005 ? 'Now' : `−${ago.toFixed(spanSeconds < 2 ? 3 : spanSeconds < 20 ? 2 : 1)} s`;
  };
  const finish = (event: PointerEvent<SVGSVGElement>) => {
    const active = gesture.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const end = point(event.clientX, event.clientY);
    if (active.kind === 'zoom' && Math.abs(end.x - active.start.x) * width >= 8 && Math.abs(end.y - active.start.y) * height >= 8) {
      const next = boxZoom(active.view, active.start, end);
      if (next !== active.view) { remember(active.view); setViewport(next); }
    }
    gesture.current = null; setSelection(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const fitData = () => {
    const samples = history.samples.filter((sample) => sample.state !== null || sample.reference !== null);
    if (!samples.length) return;
    const first = samples[0].receivedAtMs, last = samples[samples.length - 1].receivedAtMs;
    const padding = Math.max(100, (last - first) * .03);
    const startMs = Math.max(full.startMs, first - padding), finishMs = Math.min(full.endMs, last + padding);
    remember(view); setViewport({ startMs, endMs: Math.max(startMs + 1, finishMs), ...plotRange(samples, startMs, finishMs) });
  };
  return <section className="loop-inspector" aria-label={`${definition.title} plot inspector`}>
    <div className="loop-inspector-heading"><h3>{definition.title} <small>{definition.unit}</small></h3><div className="telemetry-chart-legend"><span><i />{stateLabel}</span>{referenceLabel && <span className="telemetry-reference"><i />{referenceLabel === 'Ref' ? 'Reference' : referenceLabel}</span>}</div>{onTune && <button type="button" disabled={!canTune} onClick={onTune} aria-label={`Tune ${definition.title}`}>Tune</button>}</div>
    <div className="loop-inspector-toolbar"><div role="group" aria-label="Plot interaction"><button type="button" aria-pressed={mode === 'zoom'} onClick={() => setMode('zoom')}>Box zoom</button><button type="button" aria-pressed={mode === 'pan'} onClick={() => setMode('pan')}>Pan</button></div>
      <button type="button" onClick={back} disabled={!undo.length}>Back</button><button type="button" onClick={fitData} disabled={!history.samples.length}>Fit data</button><button type="button" onClick={reset}>Reset view</button><span>{spanSeconds.toFixed(spanSeconds < 1 ? 3 : 2)} s window</span></div>
    <div ref={canvasRef} className="loop-inspector-canvas">
      <svg ref={svgRef} width="100%" height="100%" viewBox={`0 0 ${size.width} ${size.height}`} role="img" tabIndex={0} aria-label={`${definition.title} ${stateLabel}${referenceLabel ? ` and ${referenceLabel}` : ''} over ${Number(spanSeconds.toFixed(3))} seconds`} aria-describedby={helpId}
        className={mode === 'pan' ? 'is-panning' : ''} onContextMenu={(event) => event.preventDefault()} onDoubleClick={reset}
        onPointerDown={(event) => {
          if (gesture.current || event.button !== 0 && event.button !== 1) return;
          event.preventDefault(); event.currentTarget.focus(); event.currentTarget.setPointerCapture(event.pointerId);
          const start = point(event.clientX, event.clientY);
          const kind = mode === 'pan' || event.shiftKey || event.button === 1 ? 'pan' : 'zoom';
          gesture.current = { pointerId: event.pointerId, kind, start, view, moved: false };
          if (kind === 'zoom') setSelection({ from: start, to: start });
        }} onPointerMove={(event) => {
          const end = point(event.clientX, event.clientY); setHover(end);
          const active = gesture.current;
          if (!active || active.pointerId !== event.pointerId) return;
          if (active.kind === 'zoom') setSelection({ from: active.start, to: end });
          else {
            if (!active.moved) { remember(active.view); active.moved = true; }
            setViewport(panPlot(active.view, end.x - active.start.x, end.y - active.start.y, full));
          }
        }} onPointerUp={finish} onPointerCancel={() => { gesture.current = null; setSelection(null); }} onLostPointerCapture={() => { gesture.current = null; setSelection(null); }} onPointerLeave={() => { if (!gesture.current) setHover(null); }}
        onKeyDown={(event) => {
          if (event.key === 'Home') { event.preventDefault(); reset(); }
          else if (event.key === 'Backspace') { event.preventDefault(); back(); }
          else if (['+', '=', '-'].includes(event.key)) { event.preventDefault(); remember(view); setViewport(zoomPlot(view, { x: .5, y: .5 }, event.key === '-' ? 1.25 : .8, full)); }
          else if (event.key.startsWith('Arrow')) {
            event.preventDefault(); remember(view); setViewport(panPlot(view, event.key === 'ArrowLeft' ? .1 : event.key === 'ArrowRight' ? -.1 : 0, event.key === 'ArrowUp' ? .1 : event.key === 'ArrowDown' ? -.1 : 0, full));
          }
        }}>
        <defs><clipPath id={clipId}><rect x={frame.left} y={frame.top} width={width} height={height} /></clipPath></defs>
        <rect className="loop-inspector-plot-area" x={frame.left} y={frame.top} width={width} height={height} />
        {[0, 1, 2, 3, 4].map((tick) => <g key={tick}><path className="telemetry-chart-gridlines" d={`M${frame.left} ${frame.top + tick / 4 * height}H${frame.right}`} /><text className="loop-inspector-tick" x={frame.left - 10} y={frame.top + tick / 4 * height + 4} textAnchor="end">{plotTick(view.max - tick / 4 * (view.max - view.min), (view.max - view.min) / 4)}</text>
          <path className="telemetry-chart-gridlines" d={`M${frame.left + tick / 4 * width} ${frame.top}V${frame.bottom}`} /><text className="loop-inspector-tick" x={frame.left + tick / 4 * width} y={frame.bottom + 27} textAnchor={tick === 0 ? 'start' : tick === 4 ? 'end' : 'middle'}>{relativeTime(view.startMs + tick / 4 * (view.endMs - view.startMs))}</text></g>)}
        <g clipPath={`url(#${clipId})`}><path className="telemetry-chart-reference" d={paths.reference} /><path className="telemetry-chart-state" d={paths.state} />
          {hover && <path className="loop-crosshair" d={`M${frame.left + hover.x * width} ${frame.top}V${frame.bottom}M${frame.left} ${frame.top + hover.y * height}H${frame.right}`} />}
          {selection && <rect className="loop-zoom-selection" x={frame.left + Math.min(selection.from.x, selection.to.x) * width} y={frame.top + Math.min(selection.from.y, selection.to.y) * height} width={Math.abs(selection.from.x - selection.to.x) * width} height={Math.abs(selection.from.y - selection.to.y) * height} />}
        </g>
      </svg>
      {!paths.state && !paths.reference && <p className="loop-inspector-empty">No samples in this interval</p>}
    </div>
    <div className="loop-inspector-readout"><span>{nearest ? relativeTime(nearest.receivedAtMs) : 'At capture'}</span><span>{stateLabel} <strong>{value((nearest ?? latest)?.state)}</strong></span>{referenceLabel && <span className="telemetry-reference">{referenceLabel} <strong>{value((nearest ?? latest)?.reference)}</strong></span>}<span>{definition.unit}</span></div>
    <p id={helpId} className="loop-inspector-help">Drag a box to zoom · Shift+drag or middle mouse to pan · Wheel to zoom · Double-click to reset · Esc to close<span>Keyboard: + / − zoom, arrows pan, Home resets</span></p>
  </section>;
}
