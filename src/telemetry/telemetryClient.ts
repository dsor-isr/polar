import { isRecord, validTelemetryConfig } from '../../shared/telemetry';
import type { LoopChannel, TelemetryConfig } from '../../shared/telemetry';
import { isPidParameters, parsePidResult } from '../../shared/pidTuning';
import type { PidParameters, PidResult, PidUpdate } from '../../shared/pidTuning';

export async function readTelemetryConfig(signal?: AbortSignal): Promise<TelemetryConfig> {
  const response = await fetch('/api/telemetry/config', { signal });
  const input: unknown = await response.json();
  if (!response.ok || !validTelemetryConfig(input)) throw new Error('Could not load GCS telemetry settings.');
  return input;
}
export async function saveTelemetryConfig(config: TelemetryConfig): Promise<void> {
  const response = await fetch('/api/telemetry/config', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(config) });
  if (!response.ok) throw new Error('Could not save GCS telemetry settings. Please try again.');
}

async function pidResponse(response: Response): Promise<unknown> {
  const input: unknown = await response.json();
  if (!response.ok) throw new Error(isRecord(input) && typeof input.error === 'string' ? input.error : 'GCS PID request failed.');
  return input;
}
export async function readPidParameters(vehicleId: string, channel: LoopChannel, generation: string, signal?: AbortSignal): Promise<PidParameters> {
  const response = await fetch(`/api/telemetry/vehicles/${encodeURIComponent(vehicleId)}/pid/${channel}?generation=${encodeURIComponent(generation)}`, { signal });
  const input = await pidResponse(response);
  if (!isPidParameters(input)) throw new Error('Invalid PID parameters received from the GCS.');
  return input;
}
export async function applyPidParameters(vehicleId: string, channel: LoopChannel, parameters: PidUpdate): Promise<PidResult> {
  try {
    const response = await fetch(`/api/telemetry/vehicles/${encodeURIComponent(vehicleId)}/pid/${channel}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(parameters),
    });
    return parsePidResult(await pidResponse(response));
  } catch (failure) {
    if (failure instanceof TypeError || failure instanceof SyntaxError) throw new Error('No tuning acknowledgement from the GCS. The update may have executed; it will not be retried.');
    throw failure;
  }
}
