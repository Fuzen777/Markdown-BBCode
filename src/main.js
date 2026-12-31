// ==> Section 1 - Application Services <==
import { keepLineEndings } from './line-endings.js';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open, save } from '@tauri-apps/plugin-dialog';
import { DocumentStore, documentName, pathKey, outputPath, normalizeRailWidth, normalizeSidebarWidth, normalizeViewportWidth, normalizeBBCodeTarget, normalizeOutlineMode, normalizeLineNumbers, normalizeAutoSyncMdbbcodeTxt, normalizePropertiesPanel, normalizeTabCloseButton, normalizePreviewTabs, normalizeFileAssociations, normalizeLinkHoverPreviews, normalizeCodeBlockWrap, normalizeCodeBlockMaxLines, normalizeLigaturesMode, normalizeWhatsNewPreferences, normalizeUpdateMode, propertiesPanelCollapsed } from './documents.js';
import { isMarkdownPreviewTarget, extractDocExcerpt } from './doc-excerpt.js';
import { computeTabFolderHints, resolvePreviewOpenPlan, wheelScrollDelta } from './tab-strip-model.js';
import { clampSplitRatio, otherPaneSide, complementarySplitMode, normalizeSplitState, paneMode, setPaneMode, isSameDocumentInBothPanes, paneForDocument, addDocToPane, splitPaneWithDoc, moveTabBetweenPanes, reorderTabInPane, closeTabInPane, swapSplitPanes, closeSplit } from './split-panes-model.js';
import { createWhatsNewController } from './whats-new.js';
import { createUpdaterController } from '@fuzen/ui/tauri/vanilla';
// Settings dialog, rule browser and project config discovery are dynamically imported on demand.
import { MarkdownEditor } from './visual-editor.js';
import { documentToBBCodeWithWarnings, hasDocumentContent, isMdbbcode, readDocumentSource, readBBCodeLintProperty, withBBCodeLintProperty, readLintDisableProperty, withLintDisableProperty, saveAsDialogFilters } from './document-format.js';
import { syncDocumentOutputs, resolveSyncTargets } from './sync-output.js';
import { readExplicitBBCodeFormat, isFormatFeatureVisible, syncToolbarDividers } from './format-capabilities.js';
import { importBBCode } from './bbcode-import.js';
import { ColorPicker } from './color-picker.js';
import { renderColorSwatches } from './color-swatches.js';
import { upsertSavedColor, removeSavedColor } from './colors.js';
import { FindReplaceController } from './find-replace.js';
import { TableGridPicker } from './table-controls.js';
import { DocumentOutline, extractOutlineHeadings, jumpToOutlineHeading, jumpToHeadingAndExpand } from './outline.js';
import { extractMarkdownHeadings, enrichOutlineHeadings, parseLinkAnchor, matchHeadingTargets, filterHeadingSuggestions, slugifyHeading } from './heading-links.js';
import { LintPanel } from './lint/lint-panel.js';
import { LintController } from './lint/lint-controller.js';
import { normalizeLintSettings, presetConfigSync, loadPresetConfig, resolveBaseLintConfig, withFileTypeOverrides, withDisabledRules, BBCODE_WARNINGS_MAX_KB, BBCODE_SCOPES, bbcodeScopeDefault, bbcodeWarningsActive } from './lint/lint-config.js';
import { applyEdit, diffEdit } from './lint/lint-engine.js';
import { sourceUnits, editingUnit, mappedOffset, ownsOffset } from './lint/lint-editing-block.js';
import { DISMISSABLE_PROMPTS, normalizeDismissedPrompts } from './prompts.js';
import { FolderBrowser } from './folder-browser.js';
import { DiffDialog } from './diff-dialog.js';
import { detectTextFormat, normalizeFolderPath, parentDirectory, folderLabel, isPathInsideRoot, addRecentFolder, relocatedPath } from './folder-browser-model.js';
import { shortcutKey, isTurnIntoShortcut, isSettingsShortcut, isAddPropertyShortcut, isPlainPasteShortcut, isSplitEditorShortcut, isFocusOtherPaneShortcut } from './shortcuts.js';
import { installContextMenuGuard } from './context-menu.js';
import { openPopupMenu } from './popup-menu.js';
import { NEXUS_FONTS } from './fonts.js';
import { installTitleBar, waitForNativeTheme } from './title-bar.js';
import { installReorderDrag } from './reorder-drag.js';
import { markdownToBBCode } from './markdown.js';
import { getToastHost, showToast } from './toasts.js';
import { createCustomWidthStepper } from './custom-width-stepper.js';
import { hiddenDrafts, removeDocuments, restoreDocuments } from './drafts.js';
import { FileLinkIndex, normalizeLinkSearchSettings, linkTitleFromFile, resolveLocalLinkPath, resolveWikiLinkTarget } from './file-link-index.js';
import { TabHistoryStore } from './tab-history.js';
import { documentCrumbs, documentStatsText } from './document-chrome.js';
import { installHeadingAnchor } from './heading-anchor.js';
import '@fuzen/ui/styles.css';
import './style.css';
import { initializeIcons, setButtonIcon, createIcon } from './icons.js';

initializeIcons();

const elements = Object.fromEntries([...document.querySelectorAll('[id]')].map(element => [element.id, element]));
const backend = {
  readFile: path => invoke('read_file', { path }),
  saveFile: (path, content, expectedRevision) => invoke('save_file', { path, content, expectedRevision }),
  loadSession: () => invoke('load_session'),
  saveSession: session => invoke('save_session', { session }),
  pathInfo: path => invoke('path_info', { path }),
  listDirectory: (path, showAll = false, keep = []) => invoke('list_directory', { path, showAll, keep }),
  searchDirectory: (root, query, maxResults = 100) => invoke('search_directory', { root, query, maxResults }),
  indexWorkspaceFiles: (roots, maxDepth = 5, maxFiles = 5000) => invoke('index_workspace_files', { roots, maxDepth, maxFiles }),
  createFile: (path, content = '') => invoke('create_file', { path, content }),
  createDirectory: path => invoke('create_directory', { path }),
  renamePath: (oldPath, newPath) => invoke('rename_path', { oldPath, newPath }),
  deletePath: path => invoke('delete_path', { path }),
  fetchRemoteImage: url => invoke('fetch_remote_image', { url }),
  revealInExplorer: path => invoke('reveal_in_explorer', { path }),
  runtimeInfo: () => invoke('app_runtime_info'),
  getThemePreference: () => invoke('get_theme_preference'),
  setThemePreference: theme => invoke('set_theme_preference', { theme }),
  loadStylePresets: () => invoke('load_style_presets'),
  saveStylePresets: presets => invoke('save_style_presets', { presets }),
  setUpdaterBusy: busy => invoke('set_updater_busy', { busy }),
  openDataFolder: () => invoke('open_data_folder'),
  moveDataLocation: toLocal => invoke('move_data_location', { toLocal }),
  getFileAssociationsStatus: selectedIds => invoke('get_file_associations_status', { selectedIds }),
  applyFileAssociations: selectedIds => invoke('apply_file_associations', { selectedIds }),
  openDefaultApps: () => invoke('open_default_apps'),
};
const store = new DocumentStore(backend, render, handleExternalSync);
let editor;
let ensurePaneEditor = null;
const panes = {
  left: { side: 'left', editor: null, baselineValue: '', loadedDocId: null, loadedMode: null, lastTabsSignature: '', pendingTabRender: false, deferredCaptureTimer: null },
  right: { side: 'right', editor: null, baselineValue: '', loadedDocId: null, loadedMode: null, lastTabsSignature: '', pendingTabRender: false, deferredCaptureTimer: null },
};
let syncingSibling = false;
let siblingSyncTimer = null;
let pendingSiblingSync = null;
let splitScrollSyncFrom = null;
let splitScrollSyncTimer = null;
let titleAlignObserver = null;
let pendingTitleAlignRaf = false;
let activeViewMenuWrap = null;
let fileLinkIndex = null;
let colorPicker;
let findReplace;
let documentOutline;
let lintPanel;
let lintController;
let settingsDialog = null;
let shortcutsDialog = null;
let commandPalette = null;
let stylePresetsModule = null;
// Applied natively before the window shows (appearance.json); only read once Settings opens.
let themePreference = null;
let fileAssociationsStatus = null;
let titleBar = null;
let projectConfigFinder = null;
let projectLintState = null;
let activeBaseLintConfig = presetConfigSync('app');
let lintConfigToken = 0;
let lintMarkers = null;
let lintMarkersLoading = null;
let bbcodeController;
let markdownlintResult = null;
let editingSession = null;
let selectionUpdateQueued = false;
let bbcodeResult = null;
let folderBrowser;
let diffDialog;
let draftsPanel = null;
let previewOpen = false;
let previewMeta = { blockOffsets: [], totalLines: 1 };
let previewWorker = null;
let latestPreview = null;
let runningPreview = null;
let scrollSyncSource = null;
let scrollSyncTimer;
let baselineValue = '';
let loadingDocument = false;
let recoveryTimer;
let autosaveTimer;
let globalError = '';
let safetyNotice = '';
let closingWindow = false;
let actionQueue = Promise.resolve();
let showAllFormatting = false;
let trackedFormatDocId = null;
let trackedExplicitFormat = null;
let drainingPendingPaths = false;
let drainPendingPathsAgain = false;
let deferredCaptureTimer = null;
let lastEditTimestamp = 0;
let cachedWordSource = null;
let cachedWordCount = 0;
let statsUpdateQueued = false;
const closedTabs = [];
const tabActivationHistory = [];
const tabHistoryStore = new TabHistoryStore();
const syncQueues = new Map();
const MAX_EXCERPT_CACHE = 64;
const linkExcerptCache = new Map();
let loadedHistoryDocId = null;

function clearLinkExcerptCache() {
  linkExcerptCache.clear();
}

function recordTabActivation(documentId) {
  if (!documentId) return;
  const existing = tabActivationHistory.indexOf(documentId);
  if (existing >= 0) tabActivationHistory.splice(existing, 1);
  tabActivationHistory.push(documentId);
}
let startupComplete = false;
let runtimeInfo = { version: '0.3.3', isPortable: true, executablePath: '' };
let updaterController = null;
let updaterSnapshot = null;
let installingUpdate = false;
let manualCheckDone = false;
let lastUpdaterBusy = null;
let whatsNew = null;

function isUpdaterBusy() {
  return Boolean(
    closingWindow
    || installingUpdate
    || globalError
    || anyDialogOpen()
    || store.documents.some(documentRecord => Boolean(documentRecord.error) || (documentRecord.path && documentRecord.content !== documentRecord.savedContent)),
  );
}

function syncUpdaterBusy() {
  if (!startupComplete) return;
  const busy = isUpdaterBusy();
  if (busy === lastUpdaterBusy) return;
  lastUpdaterBusy = busy;
  void backend.setUpdaterBusy(busy).catch(() => {});
}

function errorMessage(error) { return error?.message || String(error); }

function runAction(action) {
  actionQueue = actionQueue.then(action).catch(error => { globalError = errorMessage(error); render(); });
  return actionQueue;
}

async function persist() {
  try { await store.persist(); }
  catch (error) { globalError = `Recovery could not be saved: ${errorMessage(error)}`; render(); throw error; }
}

function anyDialogOpen() {
  return Boolean(
    elements['choice-dialog']?.open
    || elements['color-dialog']?.open
    || elements['image-dialog']?.open
    || elements['diff-dialog']?.open
    || elements['settings-dialog']?.open
    || elements['command-palette']?.open
    || elements['shortcuts-dialog']?.open
    || document.querySelector('.fui-backdrop')
  );
}

function activePaneSide() {
  return store.splitPanes?.enabled && store.splitPanes.activePane === 'right' ? 'right' : 'left';
}

function paneElements(side) {
  if (side === 'right') {
    return {
      surface: elements['editor-secondary'],
      tabs: elements['tabs-right'],
      tabsWrap: elements['title-tabs-right'],
      newBtn: elements['new-right'],
      path: elements['document-path-right'],
      modeVisual: elements['visual-right'],
      modeHybrid: elements['hybrid-right'],
      modeSource: elements['source-right'],
      syncScrollBtn: elements['split-sync-scroll-right'],
      viewWrap: elements['view-menu-wrap-right'],
      viewToggle: elements['view-menu-toggle-right'],
      visual: elements['visual-editor-right'],
      hybrid: elements['hybrid-editor-right'],
      hybridBlocks: elements['hybrid-blocks-right'],
      sourceWrap: elements['source-editor-wrap-right'],
    };
  }
  return {
    surface: elements['editor-primary'],
    tabs: elements.tabs,
    tabsWrap: elements['title-tabs-left'],
    newBtn: elements.new,
    path: elements['document-path'],
    modeVisual: elements.visual,
    modeHybrid: elements.hybrid,
    modeSource: elements.source,
    syncScrollBtn: elements['split-sync-scroll-left'],
    viewWrap: elements['view-menu-wrap'],
    viewToggle: elements['view-menu-toggle'],
    visual: elements['visual-editor'],
    hybrid: elements['hybrid-editor'],
    hybridBlocks: elements['hybrid-blocks'],
    sourceWrap: elements['source-editor-wrap'],
  };
}

function docById(id) {
  return id ? (store.documents.find(documentRecord => documentRecord.id === id) || null) : null;
}

function paneActiveDoc(side = activePaneSide()) {
  const id = store.splitPanes?.panes?.[side]?.activeId;
  return docById(id) || (side === activePaneSide() ? store.active : null);
}

function editorScrollerFor(targetEditor, side = activePaneSide()) {
  if (!targetEditor) return null;
  const dom = paneElements(side);
  if (targetEditor.mode === 'visual') return dom.visual;
  if (targetEditor.mode === 'hybrid') return dom.hybrid;
  return targetEditor.sourceElement.scroller;
}

function flushSiblingSync() {
  if (!pendingSiblingSync) return;
  const { sourceSide, docId } = pendingSiblingSync;
  clearTimeout(siblingSyncTimer);
  siblingSyncTimer = null;
  pendingSiblingSync = null;
  if (!store.splitPanes?.enabled) return;
  const siblingSide = otherPaneSide(sourceSide);
  const siblingPane = panes[siblingSide];
  if (!siblingPane?.editor || store.splitPanes.panes[siblingSide].activeId !== docId) return;
  const doc = docById(docId);
  if (!doc) return;
  syncingSibling = true;
  try {
    siblingPane.editor.syncMirrorContent(doc.content);
    siblingPane.baselineValue = siblingPane.editor.val();
  } finally {
    syncingSibling = false;
  }
}

function scheduleSiblingSync(sourceSide, docId, delay = 150) {
  if (!store.splitPanes?.enabled) return;
  const siblingSide = otherPaneSide(sourceSide);
  if (store.splitPanes.panes[siblingSide].activeId !== docId) return;
  pendingSiblingSync = { sourceSide, docId };
  clearTimeout(siblingSyncTimer);
  if (delay <= 0) {
    flushSiblingSync();
    return;
  }
  siblingSyncTimer = setTimeout(() => flushSiblingSync(), delay);
}

function handleExternalSync(documentRecord, info) {
  if (!documentRecord) return;
  const activeSide = activePaneSide();
  if (documentRecord.id === store.activeId && info.changedLocal) {
    const historyEntry = tabHistoryStore.get(documentRecord.id);
    if (historyEntry && baselineValue && baselineValue !== documentRecord.content) {
      historyEntry.stack.record({ content: baselineValue, selectionStart: 0, selectionEnd: 0, scrollTop: 0 }, documentRecord.content, { force: true });
      historyEntry.hybrid = null;
      loadedHistoryDocId = null;
    }
    const scroller = activeEditorScroller();
    const scrollTop = scroller?.scrollTop ?? 0;
    const isSource = editor.sourceMode();
    const { selectionStart, selectionEnd } = editor.sourceElement;
    const wasFocused = isSource && editor.sourceElement.hasFocus();
    showDocument();
    const shownScroller = activeEditorScroller();
    if (shownScroller) shownScroller.scrollTop = scrollTop;
    if (wasFocused && editor.sourceMode()) {
      editor.sourceElement.focus();
      editor.sourceElement.setSelectionRange(selectionStart, selectionEnd);
    }
  }
  if (store.splitPanes?.enabled && info.changedLocal) {
    const siblingSide = otherPaneSide(activeSide);
    const siblingPane = panes[siblingSide];
    if (siblingPane?.editor && store.splitPanes.panes[siblingSide].activeId === documentRecord.id) {
      syncingSibling = true;
      try {
        siblingPane.editor.syncMirrorContent(documentRecord.content);
        siblingPane.baselineValue = siblingPane.editor.val();
      } finally {
        syncingSibling = false;
      }
    }
  }
  if (info.needsWrite) {
    void store.flush(documentRecord).then(() => persist()).catch(() => {});
  } else {
    void persist().catch(() => {});
  }
  render();
}

// ==> Section 2 - Editor And Tab Rendering <==
function isWhitespaceChar(code) {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 11 || code === 12 || code === 160 || code === 0xfeff;
}

function countWords(source) {
  if (typeof source !== 'string' || !source) return 0;
  if (source === cachedWordSource) return cachedWordCount;
  let bodyStart = 0;
  if (source.startsWith('---')) {
    const firstNl = source.indexOf('\n');
    if (firstNl > 0 && /^---[ \t]*\r?$/.test(source.slice(0, firstNl))) {
      let cursor = firstNl + 1;
      while (cursor < source.length) {
        const nl = source.indexOf('\n', cursor);
        const lineEnd = nl < 0 ? source.length : nl;
        const line = source.slice(cursor, lineEnd > cursor && source[lineEnd - 1] === '\r' ? lineEnd - 1 : lineEnd);
        if (/^---[ \t]*$/.test(line)) {
          bodyStart = nl < 0 ? source.length : nl + 1;
          break;
        }
        if (nl < 0) break;
        cursor = nl + 1;
      }
    }
  }
  cachedWordSource = source;
  cachedWordCount = countWordsFrom(source, bodyStart);
  return cachedWordCount;
}

function countWordsFrom(source, start = 0) {
  let words = 0;
  let inWord = false;
  for (let i = start; i < source.length; i++) {
    const code = source.charCodeAt(i);
    const space = code <= 160 ? isWhitespaceChar(code) : /\s/.test(source[i]);
    if (space) {
      inWord = false;
    } else if (!inWord) {
      inWord = true;
      words++;
    }
  }
  return words;
}

function renderDocumentStats() {
  const activeDocument = store.active;
  if (!activeDocument) { elements['document-stats'].textContent = ''; return; }
  const selected = loadingDocument ? '' : editor.selectedText();
  elements['document-stats'].textContent = documentStatsText(
    { words: countWords(activeDocument.content), characters: activeDocument.content.length },
    selected ? { words: countWordsFrom(selected), characters: selected.length } : null,
  );
}

// Selection changes arrive several times per keystroke or drag step; one count per frame is enough.
function queueDocumentStats() {
  if (statsUpdateQueued) return;
  statsUpdateQueued = true;
  requestAnimationFrame(() => {
    statsUpdateQueued = false;
    renderDocumentStats();
  });
}

function renderPaneDocumentPath(side) {
  const dom = paneElements(side);
  const host = dom.path;
  if (!host) return;
  const record = paneActiveDoc(side);
  const path = record?.path?.replace(/^\\\\\?\\/, '');
  const crumbs = path ? documentCrumbs(path, store.folderBrowser.rootPath) : null;
  const signature = JSON.stringify(crumbs);
  if (host.dataset.crumbs === signature) return;
  host.dataset.crumbs = signature;
  if (!crumbs) { host.textContent = 'Recoverable Markdown Draft — Save To Choose A File'; return; }
  const parts = [];
  const addButton = (label, tooltip, onClick) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'document-crumb';
    button.textContent = label;
    button.dataset.tooltip = tooltip;
    button.onclick = onClick;
    parts.push(button);
    return button;
  };
  const focusFolder = folder => runAction(() => folderBrowser.focusFolder(folder.path));
  if (crumbs.first) addButton(crumbs.first.name, crumbs.first.path, () => focusFolder(crumbs.first));
  if (crumbs.hidden.length) {
    const more = addButton('…', 'Show Hidden Folders', () => {
      const { left, bottom } = more.getBoundingClientRect();
      openPopupMenu(left, bottom + 4, crumbs.hidden.map(folder => ({ icon: 'folder', label: folder.name, action: () => focusFolder(folder) })));
    });
    more.setAttribute('aria-label', 'Show Hidden Folders');
    more.setAttribute('aria-haspopup', 'menu');
  }
  if (crumbs.parent) addButton(crumbs.parent.name, crumbs.parent.path, () => focusFolder(crumbs.parent));
  const name = document.createElement('span');
  name.className = 'document-crumb-current';
  name.textContent = crumbs.name;
  name.dataset.tooltip = path;
  parts.push(name);
  host.replaceChildren(...parts.flatMap((part, index) => {
    if (!index) return [part];
    const separator = document.createElement('span');
    separator.className = 'document-crumb-separator';
    separator.setAttribute('aria-hidden', 'true');
    separator.textContent = '›';
    return [separator, part];
  }));
}

function renderDocumentPath() {
  renderPaneDocumentPath('left');
  if (store.splitPanes?.enabled) renderPaneDocumentPath('right');
}

function updateBBCodePreview() {
  elements['bbcode-preview-pane'].hidden = !previewOpen;
  elements['preview-resizer'].hidden = !previewOpen;
  elements['preview-resizer'].setAttribute('aria-orientation', window.innerWidth <= 840 ? 'horizontal' : 'vertical');
  elements['preview-bbcode'].setAttribute('aria-pressed', String(previewOpen));
  if (!previewOpen || !store.active) {
    previewWorker?.terminate();
    previewWorker = latestPreview = runningPreview = null;
    return;
  }
  const { id, path, content } = store.active;
  const target = normalizeBBCodeTarget(store.bbcodeTarget);
  if (latestPreview?.id === id && latestPreview.path === path && latestPreview.content === content && latestPreview.target === target) return;
  if (latestPreview?.id !== id || latestPreview.target !== target) {
    elements['bbcode-preview-output'].value = '';
    elements['bbcode-preview-notes'].hidden = true;
    previewMeta = { blockOffsets: [], totalLines: 1 };
  }
  latestPreview = { id, path, content, target };
  if (runningPreview) return;
  try {
    if (!previewWorker) {
      previewWorker = new Worker(new URL('./preview-worker.js', import.meta.url), { type: 'module', name: 'bbcode-preview' });
      previewWorker.onmessage = ({ data }) => {
        if (runningPreview !== latestPreview) { sendLatestPreview(); return; }
        runningPreview = null;
        displayPreview(data);
      };
      previewWorker.onerror = event => {
        previewWorker?.terminate();
        previewWorker = runningPreview = latestPreview = null;
        displayPreview({ error: event.message || 'The preview worker stopped.' });
      };
    }
    sendLatestPreview();
  } catch (error) {
    runningPreview = latestPreview = null;
    displayPreview({ error: errorMessage(error) });
  }
}

function sendLatestPreview() {
  runningPreview = latestPreview;
  previewWorker.postMessage(runningPreview);
}

function displayPreview({ result, error }) {
  if (result) {
    elements['bbcode-preview-output'].value = result.bbcode;
    elements['bbcode-preview-notes'].textContent = result.warnings.join('\n');
    elements['bbcode-preview-notes'].hidden = result.warnings.length === 0;
    elements['bbcode-preview-notes'].classList.remove('error');
    previewMeta = { blockOffsets: result.blockOffsets || [], totalLines: result.totalLines || 1 };
    // A scroll during conversion may have had no preview content to scroll yet.
    if (activeEditorScroller().scrollTop > 0) syncScrollFromEditor();
  } else {
    elements['bbcode-preview-output'].value = '';
    elements['bbcode-preview-notes'].textContent = errorMessage(error);
    elements['bbcode-preview-notes'].hidden = false;
    elements['bbcode-preview-notes'].classList.add('error');
    previewMeta = { blockOffsets: [], totalLines: 1 };
  }
}

function toggleBBCodePreview(forceOpen) {
  previewOpen = forceOpen === undefined ? !previewOpen : Boolean(forceOpen);
  if (previewOpen) capture();
  updateBBCodePreview();
}

function activeEditorScroller() {
  return editorScrollerFor(editor, activePaneSide());
}

function activeEditorBlockElements() {
  const dom = paneElements(activePaneSide());
  if (editor.mode === 'visual') return [...dom.visual.querySelectorAll('.tiptap > *')];
  if (editor.mode === 'hybrid') return [...dom.hybrid.querySelectorAll('.hybrid-block:not(.blank-block)')];
  return [];
}

function lockSplitScrollSync(side) {
  splitScrollSyncFrom = side;
  clearTimeout(splitScrollSyncTimer);
  splitScrollSyncTimer = setTimeout(() => { splitScrollSyncFrom = null; }, 60);
}

function syncScrollBetweenPanes(fromSide) {
  if (!isSameDocumentInBothPanes(store.splitPanes) || !store.splitPanes.syncScroll) return;
  const toSide = otherPaneSide(fromSide);
  if (splitScrollSyncFrom === toSide) return;
  const fromScroller = editorScrollerFor(panes[fromSide].editor, fromSide);
  const toScroller = editorScrollerFor(panes[toSide].editor, toSide);
  if (!fromScroller || !toScroller) return;
  const fromMax = Math.max(0, fromScroller.scrollHeight - fromScroller.clientHeight);
  const toMax = Math.max(0, toScroller.scrollHeight - toScroller.clientHeight);
  if (fromMax === 0 || toMax === 0) return;
  lockSplitScrollSync(fromSide);
  if (fromScroller.scrollTop <= 1) { toScroller.scrollTop = 0; return; }
  if (fromScroller.scrollTop >= fromMax - 1) { toScroller.scrollTop = toMax; return; }
  toScroller.scrollTop = (fromScroller.scrollTop / fromMax) * toMax;
}

function lockScrollSync(source) {
  scrollSyncSource = source;
  clearTimeout(scrollSyncTimer);
  scrollSyncTimer = setTimeout(() => { scrollSyncSource = null; }, 60);
}

