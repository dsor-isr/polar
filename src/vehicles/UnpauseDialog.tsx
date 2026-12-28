import { useEffect, useRef, useState } from 'react';
import { missionStatusName } from '../../shared/pathFollowing';
import type { PauseCommandResult, PauseStatus } from './vehiclePause';

type Props = {
  vehicleName: string;
  pauseStatus: PauseStatus;
  missionStatus: number | null;
  connected: boolean;
  onClose: () => void;
  onPause: () => void;
  onUnpause: () => Promise<PauseCommandResult>;
};

export function UnpauseDialog({ vehicleName, pauseStatus, missionStatus, connected, onClose, onPause, onUnpause }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  const unpause = async () => {
    setSubmitting(true);
    setError(null);
    const result = await onUnpause();
    if (result.success) onClose();
    else { setError(result.message); setSubmitting(false); }
  };

  return <dialog ref={dialogRef} className="settings-window unpause-dialog" aria-labelledby="unpause-dialog-title" onCancel={onClose}>
    <div className="settings-header"><h2 id="unpause-dialog-title">Unpause · {vehicleName}</h2><button type="button" className="panel-toggle" aria-label="Close unpause dialog" onClick={onClose}>×</button></div>
    <p>The computer takes control of the motors. Put every throttle lever at zero first.</p>
    {missionStatus !== 0 && <p className="unpause-warning">{missionStatus === null
      ? 'Mission status is unknown. If a mission is active, the vehicle continues it at once.'
      : `Mission: ${missionStatusName(missionStatus)}. The vehicle continues it at once.`}</p>}
    {pauseStatus === 'unknown' && <p>Polar has not received the pause state yet. Vehicles start paused.</p>}
    {error && <p className="unpause-warning" role="alert">{error}</p>}
    <div className="settings-actions">
      <button type="button" className="panel-toggle" onClick={onClose}>Cancel</button>
      {/* The shown state can be outdated, so pausing stays within reach. */}
      <button type="button" className="panel-toggle" disabled={!connected} onClick={() => { onPause(); onClose(); }}>Pause</button>
      <button type="button" className="panel-toggle unpause-confirm" disabled={!connected || submitting} onClick={() => { void unpause(); }}>{submitting ? 'Unpausing…' : 'Unpause'}</button>
    </div>
  </dialog>;
}
