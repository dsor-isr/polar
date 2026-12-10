import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';
Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
import { arcSweep, arcThrough, changePreset, createMission, customBounds, distance, localToLonLat, missionStats, PRESETS, regenerate, segmentPoints, transformMission, resizeMissionFromHandle, rotate } from '../src/missions/missions.ts';
import { exportMissionText, importMissionText, missionDocument, readMissionDocument, validateMission } from '../src/missions/missionFiles.ts';
import type { Mission, Point2 } from '../src/missions/missions.ts';
const seed = () => createMission(-9.14, 38.7, 100, 'Survey');
const close = (a: number, b: number, tolerance = 0.001) => assert.ok(Math.abs(a - b) < tolerance, `${a} != ${b}`);
function continuous(mission: Mission) {
  for (let i = 1; i < mission.segments.length; i++) {
    const a = mission.segments[i - 1], b = mission.segments[i];
    if (a.kind !== 'point' && b.kind !== 'point') close(distance(a.end, b.start), 0);
  }
}
for (const preset of PRESETS.filter((p) => p.value !== 'custom')) test(`${preset.label} generates continuous geometry and round-trips through legacy text`, () => {
  let m = changePreset(seed(), preset.value);
  m = regenerate({ ...m, count: preset.value === 'star' ? 7 : 4, rotation: 37, speed: 0.7 });
  continuous(m);
  assert.ok(m.segments.every((s) => s.speed === 0.7 && s.vehicle === -1));
  for (const s of m.segments) if (s.kind === 'arc') { close(distance(s.start, s.center), distance(s.end, s.center)); assert.ok(arcSweep(s) > 0); }
  const before = structuredClone(m);
  const text = exportMissionText(m);
  const restored = importMissionText(text, m.name);
  assert.deepEqual(m, before, 'Export must not change geometry or its reference');
  assert.equal(restored.zone, 29); assert.equal(restored.north, true);
  assert.equal(restored.segments.length, m.segments.length);
  continuous(restored);
  close(missionStats(restored).length, missionStats(m).length, 0.02);
  const p = m.segments[0], q = restored.segments[0];
  if (p.kind !== 'point' && q.kind !== 'point') {
    const a = localToLonLat(m, p.start), b = localToLonLat(restored, q.start);
    close(a[0], b[0], 0.000001); close(a[1], b[1], 0.000001);
  }
});
test('lawnmower count changes spacing without changing coverage and inverted starts oppositely', () => {
  const m = seed(), n = regenerate({ ...m, count: 5 });
  assert.equal(m.segments.length, 5); assert.equal(n.segments.length, 9);
  assert.equal(n.width, m.width); assert.equal(n.height, m.height);
  const a = m.segments[0], b = changePreset(m, 'lawnmower-inverted').segments[0];
  if (a.kind === 'line' && b.kind === 'line') { close(a.start[1], -b.start[1]); close(a.end[1], -b.end[1]); }
  const twoLegs = regenerate({ ...m, count: 2 });
  assert.equal(twoLegs.segments.length, 3);
  assert.ok(twoLegs.segments.every((s) => s.kind !== 'line' || distance(s.start, s.end) > 0));
  assert.throws(() => regenerate({ ...m, count: 1 }));
  assert.throws(() => regenerate({ ...m, height: 1 }));
});
test('Polar document retains editable recipes, targets, formation data, and multiple missions', () => {
  const m = { ...seed(), vehicleId: 'myellow0', formation: [{ vehicle: 1, along: 5, across: -3 }] };
  const collection = [m, changePreset({ ...seed(), id: 'other' }, 'circle')];
  assert.deepEqual(readMissionDocument(missionDocument(collection)), collection);
  assert.throws(() => readMissionDocument('{"format":"polar-missions","version":99,"missions":[]}'));
  assert.throws(() => readMissionDocument(JSON.stringify({ format: 'polar-missions', version: 1, missions: [{ ...m, origin: ['invalid', 0] }] })));
});
test('legacy parser preserves point/formation fields and rejects unsupported or invalid records', () => {
  const m = importMissionText('3\n500000 6000000 30H\nFORMATION 1 5 -2\nPOINT 0 0 2 -1 90 10 3\n', 'Hold');
  assert.equal(m.north, false);
  assert.deepEqual(m.segments[0], { kind: 'point', position: [0, 0], radius: 2, speed: -1, heading: 90, time: 10, vehicle: 3 });
  assert.deepEqual(m.formation, [{ vehicle: 1, along: 5, across: -2 }]);
  for (const record of ['DEPTH 5 10 -1', 'LINE 0 0 0 0 0.3', 'ARC 0 0 10 0 20 0 0.3 1 5 -1', 'LINE 0 0 10 0 NaN', 'LINE 0 0 10 0 0.3 -1 99']) {
    assert.throws(() => importMissionText(`3\n480000 4280000 29S\n${record}`, 'Invalid'));
  }
});
test('custom transforms preserve circular arcs and absolute positions while normalizing bounds', () => {
  const source = changePreset(seed(), 'circle');
  const m = customBounds(source), transformed = transformMission(m, m.width * 2, m.height, 70);
  close(transformed.width / m.width, transformed.height / m.height);
  const s = transformed.segments[0];
  if (s.kind === 'arc') close(distance(s.start, s.center), distance(s.end, s.center));
  const translated = { ...m, segments: m.segments.map((s) => s.kind === 'arc' ? { ...s, start: [s.start[0] + 50, s.start[1]] as Point2, end: [s.end[0] + 50, s.end[1]] as Point2, center: [s.center[0] + 50, s.center[1]] as Point2 } : s) };
  const normalized = customBounds(translated);
  close(normalized.origin[0], translated.origin[0] + 50);
});
test('three-point arc construction follows the selected side and falls back for collinear points', () => {
  const a = arcThrough([0, 0], [5, 5], [10, 0], 0.5);
  assert.equal(a.kind, 'arc');
  if (a.kind === 'arc') { assert.equal(a.direction, -1); close(distance(a.start, a.center), 5); close(arcSweep(a), Math.PI); }
  const b = arcThrough([0, 0], [5, -5], [10, 0], 0.5);
  if (b.kind === 'arc') assert.equal(b.direction, 1);
  assert.equal(arcThrough([0, 0], [5, 0], [10, 0], 0.5).kind, 'line');
  assert.ok(segmentPoints(a).some((p) => distance(p, [5, 5]) < 0.01));
});

