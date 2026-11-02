import type { ConnectionStatus } from './rosbridge';

type Props = {
  status: ConnectionStatus;
  warning: string | null;
};

export function RosConnectionControls({ status, warning }: Props) {
  return (
    <div className="connection-controls">
        <span className="connection-status" role="status" aria-label="ROS connection status">{status === 'connected' ? 'ROS connected' : status === 'connecting' ? 'ROS connecting…' : status === 'error' ? 'ROS connection error' : 'ROS disconnected · retrying'}</span>
        {warning && <span className="connection-warning" role="alert">{warning}</span>}
    </div>
  );
}
