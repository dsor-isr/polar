import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { mkdir, mkdtemp, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createLogbookStore, LogbookError } from '../server/logbookStore.ts';
import { createLogbookApi } from '../server/logbookApi.ts';
import { isLogbook, exportLogbook } from '../shared/logbook.ts';
import { LEGACY_LOGBOOK_LOCK } from '../shared/legacyNames.ts';

test('shared logbook serializes concurrent entries, preserves revision history, deduplicates retries, and survives restart', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'polar-logbook-'));
  let store = createLogbookStore(folder);
  try {
    const id = randomUUID();
    const book = await store.create({ id, title: 'Field trial', location: 'Lisbon' });
    const inputs = Array.from({ length: 20 }, (_, index) => ({ id: randomUUID(), author: `Operator ${index}`, text: `Trial note ${index}` }));
    await Promise.all(inputs.map((input) => store.change(id, 'add', input)));
    const filled = await store.read(id);
    assert.equal(filled.entries.length, 20);
    assert.equal(filled.revision, 21);
    await store.change(id, 'add', inputs[0]);
    assert.equal((await store.read(id)).revision, 21);
    const results = await Promise.allSettled([
      store.change(id, 'edit', { revision: 1, author: 'Alice', text: 'Started path following' }, inputs[0].id),
      store.change(id, 'edit', { revision: 1, author: 'Bob', text: 'Conflicting edit' }, inputs[0].id),
    ]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.ok(results.some((result) => result.status === 'rejected' && result.reason instanceof LogbookError && result.reason.status === 409));
    await store.change(id, 'delete', { revision: 2, author: 'Alice' }, inputs[0].id);
    const saved = await store.read(id);
    assert.equal(saved.entries[0].deleted, true);
    assert.equal(saved.entries[0].history.length, 2);
    assert.equal(saved.entries[0].history[0].text, 'Trial note 0');
    assert.ok(!exportLogbook(saved).includes('Started path following'));
    const file: unknown = JSON.parse(await readFile(join(folder, `${id}.json`), 'utf8'));
    assert.ok(isLogbook(file));
    await store.close();
    store = createLogbookStore(folder);
    assert.deepEqual(await store.read(book.id), saved);
  } finally { await store.close(); await rm(folder, { recursive: true, force: true }); }
});

test('a second server cannot overwrite a shared folder and invalid saved files are left untouched', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'polar-logbook-lock-'));
  const first = createLogbookStore(folder), second = createLogbookStore(folder);
  try {
    await first.list();
    await assert.rejects(second.list(), /already used by another Polar server/);
    await first.create({ id: randomUUID(), title: 'Still usable', location: '' });
  } finally { await first.close(); await second.close(); }
  const brokenId = randomUUID(), invalid = '{ "unfinished"';
  await writeFile(join(folder, `${brokenId}.json`), invalid);
  const broken = createLogbookStore(folder);
  try {
    await assert.rejects(broken.list());
    assert.equal(await readFile(join(folder, `${brokenId}.json`), 'utf8'), invalid);
  } finally { await broken.close(); await rm(folder, { recursive: true, force: true }); }
});

test('HTTP API validates writes and provides conditional reads and safe UTF-8 persistence', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'polar-logbook-http-'));
  const api = createLogbookApi(folder);
  const server = createServer((request, response) => { void api.handler(request, response); });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}/api/logbooks`;
  const post = (path: string, body: unknown, origin?: string) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(body) });
  try {
    const id = randomUUID();
    assert.equal((await post('', { id, title: 'Missão São Julião', location: 'Lisboa' })).status, 201);
    const response = await fetch(base);
    const etag = response.headers.get('etag')!;
    assert.equal((await fetch(base, { headers: { 'If-None-Match': etag } })).status, 304);
    assert.equal((await post(`/${id}/entries`, { id: randomUUID(), author: '', text: 'Invalid' })).status, 400);
    assert.equal((await post(`/${id}/entries`, { id: randomUUID(), author: 'Alice', text: 'x'.repeat(65000) })).status, 413);
    assert.equal((await post('', { id: randomUUID(), title: 'Other', location: '' }, 'http://another-origin.test')).status, 403);
    assert.equal((await post('/../../escape/entries', {})).status, 404);
    const entry = await post(`/${id}/entries`, { id: randomUUID(), author: 'João', text: '<script>alert(1)</script> — almoço' });
    assert.equal(entry.status, 201);
    const value: unknown = await entry.json();
    assert.ok(isLogbook(value));
    assert.equal(value.entries[0].text, '<script>alert(1)</script> — almoço');
    assert.ok((await readFile(join(folder, `${id}.json`), 'utf8')).includes('João'));
  } finally {
    server.closeIdleConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await api.close(); await rm(folder, { recursive: true, force: true });
  }
});

test('failed disk writes do not acknowledge or change the logbook and later saves can recover', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'polar-logbook-write-'));
  const store = createLogbookStore(folder), id = randomUUID();
  try {
    await store.list();
    await mkdir(join(folder, `${id}.json`)); // Simulate a destination that cannot be replaced with a file.
    await assert.rejects(store.create({ id, title: 'Unsaved trial', location: '' }));
    assert.deepEqual(await store.list(), []);
    assert.ok(!(await readdir(folder)).some((name) => name.endsWith('.tmp')));
    await rm(join(folder, `${id}.json`), { recursive: true });
    assert.equal((await store.create({ id, title: 'Recovered trial', location: '' })).title, 'Recovered trial');
  } finally { await store.close(); await rm(folder, { recursive: true, force: true }); }
});

test('the renamed server respects locks held by the previous release', async () => {
  const folder = await mkdtemp(join(tmpdir(), 'polar-previous-lock-'));
  const store = createLogbookStore(folder);
  const lock = join(folder, LEGACY_LOGBOOK_LOCK);
  try {
    await writeFile(lock, JSON.stringify({ pid: process.pid, host: hostname() }));
    await assert.rejects(store.list(), /previous version is still using/);
    await rm(lock);
    assert.deepEqual(await store.list(), []);
  } finally { await store.close(); await rm(folder, { recursive: true, force: true }); }
});
