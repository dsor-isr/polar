import { isLogbook, isRecord } from '../../shared/logbook';
import type { Logbook } from '../../shared/logbook';

export async function saveLogbook(path: string, method: 'POST' | 'PATCH' | 'DELETE', body: unknown): Promise<Logbook> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(`/api/logbooks${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal });
    let value: unknown;
    try { value = await response.json(); } catch { throw new Error('Could not read the save response. Your draft is kept; refresh to check the logbook.'); }
    if (!response.ok) throw new Error(isRecord(value) && typeof value.error === 'string' ? value.error : 'The logbook change could not be saved.');
    if (!isLogbook(value)) throw new Error('The logbook server returned an invalid response. Refresh to check whether your change was saved.');
    return value;
  } catch (error) {
    if (error instanceof TypeError || controller.signal.aborted) throw new Error('Could not confirm the save. Your draft is kept; refresh to check the logbook before retrying.');
    throw error;
  } finally { clearTimeout(timer); }
}
