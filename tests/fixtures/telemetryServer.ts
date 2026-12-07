import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket, { WebSocketServer } from 'ws';
import { createTelemetryApi } from '../../server/telemetryApi';
import { isRecord } from '../../shared/telemetry';
import { isPidSettings, pidFields } from '../../shared/pidTuning';
import type { PidSettings } from '../../shared/pidTuning';

export async function telemetryServer() {
  const folder = await mkdtemp(join(tmpdir(), 'polar-telemetry-'));
  const peer = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => peer.once('listening', resolve));
  const address = peer.address();
  if (typeof address === 'string') throw new Error('No ROS test peer address');
  const source = `ws://127.0.0.1:${address.port}`;
  const requests: Record<string, unknown>[] = [];
  let connections = 0;
  let subscribed = new Set<string>();
  const gains = new Map<string, PidSettings>();
  let tuneResponse: 'success' | 'reject' | 'drop' | 'malformed' | 'disconnect' | 'hold' = 'success';
  let parameterResponse: unknown = null;
  const held: (() => void)[] = [];
  peer.on('connection', (socket) => {
    connections++;
    subscribed = new Set();
    socket.on('message', (raw) => {
      const request: unknown = JSON.parse(raw.toString());
      if (!isRecord(request)) return;
      requests.push(request);
      if (request.op === 'call_service' && request.service === '/rosapi/topics') socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: {
        topics: ['/medusa02/inner_loop/status', '/medusa02/nav/filter/state', ...['velocity', 'attitude', 'angular_velocity', 'depth', 'altitude'].map((kind) => `/medusa02/inner_loop/ref/${kind}`)],
        types: ['farol2_inner_loop/msg/InnerLoopStatus', 'farol2_interfaces/msg/NavigationState', ...Array(3).fill('geometry_msgs/msg/Vector3'), ...Array(2).fill('std_msgs/msg/Float32')],
      } }));
      if (request.op === 'call_service' && typeof request.service === 'string' && request.service.endsWith('/inner_loop/get_parameters')) {
        const names = isRecord(request.args) && Array.isArray(request.args.names) ? request.args.names : [];
        const controller = String(names[0] ?? '').split('.')[0];
        const current = gains.get(controller) ?? { kp: controller === 'depth' ? 2.5 : 1.5, ki: .2, kd: .1, tau_min: -10, tau_max: 10 };
        gains.set(controller, current);
        socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: parameterResponse ?? { values: pidFields.map((field) => ({ type: 3, double_value: current[field] })) } }));
      }
      if (request.op === 'call_service' && typeof request.service === 'string' && request.service.endsWith('/inner_loop/change_pid_params')) {
        const args = request.args;
        if (!isRecord(args) || typeof args.controller !== 'string' || !isPidSettings(args)) throw new Error('Invalid tuning request sent to controlled peer');
        const current = gains.get(args.controller) ?? { kp: 1.5, ki: .2, kd: .1, tau_min: -10, tau_max: 10 };
        const model = typeof args.w0 === 'number' && args.w0 > 0 && typeof args.xi === 'number' && args.xi > 0 && typeof args.mr === 'number' && args.mr > 0
          ? { kp: args.mr * args.w0 * args.w0 * (1 + 20 * args.xi * args.xi), ki: args.mr * 10 * args.xi * args.w0 ** 3, kd: args.mr * 12 * args.xi * args.w0 } : null;
        if (tuneResponse !== 'reject' && tuneResponse !== 'malformed') gains.set(args.controller, { kp: model?.kp ?? args.kp, ki: model?.ki ?? args.ki, kd: model?.kd ?? args.kd,
          tau_min: args.tau_min === 0 ? current.tau_min : args.tau_min, tau_max: args.tau_max === 0 ? current.tau_max : args.tau_max });
        const reply = () => socket.send(JSON.stringify({ op: 'service_response', id: request.id, result: true, values: tuneResponse === 'malformed' ? {} : {
          success: tuneResponse !== 'reject', message: tuneResponse === 'reject' ? 'Unavailable channel' : 'Gains updated; channel reset. lpf_wc remains a startup parameter.',
        } }));
        if (tuneResponse === 'hold') held.push(reply);
        else if (tuneResponse === 'disconnect') socket.terminate();
        else if (tuneResponse !== 'drop') reply();
      }
      if (request.op === 'subscribe' && typeof request.topic === 'string') subscribed.add(request.topic);
    });
  });
  const api = await createTelemetryApi(folder, source);
  const server = createServer((request, response) => { void api.handler(request, response); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const http = server.address();
  if (!http || typeof http === 'string') throw new Error('No API test address');
  const origin = `http://127.0.0.1:${http.port}`;
  return { folder, source, origin, requests, connections: () => connections, subscribed: () => subscribed,
    setTuneResponse: (value: typeof tuneResponse) => { tuneResponse = value; },
    setParameterResponse: (value: unknown) => { parameterResponse = value; },
    releaseTune: () => { for (const reply of held.splice(0)) reply(); },
    publish: (topic: string, msg: unknown) => { for (const socket of peer.clients) if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ op: 'publish', topic, msg })); },
    disconnect: () => { for (const socket of peer.clients) socket.terminate(); },
    close: async () => {
      await api.close();
      server.closeIdleConnections();
      await Promise.all([new Promise<void>((resolve) => server.close(() => resolve())), new Promise<void>((resolve) => peer.close(() => resolve()))]);
      await rm(folder, { recursive: true, force: true });
    },
  };
}
export async function waitFor(condition: () => boolean | Promise<boolean>, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) { if (await condition()) return; await new Promise((resolve) => setTimeout(resolve, 20)); }
  throw new Error('Timed out waiting for controlled telemetry peer');
}
