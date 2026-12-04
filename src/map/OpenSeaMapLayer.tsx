import { useEffect } from 'react';
import type Map from 'ol/Map.js';
import TileLayer from 'ol/layer/Tile.js';
import XYZ from 'ol/source/XYZ.js';
import type { TileLoadStatus } from './mapLayers';

type Props = { map: Map; enabled: boolean; retryKey: number; onStatus: (status: TileLoadStatus) => void };

export function OpenSeaMapLayer({ map, enabled, retryKey, onStatus }: Props) {
  useEffect(() => {
    if (!enabled) { onStatus('idle'); return; }
    let pending = 0, failed = false;
    const source = new XYZ({
      url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
      maxZoom: 18,
      crossOrigin: 'anonymous',
      attributions: 'Seamarks © <a href="https://www.openseamap.org/" target="_blank" rel="noopener noreferrer">OpenSeaMap</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
    });
    const report = () => onStatus(failed ? 'error' : pending ? 'loading' : 'ready');
    const start = () => { pending++; report(); };
    const complete = () => { pending = Math.max(0, pending - 1); report(); };
    const error = () => { failed = true; complete(); };
    source.on('tileloadstart', start); source.on('tileloadend', complete); source.on('tileloaderror', error);
    const layer = new TileLayer({ className: 'openseamap-layer', source, zIndex: 0.6 });
    map.addLayer(layer);
    onStatus('ready');
    return () => {
      source.un('tileloadstart', start); source.un('tileloadend', complete); source.un('tileloaderror', error);
      map.removeLayer(layer); layer.dispose(); source.dispose();
    };
  }, [map, enabled, retryKey, onStatus]);
  return null;
}
