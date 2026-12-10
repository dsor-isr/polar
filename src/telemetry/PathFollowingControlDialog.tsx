import { useEffect, useRef, useState } from 'react';
import { isPfCommand, missionStatusName } from '../../shared/pathFollowing';
import type { PfCommand, PfMethod, PfSnapshot } from '../../shared/pathFollowing';
import { sendPfCommand } from './pathFollowingClient';

export type PfControl = 'method' | 'gains' | 'target';
type Props = { control: PfControl; method: PfMethod; vehicleId: string; vehicleName: string; data: PfSnapshot; connected: boolean; onClose: () => void; onApplied: (message: string) => void };

export function PathFollowingControlDialog({ control, method, vehicleId, vehicleName, data, connected, onClose, onApplied }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const sending = useRef(false);
  const mounted = useRef(true);
  const [source] = useState({ generation: data.generation, revision: data.revision });
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const title = control === 'method' ? 'Change PF method' : control === 'gains' ? 'Tune PF gains' : 'Reset virtual target';
  const changed = source.generation !== data.generation || source.revision !== data.revision;
  const numeric = (key: string) => draft[key]?.trim() ? Number(draft[key]) : NaN;
  const command: PfCommand = control === 'method' ? { ...source, action: 'method', method: method.id }
    : control === 'gains' ? { ...source, action: 'gains', method: method.id, gains: method.gains.map(numeric) }
      : { ...source, action: 'target', method: method.id, value: numeric('gamma') };
  const valid = isPfCommand(command);
  useEffect(() => {
    mounted.current = true;
    const previous = document.activeElement;
    const dialog = ref.current;
    dialog?.showModal();
    return () => { mounted.current = false; dialog?.close(); if (previous instanceof HTMLElement && previous.isConnected) previous.focus(); };
  }, []);
  const apply = async () => {
    if (sending.current || !valid || changed || !connected) return;
    sending.current = true; setSaving(true); setError(null);
    try { const message = await sendPfCommand(vehicleId, command); if (mounted.current) onApplied(message); }
    catch (failure) { if (mounted.current) setError(failure instanceof Error ? failure.message : 'PF request failed. It will not be retried.'); }
    finally { sending.current = false; if (mounted.current) setSaving(false); }
  };
  return <dialog ref={ref} className="pf-control-dialog" aria-label={title} onCancel={(event) => { event.preventDefault(); if (!sending.current) onClose(); }} onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!sending.current) onClose(); } }}>
    <div className="loop-dialog-heading"><span>{vehicleName} <span>/ {title}</span></span><button type="button" disabled={saving} onClick={onClose} aria-label={`Close ${title}`}>×</button></div>
    {control === 'method' && <><h3>{data.method ?? 'Current method unknown'} <span className="pf-method-arrow">→</span> {method.title}</h3><p>Mission: {missionStatusName(data.missionStatus)}. Changing method requires path following to be stopped.</p><p>The new controller loads its configured gains and resets its internal state.</p><p>Guidance output: {method.output}.</p></>}
    {control === 'gains' && <><h3>{method.title} gains</h3><p>Current runtime gains are not exposed by Farol. Enter all new values; Apply updates the running controller.</p>
      <div className="pf-gain-fields">{method.gains.map((gain) => <label key={gain}>{gain}<input type="number" step="any" disabled={saving || changed} value={draft[gain] ?? ''} placeholder="New value" onChange={(event) => setDraft((current) => ({ ...current, [gain]: event.target.value }))} /></label>)}</div>
      {method.note && <p>{method.note}</p>}{method.id === 'ravi' && <p>e_turn and min_corridor are in metres; w0_min is in rad/s. xi is the damping ratio; epsilon_current ranges from 0 to 1.</p>}
    </>}
    {control === 'target' && <><h3>{method.title} virtual target</h3><p>Set path parameter γ. It is not a distance or a completion percentage. Resetting it changes where the controller tries to track the path.</p><label className="pf-target-field">New γ<input type="number" step="any" min="0" disabled={saving || changed} value={draft.gamma ?? ''} onChange={(event) => setDraft({ gamma: event.target.value })} /></label><p>Enter a value within the loaded path’s parameter range.</p></>}
    {changed && <p role="alert">Mission status or PF method changed. Close and reopen this control.</p>}
    {!connected && <p role="alert">Live GCS telemetry is required to send this command.</p>}
    {error && <p role="alert">{error}</p>}
    <div className="pf-dialog-footer"><button type="button" disabled={saving} onClick={onClose}>Cancel</button><button type="button" className="pf-primary" onClick={() => { void apply(); }} disabled={saving || changed || !connected || !valid}>{saving ? 'Applying…' : control === 'method' ? 'Change method' : control === 'gains' ? 'Apply gains' : 'Reset target'}</button></div>
  </dialog>;
}
