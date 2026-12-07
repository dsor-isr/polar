import { useEffect, useState } from 'react';
import { isTelemetrySnapshot } from '../../shared/telemetry';
import type { TelemetrySnapshot } from '../../shared/telemetry';

export function useTelemetryHistory(vehicleId: string, seconds: number, frozen: boolean) {
  const [data, setData] = useState<TelemetrySnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setData(null);
  }, [vehicleId]);
  useEffect(() => {
    if (frozen) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let current: TelemetrySnapshot | null = null;
    const refresh = async () => {
      const startedAtMs = performance.now();
      try {
        if (document.visibilityState === 'hidden') return;
        const query = new URLSearchParams({ seconds: String(seconds) });
        if (current) { query.set('after', String(current.cursor)); query.set('generation', current.generation); }
        const response = await fetch(`/api/telemetry/vehicles/${encodeURIComponent(vehicleId)}?${query}`, { signal: abort.signal });
        const input: unknown = await response.json();
        if (!response.ok || !isTelemetrySnapshot(input)) throw new Error('GCS telemetry is unavailable. Retrying…');
        const previous = current;
        const cutoff = input.nowMs - Math.min(seconds, input.config.retentionSeconds) * 1000;
        current = { ...input, channels: input.channels.map((channel) => ({ ...channel, samples: [
          ...(!input.reset ? previous?.channels.find((entry) => entry.channel === channel.channel)?.samples ?? [] : []), ...channel.samples,
        ].filter((sample) => sample.receivedAtMs >= cutoff) })) };
        if (!abort.signal.aborted) { setData(current); setError(null); }
      } catch (failure) {
        if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'GCS telemetry is unavailable.');
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(() => { void refresh(); }, Math.max(0, 100 - (performance.now() - startedAtMs)));
      }
    };
    void refresh();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [vehicleId, seconds, frozen]);
  return { data, error };
}
