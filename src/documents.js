// ==> Section 1 - Document Identity <==
import { colorPreferences } from './colors.js';
import { normalizeDismissedPrompts } from './prompts.js';
import { folderBrowserState, folderPathKey, relocatedPath } from './folder-browser-model.js';
import { mergeThreeWay } from './diff.js';
import { normalizeLintSettings, normalizeRightPanelTab } from './lint/lint-config.js';
import { normalizeLinkSearchSettings } from './file-link-index.js';
import { normalizeLigaturesMode } from './ligatures.js';
import { normalizePreviewTabs } from './tab-strip-model.js';
import { normalizeLinkHoverPreviews } from './doc-excerpt.js';
import { normalizeCodeBlockWrap, normalizeCodeBlockMaxLines, DEFAULT_CODE_BLOCK_MAX_LINES } from './code-block-meta.js';
import { defaultSplitState, normalizeSplitState } from './split-panes-model.js';
export { normalizeLigaturesMode, normalizePreviewTabs, normalizeLinkHoverPreviews, normalizeCodeBlockWrap, normalizeCodeBlockMaxLines };
export function normalizeViewportWidth(value) { return value === 'full' || value === 'custom' ? value : 'page'; }
export const CUSTOM_WIDTH_RANGE = { min: 240, max: 10000 };
function editorFontPreferences(preferences) {
  const family = value => typeof value === 'string' && value.length <= 128 ? value.trim() : '';
  return { proseFont: family(preferences?.proseFont), sourceFont: family(preferences?.sourceFont) };
}
export function normalizeSidebarWidth(value) {
  return Number.isFinite(value) ? Math.max(210, Math.min(420, Math.round(value))) : 300;
}
export function normalizeRailWidth(value) {
  return Number.isFinite(value) ? Math.max(40, Math.min(72, Math.round(value))) : 48;
}
export function normalizeCustomWidth(value) {
  return Number.isInteger(value) && value >= CUSTOM_WIDTH_RANGE.min && value <= CUSTOM_WIDTH_RANGE.max ? value : 1000;
}
export function normalizeBBCodeTarget(value) { return value === 'steam' ? 'steam' : 'nexus'; }
export function normalizeOutlineMode(value) { return value === 'floating' || value === 'docked' ? value : 'off'; }
export function normalizeLineNumbers(value) { return value === true; }
export function normalizeAutoSyncMdbbcodeTxt(value) { return value === true; }
export function normalizeTabCloseButton(value) { return value === 'off' ? 'off' : 'hover'; }
export const FILE_ASSOCIATION_IDS = ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt'];
export function normalizeFileAssociations(value) {
  if (!Array.isArray(value)) return [];
  const allowed = new Set(FILE_ASSOCIATION_IDS);
  const picked = new Set();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const normalized = item.trim().toLowerCase();
    if (allowed.has(normalized)) picked.add(normalized);
  }
  return [...picked].sort();
}
export const UPDATE_MODES = ['manual', 'notify', 'download', 'auto'];
export function normalizeUpdateMode(value) { return UPDATE_MODES.includes(value) ? value : 'notify'; }
export function normalizeWhatsNewPreferences(value) {
  return {
    lastSeenVersion: typeof value?.lastSeenVersion === 'string' && value.lastSeenVersion.trim() ? value.lastSeenVersion.trim() : null,
    showAfterUpdate: value?.showAfterUpdate !== false,
  };
}
// How the Properties panel opens: `remember` restores the last collapsed state across documents and launches.
export const PROPERTIES_PANEL_BEHAVIORS = ['remember', 'expanded', 'collapsed'];
export function normalizePropertiesPanel(value) {
  const behavior = PROPERTIES_PANEL_BEHAVIORS.includes(value?.behavior) ? value.behavior : 'remember';
  return { behavior, collapsed: value?.collapsed === true };
}
export function propertiesPanelCollapsed(settings) {
  return settings.behavior === 'remember' ? settings.collapsed : settings.behavior === 'collapsed';
}
export function pathKey(path) { return folderPathKey(path); }
export function outputPath(path) { return path.replace(/\.(mdbbcode|md|markdown|txt)$/i, '.bbcode'); }
export function documentName(documentRecord) { return documentRecord.path?.split(/[\\/]/).at(-1) || documentRecord.name || 'Untitled'; }
export function createDocument(content = '') {
  return { id: crypto.randomUUID(), name: 'Untitled', path: null, content, savedContent: '', revision: null, mode: 'visual', open: true, preview: false, error: null, importedFrom: null };
}

