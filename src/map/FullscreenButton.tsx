import { useEffect, useState } from 'react';

export function FullscreenButton() {
  const [fullscreen, setFullscreen] = useState(() => Boolean(document.fullscreenElement));
  const [error, setError] = useState<string | null>(null);
  const supported = document.fullscreenEnabled && typeof document.documentElement.requestFullscreen === 'function';

  useEffect(() => {
    const update = () => { setFullscreen(Boolean(document.fullscreenElement)); setError(null); };
    const keepFullscreen = (event: KeyboardEvent) => {
      // Cancel the browser action without stopping Escape from reaching app menus.
      if (event.key === 'Escape' && document.fullscreenElement) event.preventDefault();
    };
    document.addEventListener('fullscreenchange', update);
    window.addEventListener('keydown', keepFullscreen, true);
    return () => {
      document.removeEventListener('fullscreenchange', update);
      window.removeEventListener('keydown', keepFullscreen, true);
    };
  }, []);

  const label = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  return <>
    <button type="button" className="panel-toggle fullscreen-button" aria-label={label} aria-pressed={fullscreen}
      title={supported ? label : 'Fullscreen is unavailable in this browser'} disabled={!supported} onClick={async () => {
        setError(null);
        try {
          if (document.fullscreenElement) await document.exitFullscreen();
          else {
            const options: FullscreenOptions & { keyboardLock: 'browser' } = { keyboardLock: 'browser' };
            try { await document.documentElement.requestFullscreen(options); }
            catch (failure) {
              if (!(failure instanceof DOMException) || failure.name !== 'NotSupportedError') throw failure;
              await document.documentElement.requestFullscreen();
            }
          }
        } catch { setError(`Could not ${fullscreen ? 'exit' : 'enter'} fullscreen. Try again.`); }
      }}>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d={fullscreen ? 'M9 3V9H3M15 3V9H21M9 21V15H3M15 21V15H21' : 'M9 3H3V9M15 3H21V9M3 15V21H9M21 15V21H15'} />
      </svg>
    </button>
    {error && <span className="fullscreen-error" role="alert">{error}</span>}
  </>;
}
