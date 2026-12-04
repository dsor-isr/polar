import { test as base } from '@playwright/test';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLogbookApi } from '../../server/logbookApi';

type SharedLogbook = { folder: string; offline: (value: boolean) => void; loseNextSave: () => void };
export const test = base.extend<{ logbook: SharedLogbook }>({
  logbook: async ({ context }, use) => {
    const folder = await mkdtemp(join(tmpdir(), 'polar-browser-logbook-'));
    const api = createLogbookApi(folder);
    const server = createServer((request, response) => { void api.handler(request, response); });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('No test server address');
    const origin = `http://127.0.0.1:${address.port}`;
    let offline = false, loseSave = false;
    // Actual HTTP API and disk persistence, isolated from the operator's real logbooks.
    await context.route('**/api/logbooks**', async (route) => {
      if (offline) { await route.abort(); return; }
      const request = route.request();
      const response = await route.fetch({ url: origin + new URL(request.url()).pathname, headers: { ...request.headers(), origin, host: new URL(origin).host } });
      if (loseSave && request.method() !== 'GET') { loseSave = false; await route.abort(); return; }
      await route.fulfill({ response });
    });
    try { await use({ folder, offline: (value) => { offline = value; }, loseNextSave: () => { loseSave = true; } }); }
    finally {
      await Promise.all(context.pages().map((page) => page.close()));
      server.closeIdleConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
      await api.close(); await rm(folder, { recursive: true, force: true });
    }
  },
});
