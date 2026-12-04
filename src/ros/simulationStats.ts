import { isRecord } from '../vehicles/navigation';

export const SIMULATION_STATS_TOPIC = '/simulation/stats';
export const SIMULATION_STATS_TYPE = 'diagnostic_msgs/msg/DiagnosticArray';

export type SimulationStats = { realTimeFactor: number; physicsHz: number; renderFps: number };
export type SimulationStatsSample = { stats: SimulationStats; receivedAtMs: number };

export function hasSimulationStatsTopic(values: unknown): boolean {
  if (!isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)
    || values.topics.length !== values.types.length) return false;
  const index = values.topics.indexOf(SIMULATION_STATS_TOPIC);
  return index >= 0 && (values.types[index] === SIMULATION_STATS_TYPE || values.types[index] === 'diagnostic_msgs/DiagnosticArray');
}

// Farol-Isaac publishes these rates as string-valued diagnostics once per second.
export function parseSimulationStats(message: unknown): SimulationStats | null {
  if (!isRecord(message) || !Array.isArray(message.status)) return null;
  const matches = message.status.filter((entry: unknown) => isRecord(entry) && entry.name === 'farol_isaac/performance');
  if (matches.length !== 1) return null;
  const performance: unknown = matches[0];
  if (!isRecord(performance) || !Array.isArray(performance.values)) return null;
  const values = performance.values;
  const readRate = (key: string): number | null => {
    const entries = values.filter((entry: unknown) => isRecord(entry) && entry.key === key);
    if (entries.length !== 1) return null;
    const entry: unknown = entries[0];
    if (!isRecord(entry) || typeof entry.value !== 'string' || entry.value.trim() === '') return null;
    const value = Number(entry.value);
    return Number.isFinite(value) && value >= 0 ? value : null;
  };
  const realTimeFactor = readRate('real_time_factor');
  const physicsHz = readRate('physics_hz');
  const renderFps = readRate('render_fps');
  return realTimeFactor === null || physicsHz === null || renderFps === null ? null : { realTimeFactor, physicsHz, renderFps };
}
