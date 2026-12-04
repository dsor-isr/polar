import proj4 from 'proj4';

export function normalizeLongitude(longitude: number): number {
  return ((longitude + 180) % 360 + 360) % 360 - 180;
}

export function formatDegrees(value: number, axis: 'latitude' | 'longitude'): string {
  if (!Number.isFinite(value)) return '-';
  const hemisphere = axis === 'latitude' ? (value < 0 ? 'S' : 'N') : (value < 0 ? 'W' : 'E');
  return `${Math.abs(value).toFixed(5)}° ${hemisphere}`;
}

// WGS 84 UTM: meters east/north, including southern-hemisphere false northing.
export function toUtm(longitude: number, latitude: number) {
  if (!Number.isFinite(longitude) || !Number.isFinite(latitude) || latitude < -80 || latitude > 84) {
    return null;
  }
  const lon = normalizeLongitude(longitude);
  let zone = Math.floor((lon + 180) / 6) + 1;
  // UTM has special zone boundaries around Norway and Svalbard.
  if (latitude >= 56 && latitude < 64 && lon >= 3 && lon < 12) zone = 32;
  if (latitude >= 72 && lon >= 0 && lon < 42) {
    zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
  }
  const hemisphere = latitude < 0 ? 'S' : 'N';
  const projection = `+proj=utm +zone=${zone} ${latitude < 0 ? '+south' : ''} +datum=WGS84 +units=m +no_defs`;
  const [eastingM, northingM] = proj4('EPSG:4326', projection, [lon, latitude]);
  return { zone, hemisphere, eastingM, northingM };
}

export function gridStep(spanDegrees: number, pixels: number): number {
  const target = spanDegrees / Math.max(1, pixels / 180);
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const factor = [1, 2, 5, 10].find((value) => value * magnitude >= target) ?? 10;
  return factor * magnitude;
}
