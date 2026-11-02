import type { Vehicle } from './vehicles';
import { vehicleStatus } from './vehicles';

type Props = {
  open: boolean;
  vehicles: Vehicle[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  connected: boolean;
  now: number;
};

export function VehicleListPanel({ open, vehicles, selectedId, onSelect, connected, now }: Props) {
  return (
    <aside id="workspace-sidebar" className={`vehicle-panel${open ? ' is-open' : ''}`} aria-label="ROS vehicles" aria-hidden={!open} inert={!open}>
      <div className="vehicle-panel-header"><h2>Vehicles <span>{vehicles.length}</span></h2></div>
      <ul className="vehicle-list">
        {vehicles.map((vehicle) => (
          <li key={vehicle.id}>
            <button type="button" aria-pressed={vehicle.id === selectedId} onClick={() => onSelect(vehicle.id)}>
              <span className="vehicle-color" style={{ background: vehicle.color }} />
              <span className="vehicle-name">{vehicle.name}</span>
              <span className="vehicle-freshness">{vehicleStatus(vehicle, connected, now)}</span>
            </button>
          </li>
        ))}
      </ul>
      {vehicles.length === 0 && <p className="vehicle-empty">Waiting for vehicle navigation topics.</p>}
    </aside>
  );
}
