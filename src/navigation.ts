type Vector3 = { x: number; y: number; z: number };

// Mirrors the installed farol2_interfaces/msg/NavigationState and its nested messages.
// Keep ROS field names and units so received navigation messages need no renaming.
export type NavigationState = {
  header: {
    stamp: { sec: number; nanosec: number };
    frame_id: string;
  };
  global_position: { latitude: number; longitude: number }; // WGS 84 degrees
  utm_position: { northing: number; easting: number; utm_zone: number; northp: boolean };
  depth: number; // meters
  altimeter: number; // meters
  altitude_wgs84: number; // meters relative to WGS 84 ellipsoid
  altitude_local_datum: { altitude_local_datum_reference: string; altitude: number };
  velocity_over_ground: Vector3; // m/s, relative to NED static frame, expressed in body
  speed_over_ground: number; // m/s
  course_over_ground: number; // degrees
  velocity_through_water: Vector3; // m/s, relative to fluid frame, expressed in body
  speed_through_water: number; // m/s
  attitude: { roll: number; pitch: number; yaw: number }; // degrees
  angular_velocity: Vector3; // body p, q, r in degrees/s
  current_velocity_ned: Vector3; // m/s
  current_speed: number; // m/s
  current_direction: number; // degrees, north = 0, clockwise positive
  thruster_rpm: number[];
  control_surface_angle: number[];
};

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function vector(value: unknown): value is Vector3 {
  return isRecord(value) && finiteNumber(value.x) && finiteNumber(value.y) && finiteNumber(value.z);
}

// Network data is unknown until checked; TypeScript types alone cannot validate it.
export function isNavigationState(value: unknown): value is NavigationState {
  if (!isRecord(value)) return false;
  const { header, global_position: global, utm_position: utm, altitude_local_datum: datum, attitude } = value;
  return isRecord(header) && typeof header.frame_id === 'string' && isRecord(header.stamp)
    && Number.isInteger(header.stamp.sec) && finiteNumber(header.stamp.sec)
    && header.stamp.sec >= -2147483648 && header.stamp.sec <= 2147483647
    && Number.isInteger(header.stamp.nanosec) && finiteNumber(header.stamp.nanosec)
    && header.stamp.nanosec >= 0 && header.stamp.nanosec < 1_000_000_000
    && isRecord(global) && finiteNumber(global.latitude) && Math.abs(global.latitude) <= 90
    && finiteNumber(global.longitude) && Math.abs(global.longitude) <= 180
    && isRecord(utm) && finiteNumber(utm.northing) && finiteNumber(utm.easting)
    && finiteNumber(utm.utm_zone) && Number.isInteger(utm.utm_zone) && utm.utm_zone >= 1 && utm.utm_zone <= 60
    && typeof utm.northp === 'boolean'
    && isRecord(datum) && typeof datum.altitude_local_datum_reference === 'string' && finiteNumber(datum.altitude)
    && isRecord(attitude) && finiteNumber(attitude.roll) && finiteNumber(attitude.pitch) && finiteNumber(attitude.yaw)
    && ['depth', 'altimeter', 'altitude_wgs84', 'speed_over_ground', 'course_over_ground', 'speed_through_water', 'current_speed', 'current_direction'].every((key) => finiteNumber(value[key]))
    && vector(value.velocity_over_ground) && vector(value.velocity_through_water)
    && vector(value.angular_velocity) && vector(value.current_velocity_ned)
    && Array.isArray(value.thruster_rpm) && value.thruster_rpm.every(finiteNumber)
    && Array.isArray(value.control_surface_angle) && value.control_surface_angle.every(finiteNumber);
}
