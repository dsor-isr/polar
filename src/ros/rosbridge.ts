import { parseNavigationState, isRecord } from '../vehicles/navigation';
import type { NavigationState } from '../vehicles/navigation';
import { parseReference, parseInnerLoopStatus } from '../vehicles/innerLoopReferences';
import type { ReferenceKind, ReferenceValues, InnerLoopStatus } from '../vehicles/innerLoopReferences';
import { hasSimulationStatsTopic, parseSimulationStats, SIMULATION_STATS_TOPIC, SIMULATION_STATS_TYPE } from './simulationStats';
import type { SimulationStats } from './simulationStats';
import { verticalStatusTopics, parseVerticalStatus, VERTICAL_STATUS_TYPE } from '../vehicles/vehicleVertical';
import type { VerticalStatus, VerticalStatusTopic } from '../vehicles/vehicleVertical';
import { cpfFleetTopics, parseCpfFleet, CPF_FLEET_TYPE } from '../cpf/cpfFleet';
import type { CpfFleetState, CpfFleetTopic } from '../cpf/cpfFleet';
import { pausableTopics, pauseTopics, parsePauseStatus, PAUSE_STATUS_TYPE } from '../vehicles/vehiclePause';
import type { PauseStatus, PauseTopic } from '../vehicles/vehiclePause';

// Some bridges emit bare NaN, which JSON.parse rejects. Match quoted strings
// first so names, frame IDs, and escaped text are preserved verbatim.
export function parseRosbridgeMessage(text: string): unknown {
  return JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|NaN/g, (token) => token === 'NaN' ? 'null' : token));
}

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';
export type NavigationTopic = { id: string; topic: string };
const NAVIGATION_TYPE = 'farol2_interfaces/msg/NavigationState';
export type InnerLoopTopic = { id: string; topic: string; kind: ReferenceKind | 'status'; type: string };

export function innerLoopTopics(values: unknown, vehicles: NavigationTopic[]): InnerLoopTopic[] {
  // navigationTopics validates the shared rosapi arrays before this is called.
  if (!isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)) return [];
  const ids = new Set(vehicles.map(({ id }) => id));
  const result: InnerLoopTopic[] = [];
  for (let index = 0; index < values.topics.length; index++) {
    const topic: unknown = values.topics[index];
    const type: unknown = values.types[index];
    if (typeof topic !== 'string' || typeof type !== 'string') continue;
    const match = /^\/([^/]+)\/inner_loop\/(?:ref\/(velocity|attitude|angular_velocity|depth|altitude)|(status))$/.exec(topic);
    if (!match || !ids.has(match[1])) continue;
    const name = match[2] ?? match[3];
    let kind: InnerLoopTopic['kind'];
    if (name === 'velocity' || name === 'attitude' || name === 'angular_velocity' || name === 'depth' || name === 'altitude' || name === 'status') kind = name;
    else continue;
    const expected = kind === 'status' ? 'farol2_inner_loop/msg/InnerLoopStatus'
      : kind === 'depth' || kind === 'altitude' ? 'std_msgs/msg/Float32' : 'geometry_msgs/msg/Vector3';
    if (type !== expected && type !== expected.replace('/msg/', '/')) continue;
    if (!result.some((entry) => entry.topic === topic)) result.push({ id: match[1], topic, kind, type: expected });
  }
  return result;
}

export function navigationTopics(values: unknown): NavigationTopic[] | null {
  if (!isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)
    || values.topics.length !== values.types.length
    || !values.topics.every((topic) => typeof topic === 'string')
    || !values.types.every((type) => typeof type === 'string')) return null;
  const result: NavigationTopic[] = [];
  const types = values.types;
  values.topics.forEach((topic: string, index: number) => {
    const match = /^\/([^/]+)\/nav\/filter\/state$/.exec(topic);
    const type = types[index];
    if (match && (type === NAVIGATION_TYPE || type === 'farol2_interfaces/NavigationState')) {
      if (!result.some((entry) => entry.topic === topic)) result.push({ id: match[1], topic });
    }
  });
  return result;
}

