import { mkdir, open, readFile, readdir, rename, stat, unlink } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isId, isLogbook, isRecord, MAX_ENTRIES, MAX_ENTRY_TEXT, summarize } from '../shared/logbook.js';
import type { Logbook } from '../shared/logbook.js';
import { LEGACY_LOGBOOK_LOCK } from '../shared/legacyNames.js';

export class LogbookError extends Error {
  constructor(public status: number, message: string) { super(message); }
}
function field(value: unknown, name: string, maximum: number, required = true): string {
  if (typeof value !== 'string' || value.length > maximum || required && !value.trim()) throw new LogbookError(400, `${name} must be ${required ? 'non-empty and ' : ''}at most ${maximum} characters.`);
  return value.trim();
}

export function createLogbookStore(directory: string) {
  const folder = resolve(directory);
  const books = new Map<string, Logbook>();
  let initialized: Promise<void> | undefined;
  let queue = Promise.resolve();
  let ownsLock = false;
  let closed = false;
  const lockPath = join(folder, '.polar-logbook.lock');
  const initialize = async () => {
    if (closed) throw new LogbookError(503, 'Logbook storage is closing.');
    initialized ??= (async () => {
      await mkdir(folder, { recursive: true });
      try {
        const previousPath = join(folder, LEGACY_LOGBOOK_LOCK);
        const previous: unknown = JSON.parse(await readFile(previousPath, 'utf8'));
        let stale = false;
        if (isRecord(previous) && previous.host === hostname() && typeof previous.pid === 'number' && Number.isSafeInteger(previous.pid) && previous.pid > 0) {
          try { process.kill(previous.pid, 0); } catch (probe) { stale = isRecord(probe) && probe.code === 'ESRCH'; }
        }
        if (!stale) throw new LogbookError(503, 'A previous version is still using this logbook folder. Stop that server before starting Polar.');
        await unlink(previousPath);
      } catch (error) { if (!isRecord(error) || error.code !== 'ENOENT') throw error; }
      try {
        const lock = await open(lockPath, 'wx', 0o600);
        ownsLock = true;
        try { await lock.writeFile(JSON.stringify({ pid: process.pid, host: hostname() })); } finally { await lock.close(); }
      } catch (error) {
        if (!isRecord(error) || error.code !== 'EEXIST') throw error;
        const owner: unknown = JSON.parse(await readFile(lockPath, 'utf8'));
        let stale = false;
        if (isRecord(owner) && owner.host === hostname() && typeof owner.pid === 'number' && Number.isSafeInteger(owner.pid) && owner.pid > 0) {
          try { process.kill(owner.pid, 0); } catch (probe) { stale = isRecord(probe) && probe.code === 'ESRCH'; }
        }
        if (!stale) throw new LogbookError(503, 'This logbook folder is already used by another Polar server. Connect to that server to share its logbooks.');
        await unlink(lockPath);
        const lock = await open(lockPath, 'wx', 0o600);
        ownsLock = true;
        try { await lock.writeFile(JSON.stringify({ pid: process.pid, host: hostname() })); } finally { await lock.close(); }
      }
      const filenames = (await readdir(folder)).filter((filename) => filename.endsWith('.json') && isId(filename.slice(0, -5)));
      if (filenames.length > 200) throw new LogbookError(503, 'This folder contains too many logbooks. Use a folder with at most 200 trials.');
      for (const filename of filenames) {
        const metadata = await stat(join(folder, filename));
        if (!metadata.isFile() || metadata.size > 10_000_000) throw new LogbookError(503, `Saved logbook ${filename} is not a valid-size file. It has been left untouched.`);
        let value: unknown;
        try { value = JSON.parse(await readFile(join(folder, filename), 'utf8')); }
        catch { throw new LogbookError(503, `Saved logbook ${filename} could not be read. The file has been left untouched.`); }
        if (!isLogbook(value) || `${value.id}.json` !== filename) throw new LogbookError(503, `Saved logbook ${filename} is invalid. The file has been left untouched.`);
        books.set(value.id, value);
      }
    })();
    try { await initialized; }
    catch (error) { if (!ownsLock) initialized = undefined; throw error; }
  };
  const get = (id: string): Logbook => {
    const book = books.get(id);
    if (!book) throw new LogbookError(404, 'Logbook not found.');
    return book;
  };
  const persist = async (book: Logbook) => {
    const data = JSON.stringify(book, null, 2) + '\n';
    if (Buffer.byteLength(data) > 10_000_000) throw new LogbookError(413, 'This logbook is full. Create another field-trial logbook.');
    const temporary = join(folder, `.${book.id}.${randomUUID()}.tmp`);
    try {
      const file = await open(temporary, 'wx', 0o600);
      try { await file.writeFile(data); await file.sync(); } finally { await file.close(); }
      await rename(temporary, join(folder, `${book.id}.json`));
      books.set(book.id, book);
      // Acknowledge only after the replacement and directory entry are durable.
      const parent = await open(folder, 'r');
      try { await parent.sync(); } finally { await parent.close(); }
    } finally { await unlink(temporary).catch((error: unknown) => { if (!isRecord(error) || error.code !== 'ENOENT') throw error; }); }
  };
  const write = <T>(operation: () => Promise<T>): Promise<T> => {
    const result = queue.then(async () => { await initialize(); return operation(); });
    queue = result.then(() => {}, () => {});
    return result;
  };
  return {
    async list() { await initialize(); return [...books.values()].map(summarize).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id)); },
    async read(id: string) { await initialize(); return get(id); },
    create(input: Record<string, unknown>) {
      return write(async () => {
        if (!isId(input.id)) throw new LogbookError(400, 'Invalid logbook ID.');
        const title = field(input.title, 'Title', 200), location = field(input.location, 'Location', 200, false);
        const existing = books.get(input.id);
        if (existing) {
          if (existing.title !== title || existing.location !== location) throw new LogbookError(409, 'This logbook was already created with different details. Refresh the list.');
          await persist(existing);
          return existing;
        }
        if (books.size >= 200) throw new LogbookError(413, 'The logbook folder already contains 200 logbooks. Choose a different folder for a new campaign.');
        const now = new Date().toISOString();
        const book: Logbook = { schemaVersion: 1, id: input.id, title, location, createdAt: now, updatedAt: now, revision: 1, entries: [] };
        await persist(book); return book;
      });
    },
    change(bookId: string, action: 'add' | 'edit' | 'delete', input: Record<string, unknown>, entryId?: string) {
      return write(async () => {
        const book = get(bookId);
        const author = field(input.author, 'Your name', 80);
        const message = action === 'delete' ? '' : field(input.text, 'Entry', MAX_ENTRY_TEXT);
        const id = action === 'add' ? input.id : entryId;
        if (!isId(id)) throw new LogbookError(400, 'Invalid entry ID.');
        const existing = book.entries.find((item) => item.id === id);
        if (action === 'add' && existing) {
          if (existing.author !== author || existing.text !== message || existing.deleted) throw new LogbookError(409, 'This entry was already saved with different content. Refresh and inspect it before adding another.');
          await persist(book);
          return book; // A lost response can be retried without duplicating a comment.
        }
        if (action !== 'add' && !existing) throw new LogbookError(404, 'Entry not found.');
        if (existing && (existing.deleted || input.revision !== existing.revision)) throw new LogbookError(409, 'Someone else changed or deleted this entry. Your draft is preserved; load the latest version before saving.');
        if (action === 'add' && book.entries.length >= MAX_ENTRIES) throw new LogbookError(413, 'This logbook has reached its entry limit. Create a new logbook.');
        const now = new Date().toISOString();
        const updated = existing ? { ...existing, text: action === 'delete' ? existing.text : message, deleted: action === 'delete', editedBy: author, updatedAt: now, revision: existing.revision + 1,
          history: [...existing.history, { revision: existing.revision, author: existing.editedBy, text: existing.text, savedAt: existing.updatedAt, deleted: existing.deleted }] }
          : { id, author, editedBy: author, text: message, deleted: false, createdAt: now, updatedAt: now, revision: 1, history: [] };
        const next: Logbook = { ...book, updatedAt: now, revision: book.revision + 1, entries: existing ? book.entries.map((item) => item.id === id ? updated : item) : [...book.entries, updated] };
        await persist(next); return next;
      });
    },
    async close() {
      await queue;
      closed = true;
      await initialized?.catch(() => {});
      if (ownsLock) { await unlink(lockPath); ownsLock = false; }
    },
  };
}
