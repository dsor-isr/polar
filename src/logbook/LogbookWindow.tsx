import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { WindowResizeHandles } from '../windows/WindowResizeHandles';
import { exportLogbook, isId, MAX_ENTRY_TEXT } from '../../shared/logbook';
import type { Logbook } from '../../shared/logbook';
import { saveLogbook } from './logbookClient';
import { loadDraft, newId, readPreference, saveDraft, savePreference } from './logbookDrafts';
import type { EditDraft, NewBookDraft } from './logbookDrafts';
import { useLogbook } from './useLogbook';
import { confirmDetachedLogbook, openLogbookTab } from './detachedLogbook';
import type { DetachedLogbookState } from './detachedLogbook';

export function LogbookWindow({ open, onClose, standalone = false, initial = null }: { open: boolean; onClose: () => void; standalone?: boolean; initial?: DetachedLogbookState | null }) {
  const [selectedId, setSelectedId] = useState(() => { const value = initial?.bookId ?? readPreference('polar.logbook.selected'); return isId(value) ? value : ''; });
  const [author, setAuthor] = useState(() => initial?.author ?? readPreference('polar.logbook.author').slice(0, 80));
  const [initialDraft] = useState(() => initial ? { entry: initial.entry, edit: initial.edit } : loadDraft(selectedId));
  const [draft, setDraft] = useState(initialDraft.entry);
  const [edit, setEdit] = useState<EditDraft | null>(initialDraft.edit);
  const [newBook, setNewBook] = useState<NewBookDraft | null>(initial?.newBook ?? null);
  const [remove, setRemove] = useState<{ id: string; revision: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [detaching, setDetaching] = useState(false);
  const busy = saving || detaching;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [storageWarning, setStorageWarning] = useState(false);
  const [search, setSearch] = useState('');
  const [position, setPosition] = useState({ x: 40, y: 32 });
  const [size, setSize] = useState({ width: 760, height: 650 });
  const panelRef = useRef<HTMLElement>(null);
  const dragRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const detachCleanup = useRef<(() => void) | null>(null);
  const sync = useLogbook(open, selectedId);
  const book = sync.book;
  const clamp = (x: number, y: number) => {
    const panel = panelRef.current, parent = panel?.parentElement;
    if (!panel || !parent) return { x, y };
    return { x: Math.max(8, Math.min(x, parent.clientWidth - panel.offsetWidth - 8)), y: Math.max(8, Math.min(y, parent.clientHeight - panel.offsetHeight - 8)) };
  };
  const selectBook = (id: string) => {
    const saved = loadDraft(id);
    setSelectedId(id); setDraft(saved.entry); setEdit(saved.edit); setRemove(null); setSearch(''); setError(null); setNotice('');
  };
  useEffect(() => {
    if (open && sync.loaded && !sync.books.some((item) => item.id === selectedId)) selectBook(sync.books[0]?.id ?? '');
  }, [open, sync.loaded, sync.books, selectedId]);
  useEffect(() => {
    const savedAuthor = savePreference('polar.logbook.author', author);
    const savedSelection = savePreference('polar.logbook.selected', selectedId);
    const savedDraft = !selectedId || saveDraft(selectedId, draft, edit);
    setStorageWarning(!savedAuthor || !savedSelection || !savedDraft);
  }, [author, selectedId, draft, edit]);
  useEffect(() => {
    if (!open) return;
    const previousFocus = document.activeElement;
    panelRef.current?.focus();
    const fitWindow = () => {
      const panel = panelRef.current;
      if (!standalone) {
        const parent = panel?.parentElement;
        if (parent) setSize(current => {
          const width = Math.min(current.width, parent.clientWidth - 16), height = Math.min(current.height, parent.clientHeight - 16);
          return current.width === width && current.height === height ? current : { width, height };
        });
        setPosition((previous) => { const next = clamp(previous.x, previous.y); return next.x === previous.x && next.y === previous.y ? previous : next; });
      }
    };
    fitWindow();
    // Sizes are owned by the resize handles. Observing the panel itself would
    // feed a previous animation frame's DOM size back into the next drag step.
    const observer = new ResizeObserver(fitWindow);
    if (panelRef.current?.parentElement) observer.observe(panelRef.current.parentElement);
    return () => { observer.disconnect(); if (previousFocus instanceof HTMLElement && previousFocus.isConnected) previousFocus.focus(); };
  }, [open, standalone]);
  useEffect(() => { if (standalone && initial) confirmDetachedLogbook(initial.token); }, [standalone, initial]);
  useEffect(() => () => { detachCleanup.current?.(); }, []);

  const change = async (operation: () => Promise<Logbook>, saved: (result: Logbook) => void) => {
    if (busy) return;
    setSaving(true); setError(null); setNotice('');
    try { const result = await operation(); sync.acceptBook(result); saved(result); setNotice('Saved to the shared logbook.'); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save. Your draft is kept.'); }
    finally { setSaving(false); }
  };
  const addEntry = (event: FormEvent) => {
    event.preventDefault();
    if (!book || !author.trim() || !draft.text.trim()) return;
    void change(() => saveLogbook(`/${book.id}/entries`, 'POST', { ...draft, author }), () => setDraft({ id: newId(), text: '' }));
  };
  const entries = book?.entries.filter((item) => !item.deleted) ?? [];
  const visible = entries.filter((item) => `${item.text} ${item.author}`.toLocaleLowerCase().includes(search.toLocaleLowerCase())).reverse();
  const latestEdit = edit && book?.entries.find((item) => item.id === edit.id);
  const conflict = edit && latestEdit && (latestEdit.deleted || latestEdit.revision !== edit.revision);
  const savedDraft = book?.entries.find((item) => item.id === draft.id);
  const changedSavedDraft = savedDraft && draft.text.trim() && (savedDraft.deleted || savedDraft.text !== draft.text.trim() || savedDraft.author !== author.trim());

  if (!open) return null;
  return <section ref={panelRef} className={`logbook-window${standalone ? ' is-standalone' : ''}`} aria-label="Logbook" tabIndex={-1}
    style={standalone ? undefined : { left: position.x, top: position.y, width: size.width, height: size.height }}
    onKeyDown={(event) => { if (!standalone && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); onClose(); } }}>
    <div className="logbook-header">
      {standalone ? <h1 className="logbook-page-title">Logbook</h1> : <button type="button" className="logbook-drag" aria-label="Move logbook window" onPointerDown={(event) => {
        if (event.button !== 0) return;
        dragRef.current = { x: event.clientX, y: event.clientY, left: position.x, top: position.y };
        event.currentTarget.setPointerCapture(event.pointerId);
      }} onPointerMove={(event) => {
        const drag = dragRef.current;
        if (drag) setPosition(clamp(drag.left + event.clientX - drag.x, drag.top + event.clientY - drag.y));
      }} onPointerUp={() => { dragRef.current = null; }} onPointerCancel={() => { dragRef.current = null; }} onLostPointerCapture={() => { dragRef.current = null; }} onKeyDown={(event) => {
        if (event.key.startsWith('Arrow')) {
          event.preventDefault(); event.stopPropagation();
          setPosition(clamp(position.x + (event.key === 'ArrowRight' ? 10 : event.key === 'ArrowLeft' ? -10 : 0), position.y + (event.key === 'ArrowDown' ? 10 : event.key === 'ArrowUp' ? -10 : 0)));
        }
      }}><span aria-hidden="true">⠿</span> Logbook</button>}
      <span className={`logbook-connection${sync.error ? ' is-offline' : ''}`} role="status">{sync.error ? 'Not connected' : sync.loaded ? 'Shared' : 'Connecting…'}</span>
      {standalone ? <a className="panel-toggle" href="/">Main UI</a> : <>
        <button type="button" className="panel-toggle logbook-detach" disabled={busy} title="Open the logbook in another tab" onClick={() => {
          if (busy) return;
          if (selectedId && !saveDraft(selectedId, draft, edit)) { setError('Could not transfer the draft. Save your entry before detaching.'); return; }
          detachCleanup.current?.();
          setDetaching(true); setError(null); setNotice('Opening the logbook in another tab…');
          detachCleanup.current = openLogbookTab({ bookId: selectedId, author, entry: draft, edit, newBook }, () => {
            setDraft({ id: newId(), text: '' }); setEdit(null); setNewBook(null); setNotice(''); setDetaching(false); onClose();
          }, (message) => { setError(message); setNotice(''); setDetaching(false); });
        }}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true"><path d="M14 3H21V10M21 3L11 13M10 5H4V21H20V15" /></svg>{detaching ? 'Opening…' : 'Detach'}</button>
        <button type="button" className="panel-toggle" aria-label="Close logbook" onClick={onClose}>×</button>
      </>}
    </div>
    <div className="logbook-content">
      <div className="logbook-toolbar">
        <div className="logbook-picker"><label htmlFor="logbook-picker">Field-trial logbook</label><select id="logbook-picker" value={selectedId} disabled={busy || !sync.books.length} onChange={(event) => selectBook(event.target.value)}>
          {!sync.books.length && <option value="">No logbooks yet</option>}
          {sync.books.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
        </select></div>
        <button type="button" className="panel-toggle" disabled={busy} onClick={() => setNewBook({ id: newId(), title: '', location: '' })}>New logbook</button>
        <button type="button" className="panel-toggle" onClick={sync.refresh}>Refresh</button>
        <button type="button" className="panel-toggle" disabled={!book} onClick={() => {
          if (!book) return;
          const url = URL.createObjectURL(new Blob([exportLogbook(book)], { type: 'text/plain;charset=utf-8' }));
          const title = book.title.trim().replace(/[<>:"/\\|?*\u0000-\u001f\s]+/g, '_');
          const link = document.createElement('a'); link.href = url; link.download = `logbook_${title}_${book.createdAt.slice(0, 10)}.txt`; link.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        }}>Export text</button>
      </div>
      {newBook && <form className="logbook-new" aria-label="New logbook" onSubmit={(event) => {
        event.preventDefault();
        void change(() => saveLogbook('', 'POST', newBook), (result) => { selectBook(result.id); setNewBook(null); });
      }}>
        <label>Trial title<input required maxLength={200} value={newBook.title} disabled={busy} onChange={(event) => setNewBook({ ...newBook, title: event.target.value })} /></label>
        <label>Location (optional)<input maxLength={200} value={newBook.location} disabled={busy} onChange={(event) => setNewBook({ ...newBook, location: event.target.value })} /></label>
        <div className="logbook-actions"><button type="button" className="panel-toggle" disabled={busy} onClick={() => setNewBook(null)}>Cancel new logbook</button><button type="submit" className="panel-toggle" disabled={busy || !newBook.title.trim()}>Create logbook</button></div>
      </form>}
      {sync.error && <p className="logbook-error" role="alert">{sync.error} <button type="button" className="panel-toggle" onClick={sync.refresh}>Reconnect logbook</button></p>}
      {error && <p className="logbook-error" role="alert">{error}</p>}
      {storageWarning && <p className="logbook-error" role="alert">Browser draft storage is unavailable. Keep this window open until your entry is saved.</p>}
      {notice && <p className="logbook-notice" role="status">{notice}</p>}
      {book ? <>
        <div className="logbook-heading"><div><h2>{book.title}</h2>{book.location && <p>{book.location}</p>}</div><label>Your name<input required maxLength={80} value={author} disabled={busy} autoComplete="name" onChange={(event) => setAuthor(event.target.value)} /></label></div>
        <form className="logbook-composer" aria-label="Add logbook entry" onSubmit={addEntry}>
          <label htmlFor="logbook-entry">New entry</label>
          <textarea id="logbook-entry" maxLength={MAX_ENTRY_TEXT} rows={3} value={draft.text} disabled={busy} placeholder="What happened during the trial?" onChange={(event) => { setDraft({ ...draft, text: event.target.value }); setNotice(''); }} onKeyDown={(event) => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') { event.preventDefault(); event.currentTarget.form?.requestSubmit(); }
          }} />
          <div className="logbook-actions"><span>Timestamp added when saved · Ctrl/⌘ + Enter</span><button type="submit" className="panel-toggle" disabled={busy || !author.trim() || !draft.text.trim()}>{saving ? 'Saving…' : 'Add entry'}</button></div>
          {changedSavedDraft && <div className="logbook-error">An earlier version of this draft is already saved. You can keep this text as a separate entry. <button type="button" className="panel-toggle" disabled={busy} onClick={() => { setDraft({ id: newId(), text: draft.text }); setError(null); }}>Use text for a new entry</button></div>}
        </form>
        <label className="logbook-search">Search entries<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Comment or author" /></label>
        <ol className="logbook-entries" aria-label="Logbook entries">
          {visible.map((item) => <li key={item.id} aria-label={`Entry by ${item.author}`}>
            <div className="logbook-entry-meta"><time dateTime={item.createdAt} title={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time><strong>{item.author}</strong>
              <div className="logbook-entry-actions"><button type="button" className="panel-toggle" disabled={busy} onClick={() => { setEdit({ id: item.id, text: item.text, revision: item.revision }); setRemove(null); setError(null); }}>Edit entry</button><button type="button" className="panel-toggle" disabled={busy} onClick={() => setRemove({ id: item.id, revision: item.revision })}>Delete entry</button></div>
            </div>
            {edit?.id === item.id ? <form aria-label="Edit entry" onSubmit={(event) => {
              event.preventDefault();
              void change(() => saveLogbook(`/${book.id}/entries/${item.id}`, 'PATCH', { revision: edit.revision, author, text: edit.text }), () => setEdit(null));
            }}>
              <label htmlFor="logbook-edit">Entry text</label><textarea id="logbook-edit" rows={3} maxLength={MAX_ENTRY_TEXT} value={edit.text} disabled={busy} onChange={(event) => setEdit({ ...edit, text: event.target.value })} />
              {conflict && <p className="logbook-error" role="alert">This entry changed in another window. Your draft is kept. Copy it before loading the latest version.</p>}
              <div className="logbook-actions"><button type="button" className="panel-toggle" disabled={busy} onClick={() => setEdit(null)}>Cancel edit</button>{conflict && <button type="button" className="panel-toggle" onClick={() => setEdit({ id: item.id, text: item.text, revision: item.revision })}>Load latest entry</button>}<button type="submit" className="panel-toggle" disabled={busy || !author.trim() || !edit.text.trim() || Boolean(conflict)}>Save entry</button></div>
            </form> : <p className="logbook-message">{item.text}</p>}
            {item.revision > 1 && <p className="logbook-edited">Edited by {item.editedBy} · {new Date(item.updatedAt).toLocaleString()}</p>}
            {remove?.id === item.id && <div className="logbook-delete" role="group" aria-label="Confirm deletion">{remove.revision === item.revision ? 'Delete this entry?' : 'This entry changed. Cancel deletion and review it first.'} <button type="button" className="panel-toggle" disabled={busy} onClick={() => setRemove(null)}>Keep entry</button><button type="button" className="panel-toggle" disabled={busy || !author.trim() || remove.revision !== item.revision} onClick={() => {
              void change(() => saveLogbook(`/${book.id}/entries/${item.id}`, 'DELETE', { revision: remove.revision, author }), () => { setRemove(null); if (edit?.id === item.id) setEdit(null); });
            }}>Confirm delete</button></div>}
          </li>)}
        </ol>
        {edit && latestEdit?.deleted && <div className="logbook-error" role="alert">An entry you were editing was deleted in another window. Your draft is kept.<label htmlFor="logbook-preserved">Preserved edit</label><textarea id="logbook-preserved" readOnly value={edit.text} /><button type="button" className="panel-toggle" disabled={Boolean(draft.text.trim())} title={draft.text.trim() ? 'Save the existing new-entry draft first' : undefined} onClick={() => { setDraft({ ...draft, text: edit.text }); setEdit(null); }}>Use as new entry</button></div>}
        {!visible.length && <p className="logbook-empty">{search ? 'No matching entries.' : 'No entries yet. Add the first field-trial note above.'}</p>}
        <p className="logbook-footer">Saved on the Polar host · All times shown in your local timezone</p>
      </> : !sync.error && <p className="logbook-empty">{sync.loaded ? 'Create a logbook to begin recording this field trial.' : 'Loading shared logbooks…'}</p>}
    </div>
    {!standalone && <WindowResizeHandles targetRef={panelRef} label="logbook" minWidth={340} minHeight={300} padding={8}
      onResize={rect => { setPosition({ x: rect.x, y: rect.y }); setSize({ width: rect.width, height: rect.height }); }} />}
  </section>;
}