function syncScrollFromEditor() {
  if (!previewOpen || scrollSyncSource === 'preview' || !editor) return;
  const scroller = activeEditorScroller();
  const preview = elements['bbcode-preview-output'];
  const editorMax = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const previewMax = Math.max(0, preview.scrollHeight - preview.clientHeight);
  if (editorMax === 0 || previewMax === 0) return;
  lockScrollSync('editor');
  if (scroller.scrollTop <= 1) { preview.scrollTop = 0; return; }
  if (scroller.scrollTop >= editorMax - 1) { preview.scrollTop = previewMax; return; }
  const blocks = activeEditorBlockElements();
  if (blocks.length === previewMeta.blockOffsets.length && blocks.length > 0) {
    const scrollerRect = scroller.getBoundingClientRect();
    let targetIndex = blocks.length - 1;
    let fraction = 0;
    for (let index = 0; index < blocks.length; index++) {
      const rect = blocks[index].getBoundingClientRect();
      const top = rect.top - scrollerRect.top + scroller.scrollTop;
      const bottom = rect.bottom - scrollerRect.top + scroller.scrollTop;
      if (bottom > scroller.scrollTop) {
        targetIndex = index;
        fraction = Math.max(0, Math.min(1, (scroller.scrollTop - top) / Math.max(1, rect.height)));
        break;
      }
    }
    const anchor = previewMeta.blockOffsets[targetIndex];
    const line = anchor.startLine + fraction * Math.max(1, anchor.endLine - anchor.startLine);
    const contentHeight = Math.max(1, preview.scrollHeight - 28);
    preview.scrollTop = Math.max(0, Math.min(previewMax, (line / Math.max(1, previewMeta.totalLines)) * contentHeight));
    return;
  }
  preview.scrollTop = (scroller.scrollTop / editorMax) * previewMax;
}

function syncScrollFromPreview() {
  if (!previewOpen || scrollSyncSource === 'editor' || !editor) return;
  const scroller = activeEditorScroller();
  const preview = elements['bbcode-preview-output'];
  const editorMax = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const previewMax = Math.max(0, preview.scrollHeight - preview.clientHeight);
  if (editorMax === 0 || previewMax === 0) return;
  lockScrollSync('preview');
  if (preview.scrollTop <= 1) { scroller.scrollTop = 0; return; }
  if (preview.scrollTop >= previewMax - 1) { scroller.scrollTop = editorMax; return; }
  const blocks = activeEditorBlockElements();
  if (blocks.length === previewMeta.blockOffsets.length && blocks.length > 0) {
    const contentHeight = Math.max(1, preview.scrollHeight - 28);
    const line = Math.max(0, Math.min(previewMeta.totalLines, (preview.scrollTop / contentHeight) * previewMeta.totalLines));
    let targetIndex = blocks.length - 1;
    let fraction = 1;
    for (let index = 0; index < previewMeta.blockOffsets.length; index++) {
      const anchor = previewMeta.blockOffsets[index];
      if (anchor.endLine > line) {
        targetIndex = index;
        fraction = line <= anchor.startLine ? 0 : Math.max(0, Math.min(1, (line - anchor.startLine) / Math.max(1, anchor.endLine - anchor.startLine)));
        break;
      }
    }
    const scrollerRect = scroller.getBoundingClientRect();
    const rect = blocks[targetIndex].getBoundingClientRect();
    const top = rect.top - scrollerRect.top + scroller.scrollTop;
    scroller.scrollTop = Math.max(0, Math.min(editorMax, top + fraction * Math.max(1, rect.height)));
    return;
  }
  scroller.scrollTop = (preview.scrollTop / previewMax) * editorMax;
}

function selectedSearchText() {
  if (!editor || elements['find-bar'].contains(document.activeElement)) return undefined;
  if (editor.mode === 'visual' && editor.editor) {
    const { from, to, empty } = editor.editor.state.selection;
    return empty ? '' : editor.editor.state.doc.textBetween(from, to, '\n');
  }
  if (editor.mode === 'hybrid' && editor.hybridView?.code) {
    const { from, to, empty } = editor.hybridView.code.state.selection.main;
    return empty ? '' : editor.hybridView.code.state.doc.sliceString(from, to);
  }
  if (editor.sourceMode()) return editor.sourceElement.selectedText();
  return '';
}

function activeExplicitBBCodeFormat() {
  return store.active ? readExplicitBBCodeFormat(store.active.content, store.active.path) : null;
}

function formattingMode() {
  return activeExplicitBBCodeFormat() || (store.formatMode === 'bbcode' ? store.bbcodeTarget : store.formatMode);
}

function syncFormatFilterState() {
  const docId = store.active?.id ?? null;
  const explicitFormat = formattingMode();
  if (docId !== trackedFormatDocId || explicitFormat !== trackedExplicitFormat) {
    showAllFormatting = false;
    trackedFormatDocId = docId;
    trackedExplicitFormat = explicitFormat;
  }
  return {
    explicitFormat,
    effectiveFormat: showAllFormatting ? null : explicitFormat,
  };
}

function renderFormatCapabilities(state) {
  const { explicitFormat, effectiveFormat } = syncFormatFilterState();
  const toolbar = elements['format-toolbar'];
  if (toolbar) {
    for (const button of toolbar.querySelectorAll('[data-format]')) {
      button.hidden = !isFormatFeatureVisible(effectiveFormat, button.dataset.format);
    }
    const colorControl = elements['apply-color']?.closest('.color-control');
    const colorVisible = isFormatFeatureVisible(effectiveFormat, 'color');
    if (colorControl) colorControl.hidden = !colorVisible;
    if (!colorVisible && elements['toolbar-color-menu']) {
      elements['toolbar-color-menu'].hidden = true;
      elements['choose-color']?.setAttribute('aria-expanded', 'false');
    }
    if (elements['font-menu']) elements['font-menu'].hidden = !isFormatFeatureVisible(effectiveFormat, 'font');
    if (elements.heading) {
      const currentHeading = state?.heading || '0';
      for (const option of elements.heading.options) {
        if (!['4', '5', '6'].includes(option.value)) continue;
        const allowed = isFormatFeatureVisible(effectiveFormat, `heading${option.value}`);
        const isCurrent = currentHeading === option.value;
        option.hidden = !allowed && !isCurrent;
        option.disabled = !allowed;
      }
    }
    syncToolbarDividers(toolbar);
  }
  const showAllButton = elements['format-show-all'];
  if (showAllButton) {
    showAllButton.hidden = !explicitFormat;
    showAllButton.setAttribute('aria-pressed', String(showAllFormatting));
    const formatLabel = { steam: 'Steam', nexus: 'Nexus', classic: 'Classic Markdown', extended: 'Extended Markdown' }[explicitFormat];
    showAllButton.dataset.tooltip = showAllFormatting
      ? `Filter Controls For ${formatLabel}`
      : `Show All Controls (${formatLabel} Filter Active)`;
  }
  editor?.syncFormatFilter?.();
}

function renderFormatting() {
  if (!editor) return;
  const state = editor.formattingState();
  renderFormatCapabilities(state);
  for (const button of document.querySelectorAll('[data-format]')) {
    if (button.dataset.format !== 'clear') button.setAttribute('aria-pressed', String(Boolean(state?.[button.dataset.format])));
  }
  elements['heading'].value = state?.heading || '0';
  elements['table-toolbar'].hidden = editor.mode !== 'visual' || !state?.table;
  elements['table-toolbar'].querySelector('[data-table-action="toggleHeaderRow"]')?.setAttribute('aria-pressed', String(Boolean(state?.tableHeader)));
  elements['apply-color'].setAttribute('aria-pressed', String(Boolean(state?.color)));
  elements['last-color-swatch'].style.backgroundColor = store.preferences.lastColor;
  elements['apply-color'].title = `Apply Last Color (${store.preferences.lastColor})`;
  elements['apply-color'].dataset.color = store.preferences.lastColor;
  elements['font-menu'].setAttribute('aria-pressed', String(Boolean(state?.font)));
  elements['font-menu'].title = state?.font ? `Font (${state.font})` : 'Font';
}

function renderUpdater() {
  const snapshot = updaterSnapshot;
  const phase = snapshot?.phase || 'upToDate';
  const targetVersion = snapshot?.targetVersion || '';
  const hasActionableUpdate = Boolean(targetVersion) && ['available', 'downloading', 'ready', 'applying'].includes(phase);
  const versionButton = elements['app-version'];
  if (versionButton) {
    const version = runtimeInfo?.version || snapshot?.currentVersion || '0.3.3';
    if (phase === 'checking') versionButton.textContent = 'Checking For Updates…';
    else if (phase === 'downloading') versionButton.textContent = 'Downloading Update…';
    else if (phase === 'applying' || installingUpdate) versionButton.textContent = 'Updating…';
    else if (targetVersion && (phase === 'available' || phase === 'ready')) versionButton.textContent = `v${version} · Update v${targetVersion}`;
    else if (phase === 'upToDate' && (manualCheckDone || Boolean(snapshot?.lastCheckedAt))) versionButton.textContent = `v${version} · Up To Date`;
    else versionButton.textContent = `v${version}`;
    versionButton.disabled = phase === 'checking' || phase === 'downloading' || phase === 'applying' || installingUpdate;
    versionButton.classList.toggle('has-update', Boolean(targetVersion && (phase === 'available' || phase === 'ready')));
    versionButton.title = targetVersion && (phase === 'available' || phase === 'ready')
      ? `Update v${targetVersion} Ready`
      : 'Check For Updates';
  }
  const updateButton = elements['update-app'];
  if (updateButton) {
    updateButton.hidden = !hasActionableUpdate;
    updateButton.disabled = installingUpdate || phase === 'downloading' || phase === 'applying';
    const label = installingUpdate || phase === 'applying'
      ? 'Updating…'
      : phase === 'downloading'
        ? 'Downloading…'
        : phase === 'ready'
          ? `Restart v${targetVersion}`
          : hasActionableUpdate
            ? `Update v${targetVersion}`
            : 'Update Available';
    const details = snapshot?.notes || (
      snapshot?.copyKind === 'portable'
        ? 'Download And Install Portable Update'
        : 'Download And Install App Update'
    );
    elements['update-label'].textContent = label;
    updateButton.setAttribute('aria-label', label);
    updateButton.dataset.tooltip = `${label}\n${details}`;
  }
  // `render` ends here too, so this also covers the Drafts and Recovered BBCode buttons it shows or hides.
  titleBar?.fit();
}

function activeBBCodeTarget() {
  const activeDocument = store.active;
  if (activeDocument) {
    try {
      const parsed = readDocumentSource(activeDocument.content, /\.mdbbcode$/i.test(activeDocument.path || ''));
      if (parsed.explicitTarget) return parsed.target;
    } catch { /* fall back to global target on invalid YAML */ }
  }
  return normalizeBBCodeTarget(store.bbcodeTarget);
}

function renderPaneFonts(side, surface) {
  const { proseFont, sourceFont } = store.preferences;
  const record = paneActiveDoc(side);
  const nexus = (proseFont || sourceFont) && record && readExplicitBBCodeFormat(record.content, record.path) === 'nexus';
  const setFamily = (property, family) => {
    if (family && !nexus) surface.style.setProperty(property, '"' + CSS.escape(family) + '",');
    else surface.style.removeProperty(property);
  };
  setFamily('--prose-family', proseFont);
  setFamily('--source-family', sourceFont || proseFont);
}

function renderBBCodeTarget() {
  const target = activeBBCodeTarget();
  const explicit = activeExplicitBBCodeFormat();
  const mode = formattingMode();
  for (const name of ['classic', 'extended', 'nexus', 'steam']) {
    const button = elements['target-' + name];
    button.setAttribute('aria-pressed', String(mode === name));
    if (name === 'classic' || name === 'extended') {
      button.disabled = Boolean(explicit);
      button.dataset.tooltip = explicit ? 'Set BBCode Format to Off in Properties to use Markdown' : button.getAttribute('aria-label');
    }
  }
  if (elements['bbcode-preview-icon']) {
    const iconName = target === 'steam' ? 'Steam' : 'NexusMods';
    elements['bbcode-preview-icon'].replaceChildren(createIcon(iconName));
    elements['bbcode-preview-icon'].classList.toggle('brand-icon-nexus', target !== 'steam');
    elements['bbcode-preview-icon'].classList.toggle('brand-icon-steam', target === 'steam');
  }
  if (elements['bbcode-preview-title']) {
    elements['bbcode-preview-title'].textContent = target === 'steam' ? 'Steam BBCode Preview' : 'Nexus BBCode Preview';
  }
  editor?.properties?.syncGlobalTarget?.();
}

function installWidthResizer(handle, preference, property, normalize, direction) {
  const applyWidth = width => {
    store[preference] = normalize(width);
    elements['workspace-shell'].style.setProperty(property, store[preference] + 'px');
    handle.setAttribute('aria-valuenow', String(store[preference]));
  };
  const saveWidth = () => {
    window.dispatchEvent(new Event('resize'));
    void runAction(() => persist());
  };
  applyWidth(store[preference]);
  let offset = 0;
  handle.onpointerdown = event => {
    if (event.button !== 0 || !event.isPrimary) return;
    event.preventDefault();
    offset = direction * event.clientX - store[preference];
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
  };
  handle.onpointermove = event => {
    if (handle.hasPointerCapture(event.pointerId)) applyWidth(direction * event.clientX - offset);
  };
  handle.onlostpointercapture = () => {
    handle.classList.remove('dragging');
    saveWidth();
  };
  handle.ondblclick = () => {
    applyWidth();
    saveWidth();
  };
  handle.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    event.preventDefault();
    applyWidth(store[preference] + direction * (event.key === 'ArrowLeft' ? -4 : 4));
    saveWidth();
  };
}

let customWidthStepper = null;
let customWidthSaveTimer = 0;

function renderViewportWidth() {
  const mode = normalizeViewportWidth(store.viewportWidth);
  for (const pane of [elements['editor-primary'], elements['editor-secondary']]) {
    if (!pane) continue;
    pane.dataset.viewport = mode === 'full' ? 'full' : 'page';
    if (mode === 'custom') pane.style.setProperty('--editor-page-width', store.customWidth + 'px');
    else pane.style.removeProperty('--editor-page-width');
  }
  elements['viewport-custom']?.setAttribute('aria-pressed', String(mode === 'custom'));
  elements['viewport-page']?.setAttribute('aria-pressed', String(mode === 'page'));
  elements['viewport-full']?.setAttribute('aria-pressed', String(mode === 'full'));
  elements['custom-width-row'].hidden = mode !== 'custom';
  if (mode !== 'custom') return;
  if (!customWidthStepper) {
    customWidthStepper = createCustomWidthStepper(store.customWidth, width => runAction(() => setViewportWidth('custom', width)));
    elements['custom-width-row'].append(customWidthStepper.element);
  } else if (customWidthStepper.getValue() !== store.customWidth) customWidthStepper.setValue(store.customWidth);
}

function renderLineNumbers() {
  const enabled = normalizeLineNumbers(store.lineNumbers);
  if (elements['editor-primary']) elements['editor-primary'].dataset.lineNumbers = enabled ? 'on' : 'off';
  if (elements['editor-secondary']) elements['editor-secondary'].dataset.lineNumbers = enabled ? 'on' : 'off';
  const toggle = elements['line-numbers-toggle'];
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.dataset.tooltip = enabled ? 'Hide Line Numbers' : 'Show Line Numbers';
  }
}

function renderCodeBlockPrefs() {
  const wrap = normalizeCodeBlockWrap(store.preferences.codeBlockWrap);
  if (elements['editor-primary']) elements['editor-primary'].dataset.codeWrap = wrap ? 'on' : 'off';
  if (elements['editor-secondary']) elements['editor-secondary'].dataset.codeWrap = wrap ? 'on' : 'off';
  panes.left.editor?.setCodeBlockPrefs?.();
  panes.right.editor?.setCodeBlockPrefs?.();
}

function visibleTabs(side = activePaneSide()) {
  const targetSide = side === 'right' && store.splitPanes?.enabled ? 'right' : 'left';
  const ids = store.splitPanes?.panes?.[targetSide]?.tabIds || [];
  const records = ids.map(id => docById(id)).filter(record => record?.open);
  const present = new Set(records.map(record => record.id));
  if (!store.splitPanes?.enabled) {
    for (const record of store.documents) {
      if (record.open && !present.has(record.id)) records.push(record);
    }
  }
  return records.sort((left, right) => Number(Boolean(right.pinned)) - Number(Boolean(left.pinned)));
}

async function reorderTab(source, target, after, { promote = true, pane = activePaneSide() } = {}) {
  if (!source?.open || !target?.open || source === target || Boolean(source.pinned) !== Boolean(target.pinned)) return;
  if (promote && source.preview) source.preview = false;
  store.splitPanes = reorderTabInPane(
    store.splitPanes,
    pane,
    source.id,
    target.id,
    after,
    id => Boolean(docById(id)?.pinned),
  );
  store.documents.splice(store.documents.indexOf(source), 1);
  store.documents.splice(store.documents.indexOf(target) + Number(after), 0, source);
  render();
  await persist();
}

async function promotePreviewTab(documentRecord) {
  if (!documentRecord?.preview) return;
  documentRecord.preview = false;
  panes.left.lastTabsSignature = '';
  panes.right.lastTabsSignature = '';
  render();
  await persist();
}

function queueTitleTabAlignment() {
  if (pendingTitleAlignRaf) return;
  pendingTitleAlignRaf = true;
  requestAnimationFrame(() => {
    pendingTitleAlignRaf = false;
    syncTitleTabAlignment();
  });
}

function syncTitleTabAlignment() {
  const tabsArea = elements['title-tabs-area'];
  const leftWrap = elements['title-tabs-left'];
  const resizer = elements['split-resizer'];
  if (!tabsArea || !leftWrap) return;
  if (!store.splitPanes?.enabled || !resizer || resizer.hidden) {
    leftWrap.style.flexBasis = '';
    leftWrap.style.flexGrow = '';
    leftWrap.style.flexShrink = '';
    return;
  }
  const areaRect = tabsArea.getBoundingClientRect();
  const resizerRect = resizer.getBoundingClientRect();
  if (areaRect.width < 240 || resizerRect.width <= 0) {
    leftWrap.style.flexBasis = '';
    leftWrap.style.flexGrow = '';
    leftWrap.style.flexShrink = '';
    return;
  }
  const dividerCenter = resizerRect.left + resizerRect.width / 2;
  const desiredLeft = Math.round(dividerCenter - areaRect.left - 4);
  const minStrip = 110;
  const clampedLeft = Math.max(minStrip, Math.min(areaRect.width - minStrip - 9, desiredLeft));
  leftWrap.style.flex = `0 0 ${clampedLeft}px`;
}

function syncSplitChrome() {
  const splitEnabled = Boolean(store.splitPanes?.enabled);
  const activeSide = activePaneSide();
  const ratioPct = `${(clampSplitRatio(store.splitPanes?.ratio) * 100).toFixed(2)}%`;
  const splitArea = elements['editor-split-area'];
  if (splitArea) {
    splitArea.dataset.split = String(splitEnabled);
    splitArea.style.setProperty('--split-ratio', ratioPct);
  }
  const headerContent = elements['title-bar']?.querySelector('.header-content');
  headerContent?.classList.toggle('is-split', splitEnabled);
  if (elements['editor-secondary']) elements['editor-secondary'].hidden = !splitEnabled;
  if (elements['split-resizer']) elements['split-resizer'].hidden = !splitEnabled;
  if (elements['title-tabs-divider']) elements['title-tabs-divider'].hidden = !splitEnabled;
  if (elements['title-tabs-right']) elements['title-tabs-right'].hidden = !splitEnabled;
  if (elements['split-title-actions']) elements['split-title-actions'].hidden = !splitEnabled;
  if (elements['split-right-btn']) elements['split-right-btn'].hidden = splitEnabled;
  for (const side of ['left', 'right']) {
    const dom = paneElements(side);
    const isFocused = !splitEnabled || activeSide === side;
    if (dom.surface) dom.surface.dataset.focused = String(isFocused);
    if (dom.tabsWrap) dom.tabsWrap.dataset.paneFocused = String(isFocused);
  }
  const sameFile = isSameDocumentInBothPanes(store.splitPanes);
  const syncOn = store.splitPanes?.syncScroll !== false;
  for (const side of ['left', 'right']) {
    const btn = paneElements(side).syncScrollBtn;
    if (!btn) continue;
    btn.hidden = !sameFile;
    btn.setAttribute('aria-pressed', String(syncOn));
    setButtonIcon(btn, syncOn ? 'link' : 'link_off', syncOn ? 'Disable Sync Scroll' : 'Enable Sync Scroll', syncOn ? 'Scroll Sync On — Click To Unlink' : 'Scroll Sync Off — Click To Link');
  }
  const badge = elements['format-pane-badge'];
  if (badge) {
    badge.hidden = !splitEnabled;
    if (splitEnabled) {
      const sideLabel = activeSide === 'right' ? 'Right' : 'Left';
      const activeMode = panes[activeSide].editor?.mode || 'visual';
      const modeLabel = activeMode[0].toUpperCase() + activeMode.slice(1);
      badge.textContent = `${sideLabel} · ${modeLabel}`;
    }
  }
  queueTitleTabAlignment();
}

function renderPaneTabs(side) {
  const dom = paneElements(side);
  const paneState = panes[side];
  if (!dom.tabs) return;
  const tabCloseMode = normalizeTabCloseButton(store.preferences.tabCloseButton);
  dom.tabs.dataset.tabClose = tabCloseMode;
  if (elements['title-tabs-area']?.classList.contains('reorder-dragging') || dom.tabs.classList.contains('reorder-dragging')) {
    paneState.pendingTabRender = true;
    return;
  }
  paneState.pendingTabRender = false;
  const tabs = visibleTabs(side);
  const activeTabId = store.splitPanes?.panes?.[side]?.activeId || (side === 'left' ? store.activeId : null);
  const allOpenTabs = store.documents.filter(record => record.open);
  const folderHints = computeTabFolderHints(allOpenTabs);
  const nextSignature = `${side}|${tabCloseMode}|${activeTabId}|${Boolean(store.splitPanes?.enabled)}|${activePaneSide()}|` + tabs.map(documentRecord => {
    const changed = documentRecord.content !== documentRecord.savedContent;
    const hint = folderHints.get(documentRecord.id) || '';
    return `${documentRecord.id}:${documentName(documentRecord)}:${documentRecord.path || ''}:${Boolean(documentRecord.pinned)}:${Boolean(documentRecord.preview)}:${hint}:${Boolean(changed)}:${documentRecord.error ? '!' : ''}`;
  }).join('|');
  if (nextSignature === paneState.lastTabsSignature) return;
  paneState.lastTabsSignature = nextSignature;
  dom.tabs.replaceChildren();
  for (const documentRecord of tabs) {
    const hint = folderHints.get(documentRecord.id) || '';
    const isPaneActive = documentRecord.id === activeTabId;
    const tabGroup = document.createElement('div');
    tabGroup.className = 'tab-group';
    tabGroup.dataset.tabId = documentRecord.id;
    tabGroup.dataset.pane = side;
    tabGroup.dataset.pinned = String(Boolean(documentRecord.pinned));
    tabGroup.dataset.preview = String(Boolean(documentRecord.preview));
    tabGroup.classList.toggle('active', isPaneActive);
    tabGroup.classList.toggle('preview-tab', Boolean(documentRecord.preview));
    tabGroup.classList.toggle('has-folder-hint', Boolean(hint));
    tabGroup.onmousedown = event => { if (event.button === 1) event.preventDefault(); };
    tabGroup.onauxclick = event => {
      if (event.button !== 1) return;
      event.preventDefault();
      if (!documentRecord.pinned) void runAction(() => closeTab(documentRecord, { pane: side }));
    };
    tabGroup.oncontextmenu = event => {
      event.preventDefault();
      openPopupMenu(event.clientX, event.clientY, tabMenuItems(documentRecord, side), { className: 'tab-context-menu' });
    };
    const tab = document.createElement('button');
    tab.className = 'tab';
    tab.role = 'tab';
    tab.setAttribute('aria-selected', String(isPaneActive));
    const changed = documentRecord.content !== documentRecord.savedContent;
    const baseName = documentName(documentRecord);
    const titleText = `${baseName}${documentRecord.error ? ' !' : changed ? ' •' : ''}`;
    const label = document.createElement('span');
    label.className = 'tab-label';
    const titleSpan = document.createElement('span');
    titleSpan.className = 'tab-title';
    titleSpan.textContent = titleText;
    label.append(titleSpan);
    if (hint) {
      const hintSpan = document.createElement('span');
      hintSpan.className = 'tab-folder-hint';
      hintSpan.textContent = hint;
      label.append(hintSpan);
    }
    if (documentRecord.pinned) {
      tab.append(createIcon('push_pin'), label);
      tab.setAttribute('aria-label', `Pinned: ${titleText}${hint ? ` (${hint})` : ''}`);
    } else if (documentRecord.preview) {
      const eye = createIcon('visibility');
      eye.classList.add('tab-preview-icon');
      tab.append(eye, label);
      tab.setAttribute('aria-label', `Preview: ${titleText}${hint ? ` (${hint})` : ''}`);
    } else {
      tab.append(label);
    }
    const locationLabel = documentRecord.path || 'Recoverable Draft';
    if (documentRecord.preview) {
      tab.dataset.tooltip = `${locationLabel}\nPreview Tab — edit or double-click to keep open`;
      tab.removeAttribute('title');
    } else {
      tab.title = locationLabel;
      delete tab.dataset.tooltip;
    }
    tab.onclick = () => runAction(() => activate(documentRecord.id, { pane: side }));
    tab.ondblclick = () => {
      if (documentRecord.preview) void runAction(() => promotePreviewTab(documentRecord));
    };
    tabGroup.append(tab);
    if (!documentRecord.pinned && tabCloseMode !== 'off') {
      const closeButton = document.createElement('button');
      closeButton.className = 'close-tab';
      setButtonIcon(closeButton, 'close', `Close ${baseName}`);
      closeButton.setAttribute('aria-label', `Close ${baseName}`);
      closeButton.onclick = () => runAction(() => closeTab(documentRecord, { pane: side }));
      tabGroup.append(closeButton);
    }
    dom.tabs.append(tabGroup);
  }
}

