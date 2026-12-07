import { isRecord } from './navigation.js';

export const referenceChannels = {
  velocity: ['surge', 'sway', 'heave'],
  attitude: ['roll', 'pitch', 'yaw'],
  angular_velocity: ['roll_rate', 'pitch_rate', 'yaw_rate'],
  depth: ['depth'],
  altitude: ['altitude'],
} as const;

export type ReferenceKind = keyof typeof referenceChannels;
export type ReferenceChannel = (typeof referenceChannels)[ReferenceKind][number];
export type ReferenceValues = Partial<Record<ReferenceChannel, number>>;
export type InnerLoopReferences = Partial<Record<ReferenceChannel, { value: number; receivedAtMs: number }>>;
export type InnerLoopStatus = {
  velocityMode: 'velocity_ground_2d' | 'velocity_ground_3d' | 'velocity_water_2d' | 'velocity_water_3d' | 'survey_speed_ground' | 'open_loop';
  attitudeReferenceMode: 'attitude' | 'survey_course_ground';
};

function referenceNumber(value: unknown): number | undefined {
  if (value === null || value === 'NaN') return NaN;
  return typeof value === 'number' && (Number.isFinite(value) || Number.isNaN(value)) ? value : undefined;
}

// Farol2's reference vectors use body x/y/z, degrees, and degrees/s.
// Its altitude reference is clearance above the seabed (NavigationState.altimeter).
export function parseReference(kind: ReferenceKind, message: unknown): ReferenceValues | null {
  if (!isRecord(message)) return null;
  const channels = referenceChannels[kind];
  const values = channels.length === 1 ? [message.data] : [message.x, message.y, message.z];
  const result: ReferenceValues = {};
  for (let index = 0; index < channels.length; index++) {
    const value = referenceNumber(values[index]);
    if (value === undefined) return null;
    result[channels[index]] = value;
  }
  return result;
}

export function parseInnerLoopStatus(message: unknown): InnerLoopStatus | null {
  if (!isRecord(message)) return null;
  const velocityMode = message.velocity_mode;
  const attitudeReferenceMode = message.attitude_reference_mode;
  if (velocityMode !== 'velocity_ground_2d' && velocityMode !== 'velocity_ground_3d'
    && velocityMode !== 'velocity_water_2d' && velocityMode !== 'velocity_water_3d'
    && velocityMode !== 'survey_speed_ground' && velocityMode !== 'open_loop') return null;
  if (attitudeReferenceMode !== 'attitude' && attitudeReferenceMode !== 'survey_course_ground') return null;
  return { velocityMode, attitudeReferenceMode };
}
