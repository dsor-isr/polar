export type BaseMapKind = 'satellite' | 'osm' | 'osm-dark';
export type MapLayerSettings = { baseMap: BaseMapKind; bathymetry: boolean; bathymetryOpacity: number; expoBathymetry: boolean; openSeaMap: boolean; overpass: boolean };
export type TileLoadStatus = 'idle' | 'loading' | 'ready' | 'error';
export type OverpassStatus = { state: 'idle' | 'loading' | 'ready' | 'error' | 'zoom'; count: number; message?: string };
const STORAGE_KEY = 'polar-map-layers-v1';

export function loadMapLayers(): MapLayerSettings {
  const defaults: MapLayerSettings = { baseMap: 'satellite', bathymetry: false, bathymetryOpacity: 0.7, expoBathymetry: false, openSeaMap: false, overpass: false };
  try {
    const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return defaults;
    if ('baseMap' in value && (value.baseMap === 'satellite' || value.baseMap === 'osm' || value.baseMap === 'osm-dark')) defaults.baseMap = value.baseMap;
    if ('bathymetry' in value && typeof value.bathymetry === 'boolean') defaults.bathymetry = value.bathymetry;
    if ('expoBathymetry' in value && typeof value.expoBathymetry === 'boolean') defaults.expoBathymetry = value.expoBathymetry;
    if ('openSeaMap' in value && typeof value.openSeaMap === 'boolean') defaults.openSeaMap = value.openSeaMap;
    if ('overpass' in value && typeof value.overpass === 'boolean') defaults.overpass = value.overpass;
    if ('bathymetryOpacity' in value && typeof value.bathymetryOpacity === 'number' && Number.isFinite(value.bathymetryOpacity) && value.bathymetryOpacity >= 0 && value.bathymetryOpacity <= 1) defaults.bathymetryOpacity = value.bathymetryOpacity;
  } catch { /* Missing or unavailable preferences use the normal satellite view. */ }
  return defaults;
}
export function saveMapLayers(settings: MapLayerSettings): boolean {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); return true; }
  catch { return false; }
}
