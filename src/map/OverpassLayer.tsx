import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type Map from 'ol/Map.js';
import Overlay from 'ol/Overlay.js';
import Feature from 'ol/Feature.js';
import Point from 'ol/geom/Point.js';
import VectorLayer from 'ol/layer/Vector.js';
import VectorSource from 'ol/source/Vector.js';
import { fromLonLat, transformExtent } from 'ol/proj.js';
import { containsBounds, fetchNauticalMarkers, markerTitle, nauticalBounds } from './overpass';
import type { NauticalBounds, NauticalMarker } from './overpass';
import { nauticalStyle } from './nauticalStyles';
import type { OverpassStatus } from './mapLayers';

type Props = { map: Map; enabled: boolean; interactive: boolean; retryKey: number; inspectKey: number; onOpen: () => void; onStatus: (status: OverpassStatus) => void };
type CacheEntry = { bounds: NauticalBounds; markers: NauticalMarker[]; loadedAt: number };

export function OverpassLayer({ map, enabled, interactive, retryKey, inspectKey, onOpen, onStatus }: Props) {
  const [popupElement] = useState(() => document.createElement('div'));
  const [selected, setSelected] = useState<NauticalMarker | null>(null);
  const [markers, setMarkers] = useState<NauticalMarker[]>([]);
  const popupRef = useRef<Overlay | null>(null);
  const interactiveRef = useRef(interactive);
  interactiveRef.current = interactive;
  const inspectRef = useRef<() => void>(() => {});
  const openRef = useRef<(marker: NauticalMarker) => void>(() => {});
  const cacheRef = useRef<CacheEntry[]>([]);
  const lastRetryRef = useRef(retryKey);

  useEffect(() => {
    setSelected(null);
    setMarkers([]);
    if (!enabled) { onStatus({ state: 'idle', count: 0 }); return; }
    if (retryKey !== lastRetryRef.current) { cacheRef.current = []; lastRetryRef.current = retryKey; }
    const source = new VectorSource<Feature<Point>>({
      attributions: 'Nautical data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a> · via <a href="https://wiki.openstreetmap.org/wiki/Overpass_API" target="_blank" rel="noopener noreferrer">Overpass API</a>',
    });
    const layer = new VectorLayer({ source, className: 'overpass-layer', zIndex: 0.7, updateWhileAnimating: true, updateWhileInteracting: true });
    layer.set('isOverpass', true);
    map.addLayer(layer);
    const popup = new Overlay({ element: popupElement, stopEvent: true, offset: [12, 12] });
    popupRef.current = popup;
    map.addOverlay(popup);
    let currentMarkers: NauticalMarker[] = [];
    let generation = 0;
    let controller: AbortController | null = null;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;

    const open = (marker: NauticalMarker) => {
      if (!interactiveRef.current) return;
      onOpen();
      const coordinate = fromLonLat([marker.longitude, marker.latitude]);
      // Position the popup in the clicked world copy without moving the map.
      const centerX = map.getView().getCenter()?.[0] ?? coordinate[0];
      const worldWidth = 40075016.68557849;
      coordinate[0] += Math.round((centerX - coordinate[0]) / worldWidth) * worldWidth;
      const [x, y] = map.getPixelFromCoordinate(coordinate);
      const [width, height] = map.getSize() ?? [0, 0];
      const popupWidth = Math.min(320, width - 32);
      const popupHeight = Math.min(380, height - 32, window.innerHeight * 0.55);
      popupElement.style.setProperty('--nautical-popup-width', `${popupWidth}px`);
      popupElement.style.setProperty('--nautical-popup-height', `${popupHeight}px`);
      popup.setPositioning('top-left');
      popup.setOffset([0, 0]);
      // Keep the information reachable when browsing a cached marker outside the viewport.
      popup.setPosition(map.getCoordinateFromPixel([Math.max(16, Math.min(width - popupWidth - 16, x + 12)), Math.max(16, Math.min(height - popupHeight - 16, y + 12))]));
      setSelected(marker);
    };
    openRef.current = open;
    inspectRef.current = () => {
      const extent = map.getView().calculateExtent(map.getSize());
      const feature = source.getFeaturesInExtent(extent)[0];
      const marker = currentMarkers.find((item) => item.id === feature?.getId()) ?? currentMarkers[0];
      if (marker) open(marker);
    };
    const click = (event: { pixel: number[] }) => {
      if (!interactiveRef.current) return;
      const feature = map.forEachFeatureAtPixel(event.pixel, (hit) => hit, { layerFilter: (candidate) => candidate === layer, hitTolerance: 8 });
      const marker = currentMarkers.find((item) => item.id === feature?.getId());
      if (marker) open(marker);
      else setSelected(null);
    };
    const show = (items: NauticalMarker[]) => {
      currentMarkers = items;
      source.clear();
      source.addFeatures(items.map((marker) => {
        const feature = new Feature(new Point(fromLonLat([marker.longitude, marker.latitude])));
        feature.setId(marker.id);
        const labelled = nauticalStyle(marker);
        const iconOnly = labelled.clone(); iconOnly.setText(null);
        feature.setStyle((_feature, resolution) => resolution < 12 ? labelled : iconOnly);
        return feature;
      }));
      setMarkers(items);
      onStatus({ state: 'ready', count: items.length });
    };
    const cancel = () => { generation++; controller?.abort(); clearTimeout(debounce); };
    const load = async () => {
      const extent = transformExtent(map.getView().calculateExtent(map.getSize()), 'EPSG:3857', 'EPSG:4326');
      const zoom = map.getView().getZoom() ?? 0;
      const visible = nauticalBounds(extent, zoom, 0);
      const bounds = nauticalBounds(extent, zoom);
      if (!bounds || !visible) {
        source.clear(); currentMarkers = []; setMarkers([]);
        onStatus({ state: 'zoom', count: 0, message: 'Zoom in to load nautical markers.' });
        return;
      }
      const now = Date.now();
      cacheRef.current = cacheRef.current.filter((entry) => now - entry.loadedAt < 15 * 60_000);
      const cached = cacheRef.current.find((entry) => containsBounds(entry.bounds, visible));
      if (cached) { show(cached.markers); return; }
      const requestGeneration = generation;
      const request = new AbortController(); controller = request;
      const timeout = setTimeout(() => request.abort(), 30_000);
      onStatus({ state: 'loading', count: currentMarkers.length });
      try {
        const items = await fetchNauticalMarkers(bounds, request.signal);
        if (disposed || requestGeneration !== generation) return;
        cacheRef.current = [{ bounds, markers: items, loadedAt: Date.now() }, ...cacheRef.current].slice(0, 6);
        show(items);
      } catch (error) {
        if (disposed || requestGeneration !== generation) return;
        source.clear(); currentMarkers = []; setMarkers([]);
        const message = request.signal.aborted ? 'Overpass request timed out. Try again.' : error instanceof Error ? error.message : 'Could not load nautical markers.';
        onStatus({ state: 'error', count: 0, message });
      } finally { clearTimeout(timeout); }
    };
    const move = () => { cancel(); setSelected(null); };
    const schedule = () => { cancel(); debounce = setTimeout(() => { void load(); }, 650); };
    map.on('click', click); map.on('movestart', move); map.on('moveend', schedule);
    schedule();
    return () => {
      disposed = true; cancel();
      map.un('click', click); map.un('movestart', move); map.un('moveend', schedule);
      map.removeOverlay(popup); popupRef.current = null;
      map.removeLayer(layer); layer.dispose(); source.dispose();
      inspectRef.current = () => {}; openRef.current = () => {};
    };
  }, [map, enabled, retryKey, onOpen, onStatus, popupElement]);

  useEffect(() => { if (inspectKey) inspectRef.current(); }, [inspectKey]);
  useEffect(() => { if (!interactive) setSelected(null); }, [interactive]);
  useEffect(() => { if (!selected) popupRef.current?.setPosition(undefined); }, [selected]);
  useEffect(() => {
    if (!selected) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setSelected(null); };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [selected]);

  if (!enabled || !interactive || !selected) return null;
  return createPortal(<section className="nautical-popup" role="region" aria-label="Nautical marker information">
    <div className="nautical-popup-header"><strong>{markerTitle(selected)}</strong><button type="button" aria-label="Close nautical information" onClick={() => setSelected(null)}>×</button></div>
    <div className="nautical-marker-select"><label htmlFor="nautical-marker-select">Marker</label><select id="nautical-marker-select" value={selected.id} onChange={(event) => {
      const marker = markers.find((item) => item.id === event.target.value);
      if (marker) openRef.current(marker);
    }}>{markers.map((marker) => <option key={marker.id} value={marker.id}>{markerTitle(marker)} · {marker.id}</option>)}</select></div>
    <p>{selected.type.replaceAll('_', ' ')} · {selected.latitude.toFixed(6)}, {selected.longitude.toFixed(6)}</p>
    {selected.osmType !== 'node' && <p>Representative center of a mapped area or feature.</p>}
    <dl>{Object.entries(selected.tags).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
    <a href={`https://www.openstreetmap.org/${selected.id}`} target="_blank" rel="noopener noreferrer">View on OpenStreetMap</a>
  </section>, popupElement);
}
