// Schematic traces for reviewing the layout only; no vehicle history or references.
const previews = [
  { title: 'Surge · u', unit: 'm/s', state: '0,76 20,72 40,80 60,68 80,70 100,48 120,32 140,37 160,29 180,34 200,30 220,32 240,28 260,33 280,31', reference: '0,73 88,73 88,31 280,31' },
  { title: 'Heading · ψ', unit: '°', state: '0,82 20,79 40,82 60,78 80,68 100,51 120,38 140,31 160,35 180,32 200,34 220,31 240,33 260,31 280,32', reference: '0,80 65,80 65,32 280,32' },
  { title: 'Depth', unit: 'm', state: '0,33 20,36 40,32 60,35 80,36 100,43 120,57 140,66 160,73 180,69 200,72 220,68 240,71 260,69 280,70', reference: '0,34 92,34 92,70 280,70' },
  { title: 'Roll · φ', unit: '°', state: '0,58 20,48 40,60 60,52 80,57 100,49 120,56 140,51 160,58 180,50 200,54 220,51 240,56 260,53 280,55', reference: '0,54 280,54' },
  { title: 'Pitch · θ', unit: '°', state: '0,54 20,57 40,52 60,58 80,50 100,39 120,33 140,39 160,35 180,38 200,36 220,39 240,35 260,38 280,36', reference: '0,54 85,54 85,37 280,37' },
  { title: 'Yaw rate · r', unit: '°/s', state: '0,75 20,73 40,76 60,71 80,58 100,35 120,27 140,38 160,56 180,68 200,77 220,74 240,76 260,74 280,75', reference: '0,75 72,75 72,33 145,33 145,75 280,75' },
];

export function TelemetryChartPreview() {
  return <section className="telemetry-charts" aria-label="Inner-loop chart design preview">
    <div className="telemetry-charts-heading"><div><h3>Inner loops</h3><p>Example traces · not live vehicle data</p></div><span className="telemetry-time-range">Last 60 s</span></div>
    <div className="telemetry-chart-legend"><span><i />State</span><span className="telemetry-reference"><i />Reference</span></div>
    <div className="telemetry-chart-grid">{previews.map(({ title, unit, state, reference }) => <section className="telemetry-chart" key={title} aria-label={`${title} chart preview`}>
      <div className="telemetry-chart-title"><h4>{title}</h4><span>{unit}</span></div>
      <svg viewBox="0 0 300 138" role="img" aria-label={`Illustrative ${title} state and reference over 60 seconds`}>
        <g transform="translate(10 4)">
          <path className="telemetry-chart-gridlines" d="M0 18H280M0 54H280M0 90H280M0 0V104M70 0V104M140 0V104M210 0V104M280 0V104" />
          <polyline className="telemetry-chart-reference" points={reference} />
          <polyline className="telemetry-chart-state" points={state} />
        </g>
        <g className="telemetry-chart-ticks"><text x="10" y="130">−60 s</text><text x="150" y="130" textAnchor="middle">−30 s</text><text x="290" y="130" textAnchor="end">Now</text></g>
      </svg>
    </section>)}</div>
  </section>;
}
