import WebSocket from 'ws';
import { isRecord, loopChannels, parseLoopStatus } from '../shared/telemetry.js';
import { referenceChannels } from '../src/vehicles/innerLoopReferences.js';
import type { ReferenceKind } from '../src/vehicles/innerLoopReferences.js';
import type { TelemetryBuffer } from './telemetryBuffer.js';
import { TelemetryInputs } from './telemetryInputs.js';
import type { PathFollowingBuffer } from './pathFollowingBuffer.js';
import type { RosServiceArgs } from '../shared/rosParameters.js';

type Topic = { id: string; kind: ReferenceKind | 'navigation' | 'status' | 'mission' | 'pf'; type: string };
const subscriptionId = (topic: string) => `polar-history-sub:${topic}`;

// One upstream connection per Polar host. Collection is passive; service calls
// occur only for explicit parameter reads or tuning requests from the API.
export function collectTelemetry(buffer: TelemetryBuffer, pf: PathFollowingBuffer) {
  let stopped = false;
  let socket: WebSocket;
  let reconnect: ReturnType<typeof setTimeout> | undefined;
  let discovery: ReturnType<typeof setInterval> | undefined;
  let pending: { id: string; sentAtMs: number } | null = null;
  let sequence = 0;
  const serviceCalls = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const rejectServices = () => {
    for (const call of serviceCalls.values()) {
      clearTimeout(call.timer);
      call.reject(new Error('GCS ROS connection closed before acknowledgement. Any requested update may have executed; it will not be retried.'));
    }
    serviceCalls.clear();
  };
  const callService = (service: string, type: string, args: RosServiceArgs): Promise<unknown> => {
    if (stopped || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error('GCS ROS connection is unavailable.'));
    if (serviceCalls.size >= 32) return Promise.reject(new Error('Too many ROS requests are pending. Please try again.'));
    return new Promise((resolve, reject) => {
      const id = `polar-pid-${++sequence}`;
      const timer = setTimeout(() => {
        serviceCalls.delete(id);
        reject(new Error('No ROS acknowledgement after 5 seconds. Any requested update may have executed; it will not be retried.'));
      }, 5000);
      serviceCalls.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ op: 'call_service', service, type, id, args }), (error) => {
        if (!error) return;
        const call = serviceCalls.get(id);
        if (!call) return;
        clearTimeout(call.timer); serviceCalls.delete(id);
        reject(new Error('Could not send the ROS request. Any requested update may have executed; it will not be retried.'));
      });
    });
  };
  const topics = new Map<string, Topic>();
  const inputs = new TelemetryInputs(buffer);
  const sample = setInterval(() => inputs.sample(), 100);
  const prune = setInterval(() => buffer.prune(), 1000);
  let discoveringServices = false;
  const connect = () => {
    if (stopped) return;
    buffer.connection = 'connecting';
    pf.connection = 'connecting';
    socket = new WebSocket(buffer.config.rosbridgeUrl, { handshakeTimeout: 5000, maxPayload: 2_000_000 });
    const send = (value: unknown) => socket.send(JSON.stringify(value));
    const discover = () => {
      if (pending) {
        if (Date.now() - pending.sentAtMs > 6000) socket.terminate();
        return;
      }
      pending = { id: `polar-history-topics-${++sequence}`, sentAtMs: Date.now() };
      send({ op: 'call_service', service: '/rosapi/topics', id: pending.id, args: {} });
      if (!discoveringServices) {
        discoveringServices = true;
        void callService('/rosapi/services', 'rosapi_msgs/srv/Services', {}).then((value) => {
          if (stopped) return;
          if (!isRecord(value) || !Array.isArray(value.services) || !value.services.every((service) => typeof service === 'string')) throw new Error('Invalid service discovery.');
          pf.setServices(value.services.filter((service: string) => /^\/[\w-]+\/path_following\/[\w]+$/.test(service)));
        }).catch(() => { if (!stopped) pf.setServices(null); }).finally(() => { discoveringServices = false; });
      }
    };
    socket.on('open', () => { buffer.connection = 'connected'; pf.connection = 'connected'; discover(); discovery = setInterval(discover, 3000); });
    socket.on('message', (raw) => {
      let input: unknown;
      try { input = JSON.parse(raw.toString().replace(/"(?:[^"\\]|\\.)*"|NaN/g, (token) => token === 'NaN' ? 'null' : token)); } catch { return; }
      if (!isRecord(input)) return;
      if (input.op === 'service_response' && typeof input.id === 'string') {
        const call = serviceCalls.get(input.id);
        if (call) {
          clearTimeout(call.timer); serviceCalls.delete(input.id);
          if (input.result === true) call.resolve(input.values);
          else call.reject(new Error(typeof input.values === 'string' ? input.values : 'ROS rejected the request.'));
          return;
        }
      }
      if (input.op === 'service_response' && input.id === pending?.id) {
        pending = null;
        const values = input.values;
        if (input.result !== true || !isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)
          || values.topics.length !== values.types.length) return;
        const found = new Map<string, Topic>();
        values.topics.forEach((topic: unknown, index: number) => {
          if (typeof topic !== 'string' || topic.length > 300) return;
          const match = /^\/([\w-]+)\/(?:nav\/filter\/(state)|inner_loop\/(?:ref\/(velocity|attitude|angular_velocity|depth|altitude)|(status))|(mission_status)|path_following\/(debug))$/.exec(topic);
          if (!match) return;
          const name = match[2] ?? match[3] ?? match[4] ?? match[5] ?? match[6];
          let kind: Topic['kind'];
          if (name === 'state') kind = 'navigation';
          else if (name === 'mission_status') kind = 'mission';
          else if (name === 'debug') kind = 'pf';
          else if (name === 'status' || name === 'velocity' || name === 'attitude' || name === 'angular_velocity' || name === 'depth' || name === 'altitude') kind = name;
          else return;
          const type = kind === 'mission' ? 'std_msgs/msg/Int8' : kind === 'pf' ? 'farol2_path_following/msg/PFDebug'
            : kind === 'navigation' ? 'farol2_interfaces/msg/NavigationState' : kind === 'status' ? 'farol2_inner_loop/msg/InnerLoopStatus'
            : kind === 'depth' || kind === 'altitude' ? 'std_msgs/msg/Float32' : 'geometry_msgs/msg/Vector3';
          const types = values.types;
          if (!Array.isArray(types) || (types[index] !== type && types[index] !== type.replace('/msg/', '/'))) return;
          found.set(topic, { id: match[1], kind, type });
        });
        for (const [topic, entry] of topics) if (!found.has(topic)) {
          send({ op: 'unsubscribe', topic }); topics.delete(topic);
          if (entry.kind === 'mission') pf.missionUnavailable(entry.id);
          else if (entry.kind === 'pf') { pf.breakTrace(entry.id); pf.setDebugError(entry.id, 'PF debug topic is unavailable.'); }
          else inputs.remove(entry.id, entry.kind);
          if (entry.kind === 'navigation') for (const { id } of loopChannels) buffer.setAvailable(entry.id, id, false);
        }
        for (const [topic, entry] of found) if (!topics.has(topic)) {
          topics.set(topic, entry);
          if (entry.kind === 'navigation') for (const { id } of loopChannels) buffer.setAvailable(entry.id, id, true);
          else if (entry.kind !== 'status' && entry.kind !== 'mission' && entry.kind !== 'pf') for (const channel of referenceChannels[entry.kind]) buffer.setAvailable(entry.id, channel, true);
          // Mission status is event-driven. Never throttle away a stop/start transition.
          send({ op: 'subscribe', id: subscriptionId(topic), topic, type: entry.type, throttle_rate: entry.kind === 'mission' ? 0 : 100, queue_length: entry.kind === 'mission' ? 100 : 1 });
        }
      } else if (input.op === 'status' && input.level === 'error' && typeof input.id === 'string') {
        const message = typeof input.msg === 'string' ? input.msg : 'Rosbridge rejected the request.';
        const call = serviceCalls.get(input.id);
        if (call) { clearTimeout(call.timer); serviceCalls.delete(input.id); call.reject(new Error(message)); }
        else if (input.id.startsWith('polar-history-sub:')) {
          const topic = input.id.slice('polar-history-sub:'.length);
          const entry = topics.get(topic);
          if (entry?.kind === 'pf') pf.setDebugError(entry.id, message);
        }
      } else if (input.op === 'publish' && typeof input.topic === 'string') {
        const entry = topics.get(input.topic);
        if (entry?.kind === 'mission') pf.addMissionStatus(entry.id, input.msg);
        else if (entry?.kind === 'pf') pf.addDebug(entry.id, input.msg);
        else if (entry?.kind === 'status') {
          const value = parseLoopStatus(input.msg);
          if (value) { buffer.addStatus(entry.id, value); inputs.status(entry.id, value); }
        } else if (entry?.kind === 'navigation') inputs.navigation(entry.id, input.msg);
        else if (entry) inputs.reference(entry.id, entry.kind, input.msg);
      }
    });
    socket.on('error', () => { buffer.connection = 'disconnected'; socket.terminate(); });
    socket.on('close', () => {
      if (stopped) return;
      clearInterval(discovery); pending = null; topics.clear(); inputs.clear(); buffer.disconnect(); pf.disconnect(); rejectServices();
      if (!stopped) reconnect = setTimeout(connect, 2000);
    });
  };
  connect();
  return {
    hasVehicle: (id: string) => [...topics.values()].some((topic) => topic.id === id),
    callService,
    close: () => { stopped = true; clearInterval(prune); clearInterval(sample); clearInterval(discovery); clearTimeout(reconnect); socket.terminate(); inputs.clear(); buffer.disconnect(); pf.disconnect(); rejectServices(); },
  };
}
