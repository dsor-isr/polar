import { useEffect } from 'react';

type ReferenceInputProps = {
  title: string; unit: string; min: number; max: number; presets: readonly number[]; disabled: boolean; text: string; onText: (text: string) => void;
};

export function ReferenceInput({ title, unit, min, max, presets, disabled, text, onText }: ReferenceInputProps) {
  return <fieldset disabled={disabled} aria-label={`${title} reference`}>
    <label>{title} ({unit})<input type="number" step="any" min={min} max={max} value={text} onChange={(event) => onText(event.target.value)} /></label>
    {presets.map((value) => <button key={value} type="button" aria-pressed={text === String(value)} onClick={() => onText(String(value))}>{value > 0 ? `+${value}` : value}</button>)}
  </fieldset>;
}

type HoldButtonProps = { label: string; disabled: boolean; holding: boolean; onHold: () => void; onRelease: () => void };

// Commands are only sent while the button is held, so letting go always stops the actuators.
export function HoldButton({ label, disabled, holding, onHold, onRelease }: HoldButtonProps) {
  useEffect(() => {
    // Another window can take the focus without the button ever seeing the release.
    window.addEventListener('blur', onRelease);
    return () => window.removeEventListener('blur', onRelease);
  }, [onRelease]);

  return <button type="button" className={`pre-check-hold${holding ? ' is-holding' : ''}`} disabled={disabled} onContextMenu={(event) => event.preventDefault()}
    onPointerDown={(event) => { if (event.button !== 0) return; event.currentTarget.setPointerCapture(event.pointerId); onHold(); }}
    onPointerUp={onRelease} onPointerCancel={onRelease} onLostPointerCapture={onRelease} onBlur={onRelease}
    onKeyDown={(event) => { if (event.key !== ' ' && event.key !== 'Enter') return; event.preventDefault(); if (!event.repeat) onHold(); }}
    onKeyUp={(event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); onRelease(); } }}>
    {holding ? 'Sending. Let go to stop' : label}</button>;
}
