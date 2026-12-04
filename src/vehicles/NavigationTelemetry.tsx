import { formatDegrees } from '../map/coordinates';
import type { NavigationState } from './navigation';

type Props = {
  navigation: NavigationState;
  lastReceivedAtMs: number | null;
};

function formatNumber(value: number, decimalPlaces: number, unit = ''): string {
  if (!Number.isFinite(value)) return '-';
  const text = value.toFixed(decimalPlaces);
  // Avoid showing a minus sign when a tiny negative value rounds to zero.
  return (Number(text) === 0 ? (0).toFixed(decimalPlaces) : text) + unit;
}

export function NavigationTelemetry({ navigation: nav, lastReceivedAtMs }: Props) {
  const groups: { title: string; rows: [string, string][] }[] = [
    {
      title: 'Overview',
      rows: [
        ['Latitude', formatDegrees(nav.global_position.latitude, 'latitude')],
        ['Longitude', formatDegrees(nav.global_position.longitude, 'longitude')],
        ['Speed over ground', formatNumber(nav.speed_over_ground, 2, ' m/s')],
        ['Heading · true', formatNumber(nav.attitude.yaw, 1, '°')],
      ],
    },
    {
      title: 'Position & vertical references',
      rows: [
        ['UTM easting', formatNumber(nav.utm_position.easting, 2, ' m')],
        ['UTM northing', formatNumber(nav.utm_position.northing, 2, ' m')],
        ['UTM zone', `${nav.utm_position.utm_zone}`],
        ['Northern hemisphere', `${nav.utm_position.northp}`],
        ['Depth', formatNumber(nav.depth, 2, ' m')],
        ['Altimeter', formatNumber(nav.altimeter, 2, ' m')],
        ['Altitude · WGS 84', formatNumber(nav.altitude_wgs84, 2, ' m')],
        ['Local datum reference', nav.altitude_local_datum.altitude_local_datum_reference || 'Not specified'],
        ['Altitude · local datum', formatNumber(nav.altitude_local_datum.altitude, 2, ' m')],
      ],
    },
    {
      title: 'Velocity over ground · body',
      rows: [
        ['Velocity X', formatNumber(nav.velocity_over_ground.x, 2, ' m/s')],
        ['Velocity Y', formatNumber(nav.velocity_over_ground.y, 2, ' m/s')],
        ['Velocity Z', formatNumber(nav.velocity_over_ground.z, 2, ' m/s')],
        ['Course over ground', formatNumber(nav.course_over_ground, 1, '°')],
      ],
    },
    {
      title: 'Velocity through water · body',
      rows: [
        ['Velocity X', formatNumber(nav.velocity_through_water.x, 2, ' m/s')],
        ['Velocity Y', formatNumber(nav.velocity_through_water.y, 2, ' m/s')],
        ['Velocity Z', formatNumber(nav.velocity_through_water.z, 2, ' m/s')],
        ['Speed through water', formatNumber(nav.speed_through_water, 2, ' m/s')],
      ],
    },
    {
      title: 'Attitude & angular velocity',
      rows: [
        ['Roll', formatNumber(nav.attitude.roll, 1, '°')],
        ['Pitch', formatNumber(nav.attitude.pitch, 1, '°')],
        ['Yaw', formatNumber(nav.attitude.yaw, 1, '°')],
        ['Angular velocity X · p', formatNumber(nav.angular_velocity.x, 1, '°/s')],
        ['Angular velocity Y · q', formatNumber(nav.angular_velocity.y, 1, '°/s')],
        ['Angular velocity Z · r', formatNumber(nav.angular_velocity.z, 1, '°/s')],
      ],
    },
    {
      title: 'Current · NED',
      rows: [
        ['Velocity X · north', formatNumber(nav.current_velocity_ned.x, 2, ' m/s')],
        ['Velocity Y · east', formatNumber(nav.current_velocity_ned.y, 2, ' m/s')],
        ['Velocity Z · down', formatNumber(nav.current_velocity_ned.z, 2, ' m/s')],
        ['Current speed', formatNumber(nav.current_speed, 2, ' m/s')],
        ['Current direction', formatNumber(nav.current_direction, 1, '°')],
      ],
    },
    {
      title: 'Actuators',
      rows: [
        ...nav.thruster_rpm.map((rpm, index): [string, string] => [`Thruster ${index + 1}`, formatNumber(rpm, 0, ' rpm')]),
        ...nav.control_surface_angle.map((angle, index): [string, string] => [`Control surface ${index + 1} angle`, formatNumber(angle, 1, '°')]),
        ...(nav.thruster_rpm.length === 0 ? [['Thrusters', 'No values'] as [string, string]] : []),
        ...(nav.control_surface_angle.length === 0 ? [['Control surfaces', 'No values'] as [string, string]] : []),
      ],
    },
    {
      title: 'Message & reception',
      rows: [
        ['Frame ID', nav.header.frame_id || 'Not specified'],
        ['Stamp · seconds', `${nav.header.stamp.sec}`],
        ['Stamp · nanoseconds', `${nav.header.stamp.nanosec}`],
        ['Received · Unix ms', lastReceivedAtMs === null ? 'Not received' : `${lastReceivedAtMs}`],
      ],
    },
  ];

  return groups.map(({ title, rows }) => (
    <section className="telemetry-group" key={title} aria-label={title}>
      <h3>{title}</h3>
      <dl>{rows.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    </section>
  ));
}
