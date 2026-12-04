import { useEffect, useRef, useState } from 'react';
import type Map from 'ol/Map.js';
import WebGLTileLayer from 'ol/layer/WebGLTile.js';
import GeoTIFF from 'ol/source/GeoTIFF.js';
import { transformExtent } from 'ol/proj.js';
import surveyUrl from '../assets/bathymetry/Expo_multibeam.tif?url';
import type { TileLoadStatus } from './mapLayers';

export function zoomToExpoSurvey(map: Map): void {
  const extent = transformExtent([491766.5, 4290521, 492013, 4290920], 'EPSG:32629', map.getView().getProjection());
  map.getView().fit(extent, { padding: [50, 50, 50, 320], maxZoom: 20, duration: 300 });
}

type Props = { map: Map; enabled: boolean; retryKey: number; onStatus: (status: TileLoadStatus) => void };

export function ExpoBathymetryLayer({ map, enabled, retryKey, onStatus }: Props) {
  const [activated, setActivated] = useState(enabled);
  const layerRef = useRef<WebGLTileLayer | null>(null);
  const enabledRef = useRef(enabled);
  const statusRef = useRef<TileLoadStatus>('idle');
  enabledRef.current = enabled;
  useEffect(() => { if (enabled) setActivated(true); }, [enabled]);
  useEffect(() => {
    if (!activated) return;
    let active = true;
    const report = (status: TileLoadStatus) => {
      if (!active) return;
      statusRef.current = status;
      if (enabledRef.current) onStatus(status);
    };
    report('loading');
    const source = new GeoTIFF({
      sources: [{ url: surveyUrl, nodata: -9999 }],
      // The bundled survey is small; also accept servers without HTTP range support.
      sourceOptions: { allowFullFile: true },
      normalize: false,
      interpolate: false,
      transition: 0,
    });
    const failed = () => report('error');
    const sourceChanged = () => { if (source.getState() === 'error') failed(); };
    source.on('change', sourceChanged);
    source.on('tileloaderror', failed);
    const layer = new WebGLTileLayer({
      className: 'expo-bathymetry-layer', source, zIndex: 0.55, opacity: 0.8, visible: enabledRef.current,
      style: {
        // Band 1 retains survey Z; band 2 masks the GeoTIFF's missing cells.
        color: ['case', ['==', ['band', 2], 0], [0, 0, 0, 0],
          ['interpolate', ['linear'], ['band', 1], -2.66, '#143f80', -1.5, '#24a7b8', 0, '#f2db82', 0.86, '#b65931']],
      },
    });
    layerRef.current = layer;
    map.addLayer(layer);
    void source.getView().then(() => report('ready'), failed);
    return () => {
      active = false;
      source.un('tileloaderror', failed);
      source.un('change', sourceChanged);
      map.removeLayer(layer); layer.dispose(); source.dispose();
      layerRef.current = null;
    };
  }, [map, activated, retryKey, onStatus]);
  useEffect(() => {
    layerRef.current?.setVisible(enabled);
    onStatus(enabled ? statusRef.current : 'idle');
  }, [map, activated, enabled, retryKey, onStatus]);
  return null;
}
