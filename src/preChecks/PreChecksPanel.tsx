import { useCallback, useState } from 'react';
import { missionStatusName } from '../../shared/pathFollowing';
import type { InnerLoopStatus } from '../vehicles/innerLoopReferences';
import type { PauseStatus } from '../vehicles/vehiclePause';
import { HoldButton, ReferenceInput } from './HoldControl';
import { CHECKS, computerHasControl, HEADING_CHANGE_LIMIT_DEG, referenceError, RPM_LIMIT, rpmPair, RUDDER_LIMIT_DEG, startBlockedReason, SURGE_LIMIT_PERCENT, wrap360 } from './preChecks';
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
  headingDeg: number | null;
  innerLoopStatus: InnerLoopStatus | null;
  // From the GCS server, which was listening before this tab was opened.
  knownMissionStatus: number | null;
  // True when Polar's own Pause caused the latest pause, so that it does not count as a lever takeover.
  wasPausedHere: () => boolean;
  onUnpause: () => void;
};

type ActuatorControlProps = {
  title: string; unit: string; limit: number; initial: number; presets: readonly number[];
  disabled: boolean; holding: boolean; onHold: (value: number) => void; onRelease: () => void;
};

function ActuatorControl({ title, unit, limit, initial, presets, disabled, holding, onHold, onRelease }: ActuatorControlProps) {
  const [text, setText] = useState(String(initial));
  const error = referenceError(text, -limit, limit, unit);
  return <div className="pre-check-form">
    <ReferenceInput title={title} unit={unit} min={-limit} max={limit} presets={presets} disabled={disabled} text={text} onText={setText} />
    <HoldButton label={error ? 'Hold to send' : `Hold to send ${Number(text)} ${unit}`} disabled={disabled || error !== null} holding={holding} onHold={() => onHold(Number(text))} onRelease={onRelease} />
    {error && <p className="loop-notice" role="alert">{error}</p>}
  </div>;
}

type InnerLoopControlProps = { disabled: boolean; holding: boolean; onHold: (surgePercent: number, headingChangeDeg: number) => void; onRelease: () => void };

function InnerLoopControl({ disabled, holding, onHold, onRelease }: InnerLoopControlProps) {
  const [surge, setSurge] = useState('0');
  const [headingChange, setHeadingChange] = useState('5');
  const error = referenceError(surge, 0, SURGE_LIMIT_PERCENT, '% surge')
    ?? referenceError(headingChange, -HEADING_CHANGE_LIMIT_DEG, HEADING_CHANGE_LIMIT_DEG, '° of heading change');
  return <div className="pre-check-form">
    <ReferenceInput title="Surge" unit="% of maximum RPM" min={0} max={SURGE_LIMIT_PERCENT} presets={[0, 15, 30]} disabled={disabled} text={surge} onText={setSurge} />
    <ReferenceInput title="Heading change" unit="°" min={-HEADING_CHANGE_LIMIT_DEG} max={HEADING_CHANGE_LIMIT_DEG} presets={[-5, 0, 5]} disabled={disabled} text={headingChange} onText={setHeadingChange} />
    <HoldButton label="Hold to run the inner loop" disabled={disabled || error !== null} holding={holding} onHold={() => onHold(Number(surge), Number(headingChange))} onRelease={onRelease} />
    {error && <p className="loop-notice" role="alert">{error}</p>}
  </div>;
}

