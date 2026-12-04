import { LogbookWindow } from './LogbookWindow';
import type { DetachedLogbookState } from './detachedLogbook';

export function LogbookPage({ initial }: { initial: DetachedLogbookState | null }) {
  return <main className="logbook-page"><LogbookWindow open standalone initial={initial} onClose={() => {}} /></main>;
}
