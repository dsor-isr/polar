import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePauseStatus, pausableTopics, pauseTopics } from '../src/vehicles/vehiclePause';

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

test('a vehicle can pause only with its own unpause service', () => {
  const topics = ['magicelectric0', 'mred1'].map((id) => ({ id, topic: `/${id}/pause_status` }));
  assert.deepEqual(pausableTopics(topics, { services: ['/magicelectric0/unpause', '/other/unpause', '/mred1/path_following/Start'] }), [topics[0]]);
  for (const values of [null, {}, { services: 'x' }, { services: [] }]) assert.deepEqual(pausableTopics(topics, values), []);
});

test('only a boolean is a pause status', () => {
  assert.equal(parsePauseStatus({ data: true }), 'paused');
  assert.equal(parsePauseStatus({ data: false }), 'unpaused');
  for (const value of [{ data: 0 }, { data: 'false' }, {}, null]) assert.equal(parsePauseStatus(value), null);
});
