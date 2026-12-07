import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isPidSettings, isPidUpdate, parsePidParameters, parsePidResult, pidLimitsValid, pidModelGains, pidServiceArgs } from '../shared/pidTuning';
import { telemetryServer, waitFor } from './fixtures/telemetryServer';

const settings = { kp: 2, ki: .2, kd: .1, tau_min: -10, tau_max: 10 };
test('PID contracts validate ROS parameter types, gains, zero-limit sentinels and explicit controller selection', () => {
  assert.equal(isPidSettings({ ...settings, kp: -1 }), false);
  assert.equal(isPidSettings({ ...settings, ki: Infinity }), false);
  assert.equal(isPidSettings({ ...settings, kd: '0' }), false);
  assert.equal(isPidSettings({ ...settings, kp: 0 }), true);
  assert.equal(pidLimitsValid({ ...settings, tau_min: 0 }, settings), true);
  assert.equal(pidLimitsValid({ ...settings, tau_min: 11, tau_max: 0 }, settings), false);
  assert.equal(pidLimitsValid({ ...settings, tau_min: 10 }), false);
  const parsed = parsePidParameters({ values: [
    { type: 2, integer_value: 2 }, { type: 3, double_value: .2 }, { type: 3, double_value: .1 }, { type: 2, integer_value: '-10' }, { type: 3, double_value: 10 },
  ] });
  assert.deepEqual(parsed, settings);
  assert.throws(() => parsePidParameters({ values: Array(5).fill({ type: 0, double_value: 0 }) }), /unavailable/);
  assert.throws(() => parsePidResult({}), /may have executed/);
  assert.deepEqual(pidServiceArgs('depth', { ...settings, controller: 'yaw', w0: 5 } as typeof settings), {
    controller: 'depth', ...settings, lpf_wc: 0, w0: 0, xi: 0, mr: 0,
  });
});

test('frequency/damping tuning follows Farol equations and rejects missing, nonpositive or overflowing model values', () => {
  const model = { w0: 2, xi: .5, mr: 3 };
  assert.deepEqual(pidModelGains(model), { kp: 72, ki: 120, kd: 36 });
  assert.deepEqual(pidServiceArgs('depth', settings, model), { controller: 'depth', kp: 72, ki: 120, kd: 36, tau_min: -10, tau_max: 10, lpf_wc: 0, ...model });
  for (const invalid of [null, {}, { w0: 2, xi: .5 }, { ...model, mr: 0 }, { ...model, xi: -1 }, { ...model, w0: '2' }, { ...model, w0: Infinity }, { ...model, w0: 1e308 }]) {
    assert.equal(isPidUpdate({ settings, generation: 'source', model: invalid }), false);
  }
});

async function prepare() {
  const peer = await telemetryServer();
  await waitFor(() => peer.subscribed().size === 7);
  const snapshot = await fetch(`${peer.origin}/api/telemetry/vehicles/medusa02`).then((response) => response.json());
  const url = `${peer.origin}/api/telemetry/vehicles/medusa02/pid/depth`;
  const body = { settings, generation: snapshot.generation };
  const post = (value: unknown = body, origin = peer.origin) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(value) });
  const calls = () => peer.requests.filter((request) => request.service === '/medusa02/inner_loop/change_pid_params');
  return { peer, url, body, post, calls };
}

