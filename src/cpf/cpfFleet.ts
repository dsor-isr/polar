import { isRecord } from '../../shared/telemetry';
import { isCpfFleetName } from '../../shared/cpf';

export const CPF_FLEET_TYPE = 'farol2_cpf/msg/CpfFleet';
// A vehicle's CPF fleet, from its latched /<vehicle>/cpf/fleet topic. An empty
// name means no fleet. Members are in topology order: a member's CPF index is
// its place in this list, never its vehicle ID.
export type CpfFleetState = { name: string; members: string[]; topology: number[] };
export type CpfFleetTopic = { id: string; topic: string };
type FleetVehicle = { id: string; cpfFleet?: CpfFleetState | null };

export function cpfFleetTopics(values: unknown, ids: ReadonlySet<string>): CpfFleetTopic[] {
  if (!isRecord(values) || !Array.isArray(values.topics) || !Array.isArray(values.types)
    || values.topics.length !== values.types.length) return [];
  const result: CpfFleetTopic[] = [];
  for (let index = 0; index < values.topics.length; index++) {
    const topic: unknown = values.topics[index];
    const type: unknown = values.types[index];
    if (typeof topic !== 'string' || (type !== CPF_FLEET_TYPE && type !== 'farol2_cpf/CpfFleet')) continue;
    const match = /^\/([^/]+)\/cpf\/fleet$/.exec(topic);
    if (match && ids.has(match[1]) && !result.some((entry) => entry.topic === topic)) result.push({ id: match[1], topic });
  }
  return result;
}

export function parseCpfFleet(value: unknown): CpfFleetState | null {
  if (!isRecord(value) || typeof value.fleet !== 'string' || !Array.isArray(value.members) || !Array.isArray(value.adjacency_matrix)) return null;
  const members = value.members, topology = value.adjacency_matrix;
  if (!members.every((member): member is string => typeof member === 'string' && /^[\w-]+$/.test(member))) return null;
  if (!topology.every((entry): entry is number => entry === 0 || entry === 1)) return null;
  if (value.fleet === '') return members.length || topology.length ? null : { name: '', members: [], topology: [] };
  if (!isCpfFleetName(value.fleet) || members.length < 2 || new Set(members).size !== members.length || topology.length !== members.length ** 2) return null;
  return { name: value.fleet, members, topology };
}

// The name to offer for a fleet of `selected`: the fleet most of them are
// already in, so adding or removing a member keeps its name; otherwise the
// first fleetN that no vehicle uses.
export function suggestFleetName(selected: readonly string[], vehicles: readonly FleetVehicle[]): string {
  const counts = new Map<string, number>();
  for (const id of selected) {
    const name = vehicles.find((vehicle) => vehicle.id === id)?.cpfFleet?.name;
    if (name) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  let best = '', bestCount = 0;
  for (const [name, count] of counts) if (count > bestCount) { best = name; bestCount = count; }
  if (best) return best;
  const used = new Set(vehicles.map((vehicle) => vehicle.cpfFleet?.name));
  let number = 1;
  while (used.has(`fleet${number}`)) number++;
  return `fleet${number}`;
}

// Vehicles outside the new fleet that are in a fleet of that name, or that
// list one of its members: they leave, so no vehicle keeps a stale membership.
export function vehiclesToLeave(name: string, members: readonly string[], vehicles: readonly FleetVehicle[]): string[] {
  return vehicles.filter((vehicle) => {
    const fleet = vehicle.cpfFleet;
    return !members.includes(vehicle.id) && !!fleet?.name && (fleet.name === name || fleet.members.some((member) => members.includes(member)));
  }).map((vehicle) => vehicle.id);
}

export function fullyConnected(count: number): number[] {
  return Array.from({ length: count * count }, (_, index) => Number(Math.floor(index / count) !== index % count));
}

// The same links between the same vehicles, listed in another order; null when
// the vehicles differ.
export function reorderTopology(members: readonly string[], topology: readonly number[], order: readonly string[]): number[] | null {
  const n = order.length;
  if (members.length !== n || topology.length !== n * n || !order.every((id) => members.includes(id))) return null;
  return Array.from({ length: n * n }, (_, index) => topology[members.indexOf(order[Math.floor(index / n)]) * n + members.indexOf(order[index % n])]);
}

// The topology to start editing for `members`: theirs when they already form
// this fleet, otherwise every member uses every other.
export function currentTopology(name: string, members: readonly string[], vehicles: readonly FleetVehicle[]): number[] {
  const fleet = vehicles.find((vehicle) => vehicle.id === members[0])?.cpfFleet;
  return (fleet?.name === name ? reorderTopology(fleet.members, fleet.topology, members) : null) ?? fullyConnected(members.length);
}
