import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import proj4 from 'proj4';
import { testVehicles } from './fixtures/vehicles.ts';

test('mock geographic and UTM coordinates describe the same positions', () => {
  for (const vehicle of testVehicles) {
    const navigation = vehicle.navigation!;
    const utm = navigation.utm_position;
    const [longitude, latitude] = proj4(
      `+proj=utm +zone=${utm.utm_zone} ${utm.northp ? '' : '+south'} +datum=WGS84 +units=m +no_defs`,
      'EPSG:4326',
      [utm.easting, utm.northing],
    );
    assert.ok(Math.abs(longitude - navigation.global_position.longitude) < 1e-7);
    assert.ok(Math.abs(latitude - navigation.global_position.latitude) < 1e-7);
  }
});

test('mock navigation preserves time precision and consistent speeds and currents', () => {
  for (const vehicle of testVehicles) {
    const navigation = vehicle.navigation!;
    const stamp = navigation.header.stamp;
    assert.equal(stamp.sec * 1000 + stamp.nanosec / 1_000_000, vehicle.lastReceivedAtMs);
    assert.ok(stamp.nanosec >= 0 && stamp.nanosec < 1_000_000_000);

    const ground = navigation.velocity_over_ground;
    const water = navigation.velocity_through_water;
    assert.equal(Math.hypot(ground.x, ground.y, ground.z), navigation.speed_over_ground);
    assert.equal(Math.hypot(water.x, water.y, water.z), navigation.speed_through_water);
    const current = navigation.current_velocity_ned;
    assert.ok(Math.abs(Math.hypot(current.x, current.y, current.z) - navigation.current_speed) < 1e-10);
    assert.ok(Math.abs(navigation.speed_over_ground - navigation.speed_through_water - navigation.current_speed) < 1e-10);
  }
});