test('GCS reads current PID gains and sends exactly one namespaced tuning request with validated arguments', async () => {
  const { peer, url, body, post, calls } = await prepare();
  try {
    const read = await fetch(`${url}?generation=${body.generation}`).then((response) => response.json());
    assert.equal(read.settings.kp, 2.5);
    assert.equal(calls().length, 0);
    const rpc = peer.requests.find((request) => request.service === '/medusa02/inner_loop/get_parameters');
    assert.deepEqual(rpc?.args, { names: ['depth.kp', 'depth.ki', 'depth.kd', 'depth.tau_min', 'depth.tau_max'] });
    assert.equal(rpc?.type, 'rcl_interfaces/srv/GetParameters');
    for (const invalid of [{ ...settings, kp: -1 }, { ...settings, tau_min: 20 }, { ...settings, kd: '1' }]) assert.equal((await post({ ...body, settings: invalid })).status, 400);
    assert.equal((await post({ ...body, generation: 'previous-source' })).status, 409);
    assert.equal((await post(body, 'http://other.example')).status, 403);
    assert.equal(calls().length, 0);
    const response = await post();
    assert.equal(response.status, 200); assert.equal((await response.json()).success, true);
    assert.equal(calls().length, 1);
    assert.deepEqual(calls()[0].args, { controller: 'depth', ...settings, lpf_wc: 0, w0: 0, xi: 0, mr: 0 });
    assert.equal(calls()[0].type, 'farol2_inner_loop/srv/ChangePidParams');
    const updated = await fetch(`${url}?generation=${body.generation}`).then((value) => value.json());
    assert.equal(updated.settings.kp, 2);
    for (const model of [{ w0: 2, xi: .5 }, { w0: 0, xi: .5, mr: 3 }, { w0: 1e308, xi: .5, mr: 3 }]) assert.equal((await post({ ...body, model })).status, 400);
    assert.equal(calls().length, 1);
    const model = { w0: 2, xi: .5, mr: 3 };
    assert.equal((await post({ ...body, model })).status, 200);
    assert.deepEqual(calls()[1].args, { controller: 'depth', kp: 72, ki: 120, kd: 36, tau_min: -10, tau_max: 10, lpf_wc: 0, ...model });
    const derived = await fetch(`${url}?generation=${body.generation}`).then((value) => value.json());
    assert.deepEqual(derived.settings, { kp: 72, ki: 120, kd: 36, tau_min: -10, tau_max: 10 });
  } finally { await peer.close(); }
});

test('pending tuning is shared across browsers and a rejection preserves the reported failure', async () => {
  const { peer, post, calls } = await prepare();
  try {
    peer.setTuneResponse('hold');
    const first = post();
    await waitFor(() => calls().length === 1);
    assert.equal((await post()).status, 409);
    assert.equal(calls().length, 1);
    peer.releaseTune();
    assert.equal((await first).status, 200);
    peer.setTuneResponse('reject');
    const rejected = await post();
    assert.deepEqual(await rejected.json(), { success: false, message: 'Unavailable channel' });
    assert.equal(calls().length, 2);
  } finally { await peer.close(); }
});

test('a disconnect never replays a PID update and stale source generations cannot apply gains', async () => {
  const { peer, url, body, post, calls } = await prepare();
  try {
    peer.setTuneResponse('disconnect');
    const disconnected = await post();
    assert.equal(disconnected.status, 503);
    assert.match((await disconnected.json()).error, /may have executed.*not be retried/);
    await waitFor(() => peer.connections() === 2);
    await waitFor(() => peer.subscribed().size === 7);
    assert.equal(calls().length, 1);
    const configResponse = await fetch(`${peer.origin}/api/telemetry/config`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ retentionSeconds: 300, rosbridgeUrl: peer.source + '?other-source' }) });
    assert.equal(configResponse.status, 200);
    await waitFor(() => peer.connections() === 3 && peer.subscribed().size === 7);
    assert.equal((await post()).status, 409);
    assert.equal((await fetch(`${url}?generation=${body.generation}`)).status, 409);
    assert.equal(calls().length, 1);
  } finally { await peer.close(); }
});

test('timeouts and malformed acknowledgements do not report success or automatically retry', async () => {
  const { peer, post, calls } = await prepare();
  try {
    peer.setTuneResponse('drop');
    const response = await post();
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /5 seconds.*may have executed.*not be retried/);
    assert.equal(calls().length, 1);
    peer.setTuneResponse('malformed');
    const malformed = await post();
    assert.equal(malformed.status, 503);
    assert.match((await malformed.json()).error, /Invalid tuning acknowledgement/);
    assert.equal(calls().length, 2);
  } finally { await peer.close(); }
});
