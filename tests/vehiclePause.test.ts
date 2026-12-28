import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePauseStatus, pauseTopics } from '../src/vehicles/vehiclePause';

test('pause topics need the Bool type and a known vehicle', () => {
  const ids = new Set(['magicelectric0', 'mred1']);
  const values = {
    topics: ['/magicelectric0/pause_status', '/mred1/pause_status', '/other/pause_status', '/magicelectric0/drivers/pause_status'],
    types: ['std_msgs/msg/Bool', 'std_msgs/msg/Int8', 'std_msgs/msg/Bool', 'std_msgs/msg/Bool'],
  };
  assert.deepEqual(pauseTopics(values, ids), [{ id: 'magicelectric0', topic: '/magicelectric0/pause_status' }]);
  assert.deepEqual(pauseTopics({ topics: ['/mred1/pause_status'], types: [] }, ids), []);
  assert.deepEqual(pauseTopics(null, ids), []);
});

test('only a boolean is a pause status', () => {
  assert.equal(parsePauseStatus({ data: true }), 'paused');
  assert.equal(parsePauseStatus({ data: false }), 'unpaused');
  for (const value of [{ data: 0 }, { data: 'false' }, {}, null]) assert.equal(parsePauseStatus(value), null);
});
