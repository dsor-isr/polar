import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type Map from 'ol/Map.js';
import Overlay from 'ol/Overlay.js';
import { fromLonLat } from 'ol/proj.js';

type Props = { map: Map; vehicleName: string; color: string; longitude: number; latitude: number };

export function WaypointMarker({ map, vehicleName, color, longitude, latitude }: Props) {
  const [element] = useState(() => document.createElement('div'));
  const overlayRef = useRef<Overlay | null>(null);
  useEffect(() => {
    const overlay = new Overlay({ element, positioning: 'center-center', stopEvent: false });
    overlayRef.current = overlay;
    map.addOverlay(overlay);
    return () => { map.removeOverlay(overlay); overlayRef.current = null; };
  }, [map, element]);
  useEffect(() => {
    overlayRef.current?.setPosition(fromLonLat([longitude, latitude]));
  }, [map, longitude, latitude]);

  return createPortal(
    <div className="waypoint-marker" role="img" aria-label={`Waypoint for ${vehicleName}`} style={{ color }}>
      <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
        <path d="M5 5L25 25M25 5L5 25" fill="none" stroke="#102028" strokeWidth="6" strokeLinecap="round" />
        <path d="M5 5L25 25M25 5L5 25" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </div>,
    element,
  );
}