let pendingTabRender = false;

function setRailBadgeButton(button, icon, label, count) {
  setButtonIcon(button, icon, label);
  if (count > 0) {
    const badge = document.createElement('span');
    badge.className = 'rail-badge';
    badge.setAttribute('aria-hidden', 'true');
    badge.textContent = count > 99 ? '99+' : String(count);
    button.append(badge);
  }
}

function render() {
  if (!editor) return;
  store.splitPanes = normalizeSplitState(store.splitPanes, store.documents);
  const activeSide = activePaneSide();
  if (store.splitPanes.enabled) {
    const focusedId = store.splitPanes.panes[activeSide].activeId;
    if (focusedId && store.activeId !== focusedId) store.activeId = focusedId;
  }
  const activeDocument = store.active;
  syncSplitChrome();
  renderPaneTabs('left');
  if (store.splitPanes.enabled) renderPaneTabs('right');
  const draftCount = hiddenDrafts(store.documents).length;
  elements.drafts.hidden = draftCount === 0;
  setRailBadgeButton(elements.drafts, 'inventory_2', `Drafts (${draftCount})`, draftCount);
  draftsPanel?.refresh();
  const recoveredCount = store.pendingImports.length;
  elements.recovered.hidden = recoveredCount === 0;
  setRailBadgeButton(elements.recovered, 'history', `Recovered BBCode (${recoveredCount})`, recoveredCount);
  titleBar?.fit();
  renderDocumentPath();
  for (const side of ['left', 'right']) {
    if (side === 'right' && !store.splitPanes.enabled) continue;
    const dom = paneElements(side);
    const paneEditor = panes[side].editor || (side === activeSide ? editor : null);
    if (!paneEditor) continue;
    renderPaneFonts(side, dom.surface);
    dom.modeVisual?.setAttribute('aria-pressed', String(paneEditor.mode === 'visual'));
    dom.modeHybrid?.setAttribute('aria-pressed', String(paneEditor.mode === 'hybrid'));
    dom.modeSource?.setAttribute('aria-pressed', String(paneEditor.sourceMode()));
  }
  renderFormatting();
  const error = activeDocument?.error;
  const outputSyncErrors = !error && !globalError && !safetyNotice ? (activeDocument?.outputSync?.errors || []) : [];
  const lastSync = !error && !globalError && !safetyNotice && !outputSyncErrors.length ? activeDocument?.lastSync : null;
  let syncMessage = '';
  if (lastSync) {
    const label = lastSync.kind === 'clean-reload' ? 'Reloaded external changes' : 'Auto-synced external changes';
    const added = lastSync.stats?.diskAdded ?? lastSync.stats?.added ?? 0;
    const removed = lastSync.stats?.diskRemoved ?? lastSync.stats?.removed ?? 0;
    syncMessage = `${label} (+${added} / -${removed} lines) in ${documentName(activeDocument)}.`;
  }
  elements['notice-text'].textContent = error ? errorMessage(error) : globalError || safetyNotice || (outputSyncErrors.length ? outputSyncErrors.join(' ') : syncMessage);
  elements.notice.hidden = !elements['notice-text'].textContent;
  // A coded Visual/Hybrid fallback (MBB-…) is an error; saving still works because Source stays authoritative.
  const fallbackError = Boolean(!error && !globalError && safetyNotice && editor.fallbackError);
  elements.notice.classList.toggle('error', Boolean(error || globalError || fallbackError || outputSyncErrors.length));
  if (fallbackError) elements.notice.dataset.errorCode = editor.fallbackError.code; else delete elements.notice.dataset.errorCode;
  elements.notice.classList.toggle('sync-info', Boolean(lastSync));
  const isConflict = error?.kind === 'conflict';
  const isMissing = error?.kind === 'missing';
  elements.resolve.hidden = !isConflict && !isMissing;
  elements.resolve.textContent = isMissing ? 'Review Missing File' : 'Resolve Conflict';
  if (elements['close-missing']) elements['close-missing'].hidden = !isMissing;
  elements.retry.hidden = !error || isConflict || isMissing;
  if (elements['view-sync-diff']) elements['view-sync-diff'].hidden = !lastSync;
  if (elements['dismiss-sync']) elements['dismiss-sync'].hidden = !lastSync && !outputSyncErrors.length;
  const changed = activeDocument && activeDocument.content !== activeDocument.savedContent;
  const outputSync = activeDocument?.outputSync;
  if (error || globalError) {
    elements['save-status'].textContent = 'Needs Attention';
    elements['save-status'].removeAttribute('title');
  } else if (!activeDocument?.path) {
    elements['save-status'].textContent = 'Draft Recovery On';
    elements['save-status'].removeAttribute('title');
  } else if (changed) {
    elements['save-status'].textContent = 'Saving…';
    elements['save-status'].removeAttribute('title');
  } else if (outputSync?.errors?.length) {
    elements['save-status'].textContent = 'Markdown Saved · Sync Error';
    elements['save-status'].title = outputSync.errors.join('\n');
  } else if (outputSync?.totalCount > 0 && outputSync.warnings?.length) {
    elements['save-status'].textContent = 'Markdown Saved · Synced (Warnings)';
    elements['save-status'].title = outputSync.warnings.join('\n');
  } else if (outputSync?.totalCount > 0) {
    elements['save-status'].textContent = 'Markdown Saved · Synced';
    elements['save-status'].removeAttribute('title');
  } else {
    elements['save-status'].textContent = 'Markdown Saved';
    elements['save-status'].removeAttribute('title');
  }
  renderDocumentStats();
  renderBBCodeTarget();
  updateBBCodePreview();
  documentOutline?.refresh();
  updateLint();
  folderBrowser?.syncOpenDocuments();
  renderViewportWidth();
  renderLineNumbers();
  renderUpdater();
  syncUpdaterBusy();
  settingsDialog?.sync();
}

function markActiveTabDirty(side = activePaneSide()) {
  const activeDocument = paneActiveDoc(side);
  if (!activeDocument) return;
  if (activeDocument.preview) {
    activeDocument.preview = false;
    panes.left.lastTabsSignature = '';
    panes.right.lastTabsSignature = '';
    render();
    void persist();
    return;
  }
  for (const strip of [elements.tabs, elements['tabs-right']]) {
    if (!strip) continue;
    const tabEl = strip.querySelector(`.tab-group[data-tab-id="${CSS.escape(activeDocument.id)}"] > .tab`);
    if (tabEl && !activeDocument.error) {
      const labelText = `${documentName(activeDocument)} •`;
      const titleSpan = tabEl.querySelector('.tab-title');
      if (titleSpan) {
        if (titleSpan.textContent !== labelText) titleSpan.textContent = labelText;
      } else if (tabEl.textContent !== labelText) {
        tabEl.textContent = labelText;
      }
      if (activeDocument.pinned) {
        tabEl.setAttribute('aria-label', `Pinned: ${labelText}`);
      }
    }
  }
  panes.left.lastTabsSignature = '';
  panes.right.lastTabsSignature = '';
  if (!activeDocument.error && !globalError && activeDocument.path) {
    elements['save-status'].textContent = 'Saving…';
  }
}

function capturePane(side = activePaneSide(), { typing = false, siblingDebounce = false } = {}) {
  if (loadingDocument || syncingSibling) return;
  const paneState = panes[side];
  const paneEditor = paneState?.editor;
  const doc = paneActiveDoc(side);
  if (!paneEditor || !doc) return;
  lastEditTimestamp = Date.now();
  if (typing && paneEditor.mode === 'visual' && paneEditor.isLargeDocument()) {
    markActiveTabDirty(side);
    scheduleSave();
    clearTimeout(paneState.deferredCaptureTimer);
    paneState.deferredCaptureTimer = setTimeout(() => {
      paneState.deferredCaptureTimer = null;
      capturePane(side, { typing: false });
    }, 220);
    return;
  }
  if (paneState.deferredCaptureTimer) {
    clearTimeout(paneState.deferredCaptureTimer);
    paneState.deferredCaptureTimer = null;
  }
  paneEditor.flushPendingVisualWork?.();
  const currentValue = paneEditor.val();
  if (currentValue === paneState.baselineValue) return;
  doc.content = paneEditor.sourceMode() ? keepLineEndings(doc.content, currentValue) : currentValue;
  if (doc.preview) doc.preview = false;
  paneState.baselineValue = currentValue;
  if (side === activePaneSide()) baselineValue = currentValue;
  queueEditingBlockUpdate();
  scheduleSiblingSync(side, doc.id, (typing || siblingDebounce) ? 150 : 0);
  render();
  findReplace?.syncOnEdit();
  scheduleSave();
}

function capture({ typing = false } = {}) {
  capturePane(activePaneSide(), { typing });
}

function syncDocument(documentRecord) {
  if (!documentRecord) return Promise.resolve(null);
  const previous = syncQueues.get(documentRecord.id) || Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const result = await syncDocumentOutputs({
      backend,
      documentRecord,
      documents: store.documents,
      defaultBBCodeTarget: normalizeBBCodeTarget(store.bbcodeTarget),
      autoSyncMdbbcodeTxt: normalizeAutoSyncMdbbcodeTxt(store.autoSyncMdbbcodeTxt),
    });
    if (!result.targets.length) {
      documentRecord.outputSync = null;
    } else {
      documentRecord.outputSync = {
        syncedCount: result.synced.length,
        unchangedCount: result.unchanged.length,
        totalCount: result.targets.length,
        errors: result.errors.map(item => item.message),
        warnings: result.warnings,
        timestamp: Date.now(),
      };
    }
    const created = result.synced.filter(item => item.status === 'created');
    if (created.length) {
      fileLinkIndex?.invalidate();
      const rootPath = store.folderBrowser.rootPath;
      if (folderBrowser && rootPath && created.some(item => {
        const parent = parentDirectory(item.path);
        return parent && isPathInsideRoot(parent, rootPath);
      })) {
        void folderBrowser.refresh().catch(() => {});
      }
    }
    render();
    if (store.activeId === documentRecord.id) editor?.syncPropertiesOutput?.();
    return result;
  });
  syncQueues.set(documentRecord.id, next);
  return next;
}

async function flushAndSync(documentRecord, { forceSync = false } = {}) {
  const wasDirty = documentRecord.content !== documentRecord.savedContent;
  await store.flush(documentRecord);
  if (wasDirty) clearLinkExcerptCache();
  if (documentRecord.path && !documentRecord.error && (wasDirty || forceSync)) {
    await syncDocument(documentRecord);
  }
}

function scheduleSave() {
  clearTimeout(recoveryTimer);
  clearTimeout(autosaveTimer);
  let totalChars = 0;
  for (const docRecord of store.documents) totalChars += docRecord.content?.length ?? 0;
  const recoveryDelay = totalChars > 100_000 ? 1000 : 250;
  recoveryTimer = setTimeout(() => { void persist().catch(() => {}); }, recoveryDelay);
  autosaveTimer = setTimeout(() => {
    void Promise.allSettled(store.documents.filter(documentRecord => documentRecord.path && !documentRecord.error).map(documentRecord => flushAndSync(documentRecord, { forceSync: false })))
      .then(() => persist()).catch(() => {});
  }, 750);
}

function moveFindBarToPane(side) {
  const findBar = elements['find-bar'];
  const dom = paneElements(side);
  if (!findBar || !dom.surface) return;
  const docBar = dom.surface.querySelector(':scope > .document-bar');
  if (docBar && findBar.previousElementSibling !== docBar) {
    docBar.after(findBar);
  }
}

function loadPane(side, { skipScrollRestore = false } = {}) {
  const paneState = panes[side];
  const paneEditor = ensurePaneEditor(side);
  const doc = paneActiveDoc(side);
  if (!paneEditor || !doc) return;
  clearTimeout(paneState.deferredCaptureTimer);
  paneState.deferredCaptureTimer = null;
  if (paneState.loadedDocId && tabHistoryStore.entries.has(paneState.loadedDocId)) {
    paneEditor.exportTabState();
  }
  const desiredMode = paneMode(store.splitPanes, side, doc);
  const tabHistory = tabHistoryStore.get(doc.id);
  const notice = paneEditor.load(doc.content, desiredMode, doc.path, { tabHistory, skipScrollRestore });
  paneState.loadedDocId = doc.id;
  paneState.loadedMode = paneEditor.mode;
  paneState.baselineValue = paneEditor.val();
  store.splitPanes = setPaneMode(store.splitPanes, side, doc.id, paneEditor.mode);
  if (side === activePaneSide()) {
    safetyNotice = notice;
    loadedHistoryDocId = doc.id;
    doc.mode = paneEditor.mode;
    baselineValue = paneState.baselineValue;
    editor = paneEditor;
  }
}

function showDocument() {
  clearTimeout(deferredCaptureTimer);
  deferredCaptureTimer = null;
  clearTimeout(siblingSyncTimer);
  siblingSyncTimer = null;
  pendingSiblingSync = null;
  store.splitPanes = normalizeSplitState(store.splitPanes, store.documents);
  const activeSide = activePaneSide();
  if (store.activeId) {
    const activePane = store.splitPanes.panes[activeSide];
    if (!activePane.tabIds.includes(store.activeId)) {
      store.splitPanes = addDocToPane(store.splitPanes, activeSide, store.activeId, { activate: true });
    } else {
      activePane.activeId = store.activeId;
    }
  }
  editingSession = null;
  loadingDocument = true;
  try {
    const documentRecord = store.active;
    recordTabActivation(documentRecord?.id);
    if (store.splitPanes.enabled) {
      const otherSide = otherPaneSide(activeSide);
      loadPane(otherSide);
    }
    loadPane(activeSide);
    moveFindBarToPane(activeSide);
  } finally { loadingDocument = false; }
  render();
  findReplace?.refresh(true);
  if (store.lint.enabled) void refreshLintConfig();
  if (lintMarkers) syncLintMarkers();
  if (startupComplete) void folderBrowser?.onActiveFileChanged(store.active?.path || null);
}

function focusPane(side, { focusEditor = false } = {}) {
  const targetSide = side === 'right' && store.splitPanes?.enabled ? 'right' : 'left';
  if (targetSide === activePaneSide() && editor === panes[targetSide].editor) {
    if (focusEditor) editor?.focus();
    return;
  }
  flushSiblingSync();
  const prevSide = activePaneSide();
  capturePane(prevSide);
  store.splitPanes.activePane = targetSide;
  const nextDocId = store.splitPanes.panes[targetSide].activeId;
  if (nextDocId) store.activeId = nextDocId;
  const paneEditor = ensurePaneEditor(targetSide);
  if (paneEditor) editor = paneEditor;
  baselineValue = panes[targetSide].baselineValue;
  loadedHistoryDocId = panes[targetSide].loadedDocId;
  moveFindBarToPane(targetSide);
  panes.left.lastTabsSignature = '';
  panes.right.lastTabsSignature = '';
  render();
  findReplace?.refresh(true);
  if (store.lint.enabled) void refreshLintConfig();
  if (lintMarkers) syncLintMarkers();
  if (startupComplete) void folderBrowser?.onActiveFileChanged(store.active?.path || null);
  void persist();
  if (focusEditor) editor?.focus();
}

async function splitRightWithDoc(docId = store.activeId, { move = false, sourcePane = activePaneSide(), defaultMode = null } = {}) {
  if (!docId) return;
  flushSiblingSync();
  capturePane(activePaneSide());
  const sourceDoc = docById(docId);
  const currentMode = panes[sourcePane]?.editor?.mode || sourceDoc?.mode || 'visual';
  const targetMode = defaultMode || (!move && !store.splitPanes.enabled ? complementarySplitMode(currentMode) : null);
  store.splitPanes = splitPaneWithDoc(store.splitPanes, docId, {
    move,
    sourcePane,
    defaultMode: targetMode,
    fallbackOrder: tabActivationHistory,
  });
  const nextActiveSide = activePaneSide();
  store.activeId = store.splitPanes.panes[nextActiveSide].activeId;
  ensurePaneEditor('right');
  showDocument();
  await persist();
  editor?.focus();
}

async function openFileInOtherPane(path, options = {}) {
  if (!path) return;
  const sourceSide = activePaneSide();
  const targetSide = store.splitPanes.enabled ? otherPaneSide(sourceSide) : 'right';
  const info = await backend.pathInfo(path).catch(() => null);
  const resolvedPath = info?.exists && info.path ? info.path : path;
  let doc = findOpenDocument(resolvedPath, { canonicalPath: info?.canonicalPath });
  if (!doc) {
    const prevId = store.activeId;
    await openPaths([resolvedPath], { ...options, skipShow: true });
    doc = store.active;
    if (!doc) return;
    if (!store.splitPanes.enabled && prevId && prevId !== doc.id) {
      store.splitPanes = addDocToPane(store.splitPanes, 'left', prevId, { activate: true });
      store.splitPanes = splitPaneWithDoc(store.splitPanes, doc.id, { move: false, sourcePane: 'left' });
      // Remove the newly opened doc from left so left keeps the previous doc cleanly.
      store.splitPanes.panes.left.tabIds = store.splitPanes.panes.left.tabIds.filter(id => id !== doc.id);
      store.splitPanes.panes.left.activeId = prevId;
    } else {
      store.splitPanes = splitPaneWithDoc(store.splitPanes, doc.id, { move: false, sourcePane: sourceSide });
    }
  } else if (store.splitPanes.enabled) {
    store.splitPanes = addDocToPane(store.splitPanes, targetSide, doc.id, { activate: true });
  } else {
    store.splitPanes = splitPaneWithDoc(store.splitPanes, doc.id, {
      move: store.splitPanes.panes.left.tabIds.length > 1,
      sourcePane: 'left',
    });
  }
  store.activeId = doc.id;
  ensurePaneEditor('right');
  showDocument();
  await persist();
  editor?.focus();
}

async function moveTabToPane(docId, fromPane, toPane, { targetDocId = null, after = false } = {}) {
  if (!docId || fromPane === toPane) return;
  flushSiblingSync();
  capturePane(activePaneSide());
  store.splitPanes = moveTabBetweenPanes(store.splitPanes, docId, fromPane, toPane, {
    targetDocId,
    after,
    fallbackOrder: tabActivationHistory,
  });
  store.activeId = store.splitPanes.panes[activePaneSide()].activeId;
  panes.left.lastTabsSignature = '';
  panes.right.lastTabsSignature = '';
  showDocument();
  await persist();
  editor?.focus();
}

async function swapPanes() {
  if (!store.splitPanes?.enabled) return;
  flushSiblingSync();
  capturePane(activePaneSide());
  store.splitPanes = swapSplitPanes(store.splitPanes);
  store.activeId = store.splitPanes.panes[activePaneSide()].activeId;
  panes.left.lastTabsSignature = '';
  panes.right.lastTabsSignature = '';
  showDocument();
  await persist();
  editor?.focus();
}

async function closeSplitView({ keepPane = activePaneSide() } = {}) {
  if (!store.splitPanes?.enabled) return;
  flushSiblingSync();
  capturePane(activePaneSide());
  store.splitPanes = closeSplit(store.splitPanes, { keepPane });
  store.activeId = store.splitPanes.panes.left.activeId;
  panes.left.lastTabsSignature = '';
  panes.right.lastTabsSignature = '';
  showDocument();
  await persist();
  editor?.focus();
}

async function toggleSplitSyncScroll() {
  store.splitPanes.syncScroll = !(store.splitPanes.syncScroll !== false);
  syncSplitChrome();
  await persist();
}

async function activate(documentId, { pane = null } = {}) {
  const targetSide = pane && (pane === 'left' || (pane === 'right' && store.splitPanes?.enabled))
    ? pane
    : (paneForDocument(store.splitPanes, documentId, activePaneSide()) || activePaneSide());
  if (targetSide !== activePaneSide() || documentId !== store.activeId) {
    flushSiblingSync();
    await finishEditingBlock();
  }
  capturePane(activePaneSide());
  store.splitPanes.activePane = targetSide;
  store.splitPanes = addDocToPane(store.splitPanes, targetSide, documentId, { activate: true });
  store.activeId = documentId;
  showDocument();
  await persist();
  await store.checkExternal(store.active);
  editor.focus();
}

// Mode switches keep the view: the content block at the top of the viewport (Visual's n-th top-level node pairs with
// Hybrid's n-th non-blank block, as in the BBCode preview sync) lands at the same spot. Other pairs keep the scroll ratio.
function captureScrollAnchor() {
  const scroller = activeEditorScroller();
  const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const anchor = { ratio: maxScroll ? scroller.scrollTop / maxScroll : 0, atTop: scroller.scrollTop <= 1, index: -1 };
  const blocks = activeEditorBlockElements();
  const scrollerTop = scroller.getBoundingClientRect().top;
  for (let index = 0; index < blocks.length; index++) {
    const rect = blocks[index].getBoundingClientRect();
    if (rect.bottom <= scrollerTop) continue;
    Object.assign(anchor, { index, count: blocks.length, viewportOffset: rect.top - scrollerTop, fraction: Math.max(0, (scrollerTop - rect.top) / Math.max(1, rect.height)) });
    break;
  }
  return anchor;
}

function restoreScrollAnchor(anchor) {
  const scroller = activeEditorScroller();
  const maxScroll = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  if (anchor.atTop) { scroller.scrollTop = 0; return; }
  const blocks = activeEditorBlockElements();
  if (anchor.index >= 0 && blocks.length === anchor.count) {
    const rect = blocks[anchor.index].getBoundingClientRect();
    const blockTop = rect.top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = anchor.viewportOffset >= 0 ? blockTop - anchor.viewportOffset : blockTop + anchor.fraction * rect.height;
    return;
  }
  scroller.scrollTop = anchor.ratio * maxScroll;
}

// The caret's distance from the top of the view, or null when it is scrolled out of view or there is none.
function visibleCaretOffset() {
  const caret = editor.caretRect();
  if (!caret) return null;
  const view = activeEditorScroller().getBoundingClientRect();
  return caret.bottom > view.top && caret.top < view.bottom ? caret.top - view.top : null;
}

// Scrolls until the caret is this far from the top of the view, always leaving its line in view.
function scrollCaretTo(offset) {
  const scroller = activeEditorScroller();
  // Source only estimates where undrawn text is, so measure again once the caret's line is near.
  for (let pass = 0; pass < 4; pass++) {
    const caret = editor.caretRect();
    if (!caret) return;
    const highest = Math.max(0, scroller.clientHeight - (caret.bottom - caret.top) - 24);
    const distance = caret.top - scroller.getBoundingClientRect().top - Math.max(0, Math.min(offset, highest));
    if (Math.abs(distance) < 1) return;
    scroller.scrollTop += distance;
    if (!editor.sourceMode()) return;
    editor.sourceElement.measure();
  }
}

// Opens Source at the selection, or at `range` (offsets in the document's Markdown), a third of the way down.
async function viewInSource(range = null) {
  capture();
  const target = range || editor.documentSelection();
  await changeMode('source');
  if (!target || editor.mode !== 'source') return;
  editor.selectDocumentRange(target);
  scrollCaretTo(activeEditorScroller().clientHeight / 3);
  editor.flashLanding();
}

async function changePaneMode(side, mode) {
  const targetSide = side === 'right' && store.splitPanes?.enabled ? 'right' : 'left';
  if (targetSide !== activePaneSide()) focusPane(targetSide);
  const paneEditor = panes[targetSide].editor || editor;
  if (mode !== paneEditor.mode) await finishEditingBlock();
  const anchor = captureScrollAnchor();
  const caretOffset = visibleCaretOffset();
  capturePane(targetSide);
  const selection = caretOffset === null ? null : paneEditor.documentSelection();
  const topBlock = mode === 'source' && !anchor.atTop && anchor.index >= 0 ? paneEditor.blockOffset(anchor.index) : null;
  const doc = paneActiveDoc(targetSide);
  if (!doc) return;
  doc.mode = mode;
  store.splitPanes = setPaneMode(store.splitPanes, targetSide, doc.id, mode);
  loadingDocument = true;
  try {
    loadPane(targetSide);
  } finally {
    loadingDocument = false;
  }
  render();
  findReplace?.refresh(true);
  if (store.lint.enabled) void refreshLintConfig();
  if (lintMarkers) syncLintMarkers();
  if (selection || topBlock !== null) {
    paneEditor.selectDocumentRange({ from: selection ? selection.from : topBlock });
    const settle = () => scrollCaretTo(selection ? caretOffset : anchor.viewportOffset);
    settle();
    paneEditor.flashLanding();
    requestAnimationFrame(() => { if (paneEditor.mode === mode) settle(); });
    await persist();
    return;
  }
  restoreScrollAnchor(anchor);
  const blockAnchored = anchor.index >= 0 && activeEditorBlockElements().length === anchor.count;
  if (blockAnchored) paneEditor.focusBlock(anchor.index); else paneEditor.focus();
  restoreScrollAnchor(anchor);
  requestAnimationFrame(() => { if (paneEditor.mode === mode) restoreScrollAnchor(anchor); });
  await persist();
}

async function changeMode(mode) {
  return changePaneMode(activePaneSide(), mode);
}

async function setViewportWidth(mode, customWidth = store.customWidth) {
  const next = normalizeViewportWidth(mode);
  const modeChanged = store.viewportWidth !== next;
  if (!modeChanged && store.customWidth === customWidth) return;
  store.customWidth = customWidth;
  store.viewportWidth = next;
  renderViewportWidth();
  // Redrawing Settings for a new width would replace the stepper while its button is held.
  if (modeChanged) settingsDialog?.sync();
  requestAnimationFrame(() => {
    editor?.refreshLineNumbers?.();
    window.dispatchEvent(new Event('resize'));
  });
  // A held button steps many times a second, so width changes save once they pause. Closing the app saves too.
  clearTimeout(customWidthSaveTimer);
  if (modeChanged) await persist();
  else customWidthSaveTimer = setTimeout(() => runAction(persist), 250);
}

