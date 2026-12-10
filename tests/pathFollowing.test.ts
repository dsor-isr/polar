import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { PathFollowingBuffer } from '../server/pathFollowingBuffer';
import { isPfCommand, isPfSnapshot, missionStatusName, parseMissionStatus, parsePfDebug } from '../shared/pathFollowing';
import type { PfSnapshot } from '../shared/pathFollowing';
import { telemetryServer, waitFor } from './fixtures/telemetryServer';

const debug = { algorithm: 'ILOS', cross_track_error: 3, along_track_error: -2, yaw: Math.PI / 2, psi: Math.PI / 4, gamma: .2 };
test('mission and PF inputs validate values and method-specific ordered gains', () => {
  assert.equal(parseMissionStatus({ data: 6 }), 6);
  for (const data of ['6', 6.5, 128, null, NaN]) assert.equal(parseMissionStatus({ data }), null);
  assert.equal(missionStatusName(0), 'Idle · 0'); assert.equal(missionStatusName(4), 'Waypoint · 4'); assert.equal(missionStatusName(6), 'Path following · 6');
  assert.equal(missionStatusName(12), 'Unknown mode · 12'); assert.equal(missionStatusName(null), '—');
  assert.equal(parsePfDebug(debug)?.algorithm, 'ilos');
  assert.equal(parsePfDebug({ ...debug, yaw: null })?.yaw, null);
  for (const value of ['1', NaN, Infinity, undefined]) assert.equal(parsePfDebug({ ...debug, yaw: value }), null);
  const command = { action: 'gains', generation: 'source', revision: 1, method: 'ravi', gains: [45, 1, 1, .08, .2] };
  assert.equal(isPfCommand(command), true);
  for (const gains of [[45, 1], [0, 1, 1, .08, .2], [45, 1, 1, .08, 2], [45, 1, 0, .08, .2], [45, 1, 1, Infinity, .2]]) assert.equal(isPfCommand({ ...command, gains }), false);
  assert.equal(isPfCommand({ ...command, method: 'breivik', gains: [] }), false);
  assert.equal(isPfCommand({ ...command, action: 'target', method: 'ilos', value: 0 }), false);
  assert.equal(isPfCommand({ ...command, action: 'target', method: 'breivik', value: 1e100 }), false);
});

test('mission history begins only on status 6, survives duplicates and completion, and resets for the next run', () => {
  const buffer = new PathFollowingBuffer();
  buffer.connection = 'connected';
  buffer.addDebug('auv', debug, 500);
  assert.equal(buffer.snapshot('auv').run, null);
  buffer.addMissionStatus('auv', { data: 0 }, 1000);
  buffer.addMissionStatus('auv', { data: 6 }, 2000);
  buffer.addDebug('auv', debug, 2200);
  const first = buffer.snapshot('auv', {}, 2300);
  assert.ok(isPfSnapshot(first)); assert.equal(first.run?.startedAtMs, 2000); assert.equal(first.run?.startObserved, true);
  buffer.addMissionStatus('auv', { data: 6 }, 5000);
  buffer.addDebug('auv', { ...debug, cross_track_error: 4 }, 302000);
  const delta = buffer.snapshot('auv', { generation: first.generation, after: first.cursor, runId: first.run?.id, version: 0 }, 302100);
  assert.equal(delta.reset, false); assert.equal(delta.samples.length, 1); assert.equal(delta.run?.id, first.run?.id);
  assert.equal(buffer.snapshot('auv').samples.length, 2); // Older than the inner-loop rolling retention, still part of this mission.
  assert.ok(Math.abs(delta.run!.crossTrackRms! - Math.sqrt(12.5)) < 1e-12);
  buffer.addMissionStatus('auv', { data: 4 }, 303000);
  buffer.addDebug('auv', debug, 304000);
  const finished = buffer.snapshot('auv');
  assert.equal(finished.run?.endedAtMs, 303000); assert.equal(finished.samples.length, 2);
  buffer.addMissionStatus('auv', { data: 6 }, 305000);
  const next = buffer.snapshot('auv', { generation: first.generation, after: delta.cursor, runId: first.run?.id, version: 0 });
  assert.equal(next.reset, true); assert.notEqual(next.run?.id, first.run?.id); assert.equal(next.samples.length, 0); assert.equal(next.run?.crossTrackRms, null);
});

