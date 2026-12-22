import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { CpfAction } from '../../shared/cpf';
import { missionStatusName } from '../../shared/pathFollowing';
import type { CpfConfig } from './cpfClient';
import type { CpfFleetState } from './cpfFleet';

export type CpfOutcome = { text: string; detail: string; failed: boolean };
type Props = {
  vehicles: { id: string; name: string; color: string; cpfFleet?: CpfFleetState | null }[]; vehicleIds: string[]; spacingM: number; disabled: boolean; uploadDisabled: boolean;
  configs: Record<string, CpfConfig>; outcomes: Record<string, CpfOutcome>; changed: (id: string) => boolean;
  onSelect: (id: string, checked: boolean) => void; onReorder: (ids: string[]) => void; onAction: (action: CpfAction, id: string) => void;
  cooperative?: boolean;
};
export function CpfVehicleList({ vehicles, vehicleIds, spacingM, disabled, uploadDisabled, configs, outcomes, changed, onSelect, onReorder, onAction, cooperative = true }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const handles = useRef(new Map<string, HTMLButtonElement>());
  const focusAfterMove = useRef<string | null>(null);
  const drag = useRef<{ pointerId: number; id: string; original: string[]; order: string[]; startY: number; moved: boolean } | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const hintId = useId();
  const callbackRef = useRef(onReorder);
  callbackRef.current = onReorder;
  const name = (id: string) => vehicles.find(vehicle => vehicle.id === id)?.name ?? id;
  const reorder = (order: string[], id: string, to: number) => {
    const from = order.indexOf(id);
    if (from < 0 || to < 0 || to >= order.length || from === to) return order;
    const next = [...order]; next.splice(from, 1); next.splice(to, 0, id);
    onReorder(next); setAnnouncement(`${name(id)} moved to lane ${to + 1} of ${order.length}.`);
    return next;
  };
  const finish = (cancel: boolean) => {
    const current = drag.current;
    if (!current) return;
    drag.current = null;
    if (cancel && current.moved) { onReorder(current.original); setAnnouncement('Lane reordering cancelled.'); }
    setDraggingId(null);
    handles.current.get(current.id)?.focus();
    const list = listRef.current;
    if (list?.hasPointerCapture(current.pointerId)) list.releasePointerCapture(current.pointerId);
  };
  useEffect(() => {
    const cancel = (event?: KeyboardEvent) => {
      if (!drag.current || (event && event.key !== 'Escape')) return;
      event?.preventDefault(); event?.stopPropagation();
      const current = drag.current; drag.current = null;
      if (current.moved) callbackRef.current(current.original);
      setDraggingId(null); setAnnouncement('Lane reordering cancelled.');
      const list = listRef.current;
      if (list?.hasPointerCapture(current.pointerId)) list.releasePointerCapture(current.pointerId);
    };
    const blur = () => cancel();
    window.addEventListener('keydown', cancel, true); window.addEventListener('blur', blur);
    return () => { window.removeEventListener('keydown', cancel, true); window.removeEventListener('blur', blur); if (drag.current?.moved) callbackRef.current(drag.current.original); drag.current = null; };
  }, []);
  useLayoutEffect(() => {
    if (focusAfterMove.current) { handles.current.get(focusAfterMove.current)?.focus(); focusAfterMove.current = null; }
  }, [vehicleIds]);
  const start = (event: PointerEvent<HTMLButtonElement>, id: string) => {
    if (disabled || event.button !== 0 || drag.current) return;
    event.preventDefault(); event.stopPropagation(); event.currentTarget.focus();
    drag.current = { pointerId: event.pointerId, id, original: [...vehicleIds], order: [...vehicleIds], startY: event.clientY, moved: false };
    listRef.current?.setPointerCapture(event.pointerId);
    setDraggingId(id);
  };
  const move = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || current.pointerId !== event.pointerId || Math.abs(event.clientY - current.startY) < 4) return;
    event.preventDefault(); event.stopPropagation();
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>('[data-cpf-vehicle]');
    if (!target || !listRef.current?.contains(target)) return;
    const to = current.order.indexOf(target.dataset.cpfVehicle ?? '');
    const next = reorder(current.order, current.id, to);
    if (next !== current.order) { current.order = next; current.moved = true; }
  };
  const ordered = [...vehicleIds.map(id => vehicles.find(vehicle => vehicle.id === id)!), ...vehicles.filter(vehicle => !vehicleIds.includes(vehicle.id))];
  return <section className="cpf-members" aria-label="Fleet vehicles"><div className="cpf-section-title"><h3>Vehicles</h3><span>{vehicleIds.length} selected</span></div>
    <p id={hintId} className="cpf-reorder-hint">Drag the grips to assign lanes · ↑ ↓ on a grip to reorder</p>
    <div className="sr-only" role="status" aria-live="polite">{announcement}</div>
    <div ref={listRef} data-cpf-reordering={draggingId ? 'true' : undefined} onPointerMove={move} onPointerUp={() => finish(false)} onPointerCancel={() => finish(true)} onLostPointerCapture={() => finish(true)}>
      {ordered.map(vehicle => {
        const index = vehicleIds.indexOf(vehicle.id), outcome = outcomes[vehicle.id];
        const offset = (index - (vehicleIds.length - 1) / 2) * spacingM;
        return <div key={vehicle.id} data-cpf-vehicle={vehicle.id} className={`cpf-member${index >= 0 ? ' is-selected' : ''}${draggingId === vehicle.id ? ' is-reordering' : ''}`}>
          <div className="cpf-member-line">{index >= 0 ? <button type="button" className="cpf-reorder-grip" ref={element => { if (element) handles.current.set(vehicle.id, element); else handles.current.delete(vehicle.id); }} aria-label={`Reorder ${vehicle.name}`} aria-describedby={hintId} disabled={disabled || vehicleIds.length < 2} onPointerDown={event => start(event, vehicle.id)} onKeyDown={event => {
            if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'Home' || event.key === 'End') {
              event.preventDefault(); event.stopPropagation();
              if (disabled) return;
              const next = reorder(vehicleIds, vehicle.id, event.key === 'Home' ? 0 : event.key === 'End' ? vehicleIds.length - 1 : index + (event.key === 'ArrowUp' ? -1 : 1));
              if (next !== vehicleIds) focusAfterMove.current = vehicle.id;
            }
          }}>⠿</button> : <span className="cpf-reorder-placeholder" />}
            <label><input type="checkbox" disabled={disabled} checked={index >= 0} onChange={event => onSelect(vehicle.id, event.target.checked)} /><i style={{ background: vehicle.color }} />{vehicle.name}</label>{cooperative && vehicle.cpfFleet?.name && <span className="cpf-fleet-tag" title={`In CPF fleet ${vehicle.cpfFleet.name}`}>{vehicle.cpfFleet.name}</span>}{index >= 0 && <><span className="cpf-lane">{Math.abs(offset) < .001 ? 'Centre' : `${Math.abs(offset).toFixed(1)} m ${offset > 0 ? 'left' : 'right'}`}</span><details className="cpf-vehicle-menu"><summary aria-label={`Controls for ${vehicle.id}`}>⋯</summary><div><small>Individual controls</small>{([['upload', 'Upload path'], ['start-pf', 'Start PF'], ['start-cpf', 'Start CPF'], ['stop-cpf', 'Stop CPF'], [cooperative ? 'stop-mission' : 'stop-pf', 'Stop vehicle']] as const).filter(([action]) => cooperative || (action !== 'start-cpf' && action !== 'stop-cpf')).map(([action, label]) => <button key={action} aria-label={`${label} for ${vehicle.id}`} disabled={disabled || (action === 'upload' && uploadDisabled)} onClick={() => onAction(action, vehicle.id)}>{label}</button>)}
              <small>{cooperative ? `${vehicle.cpfFleet ? vehicle.cpfFleet.name ? `In fleet ${vehicle.cpfFleet.name}` : 'In no fleet' : 'Fleet unknown'}${configs[vehicle.id] ? ` · Last read: ${missionStatusName(configs[vehicle.id].mission)}` : ''}` : 'Single vehicle · PF controls'}</small>
              {outcome?.detail && <small>{outcome.detail}</small>}</div></details></>}</div>
          {index >= 0 && outcome && <div className={`cpf-outcome${outcome.failed ? ' is-error' : ''}`} role="status" title={outcome.detail}>{outcome.failed ? '!' : '✓'} {outcome.text}{changed(vehicle.id) && <span> · Plan changed</span>}</div>}
        </div>;
      })}
    </div>
  </section>;
}