type Callbacks = {
  onStatus: (status: ConnectionStatus) => void;
  onWarning: (message: string | null) => void;
  onDiscovery: (topics: NavigationTopic[]) => void;
  onNavigation: (id: string, navigation: NavigationState) => void;
  onInnerLoopDiscovery: (topics: InnerLoopTopic[]) => void;
  onReference: (id: string, values: ReferenceValues) => void;
  onInnerLoopStatus: (id: string, status: InnerLoopStatus) => void;
  onSimulationStats: (stats: SimulationStats | null) => void;
  onVerticalDiscovery: (topics: VerticalStatusTopic[]) => void;
  onVerticalStatus: (id: string, status: VerticalStatus | null) => void;
  onCpfFleetDiscovery: (topics: CpfFleetTopic[]) => void;
  onCpfFleet: (id: string, fleet: CpfFleetState | null) => void;
  onPauseDiscovery: (topics: PauseTopic[]) => void;
  onPauseStatus: (id: string, status: PauseStatus) => void;
};

export type RosbridgeConnection = {
  disconnect: () => void;
  publishMission: (vehicleId: string, text: string) => void;
  publishStop: (vehicleId: string) => void;
  publishPause: (vehicleId: string) => void;
  callService: (service: string, type: string, args: Record<string, number | string>) => Promise<unknown>;
  // For panels that need topics of their own. A subscription ends when the connection does.
  advertise: (topic: string, type: string) => void;
  publish: (topic: string, type: string, msg: object) => void;
  subscribe: (topic: string, type: string, onMessage: (msg: unknown) => void) => () => void;
};