export function PreChecksPanel({ vehicleId, link, connected, live, now, pauseStatus, headingDeg, innerLoopStatus, knownMissionStatus, wasPausedHere, onUnpause }: Props) {
  const check = usePreCheck(vehicleId, link, connected, pauseStatus, headingDeg, wasPausedHere);
  const [propellers, setPropellers] = useState<Propellers>('both');
  const { phase, references, setReferences, passed } = check;
  const releaseRudder = useCallback(() => setReferences((current) => current.rudderDeg === null ? current : { ...current, rudderDeg: null }), [setReferences]);
  const releasePropellers = useCallback(() => setReferences((current) => current.rpm === null ? current : { ...current, rpm: null }), [setReferences]);
  const releaseInnerLoop = useCallback(() => setReferences((current) => current.innerLoop === null ? current : { ...current, innerLoop: null }), [setReferences]);
  const { innerLoop } = references;
  // In a closed-loop speed mode, a moored boat would push harder and harder to reach the speed.
  const innerLoopBlocked = !innerLoopStatus ? 'The inner loop is not reporting its status.'
    : innerLoopStatus.velocityMode !== 'open_loop' || innerLoopStatus.attitudeReferenceMode !== 'attitude' ? 'Needs the inner loop in open-loop surge and heading mode. Restart the stack to go back to it.'
      : headingDeg === null ? 'The vehicle is not sending its heading.' : null;
  const missionStatus = check.missionStatus ?? knownMissionStatus;
  const blocked = startBlockedReason(connected, live, missionStatus);
  const inControl = computerHasControl(pauseStatus);
  const canSend = phase === 'on' && inControl;
  // `now` ticks once per second, so a sample can be slightly newer.
  const rpm = check.rpm && now - check.rpm.receivedAtMs < 2000 ? check.rpm.value : null;
  const rudderDeg = check.rudder && now - check.rudder.receivedAtMs < 2000 ? check.rudder.value : null;
  const rpmCommand = innerLoop ? check.rpmCommand?.value : null;
  const rudderCommandDeg = innerLoop ? check.rudderCommand?.value : null;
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
        <ActuatorControl title="Rudder angle" unit="°" limit={RUDDER_LIMIT_DEG} initial={15} presets={[-15, 0, 15]} disabled={!canSend} holding={references.rudderDeg !== null}
          onHold={(rudder) => setReferences((current) => ({ ...current, rudderDeg: rudder }))} onRelease={releaseRudder} />
        <p>Letting go leaves the rudder where it is. A positive angle must turn the boat to starboard.</p>
      </section>
      <section className="pre-check-card" aria-label="Propellers">
        <h3>Propellers</h3>
        <dl><div><dt>Port, sent / measured</dt><dd aria-label="Port RPM">{show(references.rpm?.port, 0)} / {show(rpm?.port, 0)}</dd></div>
          <div><dt>Starboard, sent / measured</dt><dd aria-label="Starboard RPM">{show(references.rpm?.starboard, 0)} / {show(rpm?.starboard, 0)}</dd></div></dl>
        <label className="pre-check-propellers">Send to<select aria-label="Propellers" value={propellers} disabled={!canSend} onChange={(event) => { const { value } = event.target; if (value === 'both' || value === 'port' || value === 'starboard') setPropellers(value); }}>
          <option value="both">Both</option><option value="port">Port only</option><option value="starboard">Starboard only</option></select></label>
        <ActuatorControl title="Propeller speed" unit="RPM" limit={RPM_LIMIT} initial={330} presets={[330, 660]} disabled={!canSend} holding={references.rpm !== null}
          onHold={(value) => setReferences((current) => ({ ...current, rpm: rpmPair(value, propellers) }))} onRelease={releasePropellers} />
        <p>Letting go brings the propellers to zero at 220 RPM per second: 3 s from 660 RPM.</p>
      </section>
      <section className="pre-check-card" aria-label="Inner loop">
        <h3>Inner loop</h3>
        <dl><div><dt>Heading, now / target</dt><dd aria-label="Heading">{show(headingDeg, 1)}° / {show(innerLoop?.headingDeg, 1)}°</dd></div>
          <div><dt>Rudder, asked / measured</dt><dd aria-label="Inner loop rudder">{show(rudderCommandDeg, 1)}° / {show(rudderDeg, 1)}°</dd></div>
          <div><dt>Port RPM, asked / measured</dt><dd aria-label="Inner loop port RPM">{show(rpmCommand?.port, 0)} / {show(rpm?.port, 0)}</dd></div>
          <div><dt>Starboard RPM, asked / measured</dt><dd aria-label="Inner loop starboard RPM">{show(rpmCommand?.starboard, 0)} / {show(rpm?.starboard, 0)}</dd></div></dl>
        <InnerLoopControl disabled={!canSend || innerLoopBlocked !== null} holding={innerLoop !== null} onRelease={releaseInnerLoop}
          onHold={(surgePercent, headingChangeDeg) => { if (headingDeg !== null) setReferences({ rpm: null, rudderDeg: null, innerLoop: { surgePercent, startHeadingDeg: headingDeg, headingDeg: wrap360(headingDeg + headingChangeDeg), startedAtMs: Date.now() } }); }} />
        {phase === 'on' && innerLoopBlocked && <p className="loop-notice">{innerLoopBlocked}</p>}
        <p>Goes through the inner loop and allocation, as in a mission. A few degrees of heading change already give a lot of rudder. Moored, the boat cannot reach the new heading, so keep it short and wait 3 s between tries: the integral only resets then.</p>
      </section>
      <section className="pre-check-card" aria-label="Checks">
        <h3>Checks</h3>
        <ul>{CHECKS.map(({ id, label }) => <li key={id} className={passed.has(id) ? 'is-passed' : ''}><span aria-hidden="true">{passed.has(id) ? '✓' : '○'}</span>{label}<span className="sr-only">{passed.has(id) ? ': passed' : ': not yet'}</span></li>)}</ul>
        <p>Polar ticks these from the sensors. The rudder direction and which lever you moved are for you to confirm.</p>
      </section>
    </div>
  </section>;
}
