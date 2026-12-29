type Vector3 = { x: number; y: number; z: number };

// Mirrors the installed farol2_interfaces/msg/NavigationState and its nested messages.
// Floating-point quantities use NaN when unavailable. Integer metadata stays required.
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
  control_surface_angle: number[]; // degrees
  gnss_fix_quality: number | null; // GNSS_FIX_* constant; null when the vehicle's farol2 does not send it
};

const GNSS_FIX_NAMES: Record<number, string> = {
  [-2]: 'No GNSS data',
  [-1]: 'No fix',
  0: 'Standalone',
  1: 'SBAS',
  2: 'Differential',
  4: 'RTK fixed',
  5: 'RTK float',
};

export function gnssFixName(quality: number | null): string {
  return quality === null ? '-' : GNSS_FIX_NAMES[quality] ?? `Unknown (${quality})`;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function measurement(value: unknown): value is number {
  return typeof value === 'number' && (Number.isFinite(value) || Number.isNaN(value));
}

function vector(value: unknown): value is Vector3 {
  return isRecord(value) && measurement(value.x) && measurement(value.y) && measurement(value.z);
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
    && isRecord(global) && measurement(global.latitude) && (Number.isNaN(global.latitude) || Math.abs(global.latitude) <= 90)
    && measurement(global.longitude) && (Number.isNaN(global.longitude) || Math.abs(global.longitude) <= 180)
    && isRecord(utm) && measurement(utm.northing) && measurement(utm.easting)
    && finiteNumber(utm.utm_zone) && Number.isInteger(utm.utm_zone) && utm.utm_zone >= 1 && utm.utm_zone <= 60
    && typeof utm.northp === 'boolean'
    && isRecord(datum) && typeof datum.altitude_local_datum_reference === 'string' && measurement(datum.altitude)
    && isRecord(attitude) && measurement(attitude.roll) && measurement(attitude.pitch) && measurement(attitude.yaw)
    && ['depth', 'altimeter', 'altitude_wgs84', 'speed_over_ground', 'course_over_ground', 'speed_through_water', 'current_speed', 'current_direction'].every((key) => measurement(value[key]))
    && vector(value.velocity_over_ground) && vector(value.velocity_through_water)
    && vector(value.angular_velocity) && vector(value.current_velocity_ned)
    && Array.isArray(value.thruster_rpm) && value.thruster_rpm.every(measurement)
    && Array.isArray(value.control_surface_angle) && value.control_surface_angle.every(measurement)
    && (value.gnss_fix_quality === null || Number.isInteger(value.gnss_fix_quality));
}

// Normalize rosbridge's JSON-safe null/quoted NaN representations only in
// floating-point fields. Missing fields and malformed metadata still fail validation.
export function parseNavigationState(value: unknown): NavigationState | null {
  if (!isRecord(value)) return null;
  const result = { ...value };
  const unavailable = (entry: unknown) => entry === null || entry === 'NaN' ? NaN : entry;
  for (const key of ['depth', 'altimeter', 'altitude_wgs84', 'speed_over_ground', 'course_over_ground', 'speed_through_water', 'current_speed', 'current_direction']) {
    result[key] = unavailable(result[key]);
  }
  for (const [key, fields] of [
    ['global_position', ['latitude', 'longitude']],
    ['utm_position', ['northing', 'easting']],
    ['altitude_local_datum', ['altitude']],
    ['attitude', ['roll', 'pitch', 'yaw']],
    ...['velocity_over_ground', 'velocity_through_water', 'angular_velocity', 'current_velocity_ned'].map((key) => [key, ['x', 'y', 'z']] as const),
  ] as const) {
    const group = result[key];
    if (!isRecord(group)) continue;
    const normalized = { ...group };
    for (const field of fields) normalized[field] = unavailable(group[field]);
    result[key] = normalized;
  }
  for (const key of ['thruster_rpm', 'control_surface_angle']) {
    if (Array.isArray(result[key])) result[key] = result[key].map(unavailable);
  }
  // Older farol2 versions do not have this field.
  if (result.gnss_fix_quality === undefined) result.gnss_fix_quality = null;
  return isNavigationState(result) ? result : null;
}
