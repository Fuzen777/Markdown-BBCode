// ==> Section 1 - Saving Without A Window <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { DocumentSaving } from '../src/document-saving.js';
import { DocumentStore } from '../src/documents.js';
import { backendFixture } from './backend.js';

const PATH = 'C:\\Notes\\Page.md';

async function openedDocument(content = 'First line.\r\nSecond line.\r\n') {
  const backend = backendFixture();
  backend.files.set(PATH, { path: PATH, content, revision: 'opened' });
  const events = [];
  const store = new DocumentStore(backend);
  const saving = new DocumentSaving({
    store, backend,
    hooks: {
      onSaved: () => events.push('saved'),
      onBlocked: documentRecord => events.push(`blocked ${documentRecord.path}`),
      onClosingChange: closing => events.push(closing ? 'closing' : 'open'),
      onRecoveryError: () => events.push('recovery error'),
      onOutputsCreated: created => events.push(`created ${created.map(item => item.path).join()}`),
    },
  });
  const documentRecord = await store.open(PATH);
  const onDisk = (path = PATH) => backend.files.get(path)?.content;
  const changeOutside = text => backend.files.set(PATH, { path: PATH, content: text, revision: `outside ${text.length}` });
  return { backend, store, saving, documentRecord, events, onDisk, changeOutside };
}

test('an edit from Source keeps the line endings of the file, and ends a preview tab', async () => {
  const { saving, documentRecord } = await openedDocument();
  documentRecord.preview = true;
  saving.recordEdit(documentRecord, 'First line.\nAdded.\nSecond line.\n', { fromSource: true });
  assert.equal(documentRecord.content, 'First line.\r\nAdded.\r\nSecond line.\r\n');
  assert.equal(documentRecord.preview, false);
});

test('recovery data is written after 250 ms and files after 750 ms, counted from the last edit', async context => {
  const { backend, saving, documentRecord, onDisk } = await openedDocument();
  context.mock.timers.enable({ apis: ['setTimeout'] });
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); };
  saving.recordEdit(documentRecord, 'Edited.');
  saving.scheduleSave();
  context.mock.timers.tick(200);
  saving.scheduleSave();
  context.mock.timers.tick(249);
  await settle();
  assert.equal(await backend.loadSession(), null);
  context.mock.timers.tick(1);
  await settle();
  assert.equal((await backend.loadSession()).documents[0].content, 'Edited.');
  assert.notEqual(onDisk(), 'Edited.');
  context.mock.timers.tick(500);
  await settle();
  assert.equal(onDisk(), 'Edited.');
});

test('large recovery data waits for 1 s', async context => {
  const { backend, saving, documentRecord } = await openedDocument();
  context.mock.timers.enable({ apis: ['setTimeout'] });
  documentRecord.error = { kind: 'conflict' };
  documentRecord.content = 'x'.repeat(100_001);
  saving.scheduleSave();
  context.mock.timers.tick(999);
  await Promise.resolve();
  assert.equal(await backend.loadSession(), null);
  saving.cancelScheduledSave();
});

test('a failure to write recovery data is reported and passed on', async () => {
  const { backend, saving, events } = await openedDocument();
  backend.saveSession = async () => { throw new Error('Disk is full'); };
  await assert.rejects(saving.persist(), /Disk is full/);
  assert.deepEqual(events, ['recovery error']);
});

test('an unchanged file is neither written nor reported as saved', async () => {
  const { backend, saving, documentRecord, events } = await openedDocument();
  await saving.flushAndSync(documentRecord);
  assert.deepEqual(events, []);
  assert.equal(backend.files.get(PATH).revision, 'opened');
});

test('Dev keeps a copy of a file before it can be edited, and opens it even when that fails', async () => {
  const backend = backendFixture();
  backend.files.set(PATH, { path: PATH, content: 'Opened.', revision: 'opened' });
  const copies = [];
  backend.keepOpenedCopy = async path => { copies.push(backend.files.get(path).content); throw new Error('Read-only folder'); };
  const store = new DocumentStore(backend);
  await store.open(PATH);
  await store.persist();
  const restored = new DocumentStore(backend);
  await restored.restore();
  assert.equal(restored.documents[0].error, null);
  assert.deepEqual(copies, ['Opened.', 'Opened.']);
});

// ==> Section 2 - Save As And Conflicts <==
test('Save As replaces an existing file only once that is confirmed', async () => {
  const { backend, saving, documentRecord, onDisk } = await openedDocument();
  const other = 'C:\\Notes\\Other.md';
  backend.files.set(other, { path: other, content: 'Other.', revision: 'other' });
  assert.equal(await saving.saveAs(documentRecord, other, async () => false), false);
  assert.equal(onDisk(other), 'Other.');
  assert.equal(documentRecord.path, PATH);
  assert.equal(await saving.saveAs(documentRecord, other, async () => true), true);
  assert.equal(onDisk(other), documentRecord.content);
  assert.equal(documentRecord.path, other);
});

