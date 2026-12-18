import { strict as assert } from 'node:assert';
import { webcrypto } from 'node:crypto';
import { test } from 'node:test';
import { newCpfReference } from '../src/cpf/cpfPlan';
import { changePreset, distance, regenerate, rotate } from '../src/missions/missions';
import { missionDocument, readMissionPlans } from '../src/missions/missionDocuments';
import { generateSurveyPaths, mirrorSurveyHorizontally, readSurveyDocument, readSurveyDocuments, rotateSurvey90, surveyDocument, surveyWorkspaceDocument } from '../src/survey/surveyPlan';
import { appendSurveys, readLegacySurvey, readSurveyWorkspace } from '../src/survey/surveyWorkspace';
import type { Mission, PathSegment, Point2 } from '../src/missions/missions';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });

test('one survey route becomes either an unchanged solo path or concentric cooperative paths without mutating its design', () => {
  const reference = newCpfReference(-9.1, 38.7);
  const solo = { reference, vehicleIds: ['yellow0'], spacingM: 10 };
  const before = JSON.stringify(solo);
  const singlePath = generateSurveyPaths(solo)[0];
  assert.equal(singlePath.offsetM, 0);
  assert.equal(singlePath.mission.vehicleId, 'yellow0');
  assert.deepEqual(singlePath.mission.segments, reference.segments);
  assert.equal(JSON.stringify(solo), before);
  const fleet = generateSurveyPaths({ ...solo, vehicleIds: ['yellow0', 'red2', 'black1'] });
  assert.deepEqual(fleet.map(path => path.offsetM), [-10, 0, 10]);
  assert.deepEqual(fleet.map(path => path.mission.vehicleId), ['yellow0', 'red2', 'black1']);
  const outerTurn = fleet[0].mission.segments[1];
  const innerTurn = fleet[2].mission.segments[1];
  assert.equal(outerTurn.kind, 'arc'); assert.equal(innerTurn.kind, 'arc');
  if (outerTurn.kind !== 'arc' || innerTurn.kind !== 'arc') throw new Error('Expected generated turns.');
  assert.deepEqual(outerTurn.center, innerTurn.center);
  assert.notEqual(outerTurn.speed, innerTurn.speed);
});

test('Survey saves the existing individual or CPF JSON format and restores names, geometry and explicit lane order', () => {
  const reference = newCpfReference(-9.1, 38.7);
  for (const vehicleIds of [[], ['yellow0'], ['red2', 'yellow0', 'black1']]) {
    const plan = { reference, vehicleIds, spacingM: 10 };
    const text = surveyDocument(plan);
    const decoded = readMissionPlans(text);
    assert.equal(decoded.cpfPlans.length, vehicleIds.length > 1 ? 1 : 0);
    assert.equal(decoded.missions.length, vehicleIds.length > 1 ? 0 : 1);
    assert.deepEqual(readSurveyDocument(text), plan);
  }
});

test('a solo imported route can have sharp joins; adding a cooperative vehicle requires smooth offset geometry', () => {
  const reference = changePreset(newCpfReference(-9.1, 38.7), 'star');
  const plan = { reference, vehicleIds: ['yellow0'], spacingM: 10 };
  assert.equal(generateSurveyPaths(plan).length, 1);
  assert.deepEqual(readSurveyDocument(surveyDocument(plan)), plan);
  assert.throws(() => generateSurveyPaths({ ...plan, vehicleIds: ['yellow0', 'red2'] }), /smooth turns/);
  assert.deepEqual(readSurveyDocument(surveyDocument({ ...plan, vehicleIds: [] })).reference, reference);
});

test('Survey rejects ambiguous imports, legacy tasks and invalid fleet geometry instead of dropping design data', () => {
  const reference = newCpfReference(-9.1, 38.7);
  assert.throws(() => readSurveyDocument(missionDocument([])), /one individual or cooperative mission/);
  assert.throws(() => readSurveyDocument(missionDocument([reference, { ...reference, id: 'another' } ])), /one individual or cooperative mission/);
  assert.throws(() => generateSurveyPaths({ reference, vehicleIds: ['yellow0', 'red2', 'black1'], spacingM: 30 }), /spacing is too large/);
  assert.throws(() => generateSurveyPaths({ reference: { ...reference, formation: [{ vehicle: 1, along: 0, across: 5 }] }, vehicleIds: ['yellow0'], spacingM: 10 }), /legacy formations/);
  assert.throws(() => readSurveyDocument('{"format":"polar-missions","version":99,"missions":[]}'), /Unsupported/);
});