export function connectRosbridge(url: string, callbacks: Callbacks): RosbridgeConnection {
  let stopped = false;
  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let discoveryTimer: ReturnType<typeof setInterval> | undefined;
  let requestTimer: ReturnType<typeof setTimeout> | undefined;
  let sequence = 0;
  let pendingRequest: string | null = null;
  const serviceCalls = new Map<string, { resolve: (values: unknown) => void; reject: (error: Error) => void; timer: ReturnType<typeof setTimeout> }>();
  const rejectServiceCalls = () => {
    for (const call of serviceCalls.values()) {
      clearTimeout(call.timer);
      call.reject(new Error('Connection closed before acknowledgement; the command may have executed. It will not be retried.'));
    }
    serviceCalls.clear();
  };
  const callService: RosbridgeConnection['callService'] = (service, type, args) => new Promise((resolve, reject) => {
    if (stopped || !socket || socket.readyState !== WebSocket.OPEN) { reject(new Error('ROS is disconnected; command was not sent.')); return; }
    const id = `command-${++sequence}`;
    const timer = setTimeout(() => {
      serviceCalls.delete(id);
      reject(new Error('No acknowledgement within 5 seconds; the command may have executed. It will not be retried.'));
    }, 5000);
    serviceCalls.set(id, { resolve, reject, timer });
    try { socket.send(JSON.stringify({ op: 'call_service', id, service, type, args })); }
    catch { clearTimeout(timer); serviceCalls.delete(id); reject(new Error('Could not send the command.')); }
  });
  const publishers = new Set<string>();
  const subscriptions = new Map<string, string>();
  const innerLoopSubscriptions = new Map<string, InnerLoopTopic>();
  const verticalSubscriptions = new Map<string, string>();
  const cpfFleetSubscriptions = new Map<string, string>();
  const pauseSubscriptions = new Map<string, string>();
  const panelSubscriptions = new Map<string, (msg: unknown) => void>();
  let simulationStatsSubscribed = false;
  let discoveringPause = false;

  const clearTimers = () => {
    clearTimeout(connectTimer);
    clearTimeout(requestTimer);
    clearInterval(discoveryTimer);
    pendingRequest = null;
  };

  const connect = () => {
    if (stopped) return;
    callbacks.onStatus('connecting');
    let connection: WebSocket;
    try {
      const endpoint = new URL(url);
      if (!['ws:', 'wss:'].includes(endpoint.protocol)) throw new Error('Expected ws:// or wss://');
      connection = new WebSocket(endpoint);
    } catch {
      callbacks.onStatus('error');
      callbacks.onWarning('Cannot open rosbridge URL. Use ws:// or wss://; HTTPS pages require wss://.');
      return;
    }
    socket = connection;
    const active = () => !stopped && socket === connection;
    const send = (message: object) => connection.send(JSON.stringify(message));

    const updatePauseTopics = (topics: PauseTopic[]) => {
      callbacks.onPauseDiscovery(topics);
      const visible = new Set(topics.map(({ topic }) => topic));
      for (const topic of pauseSubscriptions.keys()) {
        if (!visible.has(topic)) {
          send({ op: 'unsubscribe', id: `pause:${topic}`, topic });
          pauseSubscriptions.delete(topic);
        }
      }
      for (const { id, topic } of topics) {
        if (pauseSubscriptions.has(topic)) continue;
        pauseSubscriptions.set(topic, id);
        send({ op: 'subscribe', id: `pause:${topic}`, topic, type: PAUSE_STATUS_TYPE, compression: 'none' });
        // Advertise now: a message sent right after advertising can be lost, and a pause must not be.
        if (!publishers.has(topic)) {
          send({ op: 'advertise', topic, type: PAUSE_STATUS_TYPE, latch: false, queue_size: 1 });
          publishers.add(topic);
        }
      }
    };

    const discover = () => {
      if (!active() || connection.readyState !== WebSocket.OPEN || pendingRequest) return;
      pendingRequest = `topics-${++sequence}`;
      send({ op: 'call_service', id: pendingRequest, service: '/rosapi/topics', type: 'rosapi_msgs/srv/Topics', args: {} });
      requestTimer = setTimeout(() => {
        pendingRequest = null;
        if (active()) callbacks.onWarning('Topic discovery timed out. Check that rosapi is running and /rosapi/topics is accessible.');
      }, 5000);
    };

    connectTimer = setTimeout(() => {
      if (active() && connection.readyState !== WebSocket.OPEN) connection.close();
    }, 10000);

    connection.onopen = () => {
      if (!active()) return;
      clearTimeout(connectTimer);
      callbacks.onStatus('connected');
      callbacks.onWarning(null);
      discover();
      discoveryTimer = setInterval(discover, 3000);
    };

    connection.onmessage = (event) => {
      if (!active()) return;
      let message: unknown;
      try { message = parseRosbridgeMessage(event.data); } catch {
        callbacks.onWarning('Ignored a malformed rosbridge message.');
        return;
      }
      if (!isRecord(message)) return;
      if (message.op === 'service_response' && typeof message.id === 'string' && serviceCalls.has(message.id)) {
        const call = serviceCalls.get(message.id)!;
        clearTimeout(call.timer);
        serviceCalls.delete(message.id);
        if (message.result === false) call.reject(new Error('Rosbridge rejected the service call.'));
        else call.resolve(message.values);
      } else if (message.op === 'service_response' && message.id === pendingRequest) {
        clearTimeout(requestTimer);
        pendingRequest = null;
        const topics = message.result === false ? null : navigationTopics(message.values);
        if (!topics) {
          callbacks.onWarning('Topic discovery failed. Check rosapi and its topic access filters.');
          return;
        }
        callbacks.onWarning(null);
        const statsAvailable = hasSimulationStatsTopic(message.values);
        if (statsAvailable && !simulationStatsSubscribed) {
          simulationStatsSubscribed = true;
          send({ op: 'subscribe', id: 'simulation-stats', topic: SIMULATION_STATS_TOPIC, type: SIMULATION_STATS_TYPE, compression: 'none', throttle_rate: 1000, queue_length: 1 });
        } else if (!statsAvailable && simulationStatsSubscribed) {
          simulationStatsSubscribed = false;
          send({ op: 'unsubscribe', id: 'simulation-stats', topic: SIMULATION_STATS_TOPIC });
          callbacks.onSimulationStats(null);
        }
        callbacks.onDiscovery(topics);
        const verticalTopics = verticalStatusTopics(message.values, new Set(topics.map(({ id }) => id)));
        callbacks.onVerticalDiscovery(verticalTopics);
        const verticalVisible = new Set(verticalTopics.map(({ topic }) => topic));
        for (const topic of verticalSubscriptions.keys()) {
          if (!verticalVisible.has(topic)) {
            send({ op: 'unsubscribe', id: `vertical:${topic}`, topic });
            verticalSubscriptions.delete(topic);
          }
        }
        for (const { id, topic } of verticalTopics) {
          if (verticalSubscriptions.has(topic)) continue;
          verticalSubscriptions.set(topic, id);
          send({ op: 'subscribe', id: `vertical:${topic}`, topic, type: VERTICAL_STATUS_TYPE, compression: 'none', throttle_rate: 100, queue_length: 1 });
        }
        const fleetTopics = cpfFleetTopics(message.values, new Set(topics.map(({ id }) => id)));
        callbacks.onCpfFleetDiscovery(fleetTopics);
        const fleetVisible = new Set(fleetTopics.map(({ topic }) => topic));
        for (const topic of cpfFleetSubscriptions.keys()) {
          if (!fleetVisible.has(topic)) {
            send({ op: 'unsubscribe', id: `cpf-fleet:${topic}`, topic });
            cpfFleetSubscriptions.delete(topic);
          }
        }
        for (const { id, topic } of fleetTopics) {
          if (cpfFleetSubscriptions.has(topic)) continue;
          cpfFleetSubscriptions.set(topic, id);
          // The fleet state is latched: rosbridge delivers the current one on subscription.
          send({ op: 'subscribe', id: `cpf-fleet:${topic}`, topic, type: CPF_FLEET_TYPE, compression: 'none', queue_length: 1 });
        }
        const pauseStatusTopics = pauseTopics(message.values, new Set(topics.map(({ id }) => id)));
        if (!pauseStatusTopics.length) updatePauseTopics([]);
        else if (!discoveringPause) {
          discoveringPause = true;
          // If this fails, keep what is known: the next discovery asks again.
          void callService('/rosapi/services', 'rosapi_msgs/srv/Services', {}).then((services) => {
            if (active()) updatePauseTopics(pausableTopics(pauseStatusTopics, services));
          }).catch(() => undefined).finally(() => { discoveringPause = false; });
        }
        const innerTopics = innerLoopTopics(message.values, topics);
        callbacks.onInnerLoopDiscovery(innerTopics);
        const innerVisible = new Map(innerTopics.map((topic) => [topic.topic, topic]));
        for (const [topic, previous] of innerLoopSubscriptions) {
          if (innerVisible.get(topic)?.type !== previous.type) {
            send({ op: 'unsubscribe', id: `inner:${topic}`, topic });
            innerLoopSubscriptions.delete(topic);
          }
        }
        for (const entry of innerTopics) {
          if (innerLoopSubscriptions.has(entry.topic)) continue;
          innerLoopSubscriptions.set(entry.topic, entry);
          send({ op: 'subscribe', id: `inner:${entry.topic}`, topic: entry.topic, type: entry.type, compression: 'none', throttle_rate: 100, queue_length: 1 });
        }
        const visible = new Set(topics.map(({ topic }) => topic));
        for (const topic of subscriptions.keys()) {
          if (!visible.has(topic)) {
            send({ op: 'unsubscribe', id: `nav:${topic}`, topic });
            subscriptions.delete(topic);
          }
        }
        for (const { id, topic } of topics) {
          if (subscriptions.has(topic)) continue;
          subscriptions.set(topic, id);
          send({ op: 'subscribe', id: `nav:${topic}`, topic, type: NAVIGATION_TYPE, compression: 'none', throttle_rate: 100, queue_length: 1 });
        }
      } else if (message.op === 'publish' && typeof message.topic === 'string') {
        const onPanelMessage = panelSubscriptions.get(message.topic);
        if (onPanelMessage) { onPanelMessage(message.msg); return; }
        const verticalId = verticalSubscriptions.get(message.topic);
        if (verticalId) {
          const status = parseVerticalStatus(message.msg);
          if (status) callbacks.onVerticalStatus(verticalId, status);
          else callbacks.onWarning(`Ignored invalid vertical-manager status from ${verticalId}.`);
          return;
        }
        if (message.topic === SIMULATION_STATS_TOPIC && simulationStatsSubscribed) {
          const stats = parseSimulationStats(message.msg);
          if (stats) callbacks.onSimulationStats(stats);
          else callbacks.onWarning('Ignored invalid simulation performance data.');
          return;
        }
        const fleetId = cpfFleetSubscriptions.get(message.topic);
        if (fleetId) {
          const fleet = parseCpfFleet(message.msg);
          if (fleet) callbacks.onCpfFleet(fleetId, fleet);
          else callbacks.onWarning(`Ignored invalid CPF fleet state from ${fleetId}.`);
          return;
        }
        const pauseId = pauseSubscriptions.get(message.topic);
        if (pauseId) {
          const status = parsePauseStatus(message.msg);
          if (status) callbacks.onPauseStatus(pauseId, status);
          else callbacks.onWarning(`Ignored invalid pause status from ${pauseId}.`);
          return;
        }
        const innerTopic = innerLoopSubscriptions.get(message.topic);
        if (innerTopic) {
          if (innerTopic.kind === 'status') {
            const status = parseInnerLoopStatus(message.msg);
            if (status) callbacks.onInnerLoopStatus(innerTopic.id, status);
            else callbacks.onWarning(`Ignored invalid inner-loop status from ${innerTopic.id}.`);
          } else {
            const values = parseReference(innerTopic.kind, message.msg);
            if (values) callbacks.onReference(innerTopic.id, values);
            else callbacks.onWarning(`Ignored invalid ${innerTopic.kind} reference from ${innerTopic.id}; keeping its last valid reference.`);
          }
          return;
        }
        const id = subscriptions.get(message.topic);
        if (!id) return;
        const navigation = parseNavigationState(message.msg);
        if (!navigation) {
          callbacks.onWarning(`Ignored invalid navigation data from ${id}; keeping its last valid state.`);
          return;
        }
        callbacks.onNavigation(id, navigation);
      } else if (message.op === 'status' && message.level === 'error') {
        const error = typeof message.msg === 'string' ? message.msg : 'Rosbridge reported an error.';
        const call = typeof message.id === 'string' ? serviceCalls.get(message.id) : undefined;
        if (call) {
          clearTimeout(call.timer);
          serviceCalls.delete(message.id as string);
          call.reject(new Error(error));
        } else callbacks.onWarning(error);
        if (typeof message.id === 'string' && message.id.startsWith('nav:')) subscriptions.delete(message.id.slice(4));
        if (typeof message.id === 'string' && message.id.startsWith('inner:')) innerLoopSubscriptions.delete(message.id.slice(6));
        if (message.id === 'simulation-stats') { simulationStatsSubscribed = false; callbacks.onSimulationStats(null); }
        if (typeof message.id === 'string' && message.id.startsWith('pause:')) {
          const topic = message.id.slice(6);
          const id = pauseSubscriptions.get(topic);
          pauseSubscriptions.delete(topic);
          if (id) callbacks.onPauseStatus(id, 'unknown');
        }
        if (typeof message.id === 'string' && message.id.startsWith('cpf-fleet:')) {
          const topic = message.id.slice(10);
          const id = cpfFleetSubscriptions.get(topic);
          cpfFleetSubscriptions.delete(topic);
          if (id) callbacks.onCpfFleet(id, null);
        }
        if (typeof message.id === 'string' && message.id.startsWith('vertical:')) {
          const topic = message.id.slice(9);
          const id = verticalSubscriptions.get(topic);
          verticalSubscriptions.delete(topic);
          if (id) callbacks.onVerticalStatus(id, null);
        }
      }
    };

    connection.onerror = () => {
      if (active()) callbacks.onWarning('Rosbridge connection failed. Check its address, server, and network.');
    };
    connection.onclose = () => {
      if (!active()) return;
      clearTimers();
      subscriptions.clear();
      innerLoopSubscriptions.clear();
      verticalSubscriptions.clear();
      cpfFleetSubscriptions.clear();
      pauseSubscriptions.clear();
      panelSubscriptions.clear();
      simulationStatsSubscribed = false;
      publishers.clear();
      rejectServiceCalls();
      callbacks.onStatus('disconnected');
      retryTimer = setTimeout(connect, 2000);
    };
  };

  const openSocket = () => {
    if (stopped || !socket || socket.readyState !== WebSocket.OPEN) throw new Error('ROS is disconnected; nothing was sent.');
    return socket;
  };
  const advertise = (topic: string, type: string) => {
    if (publishers.has(topic)) return;
    openSocket().send(JSON.stringify({ op: 'advertise', topic, type, latch: false, queue_size: 1 }));
    publishers.add(topic);
  };

  connect();
  return {
    advertise,
    publish: (topic, type, msg) => {
      advertise(topic, type);
      openSocket().send(JSON.stringify({ op: 'publish', topic, msg, latch: false }));
    },
    subscribe: (topic, type, onMessage) => {
      const connection = openSocket();
      panelSubscriptions.set(topic, onMessage);
      connection.send(JSON.stringify({ op: 'subscribe', id: `panel:${topic}`, topic, type, compression: 'none' }));
      return () => {
        if (panelSubscriptions.get(topic) !== onMessage) return;
        panelSubscriptions.delete(topic);
        if (connection.readyState === WebSocket.OPEN) connection.send(JSON.stringify({ op: 'unsubscribe', id: `panel:${topic}`, topic }));
      };
    },
    publishStop: (vehicleId) => {
      if (stopped || !socket || socket.readyState !== WebSocket.OPEN) throw new Error('ROS is disconnected; idle request was not sent.');
      const topic = `/${vehicleId}/mission_status`;
      if (!publishers.has(topic)) {
        socket.send(JSON.stringify({ op: 'advertise', topic, type: 'std_msgs/msg/Int8', latch: false, queue_size: 1 }));
        publishers.add(topic);
      }
      socket.send(JSON.stringify({ op: 'publish', id: `stop-${++sequence}`, topic, msg: { data: 0 }, latch: false }));
    },
    publishPause: (vehicleId) => {
      const topic = `/${vehicleId}/pause_status`;
      if (stopped || !socket || socket.readyState !== WebSocket.OPEN || !publishers.has(topic)) throw new Error('ROS is disconnected; pause was not sent.');
      socket.send(JSON.stringify({ op: 'publish', id: `pause-${++sequence}`, topic, msg: { data: true }, latch: false }));
    },
    publishMission: (vehicleId, text) => {
      if (stopped || !socket || socket.readyState !== WebSocket.OPEN) throw new Error('ROS is disconnected; mission was not sent.');
      const topic = `/${vehicleId}/addons/Mission_String`;
      if (!publishers.has(topic)) {
        socket.send(JSON.stringify({ op: 'advertise', topic, type: 'std_msgs/msg/String', latch: false, queue_size: 1 }));
        publishers.add(topic);
      }
      socket.send(JSON.stringify({ op: 'publish', id: `mission-${++sequence}`, topic, msg: { data: text }, latch: false }));
    },
    callService,
    disconnect: () => {
      stopped = true;
      clearTimers();
      clearTimeout(retryTimer);
      rejectServiceCalls();
      socket?.close();
    },
  };
}