test('taking the version on disk returns the text it replaced', async () => {
  const { saving, documentRecord, changeOutside } = await openedDocument();
  documentRecord.content = 'Mine.';
  documentRecord.error = { kind: 'conflict' };
  changeOutside('Theirs.');
  const { snapshot, isMissing } = await saving.readDisk(documentRecord);
  assert.equal(isMissing, false);
  assert.equal(saving.useDiskVersion(documentRecord, snapshot), 'Mine.');
  assert.deepEqual([documentRecord.content, documentRecord.savedContent, documentRecord.error], ['Theirs.', 'Theirs.', null]);
});

test('replacing the version on disk writes this text or the merged one', async () => {
  for (const merged of [undefined, 'Merged.']) {
    const { saving, documentRecord, changeOutside, onDisk } = await openedDocument();
    documentRecord.content = 'Mine.';
    documentRecord.error = { kind: 'conflict' };
    changeOutside('Theirs.');
    const { snapshot } = await saving.readDisk(documentRecord);
    assert.equal(await saving.replaceDiskVersion(documentRecord, snapshot, merged), 'Mine.');
    assert.equal(onDisk(), merged ?? 'Mine.');
    assert.equal(documentRecord.error, null);
  }
});

test('a failed replacement puts the document back as it was, still in error', async () => {
  const { backend, saving, documentRecord, changeOutside, onDisk } = await openedDocument();
  const { revision, savedContent } = documentRecord;
  documentRecord.content = 'Mine.';
  changeOutside('Theirs.');
  const { snapshot } = await saving.readDisk(documentRecord);
  backend.saveFile = async () => { throw { kind: 'io', message: 'Disk is full' }; };
  await assert.rejects(saving.replaceDiskVersion(documentRecord, snapshot, 'Merged.'), { message: 'Disk is full' });
  assert.deepEqual([documentRecord.content, documentRecord.revision, documentRecord.savedContent], ['Mine.', revision, savedContent]);
  assert.equal(documentRecord.error.message, 'Disk is full');
  assert.equal(onDisk(), 'Theirs.');
});

test('a removed file can be written again', async () => {
  const { backend, saving, documentRecord, onDisk } = await openedDocument();
  backend.files.delete(PATH);
  saving.markMissing(documentRecord);
  const { snapshot, isMissing } = await saving.readDisk(documentRecord);
  assert.equal(isMissing, true);
  await saving.replaceDiskVersion(documentRecord, snapshot);
  assert.equal(onDisk(), documentRecord.content);
});

// ==> Section 3 - Closing <==
test('closing saves everything first, and a second request does nothing', async () => {
  const { saving, documentRecord, events, onDisk } = await openedDocument();
  saving.recordEdit(documentRecord, 'Edited.');
  saving.scheduleSave();
  const finish = async () => { events.push(`finished with ${onDisk()}`); };
  await Promise.all([saving.close(() => saving.flushAll(), finish), saving.close(() => saving.flushAll(), finish)]);
  assert.deepEqual(events, ['closing', 'saved', 'finished with Edited.', 'open']);
});

test('the window stays open at a document that cannot be saved, which is shown and kept in recovery data', async () => {
  const { backend, store, saving, documentRecord, events, changeOutside, onDisk } = await openedDocument();
  store.add('A draft');
  saving.recordEdit(documentRecord, 'Mine.');
  documentRecord.open = false;
  changeOutside('Theirs.');
  await assert.rejects(saving.close(() => saving.flushAll(), async () => events.push('finished')), { kind: 'conflict' });
  assert.deepEqual(events, ['closing', `blocked ${PATH}`, 'open']);
  assert.equal(store.activeId, documentRecord.id);
  assert.equal(documentRecord.open, true);
  assert.equal(saving.closing, false);
  assert.equal(onDisk(), 'Theirs.');
  assert.equal((await backend.loadSession()).documents[0].content, 'Mine.');
});

test('a removed file without unsaved edits does not hold the window open', async () => {
  const { backend, saving, documentRecord } = await openedDocument();
  backend.files.delete(PATH);
  saving.markMissing(documentRecord);
  assert.equal(saving.hasErrors(), true);
  await saving.flushAll();
  saving.recordEdit(documentRecord, 'Edited.');
  await assert.rejects(saving.flushAll(), { kind: 'missing' });
});

test('saving writes the synced outputs of a file and reports new ones', async () => {
  const { store, saving, documentRecord, events, onDisk } = await openedDocument('---\nsyncTo: .txt\n---\n\nText.\n');
  saving.recordEdit(documentRecord, '---\nsyncTo: .txt\n---\n\nEdited.\n');
  await saving.flushAndSync(documentRecord);
  assert.match(onDisk('C:\\Notes\\Page.txt'), /Edited\./);
  assert.deepEqual(events, ['saved', 'created C:\\Notes\\Page.txt']);
  assert.equal(documentRecord.outputSync.totalCount, 1);
  saving.forget(documentRecord.id);
  assert.equal(saving.syncQueues.size + store.saveQueues.size, 0);
});
