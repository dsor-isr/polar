import { isId, isRecord, MAX_ENTRY_TEXT } from '../../shared/logbook';
import { newId } from './logbookDrafts';
import type { EditDraft, EntryDraft, NewBookDraft } from './logbookDrafts';

const HANDOFF_KEY = 'polar.logbook.detach';
export type DetachedLogbookState = { token: string; bookId: string; author: string; entry: EntryDraft; edit: EditDraft | null; newBook: NewBookDraft | null };

export function readDetachedLogbook(): DetachedLogbookState | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(HANDOFF_KEY) || 'null');
    sessionStorage.removeItem(HANDOFF_KEY);
    if (!isRecord(value) || !isId(value.token) || (value.bookId !== '' && !isId(value.bookId)) || typeof value.author !== 'string' || value.author.length > 80) return null;
    if (!isRecord(value.entry) || !isId(value.entry.id) || typeof value.entry.text !== 'string' || value.entry.text.length > MAX_ENTRY_TEXT) return null;
    if (value.edit !== null && (!isRecord(value.edit) || !isId(value.edit.id) || typeof value.edit.text !== 'string' || value.edit.text.length > MAX_ENTRY_TEXT
      || typeof value.edit.revision !== 'number' || !Number.isSafeInteger(value.edit.revision) || value.edit.revision <= 0)) return null;
    if (value.newBook !== null && (!isRecord(value.newBook) || !isId(value.newBook.id) || typeof value.newBook.title !== 'string' || value.newBook.title.length > 200
      || typeof value.newBook.location !== 'string' || value.newBook.location.length > 200)) return null;
    // All fields have been checked at the cross-tab boundary above.
    return value as DetachedLogbookState;
  } catch { return null; }
}

export function confirmDetachedLogbook(token: string): void {
  window.opener?.postMessage({ type: 'polar-logbook-ready', token }, window.location.origin);
  window.opener = null;
}

export function openLogbookTab(state: Omit<DetachedLogbookState, 'token'>, ready: () => void, failed: (message: string) => void): () => void {
  const token = newId();
  let tab: Window | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => { clearTimeout(timer); window.removeEventListener('message', receive); };
  const receive = (event: MessageEvent<unknown>) => {
    if (event.origin !== window.location.origin || event.source !== tab || !isRecord(event.data) || event.data.type !== 'polar-logbook-ready' || event.data.token !== token) return;
    cleanup(); ready();
  };
  try {
    // A new same-origin tab gets a copy of sessionStorage, including private drafts.
    sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ ...state, token }));
    window.addEventListener('message', receive);
    tab = window.open('/logbook', '_blank');
    if (!tab) { cleanup(); failed('The logbook tab was blocked. Allow pop-ups for Polar and try again. Your draft is still here.'); }
    else timer = setTimeout(() => { cleanup(); failed('The logbook tab did not finish opening. Your draft is still here.'); }, 10000);
  } catch {
    cleanup(); failed('Could not open the logbook tab. Your draft is still here.');
  } finally {
    try { sessionStorage.removeItem(HANDOFF_KEY); } catch { /* The source draft remains in the editor when storage is unavailable. */ }
  }
  return cleanup;
}