test('late joins and reconnects never invent a mission start or join histories across an unknown interval', () => {
  const buffer = new PathFollowingBuffer();
  buffer.addMissionStatus('auv', { data: 6 }, 1000);
  buffer.addDebug('auv', debug, 1100);
  const first = buffer.snapshot('auv');
  assert.equal(first.run?.startObserved, false);
  buffer.disconnect(2000);
  const lost = buffer.snapshot('auv');
  assert.equal(lost.missionStatus, null); assert.equal(lost.run?.interrupted, true); assert.equal(lost.run?.endedAtMs, 2000);
  buffer.addMissionStatus('auv', { data: 6 }, 4000);
  assert.notEqual(buffer.snapshot('auv').run?.id, first.run?.id);
  assert.equal(buffer.snapshot('auv').run?.startObserved, false);
});

test('bounded PF history retains mission endpoints, resets incremental clients after reduction and preserves exact RMS', () => {
  const buffer = new PathFollowingBuffer(6, 8);
  buffer.addMissionStatus('auv', { data: 0 }, 0); buffer.addMissionStatus('auv', { data: 6 }, 1000);
  for (let index = 0; index < 30; index++) buffer.addDebug('auv', { ...debug, cross_track_error: index % 2 ? 3 : 4 }, 1000 + index * 100);
  const snapshot = buffer.snapshot('auv');
  assert.ok(snapshot.samples.length <= 6); assert.equal(snapshot.samples[0].receivedAtMs, 1000); assert.equal(snapshot.samples.at(-1)?.receivedAtMs, 3900);
  assert.equal(snapshot.run?.downsampled, true); assert.equal(snapshot.run?.sampleCount, 30); assert.ok(Math.abs(snapshot.run!.crossTrackRms! - Math.sqrt(12.5)) < 1e-12);
  assert.equal(buffer.snapshot('auv', { generation: snapshot.generation, runId: snapshot.run?.id, version: 0, after: snapshot.cursor }).reset, true);
  buffer.addDebug('auv', { ...debug, cross_track_error: 1e300 }, 4000);
  assert.ok(Number.isFinite(buffer.snapshot('auv').run?.crossTrackRms));
});

async function prepare(pfSubscriptionError?: string) {
  const peer = await telemetryServer({ pathFollowing: true, pfSubscriptionError });
  const url = `${peer.origin}/api/telemetry/vehicles/medusa02/path-following`;
  const read = async (): Promise<PfSnapshot> => { const data: unknown = await fetch(url).then((response) => response.json()); assert.ok(isPfSnapshot(data)); return data; };
  await waitFor(async () => peer.subscribed().size === 9 && (await read()).services.includes('Start'));
  const post = (body: unknown, origin = peer.origin) => fetch(`${url}/command`, { method: 'POST', headers: { 'Content-Type': 'application/json', origin }, body: JSON.stringify(body) });
  const command = async (action: string, extra = {}) => { const state = await read(); return { generation: state.generation, revision: state.revision, action, ...extra }; };
  const calls = () => peer.requests.filter((request) => typeof request.service === 'string' && request.service.startsWith('/medusa02/path_following/'));
  const publishDebug = async () => { peer.publish('/medusa02/path_following/debug', debug); await waitFor(async () => (await read()).method === 'ilos'); };
  return { peer, url, read, post, command, calls, publishDebug };
}

