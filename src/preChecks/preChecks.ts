import { isRecord } from '../vehicles/navigation';
import type { PauseStatus } from '../vehicles/vehiclePause';

// While mission_status is 9, Farol2's allocation forwards the pre-check references to the
// actuators, and every controller leaves them alone.
export const PRE_CHECK_STATUS = 9;
// Any other non-zero status lets the inner loop and allocation work as in a mission. No planner
// answers to 10, so the references come from Polar alone.
export const INNER_LOOP_CHECK_STATUS = 10;
export const isPreCheckStatus = (status: number | null) => status === PRE_CHECK_STATUS || status === INNER_LOOP_CHECK_STATUS;
// Allocation zeroes the propellers, and lets the rudder go, 0.5 s after the references stop.
export const PRE_CHECK_PERIOD_MS = 100;
export const RUDDER_LIMIT_DEG = 30;
export const RPM_LIMIT = 1000;
// Share of the maximum RPM. 45% of the magicelectric's 2200 RPM is close to RPM_LIMIT.
export const SURGE_LIMIT_PERCENT = 45;
export const HEADING_CHANGE_LIMIT_DEG = 30;

export const THRUSTER_RPM_TYPE = 'farol2_interfaces/msg/ThrusterRPM';
export const SURFACE_ANGLE_TYPE = 'farol2_interfaces/msg/ControlSurfaceAngle';
export const MISSION_STATUS_TYPE = 'std_msgs/msg/Int8';
export const VECTOR_TYPE = 'geometry_msgs/msg/Vector3';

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
    velocityReference: `/${vehicleId}/inner_loop/ref/velocity`,
    attitudeReference: `/${vehicleId}/inner_loop/ref/attitude`,
    // What Farol2 asks from the actuators.
    rpmCommand: `/${vehicleId}/allocation/rpm_command`,
    rudderCommand: `/${vehicleId}/allocation/control_surface_angle`,
  };
}

export type Propellers = 'both' | 'port' | 'starboard';
export type RpmPair = { port: number; starboard: number };
// Null means that no reference is sent for that actuator.
export type InnerLoopCheck = { surgePercent: number; startHeadingDeg: number; headingDeg: number; startedAtMs: number };
export type PreCheckReferences = { rpm: RpmPair | null; rudderDeg: number | null; innerLoop: InnerLoopCheck | null };
export const NO_REFERENCES: PreCheckReferences = { rpm: null, rudderDeg: null, innerLoop: null };

export function rpmPair(rpm: number, propellers: Propellers): RpmPair {
  return { port: propellers === 'starboard' ? 0 : rpm, starboard: propellers === 'port' ? 0 : rpm };
}

export function referenceError(text: string, min: number, max: number, unit: string): string | null {
  const value = Number(text);
  return text.trim() === '' || !Number.isFinite(value) || value < min || value > max
    ? `Enter a value from ${min} to ${max} ${unit}.` : null;
}

export const wrap360 = (deg: number) => ((deg % 360) + 360) % 360;
// Shortest turn from one heading to another; positive is to starboard.
export const headingDifference = (toDeg: number, fromDeg: number) => wrap360(toDeg - fromDeg + 180) - 180;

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
  if (missionStatus !== 0 && !isPreCheckStatus(missionStatus)) return 'A mission is active. Press Stop first.';
  return null;
}

export type CheckId = 'control' | 'rudderStarboard' | 'rudderPort' | 'rpmPort' | 'rpmStarboard' | 'surge' | 'heading' | 'turn' | 'takeover' | 'handback';
export const CHECKS: readonly { id: CheckId; label: string }[] = [
  { id: 'control', label: 'The computer has control' },
  { id: 'rudderStarboard', label: 'Rudder follows to starboard (+)' },
  { id: 'rudderPort', label: 'Rudder follows to port (−)' },
  { id: 'rpmPort', label: 'Port propeller follows' },
  { id: 'rpmStarboard', label: 'Starboard propeller follows' },
  { id: 'surge', label: 'Surge command turns both propellers' },
  { id: 'heading', label: 'Heading command turns the rudder the right way' },
  { id: 'turn', label: 'The boat turns to the new heading (under way)' },
  { id: 'takeover', label: 'A lever takes control' },
  { id: 'handback', label: 'The computer takes it back' },
];

const rudderFollows = (referenceDeg: number, angleDeg: number) => Math.abs(referenceDeg) >= 5 && Math.abs(angleDeg - referenceDeg) <= 3;
const rpmFollows = (reference: number, rpm: number) => Math.abs(reference) >= 100 && Math.abs(rpm - reference) <= Math.max(50, Math.abs(reference) * .1);

export type Measurements = {
  rpm: RpmPair | null; rudderDeg: number | null; headingDeg: number | null;
  // From Farol2, and only when newer than the start of the inner-loop check.
  rpmCommand: RpmPair | null; rudderCommandDeg: number | null;
};

// Which checks the latest measurements prove, while the computer has control.
export function passedChecks(references: PreCheckReferences, { rpm, rudderDeg, headingDeg, rpmCommand, rudderCommandDeg }: Measurements): CheckId[] {
  const passed: CheckId[] = ['control'];
  if (references.rudderDeg !== null && rudderDeg !== null && rudderFollows(references.rudderDeg, rudderDeg)) {
    passed.push(references.rudderDeg > 0 ? 'rudderStarboard' : 'rudderPort');
  }
  if (references.rpm && rpm) {
    if (rpmFollows(references.rpm.port, rpm.port)) passed.push('rpmPort');
    if (rpmFollows(references.rpm.starboard, rpm.starboard)) passed.push('rpmStarboard');
  }
  const { innerLoop } = references;
  if (innerLoop) {
    if (innerLoop.surgePercent > 0 && rpm && rpmCommand && rpmFollows(rpmCommand.port, rpm.port) && rpmFollows(rpmCommand.starboard, rpm.starboard)) passed.push('surge');
    if (headingDeg !== null) {
      const errorDeg = headingDifference(innerLoop.headingDeg, headingDeg);
      // The driver limits the rudder, so it cannot follow a larger command.
      const reachableDeg = rudderCommandDeg === null ? null : Math.max(-RUDDER_LIMIT_DEG, Math.min(RUDDER_LIMIT_DEG, rudderCommandDeg));
      if (Math.abs(errorDeg) >= 2 && reachableDeg !== null && rudderDeg !== null && reachableDeg * errorDeg > 0 && rudderFollows(reachableDeg, rudderDeg)) passed.push('heading');
      if (Math.abs(headingDifference(innerLoop.headingDeg, innerLoop.startHeadingDeg)) >= 5 && Math.abs(errorDeg) <= 2) passed.push('turn');
    }
  }
  return passed;
}

// A vehicle without a pause, as in simulation, is always driven by the computer.
export const computerHasControl = (pauseStatus: PauseStatus | null) => pauseStatus === 'unpaused' || pauseStatus === null;
