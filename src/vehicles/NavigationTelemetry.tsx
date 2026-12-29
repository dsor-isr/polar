import { formatDegrees } from '../map/coordinates';
import { gnssFixName } from './navigation';
import type { NavigationState } from './navigation';
import type { InnerLoopReferences, InnerLoopStatus, ReferenceChannel } from './innerLoopReferences';

type Props = {
  navigation: NavigationState;
  lastReceivedAtMs: number | null;
  references: InnerLoopReferences;
  innerLoopStatus: InnerLoopStatus | null;
  now: number;
};

function formatNumber(value: number, decimalPlaces: number, unit = ''): string {
  if (!Number.isFinite(value)) return '-';
  const text = value.toFixed(decimalPlaces);
  // Avoid showing a minus sign when a tiny negative value rounds to zero.
  return (Number(text) === 0 ? (0).toFixed(decimalPlaces) : text) + unit;
}

export function NavigationTelemetry({ navigation: nav, lastReceivedAtMs, references, innerLoopStatus, now }: Props) {
  const velocityMode = innerLoopStatus?.velocityMode;
  const groundVelocity = velocityMode === 'velocity_ground_2d' || velocityMode === 'velocity_ground_3d';
  const waterVelocity = velocityMode === 'velocity_water_2d' || velocityMode === 'velocity_water_3d';
  const courseReference = innerLoopStatus?.attitudeReferenceMode === 'survey_course_ground';
  const groups: { title: string; rows: [label: string, value: string, reference?: ReferenceChannel][] }[] = [
    {
      title: 'Overview',
      rows: [
        ['Latitude', formatDegrees(nav.global_position.latitude, 'latitude')],
        ['Longitude', formatDegrees(nav.global_position.longitude, 'longitude')],
        ['GNSS fix', gnssFixName(nav.gnss_fix_quality)],
        ['Speed over ground', formatNumber(nav.speed_over_ground, 2, ' m/s'), velocityMode === 'survey_speed_ground' ? 'surge' : undefined],
        ['Heading · true', formatNumber(nav.attitude.yaw, 1, '°'), courseReference ? undefined : 'yaw'],
        ...(groundVelocity || waterVelocity ? [[`Surge · ${waterVelocity ? 'water' : 'ground'}`, formatNumber(waterVelocity ? nav.velocity_through_water.x : nav.velocity_over_ground.x, 2, ' m/s'), 'surge'] as [string, string, ReferenceChannel]] : []),
      ],
    },
    {
      title: 'Position & vertical references',
      rows: [
        ['UTM easting', formatNumber(nav.utm_position.easting, 2, ' m')],
        ['UTM northing', formatNumber(nav.utm_position.northing, 2, ' m')],
        ['UTM zone', `${nav.utm_position.utm_zone}`],
        ['Northern hemisphere', `${nav.utm_position.northp}`],
        ['Depth', formatNumber(nav.depth, 2, ' m'), 'depth'],
        ['Altimeter', formatNumber(nav.altimeter, 2, ' m'), 'altitude'],
        ['Altitude · WGS 84', formatNumber(nav.altitude_wgs84, 2, ' m')],
        ['Local datum reference', nav.altitude_local_datum.altitude_local_datum_reference || 'Not specified'],
        ['Altitude · local datum', formatNumber(nav.altitude_local_datum.altitude, 2, ' m')],
      ],
    },
    {
      title: 'Velocity over ground · body',
      rows: [
        ['Velocity X', formatNumber(nav.velocity_over_ground.x, 2, ' m/s'), groundVelocity ? 'surge' : undefined],
        ['Velocity Y', formatNumber(nav.velocity_over_ground.y, 2, ' m/s'), groundVelocity ? 'sway' : undefined],
        ['Velocity Z', formatNumber(nav.velocity_over_ground.z, 2, ' m/s'), groundVelocity ? 'heave' : undefined],
        ['Course over ground', formatNumber(nav.course_over_ground, 1, '°'), courseReference ? 'yaw' : undefined],
      ],
    },
    {
      title: 'Velocity through water · body',
      rows: [
        ['Velocity X', formatNumber(nav.velocity_through_water.x, 2, ' m/s'), waterVelocity ? 'surge' : undefined],
        ['Velocity Y', formatNumber(nav.velocity_through_water.y, 2, ' m/s'), waterVelocity ? 'sway' : undefined],
        ['Velocity Z', formatNumber(nav.velocity_through_water.z, 2, ' m/s'), waterVelocity ? 'heave' : undefined],
        ['Speed through water', formatNumber(nav.speed_through_water, 2, ' m/s')],
      ],
    },
    {
      title: 'Attitude & angular velocity',
      rows: [
        ['Roll', formatNumber(nav.attitude.roll, 1, '°'), 'roll'],
        ['Pitch', formatNumber(nav.attitude.pitch, 1, '°'), 'pitch'],
        ['Yaw', formatNumber(nav.attitude.yaw, 1, '°'), courseReference ? undefined : 'yaw'],
        ['Angular velocity X · p', formatNumber(nav.angular_velocity.x, 1, '°/s'), 'roll_rate'],
        ['Angular velocity Y · q', formatNumber(nav.angular_velocity.y, 1, '°/s'), 'pitch_rate'],
        ['Angular velocity Z · r', formatNumber(nav.angular_velocity.z, 1, '°/s'), 'yaw_rate'],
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

  if (!groundVelocity && !waterVelocity && velocityMode !== 'survey_speed_ground'
    && (references.surge || references.sway || references.heave)) {
    groups.splice(1, 0, {
      title: velocityMode === 'open_loop' ? 'Open-loop velocity input · fraction' : 'Velocity reference · mode unavailable',
      rows: [['Surge input', '—', 'surge'], ['Sway input', '—', 'sway'], ['Heave input', '—', 'heave']],
    });
  }

  const referenceValue = (label: string, channel: ReferenceChannel) => {
    const sample = references[channel];
    const available = sample !== undefined && Number.isFinite(sample.value) && now - sample.receivedAtMs <= 5000;
    const angle = channel === 'roll' || channel === 'pitch' || channel === 'yaw';
    const rate = channel === 'roll_rate' || channel === 'pitch_rate' || channel === 'yaw_rate';
    const linear = channel === 'surge' || channel === 'sway' || channel === 'heave';
    const unit = angle ? '°' : rate ? '°/s' : linear ? (velocityMode && velocityMode !== 'open_loop' ? ' m/s' : '') : ' m';
    const title = available ? `${channel}: last received reference; controller activity is not inferred.` : 'No current reference.';
    return <span className="telemetry-reference" title={title}>
      <span aria-hidden="true"> / </span><span aria-label={`${label} reference${available ? '' : ' unavailable'}`}>{available ? formatNumber(sample.value, angle || rate ? 1 : 2, unit) : '—'}</span>
    </span>;
  };

  return groups.map(({ title, rows }) => (
    <section className="telemetry-group" key={title} aria-label={title}>
      <div className="telemetry-group-heading">
        <h3>{title}</h3>
        {title === 'Overview' && <span className="telemetry-value-key">State <span className="telemetry-reference">/ Ref</span></span>}
      </div>
      <dl>{rows.map(([label, value, reference]) => <div key={label}><dt>{label}</dt><dd>
        <span>{value}</span>{reference && referenceValue(label, reference)}
      </dd></div>)}</dl>
    </section>
  ));
}
