import { useEffect, useRef, useState } from 'react';
import { loopChannels } from '../../shared/telemetry';
import type { LoopChannel } from '../../shared/telemetry';
import { isPidSettings, pidLimitsValid, pidModelGains } from '../../shared/pidTuning';
import type { PidParameters, PidSettings } from '../../shared/pidTuning';
import { applyPidParameters, readPidParameters } from './telemetryClient';

type Props = { vehicleId: string; vehicleName: string; channel: LoopChannel; generation: string; connected: boolean; onClose: () => void };
type Draft = Record<keyof PidSettings, string>;
const labels = { kp: 'Kp · Proportional', ki: 'Ki · Integral', kd: 'Kd · Derivative', tau_min: 'Minimum output', tau_max: 'Maximum output' };
const modelFields = [{ key: 'w0', label: 'Frequency · ωc (rad/s)' }, { key: 'xi', label: 'Damping ratio · ξ' }, { key: 'mr', label: 'Model mass/inertia · mr' }] as const;
const numeric = (text: string) => text.trim() === '' ? NaN : Number(text);
const draftFrom = (settings: PidSettings): Draft => ({ kp: String(settings.kp), ki: String(settings.ki), kd: String(settings.kd), tau_min: String(settings.tau_min), tau_max: String(settings.tau_max) });

