import type { Vehicle } from './vehicles';
import { vehicleStatus } from './vehicles';

type Props = {
  onOpenVehicleSettings: (id: string) => void;
  vehicles: Vehicle[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  connected: boolean;
  now: number;
  onToggleTrail: (id: string) => void;
  onClearTrail: (id: string) => void;
};

export function VehicleListPanel({ vehicles, selectedId, onSelect, connected, now, onToggleTrail, onClearTrail, onOpenVehicleSettings }: Props) {
  const sortedVehicles = [...vehicles].sort((a, b) => {
    const aId = Number(a.id.match(/\d+$/)?.[0] ?? Infinity);
    const bId = Number(b.id.match(/\d+$/)?.[0] ?? Infinity);
    return aId - bId || a.id.localeCompare(b.id);
  });
  return (
    <section aria-labelledby="vehicles-heading">
      <div className="vehicle-panel-header"><h2 id="vehicles-heading">Vehicles <span>{vehicles.length}</span></h2></div>
      <ul className="vehicle-list">
        {sortedVehicles.map((vehicle) => (
          <li key={vehicle.id}>
            <button type="button" className="vehicle-select" aria-pressed={vehicle.id === selectedId} onClick={() => onSelect(vehicle.id)}>
              <span className="vehicle-color" style={{ background: vehicle.color }} />
              <span className="vehicle-name">{vehicle.name}</span>
              <span className="vehicle-freshness">{vehicleStatus(vehicle, connected, now)}</span>
            </button>
            <div className="trail-controls" role="group" aria-label={`Trail for ${vehicle.name}`}>
              <button type="button" onClick={() => onToggleTrail(vehicle.id)}>{vehicle.trail.hidden ? 'Show trail' : 'Hide trail'}</button>
              <button type="button" disabled={vehicle.trail.points.length === 0} onClick={() => onClearTrail(vehicle.id)}>Clear trail</button>
              <button type="button" className="vehicle-settings-button" aria-label={`Vehicle settings for ${vehicle.name}`} title="Vehicle settings" onClick={() => onOpenVehicleSettings(vehicle.id)}><span aria-hidden="true">⚙</span></button>
            </div>
          </li>
        ))}
      </ul>
      {vehicles.length === 0 && <p className="vehicle-empty">Waiting for vehicle navigation topics.</p>}
    </section>
  );
}
