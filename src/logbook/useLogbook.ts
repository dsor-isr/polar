import { useCallback, useEffect, useRef, useState } from 'react';
import { isLogbook, isSummary, summarize } from '../../shared/logbook';
import type { Logbook, LogbookSummary } from '../../shared/logbook';

export function useLogbook(open: boolean, selectedId: string) {
  const [books, setBooks] = useState<LogbookSummary[]>([]);
  const [book, setBook] = useState<Logbook | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const summariesRef = useRef<LogbookSummary[]>([]);
  const etags = useRef(new Map<string, string>());
  const acceptBook = useCallback((next: Logbook) => {
    setBook((current) => current?.id === next.id && current.revision > next.revision ? current : next);
    const summary = summarize(next);
    const existing = summariesRef.current.find((item) => item.id === next.id);
    if (!existing || existing.revision <= next.revision) {
      summariesRef.current = [summary, ...summariesRef.current.filter((item) => item.id !== next.id)].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id));
      setBooks(summariesRef.current);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    if (selectedId) etags.current.delete(`/${selectedId}`);
    let active = true, pending = false;
    let controller: AbortController | undefined;
    const get = async (path: string, signal: AbortSignal): Promise<unknown> => {
      const etag = etags.current.get(path);
      const response = await fetch(`/api/logbooks${path}`, { signal, cache: 'no-store', headers: etag ? { 'If-None-Match': etag } : {} });
      if (response.status === 304) return undefined;
      if (!response.ok) throw new Error('The shared logbook is unavailable. Your draft is kept.');
      const value: unknown = await response.json();
      if (path === '' ? !Array.isArray(value) || !value.every(isSummary) : !isLogbook(value)) throw new Error('The shared logbook returned invalid data.');
      if (active && response.headers.get('etag')) etags.current.set(path, response.headers.get('etag')!);
      return value;
    };
    const refresh = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      controller = new AbortController();
      const timer = setTimeout(() => controller?.abort(), 10000);
      try {
        const list = await get('', controller.signal);
        if (!active) return;
        if (Array.isArray(list) && list.every(isSummary)) { summariesRef.current = list; setBooks(list); }
        if (selectedId && summariesRef.current.some((item) => item.id === selectedId)) {
          const value = await get(`/${selectedId}`, controller.signal);
          if (active && isLogbook(value)) acceptBook(value);
        } else setBook(null);
        if (active) { setLoaded(true); setError(null); }
      } catch (failure) {
        if (active) setError(failure instanceof Error && failure.name !== 'AbortError' && failure.name !== 'TypeError' ? failure.message : 'The shared logbook is not responding. Your draft is kept.');
      } finally { clearTimeout(timer); pending = false; }
    };
    void refresh();
    const timer = setInterval(() => { void refresh(); }, 2000);
    const visible = () => { void refresh(); };
    document.addEventListener('visibilitychange', visible);
    return () => { active = false; controller?.abort(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [open, selectedId, refreshKey, acceptBook]);

  return { books, book: book?.id === selectedId ? book : null, loaded, error, acceptBook, refresh: () => setRefreshKey((value) => value + 1) };
}
