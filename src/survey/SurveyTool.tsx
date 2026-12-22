import { useEffect, useRef, useState } from 'react';
import type Map from 'ol/Map.js';
import { CpfVehicleList } from '../cpf/CpfVehicleList';
import { CpfGainsDialog } from '../cpf/CpfGainsDialog';
import { PlannerNumberField } from '../missions/PlannerNumberField';
import { FLEET_STARTED, usePathPlanner } from '../missions/usePathPlanner';
import { downloadMission } from '../missions/missionFiles';
import { missionStats } from '../missions/missions';
import type { Mission } from '../missions/missions';
import { vehicleColor } from '../vehicles/vehicles';
import type { Vehicle } from '../vehicles/vehicles';
import { mirrorSurveyHorizontally, rotateSurvey90, surveyDocument, surveyWorkspaceDocument } from './surveyPlan';
import { useSurveyWorkspace } from './useSurveyWorkspace';
import { SurveyActions, SurveyLibrary } from './SurveyLibrary';
import { SurveyPaths, surveyDisplayPaths } from './SurveyPaths';
import { SurveyDesign } from './SurveyDesign';
import { SurveyLaunch } from './SurveyLaunch';

const steps = ['Design', 'Vehicles', 'Launch'] as const;
type Step = typeof steps[number];
type Props = { map: Map; active: boolean; hidePaths: boolean; vehicles: Vehicle[]; missions: Mission[]; selectedVehicleId: string | null; canSelectPaths: boolean; onOpen: () => void; onClose: () => void };