test('racetrack and figure-eight preserve Ponte entry side and turn directions', () => {
  const racetrack = regenerate({ ...seed(), preset: 'racetrack', width: 20, height: 100, count: 2 });
  assert.equal(racetrack.segments.length, 9);
  const first = racetrack.segments[0], turn = racetrack.segments[1];
  if (first.kind === 'line') { assert.deepEqual(first.start, [-10, 40]); assert.deepEqual(first.end, [-10, -40]); }
  if (turn.kind === 'arc') { assert.equal(turn.direction, 1); assert.deepEqual(turn.center, [0, -40]); }
  const eight = regenerate({ ...seed(), preset: 'eight', width: 30, height: 100, count: 2 });
  assert.equal(eight.segments.length, 9); // Remove the duplicated straight between Ponte turns.
  const leg = eight.segments[0], arc = eight.segments[1];
  if (leg.kind === 'line') { close(leg.start[0], -13.552619); close(leg.start[1], 28.571429); }
  if (arc.kind === 'arc') { assert.equal(arc.direction, -1); assert.deepEqual(arc.center, [0, -35]); }
  continuous(eight);
});


test('all mission resize handles keep the opposite world corner or edge fixed, including rotated routes', () => {
  const axes: Point2[] = [[-1,1],[0,1],[1,1],[-1,0],[1,0],[-1,-1],[0,-1],[1,-1]];
  for (const rotation of [0,37,-72,180]) for (const axis of axes) {
    const mission = regenerate({...seed(),width:100,height:250,rotation});
    const cursor = rotate([axis[0] * 80,axis[1] * 160],rotation);
    const resized = resizeMissionFromHandle(mission,axis,cursor);
    const world = (m:Mission,p:Point2):Point2 => {const r=rotate(p,m.rotation);return [m.origin[0]+r[0],m.origin[1]+r[1]];};
    const oppositeBefore=world(mission,[-axis[0]*mission.width/2,-axis[1]*mission.height/2]);
    const oppositeAfter=world(resized,[-axis[0]*resized.width/2,-axis[1]*resized.height/2]);
    close(distance(oppositeBefore,oppositeAfter),0,1e-7);
    if(axis[0])close(resized.width,130);else close(resized.width,100);
    if(axis[1])close(resized.height,285);else close(resized.height,250);
    const dragged=world(resized,[axis[0]*resized.width/2,axis[1]*resized.height/2]);
    const expected=world(mission,rotate(cursor,-rotation));
    close(distance(dragged,expected),0,1e-7);
    continuous(resized);validateMission(resized);
  }
});
test('anchored resize snaps dimensions, prevents flipping and preserves circular custom arcs', () => {
  const mission=regenerate({...seed(),width:100,height:250});
  const snapped=resizeMissionFromHandle(mission,[1,-1],[83,-158],10);
  close(snapped.width,130);close(snapped.height,280);
  const clamped=resizeMissionFromHandle({...mission,preset:'custom',segments:[{kind:'line',start:[-50,-125],end:[50,125],speed:.3,vehicle:-1}]},[1,-1],[-80,150]);
  close(clamped.width,1);close(clamped.height,1);
  const circle={...changePreset(mission,'circle'),preset:'custom' as const};
  const scaled=resizeMissionFromHandle(circle,[1,1],[90,150]);
  const oppositeBefore=rotate([-circle.width/2,-circle.height/2],circle.rotation);
  const oppositeAfter=rotate([-scaled.width/2,-scaled.height/2],scaled.rotation);
  close(circle.origin[0]+oppositeBefore[0],scaled.origin[0]+oppositeAfter[0]);
  close(circle.origin[1]+oppositeBefore[1],scaled.origin[1]+oppositeAfter[1]);
  for(const segment of scaled.segments)if(segment.kind==='arc')close(distance(segment.start,segment.center),distance(segment.end,segment.center));
});
