import { useEffect, useRef, useState } from 'react';
import type Map from 'ol/Map.js';
import TileLayer from 'ol/layer/Tile.js';
import XYZ from 'ol/source/XYZ.js';
import OSM from 'ol/source/OSM.js';
import type { BaseMapKind } from './mapLayers';

export function BaseMapLayer({ map, baseMap }: { map: Map; baseMap: BaseMapKind }) {
  const layerRef = useRef<TileLayer<XYZ> | null>(null);
  const sourcesRef = useRef<Record<BaseMapKind, XYZ> | null>(null);
  const baseMapRef = useRef(baseMap);
  baseMapRef.current = baseMap;
  const [errors, setErrors] = useState({ satellite: false, osm: false });

  useEffect(() => {
    // Both OSM appearances share their source and cached tiles.
    const satellite = new XYZ({
      url: 'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      maxZoom: 19,
      crossOrigin: 'anonymous',
      attributions: 'Imagery © <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" target="_blank" rel="noopener noreferrer">Esri World Imagery</a> · Esri, Maxar, Earthstar Geographics, and the GIS User Community',
    });
    const osm = new OSM({ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 19 });
    const satelliteError = () => setErrors((current) => ({ ...current, satellite: true }));
    const osmError = () => setErrors((current) => ({ ...current, osm: true }));
    satellite.on('tileloaderror', satelliteError); osm.on('tileloaderror', osmError);
    const sources = { satellite, osm, 'osm-dark': osm };
    sourcesRef.current = sources;
    // A dedicated canvas keeps dark-mode filtering off every other map layer.
    const layer = new TileLayer({ source: sources[baseMapRef.current], zIndex: 0, className: 'ol-layer base-map-layer' });
    layerRef.current = layer;
    map.getLayers().insertAt(0, layer);
    return () => {
      satellite.un('tileloaderror', satelliteError); osm.un('tileloaderror', osmError);
      map.removeLayer(layer); layer.dispose(); satellite.dispose(); osm.dispose();
      layerRef.current = null; sourcesRef.current = null;
    };
  }, [map]);

  useEffect(() => {
    const source = sourcesRef.current?.[baseMap];
    if (source) layerRef.current?.setSource(source);
  }, [map, baseMap]);

  const errorSource = baseMap === 'osm-dark' ? 'osm' : baseMap;
  if (!errors[errorSource]) return null;
  return <div className="imagery-error" role="status">Some {baseMap === 'satellite' ? 'satellite' : 'OpenStreetMap'} tiles could not load. Check your internet connection. <button onClick={() => {
    setErrors((current) => ({ ...current, [errorSource]: false }));
    sourcesRef.current?.[baseMap].refresh();
  }}>Retry</button></div>;
}
