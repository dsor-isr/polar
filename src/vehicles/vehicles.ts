import type { NavigationState } from './navigation';
import type { Trail } from '../trails/trails';
import type { InnerLoopReferences, InnerLoopStatus } from './innerLoopReferences';
import type { VerticalStatusSample } from './vehicleVertical';
import type { CpfFleetState } from '../cpf/cpfFleet';
import type { PauseStatus } from './vehiclePause';

export type Vehicle = {
  id: string;
  name: string;
  color: string;
  navigation: NavigationState | null;
  lastReceivedAtMs: number | null;
  isDiscovered: boolean;
  trail: Trail;
  references: InnerLoopReferences;
  innerLoopStatus: InnerLoopStatus | null;
  verticalStatus: VerticalStatusSample | null;
  // Latched from /<id>/cpf/fleet; null until received or when unavailable.
  cpfFleet: CpfFleetState | null;
  // Null when the vehicle has no pause, as in simulation.
  pauseStatus: PauseStatus | null;
};

export function vehicleStatus(vehicle: Vehicle, connected: boolean, now: number): string {
  if (!connected || !vehicle.isDiscovered) return 'Unavailable';
  if (vehicle.lastReceivedAtMs === null) return 'Waiting';
  return now - vehicle.lastReceivedAtMs > 5000 ? 'Stale' : 'Live';
}

export function vehicleColor(id: string): string {
  const colors = ['#a5e2c6', '#8dc7ff', '#f1c979', '#d6adff', '#ffaaa5'];
  let hash = 0;
  for (const character of id) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return colors[hash % colors.length];
}
