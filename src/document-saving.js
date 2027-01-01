// ==> Section 1 - Saving Without The Interface (Node-safe) <==
// Decides when files, recovery data and synced outputs are written, and what happens to a document in conflict.
// It knows nothing about the interface: main.js passes `hooks` to hear what happened and redraw. The ordered writes to one
// file, and merging changes from another program, are DocumentStore's (documents.js).
import { keepLineEndings } from './line-endings.js';
import { normalizeAutoSyncMdbbcodeTxt, normalizeBBCodeTarget } from './documents.js';
import { syncDocumentOutputs } from './sync-output.js';

const AUTOSAVE_DELAY_MS = 750;
const RECOVERY_DELAY_MS = 250;
// Recovery data holds every document, so large ones are written less often.
const LARGE_RECOVERY_DELAY_MS = 1000;
const LARGE_RECOVERY_CHARACTERS = 100_000;

const isDirty = documentRecord => documentRecord.content !== documentRecord.savedContent;
const noop = () => {};

export class DocumentSaving {
  /**
   * hooks, all optional:
   * - onChange(): a document's state changed.
   * - onRecoveryError(error): the recovery data couldn't be written.
   * - onSaved(documentRecord): its file was written.
   * - onOutputsCreated(created): syncing made new files.
   * - onOutputsSynced(documentRecord): its synced outputs are up to date.
   * - onBlocked(documentRecord): it can't be saved, so the window has to stay open.
   * - onClosingChange(closing): the window started closing, or stayed open after all.
   */
  constructor({ store, backend, hooks = {} }) {
    this.store = store;
    this.backend = backend;
    this.hooks = { onChange: noop, onRecoveryError: noop, onSaved: noop, onOutputsCreated: noop, onOutputsSynced: noop, onBlocked: noop, onClosingChange: noop, ...hooks };
    this.syncQueues = new Map();
    this.recoveryTimer = null;
    this.autosaveTimer = null;
    this.closing = false;
  }

  // ==> Section 2 - Edits And Autosave <==
  /** Keeps what an editor now holds. Source edits text with \n only, so the file's own line endings are put back. */
  recordEdit(documentRecord, value, { fromSource = false } = {}) {
    documentRecord.content = fromSource ? keepLineEndings(documentRecord.content, value) : value;
    if (documentRecord.preview) documentRecord.preview = false;
  }

  /** Writes the recovery data. */
  async persist() {
    try { await this.store.persist(); }
    catch (error) { this.hooks.onRecoveryError(error); throw error; }
  }

  /** Writes a document's file, then the outputs that follow it. */
  async flushAndSync(documentRecord, { forceSync = false } = {}) {
    const wasDirty = isDirty(documentRecord);
    await this.store.flush(documentRecord);
    if (wasDirty) this.hooks.onSaved(documentRecord);
    if (documentRecord.path && !documentRecord.error && (wasDirty || forceSync)) await this.syncOutputs(documentRecord);
  }

  syncOutputs(documentRecord) {
    if (!documentRecord) return Promise.resolve(null);
    const previous = this.syncQueues.get(documentRecord.id) || Promise.resolve();
    const next = previous.catch(noop).then(async () => {
      const result = await syncDocumentOutputs({
        backend: this.backend,
        documentRecord,
        documents: this.store.documents,
        defaultBBCodeTarget: normalizeBBCodeTarget(this.store.bbcodeTarget),
        autoSyncMdbbcodeTxt: normalizeAutoSyncMdbbcodeTxt(this.store.autoSyncMdbbcodeTxt),
      });
      documentRecord.outputSync = !result.targets.length ? null : {
        syncedCount: result.synced.length,
        unchangedCount: result.unchanged.length,
        totalCount: result.targets.length,
        errors: result.errors.map(item => item.message),
        warnings: result.warnings,
        timestamp: Date.now(),
      };
      const created = result.synced.filter(item => item.status === 'created');
      if (created.length) this.hooks.onOutputsCreated(created);
      this.hooks.onChange();
      this.hooks.onOutputsSynced(documentRecord);
      return result;
    });
    this.syncQueues.set(documentRecord.id, next);
    return next;
  }

