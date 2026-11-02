import { useState } from 'react';
import type { ConnectionStatus } from './rosbridge';

type Props = {
  initialUrl: string;
  onConnect: (url: string) => void;
  status: ConnectionStatus;
  warning: string | null;
};

export function RosConnectionControls({ initialUrl, onConnect, status, warning }: Props) {
  const [url, setUrl] = useState(initialUrl);
  return (
    <div className="connection-controls">
        <form onSubmit={(event) => { event.preventDefault(); onConnect(url.trim()); }}>
          <label className="sr-only" htmlFor="rosbridge-url">Rosbridge URL</label>
          <input id="rosbridge-url" type="url" required pattern="wss?://.+" value={url} onChange={(event) => setUrl(event.target.value)} placeholder="ws://localhost:9090" />
          <button type="submit" className="panel-toggle">Connect</button>
        </form>
        <span className="connection-status" role="status" aria-label="ROS connection status">{status === 'connected' ? 'ROS connected' : status === 'connecting' ? 'ROS connecting…' : status === 'error' ? 'ROS connection error' : 'ROS disconnected · retrying'}</span>
        {warning && <span className="connection-warning" role="alert">{warning}</span>}
    </div>
  );
}
