import { useEffect, useState } from 'react';

export function PlannerNumberField({ label, value, disabled, min, max, step = 'any', onChange }: { label: string; value: number; disabled: boolean; min?: number; max?: number; step?: string; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(Number(value.toFixed(3)))), [value]);
  return <label>{label}<input type="number" value={draft} disabled={disabled} min={min} max={max} step={step} onChange={event => setDraft(event.target.value)} onBlur={() => {
    const next = Number(draft);
    if (draft.trim() && Number.isFinite(next) && (min === undefined || next >= min) && (max === undefined || next <= max) && (step !== '1' || Number.isInteger(next))) onChange(next);
    setDraft(String(Number(value.toFixed(3))));
  }} onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); }} /></label>;
}

