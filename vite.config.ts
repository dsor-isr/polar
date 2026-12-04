import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { createLogbookApi } from './server/logbookApi.js';
import { LEGACY_LOGBOOK_DIRECTORY_ENV } from './shared/legacyNames.js';

export default defineConfig({
  plugins: [{
    name: 'polar-logbook',
    configureServer(server) {
      const api = createLogbookApi(process.env.POLAR_LOGBOOK_DIR || process.env[LEGACY_LOGBOOK_DIRECTORY_ENV] || resolve('data/logbooks'));
      server.middlewares.use('/api/logbooks', (request, response) => {
        request.url = `/api/logbooks${request.url ?? ''}`;
        void api.handler(request, response);
      });
      server.httpServer?.once('close', () => { void api.close().catch(console.error); });
    },
    configurePreviewServer(server) {
      const api = createLogbookApi(process.env.POLAR_LOGBOOK_DIR || process.env[LEGACY_LOGBOOK_DIRECTORY_ENV] || resolve('data/logbooks'));
      server.middlewares.use('/api/logbooks', (request, response) => {
        request.url = `/api/logbooks${request.url ?? ''}`;
        void api.handler(request, response);
      });
      server.httpServer.once('close', () => { void api.close().catch(console.error); });
    },
  }],
});
