import type { TileLoadStatus, MapLayerSettings, OverpassStatus } from './mapLayers';
import { OVERPASS_EUROPE_ONLY } from './overpass';

type Props = {
  settings: MapLayerSettings; status: TileLoadStatus; onChange: (settings: MapLayerSettings) => void; onRetry: () => void;
  openSeaMapStatus: TileLoadStatus; onRetryOpenSeaMap: () => void;
  overpassStatus: OverpassStatus; onRetryOverpass: () => void; onInspectMarkers: () => void;
  expoStatus: TileLoadStatus; onRetryExpo: () => void; onZoomToExpo: () => void;
};

export function MapLayersPanel({ settings, status, onChange, onRetry, openSeaMapStatus, onRetryOpenSeaMap, overpassStatus, onRetryOverpass, onInspectMarkers, expoStatus, onRetryExpo, onZoomToExpo }: Props) {
  return <section className="map-layers-panel" aria-labelledby="map-layers-heading">
    <h2 id="map-layers-heading">Map layers</h2>
    <div className="map-base-layer"><label htmlFor="base-map">Base map</label><select id="base-map" value={settings.baseMap} onChange={(event) => {
      const baseMap = event.target.value;
      if (baseMap === 'satellite' || baseMap === 'osm' || baseMap === 'osm-dark') onChange({ ...settings, baseMap });
    }}><option value="satellite">Esri Satellite</option><option value="osm">OpenStreetMap</option><option value="osm-dark">OpenStreetMap (Dark)</option></select></div>
    <label className="map-layer-toggle"><input type="checkbox" checked={settings.bathymetry} onChange={(event) => onChange({ ...settings, bathymetry: event.target.checked })} /><span>EMODnet bathymetry</span></label>
    <label className="map-layer-opacity" htmlFor="bathymetry-opacity">Bathymetry opacity <output>{Math.round(settings.bathymetryOpacity * 100)}%</output></label>
    <input id="bathymetry-opacity" className="map-layer-slider" type="range" min="0" max="100" step="5" disabled={!settings.bathymetry} value={settings.bathymetryOpacity * 100}
      onChange={(event) => onChange({ ...settings, bathymetryOpacity: Number(event.target.value) / 100 })} />
    {settings.bathymetry && status === 'loading' && <p className="map-layer-status" role="status">Loading bathymetry…</p>}
    {settings.bathymetry && status === 'error' && <div className="map-layer-error" role="alert">Some bathymetry tiles could not load. <button type="button" onClick={onRetry}>Retry bathymetry</button></div>}
    <div className="map-layer-option">
      <label className="map-layer-toggle"><input type="checkbox" checked={settings.expoBathymetry} onChange={(event) => onChange({ ...settings, expoBathymetry: event.target.checked })} /><span>EXPO bathymetry</span></label>
      {settings.expoBathymetry && <>
        <button type="button" className="panel-toggle inspect-nautical" onClick={onZoomToExpo}>Zoom to survey</button>
        <div className="survey-legend" aria-label="Survey Z colour scale"><span>−2.66 m</span><span>+0.86 m</span></div>
        <p className="map-layer-status">Survey Z · vertical reference unknown</p>
        {expoStatus === 'loading' && <p className="map-layer-status" role="status">Loading EXPO bathymetry…</p>}
        {expoStatus === 'error' && <div className="map-layer-error" role="alert">EXPO bathymetry could not load. <button type="button" onClick={onRetryExpo}>Retry EXPO bathymetry</button></div>}
      </>}
    </div>
    <div className="map-layer-option">
      <label className="map-layer-toggle"><input type="checkbox" checked={settings.openSeaMap} onChange={(event) => onChange({ ...settings, openSeaMap: event.target.checked })} /><span>OpenSeaMap</span></label>
      {settings.openSeaMap && openSeaMapStatus === 'loading' && <p className="map-layer-status" role="status">Loading OpenSeaMap…</p>}
      {settings.openSeaMap && openSeaMapStatus === 'error' && <div className="map-layer-error" role="alert">Some OpenSeaMap tiles could not load. <button type="button" onClick={onRetryOpenSeaMap}>Retry OpenSeaMap</button></div>}
    </div>
    <div className="map-layer-option">
      <label className="map-layer-toggle"><input type="checkbox" checked={settings.overpass} onChange={(event) => onChange({ ...settings, overpass: event.target.checked })} /><span>Overpass</span></label>
      {settings.overpass && <>
        <p className="map-layer-status">{OVERPASS_EUROPE_ONLY ? 'European coverage · simplified symbols' : 'Simplified symbols'}</p>
        {overpassStatus.state === 'loading' && <p className="map-layer-status" role="status">Loading nautical markers…</p>}
        {overpassStatus.state === 'zoom' && <p className="map-layer-status" role="status">{overpassStatus.message}</p>}
        {overpassStatus.state === 'ready' && overpassStatus.count === 0 && <p className="map-layer-status" role="status">No nautical markers in this area.</p>}
        {overpassStatus.state === 'error' && <div className="map-layer-error" role="alert">{overpassStatus.message} <button type="button" onClick={onRetryOverpass}>Retry Overpass</button></div>}
        {overpassStatus.count > 0 && <button type="button" className="inspect-nautical panel-toggle" onClick={onInspectMarkers}>Inspect markers</button>}
      </>}
    </div>
  </section>;
}
