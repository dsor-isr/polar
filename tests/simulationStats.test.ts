import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { hasSimulationStatsTopic, parseSimulationStats } from '../src/ros/simulationStats.ts';

const sample = (value: unknown = '0.97') => ({ status: [{ name: 'farol_isaac/performance', values: [
  { key: 'real_time_factor', value }, { key: 'physics_hz', value: '59.9' }, { key: 'render_fps', value: '19.7' },
] }] });

test('simulation stats discovery requires the exact topic and diagnostic array type', () => {
  for (const type of ['diagnostic_msgs/msg/DiagnosticArray', 'diagnostic_msgs/DiagnosticArray']) {
    assert.equal(hasSimulationStatsTopic({ topics: ['/simulation/stats'], types: [type] }), true);
  }
  assert.equal(hasSimulationStatsTopic({ topics: ['/vehicle0/simulation/stats'], types: ['diagnostic_msgs/msg/DiagnosticArray'] }), false);
  assert.equal(hasSimulationStatsTopic({ topics: ['/simulation/stats'], types: ['std_msgs/msg/String'] }), false);
  assert.equal(hasSimulationStatsTopic({ topics: ['/simulation/stats'], types: [] }), false);
  assert.equal(hasSimulationStatsTopic(null), false);
});

test('simulation stats parse Farol-Isaac diagnostics while rejecting missing, invalid, and duplicate rates', () => {
  assert.deepEqual(parseSimulationStats(sample()), { realTimeFactor: 0.97, physicsHz: 59.9, renderFps: 19.7 });
  assert.equal(parseSimulationStats(sample('0'))?.realTimeFactor, 0);
  for (const value of ['', ' ', 'NaN', 'Infinity', '-1', 'nope', 1, null]) assert.equal(parseSimulationStats(sample(value)), null);
  assert.equal(parseSimulationStats(null), null);
  assert.equal(parseSimulationStats({ status: [] }), null);
  assert.equal(parseSimulationStats({ status: [{ name: 'other', values: sample().status[0].values }] }), null);
  assert.equal(parseSimulationStats({ status: [sample().status[0], sample().status[0]] }), null);
  const missing = sample();
  missing.status[0].values.pop();
  assert.equal(parseSimulationStats(missing), null);
  const duplicate = sample();
  duplicate.status[0].values.push({ key: 'physics_hz', value: '60' });
  assert.equal(parseSimulationStats(duplicate), null);
});
