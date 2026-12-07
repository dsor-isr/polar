export const loopChannels = [
  { id: 'surge', title: 'Surge · u', unit: 'm/s', angular: false },
  { id: 'sway', title: 'Sway · v', unit: 'm/s', angular: false },
  { id: 'heave', title: 'Heave · w', unit: 'm/s', angular: false },
  { id: 'depth', title: 'Depth', unit: 'm', angular: false },
  { id: 'altitude', title: 'Altitude', unit: 'm', angular: false },
  { id: 'roll', title: 'Roll · φ', unit: '°', angular: true },
  { id: 'pitch', title: 'Pitch · θ', unit: '°', angular: true },
  { id: 'yaw', title: 'Heading · ψ', unit: '°', angular: true },
  { id: 'roll_rate', title: 'Roll rate · p', unit: '°/s', angular: true },
  { id: 'pitch_rate', title: 'Pitch rate · q', unit: '°/s', angular: true },
  { id: 'yaw_rate', title: 'Yaw rate · r', unit: '°/s', angular: true },
] as const;
export type LoopChannel = typeof loopChannels[number]['id'];
export type TelemetryConfig = { retentionSeconds: number; rosbridgeUrl: string };
export type CollectorState = 'connecting' | 'connected' | 'disconnected';
export type LoopStatus = {
  velocity_mode: string; attitude_mode: string; attitude_reference_mode: string;
  vertical_mode: string; vertical_reason: string;
  source: string[]; active: boolean[]; reason: string[]; rpm_active: boolean; rpm_reason: string;
};
export type PlotSample = {
  sequence: number; receivedAtMs: number; stampMs: number | null;
  state: number | null; reference: number | null; startsSegment: boolean;
};
export type ChannelHistory = { channel: LoopChannel; available: boolean; samples: PlotSample[] };
export type TelemetrySnapshot = {
  generation: string; cursor: number; reset: boolean; nowMs: number; config: TelemetryConfig;
  connection: CollectorState; limited: boolean;
  status: { receivedAtMs: number; value: LoopStatus } | null; channels: ChannelHistory[];
};
export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
export function isLoopChannel(value: string): value is LoopChannel {
  return loopChannels.some((channel) => channel.id === value);
}
export function validTelemetryConfig(value: unknown): value is TelemetryConfig {
  if (!isRecord(value) || !Number.isInteger(value.retentionSeconds)
    || Number(value.retentionSeconds) < 30 || Number(value.retentionSeconds) > 3600 || typeof value.rosbridgeUrl !== 'string') return false;
  try {
    const url = new URL(value.rosbridgeUrl);
    return ['ws:', 'wss:'].includes(url.protocol) && !!url.hostname && !url.username && !url.password && !url.hash;
  } catch { return false; }
}
export function parseLoopStatus(value: unknown): LoopStatus | null {
  if (!isRecord(value)) return null;
  const text = (input: unknown): input is string => typeof input === 'string' && input.length <= 500;
  if (![value.velocity_mode, value.attitude_mode, value.attitude_reference_mode, value.vertical_mode, value.vertical_reason, value.rpm_reason].every(text)
    || !Array.isArray(value.source) || value.source.length !== 6 || !value.source.every(text)
    || !Array.isArray(value.reason) || value.reason.length !== 6 || !value.reason.every(text)
    || !Array.isArray(value.active) || value.active.length !== 6 || !value.active.every((entry) => typeof entry === 'boolean')
    || typeof value.rpm_active !== 'boolean') return null;
  return { velocity_mode: String(value.velocity_mode), attitude_mode: String(value.attitude_mode), attitude_reference_mode: String(value.attitude_reference_mode),
    vertical_mode: String(value.vertical_mode), vertical_reason: String(value.vertical_reason), source: value.source, active: value.active,
    reason: value.reason, rpm_active: value.rpm_active, rpm_reason: String(value.rpm_reason) };
}
export function isTelemetrySnapshot(value: unknown): value is TelemetrySnapshot {
  if (!isRecord(value) || typeof value.generation !== 'string' || !Number.isSafeInteger(value.cursor) || Number(value.cursor) < 0 || typeof value.reset !== 'boolean'
    || typeof value.nowMs !== 'number' || !Number.isFinite(value.nowMs) || !validTelemetryConfig(value.config)
    || !['connecting', 'connected', 'disconnected'].includes(String(value.connection)) || typeof value.limited !== 'boolean'
    || !Array.isArray(value.channels) || value.channels.length !== loopChannels.length) return false;
  if (value.status !== null && (!isRecord(value.status) || typeof value.status.receivedAtMs !== 'number' || !Number.isFinite(value.status.receivedAtMs) || !parseLoopStatus(value.status.value))) return false;
  if (new Set(value.channels.map((entry: unknown) => isRecord(entry) ? entry.channel : null)).size !== loopChannels.length) return false;
  const finite = (input: unknown) => typeof input === 'number' && Number.isFinite(input);
  return value.channels.every((entry) => isRecord(entry) && typeof entry.channel === 'string' && isLoopChannel(entry.channel)
    && typeof entry.available === 'boolean' && Array.isArray(entry.samples) && entry.samples.every((sample) => isRecord(sample)
      && Number.isInteger(sample.sequence) && finite(sample.receivedAtMs) && (sample.stampMs === null || finite(sample.stampMs))
      && ['state', 'reference'].every((key) => sample[key] === null || finite(sample[key])) && typeof sample.startsSegment === 'boolean'));
}
