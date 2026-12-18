import type { CpfPlan } from '../cpf/cpfPlan';
import type { PathPlanner } from '../missions/usePathPlanner';
import { missionStats } from '../missions/missions';
import type { Vehicle } from '../vehicles/vehicles';
import { vehicleColor } from '../vehicles/vehicles';

type Props = { plan: CpfPlan; planner: PathPlanner; vehicles: Vehicle[]; liveCount: number };

export function SurveyLaunch({ plan, planner, vehicles, liveCount }: Props) {
  const { selected, busy, cooperative, generated, uploaded, signature, outcomes, matrix, setMatrix, configs, fleet } = planner;
  const n = Math.sqrt(matrix.length);
  return <section className="survey-launch" aria-label="Survey launch review">
    <div className="survey-section-heading"><h3>Review the survey</h3><span>{cooperative ? 'Cooperative fleet' : 'Single vehicle'}</span></div>
    <div className="survey-checks">
      <div data-ready={!fleet.error}><span>{fleet.error ? '!' : '✓'}</span><div><strong>Survey paths</strong><small>{fleet.error ? 'Resolve the design warning below' : `${generated.length} ${generated.length === 1 ? 'path' : 'paths'} · ${plan.reference.segments.length} sections each`}</small></div></div>
      <div data-ready={liveCount === selected.length && selected.length > 0}><span>{liveCount === selected.length && selected.length ? '✓' : '○'}</span><div><strong>Vehicle navigation</strong><small>{liveCount} of {selected.length} fresh, in the survey’s UTM frame</small></div></div>
      <div data-ready={planner.allUploaded}><span>{planner.allUploaded ? '✓' : '○'}</span><div><strong>Uploaded paths</strong><small>{planner.uploadCount} of {selected.length} acknowledged for this design</small></div></div>
    </div>
    <div className="survey-launch-paths" aria-label="Assigned survey paths">
      {selected.map(id => {
        const vehicle = vehicles.find(member => member.id === id);
        const mission = generated.find(path => path.vehicleId === id);
        const stats = mission && missionStats(mission);
        const outcome = outcomes[id];
        const current = uploaded[id]?.signature === signature;
        return <div key={id}><i style={{ background: vehicle?.color ?? vehicleColor(id) }} /><div><strong>{vehicle?.name ?? id}</strong><small>{stats ? `${stats.length.toFixed(0)} m · ${(stats.seconds / 60).toFixed(1)} min` : 'Path unavailable'}</small></div><span className={outcome?.failed ? 'is-error' : current ? 'is-ready' : ''} title={outcome?.detail}>{outcome?.failed ? 'Action failed' : current ? outcome?.text ?? 'Uploaded' : uploaded[id] ? 'Upload changes' : 'Needs upload'}</span></div>;
      })}
    </div>
    <div className="survey-sequence"><span>START SEQUENCE</span><p>{cooperative ? 'PF on every vehicle → CPF on every vehicle' : 'PF on the selected vehicle'}</p><small>{cooperative ? 'CPF starts after every vehicle acknowledges PF start.' : 'The path is uploaded first. Start is a separate action.'}</small></div>
    <p className="survey-help">Upload replaces the vehicle’s path and requires Idle or Waypoint mode.</p>
    {cooperative && <details className="cpf-advanced survey-advanced"><summary>Topology & individual controls</summary>
      <button type="button" disabled={busy} onClick={() => { void planner.refreshConfiguration(); }}>Read fleet configuration</button>
      {!!matrix.length && <><div className="cpf-matrix">{Array.from({ length: n }, (_, row) => <div key={row}><span>ID {row}</span>{Array.from({ length: n }, (_, column) => <label key={column}><input type="checkbox" aria-label={`ID ${row} uses ID ${column}`} disabled={busy || row === column} checked={matrix[row * n + column] === 1} onChange={event => setMatrix(values => values.map((value, index) => index === row * n + column ? Number(event.target.checked) : value))} />{column}</label>)}</div>)}</div><p>Rows receive from columns. Vehicle IDs stay unchanged when you reorder lanes.</p><button type="button" disabled={busy} onClick={() => { void planner.run('topology'); }}>Apply topology to fleet</button>{selected.map(id => configs[id] && <p key={id}>{id}: CPF ID {configs[id].id}</p>)}</>}
      <div className="cpf-actions"><button type="button" disabled={busy} onClick={() => { void planner.run('start-pf'); }}>Start PF only</button><button type="button" disabled={busy} onClick={() => { void planner.run('start-cpf'); }}>Start CPF only</button><button type="button" disabled={busy} onClick={() => { void planner.run('stop-cpf'); }}>Stop CPF only</button></div>
      <p>Per-vehicle controls are in the ⋯ menu in Vehicles.</p>
    </details>}
  </section>;
}
