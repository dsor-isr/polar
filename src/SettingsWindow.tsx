import { useEffect, useRef, useState } from 'react';
import type { Settings } from './settings';
import { validRosbridgeUrl, validTrailLimit } from './settings';

type Props = { settings: Settings; onSave: (settings: Settings) => void; onClose: () => void; onReconnect: () => void };

export function SettingsWindow({ settings, onSave, onClose, onReconnect }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState(settings.rosbridgeUrl);
  const [limit, setLimit] = useState(String(settings.trailPointLimit));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const previousFocus = document.activeElement;
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  return (
    <dialog ref={dialogRef} className="settings-window" aria-labelledby="settings-title" onCancel={onClose}>
      <div className="settings-header"><h2 id="settings-title">Settings</h2><button type="button" className="panel-toggle" aria-label="Close settings" onClick={onClose}>×</button></div>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (!validRosbridgeUrl(url.trim())) { setError('Enter a valid ws:// or wss:// address without credentials or a fragment.'); return; }
        if (!validTrailLimit(Number(limit))) { setError('Trail buffer size must be a whole number from 100 to 100,000.'); return; }
        onSave({ rosbridgeUrl: url.trim(), trailPointLimit: Number(limit) });
      }}>
        <label htmlFor="rosbridge-url">Rosbridge URL</label>
        <input id="rosbridge-url" type="url" required value={url} onChange={(event) => { setUrl(event.target.value); setError(null); }} aria-describedby="rosbridge-help" />
        <p id="rosbridge-help">Changing the address reconnects Apollo when you save.</p>
        <button type="button" className="panel-toggle" onClick={onReconnect} disabled={url.trim() !== settings.rosbridgeUrl}>Reconnect to current address</button>
        <label htmlFor="trail-buffer">Trail buffer size (points per vehicle)</label>
        <input id="trail-buffer" type="number" min="100" max="100000" step="1" required value={limit} onChange={(event) => { setLimit(event.target.value); setError(null); }} aria-describedby="trail-buffer-help" />
        <p id="trail-buffer-help">100–100,000 points. Lowering this limit immediately discards the oldest points. Increasing it allows more future history.</p>
        {error && <p role="alert">{error}</p>}
        <div className="settings-actions"><button type="button" className="panel-toggle" onClick={onClose}>Cancel</button><button type="submit" className="panel-toggle">Save settings</button></div>
      </form>
    </dialog>
  );
}
