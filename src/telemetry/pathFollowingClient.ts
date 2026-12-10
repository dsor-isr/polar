import type { PfCommand } from '../../shared/pathFollowing';
import { isRecord } from '../../shared/telemetry';

export async function sendPfCommand(vehicleId: string, command: PfCommand): Promise<string> {
  let response: Response;
  let input: unknown;
  try {
    response = await fetch(`/api/telemetry/vehicles/${encodeURIComponent(vehicleId)}/path-following/command`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(command),
    });
    input = await response.json();
  } catch { throw new Error('Connection lost before acknowledgement. The command may have executed; it will not be retried.'); }
  if (!response.ok || !isRecord(input) || input.success !== true) throw new Error(isRecord(input) && typeof input.error === 'string' ? input.error : 'No valid acknowledgement. The command may have executed; it will not be retried.');
  return typeof input.message === 'string' && input.message ? input.message : 'PF command acknowledged.';
}
