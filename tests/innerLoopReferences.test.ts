import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { innerLoopTopics } from '../src/ros/rosbridge.ts';
import { parseReference, parseInnerLoopStatus } from '../src/vehicles/innerLoopReferences.ts';

test('reference discovery requires the vehicle namespace, supported topic, and matching ROS type', () => {
  const topics = [
    '/one0/inner_loop/ref/velocity', '/one0/inner_loop/ref/attitude', '/one0/inner_loop/ref/angular_velocity',
    '/one0/inner_loop/ref/depth', '/one0/inner_loop/ref/altitude', '/one0/inner_loop/status',
    '/two0/inner_loop/ref/depth', '/one0/inner_loop/ref/unknown', '/one0/inner_loop/ref/depth/extra',
    '/nested/one0/inner_loop/ref/depth', '/one0/inner_loop/ref/altitude', '/one0/inner_loop/ref/velocity',
  ];
  const types = [
    'geometry_msgs/msg/Vector3', 'geometry_msgs/Vector3', 'geometry_msgs/msg/Vector3',
    'std_msgs/msg/Float32', 'std_msgs/Float32', 'farol2_inner_loop/msg/InnerLoopStatus',
    'std_msgs/msg/Float32', 'std_msgs/msg/Float32', 'std_msgs/msg/Float32',
    'std_msgs/msg/Float32', 'std_msgs/msg/String', 'geometry_msgs/msg/Vector3',
  ];
  const result = innerLoopTopics({ topics, types }, [{ id: 'one0', topic: '/one0/nav/filter/state' }]);
  assert.deepEqual(result.map(({ id, kind }) => ({ id, kind })),
    ['velocity', 'attitude', 'angular_velocity', 'depth', 'altitude', 'status'].map((kind) => ({ id: 'one0', kind })));
  assert.equal(result[1].type, 'geometry_msgs/msg/Vector3');
  assert.deepEqual(innerLoopTopics(null, []), []);
});

test('reference messages validate scalar/vector fields and preserve zero, signs, and degree units', () => {
  assert.deepEqual(parseReference('velocity', { x: 0, y: -0.5, z: 0.1 }), { surge: 0, sway: -0.5, heave: 0.1 });
  assert.deepEqual(parseReference('attitude', { x: -5, y: 10, z: 270 }), { roll: -5, pitch: 10, yaw: 270 });
  assert.deepEqual(parseReference('angular_velocity', { x: 1, y: 0, z: -2 }), { roll_rate: 1, pitch_rate: 0, yaw_rate: -2 });
  assert.deepEqual(parseReference('depth', { data: 0 }), { depth: 0 });
  assert.deepEqual(parseReference('altitude', { data: 4.5 }), { altitude: 4.5 });
  for (const value of [null, 'NaN', NaN]) assert.ok(Number.isNaN(parseReference('depth', { data: value })?.depth));
  for (const value of [undefined, '2', Infinity, -Infinity, {}, true]) {
    assert.equal(parseReference('depth', { data: value }), null);
    assert.equal(parseReference('attitude', { x: value, y: 0, z: 0 }), null);
  }
  assert.equal(parseReference('velocity', { x: 1, y: 2 }), null);
  assert.equal(parseReference('altitude', null), null);
});

test('inner-loop mode validation distinguishes velocity units and yaw/course feedback', () => {
  assert.deepEqual(parseInnerLoopStatus({ velocity_mode: 'open_loop', attitude_reference_mode: 'attitude' }),
    { velocityMode: 'open_loop', attitudeReferenceMode: 'attitude' });
  assert.deepEqual(parseInnerLoopStatus({ velocity_mode: 'survey_speed_ground', attitude_reference_mode: 'survey_course_ground' }),
    { velocityMode: 'survey_speed_ground', attitudeReferenceMode: 'survey_course_ground' });
  assert.equal(parseInnerLoopStatus({ velocity_mode: 'made_up', attitude_reference_mode: 'attitude' }), null);
  assert.equal(parseInnerLoopStatus({ velocity_mode: 'velocity_water_2d' }), null);
});