// ==> Section 2 - Session And Import Recovery <==
export class DocumentStore {
  constructor(backend, onChange = () => {}, onExternalSync = () => {}) {
    this.backend = backend;
    this.onChange = onChange;
    this.onExternalSync = onExternalSync;
    this.documents = [];
    this.pendingImports = [];
    this.preferences = { ...colorPreferences(), ...editorFontPreferences(), dismissedPrompts: {}, findRegexSheet: false, linkSearch: normalizeLinkSearchSettings(), linkHoverPreviews: true, codeBlockWrap: true, codeBlockMaxLines: DEFAULT_CODE_BLOCK_MAX_LINES, tabCloseButton: 'hover', previewTabs: true, fileAssociations: [], ligatures: 'aesthetic', whatsNew: normalizeWhatsNewPreferences(), updateMode: 'notify' };
    this.viewportWidth = 'page';
    this.railWidth = normalizeRailWidth();
    this.sidebarWidth = normalizeSidebarWidth();
    this.customWidth = normalizeCustomWidth();
    this.formatMode = 'classic';
    this.bbcodeTarget = 'nexus';
    this.outlineMode = 'off';
    this.lineNumbers = false;
    this.autoSyncMdbbcodeTxt = false;
    this.rightPanelTab = 'outline';
    this.propertiesPanel = normalizePropertiesPanel();
    this.lint = normalizeLintSettings();
    this.folderBrowser = folderBrowserState();
    this.activeId = null;
    this.splitPanes = defaultSplitState();
    this.sessionQueue = Promise.resolve();
    this.saveQueues = new Map();
  }
  get active() { return this.documents.find(documentRecord => documentRecord.id === this.activeId); }
  async restore() {
    const session = await this.backend.loadSession();
    if (!session) return;
    if (!Array.isArray(session.documents) || ![1, 2].includes(session.version)) throw new Error('Unrecognized recovery data. Keep a copy of data/session.json before resetting it.');
    if (session.version === 1) {
      this.pendingImports = session.documents.filter(documentRecord => documentRecord.content).map(documentRecord => ({ id: documentRecord.id, name: documentName(documentRecord), path: documentRecord.path, content: documentRecord.content }));
      return;
    }
    this.preferences = { ...colorPreferences(session.preferences), ...editorFontPreferences(session.preferences), dismissedPrompts: normalizeDismissedPrompts(session.preferences?.dismissedPrompts), findRegexSheet: Boolean(session.preferences?.findRegexSheet), linkSearch: normalizeLinkSearchSettings(session.preferences?.linkSearch), linkHoverPreviews: normalizeLinkHoverPreviews(session.preferences?.linkHoverPreviews), codeBlockWrap: normalizeCodeBlockWrap(session.preferences?.codeBlockWrap), codeBlockMaxLines: normalizeCodeBlockMaxLines(session.preferences?.codeBlockMaxLines), tabCloseButton: normalizeTabCloseButton(session.preferences?.tabCloseButton), previewTabs: normalizePreviewTabs(session.preferences?.previewTabs), fileAssociations: normalizeFileAssociations(session.preferences?.fileAssociations), ligatures: normalizeLigaturesMode(session.preferences?.ligatures), whatsNew: normalizeWhatsNewPreferences(session.preferences?.whatsNew), updateMode: normalizeUpdateMode(session.preferences?.updateMode) };
    this.viewportWidth = normalizeViewportWidth(session.viewportWidth);
    this.railWidth = normalizeRailWidth(session.railWidth);
    this.sidebarWidth = normalizeSidebarWidth(session.sidebarWidth);
    this.customWidth = normalizeCustomWidth(session.customWidth);
    this.formatMode = ['extended', 'bbcode'].includes(session.formatMode) ? session.formatMode : 'classic';
    this.bbcodeTarget = normalizeBBCodeTarget(session.bbcodeTarget);
    this.outlineMode = normalizeOutlineMode(session.outlineMode);
    this.lineNumbers = normalizeLineNumbers(session.lineNumbers);
    this.autoSyncMdbbcodeTxt = normalizeAutoSyncMdbbcodeTxt(session.autoSyncMdbbcodeTxt);
    this.rightPanelTab = normalizeRightPanelTab(session.rightPanelTab);
    this.propertiesPanel = normalizePropertiesPanel(session.propertiesPanel);
    this.lint = normalizeLintSettings(session.lint);
    this.folderBrowser = folderBrowserState(session.folderBrowser);
    this.pendingImports = session.pendingImports || [];
    this.documents = session.documents.map(documentRecord => {
      const restored = { ...createDocument(), ...documentRecord, error: null };
      restored.preview = Boolean(restored.preview) && !restored.pinned && restored.content === restored.savedContent;
      // Old releases tracked automatic BBCode output. Its files are now independent exports.
      delete restored.outputError;
      delete restored.outputSource;
      delete restored.lastSync;
      delete restored.outputSync;
      return restored;
    });
    for (const documentRecord of this.documents.filter(documentRecord => documentRecord.path)) {
      try {
        const snapshot = await this.backend.readFile(documentRecord.path);
        if (this.backend.keepOpenedCopy) await this.keepOpenedCopy(documentRecord.path);
        if (documentRecord.content === documentRecord.savedContent || snapshot.content === documentRecord.content) Object.assign(documentRecord, snapshot, { savedContent: snapshot.content });
        else if (snapshot.revision !== documentRecord.revision) {
          const base = documentRecord.savedContent;
          const local = documentRecord.content;
          const merge = mergeThreeWay(base, local, snapshot.content);
          if (!merge.hasConflict) {
            documentRecord.content = merge.merged;
            documentRecord.savedContent = snapshot.content;
            documentRecord.revision = snapshot.revision;
            documentRecord.error = null;
            if (merge.kind === 'auto-merge') {
              documentRecord.lastSync = { kind: merge.kind, base, local, disk: snapshot.content, merged: merge.merged, stats: merge.stats };
            }
          } else {
            documentRecord.error = { kind: 'conflict', message: 'Recovered Markdown edits conflict with changes on disk. Review diff to resolve.' };
          }
        }
      } catch (error) { documentRecord.error = error; }
    }
    this.activeId = this.documents.find(documentRecord => documentRecord.id === session.activeId && documentRecord.open)?.id || this.documents.find(documentRecord => documentRecord.open)?.id || null;
    this.splitPanes = normalizeSplitState(session.splitPanes, this.documents);
    if (this.splitPanes.enabled) {
      const focusedId = this.splitPanes.panes[this.splitPanes.activePane]?.activeId;
      if (focusedId) this.activeId = focusedId;
    }
  }
  snapshot() {
    return {
      version: 2,
      preferences: {
        ...this.preferences,
        savedColors: (this.preferences.savedColors || []).map(entry => ({ ...entry })),
        dismissedPrompts: { ...this.preferences.dismissedPrompts },
        whatsNew: normalizeWhatsNewPreferences(this.preferences.whatsNew),
        updateMode: normalizeUpdateMode(this.preferences.updateMode),
      },
      viewportWidth: this.viewportWidth,
      railWidth: this.railWidth,
      sidebarWidth: this.sidebarWidth,
      customWidth: this.customWidth,
      formatMode: this.formatMode,
      bbcodeTarget: this.bbcodeTarget,
      outlineMode: this.outlineMode,
      lineNumbers: this.lineNumbers,
      autoSyncMdbbcodeTxt: this.autoSyncMdbbcodeTxt,
      rightPanelTab: this.rightPanelTab,
      propertiesPanel: { ...this.propertiesPanel },
      lint: structuredClone(this.lint),
      folderBrowser: structuredClone(this.folderBrowser),
      activeId: this.activeId,
      splitPanes: structuredClone(this.splitPanes),
      pendingImports: structuredClone(this.pendingImports),
      documents: this.documents.map(documentRecord => {
        const copy = { ...documentRecord, error: null };
        delete copy.lastSync; delete copy.canonicalPath; delete copy.outputSync;
        return copy;
      }),
    };
  }
  persist() {
    const snapshot = this.snapshot();
    this.sessionQueue = this.sessionQueue.catch(() => {}).then(() => this.backend.saveSession(snapshot));
    return this.sessionQueue;
  }
  /** Only Dev has this. A copy that can't be made never stops a file from opening. */
  async keepOpenedCopy(path) {
    await this.backend.keepOpenedCopy(path).catch(() => {});
  }
  add(content = '') {
    const documentRecord = createDocument(content);
    documentRecord.name = `Untitled ${this.documents.filter(documentRecord => !documentRecord.path).length + 1}`;
    this.documents.push(documentRecord);
    this.activeId = documentRecord.id;
    return documentRecord;
  }
  async open(path, { knownKind = null, snapshot = null, initialMode = 'visual' } = {}) {
    const allowedByExt = /\.(mdbbcode|md|markdown|txt)$/i.test(path);
    const allowedByKind = knownKind === 'markdown' || knownKind === 'txt';
    if (!allowedByExt && !allowedByKind) {
      throw new Error('Open a Markdown or text document, or use Import BBCode for an existing BBCode file.');
    }
    snapshot ??= await this.backend.readFile(path);
    if (this.backend.keepOpenedCopy) await this.keepOpenedCopy(snapshot.path);
    const existing = this.documents.find(documentRecord => (documentRecord.path && pathKey(documentRecord.path) === pathKey(snapshot.path)) || (snapshot.canonicalPath && (pathKey(documentRecord.canonicalPath) === pathKey(snapshot.canonicalPath) || pathKey(documentRecord.path) === pathKey(snapshot.canonicalPath)))); if (existing && snapshot.canonicalPath && !existing.canonicalPath) existing.canonicalPath = snapshot.canonicalPath;
    if (existing) { existing.open = true; this.activeId = existing.id; return existing; }
    const documentRecord = { ...createDocument(), ...snapshot, mode: initialMode, savedContent: snapshot.content };
    this.documents.push(documentRecord);
    this.activeId = documentRecord.id;
    return documentRecord;
  }
  renameDocumentPath(oldPath, newPath, isDir = false) {
    if (!oldPath) return false;
    let changed = false;
    for (const record of this.documents) {
      for (const field of ['path', 'importedFrom', 'suggestedPath']) {
        const next = relocatedPath(record[field], oldPath, newPath, isDir);
        if (next === record[field]) continue;
        record[field] = next;
        changed = true;
      }
    }
    if (changed) this.onChange();
    return changed;
  }

