import { parseNavigationState, isRecord } from '../vehicles/navigation';
import type { NavigationState } from '../vehicles/navigation';

// Some bridges emit bare NaN, which JSON.parse rejects. Match quoted strings
// first so names, frame IDs, and escaped text are preserved verbatim.
export function parseRosbridgeMessage(text: string): unknown {
  return JSON.parse(text.replace(/"(?:[^"\\]|\\.)*"|NaN/g, (token) => token === 'NaN' ? 'null' : token));
}

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected' | 'error';
export type NavigationTopic = { id: string; topic: string };
const NAVIGATION_TYPE = 'farol2_interfaces/msg/NavigationState';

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
};

export type RosbridgeConnection = {
  disconnect: () => void;
  publishMission: (vehicleId: string, text: string) => void;
  callService: (service: string, type: string, args: Record<string, number>) => Promise<unknown>;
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
  const publishers = new Set<string>();
  const subscriptions = new Map<string, string>();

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
        callbacks.onDiscovery(topics);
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
      }
    };

    connection.onerror = () => {
      if (active()) callbacks.onWarning('Rosbridge connection failed. Check its address, server, and network.');
    };
    connection.onclose = () => {
      if (!active()) return;
      clearTimers();
      subscriptions.clear();
      publishers.clear();
      rejectServiceCalls();
      callbacks.onStatus('disconnected');
      retryTimer = setTimeout(connect, 2000);
    };
  };

  connect();
  return {
    publishMission: (vehicleId, text) => {
      if (stopped || !socket || socket.readyState !== WebSocket.OPEN) throw new Error('ROS is disconnected; mission was not sent.');
      const topic = `/${vehicleId}/addons/Mission_String`;
      if (!publishers.has(topic)) {
        socket.send(JSON.stringify({ op: 'advertise', topic, type: 'std_msgs/msg/String', latch: false, queue_size: 1 }));
        publishers.add(topic);
      }
      socket.send(JSON.stringify({ op: 'publish', id: `mission-${++sequence}`, topic, msg: { data: text }, latch: false }));
    },
    callService: (service, type, args) => new Promise((resolve, reject) => {
      if (stopped || !socket || socket.readyState !== WebSocket.OPEN) { reject(new Error('ROS is disconnected; command was not sent.')); return; }
      const id = `command-${++sequence}`;
      const timer = setTimeout(() => {
        serviceCalls.delete(id);
        reject(new Error('No acknowledgement within 5 seconds; the command may have executed. It will not be retried.'));
      }, 5000);
      serviceCalls.set(id, { resolve, reject, timer });
      try { socket.send(JSON.stringify({ op: 'call_service', id, service, type, args })); }
      catch { clearTimeout(timer); serviceCalls.delete(id); reject(new Error('Could not send the command.')); }
    }),
    disconnect: () => {
      stopped = true;
      clearTimers();
      clearTimeout(retryTimer);
      rejectServiceCalls();
      socket?.close();
    },
  };
}
