import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import proj4 from 'proj4';
import { waypointTarget } from '../src/vehicles/vehicleCommands.ts';
import { testVehicles } from './fixtures/vehicles.ts';

test('waypoint requests use Farol2 northing/easting order and leave yaw unused', () => {
  const navigation = testVehicles[0].navigation!;
  const target = waypointTarget(navigation, navigation.global_position.longitude, navigation.global_position.latitude);
  assert.ok(Math.abs(target.x - navigation.utm_position.northing) < 0.001);
  assert.ok(Math.abs(target.y - navigation.utm_position.easting) < 0.001);
  assert.equal(target.yaw, 0);
});

test('targets stay in the vehicle UTM frame across zone and hemisphere boundaries', () => {
  const navigation = structuredClone(testVehicles[0].navigation!);
  navigation.utm_position = { utm_zone: 30, northp: false, easting: 500000, northing: 9000000 };
  const target = waypointTarget(navigation, 0.01, 0.01); // Natural zone 31 north; vehicle uses 30 south.
  const [easting, northing] = proj4('EPSG:4326', '+proj=utm +zone=30 +south +datum=WGS84 +units=m +no_defs', [0.01, 0.01]);
  assert.equal(target.x, northing);
  assert.equal(target.y, easting);
  assert.ok(target.x > 10000000);
});

test('waypoints outside UTM coverage or with nonfinite coordinates are rejected', () => {
  const navigation = testVehicles[0].navigation!;
  for (const [longitude, latitude] of [[0, 85], [0, -81], [NaN, 0], [0, Infinity]]) {
    assert.throws(() => waypointTarget(navigation, longitude, latitude));
  }
});
