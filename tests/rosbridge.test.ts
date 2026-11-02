import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isNavigationState } from '../src/navigation.ts';
import { navigationTopics } from '../src/rosbridge.ts';
import { vehicleStatus } from '../src/vehicles.ts';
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

test('navigation validation rejects invalid, incomplete, and nonfinite telemetry', () => {
  const sample = testVehicles[0].navigation!;
  assert.equal(isNavigationState(sample), true);
  assert.equal(isNavigationState(null), false);
  assert.equal(isNavigationState({ global_position: sample.global_position }), false);
  assert.equal(isNavigationState({ ...sample, global_position: { latitude: 91, longitude: 0 } }), false);
  assert.equal(isNavigationState({ ...sample, attitude: { ...sample.attitude, yaw: NaN } }), false);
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
