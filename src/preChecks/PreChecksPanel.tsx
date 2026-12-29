import { useCallback, useEffect, useState } from 'react';
import { missionStatusName } from '../../shared/pathFollowing';
import type { PauseStatus } from '../vehicles/vehiclePause';
import { CHECKS, computerHasControl, referenceError, RPM_LIMIT, rpmPair, RUDDER_LIMIT_DEG, startBlockedReason } from './preChecks';
import type { Propellers } from './preChecks';
import { usePreCheck } from './usePreCheck';
import type { PreCheckLink } from './usePreCheck';

type Props = {
  vehicleId: string;
  link: PreCheckLink;
  connected: boolean;
  live: boolean;
  now: number;
  pauseStatus: PauseStatus | null;
  // From the GCS server, which was listening before this tab was opened.
  knownMissionStatus: number | null;
  // True when Polar's own Pause caused the latest pause, so that it does not count as a lever takeover.
  wasPausedHere: () => boolean;
  onUnpause: () => void;
};

type HoldControlProps = {
  title: string; unit: string; limit: number; initial: number; presets: readonly number[];
  disabled: boolean; holding: boolean; onHold: (value: number) => void; onRelease: () => void;
};

// The reference is only sent while the button is held, so letting go always stops the actuator.
function HoldControl({ title, unit, limit, initial, presets, disabled, holding, onHold, onRelease }: HoldControlProps) {
  const [text, setText] = useState(String(initial));
  const error = referenceError(text, limit, unit);
  const hold = () => { if (!disabled && !error) onHold(Number(text)); };

  useEffect(() => {
    // Another window can take the focus without the button ever seeing the release.
    window.addEventListener('blur', onRelease);
    return () => window.removeEventListener('blur', onRelease);
  }, [onRelease]);

  return <div className="pre-check-form">
    <fieldset disabled={disabled} aria-label={`${title} reference`}>
      <label>{title} ({unit})<input type="number" step="any" min={-limit} max={limit} value={text} onChange={(event) => setText(event.target.value)} /></label>
      {presets.map((value) => <button key={value} type="button" aria-pressed={text === String(value)} onClick={() => setText(String(value))}>{value > 0 ? `+${value}` : value}</button>)}
    </fieldset>
    <button type="button" className={`pre-check-hold${holding ? ' is-holding' : ''}`} disabled={disabled || error !== null} onContextMenu={(event) => event.preventDefault()}
      onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); hold(); }}
      onPointerUp={onRelease} onPointerCancel={onRelease} onLostPointerCapture={onRelease} onBlur={onRelease}
      onKeyDown={(event) => { if (event.key !== ' ' && event.key !== 'Enter') return; event.preventDefault(); if (!event.repeat) hold(); }}
      onKeyUp={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); onRelease(); } }}>
      {holding ? 'Sending. Let go to stop' : `Hold to send ${error ? '' : `${Number(text)} ${unit}`}`}</button>
    {error && <p className="loop-notice" role="alert">{error}</p>}
  </div>;
}

