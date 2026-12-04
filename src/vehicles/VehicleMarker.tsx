import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Map from 'ol/Map.js';
import Overlay from 'ol/Overlay.js';
import { fromLonLat } from 'ol/proj.js';
import type { Vehicle } from './vehicles';

type Props = {
  map: Map;
  vehicle: Vehicle;
  selected: boolean;
  onSelect: (id: string) => void;
  status: string;
};

export function VehicleMarker({ map, vehicle, selected, onSelect, status }: Props) {
  const [element] = useState(() => document.createElement('div'));
  const overlayRef = useRef<Overlay | null>(null);
  const longitude = vehicle.navigation?.global_position.longitude;
  const latitude = vehicle.navigation?.global_position.latitude;

  useEffect(() => {
    const overlay = new Overlay({ element, positioning: 'center-center', stopEvent: true });
    overlayRef.current = overlay;
    map.addOverlay(overlay);
    return () => { map.removeOverlay(overlay); overlayRef.current = null; };
  }, [map, element]);

  useEffect(() => {
    // Move the existing overlay: removing it during a click cancels that click.
    overlayRef.current?.setPosition(longitude === undefined || latitude === undefined || !Number.isFinite(longitude) || !Number.isFinite(latitude) ? undefined : fromLonLat([longitude, latitude]));
  }, [map, longitude, latitude]);

  if (!vehicle.navigation) return null;

  // A portal lets React draw the button inside an element positioned by OpenLayers.
  return createPortal(
    <button
      type="button"
      className={`vehicle-marker${selected ? ' is-selected' : ''}${status === 'Stale' || status === 'Unavailable' ? ' is-stale' : ''}`}
      style={{ color: vehicle.color }}
      aria-label={`Select ${vehicle.name} on map`}
      aria-pressed={selected}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={() => onSelect(vehicle.id)}
    >
      <span className="vehicle-symbol">
        <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden="true" style={{ transform: `rotate(${Number.isFinite(vehicle.navigation.attitude.yaw) ? vehicle.navigation.attitude.yaw : 0}deg)` }}>
          {Number.isFinite(vehicle.navigation.attitude.yaw)
            ? <path d="M13 2 L22 23 L13 18 L4 23 Z" fill="currentColor" stroke="#13242c" strokeWidth="1.5" />
            : <circle cx="13" cy="13" r="8" fill="currentColor" stroke="#13242c" strokeWidth="1.5" />}
        </svg>
      </span>
      <span className="vehicle-marker-label">{vehicle.name}{status === 'Stale' || status === 'Unavailable' ? ` · ${status}` : ''}</span>
    </button>,
    element,
  );
}
