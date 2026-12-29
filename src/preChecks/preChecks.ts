import { isRecord } from '../vehicles/navigation';
import type { PauseStatus } from '../vehicles/vehiclePause';

// While mission_status is 9, Farol2's allocation forwards the pre-check references to the
// actuators, and every controller leaves them alone.
export const PRE_CHECK_STATUS = 9;
// Allocation zeroes the propellers, and lets the rudder go, 0.5 s after the references stop.
export const PRE_CHECK_PERIOD_MS = 100;
export const RUDDER_LIMIT_DEG = 30;
export const RPM_LIMIT = 1000;

export const THRUSTER_RPM_TYPE = 'farol2_interfaces/msg/ThrusterRPM';
export const SURFACE_ANGLE_TYPE = 'farol2_interfaces/msg/ControlSurfaceAngle';
export const MISSION_STATUS_TYPE = 'std_msgs/msg/Int8';

export function supportsPreChecks(vehicleId: string): boolean {
  return /^magicelectric\d*$/.test(vehicleId);
}

export function preCheckTopics(vehicleId: string) {
  return {
    rpmReference: `/${vehicleId}/allocation/pre_check/rpm`,
    rudderReference: `/${vehicleId}/allocation/pre_check/control_surface_angle`,
    missionStatus: `/${vehicleId}/mission_status`,
    rpm: `/${vehicleId}/sensor/thruster_rpm`,
    rudder: `/${vehicleId}/sensor/control_surface_angle`,
  };
}

export type Propellers = 'both' | 'port' | 'starboard';
export type RpmPair = { port: number; starboard: number };
// Null means that no reference is sent for that actuator.
export type PreCheckReferences = { rpm: RpmPair | null; rudderDeg: number | null };
export const NO_REFERENCES: PreCheckReferences = { rpm: null, rudderDeg: null };

export function rpmPair(rpm: number, propellers: Propellers): RpmPair {
  return { port: propellers === 'starboard' ? 0 : rpm, starboard: propellers === 'port' ? 0 : rpm };
}

export function referenceError(text: string, limit: number, unit: string): string | null {
  const value = Number(text);
  return text.trim() === '' || !Number.isFinite(value) || Math.abs(value) > limit
    ? `Enter a value from -${limit} to ${limit} ${unit}.` : null;
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function parseThrusterRpm(input: unknown): RpmPair | null {
  if (!isRecord(input) || !Array.isArray(input.rpm) || input.rpm.length !== 2) return null;
  const port: unknown = input.rpm[0], starboard: unknown = input.rpm[1];
  return finite(port) && finite(starboard) ? { port, starboard } : null;
}

export function parseRudderAngle(input: unknown): number | null {
  if (!isRecord(input) || !Array.isArray(input.angle) || input.angle.length !== 1) return null;
  const angleDeg: unknown = input.angle[0];
  return finite(angleDeg) ? angleDeg : null;
}

// The topic only exists on a Farol2 that has the pre-check mode, once its allocation subscribes to it.
export function hasSubscriber(values: unknown): boolean {
  return isRecord(values) && Array.isArray(values.subscribers) && values.subscribers.length > 0;
}

export function startBlockedReason(connected: boolean, live: boolean, missionStatus: number | null): string | null {
  if (!connected) return 'Connect to ROS first.';
  if (!live) return 'The vehicle is not sending navigation data.';
  if (missionStatus === null) return 'Mission status is unknown. Press Stop first.';
  if (missionStatus !== 0 && missionStatus !== PRE_CHECK_STATUS) return 'A mission is active. Press Stop first.';
  return null;
}

export type CheckId = 'control' | 'rudderStarboard' | 'rudderPort' | 'rpmPort' | 'rpmStarboard' | 'takeover' | 'handback';
export const CHECKS: readonly { id: CheckId; label: string }[] = [
  { id: 'control', label: 'The computer has control' },
  { id: 'rudderStarboard', label: 'Rudder follows to starboard (+)' },
  { id: 'rudderPort', label: 'Rudder follows to port (−)' },
  { id: 'rpmPort', label: 'Port propeller follows' },
  { id: 'rpmStarboard', label: 'Starboard propeller follows' },
  { id: 'takeover', label: 'A lever takes control' },
  { id: 'handback', label: 'The computer takes it back' },
];

const rudderFollows = (referenceDeg: number, angleDeg: number) => Math.abs(referenceDeg) >= 5 && Math.abs(angleDeg - referenceDeg) <= 3;
const rpmFollows = (reference: number, rpm: number) => Math.abs(reference) >= 100 && Math.abs(rpm - reference) <= Math.max(50, Math.abs(reference) * .1);

// Which checks the latest measurements prove, while the computer has control.
export function passedChecks(references: PreCheckReferences, rpm: RpmPair | null, rudderDeg: number | null): CheckId[] {
  const passed: CheckId[] = ['control'];
  if (references.rudderDeg !== null && rudderDeg !== null && rudderFollows(references.rudderDeg, rudderDeg)) {
    passed.push(references.rudderDeg > 0 ? 'rudderStarboard' : 'rudderPort');
  }
  if (references.rpm && rpm) {
    if (rpmFollows(references.rpm.port, rpm.port)) passed.push('rpmPort');
    if (rpmFollows(references.rpm.starboard, rpm.starboard)) passed.push('rpmStarboard');
  }
  return passed;
}

// A vehicle without a pause, as in simulation, is always driven by the computer.
export const computerHasControl = (pauseStatus: PauseStatus | null) => pauseStatus === 'unpaused' || pauseStatus === null;
