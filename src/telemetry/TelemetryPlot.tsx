import { useMemo, useState } from 'react';
import type { PlotDefinition, PlotHistory } from './plotTypes';
import { plotPath, plotRange } from './plotGeometry';

type Props = { history: PlotHistory; definition: PlotDefinition; endMs: number; seconds: number; timeOriginMs?: number; onExpand?: () => void; onTune?: () => void; canTune?: boolean };
export function TelemetryPlot({ history, definition, endMs, seconds, timeOriginMs, onExpand, onTune, canTune = false }: Props) {
  const [stateLabel, referenceLabel] = definition.labels ?? ['State', 'Ref'];
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const rightMs = endMs;
  const leftMs = timeOriginMs ?? rightMs - seconds * 1000;
  const range = useMemo(() => plotRange(history.samples, leftMs, rightMs), [history.samples, leftMs, rightMs]);
  const paths = useMemo(() => ({
    state: plotPath(history.samples, 'state', leftMs, rightMs, range.min, range.max),
    reference: plotPath(history.samples, 'reference', leftMs, rightMs, range.min, range.max),
  }), [history.samples, leftMs, rightMs, range]);
  const latest = history.samples.at(-1);
  const current = latest && endMs - latest.receivedAtMs < 1500 ? latest : null;
  const nearest = hoverMs === null ? null : history.samples.reduce<typeof latest>((best, sample) => sample.receivedAtMs >= leftMs && sample.receivedAtMs <= rightMs
    && (!best || Math.abs(sample.receivedAtMs - hoverMs) < Math.abs(best.receivedAtMs - hoverMs)) ? sample : best, undefined);
  const display = (value: number | null | undefined) => {
    if (value === null || value === undefined) return '—';
    const digits = definition.angular ? 1 : 2;
    const rounded = value.toFixed(digits);
    return Number(rounded) === 0 ? (0).toFixed(digits) : rounded;
  };
  const hasData = !!(paths.state || paths.reference);
  return <section className="loop-plot" aria-label={`${definition.title} plot`}>
    <div className="loop-plot-heading"><div><h4>{definition.title}</h4><span className="loop-unit">{definition.unit}</span></div><div className="loop-plot-actions">
      {onTune && <button type="button" disabled={!canTune} onClick={onTune} title={canTune ? 'Read and edit PID gains' : 'GCS ROS connection unavailable'} aria-label={`Tune ${definition.title}`}>Tune</button>}
      {onExpand && <button type="button" onClick={onExpand} title="Expand plot" aria-label={`Expand ${definition.title} plot`}>⛶</button>}
    </div></div>
    <div className="loop-plot-values"><span>{display(current?.state)}</span>{referenceLabel && <span className="telemetry-reference">{display(current?.reference)}</span>}<small>{stateLabel}{referenceLabel && ` / ${referenceLabel}`}</small></div>
    <div className="loop-plot-canvas">
      <svg viewBox="0 0 640 205" role="img" aria-label={`${definition.title} ${stateLabel}${referenceLabel ? ` and ${referenceLabel}` : ''} over ${seconds} seconds`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const fraction = Math.max(0, Math.min(1, (event.clientX - box.left - box.width * 56 / 640) / (box.width * 564 / 640)));
          setHoverMs(leftMs + fraction * (rightMs - leftMs));
        }} onPointerLeave={() => setHoverMs(null)}>
        {[0, 1, 2, 3].map((tick) => <g key={tick}><path className="telemetry-chart-gridlines" d={`M56 ${24 + tick * 50}H620`} /><text className="telemetry-chart-ticks" x="47" y={28 + tick * 50} textAnchor="end">{(range.max - tick / 3 * (range.max - range.min)).toFixed(2)}</text></g>)}
        {[0, 1, 2, 3, 4].map((tick) => <g key={tick}><path className="telemetry-chart-gridlines" d={`M${56 + tick * 141} 24V174`} /><text className="telemetry-chart-ticks" x={56 + tick * 141} y="196" textAnchor="middle">{timeOriginMs !== undefined ? `${(seconds * tick / 4).toFixed(seconds < 10 ? 1 : 0)} s` : tick === 4 ? 'Now' : `−${(seconds * (1 - tick / 4)).toFixed(0)} s`}</text></g>)}
        <path className="telemetry-chart-reference" d={paths.reference} />
        <path className="telemetry-chart-state" d={paths.state} />
        {nearest && <path className="loop-crosshair" d={`M${56 + (nearest.receivedAtMs - leftMs) / (rightMs - leftMs) * 564} 24V174`} />}
      </svg>
      {!hasData && <p className="loop-plot-empty">{history.samples.length ? 'No samples in this interval' : 'Waiting for telemetry data'}</p>}
    </div>
    {nearest && <div className="loop-hover-readout">{timeOriginMs !== undefined ? ((nearest.receivedAtMs - timeOriginMs) / 1000).toFixed(2) : `−${((endMs - nearest.receivedAtMs) / 1000).toFixed(2)}`} s <span>{display(nearest.state)}</span>{referenceLabel && <span className="telemetry-reference">{display(nearest.reference)}</span>} {definition.unit}</div>}
  </section>;
}
