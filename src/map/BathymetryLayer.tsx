import { useEffect, useRef } from 'react';
import type Map from 'ol/Map.js';
import TileLayer from 'ol/layer/Tile.js';
import TileWMS from 'ol/source/TileWMS.js';
import { createXYZ } from 'ol/tilegrid.js';
import type { TileLoadStatus } from './mapLayers';

type Props = { map: Map; enabled: boolean; opacity: number; retryKey: number; onStatus: (status: TileLoadStatus) => void };

export function BathymetryLayer({ map, enabled, opacity, retryKey, onStatus }: Props) {
  const layerRef = useRef<TileLayer<TileWMS> | null>(null);
  const enabledRef = useRef(enabled);
  const progressRef = useRef<TileLoadStatus>('ready');
  enabledRef.current = enabled;
  useEffect(() => {
    let pending = 0, failed = false;
    progressRef.current = 'ready';
    const source = new TileWMS({
      url: 'https://ows.emodnet-bathymetry.eu/wms',
      params: { LAYERS: 'emodnet:mean_multicolour', VERSION: '1.1.1', FORMAT: 'image/png', TRANSPARENT: true, STYLES: '' },
      projection: 'EPSG:3857',
      // Past this scale, enlarge cached imagery rather than request finer images of the same grid.
      tileGrid: createXYZ({ maxZoom: 14 }),
      crossOrigin: 'anonymous',
      attributions: 'Bathymetry © <a href="https://emodnet.ec.europa.eu/en/bathymetry" target="_blank" rel="noopener noreferrer">EMODnet Bathymetry</a> · CC BY 4.0',
    });
    const report = () => {
      progressRef.current = failed ? 'error' : pending ? 'loading' : 'ready';
      if (enabledRef.current) onStatus(progressRef.current);
    };
    const start = () => { pending++; report(); };
    const complete = () => { pending = Math.max(0, pending - 1); report(); };
    const error = () => { failed = true; complete(); };
    source.on('tileloadstart', start); source.on('tileloadend', complete); source.on('tileloaderror', error);
    const layer = new TileLayer({ className: 'bathymetry-layer', source, zIndex: 0.5, visible: enabledRef.current, opacity: 0.7 });
    layerRef.current = layer;
    map.addLayer(layer);
    return () => {
      source.un('tileloadstart', start); source.un('tileloadend', complete); source.un('tileloaderror', error);
      map.removeLayer(layer); layer.dispose(); source.dispose(); layerRef.current = null;
    };
  }, [map, retryKey, onStatus]);
  useEffect(() => {
    layerRef.current?.setVisible(enabled);
    onStatus(enabled ? progressRef.current : 'idle');
  }, [map, retryKey, enabled, onStatus]);
  useEffect(() => { layerRef.current?.setOpacity(opacity); }, [map, retryKey, opacity]);
  return null;
}
