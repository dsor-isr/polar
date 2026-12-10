import { useEffect, useRef, useState } from 'react';
import { loopChannels } from '../../shared/telemetry';
import type { LoopChannel, LoopStatus, TelemetrySnapshot } from '../../shared/telemetry';
import { useTelemetryHistory } from './useTelemetryHistory';
import { TelemetryPlot } from './TelemetryPlot';
import { PidTuningDialog } from './PidTuningDialog';
import { PlotInspector } from './PlotInspector';

function StatusPanel({ data, fresh, frozen }: { data: TelemetrySnapshot | null; fresh: boolean; frozen: boolean }) {
  const value: LoopStatus | null = fresh ? data?.status?.value ?? null : null;
  return <aside className="loop-status" aria-label="Inner-loop status">
    <div className="loop-section-heading"><h3>Controller status</h3><span className={value ? 'loop-status-live' : ''}>{value ? frozen ? 'Ⅱ Frozen' : '● Receiving' : '○ No current status'}</span></div>
    <dl className="loop-modes">{[
      ['Velocity', value?.velocity_mode], ['Attitude control', value?.attitude_mode],
      ...(value && value.attitude_mode !== value.attitude_reference_mode ? [['Fallback mode', value.attitude_reference_mode]] : []), ['Vertical', value?.vertical_mode],
    ].map(([label, mode]) => <div key={label}><dt>{label}</dt><dd>{mode || '—'}</dd></div>)}</dl>
    {value && value.attitude_mode !== value.attitude_reference_mode && <p className="loop-status-reason">Configured feedback when attitude control resumes.</p>}
    {value?.vertical_reason && <p className="loop-status-reason">{value.vertical_reason}</p>}
    <div className="loop-axis-heading"><span>Axis</span><span>Owner / reason</span></div>
    {['Fx', 'Fy', 'Fz', 'Tx', 'Ty', 'Tz'].map((axis, index) => <div className="loop-axis" key={axis}>
      <span className={value?.active[index] ? 'loop-axis-active' : ''} title={value ? value.active[index] ? 'Active' : 'Inactive' : 'Unknown'}>●</span><strong>{axis}</strong>
      <div><span>{value?.source[index] || '—'}</span><small>{value?.reason[index] || '—'}</small></div>
    </div>)}
    <div className="loop-rpm"><span>Direct RPM</span><strong className={value?.rpm_active ? 'loop-status-live' : ''}>{value ? value.rpm_active ? 'Active' : 'Inactive' : '—'}</strong></div>
    {value?.rpm_reason && <p className="loop-status-reason">{value.rpm_reason}</p>}
  </aside>;
}

function ExpandedPlot({ channel, data, seconds, vehicleName, onClose, onTune, canTune }: { channel: LoopChannel; data: TelemetrySnapshot; seconds: number; vehicleName: string; onClose: () => void; onTune: () => void; canTune: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [snapshot] = useState(data);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous instanceof HTMLElement) previous.focus(); };
  }, []);
  const history = snapshot.channels.find((entry) => entry.channel === channel)!;
  return <dialog ref={ref} className="loop-plot-dialog" aria-label="Expanded inner-loop plot" onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="loop-dialog-heading"><span>{vehicleName} <span>/ Inner loops · Frozen for inspection</span></span><button type="button" onClick={onClose} aria-label="Close expanded plot">×</button></div>
    <PlotInspector history={history} definition={loopChannels.find((entry) => entry.id === channel)!} endMs={snapshot.nowMs} seconds={Math.min(seconds, snapshot.config.retentionSeconds)} onTune={onTune} canTune={canTune} />
  </dialog>;
}

