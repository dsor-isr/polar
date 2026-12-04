import { useCallback, useEffect, useRef, useState } from 'react';
import { verticalTargetError } from './vehicleVertical';
import type { VerticalCommand, VerticalCommandResult } from './vehicleVertical';

type Props = {
  vehicleName: string;
  disabledReason: string | null;
  onClose: () => void;
  onConfirm: (command: VerticalCommand) => Promise<VerticalCommandResult>;
};
const HOLD_DURATION_MS = 2000;

export function DiveDialog({ vehicleName, disabledReason, onClose, onConfirm }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const holdRef = useRef<{ startedAt: number; pointerId: number | null } | null>(null);
  const frameRef = useRef<number | null>(null);
  const submittingRef = useRef(false);
  const [mode, setMode] = useState<'depth' | 'altitude'>('depth');
  const [target, setTarget] = useState('');
  const [progress, setProgress] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valueM = target.trim() === '' ? NaN : Number(target);
  const validation = verticalTargetError(mode, valueM);
  const disabled = submitting || disabledReason !== null || validation !== null;

  const cancelHold = useCallback(() => {
    holdRef.current = null;
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    frameRef.current = null;
    setProgress(0);
  }, []);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.showModal();
    const hide = () => { if (document.visibilityState === 'hidden') cancelHold(); };
    window.addEventListener('blur', cancelHold);
    document.addEventListener('visibilitychange', hide);
    return () => {
      holdRef.current = null;
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      window.removeEventListener('blur', cancelHold);
      document.removeEventListener('visibilitychange', hide);
      dialog?.close();
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [cancelHold]);

  useEffect(cancelHold, [mode, target, disabledReason, submitting, cancelHold]);

  // Use the latest eligibility and target at completion. The ROS hook checks
  // them again immediately before sending the service request.
  const confirmRef = useRef<() => Promise<void>>(async () => {});
  confirmRef.current = async () => {
    if (disabled || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    setError(null);
    try {
      const result = await onConfirm({ kind: mode, valueM });
      if (result.success) onClose();
      else setError(result.message);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Dive request failed.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const startHold = (pointerId: number | null) => {
    if (disabled || holdRef.current || submittingRef.current) return;
    setError(null);
    holdRef.current = { startedAt: performance.now(), pointerId };
    const tick = (timestamp: number) => {
      const hold = holdRef.current;
      if (!hold) return;
      const next = Math.min(1, (timestamp - hold.startedAt) / HOLD_DURATION_MS);
      setProgress(next);
      if (next === 1) {
        holdRef.current = null;
        frameRef.current = null;
        void confirmRef.current();
      } else frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  };

  return <dialog ref={dialogRef} className="settings-window dive-dialog" aria-labelledby="dive-dialog-title" onCancel={onClose}>
    <div className="settings-header"><h2 id="dive-dialog-title">Dive · {vehicleName}</h2><button type="button" className="panel-toggle" aria-label="Close dive dialog" onClick={onClose}>×</button></div>
    <form onSubmit={(event) => event.preventDefault()}>
      <fieldset className="dive-mode" disabled={submitting}><legend>Dive reference</legend>
        <label><input type="radio" name="dive-mode" checked={mode === 'depth'} onChange={() => { setMode('depth'); setError(null); }} />Depth</label>
        <label><input type="radio" name="dive-mode" checked={mode === 'altitude'} onChange={() => { setMode('altitude'); setError(null); }} />Altitude</label>
      </fieldset>
      <label htmlFor="dive-target">Target {mode} (m)</label>
      <input id="dive-target" type="number" min="0" step="any" value={target} disabled={submitting} aria-describedby="dive-target-help" placeholder="Enter target in metres" onChange={(event) => { setTarget(event.target.value); setError(null); }} />
      <p id="dive-target-help" className="dive-help">{mode === 'depth' ? 'Metres below the surface, positive down. Zero requests surface depth.' : 'Clearance above the seabed. Must be greater than zero.'}</p>
      {target !== '' && validation && <p className="dive-error">{validation}</p>}
      {disabledReason && <p className="dive-error">{disabledReason}</p>}
      {error && <p className="dive-error" role="alert">{error}</p>}
      <button type="button" className="dive-hold-button" aria-label="Hold to confirm dive" aria-describedby="dive-hold-help" disabled={disabled}
        onPointerDown={(event) => {
          if (event.button !== 0 || !event.isPrimary) return;
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          startHold(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (holdRef.current?.pointerId !== event.pointerId) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) cancelHold();
        }}
        onPointerUp={cancelHold} onPointerCancel={cancelHold} onLostPointerCapture={cancelHold} onBlur={cancelHold}
        onKeyDown={(event) => {
          if (event.key !== ' ' && event.key !== 'Enter') return;
          event.preventDefault();
          if (!event.repeat) startHold(null);
        }}
        onKeyUp={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); cancelHold(); } }}>
        <span className="dive-hold-progress" style={{ width: `${progress * 100}%` }} />
        <span className="dive-hold-label">{submitting ? 'Requesting dive…' : progress > 0 ? `Keep holding · ${(2 - progress * 2).toFixed(1)} s` : 'Hold 2 s to confirm dive'}</span>
      </button>
      <p id="dive-hold-help" className="dive-help">Hold with mouse, touch, Space or Enter. Release to cancel.</p>
      <div className="settings-actions"><button type="button" className="panel-toggle" onClick={onClose}>Cancel</button></div>
    </form>
  </dialog>;
}
