import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isLoopChannel, isRecord, validTelemetryConfig } from '../shared/telemetry.js';
import { isPidUpdate, parsePidParameters, parsePidResult, pidFields, pidServiceArgs } from '../shared/pidTuning.js';
import type { TelemetryConfig } from '../shared/telemetry.js';
import { TelemetryBuffer } from './telemetryBuffer.js';
import { collectTelemetry } from './telemetryCollector.js';

class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

async function readJsonChange(request: IncomingMessage): Promise<unknown> {
  if (request.headers.origin) {
    let origin: URL;
    try { origin = new URL(request.headers.origin); } catch { throw new ApiError(403, 'Invalid request origin.'); }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== request.headers.host) throw new ApiError(403, 'Use telemetry through its Polar host.');
  }
  if (!request.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'Send changes as JSON.');
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)); size += bytes.length;
    if (size > 4096) throw new ApiError(413, 'Request is too large.');
    chunks.push(bytes);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw new ApiError(400, 'Invalid JSON.'); }
}

export async function createTelemetryApi(directory: string, defaultUrl = process.env.POLAR_ROSBRIDGE_URL || 'ws://127.0.0.1:9090') {
  const filename = join(directory, 'settings.json');
  let config: TelemetryConfig = { retentionSeconds: 300, rosbridgeUrl: defaultUrl };
  try {
    const saved: unknown = JSON.parse(await readFile(filename, 'utf8'));
    if (!validTelemetryConfig(saved)) throw new Error(`Invalid GCS telemetry settings in ${filename}`);
    config = saved;
  } catch (error) {
    if (!isRecord(error) || error.code !== 'ENOENT') throw error;
  }
  if (!validTelemetryConfig(config)) throw new Error('Invalid POLAR_ROSBRIDGE_URL; use ws:// or wss:// without credentials.');
  const buffer = new TelemetryBuffer(config);
  let collector = collectTelemetry(buffer);
  const tuning = new Set<string>();
  let writer: Promise<unknown> = Promise.resolve();
  let closed = false;
  const updateConfig = (next: TelemetryConfig) => {
    const operation = writer.then(async () => {
      if (closed) throw new Error('Telemetry server is closing.');
      await mkdir(directory, { recursive: true });
      await writeFile(`${filename}.tmp`, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
      await rename(`${filename}.tmp`, filename);
      const reconnect = next.rosbridgeUrl !== buffer.config.rosbridgeUrl;
      if (reconnect) { collector.close(); buffer.clear(); }
      buffer.config = { ...next }; buffer.prune();
      if (reconnect) collector = collectTelemetry(buffer);
    });
    writer = operation.catch(() => undefined);
    return operation;
  };
  const handler = async (request: IncomingMessage, response: ServerResponse) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Content-Type', 'application/json; charset=utf-8');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      const url = new URL(request.url ?? '/', 'http://polar.local');
      const send = (value: unknown) => response.end(JSON.stringify(value));
      if (url.pathname === '/api/telemetry/config') {
        if (request.method === 'GET') { send(buffer.config); return; }
        if (request.method !== 'PATCH') throw new ApiError(405, 'Method not allowed.');
        const input = await readJsonChange(request);
        if (!validTelemetryConfig(input)) throw new ApiError(400, 'Use a buffer duration of 30–3600 seconds and a valid ws:// or wss:// GCS address.');
        await updateConfig({ retentionSeconds: input.retentionSeconds, rosbridgeUrl: input.rosbridgeUrl });
        send(buffer.config); return;
      }
      const pid = /^\/api\/telemetry\/vehicles\/([\w-]+)\/pid\/([a-z_]+)$/.exec(url.pathname);
      if (pid) {
        const [, id, channel] = pid;
        const connection = collector;
        if (!isLoopChannel(channel)) throw new ApiError(400, 'Unknown PID controller.');
        if (!collector.hasVehicle(id)) throw new ApiError(503, 'This vehicle is not currently discovered on the GCS ROS connection.');
        const key = `${id}/${channel}`;
        if (tuning.has(key)) throw new ApiError(409, 'An update for this controller is already pending.');
        if (request.method === 'GET') {
          const generation = url.searchParams.get('generation');
          if (generation !== buffer.generationId) throw new ApiError(409, 'Telemetry source changed. Resume live telemetry and reopen tuning.');
          const settings = parsePidParameters(await connection.callService(`/${id}/inner_loop/get_parameters`, 'rcl_interfaces/srv/GetParameters', { names: pidFields.map((field) => `${channel}.${field}`) }));
          if (connection !== collector) throw new ApiError(409, 'Telemetry source changed. Resume live telemetry and reopen tuning.');
          send({ settings, generation });
          return;
        }
        if (request.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
        const input = await readJsonChange(request);
        if (!isPidUpdate(input)) throw new ApiError(400, 'Enter finite PID values. Frequency, damping ratio and model mass/inertia must be positive and produce finite gains.');
        if (input.generation !== buffer.generationId || connection !== collector) throw new ApiError(409, 'Telemetry source changed. Resume live telemetry and reopen tuning.');
        let args: ReturnType<typeof pidServiceArgs>;
        try { args = pidServiceArgs(channel, input.settings, input.model); } catch (error) { throw new ApiError(400, error instanceof Error ? error.message : 'Invalid tuning values.'); }
        // Check again after reading the body so concurrent browsers cannot both send.
        if (tuning.has(key)) throw new ApiError(409, 'An update for this controller is already pending.');
        tuning.add(key);
        try {
          const result = parsePidResult(await connection.callService(`/${id}/inner_loop/change_pid_params`, 'farol2_inner_loop/srv/ChangePidParams', args));
          send(result);
        } finally { tuning.delete(key); }
        return;
      }
      const match = /^\/api\/telemetry\/vehicles\/([\w-]+)$/.exec(url.pathname);
      if (!match) throw new ApiError(404, 'Telemetry endpoint not found.');
      if (request.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
      const seconds = Number(url.searchParams.get('seconds') ?? 60);
      const after = Number(url.searchParams.get('after') ?? 0);
      if (!Number.isInteger(seconds) || seconds < 1 || seconds > 3600 || !Number.isSafeInteger(after) || after < 0) throw new ApiError(400, 'Invalid history range or cursor.');
      send(buffer.snapshot(match[1], seconds, after, url.searchParams.get('generation')));
    } catch (error) {
      if (!(error instanceof ApiError)) console.error('GCS telemetry request failed:', error);
      response.statusCode = error instanceof ApiError ? error.status : 503;
      response.end(JSON.stringify({ error: error instanceof Error ? error.message : 'GCS telemetry is unavailable.' }));
    }
  };
  return { handler, close: async () => { closed = true; collector.close(); await writer; } };
}
