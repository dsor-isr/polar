import proj4 from 'proj4';
import { toUtm } from '../map/coordinates';

export type Point2 = [number, number];
export type Preset = 'lawnmower' | 'lawnmower-inverted' | 'racetrack' | 'circle' | 'star' | 'eight' | 'custom';
export const PRESETS: { value: Preset; label: string }[] = [
  { value: 'lawnmower', label: 'Lawnmower' }, { value: 'lawnmower-inverted', label: 'Lawnmower inverted' },
  { value: 'racetrack', label: 'Racetrack' }, { value: 'circle', label: 'Circle' },
  { value: 'star', label: 'Star' }, { value: 'eight', label: 'Figure-eight' }, { value: 'custom', label: 'Custom / imported' },
];
export type PathSegment = { kind: 'line'; start: Point2; end: Point2; speed: number; vehicle: number }
  | { kind: 'arc'; start: Point2; end: Point2; center: Point2; direction: 1 | -1; speed: number; vehicle: number }
  | { kind: 'point'; position: Point2; radius: number; speed: number; heading: number; time: number; vehicle: number };
export type Mission = {
  id: string; name: string; vehicleId: string; zone: number; north: boolean; origin: Point2;
  preset: Preset; width: number; height: number; rotation: number; count: number; speed: number;
  mirrored?: boolean;
  segments: PathSegment[]; formation: { vehicle: number; along: number; across: number }[];
};
export const newMissionId = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16).padStart(8, '0')).join('');
export const distance = (a: Point2, b: Point2) => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const rotate = ([x, y]: Point2, degrees: number): Point2 => {
  const a = degrees * Math.PI / 180;
  return [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
};
export const projection = (mission: Pick<Mission, 'zone' | 'north'>) => `+proj=utm +zone=${mission.zone} ${mission.north ? '' : '+south'} +datum=WGS84 +units=m +no_defs`;
export function localToLonLat(mission: Mission, point: Point2): Point2 {
  return proj4(projection(mission), 'EPSG:4326', [mission.origin[0] + point[0], mission.origin[1] + point[1]]) as Point2;
}
export function lonLatToLocal(mission: Mission, point: Point2): Point2 {
  const absolute = proj4('EPSG:4326', projection(mission), point);
  return [absolute[0] - mission.origin[0], absolute[1] - mission.origin[1]];
}
export function createMission(longitude: number, latitude: number, size: number, name: string): Mission {
  const utm = toUtm(longitude, latitude);
  if (!utm) throw new Error('Mission design requires a position within UTM coverage (80°S–84°N).');
  const mission: Mission = { id: newMissionId(), name, vehicleId: '', zone: utm.zone, north: utm.hemisphere === 'N',
    origin: [utm.eastingM, utm.northingM], preset: 'lawnmower', width: size, height: size, rotation: 0, count: 3, speed: 0.3, segments: [], formation: [] };
  return regenerate(mission);
}
export function arcSweep(segment: Extract<PathSegment, { kind: 'arc' }>): number {
  const start = Math.atan2(segment.start[1] - segment.center[1], segment.start[0] - segment.center[0]);
  const end = Math.atan2(segment.end[1] - segment.center[1], segment.end[0] - segment.center[0]);
  return ((segment.direction * (end - start)) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI);
}
export function segmentPoints(segment: PathSegment): Point2[] {
  if (segment.kind === 'point') return [segment.position];
  if (segment.kind === 'line') return [segment.start, segment.end];
  const radius = distance(segment.start, segment.center);
  const angle = Math.atan2(segment.start[1] - segment.center[1], segment.start[0] - segment.center[0]);
  const sweep = arcSweep(segment);
  const steps = Math.max(8, Math.ceil(sweep / (Math.PI / 90)));
  return Array.from({ length: steps + 1 }, (_, i) => [segment.center[0] + radius * Math.cos(angle + segment.direction * sweep * i / steps),
    segment.center[1] + radius * Math.sin(angle + segment.direction * sweep * i / steps)] as Point2);
}
export function missionStats(mission: Mission) {
  let length = 0, seconds = 0;
  for (const s of mission.segments) {
    const meters = s.kind === 'point' ? 0 : s.kind === 'line' ? distance(s.start, s.end) : distance(s.start, s.center) * arcSweep(s);
    length += meters;
    if (s.speed > 0) seconds += meters / s.speed;
    if (s.kind === 'point' && s.time > 0) seconds += s.time;
  }
  return { length, seconds };
}
export function mapSegment(segment: PathSegment, transform: (p: Point2) => Point2): PathSegment {
  if (segment.kind === 'point') return { ...segment, position: transform(segment.position) };
  return segment.kind === 'line' ? { ...segment, start: transform(segment.start), end: transform(segment.end) }
    : { ...segment, start: transform(segment.start), end: transform(segment.end), center: transform(segment.center) };
}
export function regenerate(mission: Mission): Mission {
  if (mission.preset === 'custom') return mission;
  const { width: w, height: h, count: n, speed } = mission;
  if (!(w > 0 && h > 0 && speed > 0) || !Number.isInteger(n) || n < 1 || n > 200) throw new Error('Use positive dimensions/speed and a count from 1 to 200.');
  const segments: PathSegment[] = [];
  const line = (start: Point2, end: Point2) => segments.push({ kind: 'line', start, end, speed, vehicle: -1 });
  const arc = (start: Point2, center: Point2, end: Point2, direction: 1 | -1) => segments.push({ kind: 'arc', start, center, end, direction, speed, vehicle: -1 });
  if (mission.preset === 'lawnmower' || mission.preset === 'lawnmower-inverted') {
    if (n < 2) throw new Error('A lawnmower needs at least two legs.');
    const spacing = w / (n - 1), length = h - spacing;
    if (length < 0 || (length === 0 && n > 2)) throw new Error('Height must exceed leg spacing (or equal it for two legs). Increase height or the number of legs.');
    let k = mission.preset === 'lawnmower' ? 1 : -1;
    let start: Point2 = [-w / 2, -k * h / 2];
    for (let i = 0; i < n; i++) {
      const end: Point2 = [start[0], i === n - 1 ? k * h / 2 : k * length / 2];
      line(start, end);
      if (i < n - 1) {
        const next: Point2 = [end[0] + spacing, end[1]];
        arc(end, [end[0] + spacing / 2, end[1]], next, k === 1 ? -1 : 1);
        start = next; k = -k;
      }
    }
  } else if (mission.preset === 'racetrack') {
    if (h <= w) throw new Error('Racetrack height must exceed its width.');
    const a: Point2 = [-w / 2, (h - w) / 2], b: Point2 = [-w / 2, -(h - w) / 2];
    const c: Point2 = [w / 2, b[1]], d: Point2 = [w / 2, a[1]];
    for (let i = 0; i < n; i++) { line(a, b); arc(b, [0, b[1]], c, 1); line(c, d); arc(d, [0, d[1]], a, 1); }
    line(a, b); // Ponte finishes with the next straight leg.
  } else if (mission.preset === 'circle') {
    const r = Math.min(w, h) / 2;
    for (let i = 0; i < n; i++) { arc([-r, 0], [0, 0], [r, 0], 1); arc([r, 0], [0, 0], [-r, 0], 1); }
  } else if (mission.preset === 'star') {
    if (n < 3 || n % 2 === 0) throw new Error('A star needs an odd number of edges, at least three.');
    const r = Math.min(w, h) / 2;
    const points = Array.from({ length: n }, (_, i) => {
      const a = (((i + 1) * (n - 1) / 2) % n) * 2 * Math.PI / n;
      return [r * Math.cos(a), r * Math.sin(a)] as Point2;
    });
    points.forEach((p, i) => line(p, points[(i + 1) % n]));
  } else if (mission.preset === 'eight') {
    // Two circles joined by their crossing internal tangents. Repeat complete loops,
    // avoiding Ponte's duplicated straight at each turn boundary.
    if (h <= 2 * w) throw new Error('Figure-eight height must exceed twice its width.');
    const r = w / 2, c = (h - w) / 2, a = Math.asin(r / c);
    const top: Point2 = [0, c], bottom: Point2 = [0, -c];
    const p: Point2 = [-r * Math.cos(a), c - r * Math.sin(a)];
    const q: Point2 = [-p[0], -p[1]], s: Point2 = [-p[0], p[1]], t: Point2 = [p[0], -p[1]];
    for (let i = 0; i < n; i++) { line(p, q); arc(q, bottom, t, -1); line(t, s); arc(s, top, p, 1); }
    line(p, q);
  }
  return { ...mission, segments: segments.map((segment) => {
    const transformed = mapSegment(segment, point => rotate(mission.mirrored ? [-point[0], point[1]] : point, mission.rotation));
    return transformed.kind === 'arc' && mission.mirrored ? { ...transformed, direction: transformed.direction === 1 ? -1 : 1 } : transformed;
  }) };
}
export function changePreset(mission: Mission, preset: Preset): Mission {
  let count = mission.count, height = mission.height;
  if (preset.startsWith('lawnmower')) { count = Math.max(2, count); height = Math.max(height, mission.width / (count - 1) + 1); }
  if (preset === 'star') count = count % 2 === 0 ? Math.max(5, count + 1) : Math.max(5, count);
  if (preset === 'racetrack') height = Math.max(height, mission.width * 1.2);
  if (preset === 'eight') height = Math.max(height, mission.width * 2.2);
  return regenerate({ ...mission, preset, count, height });
}
export function arcThrough(start: Point2, through: Point2, end: Point2, speed: number, vehicle = -1): PathSegment {
  const [ax, ay] = start, [bx, by] = through, [cx, cy] = end;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-8 * Math.max(1, distance(start, end) ** 2, distance(start, through) ** 2)) return { kind: 'line', start, end, speed, vehicle };
  const aa = ax * ax + ay * ay, bb = bx * bx + by * by, cc = cx * cx + cy * cy;
  const center: Point2 = [(aa * (by - cy) + bb * (cy - ay) + cc * (ay - by)) / d, (aa * (cx - bx) + bb * (ax - cx) + cc * (bx - ax)) / d];
  return { kind: 'arc', start, end, center, speed, vehicle, direction: d > 0 ? 1 : -1 };
}
export function customBounds(mission: Mission): Mission {
  const points = mission.segments.flatMap(segmentPoints).map((p) => rotate(p, -mission.rotation));
  if (!points.length) return mission;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const [x, y] of points) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
  const center = rotate([(minX + maxX) / 2, (minY + maxY) / 2], mission.rotation);
  return { ...mission, preset: 'custom', origin: [mission.origin[0] + center[0], mission.origin[1] + center[1]],
    width: Math.max(1, maxX - minX), height: Math.max(1, maxY - minY),
    segments: mission.segments.map((s) => mapSegment(s, (p) => [p[0] - center[0], p[1] - center[1]])) };
}
export function transformMission(mission: Mission, width: number, height: number, rotation: number): Mission {
  if (mission.preset !== 'custom') return regenerate({ ...mission, width, height, rotation });
  let sx = width / mission.width, sy = height / mission.height;
  if (mission.segments.some((s) => s.kind === 'arc')) { const scale = Math.abs(sx - 1) > Math.abs(sy - 1) ? sx : sy; sx = scale; sy = scale; }
  return { ...mission, width: mission.width * sx, height: mission.height * sy, rotation,
    segments: mission.segments.map((s) => mapSegment(s, (p) => { const local = rotate(p, -mission.rotation); return rotate([local[0] * sx, local[1] * sy], rotation); })) };
}

