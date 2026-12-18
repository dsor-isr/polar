import type { CpfPlan } from '../cpf/cpfPlan';

type Props = {
  plans: CpfPlan[]; selectedId: string | null; busy: boolean;
  onSelect: (id: string) => void; onNew: () => void; onShowAll: () => void;
};

export function SurveyLibrary({ plans, selectedId, busy, onSelect, onNew, onShowAll }: Props) {
  return <section className="survey-library" aria-label="Surveys in workspace">
    <div className="survey-library-heading"><span>WORKSPACE <small>{plans.length} {plans.length === 1 ? 'survey' : 'surveys'}</small></span><button type="button" disabled={busy || !plans.length} onClick={onShowAll}>Show all</button></div>
    <div className="survey-library-controls"><label className="sr-only" htmlFor="workspace-survey">Selected survey</label><select id="workspace-survey" value={selectedId ?? ''} disabled={busy || !plans.length} onChange={event => onSelect(event.target.value)}>
      {!plans.length && <option value="">No surveys</option>}{plans.map(plan => <option key={plan.reference.id} value={plan.reference.id}>{plan.reference.name || 'Untitled survey'}</option>)}
    </select><button type="button" disabled={busy || plans.length >= 100} onClick={onNew}>+ New</button>

    </div>
  </section>;
}


type ActionsProps = {
  busy: boolean; hasSelection: boolean; hasSurveys: boolean; canAdd: boolean; canSaveSurvey: boolean;
  onDuplicate: () => void; onDelete: () => void; onSave: () => void; onLoad: () => void; onImport: () => void; onSaveSurvey: () => void;
};
export function SurveyActions({ busy, hasSelection, hasSurveys, canAdd, canSaveSurvey, onDuplicate, onDelete, onSave, onLoad, onImport, onSaveSurvey }: ActionsProps) {
  const actions = [
    { label: 'Save workspace', path: 'M4 3h13l4 4v14H3V3h1ZM7 3v6h10V3M7 21v-8h10v8', onClick: onSave, disabled: !hasSurveys },
    { label: 'Load workspace', path: 'M3 8V4h7l2 3h9v13H3V8ZM12 10v7m-3-3 3 3 3-3', onClick: onLoad, disabled: false },
    { label: 'Import survey', path: 'M14 3h6v18H5V9M3 5h10M9 1l4 4-4 4', onClick: onImport, disabled: !canAdd },
    { label: 'Save survey', path: 'M14 3h6v18H5V9M3 5h10M7 1 3 5l4 4', onClick: onSaveSurvey, disabled: !canSaveSurvey },
    { label: 'Duplicate survey', path: 'M8 8h13v13H8ZM3 16V3h13', onClick: onDuplicate, disabled: !hasSelection || !canAdd },
    { label: 'Delete survey', path: 'M3 6h18M8 6V3h8v3M5 6l1 15h12l1-15M10 10v7m4-7v7', onClick: onDelete, disabled: !hasSelection },
  ];
  return <div className="survey-action-toolbar" role="group" aria-label="Survey actions">{actions.map(action => <button key={action.label} type="button" className={action.label === 'Delete survey' ? 'survey-delete' : undefined} disabled={busy || action.disabled} onClick={action.onClick} title={action.label === 'Load workspace' ? 'Replace the workspace with surveys from a JSON file' : action.label === 'Import survey' ? 'Add surveys from a JSON file to this workspace' : action.label}>
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true"><path d={action.path} /></svg><span>{action.label}</span>
  </button>)}</div>;
}
