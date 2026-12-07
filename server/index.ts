import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLogbookApi } from './logbookApi.js';
import { createTelemetryApi } from './telemetryApi.js';
import { LEGACY_HOST_ENV, LEGACY_LOGBOOK_DIRECTORY_ENV } from '../shared/legacyNames.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const dist = resolve(root, 'dist');
const directory = resolve(process.env.POLAR_LOGBOOK_DIR || process.env[LEGACY_LOGBOOK_DIRECTORY_ENV] || resolve(root, 'data/logbooks'));
const api = createLogbookApi(directory);
const telemetry = await createTelemetryApi(process.env.POLAR_TELEMETRY_DIR || resolve(root, 'data/telemetry'));
const contentTypes: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url ?? '/', 'http://polar.local').pathname;
    if (path === '/api/logbooks' || path.startsWith('/api/logbooks/')) { await api.handler(request, response); return; }
    if (path.startsWith('/api/telemetry/')) { await telemetry.handler(request, response); return; }
    if (path.startsWith('/api/')) { response.writeHead(404); response.end(); return; }
    if (request.method !== 'GET' && request.method !== 'HEAD') { response.writeHead(405); response.end(); return; }
    const name = decodeURIComponent(path);
    const filename = resolve(dist, `.${name === '/' || !extname(name) ? '/index.html' : name}`);
    if (!filename.startsWith(dist + sep)) { response.writeHead(403); response.end(); return; }
    const data = await readFile(filename);
    response.setHeader('Content-Type', contentTypes[extname(filename)] || 'application/octet-stream');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Cache-Control', name.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    response.end(request.method === 'HEAD' ? undefined : data);
  } catch { response.writeHead(404); response.end('File not found. Build Polar before starting the server.'); }
});
const port = Number(process.env.PORT || 5180);
server.listen(port, process.env.POLAR_HOST || process.env[LEGACY_HOST_ENV] || '127.0.0.1', () => {
  const address = server.address();
  console.log(`Polar listening on ${typeof address === 'object' && address ? address.port : port}; logbooks: ${directory}`);
});
const shutdown = () => { server.close(() => { void Promise.all([api.close(), telemetry.close()]).then(() => process.exit(0), (error: unknown) => { console.error(error); process.exit(1); }); }); server.closeIdleConnections(); };
process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
