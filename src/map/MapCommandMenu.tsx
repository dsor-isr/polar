import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type Map from 'ol/Map.js';

type Props = {
  map: Map;
  x: number;
  y: number;
  vehicleName: string;
  disabledReason: string | null;
  onGoHere: () => void;
  onClose: () => void;
};

export function MapCommandMenu({ map, x, y, vehicleName, disabledReason, onGoHere, onClose }: Props) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const [width, height] = map.getSize() ?? [0, 0];
    setPosition({ left: Math.max(4, Math.min(x, width - menu.offsetWidth - 4)), top: Math.max(4, Math.min(y, height - menu.offsetHeight - 4)) });
  }, [map, x, y, disabledReason]);
  useEffect(() => {
    const menu = menuRef.current;
    (menu?.querySelector<HTMLButtonElement>('button:not(:disabled)') ?? menu)?.focus();
    const dismissOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !menuRef.current?.contains(event.target)) onClose();
    };
    const dismissEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); map.getTargetElement()?.focus(); }
    };
    document.addEventListener('pointerdown', dismissOutside, true);
    document.addEventListener('keydown', dismissEscape);
    map.on('movestart', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside, true);
      document.removeEventListener('keydown', dismissEscape);
      map.un('movestart', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [map, onClose, x, y]);
  return (
    <div ref={menuRef} className="map-command-menu" role="menu" aria-label={`Commands for ${vehicleName}`} tabIndex={-1}
      style={position}
      onPointerDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.preventDefault()}>
      <span className="command-vehicle">{vehicleName}</span>
      <button role="menuitem" disabled={!!disabledReason} title={disabledReason ?? undefined} onClick={onGoHere}>Go here</button>
      <button role="menuitem" disabled>Point</button>
      <button role="menuitem" disabled>Course line</button>
      {disabledReason && <span className="command-disabled-reason">{disabledReason}</span>}
    </div>
  );
}
