import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { appendTrail, emptyTrail, trailSegments } from '../src/trails/trails.ts';
import { testVehicles } from './fixtures/vehicles.ts';

function navigation(timeMs: number, longitude = -9.17) {
  const state = structuredClone(testVehicles[0].navigation!);
  state.header.stamp = { sec: Math.floor(timeMs / 1000), nanosec: (timeMs % 1000) * 1_000_000 };
  state.global_position.longitude = longitude;
  return state;
}

test('trails sample at 2 Hz, skip identical points, and retain vertical motion', () => {
  let trail = appendTrail(emptyTrail(), navigation(10000), 10000, 100);
  trail = appendTrail(trail, navigation(10100, -9.169), 10100, 100);
  assert.equal(trail.points.length, 1);
  trail = appendTrail(trail, navigation(10500, -9.168), 10500, 100);
  assert.equal(trail.points.length, 2);
  trail = appendTrail(trail, navigation(11000, -9.168), 11000, 100);
  assert.equal(trail.points.length, 2);
  const diving = navigation(11500, -9.168);
  diving.depth = 7;
  trail = appendTrail(trail, diving, 11500, 100);
  assert.equal(trail.points.length, 3);
  assert.equal(trail.points.at(-1)?.depthM, 7);
  assert.deepEqual(trail.points.at(-1)?.stamp, diving.header.stamp);
});

test('stationary telemetry does not create a false gap; missing telemetry does', () => {
  let trail = emptyTrail();
  for (let time = 1000; time <= 7000; time += 1000) trail = appendTrail(trail, navigation(time), time, 100);
  trail = appendTrail(trail, navigation(7500, -9.16), 7500, 100);
  assert.equal(trailSegments(trail.points).length, 1);
  trail = appendTrail(trail, navigation(14000, -9.15), 14000, 100);
  assert.equal(trailSegments(trail.points).length, 2);
  trail = appendTrail({ ...trail, pendingBreak: true }, navigation(14500, -9.14), 14500, 100);
  assert.equal(trailSegments(trail.points).length, 3);
});

test('old packets are ignored and a confirmed simulation-clock reset starts a new segment', () => {
  let trail = appendTrail(emptyTrail(), navigation(20000), 20000, 100);
  trail = appendTrail(trail, navigation(19900, -9.16), 20500, 100);
  assert.equal(trail.points.length, 1);
  trail = appendTrail(trail, navigation(5000, -9.15), 21000, 100);
  assert.equal(trail.points.length, 1);
  trail = appendTrail(trail, navigation(5100, -9.14), 21500, 100);
  assert.equal(trail.points.length, 2);
  assert.equal(trail.points[1].startsSegment, true);
  assert.equal(trail.lastStampMs, 5100);
});

test('retention discards oldest points explicitly and hiding continues recording', () => {
  let trail = { ...emptyTrail(), hidden: true };
  for (let index = 0; index < 6; index++) trail = appendTrail(trail, navigation(10000 + index * 500, -9.17 + index * .001), 10000 + index * 500, 3);
  assert.equal(trail.points.length, 3);
  assert.equal(trail.discardedPoints, 3);
  assert.equal(trail.hidden, true);
  assert.equal(trailSegments(trail.points).length, 1);
  assert.equal(trail.points[0].receivedAtMs, 11500);
});

test('unknown timestamps use reception time, and frame/datum changes break the line', () => {
  let trail = appendTrail(emptyTrail(), navigation(0), 10000, 100);
  trail = appendTrail(trail, navigation(0, -9.16), 10500, 100);
  assert.equal(trail.points.length, 2);
  const changedFrame = navigation(0, -9.15);
  changedFrame.header.frame_id = 'new_navigation_frame';
  trail = appendTrail(trail, changedFrame, 11000, 100);
  assert.equal(trailSegments(trail.points).length, 2);
});

test('unavailable vertical estimates preserve trails and unavailable positions break them', () => {
  const state = navigation(10000);
  state.depth = NaN;
  state.altitude_wgs84 = NaN;
  state.altitude_local_datum.altitude = NaN;
  let trail = appendTrail(emptyTrail(), state, 10000, 100);
  assert.equal(trail.points.length, 1);
  assert.ok(Number.isNaN(trail.points[0].depthM));
  state.header.stamp.sec++;
  trail = appendTrail(trail, state, 11000, 100);
  assert.equal(trail.points.length, 1);
  state.global_position.latitude = NaN;
  trail = appendTrail(trail, state, 12000, 100);
  assert.equal(trail.points.length, 1);
  assert.equal(trail.pendingBreak, true);
  state.global_position.latitude = testVehicles[0].navigation!.global_position.latitude;
  state.header.stamp.sec += 2;
  trail = appendTrail(trail, state, 13000, 100);
  assert.equal(trail.points.length, 2);
  assert.equal(trail.points[1].startsSegment, true);
});
