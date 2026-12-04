import { toLonLat } from 'ol/proj.js';
import { getDistance } from 'ol/sphere.js';

export type MapPoint = [number, number];

export function measure(start: MapPoint, cursor: MapPoint, snap: boolean) {
  const east = cursor[0] - start[0];
  const north = cursor[1] - start[1];
  const length = Math.hypot(east, north);
  let angle = Math.atan2(east, north);
  if (snap) angle = Math.round(angle / (Math.PI / 4)) * (Math.PI / 4);
  const end: MapPoint = snap ? [start[0] + Math.sin(angle) * length, start[1] + Math.cos(angle) * length] : cursor;
  return {
    start, end,
    // Ground distance, rather than Web Mercator's latitude-dependent map meters.
    distanceM: getDistance(toLonLat(start), toLonLat(end)),
    bearingDeg: length === 0 ? 0 : (angle * 180 / Math.PI + 360) % 360,
  };
}
