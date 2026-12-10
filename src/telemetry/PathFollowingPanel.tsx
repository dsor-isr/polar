import { useEffect, useMemo, useRef, useState } from 'react';
import type { PlotSample } from '../../shared/telemetry';
import { missionStatusName, pfMethods } from '../../shared/pathFollowing';
import type { PfMethod, PfSnapshot } from '../../shared/pathFollowing';
import { pfPlots } from './pathFollowingPlots';
import type { PfPlotId } from './pathFollowingPlots';
import { TelemetryPlot } from './TelemetryPlot';
import { PlotInspector } from './PlotInspector';
import { usePathFollowingHistory } from './usePathFollowingHistory';
import { PathFollowingControlDialog } from './PathFollowingControlDialog';
import type { PfControl } from './PathFollowingControlDialog';
import { sendPfCommand } from './pathFollowingClient';

function plotHistories(data: PfSnapshot | null): Record<PfPlotId, PlotSample[]> {
  const result: Record<PfPlotId, PlotSample[]> = { cross: [], along: [], heading: [], gamma: [] };
  for (const sample of data?.samples ?? []) {
    const base = { sequence: sample.sequence, receivedAtMs: sample.receivedAtMs, stampMs: null, startsSegment: sample.startsSegment };
    result.cross.push({ ...base, state: sample.cross_track_error, reference: 0 });
    result.along.push({ ...base, state: sample.along_track_error, reference: 0 });
    // PFDebug angles are radians; the displayed plots use degrees.
    result.heading.push({ ...base, state: sample.yaw === null ? null : sample.yaw * 180 / Math.PI, reference: sample.psi === null ? null : sample.psi * 180 / Math.PI });
    result.gamma.push({ ...base, state: sample.gamma, reference: null });
  }
  return result;
}
function ExpandedPfPlot({ id, data, vehicleName, onClose }: { id: PfPlotId; data: PfSnapshot; vehicleName: string; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [snapshot] = useState(data);
  const run = snapshot.run!;
  const endMs = Math.max(run.startedAtMs + 1000, run.endedAtMs ?? snapshot.nowMs);
  const histories = useMemo(() => plotHistories(snapshot), [snapshot]);
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  return <dialog ref={ref} className="loop-plot-dialog" aria-label="Expanded path-following plot" onCancel={(event) => { event.preventDefault(); onClose(); }} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="loop-dialog-heading"><span>{vehicleName} <span>/ Path following · Frozen for inspection · Time since {run.startObserved ? 'mission start' : 'first observation (start unknown)'}</span></span><button type="button" onClick={onClose} aria-label="Close expanded plot">×</button></div>
    <PlotInspector definition={pfPlots.find((plot) => plot.id === id)!} history={{ samples: histories[id] }} seconds={(endMs - run.startedAtMs) / 1000} endMs={endMs} timeOriginMs={run.startedAtMs} />
  </dialog>;
}

export function PathFollowingPanel({ vehicleId, vehicleName }: { vehicleId: string; vehicleName: string }) {
  const [frozen, setFrozen] = useState(false);
  const { data, error } = usePathFollowingHistory(vehicleId, frozen);
  const [draftMethod, setDraftMethod] = useState(pfMethods[0]);
  const [control, setControl] = useState<{ kind: PfControl; method: PfMethod } | null>(null);
  const [expanded, setExpanded] = useState<PfPlotId | null>(null);
  const [visible, setVisible] = useState<readonly PfPlotId[]>(pfPlots.map((plot) => plot.id));
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const histories = useMemo(() => plotHistories(data), [data]);
  const actualMethod = pfMethods.find((entry) => entry.id === data?.method);
  useEffect(() => { const method = pfMethods.find((entry) => entry.id === data?.method); if (method) setDraftMethod(method); }, [data?.method]);
  const connected = !!data && !error && !frozen && data.connection === 'connected' && data.missionStatus !== null;
  const active = connected && data.missionStatus === 6;
  const freshDebug = active && data.debugReceivedAtMs !== null && data.nowMs - data.debugReceivedAtMs < 1500;
  const canUse = (service: string) => connected && !pending && !!data?.services.includes(service);
  const run = data?.run;
  const endMs = Math.max((run?.startedAtMs ?? data?.nowMs ?? Date.now()) + 1000, run?.endedAtMs ?? data?.nowMs ?? Date.now());
  const startMs = run?.startedAtMs ?? endMs - 1000;
  const missingDebug = active && run && data.nowMs - (data.debugReceivedAtMs ?? run.startedAtMs) > 5000;
  const seconds = (endMs - startMs) / 1000;
  const latest = freshDebug || (run?.endedAtMs !== null && run?.endedAtMs !== undefined) || frozen ? data?.samples.at(-1) : null;
  const display = (value: number | null | undefined) => value === null || value === undefined ? '—' : (Math.abs(value) < .005 ? 0 : value).toFixed(2);
  const trigger = async (action: 'start' | 'stop') => {
    if (!data || !connected || sending.current) return;
    sending.current = true; setPending(true); setCommandError(null); setNotice(null);
    try { setNotice(await sendPfCommand(vehicleId, { action, generation: data.generation, revision: data.revision })); }
    catch (failure) { setCommandError(failure instanceof Error ? failure.message : 'PF command failed. It will not be retried.'); }
    finally { sending.current = false; setPending(false); }
  };
  return <section className="inner-loop-panel pf-panel" aria-label="Path-following telemetry">
    <div className="loop-toolbar pf-toolbar">
      <div className="loop-collector"><i className={connected ? 'is-receiving' : ''} />GCS mission history <span>{error ? 'Unavailable' : data?.connection ?? 'Connecting'} · {run ? run.interrupted ? 'Interrupted' : run.endedAtMs !== null ? 'Completed run' : 'Current run' : 'Waiting for mission status 6'}</span></div>
      <div className="loop-view-controls"><span>{run ? `${seconds.toFixed(1)} s since ${run.startObserved ? 'mission start' : 'first observation'}` : 'Time since mission start'}</span><button type="button" aria-pressed={frozen} disabled={!data} onClick={() => setFrozen(!frozen)}>{frozen ? '▶ Live' : 'Ⅱ Freeze'}</button></div>
    </div>
    {error && <p className="loop-notice" role="alert">{error}</p>}
    {data?.debugError ? <p className="loop-notice" role="alert">PF telemetry: {data.debugError}</p> : missingDebug && <p className="loop-notice" role="alert">Mission is Path following, but no PF debug data is arriving. Check the PF publisher and rosbridge message interfaces.</p>}
    {commandError && <p className="loop-notice" role="alert">{commandError}</p>}
    {notice && <p className="loop-notice" role="status">{notice}</p>}
    {run && !run.startObserved && <p className="loop-notice">Mission start was not observed. Showing data since Polar first received status 6.</p>}
    {run?.downsampled && <p className="loop-notice">Older mission data uses reduced resolution to keep GCS memory bounded. The full mission time span is retained.</p>}
    <div className="loop-workspace pf-workspace">
      <div className="loop-sidebar">
        <aside className="loop-status pf-controller" aria-label="Path-following controller">
          <div className="loop-section-heading"><h3>Controller</h3><span>{frozen ? 'Frozen' : freshDebug ? '● Receiving' : active ? 'Waiting for PF data' : connected ? 'PF not active' : 'Mission status unavailable'}</span></div>
          <dl className="loop-modes"><div><dt>Mission</dt><dd>{missionStatusName(connected || frozen ? data?.missionStatus ?? null : null)}</dd></div><div><dt>Last reported method</dt><dd>{actualMethod?.title ?? data?.method ?? '—'}</dd></div><div><dt>Output</dt><dd>{actualMethod?.output ?? '—'}</dd></div></dl>
          <div className="pf-run-controls"><button type="button" disabled={!canUse('Start') || active} onClick={() => { void trigger('start'); }}>▶ Start PF</button><button type="button" disabled={!canUse('Stop') || !active} onClick={() => { void trigger('stop'); }}>■ Stop PF</button></div>
          {data?.serviceError && <p>{data.serviceError}</p>}
        </aside>
        <section className="pf-control-card" aria-label="PF method and tuning">
          <h3>Method & tuning</h3>
          <label className="pf-method-label">Draft method<select aria-label="PF method" value={draftMethod.id} onChange={(event) => { const method = pfMethods.find((entry) => entry.id === event.target.value); if (method) setDraftMethod(method); }}>{pfMethods.map((method) => <option key={method.id} value={method.id} disabled={!!data && !data.services.includes(method.service)}>{method.title}</option>)}</select></label>
          <p>Stop PF before changing method.</p>
          <button type="button" className="pf-wide-button" disabled={!canUse(draftMethod.service) || active} onClick={() => setControl({ kind: 'method', method: draftMethod })}>⇄ Review method change</button>
          <button type="button" className="pf-wide-button pf-primary" disabled={!actualMethod?.gains.length || !freshDebug || !canUse('UpdateGains')} onClick={() => { if (actualMethod) setControl({ kind: 'gains', method: actualMethod }); }}>⚙ Tune {actualMethod?.title ?? 'PF'} gains</button>
          {actualMethod && !actualMethod.gains.length && <p>{actualMethod.note}</p>}
          {!freshDebug && <p>Fresh running PF data is required for tuning.</p>}
          <details className="pf-target-controls"><summary>Virtual target · γ</summary><p>{actualMethod?.resetsTarget ? 'Move the virtual target along the loaded path.' : 'The reported method does not implement virtual-target reset.'}</p><button type="button" disabled={!actualMethod?.resetsTarget || !freshDebug || !canUse('ResetVT')} onClick={() => { if (actualMethod) setControl({ kind: 'target', method: actualMethod }); }}>Review target reset</button></details>
        </section>
        <fieldset className="loop-visibility pf-visibility"><legend>Show plots</legend>{pfPlots.map((plot) => <label key={plot.id}><input type="checkbox" checked={visible.includes(plot.id)} onChange={(event) => setVisible((current) => event.target.checked ? [...current, plot.id] : current.filter((id) => id !== plot.id))} />{plot.id === 'heading' ? 'Yaw / path tangent' : plot.title}</label>)}</fieldset>
      </div>
      <div className="loop-plots pf-plots">
        <div className="pf-summary" aria-label="Mission tracking summary"><div><span>Cross-track</span><strong>{display(latest?.cross_track_error)}<small>m</small></strong></div><div><span>Along-track</span><strong>{display(latest?.along_track_error)}<small>m</small></strong></div><div><span>Mission cross-track RMS</span><strong>{display(run?.crossTrackRms)}<small>m</small></strong></div><div><span>Path parameter</span><strong>{display(latest?.gamma)}<small>γ</small></strong></div></div>
        <div className="pf-plots-heading"><span>Tracking history</span><small>{run ? run.startObserved ? 'From mission start · elapsed seconds' : 'Since first observation · elapsed seconds' : 'Waiting for a PF mission'}</small><span className="pf-expand-hint">⛶ Expand a plot to inspect</span></div>
        {!visible.length && <p className="vehicle-empty">Choose a plot to inspect path following.</p>}
        <div className="loop-plot-grid">{pfPlots.filter((plot) => visible.includes(plot.id)).map((plot) => <TelemetryPlot key={plot.id} definition={plot} history={{ samples: histories[plot.id] }} endMs={endMs} seconds={seconds} timeOriginMs={startMs} onExpand={run ? () => setExpanded(plot.id) : undefined} />)}</div>
        <p className="pf-history-note">Yaw and path tangent describe alignment with the path. See Inner loops for state versus reference.</p>
      </div>
    </div>
    {control && data && <PathFollowingControlDialog key={`${control.kind}:${control.method.id}`} control={control.kind} method={control.method} vehicleId={vehicleId} vehicleName={vehicleName} data={data} connected={connected} onClose={() => setControl(null)} onApplied={(message) => { setNotice(message); setControl(null); }} />}
    {expanded && data?.run && <ExpandedPfPlot id={expanded} data={data} vehicleName={vehicleName} onClose={() => setExpanded(null)} />}
  </section>;
}