export function PreChecksPanel({ vehicleId, link, connected, live, now, pauseStatus, knownMissionStatus, wasPausedHere, onUnpause }: Props) {
  const check = usePreCheck(vehicleId, link, connected, pauseStatus, wasPausedHere);
  const [propellers, setPropellers] = useState<Propellers>('both');
  const { phase, references, setReferences, passed } = check;
  const releaseRudder = useCallback(() => setReferences((current) => current.rudderDeg === null ? current : { ...current, rudderDeg: null }), [setReferences]);
  const releasePropellers = useCallback(() => setReferences((current) => current.rpm === null ? current : { ...current, rpm: null }), [setReferences]);
  const missionStatus = check.missionStatus ?? knownMissionStatus;
  const blocked = startBlockedReason(connected, live, missionStatus);
  const inControl = computerHasControl(pauseStatus);
  const canSend = phase === 'on' && inControl;
  // `now` ticks once per second, so a sample can be slightly newer.
  const rpm = check.rpm && now - check.rpm.receivedAtMs < 2000 ? check.rpm.value : null;
  const rudderDeg = check.rudder && now - check.rudder.receivedAtMs < 2000 ? check.rudder.value : null;
  const show = (value: number | null | undefined, digits: number) => value === null || value === undefined ? '—' : (Math.abs(value) < .05 ? 0 : value).toFixed(digits);

  return <section className="inner-loop-panel pre-checks" aria-label="Pre-checks">
    <div className="loop-toolbar">
      <div className="loop-collector"><i className={phase === 'on' ? 'is-receiving' : ''} />{phase === 'on' ? 'Pre-check running' : 'Pre-check off'} <span>Moored, propellers and rudder clear, someone at the levers</span></div>
      {phase === 'off'
        ? <button type="button" className="pre-check-send" disabled={blocked !== null} onClick={() => { void check.start(); }}>▶ Start pre-check</button>
        : <button type="button" className="pre-check-end" onClick={() => check.end(null)}>■ End pre-check</button>}
    </div>
    {phase === 'off' && blocked && <p className="loop-notice">{blocked}</p>}
    {check.notice && <p className="loop-notice" role="alert">{check.notice}</p>}
    <div className="pre-check-grid">
      <section className="pre-check-card" aria-label="Control">
        <h3>Who has control</h3>
        <p className="pre-check-owner"><strong aria-label="Control owner">{pauseStatus === null ? 'Computer' : pauseStatus === 'unpaused' ? 'Computer' : pauseStatus === 'paused' ? 'Levers' : 'Unknown'}</strong>
          {!inControl && <button type="button" disabled={!connected} onClick={onUnpause}>Unpause…</button>}</p>
        <p>{pauseStatus === null ? 'This vehicle has no pause, as in simulation.' : inControl
          ? 'Move a lever to take control. Try each lever: the other propeller must also stop.'
          : 'Put the levers at zero, then unpause to give control to the computer.'}</p>
        <dl><div><dt>Mission</dt><dd aria-label="Pre-check mission status">{missionStatusName(missionStatus)}</dd></div><div><dt>Lever takeovers</dt><dd aria-label="Lever takeovers">{check.takeovers}</dd></div></dl>
      </section>
      <section className="pre-check-card" aria-label="Rudder">
        <h3>Rudder</h3>
        <dl><div><dt>Sent</dt><dd aria-label="Rudder sent">{show(references.rudderDeg, 1)}°</dd></div><div><dt>Measured</dt><dd aria-label="Rudder measured">{show(rudderDeg, 1)}°</dd></div></dl>
        <HoldControl title="Rudder angle" unit="°" limit={RUDDER_LIMIT_DEG} initial={15} presets={[-15, 0, 15]} disabled={!canSend} holding={references.rudderDeg !== null}
          onHold={(rudder) => setReferences((current) => ({ ...current, rudderDeg: rudder }))} onRelease={releaseRudder} />
        <p>Letting go leaves the rudder where it is. A positive angle must turn the boat to starboard.</p>
      </section>
      <section className="pre-check-card" aria-label="Propellers">
        <h3>Propellers</h3>
        <dl><div><dt>Port, sent / measured</dt><dd aria-label="Port RPM">{show(references.rpm?.port, 0)} / {show(rpm?.port, 0)}</dd></div>
          <div><dt>Starboard, sent / measured</dt><dd aria-label="Starboard RPM">{show(references.rpm?.starboard, 0)} / {show(rpm?.starboard, 0)}</dd></div></dl>
        <label className="pre-check-propellers">Send to<select aria-label="Propellers" value={propellers} disabled={!canSend} onChange={(event) => { const { value } = event.target; if (value === 'both' || value === 'port' || value === 'starboard') setPropellers(value); }}>
          <option value="both">Both</option><option value="port">Port only</option><option value="starboard">Starboard only</option></select></label>
        <HoldControl title="Propeller speed" unit="RPM" limit={RPM_LIMIT} initial={330} presets={[330, 660]} disabled={!canSend} holding={references.rpm !== null}
          onHold={(value) => setReferences((current) => ({ ...current, rpm: rpmPair(value, propellers) }))} onRelease={releasePropellers} />
        <p>Letting go brings the propellers to zero at 220 RPM per second: 3 s from 660 RPM.</p>
      </section>
      <section className="pre-check-card" aria-label="Checks">
        <h3>Checks</h3>
        <ul>{CHECKS.map(({ id, label }) => <li key={id} className={passed.has(id) ? 'is-passed' : ''}><span aria-hidden="true">{passed.has(id) ? '✓' : '○'}</span>{label}<span className="sr-only">{passed.has(id) ? ': passed' : ': not yet'}</span></li>)}</ul>
        <p>Polar ticks these from the sensors. The rudder direction and which lever you moved are for you to confirm.</p>
      </section>
    </div>
  </section>;
}