async function setLineNumbers(enabled) {
  const next = normalizeLineNumbers(enabled);
  if (normalizeLineNumbers(store.lineNumbers) === next) return;
  store.lineNumbers = next;
  renderLineNumbers();
  editor?.setLineNumbers?.(next);
  settingsDialog?.sync();
  requestAnimationFrame(() => {
    editor?.refreshLineNumbers?.();
    window.dispatchEvent(new Event('resize'));
  });
  await persist();
}

// ==> Lint Wiring - markdownlint runs in a lazily created worker only while linting is enabled <==
function createLintWorker() {
  return new Worker(new URL('./lint/lint-worker.js', import.meta.url), { type: 'module', name: 'markdownlint' });
}

// BBCode export warnings use a second lazy worker: converting is far slower than linting.
function createBBCodeWorker() {
  return new Worker(new URL('./lint/bbcode-worker.js', import.meta.url), { type: 'module', name: 'bbcode-warnings' });
}

function effectiveLintConfig(base = activeBaseLintConfig, content = store.active?.content || '') {
  return withDisabledRules(base, readLintDisableProperty(content));
}

function updateLint(options = {}) {
  if (!lintController?.enabled || !store.active) return;
  renderBBCodeFileToggle();
  const configChanged = lintController.setConfig(effectiveLintConfig());
  lintController.update(store.active.id, store.active.content, configChanged ? { immediate: true, ...options } : options);
  // The BBCode worker is created on its first update, so out-of-scope documents never load it.
  if (bbcodeController.enabled && bbcodeWarningsForActive()) {
    bbcodeController.setTiming({ debounceMs: store.lint.debounceMs, largeFileBytes: Math.min(store.lint.largeFileKB, BBCODE_WARNINGS_MAX_KB) * 1024 });
    bbcodeController.setConfig({ target: normalizeBBCodeTarget(store.bbcodeTarget), path: store.active.path || null });
    bbcodeController.update(store.active.id, store.active.content, options);
  }
  if (lintPanel.result?.docKey !== store.active.id) lintPanel.showPending(store.active.id);
}

// The Lint tab shows markdownlint problems plus, when on, a BBCode section for the same text.
function combinedLintResult() {
  let result = markdownlintResult;
  const session = editingSession;
  if (session?.active && result?.state === 'ready' && result.docKey === session.id) {
    const normalized = editor.sourceMode() && result.text.includes('\r\n');
    const problems = result.problems.filter(problem => problem.code !== 'MD009' || !problem.fix ||
      !ownsOffset(session.active, normalized ? result.text.slice(0, problem.fix.from).replace(/\r\n/g, '\n').length : problem.fix.from));
    if (problems.length !== result.problems.length) result = { ...result, problems };
  }
  if (!result || result.state !== 'ready' || !bbcodeWarningsForActive()) return result;
  const target = activeBBCodeTarget();
  const label = `BBCode (${target === 'steam' ? 'Steam' : 'Nexus'})`;
  const bbcode = bbcodeResult?.docKey === result.docKey ? bbcodeResult : null;
  if (bbcode?.state === 'ready' && bbcode.meta?.target !== target) return { ...result, bbcode: { label, state: 'pending' } };
  if (bbcode?.state === 'large') return { ...result, bbcode: { label, state: 'large', limitKB: Math.min(store.lint.largeFileKB, BBCODE_WARNINGS_MAX_KB) } };
  if (bbcode?.state === 'error') return { ...result, bbcode: { label, state: 'error', error: bbcode.error } };
  if (bbcode?.state !== 'ready' || bbcode.text !== result.text) return { ...result, bbcode: { label, state: 'pending' } };
  return { ...result, problems: [...result.problems, ...bbcode.problems], bbcode: { label, state: 'ready' } };
}

function queueEditingBlockUpdate() {
  if (selectionUpdateQueued || loadingDocument || !lintController?.enabled) return;
  selectionUpdateQueued = true;
  queueMicrotask(() => {
    selectionUpdateQueued = false;
    trackEditingBlock();
  });
}

// The textarea normalizes CRLF to LF. Map its offsets back into the original
// file when applying whitespace-only edits, including files with mixed endings.
function rawSourceOffset(raw, offset) {
  let rawOffset = 0;
  for (let index = 0; index < offset && rawOffset < raw.length; index++, rawOffset++) {
    if (raw.startsWith('\r\n', rawOffset)) rawOffset++;
  }
  return rawOffset;
}

function trackEditingBlock() {
  if (!lintController?.enabled || loadingDocument || !store.active || editor.readonly || editingSession?.finishing) return;
  if ((store.active.content?.length ?? 0) > lintController.largeFileBytes && editor.isLargeDocument()) {
    if (editingSession) { editingSession = null; showLintResult(); }
    return;
  }
  const surface = editor.sourceMode() ? editor.sourceElement : editor.mode === 'hybrid' ? editor.hybridView?.code?.contentDOM : editor.editor?.view.dom;
  if (!surface?.contains(document.activeElement)) return;
  const text = editor.val();
  if (text.length > lintController.largeFileBytes || !/[ \t](?:\r?\n|$)/.test(text)) {
    if (editingSession) { editingSession = null; showLintResult(); }
    return;
  }
  if (!editingSession || editingSession.id !== store.activeId) {
    editingSession = { id: store.activeId, text: null, active: null, pending: new Set() };
  }
  const session = editingSession;
  let previous = session.active?.start;
  if (session.text !== text) {
    if (session.text !== null) {
      const edit = diffEdit(session.text, text);
      const mapStart = start => start > edit.from && start < edit.to ? undefined : mappedOffset(start, [edit]);
      previous = previous === undefined ? undefined : mapStart(previous);
      session.pending = new Set([...session.pending].map(mapStart).filter(start => start !== undefined));
    }
    session.units = sourceUnits(editor, text);
    session.text = text;
  }
  if (!session.units.length) { editingSession = null; return; }
  const current = editingUnit(editor, session.units);
  if (!current) return;
  if (previous !== undefined && previous !== current.start) session.pending.add(previous);
  session.pending.delete(current.start);
  const changed = session.active?.start !== current.start || session.active?.end !== current.end;
  session.active = current;
  if (changed) showLintResult();
  if (session.pending.size && !session.running) void cleanDepartedBlocks(session);
}

async function cleanDepartedBlocks(session) {
  if (!store.lint.autoFixMD009) { session.pending.clear(); return; }
  if (session.running) return session.running;
  const text = session.text;
  const candidates = session.units.filter(unit => session.pending.has(unit.start) && /[ \t](?:\r?\n|$)/.test(text.slice(unit.start, unit.end)));
  session.pending.clear();
  if (!candidates.length) return;
  const path = store.active.path;
  session.running = (async () => {
    const project = path ? await projectConfigFor(path) : null;
    const base = resolveBaseLintConfig({
      presetConfig: await loadPresetConfig(store.lint.preset),
      projectConfig: project?.config,
      useProjectConfig: store.lint.useProjectConfig,
      rules: store.lint.rules,
    });
    const config = withFileTypeOverrides(base, path);
    if (session !== editingSession || !lintController.enabled) return;
    const configKey = JSON.stringify(config);
    const cached = markdownlintResult;
    const problems = cached?.state === 'ready' && cached.docKey === session.id && cached.text === text && cached.configKey === configKey
      ? cached.problems : await lintController.lintOnce(text, config);
    if (session !== editingSession || store.activeId !== session.id || editor.readonly || !store.lint.autoFixMD009) return;
    if (text !== editor.val()) {
      // Recheck only departed blocks whose exact text still occupies the mapped span.
      const current = editor.val();
      const change = diffEdit(text, current);
      for (const unit of candidates) {
        const start = mappedOffset(unit.start, [change]);
        if (current.startsWith(text.slice(unit.start, unit.end), start) && start !== session.active?.start) session.pending.add(start);
      }
      return;
    }
    const edits = problems.filter(problem => problem.code === 'MD009' && problem.fix && candidates.some(unit =>
      unit.start !== session.active?.start && ownsOffset(unit, problem.fix.from) && problem.fix.to <= unit.end)).map(problem => problem.fix);
    if (!edits.length) return;
    let next = text;
    for (const edit of edits.slice().reverse()) next = applyEdit(next, edit);
    if (editor.sourceMode()) {
      const field = editor.sourceElement;
      const original = store.active.content;
      const start = mappedOffset(field.selectionStart, edits);
      const end = mappedOffset(field.selectionEnd, edits);
      const direction = field.selectionDirection;
      const edit = diffEdit(text, next);
      if (field.hasFocus()) applySourceTextEdit(edit);
      else field.replaceRange(edit.from, edit.to, edit.insert);
      field.setSelectionRange(start, end, direction);
      if (original.includes('\r\n') && original.replace(/\r\n/g, '\n') === text) {
        let raw = original;
        for (const fix of edits.slice().reverse()) {
          raw = applyEdit(raw, { ...fix, from: rawSourceOffset(original, fix.from), to: rawSourceOffset(original, fix.to) });
        }
        baselineValue = field.value;
        store.active.content = raw;
        render();
        scheduleSave();
      }
    } else {
      const prefix = editor.documentSource.prefix.length;
      if (edits[0].from < prefix) return;
      if (editor.mode === 'visual') editor.applyVisualBodyChange(next.slice(prefix), { preserveSelection: true });
      else editor.hybridView.applyTrailingSpaceFixes(next.slice(prefix), offset => mappedOffset(prefix + offset, edits) - prefix);
    }
    capture();
  })().catch(error => {
    if (lintController.enabled) { globalError = errorMessage(error); render(); }
  }).finally(() => { session.running = null; });
  await session.running;
  if (session === editingSession && session.pending.size && !session.finishing) queueEditingBlockUpdate();
}

async function finishEditingBlock() {
  trackEditingBlock();
  const session = editingSession;
  if (!session || session.id !== store.activeId) return;
  session.finishing = true;
  if (session.running) await session.running;
  if (session.active) session.pending.add(session.active.start);
  session.active = null;
  await cleanDepartedBlocks(session);
  if (editingSession === session) editingSession = null;
}

function showLintResult() {
  if (!markdownlintResult || markdownlintResult.docKey !== store.active?.id) return;
  lintPanel.setResult(combinedLintResult());
  syncLintMarkers();
}

function handleLintResult(result) {
  if (!store.active || result.docKey !== store.active.id) return;
  markdownlintResult = { ...result, configKey: lintController.configKey };
  queueEditingBlockUpdate();
  showLintResult();
}

function handleBBCodeResult(result) {
  if (!store.active || result.docKey !== store.active.id) return;
  bbcodeResult = result;
  showLintResult();
}

function applyBBCodeWarningsEnabled() {
  if (store.lint.enabled) bbcodeController.enable();
  else { bbcodeController.disable(); bbcodeResult = null; }
}

// Global scope, overridden by the file's own `bbcodeLint` front matter value.
function bbcodeWarningsState(path = store.active?.path, content = store.active?.content || '') {
  const fileValue = readBBCodeLintProperty(content);
  const scopeDefault = bbcodeScopeDefault(store.lint.bbcodeScope, path);
  return { active: bbcodeWarningsActive(store.lint.bbcodeScope, path, fileValue), fileValue, scopeDefault };
}

function bbcodeWarningsForActive() {
  return Boolean(store.active && store.lint.enabled && bbcodeWarningsState().active);
}

function renderBBCodeFileToggle() {
  if (!store.active) return;
  const state = bbcodeWarningsState();
  const scopeLabel = BBCODE_SCOPES.find(scope => scope.id === store.lint.bbcodeScope)?.label || '';
  const source = state.fileValue === null
    ? `${state.active ? 'On' : 'Off'} by the global setting (${scopeLabel}).`
    : `${state.active ? 'On' : 'Off'} because this file sets bbcodeLint: ${state.fileValue}.`;
  lintPanel.setBBCodeFileState({ checked: state.active, title: source });
}

// Writes `bbcodeLint` into the front matter (removed when it would equal the global default).
async function setBBCodeWarningsForFile(enabled) {
  capture();
  if (!store.active) return;
  const current = editor.val();
  const state = bbcodeWarningsState(store.active.path, current);
  const next = withBBCodeLintProperty(current, enabled === state.scopeDefault ? null : enabled);
  if (next === current) { renderBBCodeFileToggle(); return; }
  if (editor.sourceMode()) {
    applySourceTextEdit(diffEdit(current, next));
  } else {
    // Front matter is outside the Visual/Hybrid editor body: update the prefix in place so undo
    // history and the body stay untouched (the Properties panel refreshes with it).
    const parsed = readDocumentSource(next, /\.mdbbcode$/i.test(store.active.path || ''));
    editor.replacePrefix(parsed.prefix);
  }
  capture();
  updateLint();
  showLintResult();
  renderBBCodeFileToggle();
}

async function disableLintRuleForFile(code) {
  capture();
  if (!store.active || !/^MD\d{3}$/i.test(code || '')) return;
  const normalized = code.trim().toUpperCase();
  const current = editor.val();
  const existing = readLintDisableProperty(current);
  if (existing.includes(normalized)) return;
  const next = withLintDisableProperty(current, [...existing, normalized]);
  if (next === current) return;
  if (editor.sourceMode()) {
    applySourceTextEdit(diffEdit(current, next));
  } else {
    const parsed = readDocumentSource(next, /\.mdbbcode$/i.test(store.active.path || ''));
    editor.replacePrefix(parsed.prefix);
  }
  capture();
  updateLint({ immediate: true });
  showLintResult();
}

// Inline markers load as their own chunk the first time a result is ready with markers on.
function syncLintMarkers() {
  const result = lintPanel?.result;
  const visible = store.lint.enabled && store.lint.markers && result?.state === 'ready' && result.docKey === store.active?.id;
  if (!visible) { lintMarkers?.clear(); return; }
  if (!lintMarkers) {
    lintMarkersLoading ??= import('./lint/lint-markers.js').then(({ LintMarkers }) => {
      lintMarkers = new LintMarkers({ elements, getEditor: () => editor, onFix: problem => { void runAction(() => fixLintProblem(problem)); } });
      syncLintMarkers();
    }).catch(error => { lintMarkersLoading = null; globalError = errorMessage(error); render(); });
    return;
  }
  lintMarkers.show(result, store.active.content);
}

// ==> Lint Quick Fixes - every fix goes through the editor and then capture()/autosave <==
function applySourceTextEdit(edit) {
  const field = editor.sourceElement;
  field.focus();
  editor.syncSnapshotSelection();
  editor.breakHistoryCoalescing();
  field.replaceRange(edit.from, edit.to, edit.insert, { notify: true });
  field.scrollTo(field.selectionStart, 'nearest');
  editor.breakHistoryCoalescing();
}

// Source counts each line break as one character; edits computed on a file with \r\n are moved to match.
function sourceEditFor(edit, text) {
  const offset = at => at - (text.slice(0, at).match(/\r\n/g)?.length ?? 0);
  return { from: offset(edit.from), to: offset(edit.to), insert: edit.insert.replaceAll('\r\n', '\n') };
}

async function confirmVisualFix() {
  const choice = await choose('Fix in Visual Mode', 'Fixing in Visual mode resets undo history.', [['fix', 'Fix Anyway'], ['source', 'Switch to Source'], ['cancel', 'Cancel']], undefined, { promptId: 'visual-fix-reset-undo' });
  if (choice === 'source') await changeMode('source');
  return choice;
}

// Applies one edit computed against `expectedText`; returns false when the document has moved on.
async function applyLintEdit(edit, expectedText) {
  capture();
  if (editor.sourceMode() && expectedText.includes('\r\n')) {
    if (store.active.content !== expectedText) return false;
    applySourceTextEdit(sourceEditFor(edit, expectedText));
    return true;
  }
  if (editor.val() !== expectedText) return false;
  if (editor.mode === 'visual') {
    // Preferred: patch only the changed top-level blocks as one undoable transaction (Ctrl+Z/Ctrl+Y).
    const prefixLength = editor.documentSource?.prefix?.length || 0;
    const forceFallback = Boolean(window.__mbbTestHooks?.forceVisualFixFallback);
    if (!forceFallback && edit.from >= prefixLength && editor.applyVisualBodyChange(applyEdit(expectedText, edit).slice(prefixLength))) {
      capture();
      return true;
    }
    const choice = await confirmVisualFix();
    if (choice === 'cancel') return true;
    if (choice === 'source') {
      return applyLintEdit(edit, expectedText);
    }
    const scroller = activeEditorScroller();
    const scrollTop = scroller?.scrollTop ?? 0;
    const historyEntry = store.active?.id ? tabHistoryStore.get(store.active.id) : null;
    historyEntry?.stack?.clear();
    if (historyEntry) historyEntry.hybrid = null;
    safetyNotice = editor.load(applyEdit(expectedText, edit), editor.mode, store.active.path, { tabHistory: historyEntry });
    capture();
    if (scroller) scroller.scrollTop = scrollTop;
    return true;
  }
  if (editor.sourceMode()) { applySourceTextEdit(edit); return true; }
  const prefixLength = editor.documentSource?.prefix?.length || 0;
  if (edit.from < prefixLength) {
    safetyNotice = editor.load(applyEdit(expectedText, edit), editor.mode, store.active.path);
    capture();
    return true;
  }
  editor.hybridView.replaceBodyRange(edit.from - prefixLength, edit.to - prefixLength, edit.insert);
  capture();
  return true;
}

function relintNow() {
  if (!store.active || !lintController.enabled) return;
  lintPanel.showPending(store.active.id);
  lintController.update(store.active.id, store.active.content, { immediate: true, force: true });
}

async function fixLintProblem(problem) {
  const result = lintPanel.result;
  if (!problem?.fix || result?.state !== 'ready') return;
  if (!await applyLintEdit(problem.fix, result.text)) relintNow();
}

async function fixAllLintProblems() {
  capture();
  if (!store.active || !lintController.enabled) return;
  const before = editor.val();
  const fixed = await lintController.fixAll(before);
  if (fixed === before) return;
  if (!await applyLintEdit(diffEdit(before, fixed), before)) relintNow();
}

async function setLintEnabled(enabled) {
  const next = Boolean(enabled);
  if (store.lint.enabled === next) return;
  store.lint = { ...store.lint, enabled: next };
  applyLintEnabled();
  await persist();
}

function applyLintEnabled() {
  if (store.lint.enabled) {
    lintController.setTiming({ debounceMs: store.lint.debounceMs, largeFileBytes: store.lint.largeFileKB * 1024 });
    const presetConfig = presetConfigSync(store.lint.preset);
    if (presetConfig && !(store.lint.useProjectConfig && projectLintState?.config)) {
      const base = resolveBaseLintConfig({
        presetConfig,
        projectConfig: projectLintState?.config,
        useProjectConfig: store.lint.useProjectConfig,
        rules: store.lint.rules,
      });
      activeBaseLintConfig = withFileTypeOverrides(base, store.active?.path);
      lintController.setConfig(effectiveLintConfig());
    }
    lintController.enable();
    applyBBCodeWarningsEnabled();
    lintPanel.setEnabled(true);
    updateLint();
    void refreshLintConfig();
  } else {
    lintConfigToken++;
    editingSession = null;
    projectLintState = null;
    folderAudit?.cancel();
    lintController.disable();
    applyBBCodeWarningsEnabled();
    markdownlintResult = null;
    lintPanel.setEnabled(false);
  }
  editor?.properties?.render();
  syncLintMarkers();
  settingsDialog?.sync();
}

// Effective config: the nearest project .markdownlint.json(c) when one exists, otherwise the
// chosen preset merged with the rule overrides. Project discovery loads only while linting is on.
// Nearest project .markdownlint.json(c) for a file (lazy module, per-folder cache).
async function projectConfigFor(path, { recheck = false } = {}) {
  if (!projectConfigFinder) {
    const { ProjectConfigFinder } = await import('./lint/lint-project-config.js');
    projectConfigFinder ??= new ProjectConfigFinder(backend.readFile);
  }
  if (recheck) projectConfigFinder.clear();
  // An unlocked Folder Browser root just follows the active file's folder, so only a locked root bounds the walk.
  const workspaceRoot = store.folderBrowser?.rootLocked ? store.folderBrowser.rootPath : null;
  return projectConfigFinder.find(path, workspaceRoot).catch(error => ({ path, error: errorMessage(error) }));
}

// ==> Folder Audit - Lint tab Folder scope, loaded and run only on demand <==
let folderAudit = null;
async function runFolderAudit() {
  if (!store.lint.enabled) return;
  if (!folderAudit) {
    const { FolderAuditView } = await import('./lint/lint-folder-audit.js');
    folderAudit ??= new FolderAuditView(elements['lint-folder'], {
      getRoot: () => store.folderBrowser?.rootPath || null,
      listDirectory: path => backend.listDirectory(path, false),
      readFile: path => backend.readFile(path),
      lintText: async (text, path) => {
        const project = await projectConfigFor(path);
        const base = resolveBaseLintConfig({
          presetConfig: await loadPresetConfig(store.lint.preset),
          projectConfig: project?.config,
          useProjectConfig: store.lint.useProjectConfig,
          rules: store.lint.rules,
        });
        const config = withDisabledRules(withFileTypeOverrides(base, path), readLintDisableProperty(text));
        const problems = await lintController.lintOnce(text, config);
        // The BBCode pass follows the same scope and per-file bbcodeLint rule as the open document.
        if (!bbcodeWarningsState(path, text).active || text.length > BBCODE_WARNINGS_MAX_KB * 1024) return problems;
        const bbcode = await bbcodeController.lintOnce(text, { target: normalizeBBCodeTarget(store.bbcodeTarget), path });
        return [...problems, ...bbcode];
      },
      openProblem: (path, problem) => runAction(async () => {
        await openPaths([path]);
        lintPanel.jumpTo(problem);
      }),
    });
  }
  await folderAudit.run();
}

async function refreshLintConfig({ recheck = false } = {}) {
  if (!store.lint.enabled) return;
  const token = ++lintConfigToken;
  const timingChanged = lintController.setTiming({ debounceMs: store.lint.debounceMs, largeFileBytes: store.lint.largeFileKB * 1024 });
  const presetConfig = await loadPresetConfig(store.lint.preset);
  const documentPath = store.active?.path;
  const project = documentPath ? await projectConfigFor(documentPath, { recheck }) : null;
  if (token !== lintConfigToken || !store.lint.enabled) return;
  projectLintState = project;
  const base = resolveBaseLintConfig({
    presetConfig,
    projectConfig: project?.config,
    useProjectConfig: store.lint.useProjectConfig,
    rules: store.lint.rules,
  });
  activeBaseLintConfig = withFileTypeOverrides(base, documentPath);
  const configChanged = lintController.setConfig(effectiveLintConfig());
  settingsDialog?.sync();
  if (configChanged || timingChanged) updateLint();
}

async function updateLintSettings(patch) {
  store.lint = normalizeLintSettings({ ...store.lint, ...patch });
  applyBBCodeWarningsEnabled();
  await refreshLintConfig();
  updateLint();
  showLintResult();
  settingsDialog?.sync();
  await persist();
}