export function InnerLoopPanel({ vehicleId, vehicleName }: { vehicleId: string; vehicleName: string }) {
  const timeWindowKey = `polar-inner-loop-time-window.v1:${vehicleId}`;
  const [seconds, setSeconds] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(timeWindowKey));
      if (Number.isInteger(saved) && saved >= 15 && saved <= 3600) return saved;
    } catch { /* Optional display preferences may be unavailable. */ }
    return 60;
  });
  useEffect(() => {
    try { localStorage.setItem(timeWindowKey, String(seconds)); } catch { /* The selected window still works for this session. */ }
  }, [timeWindowKey, seconds]);
  const [frozen, setFrozen] = useState(false);
  const visibilityKey = `polar-inner-loop-visibility.v1:${vehicleId}`;
  const [visible, setVisible] = useState<LoopChannel[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(visibilityKey) ?? 'null');
      if (Array.isArray(saved) && saved.every((value) => loopChannels.some((channel) => channel.id === value))) return saved;
    } catch { /* Optional display preferences may be unavailable. */ }
    return loopChannels.map(({ id }) => id);
  });
  useEffect(() => {
    try { localStorage.setItem(visibilityKey, JSON.stringify(visible)); } catch { /* Visibility still works for this session. */ }
  }, [visibilityKey, visible]);
  const [expanded, setExpanded] = useState<LoopChannel | null>(null);
  const [tuning, setTuning] = useState<LoopChannel | null>(null);
  const { data, error } = useTelemetryHistory(vehicleId, seconds, frozen);
  const retention = data?.config.retentionSeconds ?? 300;
  const range = Math.min(seconds, retention);
  const fresh = !!data && !error && data.connection === 'connected' && !!data.status && data.nowMs - data.status.receivedAtMs < 5000;
  const canTune = !!data && !error && data.connection === 'connected';
  return <section className="inner-loop-panel" aria-label="Inner-loop telemetry">
    <div className="loop-toolbar">
      <div className="loop-collector"><i className={data && !error && data.connection === 'connected' ? 'is-receiving' : ''} />GCS history <span>{error ? 'Unavailable' : data?.connection ?? 'Connecting'} · {retention} s retained{frozen ? ' · Frozen' : ''}</span></div>
      <div className="loop-view-controls"><label>Window <select aria-label="Plot time window" value={range} disabled={frozen} onChange={(event) => setSeconds(Number(event.target.value))}>{[...new Set([15, 30, 60, 120, 300, 600, 1800, 3600, retention, range])].filter((value) => value <= retention).sort((a, b) => a - b).map((value) => <option key={value} value={value}>{value} s</option>)}</select></label>
        <button type="button" className={!frozen ? 'is-live' : ''} aria-pressed={!frozen} onClick={() => setFrozen(!frozen)} disabled={!data}>{frozen ? '▶ Live' : 'Ⅱ Freeze'}</button>
      </div>
    </div>
    {error && <p className="loop-notice" role="alert">{error}</p>}
    {data?.limited && <p className="loop-notice">The host memory limit trimmed some older samples.</p>}
    <div className="loop-workspace">
      <div className="loop-sidebar"><StatusPanel data={data} fresh={fresh} frozen={frozen} />
        <fieldset className="loop-visibility"><legend>Show inner loops</legend>
          <div><button type="button" onClick={() => setVisible(loopChannels.map(({ id }) => id))}>All</button><button type="button" onClick={() => setVisible([])}>None</button></div>
          {loopChannels.map(({ id, title }) => <label key={id}><input type="checkbox" checked={visible.includes(id)} onChange={(event) => setVisible((current) => event.target.checked ? [...current, id] : current.filter((channel) => channel !== id))} />{title}</label>)}
        </fieldset>
      </div>
      <div className="loop-plots">
        <div className="loop-plots-heading"><div className="telemetry-chart-legend"><span><i />State</span><span className="telemetry-reference"><i />Reference</span></div></div>
        {visible.length === 0 && <p className="vehicle-empty">Choose an inner loop to show its plot.</p>}
        <div className="loop-plot-grid">{loopChannels.filter(({ id }) => visible.includes(id)).map((definition) => <TelemetryPlot key={definition.id} definition={definition} history={data?.channels.find((entry) => entry.channel === definition.id) ?? { samples: [] }} endMs={data?.nowMs ?? Date.now()} seconds={range} onExpand={data ? () => setExpanded(definition.id) : undefined} onTune={() => setTuning(definition.id)} canTune={canTune} />)}</div>
      </div>
    </div>
    {expanded && data && <ExpandedPlot channel={expanded} data={data} seconds={range} vehicleName={vehicleName} onClose={() => setExpanded(null)} onTune={() => setTuning(expanded)} canTune={canTune} />}
    {tuning && data && <PidTuningDialog vehicleId={vehicleId} vehicleName={vehicleName} channel={tuning} generation={data.generation} connected={canTune} onClose={() => setTuning(null)} />}
  </section>;
}
