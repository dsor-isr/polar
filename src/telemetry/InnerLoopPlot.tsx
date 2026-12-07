import { useMemo, useState } from 'react';
import type { ChannelHistory } from '../../shared/telemetry';
import { loopChannels } from '../../shared/telemetry';
import { plotPath, plotRange } from './plotGeometry';

type Props = { history: ChannelHistory; endMs: number; seconds: number; onExpand?: () => void; onTune?: () => void; canTune?: boolean };
export function InnerLoopPlot({ history, endMs, seconds, onExpand, onTune, canTune = false }: Props) {
  const definition = loopChannels.find((channel) => channel.id === history.channel)!;
  const [hoverMs, setHoverMs] = useState<number | null>(null);
  const rightMs = endMs;
  const leftMs = rightMs - seconds * 1000;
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
      <button type="button" disabled={!onTune || !canTune} onClick={onTune} title={canTune ? 'Read and edit PID gains' : 'GCS ROS connection unavailable'} aria-label={`Tune ${definition.title}`}>Tune</button>
      {onExpand && <button type="button" onClick={onExpand} title="Expand plot" aria-label={`Expand ${definition.title} plot`}>⛶</button>}
    </div></div>
    <div className="loop-plot-values"><span>{display(current?.state)}</span><span className="telemetry-reference">{display(current?.reference)}</span><small>State / Ref</small></div>
    <div className="loop-plot-canvas">
      <svg viewBox="0 0 640 205" role="img" aria-label={`${definition.title} state and reference over ${seconds} seconds`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const fraction = Math.max(0, Math.min(1, (event.clientX - box.left - box.width * 56 / 640) / (box.width * 564 / 640)));
          setHoverMs(leftMs + fraction * (rightMs - leftMs));
        }} onPointerLeave={() => setHoverMs(null)}>
        {[0, 1, 2, 3].map((tick) => <g key={tick}><path className="telemetry-chart-gridlines" d={`M56 ${24 + tick * 50}H620`} /><text className="telemetry-chart-ticks" x="47" y={28 + tick * 50} textAnchor="end">{(range.max - tick / 3 * (range.max - range.min)).toFixed(2)}</text></g>)}
        {[0, 1, 2, 3, 4].map((tick) => <g key={tick}><path className="telemetry-chart-gridlines" d={`M${56 + tick * 141} 24V174`} /><text className="telemetry-chart-ticks" x={56 + tick * 141} y="196" textAnchor="middle">{tick === 4 ? 'Now' : `−${(seconds * (1 - tick / 4)).toFixed(0)} s`}</text></g>)}
        <path className="telemetry-chart-reference" d={paths.reference} />
        <path className="telemetry-chart-state" d={paths.state} />
        {nearest && <path className="loop-crosshair" d={`M${56 + (nearest.receivedAtMs - leftMs) / (rightMs - leftMs) * 564} 24V174`} />}
      </svg>
      {!hasData && <p className="loop-plot-empty">{history.samples.length ? 'No state or reference in this interval' : 'Waiting for state or reference data'}</p>}
    </div>
    {nearest && <div className="loop-hover-readout">−{((endMs - nearest.receivedAtMs) / 1000).toFixed(2)} s <span>{display(nearest.state)}</span><span className="telemetry-reference">{display(nearest.reference)}</span> {definition.unit}</div>}
  </section>;
}
