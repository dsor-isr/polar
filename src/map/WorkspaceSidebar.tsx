import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

type Props = { open: boolean; onClose: () => void; onOpenSettings: () => void; children: ReactNode };

export function WorkspaceSidebar({ open, onClose, onOpenSettings, children }: Props) {
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (open) closeRef.current?.focus({ preventScroll: true }); }, [open]);
  return <aside id="workspace-sidebar" className={`vehicle-panel${open ? ' is-open' : ''}`} aria-label="Workspace sidebar" aria-hidden={!open} inert={!open}>
    <div className="sidebar-content">{children}</div>
    <div className="sidebar-footer">
      <button type="button" className="sidebar-settings panel-toggle" onClick={onOpenSettings}><span aria-hidden="true">⚙</span> Settings</button>
      <button ref={closeRef} type="button" className="sidebar-collapse panel-toggle" aria-label="Close sidebar" title="Close sidebar" aria-expanded={open} aria-controls="workspace-sidebar" onClick={onClose}><span aria-hidden="true">«</span></button>
    </div>
  </aside>;
}
