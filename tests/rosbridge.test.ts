import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gnssFixName, isNavigationState, parseNavigationState } from '../src/vehicles/navigation.ts';
import { navigationTopics, parseRosbridgeMessage } from '../src/ros/rosbridge.ts';
import { vehicleStatus } from '../src/vehicles/vehicles.ts';
import { testVehicles } from './fixtures/vehicles.ts';

test('discovery requires both the agreed topic pattern and message type', () => {
  assert.deepEqual(navigationTopics({
    topics: ['/myellow0/nav/filter/state', '/other1/nav/filter/state', '/myellow0/nav/filter/state_debug', '/foo/nav/filter/state', '/nested/foo/nav/filter/state'],
    types: ['farol2_interfaces/msg/NavigationState', 'farol2_interfaces/NavigationState', 'farol2_interfaces/msg/NavigationState', 'std_msgs/msg/String', 'farol2_interfaces/msg/NavigationState'],
  }), [
    { id: 'myellow0', topic: '/myellow0/nav/filter/state' },
    { id: 'other1', topic: '/other1/nav/filter/state' },
  ]);
  assert.equal(navigationTopics({ topics: ['/foo'], types: [] }), null);
  assert.equal(navigationTopics({ topics: [42], types: ['invalid'] }), null);
});

test('navigation validation rejects invalid, incomplete, and infinite telemetry', () => {
  const sample = testVehicles[0].navigation!;
  assert.equal(isNavigationState(sample), true);
  assert.equal(isNavigationState(null), false);
  assert.equal(isNavigationState({ global_position: sample.global_position }), false);
  assert.equal(isNavigationState({ ...sample, global_position: { latitude: 91, longitude: 0 } }), false);
  assert.equal(isNavigationState({ ...sample, attitude: { ...sample.attitude, yaw: NaN } }), true);
  assert.equal(isNavigationState({ ...sample, thruster_rpm: [Infinity] }), false);
  assert.equal(isNavigationState({ ...sample, header: { ...sample.header, stamp: { sec: 0, nanosec: 1e9 } } }), false);
  assert.equal(isNavigationState({ ...sample, utm_position: { ...sample.utm_position, northp: 'true' } }), false);
});

test('discovery, freshness, and connection status remain distinct', () => {
  const vehicle = { ...testVehicles[0], lastReceivedAtMs: 1000 };
  assert.equal(vehicleStatus(vehicle, true, 2000), 'Live');
  assert.equal(vehicleStatus(vehicle, true, 6001), 'Stale');
  assert.equal(vehicleStatus(vehicle, false, 2000), 'Unavailable');
  assert.equal(vehicleStatus({ ...vehicle, isDiscovered: false }, true, 2000), 'Unavailable');
  assert.equal(vehicleStatus({ ...vehicle, lastReceivedAtMs: null }, true, 2000), 'Waiting');
});

test('NaN encodings preserve navigation while metadata and malformed fields remain strict', () => {
  const sample = testVehicles[0].navigation!;
  for (const missing of [NaN, null, 'NaN']) {
    const parsed = parseNavigationState({ ...sample, depth: missing,
      attitude: { ...sample.attitude, yaw: missing }, thruster_rpm: [missing, 1200],
      global_position: { latitude: missing, longitude: missing } });
    assert.ok(parsed);
    assert.ok(Number.isNaN(parsed.depth));
    assert.ok(Number.isNaN(parsed.attitude.yaw));
    assert.ok(Number.isNaN(parsed.thruster_rpm[0]));
    assert.equal(parsed.thruster_rpm[1], 1200);
  }
  for (const malformed of [undefined, 'bad', Infinity, -Infinity, {}, true]) {
    assert.equal(parseNavigationState({ ...sample, depth: malformed }), null);
  }
  assert.equal(parseNavigationState({ ...sample, utm_position: { ...sample.utm_position, utm_zone: null } }), null);
  assert.equal(parseNavigationState({ ...sample, header: { ...sample.header, stamp: { sec: null, nanosec: 0 } } }), null);
  assert.deepEqual(parseRosbridgeMessage('{"depth":NaN,"frame":"NaN","escaped":"a\\\"NaN","values":[NaN,1]}'),
    { depth: null, frame: 'NaN', escaped: 'a"NaN', values: [null, 1] });
});

test('GNSS fix quality is named, and optional for vehicles with an older farol2', () => {
  const sample = testVehicles[0].navigation!;
  assert.equal(parseNavigationState({ ...sample, gnss_fix_quality: 5 })?.gnss_fix_quality, 5);
  const { gnss_fix_quality: _omitted, ...older } = sample;
  assert.equal(parseNavigationState(older)?.gnss_fix_quality, null);
  for (const malformed of ['4', 4.5, NaN, true]) {
    assert.equal(parseNavigationState({ ...sample, gnss_fix_quality: malformed }), null);
  }
  assert.deepEqual([-2, -1, 0, 1, 2, 4, 5, 7, null].map(gnssFixName),
    ['No GNSS data', 'No fix', 'Standalone', 'SBAS', 'Differential', 'RTK fixed', 'RTK float', 'Unknown (7)', '-']);
});
