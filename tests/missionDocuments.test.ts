import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { webcrypto } from 'node:crypto';
import { missionDocument, readCpfMissionDocument, readMissionDocument, readMissionPlans } from '../src/missions/missionDocuments';
import { generateCpfFleet, newCpfReference } from '../src/cpf/cpfPlan';
import type { CpfPlan } from '../src/cpf/cpfPlan';

Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
const fleet = (): CpfPlan => ({
  reference: { ...newCpfReference(-9.1, 38.7), name: 'Trials · south survey', rotation: 23 },
  vehicleIds: ['myellow2', 'myellow0', 'myellow1'], spacingM: 12,
});

test('CPF JSON restores exact reference geometry and vehicle lanes, reproducing all upload paths', () => {
  const plan = fleet();
  const text = missionDocument([], [plan]);
  const loaded = readCpfMissionDocument(text);
  assert.deepEqual(loaded, plan);
  assert.deepEqual(generateCpfFleet(loaded), generateCpfFleet(plan));
  const data = JSON.parse(text);
  assert.equal(data.version, 2);
  assert.deepEqual(data.missions[0].assignments, [
    { vehicleId: 'myellow2', lane: 0 }, { vehicleId: 'myellow0', lane: 1 }, { vehicleId: 'myellow1', lane: 2 },
  ]);
  assert.equal(data.missions[0].reference.formation, undefined);
  assert.equal(data.missions[0].reference.vehicleId, undefined);
  assert.ok(data.missions[0].reference.segments.every((segment: Record<string, unknown>) => segment.vehicle === undefined));
  // Record order in the file is independent of the actual lane assignments.
  data.missions[0].assignments.reverse();
  assert.deepEqual(readCpfMissionDocument(JSON.stringify(data)), plan);
});

test('custom CPF geometry and per-section speed edits survive independently of preset regeneration', () => {
  const plan = fleet();
  plan.reference = { ...plan.reference, preset: 'custom', segments: plan.reference.segments.map((section, index) => ({ ...section, speed: .2 + index * .07 })) };
  const loaded = readCpfMissionDocument(missionDocument([], [plan]));
  assert.deepEqual(generateCpfFleet(loaded), generateCpfFleet(plan));
});

test('individual v2 files omit empty legacy defaults and preserve meaningful targets, tasks and formation data', () => {
  const mission = { ...fleet().reference, vehicleId: 'myellow0' };
  assert.deepEqual(readMissionDocument(missionDocument([mission])), [mission]);
  const withLegacyData = { ...mission, formation: [{ vehicle: 3, along: 5, across: -2 }], segments: [{ kind: 'point' as const, position: [1, 2] as [number, number], radius: 3, speed: -1, heading: 90, time: 20, vehicle: 3 }] };
  assert.deepEqual(readMissionDocument(missionDocument([withLegacyData])), [withLegacyData]);
  assert.deepEqual(readMissionDocument(JSON.stringify({ format: 'polar-missions', version: 1, missions: [mission] })), [mission]);
});

test('duplicate, missing, fractional or unsafe CPF assignments and invalid offset geometry are rejected', () => {
  const text = missionDocument([], [fleet()]);
  for (const assignments of [
    [{ vehicleId: 'a', lane: 0 }, { vehicleId: 'b', lane: 0 }],
    [{ vehicleId: 'a', lane: 1 }],
    [{ vehicleId: 'a', lane: .5 }],
    [{ vehicleId: '../a', lane: 0 }],
    [{ vehicleId: 'a', lane: 0 }, { vehicleId: 'a', lane: 1 }],
    [{ vehicleId: 'a' }],
    Array.from({ length: 17 }, (_, lane) => ({ vehicleId: `v${lane}`, lane })),
  ]) {
    const data = JSON.parse(text); data.missions[0].assignments = assignments;
    assert.throws(() => readCpfMissionDocument(JSON.stringify(data)));
  }
  for (const spacing of [0, -1, null, '10', 100]) {
    const data = JSON.parse(text); data.missions[0].spacingM = spacing;
    assert.throws(() => readCpfMissionDocument(JSON.stringify(data)));
  }
  const data = JSON.parse(text); data.missions[0].reference.segments[0].end = [NaN, 0];
  assert.throws(() => readCpfMissionDocument(JSON.stringify(data)));
});

test('mission file readers reject wrong tool, unknown versions/types and oversized files without dropping entries', () => {
  const plan = fleet(), individual = missionDocument([plan.reference]), cpf = missionDocument([], [plan]);
  assert.throws(() => readMissionDocument(cpf), /CPF tool/);
  assert.throws(() => readCpfMissionDocument(individual), /Mission tool/);
  const other = { ...plan, reference: { ...plan.reference, id: 'other' } };
  const mixed = missionDocument([other.reference], [plan]);
  assert.equal(readMissionPlans(mixed).missions.length, 1);
  assert.equal(readMissionPlans(mixed).cpfPlans.length, 1);
  assert.throws(() => readMissionDocument(mixed));
  assert.throws(() => readCpfMissionDocument(mixed));
  assert.throws(() => missionDocument([], [plan, plan]), /duplicate IDs/);
  assert.throws(() => readMissionPlans(JSON.stringify({ format: 'polar-missions', version: 3, missions: [] })));
  assert.throws(() => readMissionPlans(JSON.stringify({ format: 'polar-missions', version: 2, missions: [{ type: 'unknown' }] })));
  assert.throws(() => readMissionPlans(' '.repeat(2_000_001)), /2 MB/);
});