// Reflect east/west about the mission centre in the north-up map frame.
// Reflection reverses arc traversal and heading; keep the preset recipe so
// subsequent dimension, speed and count edits retain the mirrored shape.
export function mirrorMissionHorizontally(mission: Mission): Mission {
  const { mirrored, ...original } = mission;
  return { ...original, ...(mirrored ? {} : { mirrored: true }), rotation: mission.rotation ? -mission.rotation : 0,
    segments: mission.segments.map(segment => {
      const reflected = mapSegment(segment, point => [point[0] === 0 ? 0 : -point[0], point[1]]);
      if (reflected.kind === 'arc') return { ...reflected, direction: reflected.direction === 1 ? -1 : 1 };
      if (reflected.kind === 'point') return { ...reflected, heading: -reflected.heading };
      return reflected;
    }) };
}

// Resize in the mission's rotated frame, keeping the opposite handle fixed.
// Transform the geometry first: custom circular arcs retain uniform scaling,
// so the actual dimensions can differ from the requested pointer dimensions.
export function resizeMissionFromHandle(mission: Mission, axis: Point2, cursor: Point2, snapM = 0): Mission {
  const local = rotate(cursor, -mission.rotation);
  let width = axis[0] ? Math.max(1, axis[0] * (local[0] + axis[0] * mission.width / 2)) : mission.width;
  let height = axis[1] ? Math.max(1, axis[1] * (local[1] + axis[1] * mission.height / 2)) : mission.height;
  if (snapM > 0) {
    if (axis[0]) width = Math.max(snapM, Math.round(width / snapM) * snapM);
    if (axis[1]) height = Math.max(snapM, Math.round(height / snapM) * snapM);
  }
  const resized = transformMission(mission, width, height, mission.rotation);
  const shift = rotate([axis[0] * (resized.width - mission.width) / 2, axis[1] * (resized.height - mission.height) / 2], mission.rotation);
  return { ...resized, origin: [mission.origin[0] + shift[0], mission.origin[1] + shift[1]] };
}
