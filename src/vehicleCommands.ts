import proj4 from 'proj4';
import type { NavigationState } from './navigation';

// Farol2 uses NED horizontal coordinates: x=northing, y=easting in meters.
// Project into the vehicle's reported UTM zone, including across zone boundaries.
export function waypointTarget(navigation: NavigationState, longitude: number, latitude: number) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || Math.abs(longitude) > 180 || latitude < -80 || latitude > 84) {
    throw new Error('Target is outside UTM coverage.');
  }
  const { utm_zone, northp } = navigation.utm_position;
  const projection = `+proj=utm +zone=${utm_zone} ${northp ? '' : '+south'} +datum=WGS84 +units=m +no_defs`;
  const [easting, northing] = proj4('EPSG:4326', projection, [longitude, latitude]);
  if (!Number.isFinite(northing) || !Number.isFinite(easting)) throw new Error('Target cannot be projected into the vehicle’s UTM frame.');
  return { x: northing, y: easting, yaw: 0 };
}
