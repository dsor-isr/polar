import type { SimulationStatsSample } from '../ros/simulationStats';

export function SimulationStatsReadout({ sample, now }: { sample: SimulationStatsSample; now: number }) {
  const fresh = now - sample.receivedAtMs <= 5000;
  return <div className="simulation-stats" role="group" aria-label="Simulation performance">
    <span className="simulation-stats-label">SIM</span>
    <dl>
      <div title="Real-time factor: simulated seconds per wall-clock second"><dt>RTF</dt><dd>{fresh ? `${sample.stats.realTimeFactor.toFixed(2)}×` : '—'}</dd></div>
      <div title="Physics steps per wall-clock second"><dt className="sr-only">Physics</dt><dd>{fresh ? `${sample.stats.physicsHz.toFixed(1)} Hz` : '—'}</dd></div>
      <div title="Camera rendering frames per wall-clock second"><dt className="sr-only">Camera rendering</dt><dd>{fresh ? `${sample.stats.renderFps.toFixed(1)} FPS` : '—'}</dd></div>
    </dl>
  </div>;
}
