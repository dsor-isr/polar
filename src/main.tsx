import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { MapView } from './map/MapView';
import { migrateBrowserBranding } from './legacyMigration';
import { LogbookPage } from './logbook/LogbookPage';
import { readDetachedLogbook } from './logbook/detachedLogbook';
import 'ol/ol.css';
import './styles.css';
import './survey/survey.css';

const startupWarning = migrateBrowserBranding();
const logbookTab = window.location.pathname.replace(/\/$/, '') === '/logbook';
const detachedState = logbookTab ? readDetachedLogbook() : null;
if (logbookTab) document.title = 'Logbook · Polar';
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {logbookTab ? <LogbookPage initial={detachedState} /> : <MapView startupWarning={startupWarning} />}
  </StrictMode>,
);