async function resolveLocalTargetInfo(target, { isWiki = false } = {}) {
  const entries = fileLinkIndex ? await fileLinkIndex.ensureIndexed() : [];
  const resolved = isWiki
    ? resolveWikiLinkTarget(target, entries, store.active?.path || null)
    : resolveLocalLinkPath(store.active?.path || null, target, entries);
  if (!resolved) throw new Error(`Linked file could not be resolved: ${target}`);
  const info = await backend.pathInfo(resolved).catch(() => null);
  const canonicalOrDirect = info?.exists && info.path ? info.path : resolved;
  const resolvedKey = pathKey(resolved);
  const canonicalKey = pathKey(canonicalOrDirect);
  const indexedMatch = entries.find(entry => pathKey(entry.path) === canonicalKey || pathKey(entry.path) === resolvedKey);
  const isDir = Boolean(info?.isDir || indexedMatch?.isDir || /[\\/]$/.test(String(target || '').split(/[?#]/)[0]));
  return { resolved, info, canonicalOrDirect, isDir };
}

function jumpToHeadingAnchor(fragment, { x, y } = {}) {
  const headings = enrichOutlineHeadings(extractOutlineHeadings(editor, { includeLineIndices: true }));
  const matches = matchHeadingTargets(headings, fragment);
  if (!matches.length) {
    showToast({ title: 'Heading Not Found', body: `#${String(fragment || '').replace(/^#+/, '')}` });
    return false;
  }
  if (matches.length === 1) {
    jumpToHeadingAndExpand(elements, editor, matches[0]);
    return true;
  }
  const items = matches.map(heading => {
    const linePart = Number.isInteger(heading.lineIndex) ? `Line ${heading.lineIndex + 1}` : '';
    const detail = [heading.parentPath, linePart].filter(Boolean).join(' · ');
    return {
      icon: 'tag',
      label: detail ? `${heading.text} — ${detail}` : heading.text,
      action: () => jumpToHeadingAndExpand(elements, editor, heading),
    };
  });
  const rect = elements['editor-host']?.getBoundingClientRect();
  const menuX = typeof x === 'number' ? x : Math.round((rect?.left ?? 80) + 120);
  const menuY = typeof y === 'number' ? y : Math.round((rect?.top ?? 80) + 80);
  openPopupMenu(menuX, menuY, items, { className: 'heading-disambig-menu' });
  return true;
}

async function openLinkedTarget(target, options = {}) {
  const isWiki = Boolean(options?.isWiki);
  const { filePart, fragment } = parseLinkAnchor(target, { isWiki });
  if (fragment && !filePart) {
    jumpToHeadingAnchor(fragment, options);
    return;
  }
  const fileTarget = filePart || target;
  const { resolved, info, canonicalOrDirect, isDir } = await resolveLocalTargetInfo(fileTarget, { isWiki });
  if (isDir) {
    if (info && !info.exists) throw new Error(`Linked folder does not exist: ${resolved}`);
    await folderBrowser?.focusFolder(canonicalOrDirect);
    return;
  }
  const existing = findOpenDocument(canonicalOrDirect, { canonicalPath: info?.canonicalPath });
  if (existing) {
    await activate(existing.id);
    if (fragment) jumpToHeadingAnchor(fragment, options);
    else editor.focus();
    return;
  }
  if (info && !info.exists) throw new Error(`Linked file does not exist: ${resolved}`);
  await openPaths([canonicalOrDirect]);
  if (fragment) jumpToHeadingAnchor(fragment, options);
  else editor.focus();
}

async function searchLinkHeadings(trigger) {
  if (!trigger) return [];
  const fileQuery = String(trigger.fileQuery || '').trim();
  if (!fileQuery) {
    return filterHeadingSuggestions(extractMarkdownHeadings(editor?.val() || ''), trigger.query);
  }
  if (!fileLinkIndex) return [];
  const candidates = await fileLinkIndex.search(fileQuery, { filterKind: 'file', limit: 8 });
  const needle = fileQuery.toLowerCase();
  const targetEntry = candidates.find(entry => linkTitleFromFile(entry).toLowerCase() === needle || entry.name.toLowerCase() === needle)
    || candidates[0];
  if (!targetEntry) return [];
  const targetKey = pathKey(targetEntry.path);
  const openDoc = store.documents.find(doc => pathKey(doc.path) === targetKey);
  let content = openDoc?.content;
  if (typeof content !== 'string') {
    try { content = (await backend.readFile(targetEntry.path))?.content || ''; } catch { content = ''; }
  }
  if (!content) return [];
  const filePrefix = linkTitleFromFile(targetEntry);
  const headings = extractMarkdownHeadings(content).map(item => ({ ...item, filePrefix }));
  return filterHeadingSuggestions(headings, trigger.query);
}

async function revealLinkedTarget(target, { isWiki = false } = {}) {
  if (!target || /^(?:https?:\/\/|mailto:|#)/i.test(target)) return;
  const { resolved, info, canonicalOrDirect } = await resolveLocalTargetInfo(target, { isWiki });
  if (info && !info.exists) throw new Error(`Linked item does not exist: ${resolved}`);
  await backend.revealInExplorer(canonicalOrDirect);
}

async function loadLocalLinkPreview(target, { isWiki = false } = {}) {
  if (!normalizeLinkHoverPreviews(store.preferences.linkHoverPreviews)) return null;
  if (!isMarkdownPreviewTarget(target, { isWiki })) return null;
  const { filePart, fragment } = parseLinkAnchor(target, { isWiki });
  if (!filePart) return null;
  let targetInfo;
  try {
    targetInfo = await resolveLocalTargetInfo(filePart, { isWiki });
  } catch {
    return null;
  }
  const { resolved, info, canonicalOrDirect, isDir } = targetInfo;
  if (isDir || (info && !info.exists)) return null;
  if (!/\.(?:md|markdown|mdbbcode)$/i.test(canonicalOrDirect)) return null;
  const targetKey = pathKey(canonicalOrDirect);
  const openDoc = store.documents.find(doc => pathKey(doc.path) === targetKey || (doc.canonicalPath && pathKey(doc.canonicalPath) === targetKey));
  const cacheKey = `${targetKey}#${fragment.toLowerCase()}`;
  if (!openDoc && linkExcerptCache.has(cacheKey)) {
    return linkExcerptCache.get(cacheKey);
  }
  let content = openDoc?.content;
  if (typeof content !== 'string') {
    try {
      const snapshot = await backend.readFile(canonicalOrDirect);
      content = snapshot?.content;
    } catch {
      return null;
    }
  }
  if (typeof content !== 'string') return null;
  const normalizedTarget = normalizeFolderPath(canonicalOrDirect || resolved);
  const normalizedRoot = normalizeFolderPath(store.folderBrowser.rootPath || '');
  let displayPath = normalizedTarget;
  if (normalizedRoot && isPathInsideRoot(normalizedTarget, normalizedRoot)) {
    const prefixLen = normalizedRoot.length + (normalizedRoot.endsWith('\\') ? 0 : 1);
    displayPath = normalizedTarget.slice(prefixLen).replace(/\\/g, '/');
  } else {
    displayPath = normalizedTarget.replace(/\\/g, '/').split('/').slice(-2).join('/');
  }
  const preview = extractDocExcerpt(content, {
    filePath: normalizedTarget,
    folderLabel: displayPath,
    fragment,
  });
  if (!openDoc) {
    if (linkExcerptCache.size >= MAX_EXCERPT_CACHE) {
      const oldestKey = linkExcerptCache.keys().next().value;
      linkExcerptCache.delete(oldestKey);
    }
    linkExcerptCache.set(cacheKey, preview);
  }
  return preview;
}

// ==> Settings Dialog - loaded on first open so it adds nothing to startup <==
function settingsHost() {
  return {
    getState: () => ({
      theme: themePreference ?? 'auto',
      bbcodeTarget: normalizeBBCodeTarget(store.bbcodeTarget),
      autoSyncMdbbcodeTxt: normalizeAutoSyncMdbbcodeTxt(store.autoSyncMdbbcodeTxt),
      viewportWidth: normalizeViewportWidth(store.viewportWidth),
      customWidth: store.customWidth,
      outlineMode: normalizeOutlineMode(store.outlineMode),
      lineNumbers: normalizeLineNumbers(store.lineNumbers),
      propertiesPanel: store.propertiesPanel.behavior,
      tabCloseButton: normalizeTabCloseButton(store.preferences.tabCloseButton),
      previewTabs: normalizePreviewTabs(store.preferences.previewTabs),
      isDev: Boolean(runtimeInfo?.isDev),
      fileAssociations: normalizeFileAssociations(store.preferences.fileAssociations),
      fileAssociationsStatus,
      proseFont: store.preferences.proseFont,
      sourceFont: store.preferences.sourceFont,
      ligatures: normalizeLigaturesMode(store.preferences.ligatures),
      collapseSiblings: Boolean(store.folderBrowser.collapseSiblings),
      linkSearch: normalizeLinkSearchSettings(store.preferences.linkSearch),
      linkHoverPreviews: normalizeLinkHoverPreviews(store.preferences.linkHoverPreviews),
      codeBlockWrap: normalizeCodeBlockWrap(store.preferences.codeBlockWrap),
      codeBlockMaxLines: normalizeCodeBlockMaxLines(store.preferences.codeBlockMaxLines),
      lint: store.lint,
      project: store.lint.enabled ? projectLintState : null,
      dismissedPrompts: store.preferences.dismissedPrompts,
    }),
    setLinkSearch: patch => runAction(async () => {
      store.preferences.linkSearch = normalizeLinkSearchSettings({ ...store.preferences.linkSearch, ...patch });
      fileLinkIndex?.invalidate();
      clearLinkExcerptCache();
      settingsDialog?.sync();
      await persist();
    }),
    setLinkHoverPreviews: enabled => runAction(async () => {
      store.preferences.linkHoverPreviews = normalizeLinkHoverPreviews(enabled);
      clearLinkExcerptCache();
      settingsDialog?.sync();
      await persist();
    }),
    setCodeBlockWrap: enabled => runAction(async () => {
      store.preferences.codeBlockWrap = normalizeCodeBlockWrap(enabled);
      renderCodeBlockPrefs();
      settingsDialog?.sync();
      await persist();
    }),
    setCodeBlockMaxLines: maxLines => runAction(async () => {
      store.preferences.codeBlockMaxLines = normalizeCodeBlockMaxLines(maxLines);
      renderCodeBlockPrefs();
      settingsDialog?.sync();
      await persist();
    }),
    setPromptShown: (id, shown) => runAction(async () => {
      const next = { ...store.preferences.dismissedPrompts };
      if (shown) delete next[id];
      else next[id] = DISMISSABLE_PROMPTS.find(prompt => prompt.id === id)?.defaultChoice;
      store.preferences.dismissedPrompts = normalizeDismissedPrompts(next);
      settingsDialog?.sync();
      await persist();
    }),
    resetPrompts: () => runAction(async () => {
      store.preferences.dismissedPrompts = {};
      settingsDialog?.sync();
      await persist();
    }),
    setTheme: theme => { if (theme !== themePreference) titleBar.chooseTheme(theme); },
    setBBCodeTarget: target => runAction(() => setBBCodeTarget(target)),
    setAutoSyncMdbbcodeTxt: enabled => runAction(() => setAutoSyncMdbbcodeTxt(enabled)),
    setViewportWidth: (mode, width) => runAction(() => setViewportWidth(mode, width)),
    setOutlineMode: mode => runAction(() => setOutlineMode(mode)),
    setLineNumbers: enabled => runAction(() => setLineNumbers(enabled)),
    setPropertiesPanel: behavior => runAction(() => updatePropertiesPanel({ behavior })),
    setTabCloseButton: mode => runAction(async () => {
      store.preferences.tabCloseButton = normalizeTabCloseButton(mode);
      render();
      settingsDialog?.sync();
      await persist();
    }),
    setPreviewTabs: enabled => runAction(async () => {
      store.preferences.previewTabs = normalizePreviewTabs(enabled);
      settingsDialog?.sync();
      await persist();
    }),
    setFileAssociations: nextIds => runAction(async () => {
      const normalized = normalizeFileAssociations(nextIds);
      store.preferences.fileAssociations = normalized;
      try {
        fileAssociationsStatus = await backend.applyFileAssociations(normalized);
      } catch (error) {
        globalError = errorMessage(error);
        render();
      }
      settingsDialog?.syncFileAssociations?.();
      await persist();
    }),
    refreshFileAssociationsStatus: () => refreshFileAssociationsStatus(),
    openDefaultApps: () => runAction(() => backend.openDefaultApps()),
    listEditorFonts: () => invoke('list_editor_fonts'),
    setEditorFont: (key, family) => runAction(async () => {
      store.preferences[key] = family;
      render();
      await persist();
    }),
    setLigatures: mode => runAction(async () => {
      store.preferences.ligatures = normalizeLigaturesMode(mode);
      editor.setLigaturesMode(store.preferences.ligatures);
      settingsDialog?.sync();
      await persist();
    }),
    setCollapseSiblings: enabled => runAction(() => setCollapseSiblings(enabled)),
    setLintEnabled: enabled => runAction(() => setLintEnabled(enabled)),
    updateLint: patch => runAction(() => updateLintSettings(patch)),
    loadPresetConfig: preset => loadPresetConfig(preset),
    loadStylePresets: async () => (await stylePresets()).loadStylePresets(backend),
    saveStylePresets: async presets => (await stylePresets()).saveStylePresets(backend, presets),
    mountAboutSection: container => whatsNew?.mountAboutSection(container),
    openUrl: url => runAction(() => invoke('open_external_url', { url })),
  };
}

// Both entry points save appearance.json and update the native window through this command.
// The button shows a theme as soon as it is picked, so it goes back to the current one when the change fails.
async function changeTheme(theme) {
  try {
    themePreference = await backend.setThemePreference(theme);
  } finally {
    titleBar?.setTheme(themePreference ?? 'auto');
  }
  settingsDialog?.sync();
  await waitForNativeTheme(themePreference);
}

async function setCollapseSiblings(enabled) {
  const next = Boolean(enabled);
  if (Boolean(store.folderBrowser.collapseSiblings) === next) return;
  store.folderBrowser.collapseSiblings = next;
  folderBrowser?.syncCollapseSiblings();
  settingsDialog?.sync();
  await persist();
}

async function refreshFileAssociationsStatus() {
  try {
    fileAssociationsStatus = await backend.getFileAssociationsStatus(normalizeFileAssociations(store.preferences.fileAssociations));
    settingsDialog?.syncFileAssociations?.();
  } catch { /* ignore status read failures in non-Windows or mock environments */ }
}

async function openSettings(page) {
  if (themePreference === null) themePreference = await backend.getThemePreference().catch(() => 'auto');
  if (!settingsDialog) {
    const { SettingsDialog } = await import('./settings/settings-dialog.js');
    settingsDialog ??= new SettingsDialog(elements['settings-dialog'], settingsHost());
  }
  capture();
  await settingsDialog.open(page);
}

// ==> Style Presets - loaded on first use so they add nothing to startup <==
async function stylePresets() {
  stylePresetsModule ??= await import('./style-presets-menu.js');
  return stylePresetsModule;
}

function stylePresetsHost() {
  return {
    backend,
    editor,
    path: () => store.active?.path || null,
    formatFilter: syncFormatFilterState().effectiveFormat,
    choose,
    dialogInput: () => elements['dialog-input'].value.trim(),
    // One edit through the lint-fix path: a Source undo step, a patched Visual transaction, or a Hybrid body edit.
    applyText: async (next, expected) => {
      if (!await applyLintEdit(diffEdit(expected, next), expected)) throw new Error('The document changed while applying the preset. Try again.');
    },
    openSettings: () => openSettings('presets'),
    runAction,
  };
}

async function openStylePresets(request = {}) {
  if (!store.active || editor.readonly) return;
  capture();
  const module = await stylePresets();
  await module.openStylePresetsMenu(stylePresetsHost(), request);
}

async function openShortcutsHelp() {
  if (!shortcutsDialog) {
    const { ShortcutsDialog } = await import('./shortcuts-dialog.js');
    shortcutsDialog ??= new ShortcutsDialog(elements['shortcuts-dialog']);
  }
  capture();
  shortcutsDialog.open(() => editor.focus());
}

async function openCommandPalette() {
  if (!commandPalette) {
    const { CommandPalette } = await import('./command-palette.js');
    commandPalette ??= new CommandPalette(elements['command-palette']);
  }
  capture();
  commandPalette.open({
    headings: extractOutlineHeadings(editor),
    tabs: store.documents.filter(documentRecord => documentRecord.open).map(documentRecord => ({
      id: documentRecord.id,
      name: documentName(documentRecord),
      path: documentRecord.path,
      dirty: documentRecord.content !== documentRecord.savedContent,
    })),
    activeTabId: store.activeId,
    mode: editor.mode,
    previewOpen,
    lineNumbers: normalizeLineNumbers(store.lineNumbers),
    bbcodeTarget: activeBBCodeTarget(),
    splitOpen: Boolean(store.splitPanes?.enabled),
    sameFileSplit: isSameDocumentInBothPanes(store.splitPanes),
    syncScroll: store.splitPanes?.syncScroll !== false,
  }, {
    onExecute: item => runAction(async () => {
      if (item.kind === 'heading') {
        jumpToOutlineHeading(elements, editor, item.heading);
        documentOutline?.updateActiveHeading();
      } else if (item.kind === 'tab') {
        if (item.tabId === store.activeId) editor.focus();
        else await activate(item.tabId);
      } else if (item.kind === 'command') {
        if (item.action === 'mode') await changeMode(item.value);
        else if (item.action === 'preview') { toggleBBCodePreview(); editor.focus(); }
        else if (item.action === 'toggle-split') {
          if (store.splitPanes?.enabled) await closeSplitView();
          else await splitRightWithDoc(store.activeId);
        }
        else if (item.action === 'swap-panes') await swapPanes();
        else if (item.action === 'focus-other-pane') {
          if (store.splitPanes?.enabled) focusPane(otherPaneSide(activePaneSide()), { focusEditor: true });
        }
        else if (item.action === 'toggle-sync-scroll') { await toggleSplitSyncScroll(); editor.focus(); }
        else if (item.action === 'line-numbers') { await setLineNumbers(!store.lineNumbers); editor.focus(); }
        else if (item.action === 'copy') { await copySource(); editor.focus(); }
        else if (item.action === 'export') { await exportBBCode(); editor.focus(); }
        else if (item.action === 'shortcuts') await openShortcutsHelp();
        else if (item.action === 'whats-new') {
          if (settingsDialog?.isOpen()) elements['settings-dialog'].close();
          whatsNew?.openHistory();
        }
        else if (item.action === 'style-presets') await openStylePresets();
      }
    }),
    onCancel: () => editor.focus(),
  });
}

async function updatePropertiesPanel(patch) {
  const next = normalizePropertiesPanel({ ...store.propertiesPanel, ...patch });
  if (next.behavior === store.propertiesPanel.behavior && next.collapsed === store.propertiesPanel.collapsed) return;
  store.propertiesPanel = next;
  settingsDialog?.sync();
  await persist();
}

async function setRightPanelTab(tab) {
  if (store.rightPanelTab === tab) return;
  store.rightPanelTab = tab;
  await persist();
}

async function setOutlineMode(mode) {
  const next = normalizeOutlineMode(mode);
  if (store.outlineMode === next) return;
  store.outlineMode = next;
  documentOutline?.setMode(next, false);
  settingsDialog?.sync();
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
  await persist();
}

async function setAutoSyncMdbbcodeTxt(enabled) {
  const next = normalizeAutoSyncMdbbcodeTxt(enabled);
  if (normalizeAutoSyncMdbbcodeTxt(store.autoSyncMdbbcodeTxt) === next) return;
  store.autoSyncMdbbcodeTxt = next;
  settingsDialog?.sync();
  await persist();
  const active = store.active;
  if (next && active?.path && !active.error && isMdbbcode(active.path)) {
    await flushAndSync(active, { forceSync: true });
  } else if (active) {
    if (!next) {
      const remaining = resolveSyncTargets({
        sourcePath: active.path,
        source: active.content,
        autoSyncMdbbcodeTxt: false,
      });
      if (!remaining.length) active.outputSync = null;
    }
    editor?.syncPropertiesOutput?.();
    render();
  }
}

async function setBBCodeTarget(target) {
  const next = normalizeBBCodeTarget(target);
  if (!activeExplicitBBCodeFormat()) store.formatMode = 'bbcode';
  store.bbcodeTarget = next;
  if (!editor.sourceMode() && editor.documentSource?.explicitTarget) {
    editor.setTarget(next);
  }
  render();
  await persist();
  const active = store.active;
  if (active?.path && !active.error && active.content === active.savedContent) {
    let explicitTarget = false;
    try {
      explicitTarget = readDocumentSource(active.content, isMdbbcode(active.path)).explicitTarget;
    } catch { return; }
    if (!explicitTarget) {
      const targets = resolveSyncTargets({
        sourcePath: active.path,
        source: active.content,
        autoSyncMdbbcodeTxt: normalizeAutoSyncMdbbcodeTxt(store.autoSyncMdbbcodeTxt),
      });
      if (targets.some(item => item.format === 'bbcode')) await syncDocument(active);
    }
  }
}

// ==> Section 3 - File Actions And Conflict Resolution <==
// `promptId` (one of DISMISSABLE_PROMPTS) adds "Don't Show This Again"; once ticked with a
// non-cancel choice, later calls return that choice without showing the dialog.
async function choose(title, message, choices, inputValue, { promptId = null } = {}) {
  capture();
  const dismissed = promptId ? store.preferences.dismissedPrompts?.[promptId] : null;
  if (dismissed && choices.some(([value]) => value === dismissed)) return dismissed;
  editor.readOnly(true);
  elements['dialog-title'].textContent = title;
  elements['dialog-message'].textContent = message;
  elements['dialog-input'].hidden = inputValue === undefined;
  elements['dialog-input'].value = inputValue ?? '';
  elements['dialog-dismiss'].hidden = !promptId;
  elements['dialog-dismiss-input'].checked = false;
  elements['dialog-actions'].replaceChildren();
  return new Promise((resolve, reject) => {
    for (const [value, label] of choices) {
      const button = document.createElement('button');
      button.textContent = label;
      button.onclick = () => elements['choice-dialog'].close(value);
      elements['dialog-actions'].append(button);
    }
    elements['dialog-input'].onkeydown = inputValue === undefined ? null : event => {
      if (event.key === 'Enter') { event.preventDefault(); elements['choice-dialog'].close(choices[0][0]); }
    };
    elements['choice-dialog'].onclose = () => {
      elements['dialog-input'].onkeydown = null;
      editor.readOnly(false);
      const choice = elements['choice-dialog'].returnValue || 'cancel';
      if (promptId && choice !== 'cancel' && elements['dialog-dismiss-input'].checked) {
        store.preferences.dismissedPrompts = { ...store.preferences.dismissedPrompts, [promptId]: choice };
        void persist().catch(() => {});
        settingsDialog?.sync();
      }
      resolve(choice);
    };
    elements['choice-dialog'].returnValue = 'cancel';
    try {
      elements['choice-dialog'].showModal();
    } catch (error) {
      elements['dialog-input'].onkeydown = null;
      editor.readOnly(false);
      reject(error);
      return;
    }
    if (inputValue !== undefined) { elements['dialog-input'].focus(); elements['dialog-input'].select(); }
  });
}

async function saveDocument(documentRecord = store.active, saveAs = false) {
  capture();
  if (!documentRecord.path || saveAs) {
    const activePath = documentRecord.path || documentRecord.suggestedPath;
    const selectedPath = await save({ defaultPath: activePath?.replace(/^\\\\\?\\/, '') || `${documentName(documentRecord)}.md`, filters: saveAsDialogFilters(activePath) });
    if (!selectedPath) return false;
    const targetPath = /\.(mdbbcode|md|markdown|txt)$/i.test(selectedPath) ? selectedPath : `${selectedPath}.md`;
    if (pathKey(documentRecord.path) === pathKey(targetPath)) return saveDocument(documentRecord, false);
    const previousContent = documentRecord.content;
    try { await store.saveAs(documentRecord, targetPath); }
    catch (error) {
      if (error.kind !== 'conflict') throw error;
      const snapshot = await backend.readFile(targetPath);
      const choice = await choose('Replace Existing File?', 'The selected file already exists. Replace its contents with this document?', [['replace', 'Replace File'], ['cancel', 'Cancel']]);
      if (choice !== 'replace') return false;
      await store.saveAs(documentRecord, targetPath, snapshot.revision);
    }
    if (store.activeId === documentRecord.id) {
      if (documentRecord.content !== previousContent) showDocument();
      else {
        editor.path = documentRecord.path;
        if (isMdbbcode(documentRecord.path) && !editor.sourceMode()) editor.showProperties();
      }
    }
    await syncDocument(documentRecord);
    if (folderBrowser) {
      const parent = parentDirectory(documentRecord.path);
      if (parent && store.folderBrowser.rootPath && parent.toLowerCase() === store.folderBrowser.rootPath.toLowerCase()) {
        await folderBrowser.refresh();
      }
      await folderBrowser.onActiveFileChanged(documentRecord.path);
    }
  } else {
    if (documentRecord.error?.kind === 'conflict' || documentRecord.error?.kind === 'missing') {
      return (await resolveConflict(documentRecord)) === 'resolved';
    }
    documentRecord.error = null;
    await flushAndSync(documentRecord, { forceSync: true });
  }
  await persist();
  render();
  scheduleSave();
  globalError = '';
  render();
  return true;
}

function removeClosedTab(documentRecord) {
  const closedIndex = tabActivationHistory.indexOf(documentRecord.id);
  if (closedIndex >= 0) tabActivationHistory.splice(closedIndex, 1);
  if (!documentRecord.path && hasDocumentContent(documentRecord.content)) documentRecord.open = false;
  else {
    store.documents = store.documents.filter(otherDocument => otherDocument.id !== documentRecord.id);
    store.saveQueues.delete(documentRecord.id);
    syncQueues.delete(documentRecord.id);
    tabHistoryStore.delete(documentRecord.id);
    if (loadedHistoryDocId === documentRecord.id) loadedHistoryDocId = null;
  }
  const wasActive = store.activeId === documentRecord.id;
  store.splitPanes = normalizeSplitState(store.splitPanes, store.documents);
  if (wasActive) activateFallbackTab();
}

// After the active tab goes away: show the most recently active open tab, or a fresh one (returned) when none is left.
function activateFallbackTab() {
  const activeSide = activePaneSide();
  const paneIds = store.splitPanes?.enabled
    ? new Set(store.splitPanes.panes[activeSide].tabIds)
    : new Set(store.documents.filter(otherDocument => otherDocument.open).map(otherDocument => otherDocument.id));
  let nextId = null;
  for (let i = tabActivationHistory.length - 1; i >= 0; i--) {
    const candidate = tabActivationHistory[i];
    if (paneIds.has(candidate)) {
      nextId = candidate;
      break;
    }
    tabActivationHistory.splice(i, 1);
  }
  store.activeId = nextId || [...paneIds][0] || store.documents.find(otherDocument => otherDocument.open)?.id;
  const placeholder = store.activeId ? null : store.add();
  if (placeholder) store.splitPanes = addDocToPane(store.splitPanes, 'left', placeholder.id, { activate: true });
  else if (store.activeId) store.splitPanes = addDocToPane(store.splitPanes, activeSide, store.activeId, { activate: true });
  showDocument();
  return placeholder;
}

// Draft deletion and Undo.
function tabMenuItems(documentRecord, side = activePaneSide()) {
  const items = [{ icon: 'close', label: 'Close', action: () => runAction(() => closeTab(documentRecord, { pane: side })) }];
  items.push({ icon: 'push_pin', label: documentRecord.pinned ? 'Unpin Tab' : 'Pin Tab', action: () => runAction(async () => {
    documentRecord.pinned = !documentRecord.pinned;
    if (documentRecord.pinned) documentRecord.preview = false;
    render();
    await persist();
  }) });
  if (store.splitPanes?.enabled) {
    const other = otherPaneSide(side);
    const otherLabel = other === 'right' ? 'Right Pane' : 'Left Pane';
    items.push(
      { icon: 'split_right', label: `Move To ${otherLabel}`, action: () => runAction(() => moveTabToPane(documentRecord.id, side, other)) },
      { icon: 'split_right', label: `Open In ${otherLabel}`, action: () => runAction(() => splitRightWithDoc(documentRecord.id, { move: false, sourcePane: side })) },
    );
  } else {
    items.push({ icon: 'split_right', label: 'Split Right', action: () => runAction(() => splitRightWithDoc(documentRecord.id, { move: false, sourcePane: side })) });
  }
  if (closedTabs.length) items.push({ icon: 'history', label: 'Reopen Closed Tab', action: () => runAction(reopenClosedTab) });
  if (!documentRecord.path) items.push({ icon: 'delete', label: 'Discard Draft', danger: true, action: () => runAction(() => discardDraft(documentRecord)) });
  if (documentRecord.path) {
    const filePath = normalizeFolderPath(documentRecord.path);
    items.push(
      'divider',
      { icon: 'content_copy', label: 'Copy Path', action: () => { navigator.clipboard?.writeText(filePath).catch(() => {}); } },
      { icon: 'folder_open', label: 'Reveal In Explorer', action: () => runAction(() => backend.revealInExplorer(filePath)) },
      { icon: 'folder', label: 'Show In Folder Browser', action: () => runAction(() => folderBrowser?.focusFile(filePath)) },
    );
  }
  return items;
}

// Drafts are deleted at once; the toast's Undo puts them back where they were (an open tab is reactivated).
async function deleteDrafts(ids) {
  capture();
  const { documents, removed } = removeDocuments(store.documents, ids);
  if (!removed.length) return;
  store.documents = documents;
  for (const { record } of removed) { store.saveQueues.delete(record.id); syncQueues.delete(record.id); }
  const placeholder = removed.some(({ record }) => record.id === store.activeId) ? activateFallbackTab() : null;
  await persist();
  render();
  const withContent = removed.filter(({ record }) => hasDocumentContent(record.content));
  if (!withContent.length) return;
  const discardedTab = removed.some(({ record }) => record.open);
  showToast({
    title: removed.length > 1 ? `${removed.length} Drafts Deleted` : discardedTab ? 'Draft Discarded' : 'Draft Deleted',
    body: removed.length > 1 ? '' : documentName(removed[0].record),
    action: { label: 'Undo', run: () => runAction(() => restoreDrafts(removed, placeholder)) },
  });
}

async function restoreDrafts(removed, placeholder) {
  capture();
  store.documents = restoreDocuments(store.documents, removed);
  // Drop the empty tab that replaced a discarded last tab, unless it has been used since.
  if (placeholder && !placeholder.path && !hasDocumentContent(placeholder.content)) {
    store.documents = store.documents.filter(otherDocument => otherDocument.id !== placeholder.id);
    store.saveQueues.delete(placeholder.id);
  }
  const reopened = removed.find(({ record }) => record.open)?.record;
  if (reopened) await activate(reopened.id);
  else {
    await persist();
    render();
  }
}

async function discardDraft(documentRecord) {
  if (!documentRecord || documentRecord.path || !store.documents.includes(documentRecord)) return;
  await deleteDrafts([documentRecord.id]);
}

async function openDraft(documentId) {
  const draft = store.documents.find(documentRecord => documentRecord.id === documentId);
  if (!draft) return;
  draft.open = true;
  await activate(draft.id);
}

async function resolveConflict(documentRecord = store.active) {
  capture();
  if (!documentRecord) return 'cancel';
  let snapshot;
  let diskMissing = false;
  try {
    snapshot = await backend.readFile(documentRecord.path);
  } catch (error) {
    if (error?.kind !== 'missing') throw error;
    diskMissing = true;
    snapshot = { revision: null, content: null };
  }

  if (!diskMissing && snapshot.content === documentRecord.content) {
    documentRecord.revision = snapshot.revision;
    documentRecord.savedContent = snapshot.content;
    documentRecord.error = null;
    documentRecord.lastSync = null;
    await persist();
    globalError = '';
    render();
    return 'resolved';
  }

  editor.readOnly(true);
  let resolution;
  try {
    resolution = await diffDialog.openConflict({
      fileName: documentName(documentRecord),
      base: documentRecord.savedContent ?? '',
      local: documentRecord.content ?? '',
      disk: diskMissing ? '' : (snapshot.content ?? ''),
      diskMissing,
      hasUnsavedEdits: documentRecord.content !== documentRecord.savedContent,
    });
  } finally {
    editor.readOnly(false);
  }

  if (resolution.action === 'cancel') return 'cancel';
  if (resolution.action === 'discard') {
    removeClosedTab(documentRecord);
    globalError = '';
    await persist();
    render();
    return 'discard';
  }
  if (resolution.action === 'copy') return (await saveDocument(documentRecord, true)) ? 'resolved' : 'cancel';

  if (resolution.action === 'reload') {
    const prevContent = documentRecord.content;
    Object.assign(documentRecord, snapshot, { savedContent: snapshot.content, error: null, lastSync: null });
    const historyEntry = tabHistoryStore.get(documentRecord.id);
    if (historyEntry && prevContent !== documentRecord.content) {
      historyEntry.stack.record({ content: prevContent, selectionStart: 0, selectionEnd: 0, scrollTop: 0 }, documentRecord.content, { force: true });
      historyEntry.hybrid = null;
    }
    if (store.activeId === documentRecord.id) {
      loadedHistoryDocId = null;
      showDocument();
    }
  } else if (resolution.action === 'merge') {
    const prevContent = documentRecord.content;
    const prevRevision = documentRecord.revision;
    const prevSavedContent = documentRecord.savedContent;
    documentRecord.content = resolution.content;
    documentRecord.revision = snapshot.revision;
    documentRecord.savedContent = snapshot.content;
    documentRecord.error = null;
    documentRecord.lastSync = null;
    try {
      await flushAndSync(documentRecord, { forceSync: false });
    } catch (flushError) {
      documentRecord.content = prevContent;
      documentRecord.revision = prevRevision;
      documentRecord.savedContent = prevSavedContent;
      if (!documentRecord.error) documentRecord.error = flushError;
      throw flushError;
    }
    const historyEntry = tabHistoryStore.get(documentRecord.id);
    if (historyEntry && prevContent !== documentRecord.content) {
      historyEntry.stack.record({ content: prevContent, selectionStart: 0, selectionEnd: 0, scrollTop: 0 }, documentRecord.content, { force: true });
      historyEntry.hybrid = null;
    }
    if (store.activeId === documentRecord.id) {
      loadedHistoryDocId = null;
      showDocument();
    }
  } else {
    const prevRevision = documentRecord.revision;
    const prevSavedContent = documentRecord.savedContent;
    documentRecord.revision = snapshot.revision;
    documentRecord.error = null;
    documentRecord.lastSync = null;
    // Force a comparison/write even when only the disk version changed.
    documentRecord.savedContent = snapshot.content;
    try {
      await flushAndSync(documentRecord, { forceSync: false });
    } catch (flushError) {
      documentRecord.revision = prevRevision;
      documentRecord.savedContent = prevSavedContent;
      if (!documentRecord.error) documentRecord.error = flushError;
      throw flushError;
    }
    if (folderBrowser && diskMissing && resolution.action === 'overwrite') {
      const parent = parentDirectory(documentRecord.path);
      if (parent && store.folderBrowser.rootPath && parent.toLowerCase() === store.folderBrowser.rootPath.toLowerCase()) {
        await folderBrowser.refresh();
      }
      if (store.activeId === documentRecord.id) await folderBrowser.onActiveFileChanged(documentRecord.path);
    }
  }
  await persist();
  globalError = '';
  render();
  return 'resolved';
}

async function openSyncDiff() {
  const documentRecord = store.active;
  const sync = documentRecord?.lastSync;
  if (!sync) return;
  editor.readOnly(true);
  let action;
  try {
    action = await diffDialog.openSyncReview({
      fileName: documentName(documentRecord),
      kind: sync.kind,
      before: sync.kind === 'clean-reload' ? sync.base : sync.local,
      after: sync.merged,
      stats: sync.stats,
    });
  } finally {
    editor.readOnly(false);
  }
  if (action === 'revert') {
    documentRecord.content = sync.local;
    documentRecord.lastSync = null;
    showDocument();
    scheduleSave();
    render();
  }
}

function findOpenDocument(path, { canonicalPath = null, includeImported = true } = {}) {
  const targetKey = pathKey(path);
  const canonicalKey = canonicalPath ? pathKey(canonicalPath) : '';
  return store.documents.find(record => {
    if (!record.open) return false;
    if (targetKey && record.path && pathKey(record.path) === targetKey) return true;
    if (canonicalKey && record.canonicalPath && pathKey(record.canonicalPath) === canonicalKey) return true;
    if (canonicalKey && record.path && pathKey(record.path) === canonicalKey) return true;
    if (includeImported && record.importedFrom) {
      const importedKey = pathKey(record.importedFrom);
      if ((targetKey && importedKey === targetKey) || (canonicalKey && importedKey === canonicalKey)) return true;
    }
    return false;
  }) || null;
}

async function openPaths(paths, { forceImport = false, knownKind = null, explicitReimport = false, skipShow = false } = {}) {
  if (!Array.isArray(paths) || !paths.length) return;
  capture();
  const failures = [];
  let openedDir = null;
  let needsShow = false;
  let stateChanged = false;
  for (const path of paths) {
    try {
      const info = await backend.pathInfo(path).catch(() => null);
      if (info?.exists && info.isDir) {
        openedDir = info.path;
        stateChanged = true;
        await folderBrowser?.openFolder(info.path, { lock: true, openSidebar: true });
        continue;
      }
      const resolvedPath = info?.exists && info.path ? info.path : path;
      const existing = findOpenDocument(resolvedPath, { canonicalPath: info?.canonicalPath, includeImported: !explicitReimport });
      if (existing) {
        if (existing.id !== store.activeId) {
          await finishEditingBlock();
          store.activeId = existing.id;
          needsShow = true;
          stateChanged = true;
        }
        continue;
      }
      const fileKind = info?.kind || knownKind || null;
      if (forceImport || fileKind === 'bbcode' || /\.bbcode$/i.test(resolvedPath)) {
        const snapshot = await backend.readFile(resolvedPath);
        if (await importDocument(snapshot)) {
          needsShow = false;
          stateChanged = true;
        }
        const parent = parentDirectory(snapshot.path || resolvedPath);
        if (parent) {
          store.folderBrowser.recentFolders = addRecentFolder(store.folderBrowser.recentFolders, parent);
          if (!store.folderBrowser.rootPath && folderBrowser) await folderBrowser.openFolder(parent, { lock: false, openSidebar: false });
        }
      } else if (fileKind === 'txt' || /\.txt$/i.test(resolvedPath)) {
        const snapshot = await backend.readFile(resolvedPath);
        const textFormat = detectTextFormat(snapshot.content);
        if (textFormat === 'bbcode') {
          if (await importDocument(snapshot)) {
            needsShow = false;
            stateChanged = true;
          }
          const parent = parentDirectory(snapshot.path || resolvedPath);
          if (parent) {
            store.folderBrowser.recentFolders = addRecentFolder(store.folderBrowser.recentFolders, parent);
            if (!store.folderBrowser.rootPath && folderBrowser) await folderBrowser.openFolder(parent, { lock: false, openSidebar: false });
          }
        } else {
          await openDocumentPath(resolvedPath, fileKind, { snapshot, initialMode: textFormat === 'plain' ? 'source' : 'visual' });
          needsShow = true;
          stateChanged = true;
        }
      } else {
        await openDocumentPath(resolvedPath, fileKind);
        needsShow = true;
        stateChanged = true;
      }
    }
    catch (error) { failures.push(`${path}: ${errorMessage(error)}`); }
  }
  if (!skipShow && needsShow && store.active) {
    store.splitPanes = addDocToPane(store.splitPanes, activePaneSide(), store.active.id, { activate: true });
    showDocument();
  } else if (openedDir) render();
  if (stateChanged) {
    await persist();
    scheduleSave();
  }
  if (failures.length) throw new Error(failures.join('\n'));
}

async function drainPendingPaths() {
  if (!startupComplete || closingWindow || anyDialogOpen()) return;
  if (drainingPendingPaths) {
    drainPendingPathsAgain = true;
    return;
  }
  drainingPendingPaths = true;
  try {
    do {
      drainPendingPathsAgain = false;
      const paths = await invoke('take_pending_paths');
      if (Array.isArray(paths) && paths.length) {
        await runAction(() => openPaths(paths));
      }
    } while (drainPendingPathsAgain && !closingWindow && !anyDialogOpen());
  } catch (error) {
    globalError = errorMessage(error);
    render();
  } finally {
    drainingPendingPaths = false;
  }
}

async function closeTab(documentRecord, { pane = null } = {}) {
  const targetSide = pane && (pane === 'left' || (pane === 'right' && store.splitPanes?.enabled))
    ? pane
    : (paneForDocument(store.splitPanes, documentRecord?.id, activePaneSide()) || activePaneSide());
  if (!documentRecord || !store.documents.includes(documentRecord)) return;
  const closeResult = closeTabInPane(store.splitPanes, targetSide, documentRecord.id, tabActivationHistory);
  if (!closeResult.closeDocument) {
    flushSiblingSync();
    capturePane(activePaneSide());
    store.splitPanes = closeResult.state;
    store.activeId = store.splitPanes.panes[activePaneSide()]?.activeId || store.activeId;
    panes.left.lastTabsSignature = '';
    panes.right.lastTabsSignature = '';
    showDocument();
    await persist();
    render();
    editor?.focus();
    return;
  }
  if (documentRecord.id === store.activeId) await finishEditingBlock();
  capture();
  const missingClean = documentRecord.error?.kind === 'missing' && documentRecord.content === documentRecord.savedContent;
  if (!missingClean) {
    if (documentRecord.error) {
      if (documentRecord.error.kind === 'conflict' || documentRecord.error.kind === 'missing') {
        const outcome = await resolveConflict(documentRecord);
        if (outcome !== 'resolved') return;
      } else throw documentRecord.error;
    }
    try {
      await flushAndSync(documentRecord, { forceSync: false });
    } catch (error) {
      if (error?.kind !== 'conflict' && error?.kind !== 'missing') throw error;
      const outcome = await resolveConflict(documentRecord);
      if (outcome !== 'resolved') return;
      await flushAndSync(documentRecord, { forceSync: false });
    }
  }
  const earlierClose = closedTabs.findIndex(entry => entry.id === documentRecord.id || (entry.path && pathKey(entry.path) === pathKey(documentRecord.path)));
  if (earlierClose >= 0) closedTabs.splice(earlierClose, 1);
  closedTabs.push({ id: documentRecord.id, path: documentRecord.path, mode: documentRecord.mode, pinned: documentRecord.pinned, name: documentRecord.name,
    emptyContent: !documentRecord.path && !hasDocumentContent(documentRecord.content) ? documentRecord.content : null });
  store.splitPanes = closeResult.state;
  removeClosedTab(documentRecord);
  globalError = '';
  await persist();
  render();
}

async function openDocumentPath(path, knownKind, options = {}) {
  if (pathKey(path) !== pathKey(store.active?.path)) await finishEditingBlock();
  return store.open(path, { knownKind, ...options });
}

async function newDocument({ pane = activePaneSide() } = {}) {
  const targetSide = pane === 'right' && store.splitPanes?.enabled ? 'right' : 'left';
  flushSiblingSync();
  await finishEditingBlock();
  capture();
  const doc = store.add();
  store.splitPanes = addDocToPane(store.splitPanes, targetSide, doc.id, { activate: true });
  store.activeId = doc.id;
  showDocument();
  await persist();
  editor.focus();
}

async function reopenClosedTab() {
  while (closedTabs.length) {
    const previous = closedTabs.at(-1);
    let record = store.documents.find(item => item.id === previous.id || (previous.path && pathKey(item.path) === pathKey(previous.path)));
    if (record?.open || (!record && !previous.path && previous.emptyContent === null)) { closedTabs.pop(); continue; }
    await finishEditingBlock();
    capture();
    if (!record && previous.path) record = await store.open(previous.path, { knownKind: 'txt' });
    if (!record) { record = store.add(previous.emptyContent); record.name = previous.name; }
    Object.assign(record, { open: true, mode: previous.mode, pinned: previous.pinned, preview: false });
    store.splitPanes = addDocToPane(store.splitPanes, activePaneSide(), record.id, { activate: true });
    closedTabs.pop();
    await activate(record.id);
    return;
  }
}

async function flushDocumentsForShutdown() {
  await finishEditingBlock();
  capture();
  clearTimeout(recoveryTimer);
  clearTimeout(autosaveTimer);
  await persist();
  for (const documentRecord of store.documents) {
    if (documentRecord.error?.kind === 'missing' && documentRecord.content === documentRecord.savedContent) continue;
    if (documentRecord.error) {
      store.activeId = documentRecord.id;
      documentRecord.open = true;
      showDocument();
      throw documentRecord.error;
    }
    try {
      await flushAndSync(documentRecord, { forceSync: false });
    } catch (error) {
      store.activeId = documentRecord.id;
      documentRecord.open = true;
      showDocument();
      throw error;
    }
  }
  await persist();
}

async function closeWindow() {
  if (!startupComplete) { await invoke('finish_close'); return; }
  if (closingWindow) return;
  closingWindow = true;
  editor.readOnly(true);
  try {
    await flushDocumentsForShutdown();
    await invoke('finish_close');
  } finally { closingWindow = false; editor.readOnly(false); }
}

async function checkForUpdates() {
  if (!updaterController) return;
  manualCheckDone = true;
  await updaterController.checkNow();
}

async function applyAppUpdate() {
  if (installingUpdate || closingWindow || !updaterController) return false;
  installingUpdate = true;
  globalError = '';
  renderUpdater();
  syncUpdaterBusy();
  editor.readOnly(true);
  try {
    await flushDocumentsForShutdown();
    if (globalError || store.documents.some(documentRecord => documentRecord.error)) {
      return false;
    }
    if (updaterSnapshot?.phase === 'available') {
      await updaterController.download();
      if (updaterSnapshot?.phase === 'failed') {
        throw new Error(updaterSnapshot.errorMessage || 'Failed to download update.');
      }
      if (updaterSnapshot?.phase !== 'ready') {
        return false;
      }
    }
    await updaterController.apply();
    return true;
  } finally {
    installingUpdate = false;
    editor.readOnly(false);
    renderUpdater();
    syncUpdaterBusy();
  }
}

async function switchToPortableSafe() {
  if (!updaterController) return;
  await updaterController.switchToPortable();
  runtimeInfo = await backend.runtimeInfo().catch(() => runtimeInfo);
  settingsDialog?.sync();
}

async function repairInstallationSafe() {
  if (!updaterController) return;
  await flushDocumentsForShutdown();
  if (globalError || store.documents.some(documentRecord => documentRecord.error)) {
    throw new Error('Resolve open conflicts or save errors before repairing the installation.');
  }
  await updaterController.repairInstallation();
}

async function moveDataLocationSafe(toLocal) {
  await flushDocumentsForShutdown();
  if (globalError || store.documents.some(documentRecord => documentRecord.error)) {
    throw new Error('Resolve open conflicts or save errors before moving your data folder.');
  }
  lastUpdaterBusy = false;
  await backend.setUpdaterBusy(false).catch(() => {});
  await backend.moveDataLocation(toLocal);
}

// ==> Section 4 - Keyboard And Window Events <==
let plainPastePending = false;
let plainPasteTimer = 0;

function clearPlainPastePending() {
  plainPastePending = false;
  clearTimeout(plainPasteTimer);
}

async function installVisualCopyMenu() {
  let selection = null;
  document.addEventListener('contextmenu', event => {
    selection = null;
    document.documentElement.removeAttribute('data-visual-copy');
    const pane = Object.values(panes).find(({ editor }) =>
      editor?.mode === 'visual' && editor.editor?.view.dom.contains(event.target));
    if (!pane || event.target.closest('input, textarea, .html-block-editor')) return;
    selection = pane.editor.blockControls?.clipboardSelection();
    if (selection) document.documentElement.setAttribute('data-visual-copy', '');
  }, true);
  await listen('visual-copy-as', event => {
    if (!selection) return;
    const { text, dom, slice } = selection;
    selection = null;
    document.documentElement.removeAttribute('data-visual-copy');
    void runAction(async () => {
      const format = event.payload;
      if (format === 'markdown') return navigator.clipboard.writeText(text);
      if (format === 'nexus' || format === 'steam') return navigator.clipboard.writeText(markdownToBBCode(text, format));
      const plain = slice.content.textBetween(0, slice.content.size, '\n\n', node =>
        node.type.name === 'hardBreak' ? '\n' : node.attrs.alt || node.attrs.label || node.attrs.raw || '');
      if (format === 'plain') return navigator.clipboard.writeText(plain);
      if (format === 'rich') await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([plain], { type: 'text/plain' }),
        'text/html': new Blob([dom.innerHTML], { type: 'text/html' }),
      })]);
    });
  });
}

function runPlainClipboardPaste() {
  void runAction(async () => {
    const text = await navigator.clipboard?.readText().catch(() => '');
    if (text && editor.pastePlainText(text)) capture();
  });
}

function keyboardShortcut(event) {
  if (event.key === 'F1' && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    if (elements['command-palette']?.open) {
      event.preventDefault();
      event.stopPropagation();
      commandPalette?.close();
      return;
    }
    if (!anyDialogOpen()) {
      event.preventDefault();
      event.stopPropagation();
      void runAction(() => openCommandPalette());
    }
    return;
  }
  if (anyDialogOpen()) return;
  if (event.shiftKey && !event.altKey && !event.metaKey) {
    const page = !event.ctrlKey && ['PageUp', 'PageDown'].includes(event.key);
    const arrow = event.ctrlKey && ['ArrowUp', 'ArrowDown'].includes(event.key);
    if (page || arrow) {
      event.preventDefault(); event.stopPropagation();
      const forward = event.key.endsWith('Down');
      void runAction(() => {
        const tabs = visibleTabs();
        return reorderTab(store.active, tabs[tabs.indexOf(store.active) + (forward ? 1 : -1)], forward);
      });
      return;
    }
  }
  if (!(event.ctrlKey || event.metaKey)) return;
  const target = event.target instanceof Element ? event.target : null;
  const inPlainInput = Boolean(target && (
    elements['find-bar'].contains(target)
    || (target.matches('input, select') && !target.matches('.visual-editor input[type="checkbox"], .hybrid-blocks input[type="checkbox"]'))
    || target.matches('textarea')
    || target.closest('.properties-panel, .properties-menu, .html-block-editor')
  ));
  const inPreview = Boolean(target && elements['bbcode-preview-pane'].contains(target));
  if (isPlainPasteShortcut(event) && !inPlainInput && !inPreview && !editor.readonly) {
    if (event.key === 'Insert') {
      event.preventDefault();
      event.stopPropagation();
      runPlainClipboardPaste();
    } else {
      clearPlainPastePending();
      plainPastePending = true;
      plainPasteTimer = setTimeout(() => {
        if (!plainPastePending) return;
        plainPastePending = false;
        runPlainClipboardPaste();
      }, 40);
    }
    return;
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.altKey && target?.matches('.visual-editor .tiptap input[type="checkbox"], .hybrid-blocks input[type="checkbox"]') && !editor.readonly) {
    event.preventDefault(); event.stopPropagation(); target.click(); return;
  }
  if (event.key === 'Enter' && !event.shiftKey && !event.altKey && (!inPlainInput || target?.matches('.callout-title input')) && !inPreview &&
      (target === document.body || target?.closest('#editor-host, .multi-block-bar, .block-controls')) && editor.toggleCurrentBlock(target)) {
    event.preventDefault(); event.stopPropagation(); return;
  }
  if (event.altKey && !event.shiftKey) {
    const digit = event.code?.match(/^Digit([0-6])$/)?.[1] || (/^[0-6]$/.test(event.key) ? event.key : null);
    if (!digit || inPlainInput) return;
    const command = digit === '4' ? ['task'] : digit === '5' ? ['bullet'] : digit === '6' ? ['numbered'] : ['heading', digit];
    event.preventDefault();
    event.stopPropagation();
    void runAction(() => formatDocument(...command));
    return;
  }
  if (event.altKey) return;
  if (isSettingsShortcut(event)) { event.preventDefault(); event.stopPropagation(); void runAction(() => openSettings()); return; }
  if (isSplitEditorShortcut(event)) {
    event.preventDefault();
    event.stopPropagation();
    void runAction(() => (store.splitPanes?.enabled ? closeSplitView() : splitRightWithDoc(store.activeId)));
    return;
  }
  if (isFocusOtherPaneShortcut(event)) {
    if (!store.splitPanes?.enabled) return;
    event.preventDefault();
    event.stopPropagation();
    focusPane(otherPaneSide(activePaneSide()), { focusEditor: true });
    return;
  }
  if (isAddPropertyShortcut(event)) {
    if (editor.sourceMode()) return;
    event.preventDefault();
    event.stopPropagation();
    editor.showProperties({ add: true });
    return;
  }
  const key = shortcutKey(event);
  if (!event.shiftKey && ['PageUp', 'PageDown'].includes(event.key)) {
    event.preventDefault(); event.stopPropagation();
    const direction = event.key === 'PageDown' ? 1 : -1;
    void runAction(async () => {
      const tabs = visibleTabs();
      if (tabs.length < 2) { editor.focus(); return; }
      const index = tabs.findIndex(record => record.id === store.activeId);
      await activate(tabs[(index + direction + tabs.length) % tabs.length].id);
    });
    return;
  }
  if (key === 't' && event.shiftKey) {
    event.preventDefault(); event.stopPropagation(); void runAction(reopenClosedTab); return;
  }
  if (key === 'f' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); findReplace.open(false, selectedSearchText()); return; }
  if (key === 'h' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); findReplace.open(true, selectedSearchText()); return; }
  if (!inPlainInput) {
    if (isTurnIntoShortcut(event) && !inPreview && !editor.sourceMode()) {
      event.preventDefault();
      event.stopPropagation();
      editor.openTurnIntoMenu();
      return;
    }
    if (key === 'b' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('bold')); return; }
    if (key === 'i' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('italic')); return; }
    if (key === 'u' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('underline')); return; }
    if (key === 'k' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('link')); return; }
    if (key === 'h' && event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('highlight')); return; }
    if (key === 'x' && event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('strike')); return; }
    if (key === 'e' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); void runAction(() => formatDocument('inlineCode')); return; }
    if (key === 'd' && !event.shiftKey) { event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation(); if (editor.duplicateCurrent()) capture(); return; }
    if (!inPreview && (key === 'z' || (key === 'y' && !event.shiftKey))) {
      event.preventDefault();
      event.stopPropagation();
      if (editor.undo(key === 'y' || event.shiftKey)) capture();
      return;
    }
    if (!editor.sourceMode() && !inPreview) {
      if (key === 'a' && !event.shiftKey) {
        const inEditableView = Boolean(target && target.closest?.('.visual-editor, .hybrid-editor'));
        if (inEditableView && editor.selectAll()) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    }
  }
  if (key === 'p' && event.shiftKey) { event.preventDefault(); event.stopPropagation(); toggleBBCodePreview(); return; }
  if (key === 'e' && event.shiftKey) { event.preventDefault(); event.stopPropagation(); folderBrowser?.toggle(); return; }
  const action = key === 'n' ? newDocument
    : key === 'o' ? () => elements.open.click()
    : key === 's' ? () => saveDocument(store.active, event.shiftKey)
    : key === 'w' ? () => store.active.pinned ? undefined : closeTab(store.active)
    : key === 'c' && event.shiftKey ? () => copySource() : null;
  if (action) { event.preventDefault(); event.stopPropagation(); void runAction(action); }
}

