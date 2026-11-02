import type { Vehicle } from './vehicles';
import { vehicleStatus } from './vehicles';

type Props = {
  open: boolean;
  onOpenSettings: () => void;
  vehicles: Vehicle[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  connected: boolean;
  now: number;
  onToggleTrail: (id: string) => void;
  onClearTrail: (id: string) => void;
};

export function VehicleListPanel({ open, vehicles, selectedId, onSelect, connected, now, onToggleTrail, onClearTrail, onOpenSettings }: Props) {
  return (
    <aside id="workspace-sidebar" className={`vehicle-panel${open ? ' is-open' : ''}`} aria-label="ROS vehicles" aria-hidden={!open} inert={!open}>
      <div className="sidebar-content">
      <div className="vehicle-panel-header"><h2>Vehicles <span>{vehicles.length}</span></h2></div>
      <ul className="vehicle-list">
        {vehicles.map((vehicle) => (
          <li key={vehicle.id}>
            <button type="button" className="vehicle-select" aria-pressed={vehicle.id === selectedId} onClick={() => onSelect(vehicle.id)}>
              <span className="vehicle-color" style={{ background: vehicle.color }} />
              <span className="vehicle-name">{vehicle.name}</span>
              <span className="vehicle-freshness">{vehicleStatus(vehicle, connected, now)}</span>
            </button>
            <div className="trail-controls" role="group" aria-label={`Trail for ${vehicle.name}`}>
              <button type="button" onClick={() => onToggleTrail(vehicle.id)}>{vehicle.trail.hidden ? 'Show trail' : 'Hide trail'}</button>
              <button type="button" disabled={vehicle.trail.points.length === 0} onClick={() => onClearTrail(vehicle.id)}>Clear trail</button>
            </div>
          </li>
        ))}
      </ul>
      {vehicles.length === 0 && <p className="vehicle-empty">Waiting for vehicle navigation topics.</p>}
      </div>
      <button type="button" className="sidebar-settings panel-toggle" onClick={onOpenSettings}><span aria-hidden="true">⚙</span> Settings</button>
    </aside>
  );
}