test('PF API shares one upstream stream, dispatches validated namespaced services and enforces mission/method guards', async () => {
  const { peer, url, read, post, command, calls, publishDebug } = await prepare();
  try {
    assert.equal((await read()).missionStatus, 0);
    const start = await command('start');
    assert.equal((await post(start, 'http://other.example')).status, 403);
    assert.equal((await post({ ...start, generation: 'old-source' })).status, 409);
    assert.equal((await post(start)).status, 200);
    await publishDebug();
    assert.equal((await read()).run?.startObserved, true);
    assert.equal((await post(await command('method', { method: 'ravi' }))).status, 409);
    assert.equal((await post(await command('gains', { method: 'ravi', gains: [45, 1, 1, .08, .2] }))).status, 409);
    assert.equal((await post(await command('gains', { method: 'ilos', gains: [10, .05] }))).status, 200);
    assert.deepEqual(calls().at(-1)?.args, { gains: [10, .05] }); assert.equal(calls().at(-1)?.type, 'farol2_path_following/srv/UpdateGainsPF');
    assert.equal((await post(await command('target', { method: 'ilos', value: 0 }))).status, 400);
    const first = await read();
    const delta = await fetch(`${url}?generation=${first.generation}&runId=${first.run?.id}&version=0&after=${first.cursor}`).then((response) => response.json());
    assert.equal(delta.reset, false); assert.equal(delta.samples.length, 0);
    assert.equal((await post(await command('stop'))).status, 200);
    assert.equal((await read()).missionStatus, 0); assert.notEqual((await read()).run?.endedAtMs, null);
    assert.equal((await post(await command('method', { method: 'breivik' }))).status, 200);
    assert.equal(calls().at(-1)?.service, '/medusa02/path_following/SetBreivik');
    assert.equal((await post(await command('start'))).status, 200);
    peer.publish('/medusa02/path_following/debug', { ...debug, algorithm: 'Breivik' });
    await waitFor(async () => (await read()).debugReceivedAtMs !== null);
    assert.equal((await post(await command('target', { method: 'breivik', value: 1.5 }))).status, 200);
    assert.deepEqual(calls().at(-1)?.args, { value: 1.5 }); assert.equal(calls().at(-1)?.type, 'farol2_path_following/srv/ResetVT');
    assert.equal(peer.connections(), 1);
    assert.equal(peer.requests.filter((request) => request.op === 'subscribe' && request.topic === '/medusa02/path_following/debug').length, 1);
  } finally { await peer.close(); }
});

test('PF subscription errors reach browser metadata and clear on valid telemetry', async () => {
  const { peer, read, post, command, publishDebug } = await prepare('Could not import PFDebug type support');
  try {
    assert.match((await read()).debugError ?? '', /type support/);
    await post(await command('start'));
    const first = await read();
    peer.setPfSubscriptionError(null);
    await publishDebug();
    const recovered = await read();
    assert.equal(recovered.debugError, null); assert.equal(recovered.run?.id, first.run?.id); assert.equal(recovered.missionStatus, 6);
    assert.ok(recovered.samples.length > 0); assert.equal(peer.connections(), 1);
    assert.equal(peer.requests.filter((request) => request.op === 'subscribe' && request.topic === '/medusa02/path_following/debug').length, 1);
    assert.equal(peer.requests.filter((request) => request.op === 'subscribe' && request.topic === '/medusa02/mission_status').length, 1);
  } finally { await peer.close(); }
});

test('pending PF commands are shared across clients, rejected gains stay rejected and disconnects never replay', async () => {
  const { peer, read, post, command, calls, publishDebug } = await prepare();
  try {
    await post(await command('start')); await publishDebug();
    const gains = await command('gains', { method: 'ilos', gains: [10, .05] });
    peer.setPfResponse('hold');
    const first = post(gains); await waitFor(() => calls().length === 2);
    assert.equal((await post(gains)).status, 409);
    peer.releaseTune(); assert.equal((await first).status, 200);
    peer.setPfResponse('reject');
    const rejected = await post(gains); assert.equal(rejected.status, 409); assert.match((await rejected.json()).error, /rejected by controlled peer/);
    peer.setPfResponse('malformed');
    const malformed = await post(gains); assert.equal(malformed.status, 502); assert.match((await malformed.json()).error, /may have executed.*not be retried/);
    peer.setPfResponse('disconnect');
    const lost = await post(gains); assert.equal(lost.status, 503); assert.match((await lost.json()).error, /may have executed.*not be retried/);
    await waitFor(() => peer.connections() === 2 && peer.subscribed().size === 9);
    assert.equal(calls().length, 5);
    assert.equal((await read()).run?.startObserved, false);
  } finally { await peer.close(); }
});
