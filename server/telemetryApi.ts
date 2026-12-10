import type { IncomingMessage, ServerResponse } from 'node:http';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isLoopChannel, isRecord, validTelemetryConfig } from '../shared/telemetry.js';
import { isPidUpdate, parsePidParameters, parsePidResult, pidFields, pidServiceArgs } from '../shared/pidTuning.js';
import type { TelemetryConfig } from '../shared/telemetry.js';
import { TelemetryBuffer } from './telemetryBuffer.js';
import { collectTelemetry } from './telemetryCollector.js';
import { PathFollowingBuffer } from './pathFollowingBuffer.js';
import { isPfCommand, pfMethods } from '../shared/pathFollowing.js';

import { createCpfCoordinator } from './cpfCoordinator.js';
import { isCpfRequest } from '../shared/cpf.js';

class ApiError extends Error { constructor(public status: number, message: string) { super(message); } }

async function readJsonChange(request: IncomingMessage, limit = 4096): Promise<unknown> {
  if (request.headers.origin) {
    let origin: URL;
    try { origin = new URL(request.headers.origin); } catch { throw new ApiError(403, 'Invalid request origin.'); }
    if (!['http:', 'https:'].includes(origin.protocol) || origin.host !== request.headers.host) throw new ApiError(403, 'Use telemetry through its Polar host.');
  }
  if (!request.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'Send changes as JSON.');
  const chunks: Buffer[] = []; let size = 0;
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)); size += bytes.length;
    if (size > limit) throw new ApiError(413, 'Request is too large.');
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
  const pf = new PathFollowingBuffer();
  let collector = collectTelemetry(buffer, pf);
  const coordinateCpf = createCpfCoordinator(() => collector, pf);
  const tuning = new Set<string>();
  const pfCommands = new Set<string>();
  let writer: Promise<unknown> = Promise.resolve();
  let closed = false;
  const updateConfig = (next: TelemetryConfig) => {
    const operation = writer.then(async () => {
      if (closed) throw new Error('Telemetry server is closing.');
      await mkdir(directory, { recursive: true });
      await writeFile(`${filename}.tmp`, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 });
      await rename(`${filename}.tmp`, filename);
      const reconnect = next.rosbridgeUrl !== buffer.config.rosbridgeUrl;
      if (reconnect) { collector.close(); buffer.clear(); pf.clear(); }
      buffer.config = { ...next }; buffer.prune();
      if (reconnect) collector = collectTelemetry(buffer, pf);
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
      if (url.pathname === '/api/telemetry/cpf') {
        if (request.method === 'GET') {
          const id = url.searchParams.get('vehicle');
          if (!id || !/^[\w-]+$/.test(id) || !collector.hasVehicle(id)) throw new ApiError(400, 'Unknown vehicle.');
          const cpfConnection = collector;
          const generation = pf.generationId;
          const values = await cpfConnection.callService(`/${id}/cooperative/cpf/get_parameters`, 'rcl_interfaces/srv/GetParameters', { names: ['vehicle_id', 'adjacency_matrix', 'gains.event_triggered.k_epsilon', 'gains.event_triggered.c0', 'gains.event_triggered.c1', 'gains.event_triggered.alpha'] });
          if (cpfConnection !== collector || generation !== pf.generationId) throw new ApiError(409, 'ROS source changed during configuration read.');
          send({ generation, parameters: values, status: pf.snapshot(id, { metadataOnly: true }) }); return;
        }
        if (request.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
        const input = await readJsonChange(request, 1000000);
        if (!isCpfRequest(input)) throw new ApiError(400, 'Invalid fleet request.');
        send({ results: await coordinateCpf(input) }); return;
      }
      const pathFollowing = /^\/api\/telemetry\/vehicles\/([\w-]+)\/path-following(\/command)?$/.exec(url.pathname);
      if (pathFollowing) {
        const id = pathFollowing[1];
        if (!pathFollowing[2]) {
          if (request.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
          const after = Number(url.searchParams.get('after') ?? 0);
          const version = Number(url.searchParams.get('version') ?? 0);
          if (!Number.isSafeInteger(after) || after < 0 || !Number.isSafeInteger(version) || version < 0) throw new ApiError(400, 'Invalid mission cursor.');
          send(pf.snapshot(id, { generation: url.searchParams.get('generation'), runId: url.searchParams.get('runId'), version, after, metadataOnly: url.searchParams.get('metadata') === '1' }));
          return;
        }
        if (request.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
        const connection = collector;
        const input = await readJsonChange(request);
        if (!isPfCommand(input)) throw new ApiError(400, 'Invalid PF command or gains. Enter all required finite values; lookahead/frequency/damping must be positive.');
        const state = pf.snapshot(id, { metadataOnly: true });
        if (connection !== collector || input.generation !== state.generation) throw new ApiError(409, 'Telemetry source changed. Reopen the PF control.');
        if (!collector.hasVehicle(id) || state.connection !== 'connected' || state.missionStatus === null) throw new ApiError(503, 'Current mission status is unavailable on the GCS.');
        if (pfCommands.has(id)) throw new ApiError(409, 'A PF command for this vehicle is already pending.');
        if (input.revision !== state.revision) throw new ApiError(409, 'Mission status or PF method changed. Reopen the control before applying.');
        let suffix: string;
        let type = 'std_srvs/srv/Trigger';
        let args: Record<string, string | number | number[]> = {};
        if (input.action === 'start') {
          if (state.missionStatus === 6) throw new ApiError(409, 'Path following is already active.');
          suffix = 'Start';
        } else if (input.action === 'stop') {
          if (state.missionStatus !== 6) throw new ApiError(409, 'Path following is not active.');
          suffix = 'Stop';
        } else {
          const method = pfMethods.find((entry) => entry.id === input.method)!;
          if (input.action === 'method') {
            if (state.missionStatus === 6) throw new ApiError(409, 'Stop path following before changing method.');
            suffix = method.service;
          } else {
            if (state.missionStatus !== 6 || state.method !== input.method || state.debugReceivedAtMs === null || state.nowMs - state.debugReceivedAtMs > 1500) throw new ApiError(409, 'Fresh PF data for this method is required. Start PF and reopen the control.');
            if (input.action === 'gains') { suffix = 'UpdateGains'; type = 'farol2_path_following/srv/UpdateGainsPF'; args = { gains: input.gains }; }
            else { suffix = 'ResetVT'; type = 'farol2_path_following/srv/ResetVT'; args = { value: input.value }; }
          }
        }
        if (!pf.hasService(id, suffix)) throw new ApiError(503, `PF service ${suffix} is unavailable for this vehicle.`);
        pfCommands.add(id);
        try {
          const result = await connection.callService(`/${id}/path_following/${suffix}`, type, args);
          if (connection !== collector) throw new ApiError(409, 'Telemetry source changed before acknowledgement. The command may have executed; it will not be retried.');
          if (!isRecord(result) || typeof result.success !== 'boolean') throw new ApiError(502, 'ROS returned an invalid acknowledgement. The command may have executed; it will not be retried.');
          if (!result.success) throw new ApiError(409, typeof result.message === 'string' && result.message ? result.message : 'The PF controller rejected the request.');
          if (input.action === 'method') pf.setMethod(id, input.method);
          send({ success: true, message: typeof result.message === 'string' ? result.message : 'PF command acknowledged.' });
        } finally { pfCommands.delete(id); }
        return;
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
