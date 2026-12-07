import { useEffect, useRef, useState } from 'react';
import type { Settings } from './settings';
import { validRosbridgeUrl, validTrailLimit } from './settings';
import type { TelemetryConfig } from '../../shared/telemetry';
import { validTelemetryConfig } from '../../shared/telemetry';
import { readTelemetryConfig, saveTelemetryConfig } from '../telemetry/telemetryClient';

type Props = { settings: Settings; onSave: (settings: Settings) => void; onClose: () => void; onReconnect: () => void };

export function SettingsWindow({ settings, onSave, onClose, onReconnect }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [url, setUrl] = useState(settings.rosbridgeUrl);
  const [limit, setLimit] = useState(String(settings.trailPointLimit));
  const [error, setError] = useState<string | null>(null);
  const [hostConfig, setHostConfig] = useState<TelemetryConfig | null>(null);
  const [hostUrl, setHostUrl] = useState('');
  const [seconds, setSeconds] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    void readTelemetryConfig(abort.signal).then((config) => {
      setHostConfig(config); setHostUrl(config.rosbridgeUrl); setSeconds(String(config.retentionSeconds));
    }).catch((failure: unknown) => { if (!abort.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not load GCS settings.'); });
    return () => abort.abort();
  }, []);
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
    <dialog ref={dialogRef} className="settings-window" aria-labelledby="settings-title" onCancel={(event) => { if (saving) event.preventDefault(); else onClose(); }}>
      <div className="settings-header"><h2 id="settings-title">Settings</h2><button type="button" className="panel-toggle" aria-label="Close settings" onClick={onClose} disabled={saving}>×</button></div>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (saving) return;
        if (!validRosbridgeUrl(url.trim())) { setError('Enter a valid ws:// or wss:// address without credentials or a fragment.'); return; }
        if (!validTrailLimit(Number(limit))) { setError('Trail buffer size must be a whole number from 100 to 100,000.'); return; }
        const nextHostConfig = { retentionSeconds: Number(seconds), rosbridgeUrl: hostUrl.trim() };
        if (hostConfig && !validTelemetryConfig(nextHostConfig)) { setError('Use 30–3600 seconds and a valid GCS rosbridge address.'); return; }
        setSaving(true); setError(null);
        void (async () => {
          try {
            if (hostConfig && (nextHostConfig.retentionSeconds !== hostConfig.retentionSeconds || nextHostConfig.rosbridgeUrl !== hostConfig.rosbridgeUrl)) await saveTelemetryConfig(nextHostConfig);
            onSave({ rosbridgeUrl: url.trim(), trailPointLimit: Number(limit) });
          } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save settings.'); }
          finally { setSaving(false); }
        })();
      }}>
        <label htmlFor="rosbridge-url">Rosbridge URL</label>
        <input id="rosbridge-url" type="url" required disabled={saving} value={url} onChange={(event) => { setUrl(event.target.value); setError(null); }} aria-describedby="rosbridge-help" />
        <p id="rosbridge-help">Changing the address reconnects Polar when you save.</p>
        <button type="button" className="panel-toggle" onClick={onReconnect} disabled={saving || url.trim() !== settings.rosbridgeUrl}>Reconnect to current address</button>
        <label htmlFor="trail-buffer">Trail buffer size (points per vehicle)</label>
        <input id="trail-buffer" type="number" min="100" max="100000" step="1" required disabled={saving} value={limit} onChange={(event) => { setLimit(event.target.value); setError(null); }} aria-describedby="trail-buffer-help" />
        <p id="trail-buffer-help">100–100,000 points. Lowering this limit immediately discards the oldest points. Increasing it allows more future history.</p>
        <label htmlFor="telemetry-seconds">Telemetry history on the GCS (seconds)</label>
        <input id="telemetry-seconds" type="number" min="30" max="3600" step="1" required={!!hostConfig} disabled={!hostConfig || saving} value={seconds} onChange={(event) => setSeconds(event.target.value)} aria-describedby="telemetry-history-help" />
        <p id="telemetry-history-help">Shared by everyone viewing this Polar host. Kept in host memory while Polar runs; restarting clears history. Reducing the duration discards older samples.</p>
        <label htmlFor="telemetry-source">GCS collector rosbridge URL</label>
        <input id="telemetry-source" type="url" required={!!hostConfig} disabled={!hostConfig || saving} value={hostUrl} onChange={(event) => setHostUrl(event.target.value)} aria-describedby="telemetry-source-help" />
        <p id="telemetry-source-help">Address reachable from the Polar host. Changing it clears telemetry history and reconnects the shared collector.</p>
        {error && <p role="alert">{error}</p>}
        <div className="settings-actions"><button type="button" className="panel-toggle" onClick={onClose} disabled={saving}>Cancel</button><button type="submit" className="panel-toggle" disabled={saving}>{saving ? 'Saving…' : 'Save settings'}</button></div>
      </form>
    </dialog>
  );
}
