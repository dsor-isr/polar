import type { PlotSample } from '../../shared/telemetry';

export type PlotHistory = { samples: PlotSample[] };
export type PlotDefinition = {
  title: string; unit: string; angular: boolean;
  // A null second label is a single trace, such as a path parameter.
  labels?: readonly [string, string | null];
};