  /** Saves everything once typing pauses. */
  scheduleSave() {
    this.cancelScheduledSave();
    let totalCharacters = 0;
    for (const documentRecord of this.store.documents) totalCharacters += documentRecord.content?.length ?? 0;
    const recoveryDelay = totalCharacters > LARGE_RECOVERY_CHARACTERS ? LARGE_RECOVERY_DELAY_MS : RECOVERY_DELAY_MS;
    this.recoveryTimer = setTimeout(() => { void this.persist().catch(noop); }, recoveryDelay);
    this.autosaveTimer = setTimeout(() => {
      void Promise.allSettled(this.store.documents
        .filter(documentRecord => documentRecord.path && !documentRecord.error)
        .map(documentRecord => this.flushAndSync(documentRecord)))
        .then(() => this.persist()).catch(noop);
    }, AUTOSAVE_DELAY_MS);
  }

  cancelScheduledSave() {
    clearTimeout(this.recoveryTimer);
    clearTimeout(this.autosaveTimer);
  }

  /** Drops the queues of a document that left the store. */
  forget(documentId) {
    this.store.saveQueues.delete(documentId);
    this.syncQueues.delete(documentId);
  }

  // ==> Section 3 - Save As And Conflicts <==
  /** Resolves to false when `confirmReplace` refuses to replace a file that exists. */
  async saveAs(documentRecord, path, confirmReplace) {
    try { await this.store.saveAs(documentRecord, path); }
    catch (error) {
      if (error.kind !== 'conflict') throw error;
      const snapshot = await this.backend.readFile(path);
      if (!await confirmReplace()) return false;
      await this.store.saveAs(documentRecord, path, snapshot.revision);
    }
    return true;
  }

  /** What is on disk now. A removed file has no content and no revision. */
  async readDisk(documentRecord) {
    try { return { snapshot: await this.backend.readFile(documentRecord.path), isMissing: false }; }
    catch (error) {
      if (error?.kind !== 'missing') throw error;
      return { snapshot: { revision: null, content: null }, isMissing: true };
    }
  }

  /** Takes the version on disk. Returns the text it replaced. */
  useDiskVersion(documentRecord, snapshot) {
    const replacedContent = documentRecord.content;
    Object.assign(documentRecord, snapshot, { savedContent: snapshot.content, error: null, lastSync: null });
    return replacedContent;
  }

  /**
   * Writes `content` over the version on disk. If that fails, the document goes back to how it was, still in error.
   * Returns the text it replaced.
   */
  async replaceDiskVersion(documentRecord, snapshot, content = documentRecord.content) {
    const { content: replacedContent, revision, savedContent } = documentRecord;
    // The saved content is the disk's, so that it is written even when only the disk changed.
    Object.assign(documentRecord, { content, revision: snapshot.revision, savedContent: snapshot.content, error: null, lastSync: null });
    try { await this.flushAndSync(documentRecord); }
    catch (error) {
      // An edit made while an overwrite was failing stays; only a merged text is taken back.
      if (content !== replacedContent) documentRecord.content = replacedContent;
      Object.assign(documentRecord, { revision, savedContent });
      if (!documentRecord.error) documentRecord.error = error;
      throw error;
    }
    return replacedContent;
  }

  /** Undoes the last merge with another program's changes. */
  revertMerge(documentRecord) {
    documentRecord.content = documentRecord.lastSync.local;
    documentRecord.lastSync = null;
  }

  markMissing(documentRecord) {
    documentRecord.error = { kind: 'missing', message: 'The file no longer exists on disk.' };
  }

  // ==> Section 4 - Closing <==
  hasErrors() { return this.store.documents.some(documentRecord => Boolean(documentRecord.error)); }

  hasUnsavedFiles() { return this.store.documents.some(documentRecord => documentRecord.path && isDirty(documentRecord)); }

  /** A removed file whose text was already saved has nothing left to lose. */
  isSafeToClose(documentRecord) { return documentRecord.error?.kind === 'missing' && !isDirty(documentRecord); }

  /** Writes everything now. Throws at the first document that can't be saved, after `onBlocked`. */
  async flushAll() {
    this.cancelScheduledSave();
    await this.persist();
    for (const documentRecord of this.store.documents) {
      if (this.isSafeToClose(documentRecord)) continue;
      try {
        if (documentRecord.error) throw documentRecord.error;
        await this.flushAndSync(documentRecord);
      } catch (error) {
        this.store.activeId = documentRecord.id;
        documentRecord.open = true;
        this.hooks.onBlocked(documentRecord);
        throw error;
      }
    }
    await this.persist();
  }

  /** `flush` saves everything, then `finish` closes the window. It stays open if anything fails. */
  async close(flush, finish) {
    if (this.closing) return;
    this.closing = true;
    this.hooks.onClosingChange(true);
    try {
      await flush();
      await finish();
    } finally {
      this.closing = false;
      this.hooks.onClosingChange(false);
    }
  }
}