test('a survey workspace migrates the previous draft and adds imported copies without replacing geometry, names or assignments', () => {
  const first = { reference: newCpfReference(-9.1, 38.7), vehicleIds: ['yellow0'], spacingM: 10 };
  const before = JSON.stringify(first);
  const migrated = readLegacySurvey(before);
  assert.deepEqual(migrated, { plans: [first], selectedId: first.reference.id });
  const added = appendSurveys(migrated, [first], true);
  assert.equal(added.plans.length, 2);
  assert.deepEqual(added.plans[0], first);
  assert.notEqual(added.plans[1].reference.id, first.reference.id);
  assert.equal(added.selectedId, added.plans[1].reference.id);
  assert.equal(JSON.stringify(first), before);
  assert.deepEqual(readSurveyWorkspace(JSON.stringify({ version: 1, ...added })), added);
  assert.deepEqual(readSurveyWorkspace('{"version":1,"plans":[],"selectedId":null}'), { plans: [], selectedId: null });
  assert.throws(() => appendSurveys(migrated, [first], false), /selection/);
  assert.throws(() => readSurveyWorkspace(JSON.stringify({ version: 1, plans: [first], selectedId: 'missing' })), /selection/);
  assert.throws(() => readLegacySurvey(JSON.stringify({ ...first, vehicleIds: ['same', 'same'] })), /Invalid saved/);
});

test('a workspace JSON collection preserves individual and cooperative surveys including a mirrored editing recipe', () => {
  const reference = newCpfReference(-9.1, 38.7);
  const solo = { reference, vehicleIds: ['yellow0'], spacingM: 10 };
  const fleet = mirrorSurveyHorizontally({ reference: { ...reference, id: 'fleet', name: 'South area' }, vehicleIds: ['yellow0', 'red2', 'black1'], spacingM: 10 });
  const restored = readSurveyDocuments(surveyWorkspaceDocument([solo, fleet]));
  assert.deepEqual(restored, [solo, fleet]);
  assert.equal(restored[1].reference.mirrored, true);
  assert.deepEqual(restored[1].vehicleIds, ['black1', 'red2', 'yellow0']);
  assert.deepEqual(regenerate(restored[1].reference), regenerate(fleet.reference));
  const invalid = JSON.parse(surveyWorkspaceDocument([solo]));
  invalid.missions[0].mirrored = 'yes';
  assert.throws(() => readSurveyDocuments(JSON.stringify(invalid)), /Invalid mission/);
});

const nearPoint = (actual: Point2, expected: Point2) => assert.ok(distance(actual, expected) < 1e-7, `${actual} should match ${expected}`);
function compareTransformedSegments(actual: PathSegment[], original: PathSegment[], transform: (point: Point2) => Point2, reflected: boolean) {
  assert.equal(actual.length, original.length);
  for (let index = 0; index < original.length; index += 1) {
    const before = original[index], after = actual[index];
    assert.equal(after.kind, before.kind); assert.equal(after.speed, before.speed);
    if (before.kind === 'point' || after.kind === 'point') throw new Error('Unexpected survey task.');
    nearPoint(after.start, transform(before.start)); nearPoint(after.end, transform(before.end));
    if (before.kind === 'arc' && after.kind === 'arc') {
      nearPoint(after.center, transform(before.center));
      assert.equal(after.direction, reflected ? -before.direction : before.direction);
    }
  }
}

test('horizontal mirroring reflects every assigned vehicle path, reverses arc direction and keeps presets editable', () => {
  for (const preset of ['lawnmower', 'lawnmower-inverted', 'racetrack', 'circle', 'eight'] as const) for (const rotation of [0, 37, 90, -70]) {
    const reference: Mission = regenerate({ ...changePreset(newCpfReference(-9.1, 38.7), preset), rotation });
    const plan = { reference, vehicleIds: ['red2', 'yellow0', 'black1'], spacingM: 5 };
    const before = JSON.stringify(plan);
    const mirrored = mirrorSurveyHorizontally(plan);
    assert.equal(mirrored.reference.preset, reference.preset);
    assert.deepEqual(mirrored.reference.origin, reference.origin);
    assert.equal(mirrored.reference.rotation, rotation ? -rotation : 0);
    const paths = generateSurveyPaths(mirrored);
    for (const path of generateSurveyPaths(plan)) {
      const reflected = paths.find(candidate => candidate.mission.vehicleId === path.mission.vehicleId)!;
      compareTransformedSegments(reflected.mission.segments, path.mission.segments, ([east, north]) => [-east, north], true);
    }
    compareTransformedSegments(regenerate(mirrored.reference).segments, reference.segments, ([east, north]) => [-east, north], true);
    assert.deepEqual(mirrorSurveyHorizontally(mirrored), plan);
    assert.equal(JSON.stringify(plan), before);
  }
});

test('quarter turns rotate around the survey centre, preserve assignments and work for imported geometry', () => {
  const reference = regenerate({ ...newCpfReference(-9.1, 38.7), rotation: 23 });
  for (const preset of ['lawnmower', 'custom'] as const) {
    const plan = { reference: { ...reference, preset }, vehicleIds: ['yellow0', 'red2'], spacingM: 10 };
    const turned = rotateSurvey90(plan);
    assert.equal(turned.reference.rotation, 113);
    assert.deepEqual(turned.reference.origin, reference.origin);
    assert.deepEqual(turned.vehicleIds, plan.vehicleIds);
    compareTransformedSegments(turned.reference.segments, reference.segments, point => rotate(point, 90), false);
    const restored = rotateSurvey90(rotateSurvey90(rotateSurvey90(turned)));
    assert.equal(restored.reference.rotation, reference.rotation);
    compareTransformedSegments(restored.reference.segments, reference.segments, point => point, false);
  }
});
