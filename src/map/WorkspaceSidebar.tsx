import type { ReactNode } from 'react';

type Props = { open: boolean; onOpenSettings: () => void; children: ReactNode };

export function WorkspaceSidebar({ open, onOpenSettings, children }: Props) {
  return <aside id="workspace-sidebar" className={`vehicle-panel${open ? ' is-open' : ''}`} aria-label="Workspace sidebar" aria-hidden={!open} inert={!open}>
    <div className="sidebar-content">{children}</div>
    <button type="button" className="sidebar-settings panel-toggle" onClick={onOpenSettings}><span aria-hidden="true">⚙</span> Settings</button>
  </aside>;
}