export function PidTuningDialog({ vehicleId, vehicleName, channel, generation, connected, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const submitting = useRef(false);
  const [sourceGeneration] = useState(generation);
  const sourceChanged = generation !== sourceGeneration;
  const [parameters, setParameters] = useState<PidParameters | null>(null);
  const [draft, setDraft] = useState<Draft>({ kp: '', ki: '', kd: '', tau_min: '', tau_max: '' });
  const [mode, setMode] = useState<'gains' | 'model'>('gains');
  const [modelDraft, setModelDraft] = useState({ w0: '', xi: '', mr: '' });
  const model = { w0: numeric(modelDraft.w0), xi: numeric(modelDraft.xi), mr: numeric(modelDraft.mr) };
  const computed = pidModelGains(model);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const title = loopChannels.find((entry) => entry.id === channel)!.title;
  useEffect(() => {
    const previous = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => { dialog?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    const abort = new AbortController();
    setLoading(true); setError(null); setNotice(null); setParameters(null);
    void readPidParameters(vehicleId, channel, sourceGeneration, abort.signal).then((value) => {
      if (!abort.signal.aborted) { setParameters(value); setDraft(draftFrom(value.settings)); }
    }).catch((failure: unknown) => {
      if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load PID parameters.');
    }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [vehicleId, channel, sourceGeneration, reload]);

  const submit = async () => {
    if (submitting.current || !parameters || !connected || sourceChanged) return;
    if (mode === 'model' && !computed) { setError('Frequency, damping ratio and model mass/inertia must be positive and produce finite gains.'); return; }
    const gains = mode === 'model' ? computed! : { kp: numeric(draft.kp), ki: numeric(draft.ki), kd: numeric(draft.kd) };
    const settings = { ...gains, tau_min: numeric(draft.tau_min), tau_max: numeric(draft.tau_max) };
    if (!isPidSettings(settings)) { setError('Enter finite gains greater than or equal to zero and finite output limits.'); return; }
    if (!pidLimitsValid(settings, parameters.settings)) { setError('Minimum output must be less than maximum output. A zero limit keeps its current value.'); return; }
    submitting.current = true; setSaving(true); setError(null); setNotice(null);
    try {
      const result = await applyPidParameters(vehicleId, channel, { settings, generation: parameters.generation, ...(mode === 'model' ? { model } : {}) });
      if (!result.success) { setError(result.message || 'The vehicle rejected the tuning update.'); return; }
      setNotice(result.message || 'Gains applied; controller reset.');
      try {
        // Read back zero-limit sentinels from the vehicle instead of assuming
        // another operator has not changed the existing limits since opening.
        const applied = await readPidParameters(vehicleId, channel, parameters.generation);
        setParameters(applied); setDraft(draftFrom(applied.settings));
      } catch {
        setParameters(null);
        setError('The update was acknowledged, but current gains could not be reloaded. Use Reload current before applying another update.');
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Tuning acknowledgement was lost. The update may have executed; it will not be retried.');
    } finally { submitting.current = false; setSaving(false); }
  };
  return <dialog ref={dialogRef} className="settings-window pid-tuning-dialog" aria-labelledby="pid-tuning-title" onCancel={(event) => { event.preventDefault(); if (!submitting.current) onClose(); }}
    onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!submitting.current) onClose(); } }}>
    <div className="settings-header"><h2 id="pid-tuning-title">Tune {title}</h2><button type="button" className="panel-toggle" aria-label="Close PID tuning" disabled={saving} onClick={onClose}>×</button></div>
    <p className="pid-vehicle-name">{vehicleName} <span>/{channel}</span></p>
    <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
      {loading && <p role="status">Reading current gains…</p>}
      <fieldset disabled={loading || saving || !parameters} className="pid-tuning-mode"><legend>Tuning method</legend>
        <label><input type="radio" name="pid-tuning-method" checked={mode === 'gains'} onChange={() => { setMode('gains'); setError(null); setNotice(null); }} />Kp / Ki / Kd</label>
        <label><input type="radio" name="pid-tuning-method" checked={mode === 'model'} onChange={() => { setMode('model'); setError(null); setNotice(null); }} />Frequency / ξ</label>
      </fieldset>
      <fieldset disabled={loading || saving || !parameters} className="pid-gains"><legend>{mode === 'model' ? 'Frequency, damping and output limits' : 'PID gains and output limits'}</legend>
        {mode === 'model' && modelFields.map(({ key, label }) => <label key={key} htmlFor={`pid-model-${key}`}>{label}<input id={`pid-model-${key}`} type="number" min="0" step="any" required value={modelDraft[key]} onChange={(event) => { setModelDraft((current) => ({ ...current, [key]: event.target.value })); setError(null); setNotice(null); }} /></label>)}
        {(mode === 'gains' ? ['kp', 'ki', 'kd', 'tau_min', 'tau_max'] as const : ['tau_min', 'tau_max'] as const).map((field) => <label key={field} htmlFor={`pid-${field}`}>{labels[field]}<input id={`pid-${field}`} type="number" step="any" min={field === 'kp' || field === 'ki' || field === 'kd' ? 0 : undefined} required value={draft[field]} onChange={(event) => { setDraft((current) => ({ ...current, [field]: event.target.value })); setError(null); setNotice(null); }} /></label>)}
      </fieldset>
      {mode === 'model' && <><div className="pid-computed-gains" aria-label="Computed PID gains">{(['kp', 'ki', 'kd'] as const).map((field) => <span key={field}>{field.toUpperCase()} <output>{computed ? Number(computed[field].toPrecision(6)).toString() : '—'}</output></span>)}</div><p>The frequency is sent as Farol’s w0 field. Enter the controller model’s positive mr mass/inertia value; these model inputs are not stored by the ROS service.</p></>}
      <p>Zero output limits keep their current values. Applying gains resets this controller. Filter cutoff remains at its startup setting. Restarting the node restores its launch configuration.</p>
      {loopChannels.find((entry) => entry.id === channel)?.angular && <p>Gains use the controller’s native radians and radians/s, while plots display degrees.</p>}
      {!connected && <p role="status">GCS ROS connection unavailable.</p>}
      {sourceChanged && <p role="alert">Telemetry source changed. Close and reopen tuning to read its current gains.</p>}
      {error && <p role="alert">{error}</p>}
      {notice && <p className="pid-success" role="status">{notice}</p>}
      <div className="settings-actions"><button type="button" className="panel-toggle" disabled={loading || saving || !connected || sourceChanged} onClick={() => setReload((value) => value + 1)}>Reload current</button><button type="submit" className="panel-toggle" disabled={loading || saving || !parameters || !connected || sourceChanged}>{saving ? 'Applying…' : 'Apply gains'}</button></div>
    </form>
  </dialog>;
}