  // ==> Section 3 - Ordered Markdown Writes <==
  enqueue(documentRecord, operation) {
    const previousSave = this.saveQueues.get(documentRecord.id) || Promise.resolve();
    const nextSave = previousSave.catch(() => {}).then(operation);
    this.saveQueues.set(documentRecord.id, nextSave);
    return nextSave;
  }
  async flush(documentRecord) {
    return this.enqueue(documentRecord, async () => {
      if (documentRecord.error) throw documentRecord.error;
      if (!documentRecord.path || documentRecord.content === documentRecord.savedContent) return;
      const source = documentRecord.content;
      const base = documentRecord.savedContent ?? '';
      try {
        if (source !== documentRecord.savedContent) {
          try {
            const snapshot = await this.backend.saveFile(documentRecord.path, source, documentRecord.revision);
            documentRecord.revision = snapshot.revision;
            documentRecord.savedContent = source;
          } catch (saveError) {
            if (saveError?.kind !== 'conflict') throw saveError;
            let diskSnapshot;
            try {
              diskSnapshot = await this.backend.readFile(documentRecord.path);
            } catch (readError) {
              throw readError?.kind === 'missing' ? readError : saveError;
            }
            const latestLocal = documentRecord.content;
            const latestBase = documentRecord.savedContent ?? base;
            const merge = mergeThreeWay(latestBase, latestLocal, diskSnapshot.content);
            if (merge.hasConflict) {
              throw { kind: 'conflict', message: 'The Markdown file changed outside the editor with conflicting edits. Review diff to resolve.' };
            }
            const savedSnapshot = merge.merged === diskSnapshot.content
              ? diskSnapshot
              : await this.backend.saveFile(documentRecord.path, merge.merged, diskSnapshot.revision);
            if (documentRecord.content === latestLocal) {
              documentRecord.content = merge.merged;
            } else {
              const postSaveMerge = mergeThreeWay(latestLocal, documentRecord.content, savedSnapshot.content);
              documentRecord.content = postSaveMerge.hasConflict ? documentRecord.content : postSaveMerge.merged;
            }
            documentRecord.revision = savedSnapshot.revision;
            documentRecord.savedContent = savedSnapshot.content;
            documentRecord.error = null;
            const changedLocal = documentRecord.content !== latestLocal;
            if (changedLocal) {
              documentRecord.lastSync = { kind: merge.kind, base: latestBase, local: latestLocal, disk: diskSnapshot.content, merged: documentRecord.content, stats: merge.stats };
            }
            this.onExternalSync(documentRecord, { status: 'merged', kind: merge.kind, changedLocal, needsWrite: documentRecord.content !== savedSnapshot.content });
          }
        }
      } catch (error) { documentRecord.error = error; throw error; }
      finally { this.onChange(); }
    });
  }
  async saveAs(documentRecord, path, expectedRevision = null) {
    if (!/\.(mdbbcode|md|markdown|txt)$/i.test(path)) throw new Error('The editable original must be a Markdown or text file.');
    if (this.documents.some(otherDocument => otherDocument.id !== documentRecord.id && pathKey(otherDocument.path) === pathKey(path))) throw new Error('That Markdown file is already open in another tab.');
    if (pathKey(documentRecord.path) === pathKey(path)) return this.flush(documentRecord);
    return this.enqueue(documentRecord, async () => {
      const source = documentRecord.content;
      const snapshot = await this.backend.saveFile(path, source, expectedRevision);
      Object.assign(documentRecord, { path: snapshot.path, revision: snapshot.revision, savedContent: source, error: null, lastSync: null });
      this.onChange();
    });
  }

