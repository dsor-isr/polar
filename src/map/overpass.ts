export type NauticalMarker = {
  id: string;
  osmType: 'node' | 'way' | 'relation';
  osmId: number;
  longitude: number;
  latitude: number;
  type: string;
  name: string | null;
  tags: Record<string, string>;
};
// WGS 84 degrees. East may exceed 180 for a viewport crossing the dateline.
export type NauticalBounds = [west: number, south: number, east: number, north: number];
export const OVERPASS_URL = import.meta.env?.VITE_OVERPASS_URL || 'https://ovp.dresel.systems/api/interpreter';
export const OVERPASS_EUROPE_ONLY = OVERPASS_URL === 'https://ovp.dresel.systems/api/interpreter';
export const MAX_MARKERS = 10000;

export function nauticalBounds(extent: number[], zoom: number, padding = 0.2): NauticalBounds | null {
  const [west, south, east, north] = extent;
  if (extent.length !== 4 || !extent.every(Number.isFinite) || zoom < 11 || east <= west || north <= south) return null;
  const widthKm = (east - west) * 111.32 * Math.cos((south + north) / 2 * Math.PI / 180);
  if (east - west > 180 || widthKm > 150 || (north - south) * 111.32 > 150) return null;
  const marginX = (east - west) * padding, marginY = (north - south) * padding;
  const left = ((west - marginX + 180) % 360 + 360) % 360 - 180;
  const bottom = Math.max(-85, south - marginY), top = Math.min(85, north + marginY);
  return top > bottom ? [left, bottom, left + east - west + 2 * marginX, top] : null;
}

export function containsBounds(outer: NauticalBounds, inner: NauticalBounds): boolean {
  return outer[1] <= inner[1] && outer[3] >= inner[3] && [-360, 0, 360].some((offset) => outer[0] <= inner[0] + offset && outer[2] >= inner[2] + offset);
}

export function nauticalQuery(bounds: NauticalBounds): string {
  const [west, south, east, north] = bounds;
  const boxes = east > 180 ? [[west, south, 180, north], [-180, south, east - 360, north]] : [bounds];
  const filters = ['["seamark:type"]', '["leisure"="marina"]', '["harbour"="yes"]', '["landuse"="port"]', '["industrial"="port"]'];
  const queries = boxes.flatMap(([w, s, e, n]) => filters.map((filter) => `nwr${filter}(${s.toFixed(6)},${w.toFixed(6)},${n.toFixed(6)},${e.toFixed(6)});`));
  // No name filter: unnamed nautical objects are included. Ways/relations use a representative center.
  return `[out:json][timeout:25];(${queries.join('')});out center tags ${MAX_MARKERS + 1};`;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseNauticalMarkers(value: unknown): NauticalMarker[] {
  if (!record(value) || !Array.isArray(value.elements)) throw new Error('Invalid response from Overpass.');
  if (typeof value.remark === 'string' && value.remark.trim()) throw new Error('Overpass could not complete the query. Try again or zoom in.');
  if (value.elements.length > MAX_MARKERS) throw new Error('Too many nautical objects. Zoom in to load a smaller area.');
  const markers = new Map<string, NauticalMarker>();
  for (const element of value.elements) {
    if (!record(element) || !record(element.tags) || !Object.values(element.tags).every((tag) => typeof tag === 'string')) continue;
    if (element.type !== 'node' && element.type !== 'way' && element.type !== 'relation') continue;
    if (typeof element.id !== 'number' || !Number.isSafeInteger(element.id) || element.id <= 0) continue;
    const tags = element.tags as Record<string, string>;
    const type = tags['seamark:type'] || (tags.leisure === 'marina' ? 'marina' : tags.harbour === 'yes' || tags.landuse === 'port' || tags.industrial === 'port' ? 'harbour' : null);
    if (!type) continue;
    const point = element.type === 'node' ? element : element.center;
    if (!record(point) || typeof point.lon !== 'number' || typeof point.lat !== 'number' || !Number.isFinite(point.lon) || !Number.isFinite(point.lat) || Math.abs(point.lon) > 180 || Math.abs(point.lat) > 85) continue;
    const id = `${element.type}/${element.id}`;
    const name = tags['seamark:name'] || tags['seamark:harbour:name'] || tags.name || tags.ref || null;
    markers.set(id, { id, osmType: element.type, osmId: element.id, longitude: point.lon, latitude: point.lat, type, name, tags });
  }
  if (value.elements.length && !markers.size) throw new Error('Overpass returned no usable nautical objects.');
  return [...markers.values()];
}

export function markerTitle(marker: NauticalMarker): string {
  return marker.name || `Unnamed ${marker.type.replaceAll('_', ' ')}`;
}

export async function fetchNauticalMarkers(bounds: NauticalBounds, signal: AbortSignal): Promise<NauticalMarker[]> {
  const response = await fetch(OVERPASS_URL, { method: 'POST', body: new URLSearchParams({ data: nauticalQuery(bounds) }), signal });
  if (!response.ok) throw new Error(response.status === 429 ? 'Overpass is busy. Wait a moment and retry.' : `Overpass request failed (${response.status}).`);
  const text = await response.text();
  if (text.length > 8_000_000) throw new Error('Overpass response is too large. Zoom in.');
  let value: unknown;
  try { value = JSON.parse(text); } catch { throw new Error('Overpass returned an unreadable response.'); }
  return parseNauticalMarkers(value);
}
