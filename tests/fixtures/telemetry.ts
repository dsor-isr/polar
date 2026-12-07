import type { LoopStatus } from '../../shared/telemetry';

export const loopStatusFixture: LoopStatus = {
  velocity_mode: 'velocity_water_3d', attitude_mode: 'attitude', attitude_reference_mode: 'attitude', vertical_mode: 'depth', vertical_reason: 'Depth reference active',
  source: ['surge', 'sway', 'depth', 'roll', 'pitch', 'yaw'], active: [true, false, true, true, true, true],
  reason: ['PID active', 'No fresh reference', 'PID active', 'PID active', 'PID active', 'PID active'], rpm_active: false, rpm_reason: 'Closed-loop control',
};
