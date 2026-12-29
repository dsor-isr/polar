import { useCallback, useEffect, useRef, useState } from 'react';
import { parseMissionStatus } from '../../shared/pathFollowing';
import type { RosbridgeConnection } from '../ros/rosbridge';
import type { PauseStatus } from '../vehicles/vehiclePause';
import {
  computerHasControl, hasSubscriber, INNER_LOOP_CHECK_STATUS, isPreCheckStatus, MISSION_STATUS_TYPE, NO_REFERENCES, parseRudderAngle, parseThrusterRpm, passedChecks,
  PRE_CHECK_PERIOD_MS, PRE_CHECK_STATUS, preCheckTopics, SURFACE_ANGLE_TYPE, THRUSTER_RPM_TYPE, VECTOR_TYPE,
} from './preChecks';
import type { CheckId, PreCheckReferences, RpmPair } from './preChecks';

export type PreCheckLink = Pick<RosbridgeConnection, 'advertise' | 'publish' | 'subscribe' | 'callService'>;
type Feedback<T> = { value: T; receivedAtMs: number };

export function usePreCheck(vehicleId: string, link: PreCheckLink, connected: boolean, pauseStatus: PauseStatus | null, headingDeg: number | null, wasPausedHere: () => boolean) {
  const [phase, setPhase] = useState<'off' | 'starting' | 'on'>('off');
  const [references, setReferences] = useState<PreCheckReferences>(NO_REFERENCES);
  const [missionStatus, setMissionStatus] = useState<number | null>(null);
  const [rpm, setRpm] = useState<Feedback<RpmPair> | null>(null);
  const [rudder, setRudder] = useState<Feedback<number> | null>(null);
  const [rpmCommand, setRpmCommand] = useState<Feedback<RpmPair> | null>(null);
  const [rudderCommand, setRudderCommand] = useState<Feedback<number> | null>(null);
  const [passed, setPassed] = useState<ReadonlySet<CheckId>>(new Set());
  const [takeovers, setTakeovers] = useState(0);
  const [notice, setNotice] = useState<string | null>(null);
  const referencesRef = useRef(references);
  const missionStatusRef = useRef(missionStatus);
  const rudderDegRef = useRef<number | null>(null);
  const previousPauseRef = useRef(pauseStatus);
  referencesRef.current = references;

  const end = useCallback((reason: string | null) => {
    setPhase('off');
    setReferences(NO_REFERENCES);
    setNotice(reason);
  }, []);

  useEffect(() => {
    if (!connected) return;
    missionStatusRef.current = null;
    rudderDegRef.current = null;
    const topics = preCheckTopics(vehicleId);
    const cleanups: (() => void)[] = [];
    try {
      link.advertise(topics.missionStatus, MISSION_STATUS_TYPE);
      cleanups.push(link.subscribe(topics.missionStatus, MISSION_STATUS_TYPE, (msg) => {
        const status = parseMissionStatus(msg);
        if (status !== null) { missionStatusRef.current = status; setMissionStatus(status); }
      }));
      cleanups.push(link.subscribe(topics.rpm, THRUSTER_RPM_TYPE, (msg) => {
        const value = parseThrusterRpm(msg);
        if (value) setRpm({ value, receivedAtMs: Date.now() });
      }));
      cleanups.push(link.subscribe(topics.rudder, SURFACE_ANGLE_TYPE, (msg) => {
        const value = parseRudderAngle(msg);
        if (value !== null) { rudderDegRef.current = value; setRudder({ value, receivedAtMs: Date.now() }); }
      }));
      cleanups.push(link.subscribe(topics.rpmCommand, THRUSTER_RPM_TYPE, (msg) => {
        const value = parseThrusterRpm(msg);
        if (value) setRpmCommand({ value, receivedAtMs: Date.now() });
      }));
      cleanups.push(link.subscribe(topics.rudderCommand, SURFACE_ANGLE_TYPE, (msg) => {
        const value = parseRudderAngle(msg);
        if (value !== null) setRudderCommand({ value, receivedAtMs: Date.now() });
      }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Could not open the pre-check topics.');
    }
    return () => {
      for (const cleanup of cleanups) cleanup();
      setMissionStatus(null); setRpm(null); setRudder(null); setRpmCommand(null); setRudderCommand(null);
    };
  }, [connected, link, vehicleId]);

  const start = async () => {
    setPhase('starting');
    setNotice(null);
    try {
      const subscribers = await link.callService('/rosapi/subscribers', 'rosapi_msgs/srv/Subscribers', { topic: preCheckTopics(vehicleId).rpmReference });
      if (!hasSubscriber(subscribers)) throw new Error('The Farol2 on this vehicle has no pre-check mode. Update it first.');
      // Only leave 'starting': the check may have been ended while waiting for the answer.
      setPhase((current) => current === 'starting' ? 'on' : current);
    } catch (error) {
      end(error instanceof Error ? error.message : 'Could not start the pre-check.');
    }
  };

  // Everything that drives the vehicle lives here, so leaving the tab for any reason also ends the pre-check.
  useEffect(() => {
    if (phase !== 'on' || !connected) return;
    const topics = preCheckTopics(vehicleId);
    let confirmed = false;
    let sentRpm = false, sentRudder = false, sentInnerLoop = false;
    const startedAtMs = Date.now();
    const send = () => {
      if (isPreCheckStatus(missionStatusRef.current)) confirmed = true;
      else if (confirmed) { end('Ended: the vehicle left the pre-check mode.'); return; }
      else if (Date.now() - startedAtMs > 2000) { end('The pre-check mode did not start.'); return; }
      const current = referencesRef.current;
      try {
        // After a release, one last message stops the actuator now instead of when allocation times out:
        // zero RPM, and the angle the rudder already has.
        const rpm = current.rpm ?? (sentRpm ? { port: 0, starboard: 0 } : null);
        const rudderDeg = current.rudderDeg ?? (sentRudder ? rudderDegRef.current : null);
        if (rpm) link.publish(topics.rpmReference, THRUSTER_RPM_TYPE, { rpm: [rpm.port, rpm.starboard] });
        if (rudderDeg !== null) link.publish(topics.rudderReference, SURFACE_ANGLE_TYPE, { angle: [rudderDeg] });
        if (current.innerLoop) {
          link.publish(topics.velocityReference, VECTOR_TYPE, { x: current.innerLoop.surgePercent / 100, y: 0, z: 0 });
          link.publish(topics.attitudeReference, VECTOR_TYPE, { x: 0, y: 0, z: current.innerLoop.headingDeg });
          if (!sentInnerLoop) link.publish(topics.missionStatus, MISSION_STATUS_TYPE, { data: INNER_LOOP_CHECK_STATUS });
        } else if (sentInnerLoop) {
          // The inner loop keeps a reference for 2 s. Leaving its status stops it now, and so does a zero surge.
          link.publish(topics.missionStatus, MISSION_STATUS_TYPE, { data: PRE_CHECK_STATUS });
          link.publish(topics.velocityReference, VECTOR_TYPE, { x: 0, y: 0, z: 0 });
        }
        sentInnerLoop = current.innerLoop !== null;
        sentRpm = current.rpm !== null;
        sentRudder = current.rudderDeg !== null;
      } catch (error) {
        end(error instanceof Error ? error.message : 'Could not send the references.');
      }
    };
    const stop = () => {
      // Never stop a mission that took over from the pre-check.
      if (confirmed && !isPreCheckStatus(missionStatusRef.current)) return;
      try { link.publish(topics.missionStatus, MISSION_STATUS_TYPE, { data: 0 }); }
      catch { /* Disconnected: the vehicle stops on its own once the references stop. */ }
    };
    // Browsers slow down timers in a hidden page, which would make the references come and go.
    const endWhenHidden = () => { if (document.visibilityState === 'hidden') end('Ended: Polar was hidden.'); };
    try { link.publish(topics.missionStatus, MISSION_STATUS_TYPE, { data: PRE_CHECK_STATUS }); }
    catch (error) { end(error instanceof Error ? error.message : 'Could not start the pre-check.'); return; }
    const timer = setInterval(send, PRE_CHECK_PERIOD_MS);
    document.addEventListener('visibilitychange', endWhenHidden);
    window.addEventListener('pagehide', stop);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', endWhenHidden);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [phase, connected, end, link, vehicleId]);

  useEffect(() => {
    if (!connected && phase !== 'off') end('Ended: the connection was lost. Check that the propellers stopped.');
  }, [connected, phase, end]);

  useEffect(() => {
    const previous = previousPauseRef.current;
    previousPauseRef.current = pauseStatus;
    if (phase !== 'on' || previous === pauseStatus) return;
    if (pauseStatus === 'paused' && previous === 'unpaused') {
      // Drop the references, so that nothing moves by itself when the computer gets control back.
      setReferences(NO_REFERENCES);
      if (wasPausedHere()) return;
      setTakeovers((count) => count + 1);
      setPassed((current) => new Set(current).add('takeover'));
    } else if (pauseStatus === 'unpaused' && previous === 'paused') {
      setPassed((current) => current.has('takeover') ? new Set(current).add('handback') : current);
    }
  }, [pauseStatus, phase, wasPausedHere]);

  useEffect(() => {
    if (phase !== 'on' || !computerHasControl(pauseStatus)) return;
    // The first commands after pressing can still belong to what ran before.
    const newerThanMs = (references.innerLoop?.startedAtMs ?? 0) + 500;
    const found = passedChecks(references, {
      rpm: rpm?.value ?? null, rudderDeg: rudder?.value ?? null, headingDeg,
      rpmCommand: rpmCommand && rpmCommand.receivedAtMs > newerThanMs ? rpmCommand.value : null,
      rudderCommandDeg: rudderCommand && rudderCommand.receivedAtMs > newerThanMs ? rudderCommand.value : null,
    });
    setPassed((current) => found.every((id) => current.has(id)) ? current : new Set([...current, ...found]));
  }, [phase, pauseStatus, references, rpm, rudder, headingDeg, rpmCommand, rudderCommand]);

  return { phase, references, setReferences, missionStatus, rpm, rudder, rpmCommand, rudderCommand, passed, takeovers, notice, start, end };
}
