import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { fromLonLat } from 'ol/proj.js';
import { measure } from '../src/measurement/measurement.ts';
import type { MapPoint } from '../src/measurement/measurement.ts';

test('ruler reports clockwise bearings from north and ground meters', () => {
  const start = fromLonLat([0, 0]) as MapPoint;
  const east = measure(start, fromLonLat([0.001, 0]) as MapPoint, false);
  assert.ok(Math.abs(east.distanceM - 111.195) < 0.01);
  assert.equal(east.bearingDeg, 90);
  assert.equal(measure(start, fromLonLat([0, 0.001]) as MapPoint, false).bearingDeg, 0);
  assert.equal(measure(start, fromLonLat([0, -0.001]) as MapPoint, false).bearingDeg, 180);
  assert.equal(measure(start, fromLonLat([-0.001, 0]) as MapPoint, false).bearingDeg, 270);
  const highLatitude = measure(fromLonLat([0, 60]) as MapPoint, fromLonLat([0.001, 60]) as MapPoint, false);
  assert.ok(Math.abs(highLatitude.distanceM - east.distanceM / 2) < 0.01);
});

test('Shift snaps to 45 degrees, preserves map length, and handles zero length', () => {
  const snapped = measure([0, 0], [100, -70], true);
  assert.equal(snapped.bearingDeg, 135);
  assert.ok(Math.abs(Math.hypot(...snapped.end) - Math.hypot(100, -70)) < 0.00001);
  const zero = measure([0, 0], [0, 0], true);
  assert.equal(zero.bearingDeg, 0);
  assert.equal(zero.distanceM, 0);
});
