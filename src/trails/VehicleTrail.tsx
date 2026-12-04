import { useEffect, useRef } from 'react';
import Map from 'ol/Map.js';
import Feature from 'ol/Feature.js';
import MultiLineString from 'ol/geom/MultiLineString.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import { fromLonLat } from 'ol/proj.js';
import { Stroke, Style } from 'ol/style.js';
import { trailSegments } from './trails';
import type { Trail } from './trails';

type Props = { map: Map; color: string; trail: Trail; vehicleId: string };

export function VehicleTrail({ map, color, trail, vehicleId }: Props) {
  const layerRef = useRef<VectorLayer | null>(null);
  const geometryRef = useRef<MultiLineString | null>(null);
  useEffect(() => {
    const geometry = new MultiLineString([]);
    const layer = new VectorLayer({
      className: `vehicle-trail vehicle-trail-${vehicleId}`,
      source: new VectorSource({ features: [new Feature(geometry)], wrapX: false }),
      style: [new Style({ stroke: new Stroke({ color: '#102028cc', width: 5 }) }), new Style({ stroke: new Stroke({ color, width: 2.5 }) })],
      zIndex: 2,
      // Refresh visible geometry throughout camera movement, including newly exposed trail.
      updateWhileAnimating: true,
      updateWhileInteracting: true,
    });
    layerRef.current = layer;
    geometryRef.current = geometry;
    map.addLayer(layer);
    return () => { map.removeLayer(layer); layer.dispose(); layerRef.current = null; geometryRef.current = null; };
  }, [map, color, vehicleId]);

  useEffect(() => {
    geometryRef.current?.setCoordinates(trailSegments(trail.points).filter((segment) => segment.length > 1)
      .map((segment) => segment.map((point) => fromLonLat([point.longitude, point.latitude]))));
  }, [map, color, vehicleId, trail.points]);
  useEffect(() => { layerRef.current?.setVisible(!trail.hidden); }, [map, color, vehicleId, trail.hidden]);
  return null;
}
