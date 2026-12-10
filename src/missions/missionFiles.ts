import { customBounds, distance, localToLonLat, newMissionId } from './missions';
import type { Mission, Point2 } from './missions';
import { validateMission } from './missionValidation';
export { validateMission } from './missionValidation';
export { missionDocument, readMissionDocument, readMissionPlans, readCpfMissionDocument } from './missionDocuments';

export function exportMissionText(mission: Mission): string {
  validateMission(mission);
  if (!mission.segments.length) throw new Error('Mission has no segments.');
  const latitude = localToLonLat(mission, [0, 0])[1];
  if (latitude < -80 || latitude > 84) throw new Error('Mission reference is outside UTM coverage.');
  const band = 'CDEFGHJKLMNPQRSTUVWXX'[Math.floor((latitude + 80) / 8)];
  const number = (n: number) => n.toFixed(3);
  const values = (p: Point2) => p.map(number).join(' ');
  const lines = ['# Polar mission — UTM easting/northing offsets in meters', '3', `${values(mission.origin)} ${mission.zone}${band}`];
  if (mission.formation.length) lines.push(`FORMATION ${mission.formation.map((f) => `${f.vehicle} ${number(f.along)} ${number(f.across)}`).join(' ')}`);
  for (const s of mission.segments) {
    if (s.kind === 'line') lines.push(`LINE ${values(s.start)} ${values(s.end)} ${number(s.speed)} ${s.vehicle}`);
    else if (s.kind === 'arc') lines.push(`ARC ${values(s.start)} ${values(s.center)} ${values(s.end)} ${number(s.speed)} ${s.direction} ${number(distance(s.start, s.center))} ${s.vehicle}`);
    else lines.push(`POINT ${values(s.position)} ${number(s.radius)} ${number(s.speed)} ${number(s.heading)} ${number(s.time)} ${s.vehicle}`);
  }
  return lines.join('\n') + '\n';
}
export function importMissionText(text: string, name: string): Mission {
  const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));
  if (lines[0] !== '3') throw new Error('Only version 3 mission text is supported.');
  const reference = lines[1]?.split(/\s+/);
  const zone = reference?.[2]?.match(/^(\d{1,2})([C-HJ-NP-X])$/i);
  if (!reference || reference.length !== 3 || !zone) throw new Error('Expected reference easting, northing, and UTM zone/latitude band (e.g. 29S).');
  const mission: Mission = { id: newMissionId(), name, vehicleId: '', origin: [Number(reference[0]), Number(reference[1])], zone: Number(zone[1]),
    north: zone[2].toUpperCase() >= 'N', preset: 'custom', width: 1, height: 1, rotation: 0, count: 3, speed: 0.3, formation: [], segments: [] };
  if (lines.length > 10003) throw new Error('Mission file exceeds 10,000 segments.');
  for (const line of lines.slice(2)) {
    const [kind, ...raw] = line.split(/\s+/);
    const n = raw.map(Number);
    if (n.some((value) => !Number.isFinite(value))) throw new Error(`Invalid number in ${kind} record.`);
    if (kind === 'FORMATION' && n.length > 0 && n.length % 3 === 0) {
      for (let i = 0; i < n.length; i += 3) mission.formation.push({ vehicle: n[i], along: n[i + 1], across: n[i + 2] });
    } else if (kind === 'LINE' && (n.length === 5 || n.length === 6)) {
      mission.segments.push({ kind: 'line', start: [n[0], n[1]], end: [n[2], n[3]], speed: n[4], vehicle: n[5] ?? -1 });
    } else if (kind === 'ARC' && (n.length === 9 || n.length === 10)) {
      const s = { kind: 'arc' as const, start: [n[0], n[1]] as Point2, center: [n[2], n[3]] as Point2, end: [n[4], n[5]] as Point2, speed: n[6], direction: n[7], vehicle: n[9] ?? -1 };
      if (Math.abs(distance(s.start, s.center) - n[8]) > Math.max(0.05, n[8] * 0.001)) throw new Error('ARC radius disagrees with its start/center geometry.');
      if (s.direction !== 1 && s.direction !== -1) throw new Error('ARC direction must be -1 or +1.');
      mission.segments.push({ ...s, direction: s.direction });
    } else if (kind === 'POINT' && (n.length === 6 || n.length === 7)) {
      mission.segments.push({ kind: 'point', position: [n[0], n[1]], radius: n[2], speed: n[3], heading: n[4], time: n[5], vehicle: n[6] ?? -1 });
    } else throw new Error(`Unsupported or malformed ${kind} record. Import stopped; no records were discarded.`);
  }
  if (!mission.segments.length) throw new Error('Mission file has no path segments.');
  mission.speed = Math.max(0.01, mission.segments[0].speed);
  validateMission(mission);
  return customBounds(mission);
}
export function downloadMission(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: filename.toLowerCase().endsWith('.json') ? 'application/json' : 'text/plain' }));
  const link = document.createElement('a'); link.href = url; link.download = filename; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
