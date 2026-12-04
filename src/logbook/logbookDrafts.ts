import { isId, isRecord } from '../../shared/logbook';

export type EntryDraft = { id: string; text: string };
export type EditDraft = { id: string; text: string; revision: number };
export type NewBookDraft = { id: string; title: string; location: string };
export function newId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // getRandomValues also works on field-network HTTP origins without randomUUID.
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export function loadDraft(bookId: string): { entry: EntryDraft; edit: EditDraft | null } {
  const fallback = { entry: { id: newId(), text: '' }, edit: null };
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(`polar.logbook.draft:${bookId}`) || 'null');
    if (!isRecord(value) || !isRecord(value.entry) || !isId(value.entry.id) || typeof value.entry.text !== 'string') return fallback;
    const edit = isRecord(value.edit) && isId(value.edit.id) && typeof value.edit.text === 'string' && typeof value.edit.revision === 'number' && Number.isSafeInteger(value.edit.revision) && value.edit.revision > 0
      ? { id: value.edit.id, text: value.edit.text, revision: value.edit.revision } : null;
    return { entry: { id: value.entry.text ? value.entry.id : newId(), text: value.entry.text }, edit };
  } catch { return fallback; }
}
export function saveDraft(bookId: string, entry: EntryDraft, edit: EditDraft | null): boolean {
  try { sessionStorage.setItem(`polar.logbook.draft:${bookId}`, JSON.stringify({ entry, edit })); return true; } catch { return false; }
}
export function readPreference(key: string): string {
  try { return localStorage.getItem(key) || ''; } catch { return ''; }
}
export function savePreference(key: string, value: string): boolean {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
