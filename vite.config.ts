import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { createLogbookApi } from './server/logbookApi.js';
import { createTelemetryApi } from './server/telemetryApi.js';
import { LEGACY_LOGBOOK_DIRECTORY_ENV } from './shared/legacyNames.js';

export default defineConfig({
  plugins: [{
    name: 'polar-logbook',
    async configureServer(server) {
      const telemetry = await createTelemetryApi(process.env.POLAR_TELEMETRY_DIR || resolve('data/telemetry'));
      server.middlewares.use('/api/telemetry', (request, response) => {
        request.url = `/api/telemetry${request.url ?? ''}`;
        void telemetry.handler(request, response);
      });
      server.httpServer?.once('close', () => { void telemetry.close().catch(console.error); });
      const api = createLogbookApi(process.env.POLAR_LOGBOOK_DIR || process.env[LEGACY_LOGBOOK_DIRECTORY_ENV] || resolve('data/logbooks'));
      server.middlewares.use('/api/logbooks', (request, response) => {
        request.url = `/api/logbooks${request.url ?? ''}`;
        void api.handler(request, response);
      });
      server.httpServer?.once('close', () => { void api.close().catch(console.error); });
    },
    async configurePreviewServer(server) {
      const telemetry = await createTelemetryApi(process.env.POLAR_TELEMETRY_DIR || resolve('data/telemetry'));
      server.middlewares.use('/api/telemetry', (request, response) => {
        request.url = `/api/telemetry${request.url ?? ''}`;
        void telemetry.handler(request, response);
      });
      server.httpServer.once('close', () => { void telemetry.close().catch(console.error); });
      const api = createLogbookApi(process.env.POLAR_LOGBOOK_DIR || process.env[LEGACY_LOGBOOK_DIRECTORY_ENV] || resolve('data/logbooks'));
      server.middlewares.use('/api/logbooks', (request, response) => {
        request.url = `/api/logbooks${request.url ?? ''}`;
        void api.handler(request, response);
      });
      server.httpServer.once('close', () => { void api.close().catch(console.error); });
    },
  }],
});
