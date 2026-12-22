import { useEffect, useRef, useState } from 'react';
import { cpfGainKeys } from '../../shared/cpf';
import type { CpfGainKey, CpfGains } from '../../shared/cpf';
import type { Vehicle } from '../vehicles/vehicles';
import { readCpfConfig, sendCpfAction } from './cpfClient';
import type { CpfConfig } from './cpfClient';

const gainLabels = {
  k_epsilon: { title: 'Progress correction', unit: 'γ/s', hint: 'Maximum speed correction along the path.' },
  c0: { title: 'Minimum threshold', unit: 'γ', hint: 'Steady broadcast error threshold.' },
  c1: { title: 'Initial threshold', unit: 'γ', hint: 'Extra threshold at the start.' },
  alpha: { title: 'Threshold decay', unit: '1/s', hint: 'How quickly the extra threshold decays.' },
};
type Props = { vehicleIds: string[]; vehicles: Vehicle[]; onClose: () => void; onReadback: (values: Record<string, CpfConfig>) => void };
export function CpfGainsDialog({ vehicleIds, vehicles, onClose, onReadback }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const mounted = useRef(true);
  const sending = useRef(false);
  const [roster] = useState(vehicleIds);
  const [target, setTarget] = useState('fleet');
  const targetIds = target === 'fleet' ? roster : [target];
  const [configs, setConfigs] = useState<Record<string, CpfConfig>>({});
  const [draft, setDraft] = useState<Partial<Record<CpfGainKey, string>>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, { message: string; success: boolean }>>({});
  const name = (id: string) => vehicles.find(vehicle => vehicle.id === id)?.name ?? id;
  useEffect(() => {
    mounted.current = true;
    const previous = document.activeElement, dialog = ref.current;
    dialog?.showModal();
    return () => { mounted.current = false; dialog?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  useEffect(() => {
    let cancelled = false;
    const abort = new AbortController();
    setLoading(true); setConfigs({}); setDraft({}); setError(null); setOutcomes({});
    void Promise.all(targetIds.map(async id => [id, await readCpfConfig(id, abort.signal)] as const)).then(entries => {
      if (cancelled) return;
      const values = Object.fromEntries(entries);
      if (new Set(entries.map(([, config]) => config.generation)).size !== 1) throw new Error('ROS source changed during read. Reload current values.');
      setConfigs(values); onReadback(values);
    }).catch(failure => { if (!cancelled) setError(failure instanceof Error ? failure.message : 'Cannot read CPF gains.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; abort.abort(); };
  }, [target, reload, roster, onReadback]);
  const commonValue = (key: CpfGainKey): number | null => {
    const index = cpfGainKeys.indexOf(key), first = configs[targetIds[0]]?.gains[index];
    return first !== undefined && targetIds.every(id => configs[id]?.gains[index] === first) ? first : null;
  };
  const patch: Partial<CpfGains> = {};
  let invalid = false;
  for (const key of cpfGainKeys) if (draft[key] !== undefined) {
    const text = draft[key]!, value = Number(text);
    if (!text.trim() || !Number.isFinite(value) || value < 0) invalid = true;
    else if (commonValue(key) !== value) patch[key] = value;
  }
  const loaded = !loading && targetIds.every(id => configs[id]);
  const dirty = Object.keys(patch).length > 0;
  const apply = async () => {
    if (sending.current || !loaded || !dirty || invalid) return;
    sending.current = true; setSaving(true); setError(null); setOutcomes({});
    try {
      const generation = configs[targetIds[0]].generation;
      const results = await sendCpfAction(generation, 'gains', targetIds.map(vehicleId => ({ vehicleId, sections: [] })), { gains: patch });
      const reported: Record<string, { message: string; success: boolean }> = {};
      const refreshed: Record<string, CpfConfig> = {};
      await Promise.all(results.map(async result => {
        try {
          const config = await readCpfConfig(result.vehicleId);
          if (config.generation !== generation) throw new Error('ROS source changed after acknowledgement.');
          refreshed[result.vehicleId] = config;
          const matches = cpfGainKeys.every((key, index) => patch[key] === undefined || config.gains[index] === patch[key]);
          reported[result.vehicleId] = !result.success ? { success: false, message: result.message }
            : { success: matches, message: matches ? 'Updated · readback confirmed' : 'Update acknowledged; current values differ from the request.' };
        } catch { reported[result.vehicleId] = { success: false, message: result.success ? 'Update acknowledged; readback unavailable. Reload current values before editing again.' : `${result.message} Current readback unavailable.` }; }
      }));
      if (!mounted.current) return;
      setOutcomes(reported);
      onReadback(refreshed);
      const readbackComplete = targetIds.every(id => refreshed[id]);
      if (readbackComplete) setConfigs(refreshed);
      else {
        setConfigs({});
      }
      if (results.every(result => reported[result.vehicleId]?.success)) setDraft({});
      else setError(readbackComplete ? 'Review the per-vehicle results. Current values have been refreshed; edits are preserved.' : 'Review the per-vehicle results, then reload current values. No automatic retry.');
    } catch (failure) { if (mounted.current) { setConfigs({}); setError(failure instanceof Error ? failure.message : 'Update failed; outcomes uncertain. No automatic retry.'); } }
    finally { sending.current = false; if (mounted.current) setSaving(false); }
  };
  const field = (key: CpfGainKey) => {
    const meta = gainLabels[key], common = commonValue(key);
    return <label key={key} className={`cpf-gain-field${key === 'k_epsilon' ? ' is-main' : ''}`}>
      <span className="cpf-gain-label">{meta.title}<small>{key}</small></span>
      <span className="cpf-gain-input"><input aria-label={meta.title} type="number" step="any" min="0" disabled={!loaded || saving} placeholder={loading ? 'Reading…' : common === null ? 'Mixed' : ''} value={draft[key] ?? (common === null ? '' : String(common))} onChange={event => setDraft(current => ({ ...current, [key]: event.target.value }))} /><span>{meta.unit}</span></span>
      <small>{meta.hint}</small>
    </label>;
  };
  return <dialog ref={ref} className="cpf-gains-dialog" aria-label="CPF gain tuning" onCancel={event => { event.preventDefault(); if (!sending.current) onClose(); }} onKeyDown={event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!sending.current) onClose(); } }}>
    <div className="cpf-gains-heading"><div><span className="cpf-eyebrow">COOPERATIVE CONTROL</span><h2>CPF tuning</h2></div><button disabled={saving} onClick={onClose} aria-label="Close CPF tuning">×</button></div>
    <p className="cpf-gains-intro">Adjust coordination while the mission is running.</p>
    <div className="cpf-gain-target" role="group" aria-label="Tuning target"><button disabled={saving} aria-pressed={target === 'fleet'} onClick={() => setTarget('fleet')}>Whole fleet <span>{roster.length}</span></button>{roster.map(id => <button key={id} disabled={saving} aria-pressed={target === id} onClick={() => setTarget(id)}>{name(id)}</button>)}</div>
    <div className="cpf-gains-current"><span>{loading ? 'Reading current parameters…' : loaded ? 'Current parameters' : 'Parameters unavailable'}</span><button disabled={saving || loading} onClick={() => setReload(value => value + 1)}>Reload current</button></div>
    {field('k_epsilon')}
    <details className="cpf-gain-advanced"><summary>Broadcast settings</summary><div>{(['c0', 'c1', 'alpha'] as const).map(field)}</div></details>
    {Object.entries(outcomes).map(([id, result]) => <p key={id} className={result.success ? 'cpf-gain-success' : 'cpf-error'} role="status">{result.success ? '✓' : '!'} {name(id)} · {result.message}</p>)}
    {error && <p className="cpf-error" role="alert">{error}</p>}
    <footer><span>Only edited gains are applied.</span><button className="cpf-gain-apply" disabled={!loaded || saving || !dirty || invalid} onClick={() => { void apply(); }}>{saving ? 'Applying…' : target === 'fleet' ? `Apply to ${roster.length} vehicles` : `Apply to ${name(target)}`}</button></footer>
  </dialog>;
}
