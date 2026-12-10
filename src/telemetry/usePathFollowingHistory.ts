import { useEffect, useState } from 'react';
import { isPfSnapshot } from '../../shared/pathFollowing';
import type { PfSnapshot } from '../../shared/pathFollowing';

export function usePathFollowingHistory(vehicleId: string, frozen: boolean, enabled = true, metadataOnly = false) {
  const [data, setData] = useState<PfSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { setData(null); setError(null); }, [vehicleId]);
  useEffect(() => {
    if (!enabled) { setData(null); return; }
    if (frozen) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let current: PfSnapshot | null = null;
    const refresh = async () => {
      const startedAtMs = performance.now();
      try {
        if (document.visibilityState === 'hidden') return;
        const query = new URLSearchParams();
        if (metadataOnly) query.set('metadata', '1');
        if (current) { query.set('after', String(current.cursor)); query.set('generation', current.generation); if (current.run) { query.set('runId', current.run.id); query.set('version', String(current.run.version)); } }
        const response = await fetch(`/api/telemetry/vehicles/${encodeURIComponent(vehicleId)}/path-following?${query}`, { signal: abort.signal });
        const input: unknown = await response.json();
        if (!response.ok || !isPfSnapshot(input)) throw new Error('GCS path-following telemetry unavailable. Retrying…');
        current = { ...input, samples: [...(!input.reset ? current?.samples ?? [] : []), ...input.samples] };
        if (!abort.signal.aborted) { setData(current); setError(null); }
      } catch (failure) {
        if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'PF telemetry unavailable.');
      } finally {
        if (!abort.signal.aborted) timer = setTimeout(() => { void refresh(); }, Math.max(0, (metadataOnly ? 1000 : 100) - (performance.now() - startedAtMs)));
      }
    };
    void refresh();
    return () => { abort.abort(); clearTimeout(timer); };
  }, [vehicleId, frozen, enabled, metadataOnly]);
  return { data, error };
}
