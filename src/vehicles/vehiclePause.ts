import { isRecord } from './navigation';

export const PAUSE_STATUS_TYPE = 'std_msgs/msg/Bool';
// Paused: the thruster driver ignores Farol2, and the boat's levers can drive.
// The driver only publishes changes, so the state is unknown until the first one.
export type PauseStatus = 'paused' | 'unpaused' | 'unknown';
export type PauseTopic = { id: string; topic: string };
export type PauseCommandResult = { success: boolean; message: string };

export function pauseTopics(values: unknown, ids: ReadonlySet<string>): PauseTopic[] {
  if (!isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)
    || values.topics.length !== values.types.length) return [];
  const result: PauseTopic[] = [];
  for (let index = 0; index < values.topics.length; index++) {
    const topic: unknown = values.topics[index];
    const type: unknown = values.types[index];
    if (typeof topic !== 'string' || (type !== PAUSE_STATUS_TYPE && type !== 'std_msgs/Bool')) continue;
    const match = /^\/([^/]+)\/pause_status$/.exec(topic);
    if (match && ids.has(match[1]) && !result.some((entry) => entry.topic === topic)) result.push({ id: match[1], topic });
  }
  return result;
}

// Farol2 listens to pause_status on every vehicle, so the topic alone does not mean that a vehicle
// can pause: the thruster driver, which owns the pause, also offers the unpause service.
export function pausableTopics(topics: PauseTopic[], values: unknown): PauseTopic[] {
  if (!isRecord(values) || !Array.isArray(values.services)) return [];
  const services = new Set<unknown>(values.services);
  return topics.filter(({ id }) => services.has(`/${id}/unpause`));
}

export function parsePauseStatus(value: unknown): 'paused' | 'unpaused' | null {
  if (!isRecord(value) || typeof value.data !== 'boolean') return null;
  return value.data ? 'paused' : 'unpaused';
}
