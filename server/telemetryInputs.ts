import { parseNavigationState } from '../src/vehicles/navigation.js';
import type { NavigationState } from '../src/vehicles/navigation.js';
import { parseReference, referenceChannels } from '../src/vehicles/innerLoopReferences.js';
import type { InnerLoopReferences, ReferenceKind } from '../src/vehicles/innerLoopReferences.js';
import { loopChannels } from '../shared/telemetry.js';
import type { LoopChannel, LoopStatus } from '../shared/telemetry.js';
import type { TelemetryBuffer } from './telemetryBuffer.js';

type Inputs = {
  navigation: { value: NavigationState; receivedAtMs: number } | null;
  references: InnerLoopReferences;
  status: { value: LoopStatus; receivedAtMs: number } | null;
  hadValues: boolean;
};

// Sample the latest independent state/reference streams at a bounded host rate.
// These pairs share a host reception timeline; they are not synchronized PID debug.
export class TelemetryInputs {
  private vehicles = new Map<string, Inputs>();
  constructor(private readonly buffer: TelemetryBuffer) {}
  clear() { this.vehicles.clear(); }
  private vehicle(id: string) {
    let value = this.vehicles.get(id);
    if (!value) { value = { navigation: null, references: {}, status: null, hadValues: false }; this.vehicles.set(id, value); }
    return value;
  }
  navigation(id: string, input: unknown, nowMs = Date.now()) {
    const value = parseNavigationState(input);
    if (!value) return;
    const vehicle = this.vehicle(id);
    const previous = vehicle.navigation?.value;
    if (previous && (value.header.stamp.sec < previous.header.stamp.sec
      || value.header.stamp.sec === previous.header.stamp.sec && value.header.stamp.nanosec < previous.header.stamp.nanosec
      || value.header.frame_id !== previous.header.frame_id)) {
      this.buffer.breakTraces(id); vehicle.references = {};
    }
    vehicle.navigation = { value, receivedAtMs: nowMs };
  }
  reference(id: string, kind: ReferenceKind, input: unknown, nowMs = Date.now()) {
    const values = parseReference(kind, input);
    if (!values) return;
    const vehicle = this.vehicle(id);
    for (const channel of referenceChannels[kind]) vehicle.references[channel] = { value: values[channel]!, receivedAtMs: nowMs };
  }
  status(id: string, value: LoopStatus, nowMs = Date.now()) { this.vehicle(id).status = { value, receivedAtMs: nowMs }; }
  remove(id: string, kind: ReferenceKind | 'navigation' | 'status') {
    const vehicle = this.vehicles.get(id);
    if (!vehicle) return;
    if (kind === 'navigation' || kind === 'status') vehicle[kind] = null;
    else for (const channel of referenceChannels[kind]) delete vehicle.references[channel];
  }
  sample(nowMs = Date.now()) {
    const finite = (value: number | undefined): number | null => value !== undefined && Number.isFinite(value) ? value : null;
    for (const [id, input] of this.vehicles) {
      const nav = input.navigation && nowMs - input.navigation.receivedAtMs < 1500 ? input.navigation.value : null;
      const status = input.status && nowMs - input.status.receivedAtMs < 5000 ? input.status.value : null;
      const mode = status?.velocity_mode;
      const linearModeKnown = mode === 'velocity_ground_2d' || mode === 'velocity_ground_3d' || mode === 'velocity_water_2d' || mode === 'velocity_water_3d';
      const velocity = mode === 'velocity_ground_2d' || mode === 'velocity_ground_3d' ? nav?.velocity_over_ground
        : mode === 'velocity_water_2d' || mode === 'velocity_water_3d' ? nav?.velocity_through_water : null;
      const states: Record<LoopChannel, number | undefined> = {
        surge: mode === 'survey_speed_ground' ? (nav ? Math.abs(nav.speed_over_ground) : undefined) : velocity?.x,
        sway: velocity?.y, heave: velocity?.z, depth: nav?.depth, altitude: nav?.altimeter,
        roll: nav?.attitude.roll, pitch: nav?.attitude.pitch,
        yaw: status?.attitude_reference_mode === 'survey_course_ground' ? nav?.course_over_ground : nav?.attitude.yaw,
        roll_rate: nav?.angular_velocity.x, pitch_rate: nav?.angular_velocity.y, yaw_rate: nav?.angular_velocity.z,
      };
      const samples = loopChannels.map(({ id: channel }) => {
        const ref = input.references[channel];
        // A raw open-loop RPM fraction is not comparable with a speed in m/s.
        const interpretable = !['surge', 'sway', 'heave'].includes(channel) || linearModeKnown || mode === 'survey_speed_ground' && channel === 'surge';
        const reference = ref && nowMs - ref.receivedAtMs < 5000 && interpretable ? finite(ref.value) : null;
        return { channel, state: finite(states[channel]), reference };
      });
      const hasValues = samples.some((sample) => sample.state !== null || sample.reference !== null);
      if (hasValues || input.hadValues) for (const sample of samples) {
        // Navigation already carries degrees/degrees per second; do not convert twice.
        this.buffer.addValues(id, sample.channel, { state: sample.state, reference: sample.reference,
          stampMs: nav ? nav.header.stamp.sec * 1000 + nav.header.stamp.nanosec / 1e6 : null }, nowMs);
      }
      input.hadValues = hasValues;
      if (!hasValues && !status && !nav) this.vehicles.delete(id);
    }
  }
}