async function prepareExport() {
  capture();
  const result = documentToBBCodeWithWarnings(store.active.content, store.active.path, normalizeBBCodeTarget(store.bbcodeTarget));
  globalError = '';
  render();
  if (result.warnings.length) {
    const choice = await choose('BBCode Export Notes', result.warnings.join('\n'), [['continue', 'Continue Export'], ['cancel', 'Cancel']], undefined, { promptId: 'bbcode-export-notes' });
    if (choice !== 'continue') return null;
  }
  return result.bbcode;
}

async function copySource() {
  const bbcode = await prepareExport();
  if (bbcode === null) return;
  await navigator.clipboard.writeText(bbcode);
  elements['save-status'].textContent = 'BBCode Copied';
}

async function exportBBCode() {
  const documentRecord = store.active;
  const bbcode = await prepareExport();
  if (bbcode === null) return;
  const selectedPath = await save({
    defaultPath: documentRecord.path ? outputPath(documentRecord.path).replace(/^\\\\\?\\/, '') : documentName(documentRecord) + '.bbcode',
    filters: [
      { name: 'BBCode Documents', extensions: ['bbcode'] },
      { name: 'Text Documents', extensions: ['txt'] },
    ],
  });
  if (!selectedPath) return;
  const targetPath = /\.(bbcode|txt)$/i.test(selectedPath) ? selectedPath : selectedPath + '.bbcode';
  if (store.documents.some(other => pathKey(other.path) === pathKey(targetPath)) || pathKey(documentRecord.importedFrom) === pathKey(targetPath)) throw new Error('Choose a different filename to preserve the original document.');
  let revision = null;
  try {
    const existing = await backend.readFile(targetPath);
    const choice = await choose('Replace Existing BBCode?', 'Exporting will replace the selected BBCode file.', [['replace', 'Replace File'], ['cancel', 'Cancel']]);
    if (choice !== 'replace') return;
    revision = existing.revision;
  } catch (error) { if (error.kind !== 'missing') throw error; }
  await backend.saveFile(targetPath, bbcode, revision);
  elements['save-status'].textContent = 'BBCode Exported';
}

