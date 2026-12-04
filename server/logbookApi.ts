import type { IncomingMessage, ServerResponse } from 'node:http';
import { isId, isRecord } from '../shared/logbook.js';
import { createLogbookStore, LogbookError } from './logbookStore.js';

export function createLogbookApi(directory: string) {
  const store = createLogbookStore(directory);
  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const path = new URL(request.url ?? '/', 'http://polar.local').pathname;
      const parts = path.split('/').filter(Boolean);
      if (parts[0] !== 'api' || parts[1] !== 'logbooks' || parts.length > 5) throw new LogbookError(404, 'Logbook endpoint not found.');
      if ((parts[2] && !isId(parts[2])) || (parts[4] && !isId(parts[4])) || (parts[3] && parts[3] !== 'entries')) throw new LogbookError(400, 'Invalid logbook or entry ID.');
      const send = (value: unknown, status = 200) => { response.statusCode = status; response.end(JSON.stringify(value)); };
      if (request.method === 'GET' && parts.length <= 3) {
        const value = parts[2] ? await store.read(parts[2]) : await store.list();
        const revision = Array.isArray(value) ? value.reduce((sum, book) => sum + book.revision, 0) : value.revision;
        const etag = `"${revision}"`;
        response.setHeader('ETag', etag);
        response.setHeader('Cache-Control', 'private, no-cache');
        if (request.headers['if-none-match'] === etag) { response.statusCode = 304; response.end(); }
        else send(value);
        return;
      }
      if (!['POST', 'PATCH', 'DELETE'].includes(request.method ?? '')) throw new LogbookError(405, 'Method not allowed.');
      if (request.headers.origin) {
        const origin = new URL(request.headers.origin);
        if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== request.headers.host) throw new LogbookError(403, 'Use the logbook through its Polar host.');
      }
      if (!request.headers['content-type']?.startsWith('application/json')) throw new LogbookError(415, 'Send logbook changes as JSON.');
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of request) {
        const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        size += bytes.length;
        if (size > 64000) throw new LogbookError(413, 'Logbook request is too large.');
        chunks.push(bytes);
      }
      let input: unknown;
      try { input = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new LogbookError(400, 'Invalid JSON.'); }
      if (!isRecord(input)) throw new LogbookError(400, 'Invalid logbook change.');
      if (request.method === 'POST' && parts.length === 2) send(await store.create(input), 201);
      else if (request.method === 'POST' && parts.length === 4) send(await store.change(parts[2], 'add', input), 201);
      else if (parts.length === 5 && (request.method === 'PATCH' || request.method === 'DELETE')) send(await store.change(parts[2], request.method === 'PATCH' ? 'edit' : 'delete', input, parts[4]));
      else throw new LogbookError(404, 'Logbook endpoint not found.');
    } catch (error) {
      const known = error instanceof LogbookError;
      if (!known) console.error('Logbook storage request failed:', error);
      response.statusCode = known ? error.status : 503;
      response.end(JSON.stringify({ error: known ? error.message : 'Logbook storage is unavailable. Your draft has not been discarded.' }));
    }
  };
  return { handler, close: store.close };
}
