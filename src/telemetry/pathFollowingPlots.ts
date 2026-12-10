import type { PlotDefinition } from './plotTypes';

export const pfPlots = [
  { id: 'cross', title: 'Cross-track error', unit: 'm', angular: false, labels: ['Error', 'Zero'] },
  { id: 'along', title: 'Along-track error', unit: 'm', angular: false, labels: ['Error', 'Zero'] },
  { id: 'heading', title: 'Vehicle yaw / path tangent', unit: '°', angular: true, labels: ['Vehicle yaw', 'Path tangent'] },
  { id: 'gamma', title: 'Path parameter · γ', unit: '', angular: false, labels: ['γ', null] },
] as const satisfies readonly (PlotDefinition & { id: string })[];
export type PfPlotId = typeof pfPlots[number]['id'];