// ==> Section 5 - Import And Output Actions <==
async function importDocument(snapshot) {
  const result = importBBCode(snapshot.content);
  if (result.warnings.length) {
    const choice = await choose('BBCode Import Notes', `${result.warnings.join('\n')}\n\nThe original file will remain unchanged. Import the supported content?`, [['import', 'Import'], ['cancel', 'Cancel']], undefined, { promptId: 'bbcode-import-notes' });
    if (choice !== 'import') return false;
  }
  capture();
  await finishEditingBlock();
  const documentRecord = store.add(result.markdown);
  documentRecord.importedFrom = snapshot.path || null;
  const originalName = snapshot.path?.split(/[\\/]/).at(-1) || snapshot.name || 'Recovered';
  documentRecord.name = originalName.replace(/\.[^.]+$/, '') + '.imported';
  documentRecord.suggestedPath = snapshot.path ? snapshot.path.replace(/\.[^.]+$/, '') + '.imported.md' : documentRecord.name + '.md';
  showDocument();
  await persist();
  return true;
}

async function applyColor(color) {
  const applied = editor.format('color', color);
  capture();
  if (applied !== false) { store.preferences.lastColor = color; await persist(); }
  renderFormatting();
}

async function saveColorSwatch(color, name = '') {
  const result = upsertSavedColor(store.preferences.savedColors, color, name);
  if (result.status === 'added' || result.status === 'updated') {
    store.preferences.savedColors = result.colors;
    await persist();
  }
  return result;
}

async function removeColorSwatch(color) {
  const next = removeSavedColor(store.preferences.savedColors, color);
  store.preferences.savedColors = next;
  await persist();
  return next;
}

async function openImageDialog(editTarget = null) {
  capture();
  const bookmark = editTarget ? null : editor.selectionBookmark();
  editor.readOnly(true);
  elements['image-dialog-title'].textContent = editTarget ? 'Edit Image' : 'Insert Image';
  elements['image-submit'].textContent = editTarget ? 'Save Image' : 'Insert Image';
  elements['image-url-input'].value = editTarget ? editTarget.src : 'https://';
  elements['image-alt-input'].value = editTarget ? editTarget.alt : '';
  elements['image-error'].textContent = '';

  const confirmed = await new Promise((resolve, reject) => {
    elements['image-cancel'].onclick = () => elements['image-dialog'].close('cancel');
    elements['image-form'].onsubmit = event => {
      event.preventDefault();
      const url = elements['image-url-input'].value.trim();
      if (!/^https?:\/\//i.test(url) || /[\s<>[\]]/.test(url)) {
        elements['image-error'].textContent = 'Enter a complete HTTP(S) address without spaces or brackets.';
        elements['image-url-input'].focus();
        return;
      }
      elements['image-dialog'].close('apply');
    };
    elements['image-dialog'].onclose = () => {
      editor.readOnly(false);
      resolve(elements['image-dialog'].returnValue === 'apply');
    };
    elements['image-dialog'].returnValue = 'cancel';
    try {
      elements['image-dialog'].showModal();
    } catch (error) {
      editor.readOnly(false);
      reject(error);
      return;
    }
    elements['image-url-input'].focus();
    elements['image-url-input'].select();
  });

  if (!confirmed) {
    if (bookmark) editor.restoreSelection(bookmark);
    return;
  }

  const src = elements['image-url-input'].value.trim();
  const alt = elements['image-alt-input'].value.trim();
  if (editTarget?.mode === 'hybrid') {
    if (editor.mode === 'hybrid' && editor.hybridView?.updateImageInBlock(editTarget.blockIndex, editTarget.imageOrdinal, { src, alt })) {
      editor.focus();
      capture();
      return;
    }
  }
  if (editTarget && editor.mode === 'visual' && editor.editor && !editor.editor.isDestroyed) {
    const node = editor.editor.state.doc.nodeAt(editTarget.pos);
    if (node && node.type.name === 'image') {
      editor.editor.view.dispatch(editor.editor.state.tr.setNodeMarkup(editTarget.pos, undefined, { ...node.attrs, src, alt }));
      editor.focus();
      capture();
      return;
    }
  }
  if (bookmark) editor.restoreSelection(bookmark);
  editor.format('image', { src, alt });
  capture();
}

async function formatDocument(command, value) {
  if (command === 'image') {
    await openImageDialog();
    return;
  }
  if (command === 'link') {
    const bookmark = editor.selectionBookmark();
    const existingHref = editor.activeLinkHref();
    const choice = existingHref
      ? await choose('Edit Link', 'Enter an HTTP(S) URL or #heading anchor.', [['apply', 'Save Link'], ['remove', 'Remove Link'], ['cancel', 'Cancel']], existingHref)
      : await choose('Insert Link', 'Enter an HTTP(S) URL or #heading anchor.', [['apply', 'Insert'], ['cancel', 'Cancel']], 'https://');
    editor.restoreSelection(bookmark);
    if (choice === 'remove') { editor.format('unlink'); capture(); return; }
    if (choice !== 'apply') return;
    value = elements['dialog-input'].value.trim();
    if (value.startsWith('#')) {
      const rawFragment = value.slice(1).trim();
      if (!rawFragment) throw new Error('Enter a heading name or #slug after #.');
      const slug = /\s/.test(rawFragment) ? slugifyHeading(rawFragment) : rawFragment;
      if (!slug) throw new Error('Enter a valid heading anchor after #.');
      value = `#${slug}`;
    } else if (!/^(?:https?:\/\/|mailto:)/i.test(value) || /[\s<>[\]]/.test(value)) {
      throw new Error('Enter a complete HTTP(S) address or #heading anchor without spaces or brackets.');
    }
  }
  editor.format(command, value);
  capture();
}

