export type EntryVersion = { revision: number; author: string; text: string; savedAt: string; deleted: boolean };
export type LogEntry = { id: string; createdAt: string; updatedAt: string; revision: number; author: string; editedBy: string; text: string; deleted: boolean; history: EntryVersion[] };
export type Logbook = { schemaVersion: 1; id: string; title: string; location: string; createdAt: string; updatedAt: string; revision: number; entries: LogEntry[] };
export type LogbookSummary = Omit<Logbook, 'schemaVersion' | 'entries'> & { entryCount: number };
export const MAX_ENTRY_TEXT = 6000;
export const MAX_ENTRIES = 10000;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
export function isId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
function date(value: unknown): value is string { return typeof value === 'string' && Number.isFinite(Date.parse(value)); }
function revision(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function text(value: unknown, limit: number, required = false): value is string { return typeof value === 'string' && value.length <= limit && (!required || Boolean(value.trim())); }
function entryVersion(value: unknown): value is EntryVersion {
  return isRecord(value) && revision(value.revision) && text(value.author, 80, true) && text(value.text, MAX_ENTRY_TEXT, true) && date(value.savedAt) && typeof value.deleted === 'boolean';
}
function entry(value: unknown): value is LogEntry {
  return isRecord(value) && isId(value.id) && date(value.createdAt) && date(value.updatedAt) && revision(value.revision)
    && text(value.author, 80, true) && text(value.editedBy, 80, true) && text(value.text, MAX_ENTRY_TEXT, true) && typeof value.deleted === 'boolean'
    && Array.isArray(value.history) && value.history.every(entryVersion);
}
export function isSummary(value: unknown): value is LogbookSummary {
  return isRecord(value) && isId(value.id) && text(value.title, 200, true) && text(value.location, 200) && date(value.createdAt) && date(value.updatedAt)
    && revision(value.revision) && typeof value.entryCount === 'number' && Number.isSafeInteger(value.entryCount) && value.entryCount >= 0 && value.entryCount <= MAX_ENTRIES;
}
export function isLogbook(value: unknown): value is Logbook {
  return isRecord(value) && value.schemaVersion === 1 && isId(value.id) && text(value.title, 200, true) && text(value.location, 200)
    && date(value.createdAt) && date(value.updatedAt) && revision(value.revision) && Array.isArray(value.entries)
    && value.entries.length <= MAX_ENTRIES && value.entries.every(entry) && new Set(value.entries.map((item) => item.id)).size === value.entries.length;
}
export function summarize(book: Logbook): LogbookSummary {
  const { schemaVersion: _schema, entries, ...metadata } = book;
  return { ...metadata, entryCount: entries.filter((item) => !item.deleted).length };
}
export function exportLogbook(book: Logbook): string {
  const lines = [book.title, `Created: ${book.createdAt}`, ...(book.location ? [`Location: ${book.location}`] : []), ''];
  for (const item of book.entries) {
    if (item.deleted) continue;
    lines.push(`[${item.createdAt}] ${item.author}`, item.text, ...(item.revision > 1 ? [`Edited: ${item.updatedAt} by ${item.editedBy}`] : []), '');
  }
  return lines.join('\n');
}
