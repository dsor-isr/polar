import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { gridStep, normalizeLongitude, toUtm } from '../src/map/coordinates.ts';

test('UTM central meridian at the equator has 500,000 m easting', () => {
  const result = toUtm(3, 0)!;
  assert.equal(result.zone, 31);
  assert.equal(result.hemisphere, 'N');
  assert.ok(Math.abs(result.eastingM - 500_000) < 0.001);
  assert.ok(Math.abs(result.northingM) < 0.001);
});

test('southern hemisphere uses false northing', () => {
  const result = toUtm(3, -45)!;
  assert.equal(result.hemisphere, 'S');
  assert.ok(Math.abs(result.eastingM - 500_000) < 0.001);
  assert.ok(Math.abs(result.northingM - 5_017_049.6) < 0.1);
});

test('Lisbon, zone boundaries, special zones, and polar limits', () => {
  assert.equal(toUtm(-9.14, 38.7)?.zone, 29);
  assert.equal(toUtm(6, 0)?.zone, 32);
  assert.equal(toUtm(4, 60)?.zone, 32);
  assert.equal(toUtm(10, 78)?.zone, 33);
  assert.equal(toUtm(0, 85), null);
  assert.equal(toUtm(0, -81), null);
  assert.equal(toUtm(NaN, 0), null);
  assert.equal(toUtm(360 + 3, 0)?.zone, 31);
  assert.equal(normalizeLongitude(181), -179);
});

test('grid spacing adapts to zoom and screen width', () => {
  assert.equal(gridStep(1, 900), 0.2);
  assert.equal(gridStep(0.1, 900), 0.02);
  assert.ok(gridStep(1, 400) > gridStep(1, 1200));
});