async function initialize() {
  fileLinkIndex = new FileLinkIndex(backend, () => ({
    folderRoot: store.folderBrowser.rootPath,
    rootLocked: store.folderBrowser.rootLocked,
    activePath: store.active?.path || null,
    linkSearch: store.preferences.linkSearch,
    openDocs: store.documents.filter(documentRecord => documentRecord.open && documentRecord.path),
  }));
  const chooseAndApplyColor = async () => {
    capture();
    const bookmark = editor.selectionBookmark();
    const color = await colorPicker.open(store.preferences);
    editor.restoreSelection(bookmark);
    if (color) await applyColor(color);
  };
  const createPaneEditor = side => {
    const dom = paneElements(side);
    const paneEditor = new MarkdownEditor(
      dom.visual,
      dom.sourceWrap,
      ({ typing = false, siblingDebounce = false } = {}) => capturePane(side, { typing, siblingDebounce }),
      () => {
        if (side === activePaneSide()) {
          renderFormatting();
          queueEditingBlockUpdate();
          queueDocumentStats();
        }
      },
      (command, value) => {
        if (side !== activePaneSide()) focusPane(side);
        if (command === 'viewInSource') return runAction(() => viewInSource(value));
        if (command === 'footnote') return runAction(() => editor.insertFootnote());
        if (command === 'color') return runAction(() => applyColor(store.preferences.lastColor));
        if (command === 'setColor') return runAction(() => applyColor(value));
        if (command === 'chooseColor') return runAction(chooseAndApplyColor);
        if (command === 'clearColor') return runAction(() => formatDocument('clearColor'));
        if (command === 'font') return runAction(() => formatDocument('font', value));
        if (command === 'clearFont') return runAction(() => formatDocument('clearFont'));
        if (command === 'turnInto') return runAction(() => formatDocument('turnInto', value));
        return runAction(() => formatDocument(command, value));
      },
      {
        editorPrimary: dom.surface,
        hybridElement: dom.hybrid,
        hybridBlocks: dom.hybridBlocks,
        getSavedColors: () => store.preferences.savedColors || [],
        onRemoveSavedColor: color => runAction(() => removeColorSwatch(color)),
        onOpenUrl: (href, options) => runAction(async () => {
          if (/^(?:https?:\/\/|mailto:)/i.test(href || '')) await invoke('open_external_url', { url: href });
          else await openLinkedTarget(href, { ...options, isWiki: false });
        }),
        onOpenLocalLink: (target, options) => runAction(() => openLinkedTarget(target, options)),
        onRevealLocalLink: (target, options) => runAction(() => revealLinkedTarget(target, options)),
        loadLocalLinkPreview: (target, options) => loadLocalLinkPreview(target, options),
        onStylePresets: request => runAction(() => openStylePresets(request)),
        searchLinkFiles: (query, options) => (fileLinkIndex ? fileLinkIndex.search(query, options) : Promise.resolve([])),
        searchLinkHeadings: trigger => searchLinkHeadings(trigger),
        getFolderRoot: () => store.folderBrowser.rootPath,
        onEditLink: () => runAction(() => formatDocument('link')),
        onEditImage: target => runAction(() => openImageDialog(target)),
        onInsertImage: () => runAction(() => openImageDialog()),
        fetchRemoteImage: url => backend.fetchRemoteImage(url),
        getCodeBlockPrefs: () => ({
          wrap: normalizeCodeBlockWrap(store.preferences.codeBlockWrap),
          maxLines: normalizeCodeBlockMaxLines(store.preferences.codeBlockMaxLines),
        }),
        onToggleCodeBlockWrap: () => runAction(async () => {
          store.preferences.codeBlockWrap = !normalizeCodeBlockWrap(store.preferences.codeBlockWrap);
          renderCodeBlockPrefs();
          settingsDialog?.sync();
          await persist();
        }),
        onRendered: () => { if (side === activePaneSide() && lintMarkers) syncLintMarkers(); },
        getPropertiesCollapsed: () => propertiesPanelCollapsed(store.propertiesPanel),
        // Only the Remember behaviour keeps the toggled state; the fixed behaviours reapply on every open.
        setPropertiesCollapsed: collapsed => {
          if (store.propertiesPanel.behavior === 'remember') void runAction(() => updatePropertiesPanel({ collapsed }));
        },
        getGlobalBBCodeTarget: () => normalizeBBCodeTarget(store.bbcodeTarget),
        getAutoSyncMdbbcodeTxt: () => normalizeAutoSyncMdbbcodeTxt(store.autoSyncMdbbcodeTxt),
        getSyncStatus: () => {
          const doc = paneActiveDoc(side);
          return { ...(doc?.outputSync || {}), hasPath: Boolean(doc?.path) };
        },
        onSyncOutputEdited: () => runAction(async () => {
          capturePane(side);
          const doc = paneActiveDoc(side);
          if (doc?.path && !doc.error) await flushAndSync(doc, { forceSync: true });
          else paneEditor.syncPropertiesOutput?.();
        }),
        onSyncNow: () => runAction(async () => {
          capturePane(side);
          const doc = paneActiveDoc(side);
          if (!doc) return;
          if (doc.path) await flushAndSync(doc, { forceSync: true });
          else await syncDocument(doc);
        }),
        getFormatFilter: () => syncFormatFilterState().effectiveFormat,
        isLintEnabled: () => Boolean(store.lint.enabled),
        onError: error => { globalError = errorMessage(error); render(); },
      },
    );
    paneEditor.setLineNumbers(normalizeLineNumbers(store.lineNumbers));
    paneEditor.setLigaturesMode(normalizeLigaturesMode(store.preferences.ligatures));
    return paneEditor;
  };
  ensurePaneEditor = side => {
    if (!panes[side].editor) panes[side].editor = createPaneEditor(side);
    return panes[side].editor;
  };
  editor = ensurePaneEditor('left');
  findReplace = new FindReplaceController(elements, () => editor, () => { capture(); render(); }, {
    onCheatSheetSavedChange: saved => {
      store.preferences.findRegexSheet = saved;
      void persist().catch(() => {});
    },
  });
  diffDialog = new DiffDialog(elements);
  documentOutline = new DocumentOutline(elements, () => editor, mode => { void runAction(() => setOutlineMode(mode)); });
  lintController = new LintController({ createWorker: createLintWorker, config: presetConfigSync('app'), onResult: handleLintResult });
  bbcodeController = new LintController({ createWorker: createBBCodeWorker, config: { target: 'nexus', path: null }, onResult: handleBBCodeResult, largeFileBytes: BBCODE_WARNINGS_MAX_KB * 1024 });
  elements['shortcuts-help'].onclick = () => runAction(() => openShortcutsHelp());
  elements['settings-open'].onclick = () => runAction(() => openSettings());
  lintPanel = new LintPanel(elements, {
    getEditor: () => editor,
    onEnabledChange: enabled => { void runAction(() => setLintEnabled(enabled)); },
    onTabChange: tab => { void runAction(() => setRightPanelTab(tab)); },
    onShowPanel: () => { void runAction(() => setOutlineMode('docked')); },
    onOpenUrl: url => { void runAction(() => invoke('open_external_url', { url })); },
    onRefresh: () => { capture(); relintNow(); },
    onFix: problem => { void runAction(() => fixLintProblem(problem)); },
    onFixAll: () => { void runAction(fixAllLintProblems); },
    onFolderAudit: () => { void runFolderAudit(); },
    onBBCodeFileToggle: enabled => { void runAction(() => setBBCodeWarningsForFile(enabled)); },
    onDisableRule: code => runAction(() => disableLintRuleForFile(code)),
  });
  folderBrowser = new FolderBrowser(elements, backend, {
    getState: () => store.folderBrowser,
    persistState: () => persist(),
    onRootShown: renderDocumentPath,
    onSetCollapseSiblings: enabled => runAction(() => setCollapseSiblings(enabled)),
    getOpenDocuments: () => ({
      activePath: store.active?.path || null,
      openPaths: store.documents
        .filter(documentRecord => documentRecord.open && documentRecord.path)
        .flatMap(documentRecord => [documentRecord.path, documentRecord.canonicalPath].filter(Boolean)),
    }),
    isSplitOpen: () => Boolean(store.splitPanes?.enabled),
    onOpenInOtherPane: (path, options) => runAction(() => openFileInOtherPane(path, options)),
    onOpenFile: (path, options) => runAction(async () => {
      const previous = store.active;
      const info = await backend.pathInfo(path).catch(() => null);
      const resolvedPath = info?.exists && info.path ? info.path : path;
      const existing = findOpenDocument(resolvedPath, {
        canonicalPath: info?.canonicalPath,
        includeImported: !options?.explicitReimport,
      });
      const plan = resolvePreviewOpenPlan({
        openTabs: visibleTabs(),
        activeDoc: previous,
        existingDoc: existing,
        hasContentFn: hasDocumentContent,
        previewTabsEnabled: normalizePreviewTabs(store.preferences.previewTabs),
        requestedPreview: Boolean(options?.preview),
        replaceCurrent: Boolean(options?.replaceCurrent),
      });
      if (plan.action === 'activate') {
        if (plan.promote && existing.preview) {
          existing.preview = false;
          panes.left.lastTabsSignature = '';
          panes.right.lastTabsSignature = '';
        }
        await activate(plan.targetId);
        if (plan.promote) await persist();
        editor.focus();
        return;
      }
      await openPaths([resolvedPath], options);
      const opened = store.active;
      if (opened && opened !== previous) {
        if (plan.asPreview && opened.content === opened.savedContent && !opened.pinned) {
          opened.preview = true;
        }
        if (plan.replaceId) {
          const toReplace = store.documents.find(record => record.id === plan.replaceId);
          if (toReplace?.open && !toReplace.pinned && toReplace !== opened) {
            await reorderTab(opened, toReplace, false, { promote: false });
            await closeTab(toReplace);
          }
        }
        panes.left.lastTabsSignature = '';
        panes.right.lastTabsSignature = '';
        render();
        await persist();
      }
      editor.focus();
    }),
    onBrowseFolder: () => open({ directory: true, multiple: false }),
    beforeMove: async (path, isDir) => {
      capture();
      const from = pathKey(path);
      for (const record of store.documents) {
        const key = pathKey(record.path);
        if (key === from || (isDir && key?.startsWith(from + '\\'))) await store.flush(record);
      }
    },
    onRenamed: (oldPath, newPath, isDir) => {
      store.renameDocumentPath(oldPath, newPath, isDir);
      for (const entry of closedTabs) entry.path = relocatedPath(entry.path, oldPath, newPath, isDir);
      editor.path = store.active?.path;
      fileLinkIndex?.invalidate();
      clearLinkExcerptCache();
      if (store.lint.enabled) void refreshLintConfig({ recheck: true });
      render();
      void persist();
    },
    confirmDeleteFolder: async dirPath => (await choose(
      'Delete Folder',
      `Move "${folderLabel(dirPath)}" and its contents to the Recycle Bin?`,
      [['delete', 'Move To Recycle Bin'], ['cancel', 'Cancel']],
    )) === 'delete',
    onDeleted: async (deletedPath, isDir) => {
      capture();
      const targetKey = pathKey(deletedPath);
      const matchesDeleted = candidatePath => {
        const key = pathKey(candidatePath);
        return Boolean(key) && (key === targetKey || (isDir && isPathInsideRoot(key, targetKey)));
      };
      for (const record of [...store.documents]) {
        if (!matchesDeleted(record.path)) continue;
        if (record.content === record.savedContent) {
          removeClosedTab(record);
        } else {
          record.error = { kind: 'missing', message: 'The file no longer exists on disk.' };
        }
      }
      for (let idx = closedTabs.length - 1; idx >= 0; idx--) {
        if (matchesDeleted(closedTabs[idx].path)) closedTabs.splice(idx, 1);
      }
      fileLinkIndex?.invalidate();
      clearLinkExcerptCache();
      if (store.lint.enabled) void refreshLintConfig({ recheck: true });
      await persist();
      render();
    },
  });
  document.addEventListener('keydown', keyboardShortcut, true);
  document.addEventListener('paste', event => {
    if (!plainPastePending) return;
    clearPlainPastePending();
    const target = event.target instanceof Element ? event.target : null;
    const inPlainInput = Boolean(target && (
      elements['find-bar'].contains(target)
      || target.matches('input, select')
      || target.matches('textarea')
      || target.closest('.properties-panel, .properties-menu, .html-block-editor')
    ));
    if (anyDialogOpen() || inPlainInput || (target && elements['bbcode-preview-pane'].contains(target)) || editor.readonly) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const text = event.clipboardData?.getData('text/plain') || '';
    if (text && editor.pastePlainText(text)) capture();
  }, true);
  const tabsArea = elements['title-tabs-area'] || elements.tabs;
  const splitDropZone = elements['split-drop-zone'];
  const clearExternalSplitDrop = () => {
    if (splitDropZone) splitDropZone.hidden = true;
    delete elements['title-tabs-left']?.dataset.dropPane;
    delete elements['title-tabs-right']?.dataset.dropPane;
  };
  const externalDropTarget = (source, event) => {
    const sourcePane = source.dataset.pane || 'left';
    if (store.splitPanes?.enabled) {
      const otherSide = otherPaneSide(sourcePane);
      const otherWrap = paneElements(otherSide).tabsWrap;
      if (otherWrap && !otherWrap.hidden) {
        const rect = otherWrap.getBoundingClientRect();
        if (event.clientX >= rect.left - 8 && event.clientX <= rect.right + 8 && event.clientY >= rect.top - 10 && event.clientY <= rect.bottom + 24) {
          return { kind: 'pane', side: otherSide };
        }
      }
      return null;
    }
    const splitArea = elements['editor-split-area'];
    if (!splitArea) return null;
    const areaRect = splitArea.getBoundingClientRect();
    const zoneLeft = areaRect.right - Math.min(340, Math.max(140, areaRect.width * 0.32));
    if (event.clientX >= zoneLeft && event.clientX <= areaRect.right + 8 && event.clientY >= areaRect.top - 12 && event.clientY <= areaRect.bottom) {
      return { kind: 'split-right' };
    }
    return null;
  };
  installReorderDrag(tabsArea, '.tab-group', (source, row, event, rect = row.getBoundingClientRect()) => {
    const sourcePane = source.dataset.pane || 'left';
    const targetPane = row.dataset.pane || 'left';
    if (sourcePane === targetPane && source.dataset.pinned !== row.dataset.pinned) return null;
    return { row, position: event.clientX < rect.left + rect.width / 2 ? 'left' : 'right' };
  }, (source, target) => {
    const tabFor = row => docById(row.dataset.tabId);
    const sourcePane = source.dataset.pane || 'left';
    const targetPane = target.row.dataset.pane || 'left';
    if (sourcePane !== targetPane) {
      void runAction(() => moveTabToPane(source.dataset.tabId, sourcePane, targetPane, {
        targetDocId: target.row.dataset.tabId,
        after: target.position === 'right',
      }));
      return;
    }
    void runAction(() => reorderTab(tabFor(source), tabFor(target.row), target.position === 'right', { pane: sourcePane }));
  }, {
    axis: 'x',
    sameGroup: (source, row) => source.dataset.pane === row.dataset.pane && source.dataset.pinned === row.dataset.pinned,
    onDragStart: row => {
      const record = docById(row.dataset.tabId);
      if (record?.preview) {
        record.preview = false;
        panes.left.lastTabsSignature = '';
        panes.right.lastTabsSignature = '';
        panes.left.pendingTabRender = true;
        panes.right.pendingTabRender = true;
        void persist();
      }
    },
    onExternalMove: (source, event) => {
      clearExternalSplitDrop();
      const target = externalDropTarget(source, event);
      if (!target) return;
      if (target.kind === 'split-right' && splitDropZone) splitDropZone.hidden = false;
      else if (target.kind === 'pane') paneElements(target.side).tabsWrap.dataset.dropPane = 'true';
    },
    onExternalDrop: (source, event) => {
      const target = externalDropTarget(source, event);
      clearExternalSplitDrop();
      if (!target) return;
      const docId = source.dataset.tabId;
      const sourcePane = source.dataset.pane || 'left';
      if (target.kind === 'split-right') {
        void runAction(() => splitRightWithDoc(docId, {
          move: store.splitPanes.panes.left.tabIds.length > 1,
          sourcePane: 'left',
        }));
      } else if (target.kind === 'pane') {
        void runAction(() => moveTabToPane(docId, sourcePane, target.side));
      }
    },
    onExternalClear: clearExternalSplitDrop,
    onDragEnd: () => {
      clearExternalSplitDrop();
      if (panes.left.pendingTabRender || panes.right.pendingTabRender || pendingTabRender) {
        panes.left.pendingTabRender = false;
        panes.right.pendingTabRender = false;
        pendingTabRender = false;
        render();
      }
    },
  });
  for (const strip of [elements.tabs, elements['tabs-right']].filter(Boolean)) {
    strip.addEventListener('wheel', event => {
      if (strip.scrollWidth <= strip.clientWidth + 1) return;
      const delta = wheelScrollDelta(event);
      if (!delta) return;
      event.preventDefault();
      strip.scrollLeft += delta;
    }, { passive: false });
  }
  const splitResizer = elements['split-resizer'];
  if (splitResizer) {
    let splitDrag = null;
    const setSplitRatioFromWidth = ratio => {
      store.splitPanes.ratio = clampSplitRatio(ratio);
      syncSplitChrome();
    };
    splitResizer.addEventListener('pointerdown', event => {
      if (event.button !== 0 || !store.splitPanes?.enabled) return;
      event.preventDefault();
      splitResizer.setPointerCapture(event.pointerId);
      splitResizer.classList.add('dragging');
      splitDrag = { pointerId: event.pointerId, rect: elements['editor-split-area'].getBoundingClientRect() };
    });
    splitResizer.addEventListener('pointermove', event => {
      if (!splitDrag || event.pointerId !== splitDrag.pointerId) return;
      const raw = (event.clientX - splitDrag.rect.left) / Math.max(1, splitDrag.rect.width);
      setSplitRatioFromWidth(raw);
    });
    const endSplitDrag = event => {
      if (!splitDrag || event.pointerId !== splitDrag.pointerId) return;
      if (splitResizer.hasPointerCapture(event.pointerId)) splitResizer.releasePointerCapture(event.pointerId);
      splitResizer.classList.remove('dragging');
      splitDrag = null;
      void persist();
    };
    splitResizer.addEventListener('pointerup', endSplitDrag);
    splitResizer.addEventListener('pointercancel', endSplitDrag);
    splitResizer.addEventListener('dblclick', () => {
      setSplitRatioFromWidth(0.5);
      void persist();
    });
    splitResizer.addEventListener('keydown', event => {
      if (!store.splitPanes?.enabled) return;
      const delta = event.key === 'ArrowLeft' ? -0.05 : event.key === 'ArrowRight' ? 0.05 : 0;
      if (event.key === 'Home') { event.preventDefault(); setSplitRatioFromWidth(0.5); void persist(); return; }
      if (!delta) return;
      event.preventDefault();
      setSplitRatioFromWidth(store.splitPanes.ratio + delta);
      void persist();
    });
  }
  if (typeof ResizeObserver === 'function' && elements['editor-split-area']) {
    titleAlignObserver = new ResizeObserver(() => queueTitleTabAlignment());
    titleAlignObserver.observe(elements['editor-split-area']);
    if (elements['folder-sidebar']) titleAlignObserver.observe(elements['folder-sidebar']);
  }
  for (const side of ['left', 'right']) {
    const surface = paneElements(side).surface;
    if (!surface) continue;
    surface.addEventListener('pointerdown', () => {
      if (store.splitPanes?.enabled && activePaneSide() !== side) focusPane(side);
    }, true);
    surface.addEventListener('focusin', () => {
      if (store.splitPanes?.enabled && activePaneSide() !== side) focusPane(side);
    }, true);
  }
  installContextMenuGuard(document);
  elements['find-toggle'].onclick = () => findReplace.isOpen() ? findReplace.close() : findReplace.open(false, selectedSearchText());
  elements['preview-bbcode'].onclick = () => toggleBBCodePreview();
  elements['preview-close'].onclick = () => toggleBBCodePreview(false);
  elements['preview-copy'].onclick = () => runAction(copySource);
  let resizeDrag = null;
  const applyPreviewSize = (stacked, panesRect, nextSize) => {
    if (stacked) {
      const maxHeight = Math.max(100, panesRect.height - 120);
      elements['bbcode-preview-pane'].style.height = `${Math.round(Math.max(100, Math.min(maxHeight, nextSize)))}px`;
    } else {
      const maxWidth = Math.max(220, panesRect.width - 260);
      elements['bbcode-preview-pane'].style.width = `${Math.round(Math.max(220, Math.min(maxWidth, nextSize)))}px`;
    }
  };
  elements['preview-resizer'].addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    event.preventDefault();
    elements['preview-resizer'].setPointerCapture(event.pointerId);
    elements['preview-resizer'].classList.add('dragging');
    const stacked = window.innerWidth <= 840;
    const panesRect = elements['editor-panes'].getBoundingClientRect();
    const paneRect = elements['bbcode-preview-pane'].getBoundingClientRect();
    resizeDrag = { pointerId: event.pointerId, stacked, panesRect, startX: event.clientX, startY: event.clientY, startSize: stacked ? paneRect.height : paneRect.width };
  });
  elements['preview-resizer'].addEventListener('pointermove', event => {
    if (!resizeDrag || event.pointerId !== resizeDrag.pointerId) return;
    const delta = resizeDrag.stacked ? event.clientY - resizeDrag.startY : event.clientX - resizeDrag.startX;
    applyPreviewSize(resizeDrag.stacked, resizeDrag.panesRect, resizeDrag.startSize - delta);
  });
  const stopResize = event => {
    if (!resizeDrag || event.pointerId !== resizeDrag.pointerId) return;
    if (elements['preview-resizer'].hasPointerCapture(event.pointerId)) elements['preview-resizer'].releasePointerCapture(event.pointerId);
    elements['preview-resizer'].classList.remove('dragging');
    resizeDrag = null;
  };
  elements['preview-resizer'].addEventListener('pointerup', stopResize);
  elements['preview-resizer'].addEventListener('pointercancel', stopResize);
  elements['preview-resizer'].addEventListener('dblclick', () => {
    elements['bbcode-preview-pane'].style.width = '';
    elements['bbcode-preview-pane'].style.height = '';
  });
  elements['preview-resizer'].addEventListener('keydown', event => {
    const stacked = window.innerWidth <= 840;
    const delta = stacked
      ? (event.key === 'ArrowUp' ? 24 : event.key === 'ArrowDown' ? -24 : 0)
      : (event.key === 'ArrowLeft' ? 24 : event.key === 'ArrowRight' ? -24 : 0);
    if (!delta) return;
    event.preventDefault();
    const panesRect = elements['editor-panes'].getBoundingClientRect();
    const paneRect = elements['bbcode-preview-pane'].getBoundingClientRect();
    applyPreviewSize(stacked, panesRect, (stacked ? paneRect.height : paneRect.width) + delta);
  });
  window.addEventListener('resize', () => {
    const stacked = window.innerWidth <= 840;
    elements['preview-resizer'].setAttribute('aria-orientation', stacked ? 'horizontal' : 'vertical');
    if (stacked) elements['bbcode-preview-pane'].style.width = '';
    else elements['bbcode-preview-pane'].style.height = '';
    folderBrowser?.applyVisibility();
  });
  for (const side of ['left', 'right']) {
    const dom = paneElements(side);
    for (const scroller of [dom.visual, dom.hybrid, dom.sourceWrap].filter(Boolean)) {
      // Source scrolls inside its wrapper, so listen on the way down.
      scroller.addEventListener('scroll', () => {
        if (side === activePaneSide()) syncScrollFromEditor();
        syncScrollBetweenPanes(side);
      }, true);
    }
  }
  elements['bbcode-preview-output'].addEventListener('scroll', syncScrollFromPreview);
  elements.new.onclick = () => runAction(() => newDocument({ pane: 'left' }));
  if (elements['new-right']) elements['new-right'].onclick = () => runAction(() => newDocument({ pane: 'right' }));
  if (elements['split-right-btn']) elements['split-right-btn'].onclick = () => runAction(() => splitRightWithDoc(store.activeId));
  if (elements['split-swap']) elements['split-swap'].onclick = () => runAction(swapPanes);
  if (elements['split-close']) elements['split-close'].onclick = () => runAction(() => closeSplitView());
  if (elements['split-sync-scroll-left']) elements['split-sync-scroll-left'].onclick = () => runAction(toggleSplitSyncScroll);
  if (elements['split-sync-scroll-right']) elements['split-sync-scroll-right'].onclick = () => runAction(toggleSplitSyncScroll);
  document.addEventListener('focusin', queueEditingBlockUpdate);
  installHeadingAnchor(elements['editor-split-area'] || elements['editor-primary'], text => navigator.clipboard.writeText(text));
  elements.open.onclick = () => runAction(async () => {
    const paths = await open({ multiple: true, filters: [{ name: 'Editor Documents', extensions: ['mdbbcode', 'md', 'markdown', 'txt'] }] });
    if (paths) await openPaths(Array.isArray(paths) ? paths : [paths]);
  });
  elements.save.onclick = () => runAction(() => saveDocument());
  elements['save-as'].onclick = () => runAction(() => saveDocument(store.active, true));
  elements.copy.onclick = () => runAction(copySource);
  elements.import.onclick = () => runAction(async () => {
    const paths = await open({ multiple: true, filters: [{ name: 'BBCode Documents', extensions: ['bbcode', 'txt'] }] });
    if (paths) await openPaths(Array.isArray(paths) ? paths : [paths], { forceImport: true });
  });
  elements.recovered.onclick = () => runAction(async () => {
    for (const pending of [...store.pendingImports]) {
      if (await importDocument(pending)) store.pendingImports = store.pendingImports.filter(other => other.id !== pending.id);
    }
    await persist();
    render();
  });
  elements.export.onclick = () => runAction(exportBBCode);
  const tableButton = document.querySelector('[data-format="table"]');
  let tableBookmark = null;
  const tablePicker = new TableGridPicker(tableButton, options => {
    void runAction(async () => {
      if (tableBookmark) editor.restoreSelection(tableBookmark);
      tableBookmark = null;
      await formatDocument('table', options);
    });
  });
  for (const button of document.querySelectorAll('[data-format]')) {
    button.onmousedown = event => event.preventDefault();
    if (button === tableButton) {
      button.setAttribute('aria-haspopup', 'dialog');
      button.onclick = () => {
        if (!tablePicker.isOpen()) tableBookmark = editor.selectionBookmark();
        tablePicker.toggle();
      };
    } else {
      button.onclick = () => { tablePicker.close(); return runAction(() => formatDocument(button.dataset.format)); };
    }
  }
  for (const button of document.querySelectorAll('[data-table-action]')) {
    button.onmousedown = event => event.preventDefault();
    button.onclick = () => { tablePicker.close(); return runAction(() => formatDocument(button.dataset.tableAction)); };
  }
  elements.heading.onchange = () => runAction(() => formatDocument('heading', elements.heading.value));
  colorPicker = new ColorPicker(
    elements,
    mode => { store.preferences.colorMode = mode; void persist().catch(() => {}); },
    {
      onSaveColor: (color, name) => saveColorSwatch(color, name),
      onRemoveSavedColor: color => removeColorSwatch(color),
    },
  );
  for (const id of ['apply-color', 'choose-color']) elements[id].onmousedown = event => event.preventDefault();
  elements['apply-color'].onclick = () => runAction(() => applyColor(store.preferences.lastColor));
  const toolbarColorMenu = elements['toolbar-color-menu'];
  let toolbarColorBookmark = null;
  const closeToolbarColorMenu = () => {
    if (!toolbarColorMenu || toolbarColorMenu.hidden) return;
    toolbarColorMenu.hidden = true;
    elements['choose-color']?.setAttribute('aria-expanded', 'false');
    toolbarColorBookmark = null;
  };
  const renderToolbarColorMenu = () => {
    if (!toolbarColorMenu) return;
    toolbarColorMenu.replaceChildren();
    const swatchHost = document.createElement('div');
    swatchHost.className = 'color-swatches-host';
    renderColorSwatches(swatchHost, {
      savedColors: store.preferences.savedColors || [],
      preserveFocus: true,
      onSelect: hex => {
        const savedBookmark = toolbarColorBookmark;
        closeToolbarColorMenu();
        void runAction(async () => {
          if (savedBookmark) editor.restoreSelection(savedBookmark);
          await applyColor(hex);
        });
      },
      onRemoveSaved: hex => void runAction(async () => {
        await removeColorSwatch(hex);
        if (!toolbarColorMenu.hidden) renderToolbarColorMenu();
      }),
    });
    const divider = document.createElement('hr');
    divider.className = 'block-menu-divider';
    divider.setAttribute('role', 'separator');
    const chooseItem = document.createElement('button');
    chooseItem.type = 'button';
    chooseItem.className = 'block-menu-item block-type-item';
    chooseItem.setAttribute('role', 'menuitem');
    chooseItem.append(createIcon('format_color_text'), document.createTextNode('Choose Color…'));
    chooseItem.onmousedown = event => event.preventDefault();
    chooseItem.onclick = () => {
      const savedBookmark = toolbarColorBookmark;
      closeToolbarColorMenu();
      void runAction(async () => {
        if (savedBookmark) editor.restoreSelection(savedBookmark);
        await chooseAndApplyColor();
      });
    };
    const clearItem = document.createElement('button');
    clearItem.type = 'button';
    clearItem.className = 'block-menu-item block-type-item';
    clearItem.setAttribute('role', 'menuitem');
    clearItem.append(createIcon('format_clear'), document.createTextNode('Clear Color'));
    clearItem.onmousedown = event => event.preventDefault();
    clearItem.onclick = () => {
      const savedBookmark = toolbarColorBookmark;
      closeToolbarColorMenu();
      void runAction(async () => {
        if (savedBookmark) editor.restoreSelection(savedBookmark);
        await formatDocument('clearColor');
      });
    };
    toolbarColorMenu.append(swatchHost, divider, chooseItem, clearItem);
  };
  document.addEventListener('pointerdown', event => {
    if (!toolbarColorMenu || toolbarColorMenu.hidden) return;
    if (event.target.closest?.('.popup-menu')) return;
    if (toolbarColorMenu.contains(event.target) || elements['choose-color']?.contains(event.target)) return;
    closeToolbarColorMenu();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && toolbarColorMenu && !toolbarColorMenu.hidden) {
      event.preventDefault();
      event.stopPropagation();
      closeToolbarColorMenu();
    }
  }, true);
  window.addEventListener('resize', closeToolbarColorMenu);
  elements['font-menu'].onmousedown = event => event.preventDefault();
  elements['font-menu'].onclick = () => {
    closeToolbarColorMenu();
    const bookmark = editor.selectionBookmark();
    const current = editor.formattingState()?.font || null;
    const applyFont = font => runAction(async () => {
      editor.restoreSelection(bookmark);
      await formatDocument(font ? 'font' : 'clearFont', font);
    });
    const rect = elements['font-menu'].getBoundingClientRect();
    openPopupMenu(rect.left, rect.bottom + 4, [
      { label: 'Default', checked: !current, action: () => applyFont(null) },
      'divider',
      ...NEXUS_FONTS.map(font => ({ label: font, fontFamily: font, checked: current === font, action: () => applyFont(font) })),
    ], { className: 'font-menu' });
  };
  elements['choose-color'].onclick = () => {
    if (!toolbarColorMenu) return runAction(chooseAndApplyColor);
    if (!toolbarColorMenu.hidden) {
      closeToolbarColorMenu();
      return;
    }
    toolbarColorBookmark = editor.selectionBookmark();
    renderToolbarColorMenu();
    toolbarColorMenu.hidden = false;
    elements['choose-color'].setAttribute('aria-expanded', 'true');
    const anchor = (elements['choose-color'].closest('.color-control') || elements['choose-color']).getBoundingClientRect();
    const menuWidth = toolbarColorMenu.offsetWidth || 200;
    const menuHeight = toolbarColorMenu.offsetHeight || 180;
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - menuWidth - 8));
    const fitsBelow = anchor.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? anchor.bottom + 4 : Math.max(8, anchor.top - menuHeight - 4);
    toolbarColorMenu.style.left = `${Math.round(left)}px`;
    toolbarColorMenu.style.top = `${Math.round(top)}px`;
  };
  if (elements['format-show-all']) {
    elements['format-show-all'].onmousedown = event => event.preventDefault();
    elements['format-show-all'].onclick = () => {
      showAllFormatting = !showAllFormatting;
      renderFormatting();
    };
  }
  elements.hybrid.onclick = () => runAction(() => changePaneMode('left', 'hybrid'));
  elements.visual.onclick = () => runAction(() => changePaneMode('left', 'visual'));
  elements.source.onclick = () => runAction(() => changePaneMode('left', 'source'));
  if (elements['hybrid-right']) elements['hybrid-right'].onclick = () => runAction(() => changePaneMode('right', 'hybrid'));
  if (elements['visual-right']) elements['visual-right'].onclick = () => runAction(() => changePaneMode('right', 'visual'));
  if (elements['source-right']) elements['source-right'].onclick = () => runAction(() => changePaneMode('right', 'source'));
  for (const mode of ['classic', 'extended']) {
    elements['target-' + mode].onclick = () => runAction(async () => {
      if (activeExplicitBBCodeFormat()) return;
      store.formatMode = mode;
      render();
      await persist();
    });
  }
  if (elements['target-nexus']) elements['target-nexus'].onclick = () => runAction(() => setBBCodeTarget('nexus'));
  if (elements['target-steam']) elements['target-steam'].onclick = () => runAction(() => setBBCodeTarget('steam'));
  if (elements['viewport-page']) elements['viewport-page'].onclick = () => runAction(() => setViewportWidth('page'));
  elements['viewport-custom'].onclick = () => runAction(() => setViewportWidth('custom'));
  if (elements['viewport-full']) elements['viewport-full'].onclick = () => runAction(() => setViewportWidth('full'));
  if (elements['line-numbers-toggle']) elements['line-numbers-toggle'].onclick = () => runAction(() => setLineNumbers(!store.lineNumbers));
  if (elements['view-menu-toggle'] && elements['view-menu-popover']) {
    const viewPopover = elements['view-menu-popover'];
    const setViewMenuOpen = (open, wrap = elements['view-menu-wrap']) => {
      if (open && wrap && viewPopover.parentElement !== wrap) wrap.append(viewPopover);
      activeViewMenuWrap = open ? wrap : null;
      viewPopover.hidden = !open;
      elements['view-menu-toggle']?.setAttribute('aria-expanded', String(open && wrap === elements['view-menu-wrap']));
      elements['view-menu-toggle']?.setAttribute('aria-pressed', String(open && wrap === elements['view-menu-wrap']));
      elements['view-menu-toggle-right']?.setAttribute('aria-expanded', String(open && wrap === elements['view-menu-wrap-right']));
      elements['view-menu-toggle-right']?.setAttribute('aria-pressed', String(open && wrap === elements['view-menu-wrap-right']));
    };
    for (const [toggle, wrap] of [
      [elements['view-menu-toggle'], elements['view-menu-wrap']],
      [elements['view-menu-toggle-right'], elements['view-menu-wrap-right']],
    ]) {
      if (!toggle || !wrap) continue;
      toggle.onclick = event => {
        event.stopPropagation();
        const shouldOpen = viewPopover.hidden || activeViewMenuWrap !== wrap;
        setViewMenuOpen(shouldOpen, wrap);
      };
    }
    document.addEventListener('pointerdown', event => {
      if (viewPopover.hidden) return;
      if (!activeViewMenuWrap?.contains(event.target)) setViewMenuOpen(false);
    }, true);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || viewPopover.hidden) return;
      // In the width field, Escape first drops the typed value.
      if (event.target.closest?.('#custom-width-row .fui-stepper-input')) return;
      event.preventDefault();
      event.stopPropagation();
      const returnToggle = activeViewMenuWrap?.querySelector('button');
      setViewMenuOpen(false);
      returnToggle?.focus();
    }, true);
  }
  elements.resolve.onclick = () => runAction(() => resolveConflict());
  if (elements['close-missing']) elements['close-missing'].onclick = () => runAction(() => closeTab(store.active));
  elements.retry.onclick = () => runAction(() => saveDocument());
  if (elements['view-sync-diff']) elements['view-sync-diff'].onclick = () => runAction(() => openSyncDiff());
  if (elements['dismiss-sync']) elements['dismiss-sync'].onclick = () => {
    if (!store.active) return;
    store.active.lastSync = null;
    if (store.active.outputSync?.errors?.length) store.active.outputSync = { ...store.active.outputSync, errors: [] };
    render();
  };
  elements.drafts.onclick = () => runAction(async () => {
    if (!draftsPanel) {
      const { DraftsPanel } = await import('./drafts-panel.js');
      draftsPanel = new DraftsPanel(elements.drafts, {
        placeUnder: () => titleBar.visibleButton(elements.drafts),
        list: () => hiddenDrafts(store.documents),
        onOpen: documentId => runAction(() => openDraft(documentId)),
        onDelete: ids => runAction(() => deleteDrafts(ids)),
      });
    }
    draftsPanel.toggle();
  });
  whatsNew = createWhatsNewController({
    getVersion: () => runtimeInfo?.version || '0.3.3',
    getPrefs: () => normalizeWhatsNewPreferences(store.preferences.whatsNew),
    updatePrefs: async patch => {
      store.preferences.whatsNew = normalizeWhatsNewPreferences({ ...store.preferences.whatsNew, ...patch });
      await persist();
    },
    getUpdaterSnapshot: () => updaterSnapshot,
    getRuntimeInfo: () => runtimeInfo,
    onCheckForUpdates: () => void runAction(() => checkForUpdates()),
    onDownloadUpdate: () => void runAction(() => updaterController?.download()),
    onCancelDownload: () => void updaterController?.cancel(),
    onApplyUpdate: () => applyAppUpdate(),
    onChangeUpdateMode: mode => void runAction(() => updaterController?.setMode(normalizeUpdateMode(mode))),
    onSwitchToPortable: () => runAction(() => switchToPortableSafe()),
    onRepairInstallation: () => runAction(() => repairInstallationSafe()),
    onMoveDataLocation: toLocal => moveDataLocationSafe(toLocal),
    onOpenDataFolder: () => void runAction(() => backend.openDataFolder()),
    onOpenExternal: url => void runAction(() => invoke('open_external_url', { url })),
    onBeforeOpen: () => {
      if (elements['settings-dialog']?.open) elements['settings-dialog'].close();
      capture();
      syncUpdaterBusy();
    },
    onAfterClose: () => {
      if (!anyDialogOpen()) void drainPendingPaths();
      syncUpdaterBusy();
      editor.focus();
    },
  });
  updaterController = createUpdaterController({
    onReadyToast: toast => {
      const patchedToast = toast?.action
        ? {
            ...toast,
            action: {
              ...toast.action,
              onClick: () => void runAction(() => applyAppUpdate()),
            },
          }
        : toast;
      getToastHost().show(patchedToast);
    },
    onResultToast: (toast, result) => {
      if (
        result?.outcome === 'updated'
        && normalizeWhatsNewPreferences(store.preferences.whatsNew).showAfterUpdate !== false
      ) {
        return;
      }
      getToastHost().show(toast);
    },
    onOpenWhatsNew: () => whatsNew?.openHistory(),
    onPersistMode: async mode => {
      store.preferences.updateMode = normalizeUpdateMode(mode);
      await persist();
    },
  });
  updaterController.subscribe(snapshot => {
    updaterSnapshot = snapshot;
    renderUpdater();
    settingsDialog?.sync();
  });
  if (elements['app-version']) elements['app-version'].onclick = () => runAction(() => checkForUpdates());
  if (elements['update-app']) elements['update-app'].onclick = () => {
    if (updaterSnapshot?.targetVersion && ['available', 'ready'].includes(updaterSnapshot.phase)) {
      whatsNew.openUpdateOffer(updaterSnapshot);
    }
  };
  titleBar = installTitleBar(elements['title-bar'], { onThemeChange: theme => runAction(() => changeTheme(theme)) });
  void backend.getThemePreference().then(theme => {
    themePreference ??= theme;
    titleBar.setTheme(themePreference);
  }).catch(() => {});
  await installVisualCopyMenu();
  await listen('request-close', () => runAction(closeWindow));
  await listen('file-drag', event => { elements['editor-host'].classList.toggle('file-drop-active', Boolean(event.payload)); });
  await listen('open-files', () => { void drainPendingPaths(); });
  for (const dialog of document.querySelectorAll('dialog')) {
    dialog.addEventListener('close', () => {
      syncUpdaterBusy();
      if (!anyDialogOpen()) void drainPendingPaths();
    });
  }
  runtimeInfo = await backend.runtimeInfo().catch(() => runtimeInfo);
  if (runtimeInfo.isDev) {
    const pill = document.createElement('span');
    pill.className = 'fui-dev-pill';
    pill.textContent = 'Dev';
    document.querySelector('#title-bar .brand').append(pill);
  }
  await store.restore();
  installWidthResizer(elements['rail-resizer'], 'railWidth', '--rail-width', normalizeRailWidth, 1);
  installWidthResizer(elements['sidebar-resizer'], 'sidebarWidth', '--sidebar-width', normalizeSidebarWidth, -1);
  renderLineNumbers();
  renderCodeBlockPrefs();
  editor.setLineNumbers(normalizeLineNumbers(store.lineNumbers));
  editor.setLigaturesMode(normalizeLigaturesMode(store.preferences.ligatures));
  findReplace.setSavedCheatSheetOpen(Boolean(store.preferences.findRegexSheet));
  documentOutline.setMode(store.outlineMode, false);
  lintPanel.setTab(store.rightPanelTab, false);
  applyLintEnabled();
  if (!store.active) store.add();
  showDocument();
  await folderBrowser.initialize(store.active?.path || null);
  startupComplete = true;
  try { await openPaths(await invoke('take_pending_paths')); }
  catch (error) { globalError = errorMessage(error); render(); }
  scheduleSave();
  const runExternalCheck = () => {
    if (closingWindow || anyDialogOpen() || !store.active || !store.active.path) return;
    if ((store.active.content?.length ?? 0) > 100_000 && Date.now() - lastEditTimestamp < 2000) return;
    capture();
    void store.checkExternal(store.active);
  };
  const handleWindowActivated = () => {
    if (!startupComplete || closingWindow) return;
    if (settingsDialog?.isOpen()) void refreshFileAssociationsStatus();
    if (anyDialogOpen()) return;
    void drainPendingPaths();
    runExternalCheck();
    fileLinkIndex?.invalidate();
    clearLinkExcerptCache();
    folderBrowser?.refreshOnWindowFocus();
    if (store.lint.enabled) void refreshLintConfig({ recheck: true });
  };
  await listen('window-focused', handleWindowActivated);
  window.addEventListener('focus', handleWindowActivated);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') handleWindowActivated();
  });
  setInterval(runExternalCheck, 3000);
  document.documentElement.dataset.ready = 'true';
  syncUpdaterBusy();
  void whatsNew.maybeShowOnStartup();
}

initialize().catch(error => {
  globalError = `Startup stopped: ${errorMessage(error)}`;
  if (editor) editor.readOnly(true);
  for (const button of document.querySelectorAll('button')) button.disabled = true;
  elements['notice-text'].textContent = globalError;
  elements.notice.hidden = false;
  elements.notice.classList.add('error');
  elements['save-status'].textContent = 'Startup Failed';
});
