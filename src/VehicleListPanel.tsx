import type { Vehicle } from './vehicles';
import { vehicleStatus } from './vehicles';

type Props = {
  vehicles: Vehicle[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  connected: boolean;
  now: number;
};

export function VehicleListPanel({ vehicles, selectedId, onSelect, connected, now }: Props) {
  return (
    <aside id="vehicle-panel" className="vehicle-panel" aria-label="ROS vehicles">
      <div className="vehicle-panel-header"><h2>Vehicles <span>{vehicles.length}</span></h2><span className="source-badge">ROS</span></div>
      <p className="vehicle-description">Automatic navigation topic discovery</p>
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
      <p className="vehicle-empty">{vehicles.length === 0 ? 'Waiting for vehicle navigation topics.' : 'Select a vehicle to view its telemetry.'}</p>
    </aside>
  );
}
