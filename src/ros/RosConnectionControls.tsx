import type { ConnectionStatus } from './rosbridge';

type Props = {
  status: ConnectionStatus;
  warning: string | null;
};

export function RosConnectionControls({ status, warning }: Props) {
  const description = status === 'connected' ? 'ROS connected' : status === 'connecting' ? 'ROS connecting…' : status === 'error' ? 'ROS connection error' : 'ROS disconnected · retrying';
  return (
    <div className="connection-controls">
        {warning && <span className="connection-warning" role="alert">{warning}</span>}
        <span className={`connection-status ${status === 'connected' ? 'is-connected' : 'is-offline'}`} role="status" aria-label="ROS connection status" title={description}>
          <span aria-hidden="true">ROS</span><span className="sr-only">{description}</span>
        </span>
    </div>
  );
}
