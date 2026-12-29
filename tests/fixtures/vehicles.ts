import { toUtm } from '../../src/map/coordinates';
import type { Vehicle } from '../../src/vehicles/vehicles';
import type { NavigationState } from '../../src/vehicles/navigation';
import { emptyTrail } from '../../src/trails/trails';

const sampleTimeMs = Date.now();

type MockNavigationInput = {
  latitude: number;
  longitude: number;
  headingDeg: number;
  speedMps: number;
  depthM: number;
  frameId: string;
};

function createMockNavigation({ latitude, longitude, headingDeg, speedMps, depthM, frameId }: MockNavigationInput): NavigationState {
  const utm = toUtm(longitude, latitude);
  if (!utm) throw new Error('Mock navigation position must be within UTM coverage');

  // Demo assumes NED yaw (north = 0, clockwise positive) and no sideslip.
  // A 0.2 m/s following current makes ground speed exceed speed through water.
  const headingRad = headingDeg * Math.PI / 180;
  return {
    header: { stamp: { sec: Math.floor(sampleTimeMs / 1000), nanosec: (sampleTimeMs % 1000) * 1_000_000 }, frame_id: frameId },
    global_position: { latitude, longitude },
    utm_position: { northing: utm.northingM, easting: utm.eastingM, utm_zone: utm.zone, northp: utm.hemisphere === 'N' },
    depth: depthM,
    altimeter: 18 - depthM,
    // Explicitly synthetic vertical datum; not a surveyed Lisbon height reference.
    altitude_wgs84: 50 - depthM,
    altitude_local_datum: { altitude_local_datum_reference: 'demo_surface', altitude: -depthM },
    velocity_over_ground: { x: speedMps, y: 0, z: 0 },
    speed_over_ground: speedMps,
    course_over_ground: headingDeg,
    velocity_through_water: { x: speedMps - 0.2, y: 0, z: 0 },
    speed_through_water: speedMps - 0.2,
    attitude: { roll: 0, pitch: 0, yaw: headingDeg },
    angular_velocity: { x: 0, y: 0, z: 0 },
    current_velocity_ned: { x: 0.2 * Math.cos(headingRad), y: 0.2 * Math.sin(headingRad), z: 0 },
    current_speed: 0.2,
    current_direction: headingDeg,
    thruster_rpm: [800, 800],
    control_surface_angle: [0, 0],
    gnss_fix_quality: 4,
  };
}

// Fixed samples captured once at application startup; these are not a live feed.
export const testVehicles: Vehicle[] = [
  {
    id: 'medusa01', name: 'medusa01', color: '#a5e2c6', lastReceivedAtMs: sampleTimeMs, isDiscovered: true, trail: emptyTrail(), references: {}, innerLoopStatus: null, verticalStatus: null, cpfFleet: null, pauseStatus: null,
    navigation: createMockNavigation({ longitude: -9.17, latitude: 38.69, headingDeg: 65, speedMps: 1.4, depthM: 2, frameId: 'medusa01/navigation_ned' }),
  },
  {
    id: 'medusa02', name: 'medusa02', color: '#8dc7ff', lastReceivedAtMs: sampleTimeMs, isDiscovered: true, trail: emptyTrail(), references: {}, innerLoopStatus: null, verticalStatus: null, cpfFleet: null, pauseStatus: null,
    navigation: createMockNavigation({ longitude: -9.135, latitude: 38.7, headingDeg: 135, speedMps: 0.9, depthM: 5, frameId: 'medusa02/navigation_ned' }),
  },
  {
    id: 'medusa03', name: 'medusa03', color: '#f1c979', lastReceivedAtMs: sampleTimeMs, isDiscovered: true, trail: emptyTrail(), references: {}, innerLoopStatus: null, verticalStatus: null, cpfFleet: null, pauseStatus: null,
    navigation: createMockNavigation({ longitude: -9.10, latitude: 38.71, headingDeg: 270, speedMps: 1.8, depthM: 3, frameId: 'medusa03/navigation_ned' }),
  },
];
