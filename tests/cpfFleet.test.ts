import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { cpfFleetTopics, currentTopology, fullyConnected, parseCpfFleet, reorderTopology, suggestFleetName, vehiclesToLeave } from '../src/cpf/cpfFleet';
import type { CpfFleetState } from '../src/cpf/cpfFleet';

const inFleet = (name: string, members: string[]): CpfFleetState => ({ name, members, topology: fullyConnected(members.length) });
const none: CpfFleetState = { name: '', members: [], topology: [] };

test('fleet state parsing accepts a fleet or no fleet and rejects inconsistent states', () => {
  assert.deepEqual(parseCpfFleet({ fleet: 'medusas', members: ['mred0', 'myellow1'], adjacency_matrix: [0, 1, 1, 0] }), inFleet('medusas', ['mred0', 'myellow1']));
  assert.deepEqual(parseCpfFleet({ fleet: '', members: [], adjacency_matrix: [] }), none);
  for (const value of [
    { fleet: '', members: ['mred0'], adjacency_matrix: [] }, { fleet: 'a-b', members: ['x0', 'y1'], adjacency_matrix: [0, 1, 1, 0] },
    { fleet: 'f', members: ['x0'], adjacency_matrix: [0] }, { fleet: 'f', members: ['x0', 'x0'], adjacency_matrix: [0, 1, 1, 0] },
    { fleet: 'f', members: ['x0', 'y1'], adjacency_matrix: [0, 1, 1] }, { fleet: 'f', members: ['x0', 'y1'], adjacency_matrix: [0, 2, 1, 0] }, null,
  ]) assert.equal(parseCpfFleet(value), null, JSON.stringify(value));
});

test('fleet topics are discovered only for known vehicles and the fleet message type', () => {
  const values = { topics: ['/a0/cpf/fleet', '/b1/cpf/fleet', '/a0/cpf/other', '/c2/cpf/fleet'], types: ['farol2_cpf/msg/CpfFleet', 'std_msgs/msg/String', 'farol2_cpf/msg/CpfFleet', 'farol2_cpf/msg/CpfFleet'] };
  assert.deepEqual(cpfFleetTopics(values, new Set(['a0', 'b1'])), [{ id: 'a0', topic: '/a0/cpf/fleet' }]);
});

test('the suggested name keeps the members’ current fleet, else takes the first unused fleetN', () => {
  const vehicles = [
    { id: 'a0', cpfFleet: inFleet('medusas', ['a0', 'b1', 'c2']) }, { id: 'b1', cpfFleet: inFleet('medusas', ['a0', 'b1', 'c2']) },
    { id: 'c2', cpfFleet: inFleet('medusas', ['a0', 'b1', 'c2']) }, { id: 'd3', cpfFleet: none }, { id: 'e4', cpfFleet: inFleet('fleet1', ['e4', 'f5']) },
    { id: 'f5', cpfFleet: inFleet('fleet1', ['e4', 'f5']) }, { id: 'g6', cpfFleet: null },
  ];
  assert.equal(suggestFleetName(['a0', 'b1', 'd3'], vehicles), 'medusas'); // Adding or removing keeps the name.
  assert.equal(suggestFleetName(['e4', 'a0'], vehicles), 'fleet1'); // A tie keeps the first in lane order.
  assert.equal(suggestFleetName(['d3', 'g6'], vehicles), 'fleet2');
  assert.equal(suggestFleetName([], []), 'fleet1');
});

test('vehicles left out leave a fleet of that name or one listing a new member, never an unrelated fleet', () => {
  const vehicles = [
    { id: 'a0', cpfFleet: inFleet('medusas', ['a0', 'b1', 'c2']) }, { id: 'b1', cpfFleet: inFleet('medusas', ['a0', 'b1', 'c2']) },
    { id: 'c2', cpfFleet: inFleet('medusas', ['a0', 'b1', 'c2']) }, { id: 'd3', cpfFleet: inFleet('survey', ['d3', 'e4']) },
    { id: 'e4', cpfFleet: inFleet('survey', ['d3', 'e4']) }, { id: 'f5', cpfFleet: none },
  ];
  assert.deepEqual(vehiclesToLeave('medusas', ['a0', 'b1'], vehicles), ['c2']);
  assert.deepEqual(vehiclesToLeave('pair', ['a0', 'd3'], vehicles), ['b1', 'c2', 'e4']);
  assert.deepEqual(vehiclesToLeave('survey', ['f5', 'a0'], vehicles), ['b1', 'c2', 'd3', 'e4']);
  assert.deepEqual(vehiclesToLeave('medusas', ['a0', 'b1', 'c2', 'f5'], vehicles), []);
});

test('reordering members keeps their links; the current topology applies only to the same fleet', () => {
  // a0 uses b1 only; b1 and c2 use everyone.
  const topology = [0, 1, 0, 1, 0, 1, 1, 1, 0];
  assert.deepEqual(reorderTopology(['a0', 'b1', 'c2'], topology, ['c2', 'a0', 'b1']), [0, 1, 1, 0, 0, 1, 1, 1, 0]);
  assert.equal(reorderTopology(['a0', 'b1', 'c2'], topology, ['a0', 'b1', 'd3']), null);
  const vehicles = [{ id: 'a0', cpfFleet: { name: 'medusas', members: ['a0', 'b1', 'c2'], topology } }];
  assert.deepEqual(currentTopology('medusas', ['a0', 'b1', 'c2'], vehicles), topology);
  assert.deepEqual(currentTopology('other', ['a0', 'b1', 'c2'], vehicles), fullyConnected(3));
  assert.deepEqual(currentTopology('medusas', ['a0', 'b1'], vehicles), [0, 1, 1, 0]);
});