  // ==> Section 4 - External Source Changes <==
  async checkExternal(documentRecord) {
    if (!documentRecord?.path) return { status: 'unchanged' };
    let outcome = { status: 'unchanged' };
    let changed = false;
    await this.enqueue(documentRecord, async () => {
      if (documentRecord.error && documentRecord.error.kind !== 'missing') { outcome = { status: 'error' }; return; }
      try {
        const snapshot = await this.backend.readFile(documentRecord.path);
        if (snapshot.revision === documentRecord.revision) {
          if (documentRecord.error !== null) changed = true;
          documentRecord.error = null;
          return;
        }
        const base = documentRecord.savedContent ?? '';
        const local = documentRecord.content;
        if (snapshot.content === local) {
          changed = true;
          documentRecord.revision = snapshot.revision;
          documentRecord.savedContent = snapshot.content;
          documentRecord.error = null;
          return;
        }
        const merge = mergeThreeWay(base, local, snapshot.content);
        if (!merge.hasConflict) {
          const changedLocal = merge.merged !== local;
          const needsWrite = merge.merged !== snapshot.content;
          documentRecord.content = merge.merged;
          documentRecord.revision = snapshot.revision;
          documentRecord.savedContent = snapshot.content;
          documentRecord.error = null;
          if (changedLocal) {
            documentRecord.lastSync = { kind: merge.kind, base, local, disk: snapshot.content, merged: merge.merged, stats: merge.stats };
          }
          outcome = { status: 'merged', kind: merge.kind, changedLocal, needsWrite };
          changed = true;
          this.onExternalSync(documentRecord, outcome);
        } else {
          documentRecord.error = { kind: 'conflict', message: 'The Markdown file changed outside the editor with conflicting edits. Review diff to resolve.' };
          outcome = { status: 'conflict' };
          changed = true;
        }
      } catch (error) {
        if (documentRecord.error !== error && documentRecord.error?.message !== error?.message) changed = true;
        documentRecord.error = error;
        outcome = { status: 'error', error };
      }
    });
    if (changed) this.onChange();
    return outcome;
  }
}
