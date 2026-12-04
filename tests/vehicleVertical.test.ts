import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { diveUnavailableReason, parseVerticalStatus, showSurfaceAction, verticalServiceRequest, verticalStatusTopics, verticalTargetError } from '../src/vehicles/vehicleVertical.ts';
import { testVehicles } from './fixtures/vehicles.ts';

const idle = { state: 'idle', mode: 'idle', reference_active: false, reached: false, target: null, message: 'No vertical command' };

test('vertical status requires the matching namespace, ROS type, and consistent manager state', () => {
  assert.deepEqual(verticalStatusTopics({ topics: ['/one0/planning/vertical_status', '/other0/planning/vertical_status', '/one0/inner_loop/status'],
    types: ['farol2_planning/VerticalManagerStatus', 'farol2_planning/msg/VerticalManagerStatus', 'farol2_planning/msg/VerticalManagerStatus'] }, new Set(['one0'])),
  [{ id: 'one0', topic: '/one0/planning/vertical_status' }]);
  assert.deepEqual(verticalStatusTopics({ topics: ['/one0/planning/vertical_status'], types: ['std_msgs/msg/String'] }, new Set(['one0'])), []);
  const parsed = parseVerticalStatus(idle);
  assert.ok(parsed);
  assert.ok(Number.isNaN(parsed.targetM));
  assert.equal(parseVerticalStatus({ ...idle, state: 'made_up' }), null);
  assert.equal(parseVerticalStatus({ ...idle, reference_active: true, mode: 'depth', target: 2 }), null);
  assert.equal(parseVerticalStatus({ ...idle, reached: true }), null);
  for (const target of [undefined, '2', Infinity, -1, null]) {
    assert.equal(parseVerticalStatus({ ...idle, state: 'tracking', reference_active: true, mode: 'depth', target }), null);
  }
  assert.equal(parseVerticalStatus({ ...idle, state: 'tracking', reference_active: true, mode: 'altitude', target: 0 }), null);
});

test('surface action follows the reported held target, including arrival and another client', () => {
  const status = parseVerticalStatus({ ...idle, state: 'tracking', reference_active: true, mode: 'depth', target: 2 })!;
  assert.equal(showSurfaceAction({ status, receivedAtMs: 1 }), true);
  assert.equal(showSurfaceAction({ status: { ...status, state: 'reached', reached: true }, receivedAtMs: 1 }), true);
  assert.equal(showSurfaceAction({ status: { ...status, mode: 'altitude' }, receivedAtMs: 1 }), true);
  assert.equal(showSurfaceAction({ status: { ...status, targetM: 0 }, receivedAtMs: 1 }), true);
  assert.equal(showSurfaceAction({ status: { ...status, targetM: 0, state: 'reached', reached: true }, receivedAtMs: 1 }), false);
  assert.equal(showSurfaceAction({ status: { ...status, referenceActive: false }, receivedAtMs: 1 }), false);
  assert.equal(showSurfaceAction(null), false);
});

test('surface completion with released control is accepted and allows the next dive', () => {
  for (const target of [null, 'NaN', NaN]) {
    const status = parseVerticalStatus({ ...idle, state: 'reached', reached: true, target, message: 'Surface reached; vertical control released' });
    assert.ok(status);
    assert.equal(status.mode, 'idle');
    assert.equal(status.referenceActive, false);
    assert.ok(Number.isNaN(status.targetM));
    const sample = { status, receivedAtMs: 1000 };
    assert.equal(showSurfaceAction(sample), false);
    assert.equal(diveUnavailableReason({ ...testVehicles[0], lastReceivedAtMs: 1000, verticalStatus: sample }, true, 2000), null);
  }
  assert.equal(parseVerticalStatus({ ...idle, state: 'reached', reached: true, mode: 'depth', target: 0 }), null);
});

test('dive and surface requests use the Farol service contracts and reject invalid float32 targets', () => {
  assert.deepEqual(verticalServiceRequest({ kind: 'depth', valueM: 0 }), { name: 'dive_to_depth', type: 'farol2_planning/srv/DiveToDepth', args: { depth: 0 } });
  assert.deepEqual(verticalServiceRequest({ kind: 'altitude', valueM: 3.75 }), { name: 'dive_to_altitude', type: 'farol2_planning/srv/DiveToAltitude', args: { altitude: 3.75 } });
  assert.deepEqual(verticalServiceRequest({ kind: 'surface' }), { name: 'surface', type: 'std_srvs/srv/Trigger', args: {} });
  for (const valueM of [NaN, Infinity, -Infinity, -1, 1e40]) assert.throws(() => verticalServiceRequest({ kind: 'depth', valueM }));
  for (const valueM of [0, -1, 1e-50]) assert.throws(() => verticalServiceRequest({ kind: 'altitude', valueM }));
  assert.equal(verticalTargetError('depth', 2.5), null);
});

test('dive eligibility needs fresh navigation and vertical status without inventing capabilities', () => {
  const vehicle = { ...testVehicles[0], lastReceivedAtMs: 1000, verticalStatus: { status: parseVerticalStatus(idle)!, receivedAtMs: 1000 } };
  assert.equal(diveUnavailableReason(vehicle, true, 2000), null);
  assert.match(diveUnavailableReason(vehicle, false, 2000)!, /Connect to ROS/);
  assert.match(diveUnavailableReason(vehicle, true, 6001)!, /Fresh navigation/);
  assert.match(diveUnavailableReason({ ...vehicle, lastReceivedAtMs: 6000 }, true, 6001)!, /vertical-manager status/);
  assert.match(diveUnavailableReason({ ...vehicle, verticalStatus: null }, true, 2000)!, /vertical-manager status/);
});
