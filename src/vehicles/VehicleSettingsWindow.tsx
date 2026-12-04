import { useEffect, useRef, useState } from 'react';
import type { Vehicle } from './vehicles';
import { vehicleColor } from './vehicles';
import type { VehicleSettings } from './vehicleSettings';
import { validVehicleColor } from './vehicleSettings';

type Props = { vehicle: Vehicle; onSave: (settings: VehicleSettings) => void; onClose: () => void };

export function VehicleSettingsWindow({ vehicle, onSave, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [color, setColor] = useState(vehicle.color);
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

  return <dialog ref={dialogRef} className="settings-window vehicle-settings-window" aria-labelledby="vehicle-settings-title" onCancel={onClose}>
    <div className="settings-header"><h2 id="vehicle-settings-title">Vehicle settings</h2><button type="button" className="panel-toggle" aria-label="Close vehicle settings" onClick={onClose}>×</button></div>
    <p className="vehicle-settings-name">{vehicle.name}</p>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (!validVehicleColor(color)) { setError('Choose a valid vehicle color.'); return; }
      onSave({ color });
    }}>
      <label htmlFor="vehicle-color">Color</label>
      <div className="vehicle-color-picker"><input id="vehicle-color" type="color" value={color} aria-describedby="vehicle-color-help" onChange={(event) => { setColor(event.target.value); setError(null); }} /><output>{color.toUpperCase()}</output></div>
      <p id="vehicle-color-help">Used for this vehicle’s marker, trail, and waypoint.</p>
      <button type="button" className="panel-toggle" onClick={() => setColor(vehicleColor(vehicle.id))}>Use default color</button>
      {error && <p role="alert">{error}</p>}
      <div className="settings-actions"><button type="button" className="panel-toggle" onClick={onClose}>Cancel</button><button type="submit" className="panel-toggle">Save vehicle settings</button></div>
    </form>
  </dialog>;
}