export function SurveyTool({ map, active, hidePaths, vehicles, missions, selectedVehicleId, canSelectPaths, onOpen, onClose }: Props) {
  const [step, setStep] = useState<Step>('Design');
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => { contentRef.current?.scrollTo({ top: 0 }); }, [step, active]);
  const fileMode = useRef<'import' | 'workspace'>('import');
  const library = useSurveyWorkspace({ map, active, vehicles, selectedVehicleId });
  const planner = usePathPlanner({ map, active, vehicles, onClose, positionKey: 'polar-survey-panel-position.v1', allowSingleVehicle: true,
    invalidateUploads: hidePaths, planState: { plan: library.plan, setPlan: library.setPlan }, onImportPlans: text => library.importPlans(text, fileMode.current === 'workspace') });
  const { plan, generated, busy, selected, signature, cooperative, fleet, uploaded, allUploaded } = planner;
  useEffect(() => { planner.resetFleet(); planner.setError(null); planner.setTuning(false); }, [plan?.reference.id]);
  const transformSelected = (kind: 'rotate' | 'mirror') => {
    if (!plan || busy) return;
    try { planner.setPlan(kind === 'rotate' ? rotateSurvey90(plan) : mirrorSurveyHorizontally(plan)); planner.setError(null); }
    catch (failure) { planner.setError(failure instanceof Error ? failure.message : 'Cannot transform this survey.'); }
  };
  useEffect(() => {
    if (!active || !plan) return;
    const shortcut = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (event.key === 'Delete') {
        if (event.defaultPrevented || busy || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open], [data-moving=true], [data-cpf-reordering=true]')
          || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"], [contenteditable=""]'))) return;
        event.preventDefault(); event.stopPropagation();
        if (!event.repeat) library.remove();
        return;
      }
      if (event.defaultPrevented || (!event.ctrlKey && !event.metaKey) || event.altKey || (key !== 'r' && key !== 'm')
        || document.querySelector('dialog[open], [data-moving=true], [data-cpf-reordering=true]')) return;
      event.preventDefault(); event.stopPropagation();
      if (!event.repeat) transformSelected(key === 'r' ? 'rotate' : 'mirror');
    };
    window.addEventListener('keydown', shortcut, true);
    return () => { window.removeEventListener('keydown', shortcut, true); };
  }, [active, busy, plan]);
  const chooseSurvey = (id: string) => {
    if (busy) return;
    if (id !== plan?.reference.id || !active) { setStep('Design'); planner.setError(null); planner.setFileMessage(null); }
    library.select(id);
    if (!active) onOpen();
  };
  const saveWorkspace = () => {
    try { downloadMission('polar-surveys.json', surveyWorkspaceDocument(library.workspace.plans)); planner.setFileMessage('Saved polar-surveys.json.'); planner.setError(null); }
    catch (failure) { planner.setError(failure instanceof Error ? failure.message : 'Cannot save the survey workspace.'); }
  };
  const heading = <div className="cpf-heading survey-heading" {...planner.panelDrag.headerProps}>
    <button type="button" className="cpf-panel-drag" aria-label="Move survey planner" title="Drag to move the window, or use arrow keys" onKeyDown={planner.panelDrag.onKeyDown}>⠿</button>
    <div><span className="cpf-eyebrow">SURVEY PLANNER</span><h2 title={plan?.reference.name}>{plan?.reference.name || 'Survey mission'}</h2></div>
    <button type="button" aria-label="Close Survey tool" disabled={busy} onClick={onClose}>×</button>
  </div>;
  const surveyLibrary = <SurveyLibrary plans={library.workspace.plans} selectedId={library.workspace.selectedId} busy={busy} onSelect={chooseSurvey}
    onNew={() => { library.add(); setStep('Design'); }}
    onShowAll={() => planner.fitFleet(library.workspace.plans.flatMap(surveyDisplayPaths))} />;
  const openFile = (mode: 'import' | 'workspace') => { fileMode.current = mode; planner.fileInput.current?.click(); };
  const saveSurvey = () => {
    if (!plan) return;
    try {
      const filename = `${plan.reference.name.replace(/[^a-z0-9_-]/gi, '_') || 'survey'}.json`;
      downloadMission(filename, surveyDocument(plan)); planner.setFileMessage(`Saved ${filename}.`); planner.setError(null);
    } catch (failure) { planner.setError(failure instanceof Error ? failure.message : 'Cannot save this survey.'); }
  };
  const surveyActions = <SurveyActions busy={busy} hasSelection={!!plan} hasSurveys={library.workspace.plans.length > 0} canAdd={library.workspace.plans.length < 100} canSaveSurvey={!!plan && !fleet.error}
    onDuplicate={() => { library.duplicate(); setStep('Design'); }} onDelete={library.remove} onSave={saveWorkspace} onLoad={() => openFile('workspace')} onImport={() => openFile('import')} onSaveSurvey={saveSurvey} />;
  const fileInput = <input ref={planner.fileInput} type="file" hidden accept=".json,application/json" aria-label="Load survey file" disabled={busy} onChange={event => { const file = event.target.files?.[0]; event.target.value = ''; void planner.importFile(file); }} />;
  if (!plan) return active && <section ref={planner.panelRef} className="cpf-tool survey-tool" data-workspace-window="planner" data-moving={planner.panelDrag.moving ? 'true' : undefined} style={planner.panelDrag.style} aria-label="Survey planner">
    {heading}{surveyActions}{surveyLibrary}<div className="cpf-content survey-content">{fileInput}<p className="survey-empty">Create a survey or load a JSON file to add missions to this workspace.</p>
      {library.warning && <p className="cpf-error" role="alert">{library.warning}</p>}{planner.error && <p className="cpf-error" role="alert">{planner.error}</p>}
    </div>
  </section>;
  const { reference } = plan;
  const stats = missionStats(generated[0] ?? reference);
  const roster = [...vehicles, ...selected.filter(id => !vehicles.some(vehicle => vehicle.id === id)).map(id => ({ id, name: id, color: vehicleColor(id) }))];
  const liveCount = selected.filter(id => {
    const vehicle = vehicles.find(member => member.id === id);
    return vehicle?.isDiscovered && vehicle.navigation && vehicle.lastReceivedAtMs !== null && Date.now() - vehicle.lastReceivedAtMs <= 5000
      && vehicle.navigation.utm_position.utm_zone === reference.zone && vehicle.navigation.utm_position.northp === reference.north;
  }).length;
  const started = allUploaded && selected.every(id => cooperative ? planner.outcomes[id]?.text.startsWith(FLEET_STARTED) : planner.outcomes[id]?.text === 'PF start acknowledged');
  const status = planner.progress ?? (fleet.error ? 'Adjust the design or vehicle spacing.' : started ? 'Survey start acknowledged' : allUploaded ? 'Survey uploaded · Ready to start' : !selected.length ? 'Design a survey, then assign vehicles.' : `${planner.uploadCount} of ${selected.length} paths uploaded`);
  const readyToUpload = selected.length > 0 && liveCount === selected.length && !fleet.error;
  return <>
    {!hidePaths && <SurveyPaths map={map} plans={library.workspace.plans} plan={plan} selectedPaths={generated} vehicles={vehicles} active={active && !busy}
      selectable={canSelectPaths && !busy} onSelect={chooseSurvey} onChange={planner.edit} onError={planner.setError} />}
    {active && <section ref={planner.panelRef} className="cpf-tool survey-tool" data-workspace-window="planner" data-moving={planner.panelDrag.moving ? 'true' : undefined} style={planner.panelDrag.style} aria-label="Survey planner">
      {heading}{surveyActions}{surveyLibrary}
      <nav className="survey-steps" aria-label="Survey workflow">{steps.map((item, index) => <button key={item} type="button" aria-current={step === item ? 'step' : undefined} disabled={busy} onClick={() => setStep(item)}><span>{index + 1}</span>{item}{item === 'Vehicles' && selected.length > 0 && <small>{selected.length}</small>}</button>)}</nav>
      <div ref={contentRef} className="cpf-content survey-content">
        {step === 'Design' && <div className="survey-document"><label>Survey name<input maxLength={200} disabled={busy} value={reference.name} onChange={event => planner.edit({ ...reference, name: event.target.value })} /></label>

        </div>}
        {fileInput}
        {planner.fileMessage && <p className="survey-file-message" role="status">{planner.fileMessage}</p>}
        {step === 'Design' && <SurveyDesign map={map} plan={plan} planner={planner} vehicles={vehicles} missions={missions} onRotate={() => transformSelected('rotate')} onMirror={() => transformSelected('mirror')} />}
        {step === 'Vehicles' && <section aria-label="Survey vehicle assignments">
          <div className="survey-mode"><span className="status-dot" /><strong>{selected.length > 1 ? 'Cooperative survey' : 'Single vehicle survey'}</strong><small>{selected.length > 1 ? 'PF + CPF' : 'PF'}</small></div>
          <p className="survey-help">Choose one vehicle for a solo survey, or add vehicles to generate parallel paths automatically.</p>
          <CpfVehicleList vehicles={roster} vehicleIds={selected} spacingM={plan.spacingM} disabled={busy} uploadDisabled={!!fleet.error} configs={planner.configs} outcomes={planner.outcomes} cooperative={cooperative}
            changed={id => !!uploaded[id] && uploaded[id].signature !== signature} onSelect={planner.selectVehicle}
            onReorder={vehicleIds => { if (!busy) planner.setPlan({ ...plan, vehicleIds }); }} onAction={(action, id) => { void planner.run(action, [id], true); }} />
          {!roster.length && <p className="survey-empty">Vehicles appear here when ROS discovers them. You can design and save the survey while offline.</p>}
          {selected.length > 1 && <div className="survey-spacing"><PlannerNumberField label="Vehicle spacing (m)" value={plan.spacingM} disabled={busy} min={.1} onChange={spacingM => planner.setPlan({ ...plan, spacingM })} /><p>Order assigns lanes from right to left on the first leg. Drag the grips to swap lanes; vehicle IDs stay the same.</p></div>}
        </section>}
        {step === 'Launch' && <SurveyLaunch plan={plan} planner={planner} vehicles={vehicles} liveCount={liveCount} />}
        {fleet.error && <p className="cpf-error" role="alert">{fleet.error}</p>}
        {library.warning && <p className="cpf-error" role="alert">{library.warning}</p>}
        {planner.error && <p className="cpf-error" role="alert">{planner.error}</p>}
      </div>
      <footer className="survey-footer">
        <div className="survey-summary"><div><strong>{selected.length > 1 ? `${selected.length} vehicles` : selected.length === 1 ? '1 vehicle' : 'No vehicles assigned'}</strong><span>{stats.length.toFixed(0)} m · {(stats.seconds / 60).toFixed(1)} min {cooperative ? 'per vehicle' : ''}</span></div><button type="button" disabled={busy} onClick={() => planner.fitFleet()}>⌖ Show survey</button></div>
        <p className="survey-status" role="status">{status}</p>
        {step === 'Launch' ? <>
          <div className="survey-primary-actions"><button type="button" className="survey-upload" disabled={busy || !readyToUpload} onClick={() => { void planner.run('upload'); }}>↑ Upload survey</button><button type="button" className="survey-start" disabled={busy || !allUploaded || !!fleet.error} onClick={() => { void planner.run(cooperative ? 'start-mission' : 'start-pf'); }}>▶ Start survey</button></div>
          <div className="survey-secondary-actions"><button type="button" className="survey-stop" disabled={busy || !selected.length} onClick={() => { void planner.run(cooperative ? 'stop-mission' : 'stop-pf'); }}>■ Stop survey</button>{cooperative && <button type="button" disabled={busy || !selected.length} onClick={() => planner.setTuning(true)}>⚙ Tune CPF</button>}</div>
        </> : <button type="button" className="survey-next" disabled={busy || (step === 'Vehicles' && (!selected.length || !!fleet.error))} onClick={() => setStep(step === 'Design' ? 'Vehicles' : 'Launch')}>{step === 'Design' ? 'Assign vehicles' : 'Review & launch'} <span aria-hidden="true">→</span></button>}
      </footer>
    </section>}
    {active && planner.tuning && <CpfGainsDialog vehicleIds={selected} vehicles={vehicles} onClose={() => planner.setTuning(false)} onReadback={planner.updateConfigs} />}
  </>;
}
