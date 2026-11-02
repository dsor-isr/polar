import { formatDegrees } from './coordinates';
import type { NavigationState } from './navigation';

type Props = {
  navigation: NavigationState;
  lastReceivedAtMs: number | null;
};

export function NavigationTelemetry({ navigation: nav, lastReceivedAtMs }: Props) {
  const groups: { title: string; rows: [string, string][] }[] = [
    {
      title: 'Overview',
      rows: [
        ['Latitude', formatDegrees(nav.global_position.latitude, 'latitude')],
        ['Longitude', formatDegrees(nav.global_position.longitude, 'longitude')],
        ['Speed over ground', `${nav.speed_over_ground} m/s`],
        ['Heading · true', `${nav.attitude.yaw}°`],
      ],
    },
    {
      title: 'Position & vertical references',
      rows: [
        ['UTM easting', `${nav.utm_position.easting.toFixed(3)} m`],
        ['UTM northing', `${nav.utm_position.northing.toFixed(3)} m`],
        ['UTM zone', `${nav.utm_position.utm_zone}`],
        ['Northern hemisphere', `${nav.utm_position.northp}`],
        ['Depth', `${nav.depth} m`],
        ['Altimeter', `${nav.altimeter} m`],
        ['Altitude · WGS 84', `${nav.altitude_wgs84} m`],
        ['Local datum reference', nav.altitude_local_datum.altitude_local_datum_reference || 'Not specified'],
        ['Altitude · local datum', `${nav.altitude_local_datum.altitude} m`],
      ],
    },
    {
      title: 'Velocity over ground · body',
      rows: [
        ['Velocity X', `${nav.velocity_over_ground.x} m/s`],
        ['Velocity Y', `${nav.velocity_over_ground.y} m/s`],
        ['Velocity Z', `${nav.velocity_over_ground.z} m/s`],
        ['Course over ground', `${nav.course_over_ground}°`],
      ],
    },
    {
      title: 'Velocity through water · body',
      rows: [
        ['Velocity X', `${nav.velocity_through_water.x} m/s`],
        ['Velocity Y', `${nav.velocity_through_water.y} m/s`],
        ['Velocity Z', `${nav.velocity_through_water.z} m/s`],
        ['Speed through water', `${nav.speed_through_water} m/s`],
      ],
    },
    {
      title: 'Attitude & angular velocity',
      rows: [
        ['Roll', `${nav.attitude.roll}°`],
        ['Pitch', `${nav.attitude.pitch}°`],
        ['Yaw', `${nav.attitude.yaw}°`],
        ['Angular velocity X · p', `${nav.angular_velocity.x}°/s`],
        ['Angular velocity Y · q', `${nav.angular_velocity.y}°/s`],
        ['Angular velocity Z · r', `${nav.angular_velocity.z}°/s`],
      ],
    },
    {
      title: 'Current · NED',
      rows: [
        ['Velocity X · north', `${nav.current_velocity_ned.x.toFixed(3)} m/s`],
        ['Velocity Y · east', `${nav.current_velocity_ned.y.toFixed(3)} m/s`],
        ['Velocity Z · down', `${nav.current_velocity_ned.z.toFixed(3)} m/s`],
        ['Current speed', `${nav.current_speed} m/s`],
        ['Current direction', `${nav.current_direction}°`],
      ],
    },
    {
      title: 'Actuators',
      rows: [
        ...nav.thruster_rpm.map((rpm, index): [string, string] => [`Thruster ${index + 1}`, `${rpm} rpm`]),
        ...nav.control_surface_angle.map((angle, index): [string, string] => [`Control surface ${index + 1} angle`, `${angle} (message units)`]),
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
