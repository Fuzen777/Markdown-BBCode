// ==> Section 1 - Visual And Source Editor Adapter <==
import { insertVisualFootnote } from './footnotes.js';
import { readDocumentSource, isMdbbcode, withBBCodeFormatProperty } from './document-format.js';
import { HybridEditor } from './hybrid-editor.js';
import { BlockControls } from './block-controls.js';
import { TableEdgeControls } from './table-controls.js';
import { insertRowBelow } from './editing-craft.js';
import { BubbleMenu } from './bubble-menu.js';
import { InlineOverlays } from './inline-overlays.js';
import { Editor } from '@tiptap/core';
import { Slice, Fragment } from '@tiptap/pm/model';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { closeHistory } from '@tiptap/pm/history';
import { isInTable } from '@tiptap/pm/tables';
import { sourceToggleTarget } from './toggle-block.js';
import { contentBlocks, sourceToVisual, visualToSource } from './mode-position.js';
import { editorExtensions, parseMarkdown, serializeDocument, isHttpUrl, isImageUrl, stripMarkdownFormatting } from './markdown.js';
import { formatMarkdownSelection, inspectMarkdownFormatting, moveSourceLines, deleteSourceLines, duplicateSourceLines } from './source-formatting.js';
import { FileLinkPicker, detectFileLinkTrigger, getTextareaCaretRect } from './file-link-picker.js';
import { linkTitleFromFile, relativeMarkdownHref, formatWikiTarget } from './file-link-index.js';
import { sourceLinkAtOffset } from './heading-links.js';
import { shortcutKey, isMismatchedCtrlLetter } from './shortcuts.js';
import { describeEditorFallback } from './editor-errors.js';
import { planVisualPatch } from './doc-patch.js';
import { buildSearchHighlightSegments } from './find-replace.js';
import { ligaturesPluginKey, normalizeLigaturesMode, matchLigatureAtEnd, isMarkdownLigatureExcludedAt } from './ligatures.js';
import { firstLineCenter } from './first-line.js';
import { countPrefixLines, computeVisualBlockStartLines, gutterDigits } from './line-numbers.js';

let propertiesModule = null;
let propertiesLoading = null;

export class MarkdownEditor {
  constructor(visualElement, sourceElement, onChange, onSelectionChange = () => {}, onBubbleCommand = () => {}, overlayCallbacks = {}) {
    this.visualElement = visualElement;
    this.sourceElement = sourceElement;
    this.sourceWrap = document.getElementById('source-editor-wrap');
    this.sourceLineGutter = document.getElementById('source-line-gutter');
    this.sourceBackdrop = document.getElementById('source-search-backdrop');
    this.editorPrimary = document.getElementById('editor-primary');
    this.hybridElement = document.getElementById('hybrid-editor');
    this.hybridBlocks = document.getElementById('hybrid-blocks');
    // Wide tables grow with the editor's width (style.css).
    new ResizeObserver(() => visualElement.style.setProperty('--view-width', `${visualElement.clientWidth}px`)).observe(visualElement);
    this.properties = null;
    this.linkPicker = new FileLinkPicker();
    this.loadToken = 0;
    this.sourceSearchState = { matches: [], activeIndex: -1 };
    this.ligaturesMode = 'aesthetic';
    this.lineNumbersEnabled = false;
    this.sourceLineCache = [];
    this.sourceLineTimer = null;
    this.visualLineGutter = null;
    this.visualLineNumbersCache = null;
    this.visualLineTimer = null;
    this.visualLineResizeObserver = null;
    this.sourceLigatureUndo = null;
    this.applyingSourceLigature = false;
    this.tabHistory = null;
    this.lastRecordedSnapshot = null;
    this.applyingHistory = false;
    this.externalUndoDepth = 0;
    this.cachedVisualDoc = null;
    this.cachedVisualBody = null;
    this.visualHistoryTimer = null;
    this.onChange = onChange;
    this.onSelectionChange = onSelectionChange;
    this.onBubbleCommand = onBubbleCommand;
    this.overlayCallbacks = overlayCallbacks;
    this.mode = 'source';
    this.readonly = false;
    sourceElement.addEventListener('scroll', () => {
      this.syncSourceBackdropScroll();
      this.syncSourceLineScroll();
    });
    if (typeof ResizeObserver === 'function' && (this.sourceBackdrop || this.sourceLineGutter)) {
      this.sourceResizeObserver = new ResizeObserver(() => {
        this.syncSourceBackdropLayout();
        this.syncSourceLineLayout();
      });
      this.sourceResizeObserver.observe(sourceElement);
    }
    sourceElement.addEventListener('beforeinput', () => this.syncSnapshotSelection());
    sourceElement.addEventListener('focus', () => this.syncSnapshotSelection());
    sourceElement.addEventListener('input', event => {
      if (this.applyingSourceLigature) return;
      if (!this.applySourceInputLigature(event)) {
        this.sourceLigatureUndo = null;
      }
      this.recordHistoryChange({ force: false });
      this.scheduleSourceLineNumbers();
      onChange();
      this.updateSourceLinkPicker();
    });
    sourceElement.addEventListener('keyup', event => {
      if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) {
        this.sourceLigatureUndo = null;
      }
      this.syncSnapshotSelection();
      if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) this.updateSourceLinkPicker();
      onSelectionChange();
    });
    sourceElement.addEventListener('mouseup', () => { this.sourceLigatureUndo = null; this.syncSnapshotSelection(); this.linkPicker.close(); onSelectionChange(); });
    sourceElement.addEventListener('click', event => {
      if (!(event.ctrlKey || event.metaKey)) return;
      const target = sourceLinkAtOffset(sourceElement.value, sourceElement.selectionStart);
      if (!target) return;
      event.preventDefault();
      event.stopPropagation();
      const coords = { x: event.clientX, y: event.clientY };
      if (target.isWiki) this.overlayCallbacks.onOpenLocalLink?.(target.href, { ...coords, isWiki: true });
      else this.overlayCallbacks.onOpenUrl?.(target.href, coords);
    });
    sourceElement.addEventListener('blur', () => {
      this.sourceLigatureUndo = null;
      const token = this.loadToken;
      setTimeout(() => { if (this.loadToken === token && this.sourceMode() && document.activeElement !== sourceElement) this.linkPicker.close(); }, 120);
    });
    sourceElement.addEventListener('select', () => { this.syncSnapshotSelection(); onSelectionChange(); });
    sourceElement.addEventListener('keydown', event => {
      if (this.linkPicker.handleKeyDown(event)) return;
      if (
        this.sourceMode()
        && !this.readonly
        && this.ligaturesMode === 'replace'
        && event.key === 'Backspace'
        && !event.ctrlKey
        && !event.altKey
        && !event.metaKey
        && !event.shiftKey
        && this.revertSourceLigature()
      ) {
        event.preventDefault();
        event.stopPropagation();
        this.recordHistoryChange({ force: false });
        this.onChange();
        this.onSelectionChange();
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        if (this.moveCurrent(event.key === 'ArrowUp' ? -1 : 1)) {
          event.preventDefault();
          event.stopPropagation();
          this.onChange();
          this.onSelectionChange();
        }
        return;
      }
      if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Delete') {
        if (this.deleteCurrent()) {
          event.preventDefault();
          event.stopPropagation();
          this.onChange();
          this.onSelectionChange();
        }
        return;
      }
      if (!event.ctrlKey || event.altKey || event.shiftKey) return;
      const key = shortcutKey(event);
      if (key === 'b' || key === 'i' || key === 'u') { event.preventDefault(); this.format(key === 'b' ? 'bold' : key === 'i' ? 'italic' : 'underline'); }
    }, true);
    sourceElement.addEventListener('paste', event => {
      if (this.readonly) return;
      const pasted = event.clipboardData?.getData('text/plain')?.trim();
      const start = sourceElement.selectionStart;
      const end = sourceElement.selectionEnd;
      if (start === end) {
        if (!isImageUrl(pasted)) return;
        event.preventDefault();
        this.syncSnapshotSelection();
        this.breakHistoryCoalescing();
        const markdownImg = `![](${pasted})`;
        const expected = sourceElement.value.slice(0, start) + markdownImg + sourceElement.value.slice(end);
        let applied = false;
        try { applied = document.execCommand('insertText', false, markdownImg); } catch { applied = false; }
        if (!applied || sourceElement.value !== expected) sourceElement.setRangeText(markdownImg, start, end, 'end');
        else sourceElement.setSelectionRange(start + markdownImg.length, start + markdownImg.length);
        this.recordHistoryChange({ force: true });
        this.onChange();
        this.onSelectionChange();
        return;
      }
      if (!isHttpUrl(pasted)) return;
      event.preventDefault();
      this.formatSource('link', pasted);
    });
  }
  // Visual/Hybrid could not open the document: keep Source (authoritative, still saveable) and
  // report a coded error. Lines count from the top of the file, front matter included.
  fallBackToSource(error, mode, source) {
    this.editor?.destroy();
    this.editor = null;
    this.hybridView?.destroy();
    this.hybridView = null;
    this.documentSource = null;
    this.mode = 'source';
    let prefixLines = 0;
    try { prefixLines = (readDocumentSource(source, isMdbbcode(this.path)).prefix.match(/\n/g) || []).length; } catch { /* YAML error: no prefix */ }
    this.fallbackError = describeEditorFallback(error, mode, prefixLines);
    return this.fallbackError.message;
  }

  load(source, mode, path, { tabHistory = null } = {}) {
    this.loadToken++;
    this.sourceLigatureUndo = null;
    this.tabHistory = tabHistory;
    this.externalUndoDepth = 0;
    this.applyingHistory = false;
    clearTimeout(this.visualHistoryTimer);
    this.visualHistoryTimer = null;
    this.cachedVisualDoc = null;
    this.cachedVisualBody = null;
    this.clearVisualLineNumbers();
    this.clearSourceLineNumbers();
    this.linkPicker?.close();
    this.properties?.detach();
    this.path = path;
    this.fallbackError = null;
    this.visualChanged = false;
    this.visualEol = '\n';
    this.visualTrailingNewline = false;
    this.visualSnapshots = [];
    this.sourceUndo = [];
    this.sourceRedo = [];
    this.documentSource = null;
    this.blockControls?.destroy();
    this.blockControls = null;
    this.tableControls?.destroy();
    this.tableControls = null;
    this.inlineOverlays?.destroy();
    this.inlineOverlays = null;
    this.bubbleMenu?.destroy();
    this.bubbleMenu = null;
    this.hybridView?.destroy();
    this.hybridView = null;
    this.editor?.destroy();
    this.editor = null;
    this.sourceElement.value = source;
    this.mode = mode;
    let warning = '';
    if (mode === 'hybrid') {
      try {
        this.documentSource = readDocumentSource(source, isMdbbcode(path));
        this.hybridView = new HybridEditor(this.hybridBlocks, this.documentSource.body, () => {
          this.recordHistoryChange({ force: false });
          this.onChange();
        }, this.onSelectionChange, {
          ...this.overlayCallbacks,
          linkPicker: this.linkPicker,
          path: this.path,
          scroller: this.hybridElement,
          onAddProperties: () => this.showProperties({ add: true }),
          onInlineCommand: (command, value) => this.onBubbleCommand(command, value),
          onFootnote: (element, block) => this.followFootnote(element, block),
          onViewInSource: ({ from, to }) => this.onBubbleCommand('viewInSource', { from: this.documentOffset(from), to: this.documentOffset(to) }),
          onHideBubbleMenu: () => this.bubbleMenu?.hide(),
          getLigaturesMode: () => this.ligaturesMode,
          lineNumbers: this.lineNumbersEnabled,
          prefixLines: countPrefixLines(this.documentSource.prefix),
        });
        if (this.tabHistory?.hybrid?.body === this.documentSource.body) {
          this.hybridView.restoreHistoryState(this.tabHistory.hybrid);
        } else if (this.tabHistory) {
          this.tabHistory.hybrid = null;
        }
        this.bubbleMenu = new BubbleMenu(this.hybridView.createBubbleAdapter(), this.hybridElement, (command, value) => this.onBubbleCommand(command, value), {
          getFormatFilter: () => this.overlayCallbacks.getFormatFilter?.() ?? null,
          getSavedColors: () => this.overlayCallbacks.getSavedColors?.() ?? [],
          onRemoveSavedColor: color => this.overlayCallbacks.onRemoveSavedColor?.(color),
        });
      } catch (error) { warning = this.fallBackToSource(error, 'hybrid', source); }
    }
    if (mode === 'visual') {
      try {
        this.documentSource = readDocumentSource(source, isMdbbcode(path));
        this.visualEol = this.documentSource.body.includes('\r\n') || (!this.documentSource.body.includes('\n') && this.documentSource.prefix.includes('\r\n')) ? '\r\n' : '\n';
        this.visualTrailingNewline = /\r?\n$/.test(this.documentSource.body);
        const content = parseMarkdown(this.documentSource.body);
        this.editor = new Editor({
          element: this.visualElement, extensions: editorExtensions, content,
          editable: !this.readonly,
          editorProps: {
            // Room for a table's frozen header above the caret.
            scrollThreshold: { top: 48, right: 0, bottom: 0, left: 0 },
            scrollMargin: { top: 52, right: 5, bottom: 5, left: 5 },
            attributes: { 'aria-label': 'Visual Markdown Editor', role: 'textbox', spellcheck: 'true' },
            handleClick: (view, position, event) => {
              const anchor = event.target.closest('a');
              const wiki = event.target.closest('span.wiki-link[data-wiki-target]');
              if (event.ctrlKey || event.metaKey) {
                const coords = { x: event.clientX, y: event.clientY };
                if (anchor) {
                  const href = anchor.getAttribute('href');
                  if (href) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.overlayCallbacks.onOpenUrl?.(href, coords);
                    return true;
                  }
                }
                if (wiki) {
                  const target = wiki.getAttribute('data-wiki-target');
                  if (target) {
                    event.preventDefault();
                    event.stopPropagation();
                    this.overlayCallbacks.onOpenLocalLink?.(target, { ...coords, isWiki: true });
                    return true;
                  }
                }
              }
              return Boolean(anchor);
            },
            handleDOMEvents: {
              click: (view, event) => {
                const footnote = event.target.closest?.('.footnote-reference, .footnote-label');
                if (footnote) this.followFootnote(footnote);
                return Boolean(footnote);
              },
              keydown: (view, event) => Boolean(this.linkPicker.handleKeyDown(event) || isMismatchedCtrlLetter(event)),
              blur: () => {
                const token = this.loadToken;
                setTimeout(() => { if (this.loadToken === token && this.mode === 'visual' && this.editor && !this.editor.isDestroyed && !this.editor.view?.hasFocus?.()) this.linkPicker.close(); }, 120);
                return false;
              },
            },
          },
          onUpdate: () => {
            this.visualChanged = true;
            this.cachedVisualDoc = null;
            this.cachedVisualBody = null;
            if (this.isLargeDocument() && !this.applyingHistory) {
              clearTimeout(this.visualHistoryTimer);
              this.visualHistoryTimer = setTimeout(() => {
                this.visualHistoryTimer = null;
                this.recordHistoryChange({ force: false });
              }, 220);
              this.onChange({ typing: true });
            } else {
              this.recordHistoryChange({ force: false });
              this.onChange();
            }
            if (this.lineNumbersEnabled) this.syncVisualLineNumbers({ immediate: false });
            this.updateVisualLinkPicker();
          },
          onSelectionUpdate: () => this.updateVisualLinkPicker(),
          onTransaction: () => this.onSelectionChange(),
        });
        this.visualSnapshots = [{ doc: this.editor.state.doc, body: this.documentSource.body }];
        if (this.ligaturesMode !== 'aesthetic') {
          this.editor.view.dispatch(this.editor.state.tr.setMeta(ligaturesPluginKey, { mode: this.ligaturesMode }));
        }
        this.blockControls = new BlockControls(this.editor, this.visualElement, {
          onInsertImage: () => this.overlayCallbacks.onInsertImage?.(),
          onInsertEmoji: range => {
            this.editor.view.focus();
            this.editor.commands.insertContentAt(range, ':');
            this.linkPicker.browseEmoji = true;
            this.updateVisualLinkPicker();
          },
          onAddProperties: () => this.showProperties({ add: true }),
          onStylePresets: request => this.overlayCallbacks.onStylePresets?.(request),
          onInlineCommand: (command, value) => this.onBubbleCommand(command, value),
          onViewInSource: position => {
            const offset = this.documentOffset(visualToSource(this.editor.state.doc, position, this.visualBody()));
            this.onBubbleCommand('viewInSource', { from: offset, to: offset });
          },
          onHideBubbleMenu: () => this.bubbleMenu?.hide(),
          getSavedColors: () => this.overlayCallbacks.getSavedColors?.() ?? [],
          getFormatFilter: () => this.overlayCallbacks.getFormatFilter?.() ?? null,
        });
        this.tableControls = new TableEdgeControls(this.editor, this.visualElement);
        this.inlineOverlays = new InlineOverlays(this.editor, this.visualElement, this.overlayCallbacks);
        this.bubbleMenu = new BubbleMenu(this.editor, this.visualElement, (command, value) => this.onBubbleCommand(command, value), {
          getFormatFilter: () => this.overlayCallbacks.getFormatFilter?.() ?? null,
          getSavedColors: () => this.overlayCallbacks.getSavedColors?.() ?? [],
          onRemoveSavedColor: color => this.overlayCallbacks.onRemoveSavedColor?.(color),
        });
      } catch (error) { warning = this.fallBackToSource(error, 'visual', source); }
    }
    this.hybridElement.hidden = this.mode !== 'hybrid';
    this.visualElement.hidden = this.mode !== 'visual';
    if (this.sourceWrap) this.sourceWrap.hidden = this.mode !== 'source';
    this.sourceElement.hidden = this.mode !== 'source';
    if (this.mode !== 'source') this.clearSourceSearchHighlights();
    if (this.lineNumbersEnabled) {
      if (this.mode === 'source') this.syncSourceLineNumbers({ immediate: true });
      else if (this.mode === 'visual') this.syncVisualLineNumbers({ immediate: true });
    }
    this.sourceElement.readOnly = this.readonly;
    if (this.documentSource && (this.documentSource.prefix || isMdbbcode(path))) this.showProperties();
    const savedScroll = this.tabHistory?.scrollByMode?.[this.mode];
    if (typeof savedScroll === 'number') {
      const scroller = this.mode === 'source' ? this.sourceElement : this.mode === 'hybrid' ? this.hybridElement : this.visualElement;
      if (scroller) scroller.scrollTop = savedScroll;
    }
    this.lastRecordedSnapshot = this.captureSnapshot();
    return warning;
  }

  updateSourceLinkPicker() {
    if (this.readonly || !this.sourceMode() || typeof this.overlayCallbacks.searchLinkFiles !== 'function') {
      this.linkPicker.close();
      return;
    }
    const field = this.sourceElement;
    if (field.selectionStart !== field.selectionEnd) { this.linkPicker.close(); return; }
    const pos = field.selectionStart;
    const value = field.value;
    const lineStart = value.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
    const lineEndIdx = value.indexOf('\n', pos);
    const lineEnd = lineEndIdx < 0 ? value.length : lineEndIdx;
    const trigger = detectFileLinkTrigger(value.slice(lineStart, pos), value.slice(pos, lineEnd));
    if (!trigger) { this.linkPicker.close(); return; }
    void this.linkPicker.openOrUpdate({
      trigger,
      anchorRect: getTextareaCaretRect(field, pos),
      searchFiles: this.overlayCallbacks.searchLinkFiles,
      searchHeadings: this.overlayCallbacks.searchLinkHeadings,
      onChoose: (entry, activeTrigger, snapshot) => {
        const currentPos = field.selectionStart;
        const replaceFrom = Math.max(0, currentPos - activeTrigger.triggerLength);
        const replaceTo = Math.min(field.value.length, currentPos + activeTrigger.consumeAfter);
        let inserted;
        if (activeTrigger.kind === 'wiki-heading') {
          const prefix = entry.filePrefix ?? activeTrigger.fileQuery ?? '';
          inserted = `[[${prefix}#${entry.text}]]`;
        } else if (activeTrigger.kind === 'at-heading' || activeTrigger.kind === 'hash-heading') {
          inserted = `[${entry.text}](#${entry.slug || ''})`;
        } else if (activeTrigger.kind === 'wiki') {
          inserted = `[[${formatWikiTarget(entry, snapshot, this.path, this.overlayCallbacks.getFolderRoot?.())}]]`;
        } else {
          inserted = `[${linkTitleFromFile(entry)}](${relativeMarkdownHref(this.path, entry.path, { isDir: Boolean(entry.isDir) })})`;
        }
        field.focus();
        this.syncSnapshotSelection();
        this.breakHistoryCoalescing();
        field.setSelectionRange(replaceFrom, replaceTo);
        let applied = false;
        try { applied = document.execCommand('insertText', false, inserted); } catch { applied = false; }
        if (!applied) field.setRangeText(inserted, replaceFrom, replaceTo, 'end');
        else field.setSelectionRange(replaceFrom + inserted.length, replaceFrom + inserted.length);
        this.recordHistoryChange({ force: true });
        this.onChange();
        this.onSelectionChange();
      },
    });
  }

  updateVisualLinkPicker() {
    if (this.readonly || this.mode !== 'visual' || !this.editor || !this.editor.view.hasFocus() || typeof this.overlayCallbacks.searchLinkFiles !== 'function') {
      this.linkPicker.close();
      return;
    }
    const { state } = this.editor;
    const { selection, schema } = state;
    if (!selection.empty || !selection.$from.parent.isTextblock || selection.$from.parent.type.spec.code || this.editor.isActive('code')) {
      this.linkPicker.close();
      return;
    }
    const { $from } = selection;
    const before = $from.parent.textBetween(0, $from.parentOffset);
    const after = $from.parent.textBetween($from.parentOffset, $from.parent.content.size);
    const trigger = this.linkPicker.detectTrigger(before, after);
    if (!trigger) { this.linkPicker.close(); return; }
    const coords = this.editor.view.coordsAtPos(selection.from);
    void this.linkPicker.openOrUpdate({
      trigger,
      anchorRect: { left: coords.left, top: coords.top, bottom: coords.bottom },
      searchFiles: this.overlayCallbacks.searchLinkFiles,
      searchHeadings: this.overlayCallbacks.searchLinkHeadings,
      onChoose: (entry, activeTrigger, snapshot) => {
        if (!this.editor || this.editor.isDestroyed) return;
        const curState = this.editor.state;
        const { from } = curState.selection;
        const replaceFrom = Math.max(curState.selection.$from.start(), from - activeTrigger.triggerLength);
        const replaceTo = Math.min(curState.selection.$from.end(), from + activeTrigger.consumeAfter);
        const existingMarks = curState.selection.$from.marks().filter(mark => mark.type.name !== 'link' && mark.type.name !== 'wikiLink');
        let node;
        if (activeTrigger.kind === 'emoji') {
          node = schema.text(entry.emoji, existingMarks);
        } else if (activeTrigger.kind === 'wiki-heading') {
          const prefix = entry.filePrefix ?? activeTrigger.fileQuery ?? '';
          const target = `${prefix}#${entry.text}`;
          const wikiMark = schema.marks.wikiLink?.create({ target, hasAlias: false });
          node = schema.text(target, wikiMark ? [...existingMarks, wikiMark] : existingMarks);
        } else if (activeTrigger.kind === 'at-heading' || activeTrigger.kind === 'hash-heading') {
          const linkMark = schema.marks.link?.create({ href: `#${entry.slug || ''}` });
          node = schema.text(entry.text, linkMark ? [...existingMarks, linkMark] : existingMarks);
        } else if (activeTrigger.kind === 'wiki') {
          const target = formatWikiTarget(entry, snapshot, this.path, this.overlayCallbacks.getFolderRoot?.());
          const wikiMark = schema.marks.wikiLink?.create({ target, hasAlias: false });
          node = schema.text(target, wikiMark ? [...existingMarks, wikiMark] : existingMarks);
        } else {
          const label = linkTitleFromFile(entry);
          const href = relativeMarkdownHref(this.path, entry.path, { isDir: Boolean(entry.isDir) });
          const linkMark = schema.marks.link?.create({ href });
          node = schema.text(label, linkMark ? [...existingMarks, linkMark] : existingMarks);
        }
        const tr = curState.tr.replaceWith(replaceFrom, replaceTo, node).setStoredMarks(existingMarks);
        this.editor.view.dispatch(tr.scrollIntoView());
        this.editor.commands.focus();
      },
    });
  }

  // ==> Section 1B - Properties Panel (lazy chunk) <==
  // Shown above Visual and Hybrid when the document has front matter, or on demand to add some.
  // The chunk is imported the first time it is needed, so files without front matter pay nothing.
  showProperties({ add = false } = {}) {
    const host = this.mode === 'visual' ? this.visualElement : this.mode === 'hybrid' ? this.hybridElement : null;
    if (!host || !this.documentSource) return;
    const token = this.loadToken;
    const mount = ({ PropertiesPanel }) => {
      if (token !== this.loadToken || !this.documentSource) return;
      this.properties ??= new PropertiesPanel({
        commit: prefix => this.replacePrefix(prefix, { fromPanel: true }),
        getCollapsed: () => this.overlayCallbacks.getPropertiesCollapsed?.() ?? false,
        setCollapsed: collapsed => this.overlayCallbacks.setPropertiesCollapsed?.(collapsed),
        copyText: text => this.overlayCallbacks.onCopyText?.(text),
        isMdbbcode: () => isMdbbcode(this.path),
        getGlobalBBCodeTarget: () => this.overlayCallbacks.getGlobalBBCodeTarget?.() ?? 'nexus',
        getAutoSyncMdbbcodeTxt: () => Boolean(this.overlayCallbacks.getAutoSyncMdbbcodeTxt?.()),
        getSyncStatus: () => this.overlayCallbacks.getSyncStatus?.() || {},
        onSyncOutputEdited: () => this.overlayCallbacks.onSyncOutputEdited?.(),
        onSyncNow: () => this.overlayCallbacks.onSyncNow?.(),
        isLintEnabled: () => Boolean(this.overlayCallbacks.isLintEnabled?.()),
      });
      if (this.properties.element.parentElement !== host) {
        host.prepend(this.properties.element);
        this.properties.load(this.documentSource.prefix, this.currentBody());
        this.properties.readOnly(this.readonly);
      }
      if (add) this.properties.startAdding();
    };
    if (propertiesModule) { mount(propertiesModule); return; }
    propertiesLoading ??= import('./properties/properties-panel.js').then(module => { propertiesModule = module; return module; })
      .catch(error => { propertiesLoading = null; throw error; });
    propertiesLoading.then(mount).catch(error => this.overlayCallbacks.onError?.(error));
  }
  propertiesFocused() { return Boolean(this.properties?.element.isConnected && this.properties.element.contains(document.activeElement)); }
  undoProperties(redo = false) { return Boolean(this.properties?.undo(redo)); }
  syncPropertiesOutput() { this.properties?.syncOutputStatus?.(); }
  currentBody() { return this.val().slice(this.documentSource.prefix.length); }

  // Replaces the front matter while Visual or Hybrid is open, leaving the editor body, its undo
  // history and selection untouched. Returns false (and changes nothing) when the new front matter
  // would change how the body parses, such as a body that itself starts with `---`.
  isLargeDocument() {
    if (this.mode === 'visual' && this.editor) {
      return this.editor.state.doc.content.size >= 40_000 || (this.documentSource?.body?.length ?? 0) >= 60_000;
    }
    if (this.mode === 'hybrid' && this.hybridView) return this.hybridView.body.length >= 60_000;
    return this.sourceElement.value.length >= 60_000;
  }

  flushPendingVisualWork() {
    if (this.visualHistoryTimer) {
      clearTimeout(this.visualHistoryTimer);
      this.visualHistoryTimer = null;
      this.recordHistoryChange({ force: false });
    }
  }

  replacePrefix(prefix, { fromPanel = false } = {}) {
    if (this.readonly || this.sourceMode() || !this.documentSource) return false;
    this.flushPendingVisualWork();
    if (prefix === this.documentSource.prefix) return true;
    const body = this.currentBody();
    const parsed = readDocumentSource(prefix + body, isMdbbcode(this.path));
    if (parsed.body !== body || parsed.prefix !== prefix) throw new Error('Could not update the front matter here. Switch to Source to edit it.');
    Object.assign(this.documentSource, {
      prefix: parsed.prefix,
      yaml: parsed.yaml,
      target: parsed.target,
      legacyMetadata: parsed.legacyMetadata,
      explicitTarget: parsed.explicitTarget,
      hasBBCodeFormat: parsed.hasBBCodeFormat,
    });
    if (!fromPanel && this.properties?.element.isConnected) this.properties.load(parsed.prefix, body);
    else if (!fromPanel && parsed.prefix) this.showProperties();
    this.hybridView?.setPrefixLines?.(countPrefixLines(parsed.prefix));
    if (this.mode === 'visual' && this.lineNumbersEnabled) this.syncVisualLineNumbers({ immediate: true });
    this.recordHistoryChange({ force: true });
    this.onChange();
    return true;
  }

  captureSnapshot() {
    if (this.sourceMode()) {
      return {
        content: this.sourceElement.value,
        selectionStart: this.sourceElement.selectionStart,
        selectionEnd: this.sourceElement.selectionEnd,
        scrollTop: this.sourceElement.scrollTop,
      };
    }
    const scroller = this.mode === 'hybrid' ? this.hybridElement : this.visualElement;
    let content = '';
    try { content = this.val(); } catch { content = this.sourceElement.value; }
    return {
      content,
      selectionStart: 0,
      selectionEnd: 0,
      scrollTop: scroller?.scrollTop ?? 0,
    };
  }

  syncSnapshotSelection() {
    if (!this.lastRecordedSnapshot || !this.sourceMode()) return;
    if (this.lastRecordedSnapshot.content === this.sourceElement.value) {
      this.lastRecordedSnapshot.selectionStart = this.sourceElement.selectionStart;
      this.lastRecordedSnapshot.selectionEnd = this.sourceElement.selectionEnd;
      this.lastRecordedSnapshot.scrollTop = this.sourceElement.scrollTop;
    }
  }

  breakHistoryCoalescing() {
    this.tabHistory?.stack?.breakCoalescing();
  }

  recordHistoryChange({ force = false } = {}) {
    if (this.applyingHistory) {
      this.lastRecordedSnapshot = this.captureSnapshot();
      return false;
    }
    const after = this.captureSnapshot();
    if (!this.tabHistory?.stack || !this.lastRecordedSnapshot || this.lastRecordedSnapshot.content === after.content) {
      this.lastRecordedSnapshot = after;
      return false;
    }
    const recorded = this.tabHistory.stack.record(this.lastRecordedSnapshot, after.content, { force });
    this.externalUndoDepth = 0;
    this.lastRecordedSnapshot = after;
    return recorded;
  }

  exportTabState() {
    if (!this.tabHistory) return;
    this.flushPendingVisualWork();
    const scroller = this.sourceMode() ? this.sourceElement : this.mode === 'hybrid' ? this.hybridElement : this.visualElement;
    if (scroller) this.tabHistory.scrollByMode[this.mode] = scroller.scrollTop;
    this.tabHistory.stack.breakCoalescing();
    if (this.mode === 'hybrid' && this.hybridView) {
      this.tabHistory.hybrid = this.hybridView.exportHistoryState();
    } else if (this.mode !== 'hybrid') {
      this.tabHistory.hybrid = null;
    }
  }

  applyCrossModeSnapshot(snapshot) {
    if (!snapshot || typeof snapshot.content !== 'string') return false;
    this.applyingHistory = true;
    try {
      if (this.sourceMode()) {
        const field = this.sourceElement;
        field.value = snapshot.content;
        const len = field.value.length;
        const start = Math.max(0, Math.min(snapshot.selectionStart ?? 0, len));
        const end = Math.max(start, Math.min(snapshot.selectionEnd ?? start, len));
        field.setSelectionRange(start, end);
        if (typeof snapshot.scrollTop === 'number') field.scrollTop = snapshot.scrollTop;
        field.focus();
        if (this.lineNumbersEnabled) this.syncSourceLineNumbers({ immediate: true });
      } else if (this.mode === 'hybrid' && this.hybridView && this.documentSource) {
        const parsed = readDocumentSource(snapshot.content, isMdbbcode(this.path));
        if (parsed.prefix !== this.documentSource.prefix) {
          Object.assign(this.documentSource, {
            prefix: parsed.prefix,
            yaml: parsed.yaml,
            target: parsed.target,
            legacyMetadata: parsed.legacyMetadata,
            explicitTarget: parsed.explicitTarget,
            hasBBCodeFormat: parsed.hasBBCodeFormat,
          });
          if (this.properties?.element.isConnected) this.properties.load(parsed.prefix, parsed.body);
          else if (parsed.prefix) this.showProperties();
          this.hybridView.setPrefixLines?.(countPrefixLines(parsed.prefix));
        }
        this.hybridView.applyHistoryBody(parsed.body, { scrollTop: snapshot.scrollTop });
      } else if (this.mode === 'visual' && this.editor && !this.editor.isDestroyed && this.documentSource) {
        const parsed = readDocumentSource(snapshot.content, isMdbbcode(this.path));
        if (parsed.prefix !== this.documentSource.prefix) {
          Object.assign(this.documentSource, {
            prefix: parsed.prefix,
            yaml: parsed.yaml,
            target: parsed.target,
            legacyMetadata: parsed.legacyMetadata,
            explicitTarget: parsed.explicitTarget,
            hasBBCodeFormat: parsed.hasBBCodeFormat,
          });
          if (this.properties?.element.isConnected) this.properties.load(parsed.prefix, parsed.body);
          else if (parsed.prefix) this.showProperties();
        }
        if (parsed.body !== this.visualBody()) {
          const { state, view } = this.editor;
          this.blockControls?.clearMultiSelection?.(false);
          const nextModel = parseMarkdown(parsed.body);
          const nextDoc = state.schema.nodeFromJSON(nextModel);
          const plan = planVisualPatch({ schema: state.schema, state, nextBody: parsed.body, parseMarkdown });
          this.visualTrailingNewline = /\r?\n$/.test(parsed.body);
          if (parsed.body.includes('\r\n')) this.visualEol = '\r\n';
          else if (parsed.body.includes('\n')) this.visualEol = '\n';
          this.visualChanged = true;
          if (plan.safe && plan.transaction) {
            this.rememberVisualSnapshot(nextDoc, parsed.body);
            view.dispatch(plan.transaction.setMeta('addToHistory', false));
          } else if (plan.safe && !plan.transaction) {
            this.rememberVisualSnapshot(state.doc, parsed.body);
          } else {
            const tr = state.tr.replaceWith(0, state.doc.content.size, nextDoc.content).setMeta('addToHistory', false);
            this.rememberVisualSnapshot(tr.doc, parsed.body);
            view.dispatch(tr);
          }
        }
        if (typeof snapshot.scrollTop === 'number') this.visualElement.scrollTop = snapshot.scrollTop;
        if (this.lineNumbersEnabled) this.syncVisualLineNumbers({ immediate: true });
      }
      this.lastRecordedSnapshot = this.captureSnapshot();
    } finally {
      this.applyingHistory = false;
    }
    this.onChange();
    this.onSelectionChange();
    return true;
  }
  val() { return this.mode === 'source' ? this.sourceElement.value : this.mode === 'hybrid' ? this.documentSource.prefix + this.hybridView.val() : this.documentSource.prefix + this.visualBody(); }

  // ==> Section 1C - Exact Visual Source Snapshots <==
  // Visual serialization can normalize Markdown. While the editor document equals a state whose
  // exact source is known (as loaded, or produced by a patched lint fix, including after Ctrl+Z /
  // Ctrl+Y), that source is returned instead, so untouched documents never change bytes.
  visualBody() {
    if (!this.visualChanged) return this.documentSource.body;
    const doc = this.editor.state.doc;
    if (this.cachedVisualDoc === doc && this.cachedVisualBody !== null) return this.cachedVisualBody;
    for (let index = this.visualSnapshots.length - 1; index >= 0; index--) {
      if (this.visualSnapshots[index].doc.eq(doc)) {
        this.cachedVisualDoc = doc;
        this.cachedVisualBody = this.visualSnapshots[index].body;
        return this.cachedVisualBody;
      }
    }
    let body = serializeDocument(doc);
    if (this.visualEol === '\r\n') body = body.replace(/\r?\n/g, '\r\n');
    if (this.visualTrailingNewline && body && !/\r?\n$/.test(body)) body += this.visualEol;
    this.cachedVisualDoc = doc;
    this.cachedVisualBody = body;
    return body;
  }

  // Undo/redo of a source-only Visual fix, valid only while the document and its source are still
  // exactly the state that fix produced (or reverted to).
  undoSourceOnly(redo) {
    const stack = redo ? this.sourceRedo : this.sourceUndo;
    const entry = stack.at(-1);
    if (!entry || !entry.doc.eq(this.editor.state.doc) || this.visualBody() !== (redo ? entry.before : entry.after)) return false;
    stack.pop();
    (redo ? this.sourceUndo : this.sourceRedo).push(entry);
    const targetBody = redo ? entry.after : entry.before;
    this.visualTrailingNewline = /\r?\n$/.test(targetBody);
    this.rememberVisualSnapshot(entry.doc, targetBody);
    this.visualChanged = true;
    this.onChange();
    return true;
  }

  rememberVisualSnapshot(doc, body) {
    this.cachedVisualDoc = null;
    this.cachedVisualBody = null;
    this.visualSnapshots.push({ doc, body });
    if (this.visualSnapshots.length > 40) this.visualSnapshots.splice(1, this.visualSnapshots.length - 40);
  }

  // Applies a new Visual body (e.g. a lint fix) as one undoable transaction that replaces only the
  // top-level blocks that differ. Returns false when that is not possible; the caller then falls back.
  applyVisualBodyChange(nextBody, { preserveSelection = false } = {}) {
    if (this.mode !== 'visual' || !this.editor || this.readonly) return false;
    const currentBody = this.visualBody();
    const plan = planVisualPatch({ schema: this.editor.schema, state: this.editor.state, nextBody, parseMarkdown });
    if (!plan.safe) { this.lastPatchFailure = plan.reason; return false; }
    this.visualTrailingNewline = /\r?\n$/.test(nextBody);
    if (nextBody.includes('\r\n')) this.visualEol = '\r\n';
    else if (nextBody.includes('\n')) this.visualEol = '\n';
    this.rememberVisualSnapshot(this.editor.state.doc, currentBody);
    this.breakHistoryCoalescing();
    if (!plan.transaction) {
      // Source-only fixes (spacing, blank lines, list indents) parse to the same document. ProseMirror
      // has no step for them, so they get their own undo entry that Ctrl+Z / Ctrl+Y consult first.
      this.rememberVisualSnapshot(this.editor.state.doc, nextBody);
      this.sourceUndo.push({ doc: this.editor.state.doc, before: currentBody, after: nextBody });
      this.sourceRedo = [];
      this.visualChanged = true;
      this.recordHistoryChange({ force: true });
      this.onChange();
      return true;
    }
    if (preserveSelection && this.editor.state.selection instanceof TextSelection) {
      // A cleaned sibling can share the replaced list node with the caret.
      // Restore both endpoints in their original textblocks after the patch.
      const positionInPatch = point => {
        let node = plan.transaction.doc;
        let position = 0;
        for (let depth = 0; depth < point.depth; depth++) {
          const index = point.index(depth);
          if (index >= node.childCount) return null;
          for (let sibling = 0; sibling < index; sibling++) position += node.child(sibling).nodeSize;
          node = node.child(index);
          if (node.type !== point.node(depth + 1).type) return null;
          position++;
        }
        return position + Math.min(point.parentOffset, node.content.size);
      };
      const { $anchor, $head } = this.editor.state.selection;
      const anchor = positionInPatch($anchor);
      const head = positionInPatch($head);
      if (anchor !== null && head !== null) plan.transaction.setSelection(TextSelection.create(plan.transaction.doc, anchor, head));
    }
    this.rememberVisualSnapshot(plan.transaction.doc, nextBody);
    this.visualChanged = true;
    this.editor.view.dispatch(plan.transaction.scrollIntoView());
    return true;
  }
  setTarget(target) {
    if (this.readonly || this.sourceMode() || !['nexus', 'steam'].includes(target) || !this.documentSource) return;
    if (this.properties?.model) {
      this.properties.apply(
        model => model.setBBCodeFormat(target, { isMdbbcode: isMdbbcode(this.path) }),
        { rebuild: true },
      );
      return;
    }
    let nextSource = withBBCodeFormatProperty(this.val(), target);
    const body = this.currentBody();
    const parsed = readDocumentSource(nextSource, isMdbbcode(this.path));
    if (parsed.yaml?.has('target') && (parsed.legacyMetadata || isMdbbcode(this.path))) {
      parsed.yaml.delete('target');
      const updatedPrefix = parsed.yaml.contents?.items?.length ? `---\n${parsed.yaml.toString()}---\n\n` : '';
      nextSource = `${updatedPrefix}${body}`;
    }
    this.replacePrefix(readDocumentSource(nextSource, isMdbbcode(this.path)).prefix);
  }
  formattingState() {
    if (this.mode === 'hybrid') return this.hybridView?.formattingState() || null;
    if (this.sourceMode()) return inspectMarkdownFormatting(this.sourceElement.value, this.sourceElement.selectionStart, this.sourceElement.selectionEnd);
    if (!this.editor) return null;
    const editor = this.editor;
    const active = name => editor.isActive(name);
    const paragraphStyles = new Set();
    const selection = editor.state.selection;
    const recordStyle = node => {
      if (node.type.name === 'toggleSummary') paragraphStyles.add(Number(node.attrs.headingLevel) > 0 ? String(node.attrs.headingLevel) : '0');
      else if (node.isTextblock) paragraphStyles.add(node.type.name === 'heading' ? String(node.attrs.level) : node.type.name === 'paragraph' ? '0' : 'other');
    };
    if (selection.empty) recordStyle(selection.$from.parent);
    else editor.state.doc.nodesBetween(selection.from, selection.to, recordStyle);
    let tableHeader = false;
    if (active('table')) {
      for (let depth = selection.$from.depth; depth > 0; depth--) {
        const node = selection.$from.node(depth);
        if (node.type.name === 'table') {
          tableHeader = node.firstChild?.firstChild?.type.name === 'tableHeader';
          break;
        }
      }
    }
    return {
      heading: paragraphStyles.size === 1 ? [...paragraphStyles][0] : 'mixed',
      bold: active('bold'), italic: active('italic'), underline: active('underline'), strike: active('strike'), highlight: active('highlight'),
      task: active('taskList'), table: active('table'), tableHeader, callout: active('callout'),
      bullet: active('bulletList'), numbered: active('orderedList'), quote: active('blockquote'),
      code: active('codeBlock') || active('code'), link: active('link'), image: active('image'),
      spoiler: active('spoiler') || active('spoilerBlock'), center: active('centerBlock'), right: active('rightBlock'),
      color: active('textColor') ? editor.getAttributes('textColor').color : null,
      font: active('fontFamily') ? editor.getAttributes('fontFamily').font : null,
    };
  }
  sourceMode() { return this.mode === 'source'; }
  syncFormatFilter() {
    if (this.bubbleMenu) {
      this.bubbleMenu.syncCapabilities();
      if (!this.bubbleMenu.menu.hidden) this.bubbleMenu.update();
    }
    this.blockControls?.syncFormatFilter?.();
    this.hybridView?.syncFormatFilter?.();
  }
  activeLinkHref() { return this.mode === 'visual' && this.editor?.isActive('link') ? this.editor.getAttributes('link').href || '' : ''; }
  duplicateCurrent() {
    if (this.readonly) return false;
    if (this.mode === 'visual' && this.blockControls) return this.blockControls.duplicateBlock();
    if (this.mode === 'hybrid' && this.hybridView) return this.hybridView.duplicateActiveBlock();
    if (this.sourceMode()) {
      this.syncSnapshotSelection();
      const result = duplicateSourceLines(this.sourceElement.value, this.sourceElement.selectionStart, this.sourceElement.selectionEnd);
      if (!result) return false;
      this.sourceElement.value = result.value;
      this.sourceElement.setSelectionRange(result.start, result.end);
      this.sourceElement.focus();
      this.recordHistoryChange({ force: true });
      return true;
    }
    return false;
  }
  // Where a style preset should apply: Visual positions (a block handle's unit, selected block
  // ranges, or neither for the selection), Hybrid body ranges or offset, or the Source caret.
  // src/style-presets-menu.js turns it into block types and ordinals.
  stylePresetLocator(request = {}) {
    if (this.mode === 'visual') return this.editor ? { kind: 'visual', position: request.position ?? null, ranges: request.ranges ?? null } : null;
    if (request.bodyRanges?.length) return { kind: 'ranges', ranges: request.bodyRanges };
    if (Number.isInteger(request.bodyOffset)) return { kind: 'offset', bodyOffset: request.bodyOffset };
    if (this.mode === 'hybrid') {
      const view = this.hybridView;
      const block = view?.activeIndex !== null ? view?.blocks[view.activeIndex] : null;
      if (!block) return null;
      return { kind: 'offset', bodyOffset: block.start + (view.code ? view.code.state.selection.main.head : 0) };
    }
    return { kind: 'textOffset', offset: this.sourceElement.selectionStart };
  }
  openTurnIntoMenu() {
    if (this.readonly) return false;
    if (this.mode === 'visual' && this.blockControls) return this.blockControls.openTurnIntoMenu();
    if (this.mode === 'hybrid' && this.hybridView) return this.hybridView.openTurnIntoMenu();
    return false;
  }
  deleteCurrent() {
    if (this.readonly) return false;
    if (this.mode === 'visual' && this.blockControls) return this.blockControls.deleteBlock();
    if (this.mode === 'hybrid' && this.hybridView) return this.hybridView.deleteActiveBlock();
    if (this.sourceMode()) {
      this.syncSnapshotSelection();
      const result = deleteSourceLines(this.sourceElement.value, this.sourceElement.selectionStart, this.sourceElement.selectionEnd);
      if (!result) return false;
      this.sourceElement.value = result.value;
      this.sourceElement.setSelectionRange(result.start, result.end);
      this.sourceElement.focus();
      this.recordHistoryChange({ force: true });
      return true;
    }
    return false;
  }
  moveCurrent(direction) {
    if (this.readonly) return false;
    if (this.mode === 'visual' && this.blockControls) return this.blockControls.moveByStep(direction);
    if (this.mode === 'hybrid' && this.hybridView) return this.hybridView.moveActiveBlock(direction);
    if (this.sourceMode()) {
      this.syncSnapshotSelection();
      const result = moveSourceLines(this.sourceElement.value, this.sourceElement.selectionStart, this.sourceElement.selectionEnd, direction);
      if (!result) return false;
      this.sourceElement.value = result.value;
      this.sourceElement.setSelectionRange(result.start, result.end);
      this.sourceElement.focus();
      this.recordHistoryChange({ force: true });
      return true;
    }
    return false;
  }
  undo(redo = false) {
    if (this.readonly) return false;
    this.flushPendingVisualWork();
    const beforeSnap = this.captureSnapshot();
    if (this.sourceMode()) {
      const target = redo ? this.tabHistory?.stack?.redo(beforeSnap) : this.tabHistory?.stack?.undo(beforeSnap);
      return target ? this.applyCrossModeSnapshot(target) : false;
    }
    if (this.mode === 'hybrid') {
      if (redo && this.externalUndoDepth > 0) {
        const target = this.tabHistory?.stack?.redo(beforeSnap);
        if (!target) return false;
        this.externalUndoDepth--;
        return this.applyCrossModeSnapshot(target);
      }
      this.applyingHistory = true;
      let nativeOk = false;
      try { nativeOk = Boolean(this.hybridView?.undo(redo)); }
      finally { this.applyingHistory = false; }
      if (nativeOk) {
        const afterContent = this.val();
        if (redo) this.tabHistory?.stack?.syncNativeRedo(afterContent, beforeSnap);
        else this.tabHistory?.stack?.syncNativeUndo(afterContent, beforeSnap);
        this.lastRecordedSnapshot = this.captureSnapshot();
        return true;
      }
      const target = redo ? this.tabHistory?.stack?.redo(beforeSnap) : this.tabHistory?.stack?.undo(beforeSnap);
      if (!target) return false;
      if (!redo) this.externalUndoDepth++;
      return this.applyCrossModeSnapshot(target);
    }
    if (this.mode === 'visual' && this.editor) {
      if (redo && this.externalUndoDepth > 0) {
        const target = this.tabHistory?.stack?.redo(beforeSnap);
        if (!target) return false;
        this.externalUndoDepth--;
        return this.applyCrossModeSnapshot(target);
      }
      this.applyingHistory = true;
      let nativeOk = false;
      try {
        if (this.undoSourceOnly(redo)) nativeOk = true;
        else nativeOk = Boolean(redo ? this.editor.commands.redo() : this.editor.commands.undo());
      } finally {
        this.applyingHistory = false;
      }
      if (nativeOk) {
        const doc = this.editor.state.doc;
        for (let index = this.visualSnapshots.length - 1; index >= 0; index--) {
          if (this.visualSnapshots[index].doc.eq(doc)) {
            this.visualTrailingNewline = /\r?\n$/.test(this.visualSnapshots[index].body);
            break;
          }
        }
        const afterContent = this.val();
        if (redo) this.tabHistory?.stack?.syncNativeRedo(afterContent, beforeSnap);
        else this.tabHistory?.stack?.syncNativeUndo(afterContent, beforeSnap);
        this.lastRecordedSnapshot = this.captureSnapshot();
        return true;
      }
      const target = redo ? this.tabHistory?.stack?.redo(beforeSnap) : this.tabHistory?.stack?.undo(beforeSnap);
      if (!target) return false;
      if (!redo) this.externalUndoDepth++;
      return this.applyCrossModeSnapshot(target);
    }
    return false;
  }
  selectAll() {
    if (this.mode === 'hybrid') return Boolean(this.hybridView?.selectAll());
    if (this.mode === 'visual' && this.editor) return Boolean(this.editor.commands.selectAll());
    return false;
  }
  focus() { if (this.mode === 'hybrid') { this.hybridView.focus(); return; } if (this.sourceMode()) this.sourceElement.focus(); else this.editor.commands.focus(); }
  // The selected text (as shown in Visual, as Markdown elsewhere), including blocks selected as a whole; '' when nothing is.
  selectedText() {
    if (this.sourceMode()) return this.sourceElement.value.slice(this.sourceElement.selectionStart, this.sourceElement.selectionEnd);
    if (this.mode === 'hybrid') return this.hybridView?.selectedText() ?? '';
    if (!this.editor || this.editor.isDestroyed) return '';
    const text = (node, from, to) => node.textBetween(from, to, '\n', leaf => (leaf.type.name === 'hardBreak' ? '\n' : ''));
    const blocks = this.blockControls?.selectedTopUnits() || [];
    if (blocks.length) return blocks.map(({ unit }) => text(unit.node, 0, unit.node.content.size)).join('\n');
    const { doc, selection } = this.editor.state;
    return selection.empty ? '' : text(doc, selection.from, selection.to);
  }
  // Puts the caret in the n-th top-level block (Hybrid: n-th non-blank block) without scrolling, so a mode switch keeps the view.
  focusBlock(index) {
    if (this.mode === 'hybrid' && this.hybridView) { this.hybridView.focusContentBlock(index); return; }
    if (this.mode !== 'visual' || !this.editor || index < 0 || index >= this.editor.state.doc.childCount) { this.focus(); return; }
    let position = 0;
    for (let child = 0; child < index; child++) position += this.editor.state.doc.child(child).nodeSize;
    const { state, view } = this.editor;
    view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(position), 1)));
    view.focus();
  }

  // ==> Section 1D - One Position Across Modes <==
  // Offsets here count every line break as one character, as Source's text field does, whatever the file uses.
  documentOffset(bodyOffset) {
    const text = this.documentSource.prefix + (this.mode === 'hybrid' ? this.hybridView.val() : this.visualBody());
    const offset = this.documentSource.prefix.length + bodyOffset;
    return offset - (text.slice(0, offset).match(/\r\n/g)?.length ?? 0);
  }
  bodyOffset(offset, body) {
    let at = Math.max(0, offset - this.documentSource.prefix.replaceAll('\r\n', '\n').length);
    for (let next = body.indexOf('\r\n'); next >= 0 && next < at; next = body.indexOf('\r\n', next + 2)) at++;
    return at;
  }
  // The selection as offsets in the whole document's Markdown; null while Hybrid has no active block.
  documentSelection() {
    if (this.sourceMode()) return { from: this.sourceElement.selectionStart, to: this.sourceElement.selectionEnd };
    if (this.mode === 'hybrid') {
      const range = this.hybridView?.bodySelection();
      return range ? { from: this.documentOffset(range.from), to: this.documentOffset(range.to) } : null;
    }
    const { doc, selection } = this.editor.state;
    const body = this.visualBody();
    const from = this.documentOffset(visualToSource(doc, selection.from, body));
    return { from, to: selection.empty ? from : Math.max(from, this.documentOffset(visualToSource(doc, selection.to, body))) };
  }
  // Selects the same passage in the current mode and focuses it, without scrolling.
  selectDocumentRange({ from, to = from }) {
    if (this.sourceMode()) {
      this.sourceElement.setSelectionRange(from, to);
      this.sourceElement.focus({ preventScroll: true });
      return;
    }
    const body = this.mode === 'hybrid' ? this.hybridView.val() : this.visualBody();
    const range = { from: this.bodyOffset(from, body), to: this.bodyOffset(to, body) };
    if (this.mode === 'hybrid') { this.hybridView.selectBody(range); return; }
    const { state, view } = this.editor;
    const start = Selection.near(state.doc.resolve(sourceToVisual(state.doc, range.from, body)));
    const end = range.to > range.from ? Selection.near(state.doc.resolve(sourceToVisual(state.doc, range.to, body)), -1) : start;
    view.dispatch(state.tr.setSelection(end === start || end.to <= start.from ? start : TextSelection.between(start.$from, end.$to)));
    view.focus();
  }
  // Where the n-th content block starts in the document's Markdown.
  blockOffset(index) {
    const block = contentBlocks(this.mode === 'hybrid' ? this.hybridView.val() : this.visualBody())[index];
    return block ? this.documentOffset(block.start) : null;
  }
  // The caret's place on screen, or null when there is none.
  caretRect() {
    if (this.sourceMode()) return getTextareaCaretRect(this.sourceElement, this.sourceElement.selectionStart);
    if (this.mode === 'hybrid') {
      const code = this.hybridView?.code;
      return code ? code.coordsAtPos(code.state.selection.main.from) || code.dom.getBoundingClientRect() : null;
    }
    const { view, state } = this.editor;
    try { return view.coordsAtPos(state.selection.from); } catch { return null; }
  }
  insertFootnote() {
    if (this.readonly) return;
    if (this.mode === 'hybrid') this.hybridView.insertFootnote();
    else if (this.mode === 'visual') {
      if (!insertVisualFootnote(this.editor.view)) return;
      this.editor.view.focus();
      this.showLanding(this.editor.view.nodeDOM(this.editor.state.selection.$from.before(1)));
    }
  }
  // From a footnote's reference to its definition, and back to the reference that was followed.
  followFootnote(element, block = null) {
    const id = element.dataset.footnote;
    const toDefinition = element.matches('.footnote-reference');
    if (this.mode === 'hybrid') { this.showLanding(this.hybridView.showFootnote(id, toDefinition, block)); return; }
    const { view, state } = this.editor;
    const references = [...view.dom.querySelectorAll('.footnote-reference')].filter(reference => reference.dataset.footnote === id);
    const target = toDefinition
      ? [...view.dom.querySelectorAll('.footnote-definition')].find(definition => definition.dataset.footnote === id)
      : references[this.followedReference?.id === id ? this.followedReference.index : 0] || references[0];
    if (!target) return;
    if (toDefinition) this.followedReference = { id, index: references.indexOf(element) };
    const position = toDefinition ? view.posAtDOM(target.querySelector('.footnote-body'), 0) : view.posAtDOM(target, 0) + 1;
    view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(Math.min(position, state.doc.content.size)))));
    view.dom.focus({ preventScroll: true });
    this.showLanding(toDefinition ? target : target.closest('.tiptap > *'));
  }
  showLanding(element) {
    if (!(element instanceof HTMLElement)) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'nearest', behavior: still ? 'auto' : 'smooth' });
    if (!still) element.animate([{ backgroundColor: 'var(--landing-flash)' }, { backgroundColor: 'transparent' }], { duration: 900, easing: 'ease-out', id: 'landing-flash' });
  }
  // Briefly tints the block the caret landed in (its line in Source). Animations leave the editors' DOM untouched.
  flashLanding() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const frames = [{ backgroundColor: 'var(--landing-flash)' }, { backgroundColor: 'transparent' }];
    const timing = { duration: 900, easing: 'ease-out', id: 'landing-flash' };
    if (this.mode === 'hybrid') { this.hybridView?.code?.dom.closest('.hybrid-block')?.animate(frames, timing); return; }
    if (this.mode === 'visual') {
      const { state, view } = this.editor;
      const { $from } = state.selection;
      const element = $from.depth ? view.nodeDOM($from.before(1)) : view.nodeDOM($from.pos);
      if (element instanceof HTMLElement) element.animate(frames, timing);
      return;
    }
    const caret = this.caretRect();
    const field = this.sourceElement.getBoundingClientRect();
    if (caret.bottom <= field.top || caret.top >= field.bottom) return;
    const line = document.createElement('div');
    line.className = 'landing-flash';
    Object.assign(line.style, { left: `${field.left}px`, width: `${this.sourceElement.clientWidth}px`, top: `${caret.top}px`, height: `${caret.bottom - caret.top}px` });
    document.body.append(line);
    line.animate(frames, timing).finished.finally(() => line.remove());
  }
  // setEditable(…, false): Tiptap otherwise emits a content-free `update`, which would mark Visual as
  // edited and re-serialize (normalize) the document every time a dialog opens.
  readOnly(value) { this.readonly = value; this.sourceElement.readOnly = value; this.editor?.setEditable(!value, false); this.hybridView?.readOnly(value); this.properties?.readOnly(value); }

  selectionBookmark() {
    if (this.mode === 'hybrid') return this.hybridView.selectionBookmark();
    return this.sourceMode() ? { start: this.sourceElement.selectionStart, end: this.sourceElement.selectionEnd, direction: this.sourceElement.selectionDirection } : this.editor.state.selection.getBookmark();
  }
  restoreSelection(bookmark) {
    if (this.mode === 'hybrid') { this.hybridView.restoreSelection(bookmark); return; }
    if (this.sourceMode()) this.sourceElement.setSelectionRange(bookmark.start, bookmark.end, bookmark.direction);
    else this.editor.view.dispatch(this.editor.state.tr.setSelection(bookmark.resolve(this.editor.state.doc)));
    this.focus();
  }

  // ==> Section 2 - Formatting Commands <==
  toggleCurrentBlock(target) {
    if (this.readonly) return false;
    if (this.sourceMode()) {
      const field = this.sourceElement;
      const offset = field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd;
      const edit = sourceToggleTarget(field.value, offset);
      if (!edit) return false;
      this.syncSnapshotSelection();
      this.breakHistoryCoalescing();
      const { selectionStart, selectionEnd, selectionDirection } = field;
      field.setSelectionRange(edit.from, edit.to ?? edit.from + 1);
      if (!document.execCommand('insertText', false, edit.insert)) field.setRangeText(edit.insert);
      field.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
      this.recordHistoryChange({ force: true });
      this.onChange();
      return true;
    }
    if (this.mode === 'hybrid') return this.hybridView.toggleCurrentBlock(target);
    const { state, view } = this.editor;
    const selected = this.blockControls.selectedTopUnits();
    if (selected.length && !target?.closest?.('[data-toggle-block], .callout-title')) {
      const taskUnits = selected.map(({ unit }) => unit).filter(unit => unit.node.type.name === 'taskItem');
      if (taskUnits.length) {
        const range = this.blockControls.selectionRangeFromEntries(selected);
        this.blockControls.closeHistoryBoundary();
        const tr = state.tr;
        for (const taskUnit of taskUnits) {
          tr.setNodeMarkup(taskUnit.position, undefined, { ...taskUnit.node.attrs, checked: !taskUnit.node.attrs.checked });
        }
        this.blockControls.preservingSelection(
          () => view.dispatch(closeHistory(tr)),
          { isBlockAction: true, beforeRange: range, afterRange: range },
        );
        return true;
      }
    }
    if (selected.length > 1) return false;
    const unit = selected[0]?.unit;
    const point = unit ? state.doc.resolve(unit.position + 1) : state.selection.$head;
    const toggleWrap = target?.closest?.('[data-toggle-block]');
    const summary = target?.closest?.('.callout-title');
    if (!unit && !toggleWrap && !summary && isInTable(state)) {
      // The new row is its own undo step, apart from what was typed before it and what is typed into it.
      const separateHistory = () => { this.blockControls.closeHistoryBoundary(); this.breakHistoryCoalescing(); };
      separateHistory();
      insertRowBelow(this.editor);
      separateHistory();
      view.focus();
      return true;
    }
    let callout = summary?.parentElement;
    let toggleNode = toggleWrap || null;
    if (!summary && !toggleNode) {
      let inListItem = false;
      for (let depth = point.depth; depth > 0; depth--) {
        const node = point.node(depth);
        if (!inListItem && node.type.name === 'taskItem') {
          view.dispatch(state.tr.setNodeMarkup(point.before(depth), undefined, { ...node.attrs, checked: !node.attrs.checked }));
          return true;
        }
        if (node.type.name === 'listItem') inListItem = true;
        if (!callout && node.type.name === 'callout' && node.attrs.fold) callout = view.nodeDOM(point.before(depth));
        if (!toggleNode && node.type.name === 'toggleBlock') toggleNode = view.nodeDOM(point.before(depth));
      }
    }
    const button = toggleNode?.querySelector(':scope > .toggle-chevron') || callout?.querySelector(':scope > .callout-title > button:not([hidden])');
    if (!button) return false;
    const range = selected.length ? this.blockControls.selectionRangeFromEntries(selected) : null;
    if (selected.length) this.blockControls.closeHistoryBoundary();
    this.blockControls.preservingSelection(
      () => button.click(),
      range ? { isBlockAction: true, beforeRange: range, afterRange: range } : null,
    );
    if (!selected.length) button.focus();
    return true;
  }

  format(command, value) {
    if (this.readonly) return false;
    if (this.mode === 'hybrid') return this.hybridView.format(command, value);
    if (this.sourceMode()) return this.formatSource(command, value);
    const chain = this.editor.chain().focus();
    const actions = {
      bold: () => chain.toggleBold(), italic: () => chain.toggleItalic(), underline: () => chain.toggleUnderline(), strike: () => chain.toggleStrike(),
      highlight: () => chain.toggleMark('highlight'),
      bullet: () => chain.formatListItem('bulletList', true), numbered: () => chain.formatListItem('orderedList', true), quote: () => chain.toggleBlockquote(),
      task: () => chain.formatListItem('taskList', true),
      table: () => {
        const { rows = 3, cols = 2, withHeaderRow = true } = value && typeof value === 'object' ? value : {};
        return chain.insertTable({ rows, cols, withHeaderRow });
      },
      callout: () => chain.toggleWrap('callout', { type: 'note', title: '', fold: null }),
      toggle: () => chain.setToggleBlock(),
      divider: () => chain.setHorizontalRule(),
      turnInto: () => {
        if (value === 'paragraph') {
          if (this.editor.state.selection.$from.parent.type.name === 'toggleSummary') {
            return chain.command(({ tr }) => {
              tr.setNodeMarkup(tr.selection.$from.before(), undefined, { ...tr.selection.$from.parent.attrs, headingLevel: 0 });
              return true;
            });
          }
          return chain.setParagraph();
        }
        if (value?.startsWith('heading')) return chain.setHeading({ level: Number(value.at(-1)) });
        if (['bulletList', 'orderedList', 'taskList'].includes(value)) return chain.formatListItem(value);
        if (value === 'blockquote') return chain.toggleBlockquote();
        if (value === 'codeBlock') return chain.toggleCodeBlock();
        if (value === 'callout') return chain.toggleWrap('callout', { type: 'note', title: '', fold: null });
        if (value === 'toggle' || value === 'toggleBlock') return chain.setToggleBlock();
        if (value === 'spoilerBlock') return this.editor.isActive('spoilerBlock') ? chain.lift('spoilerBlock') : chain.wrapIn('spoilerBlock');
        if (value === 'centerBlock') return chain.toggleCenter();
        if (value === 'rightBlock') return chain.toggleRight();
        return null;
      },
      addRowBefore: () => chain.addRowBefore(), addRowAfter: () => chain.addRowAfter(), deleteRow: () => chain.deleteRow(),
      addColumnBefore: () => chain.addColumnBefore(), addColumnAfter: () => chain.addColumnAfter(), deleteColumn: () => chain.deleteColumn(),
      toggleHeaderRow: () => chain.toggleHeaderRow(), deleteTable: () => chain.deleteTable(),
      code: () => chain.toggleCodeBlock(), inlineCode: () => chain.toggleCode(), center: () => chain.toggleCenter(), right: () => chain.toggleRight(),
      color: () => chain.setMark('textColor', { color: value }), clearColor: () => chain.unsetMark('textColor'),
      font: () => chain.setMark('fontFamily', { font: value }), clearFont: () => chain.unsetMark('fontFamily'), clear: () => chain.unsetAllMarks(),
      heading: () => {
        if (Number(value)) return chain.setHeading({ level: Number(value) });
        if (this.editor.state.selection.$from.parent.type.name === 'toggleSummary') {
          return chain.command(({ tr }) => {
            tr.setNodeMarkup(tr.selection.$from.before(), undefined, { ...tr.selection.$from.parent.attrs, headingLevel: 0 });
            return true;
          });
        }
        return chain.setParagraph();
      },
      link: () => chain.extendMarkRange('link').setLink({ href: value }), unlink: () => chain.extendMarkRange('link').unsetLink(),
      image: () => chain.setImage(typeof value === 'object' ? value : { src: value }),
      spoiler: () => {
        const selection = this.editor.state.selection;
        if (this.editor.isActive('spoilerBlock')) return chain.lift('spoilerBlock');
        return !selection.empty && selection.$from.sameParent(selection.$to) ? chain.toggleMark('spoiler') : chain.wrapIn('spoilerBlock');
      },
    };
    return actions[command]?.().run();
  }
  pastePlainText(rawText) {
    if (this.readonly || typeof rawText !== 'string' || !rawText) return false;
    if (this.sourceMode()) {
      const field = this.sourceElement;
      const useCrLf = field.value.includes('\r\n') || this.visualEol === '\r\n';
      let plain = stripMarkdownFormatting(rawText);
      if (useCrLf) plain = plain.replace(/\r?\n/g, '\r\n');
      field.focus();
      this.syncSnapshotSelection();
      this.breakHistoryCoalescing();
      const start = field.selectionStart;
      const end = field.selectionEnd;
      const expected = field.value.slice(0, start) + plain + field.value.slice(end);
      let applied = false;
      try { applied = document.execCommand('insertText', false, plain); } catch { applied = false; }
      if (!applied || field.value !== expected) field.setRangeText(plain, start, end, 'end');
      else field.setSelectionRange(start + plain.length, start + plain.length);
      this.recordHistoryChange({ force: true });
      this.onChange();
      this.onSelectionChange();
      return true;
    }
    if (this.mode === 'hybrid' && this.hybridView) {
      return this.hybridView.pastePlainText(rawText, stripMarkdownFormatting);
    }
    if (this.mode !== 'visual' || !this.editor) return false;
    if (this.blockControls?.selectedIndices.size) {
      const plain = stripMarkdownFormatting(rawText);
      const schema = this.editor.schema;
      const paragraph = schema.nodes.paragraph;
      const fragment = Fragment.from(plain.split(/\r?\n/).map(line => paragraph.create(null, line ? schema.text(line) : null)));
      this.blockControls.deleteUnits(this.blockControls.selectedTopUnits(), fragment);
      this.editor.commands.focus();
      return true;
    }
    const { state, view } = this.editor;
    const { selection, schema } = state;
    let inCodeBlock = selection.$from.parent.type.name === 'codeBlock' || selection.$to.parent.type.name === 'codeBlock';
    if (!inCodeBlock) {
      state.doc.nodesBetween(selection.from, selection.to, node => {
        if (node.type.name === 'codeBlock') inCodeBlock = true;
      });
    }
    const text = inCodeBlock
      ? rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n')
      : stripMarkdownFormatting(rawText);
    if (!text) return false;
    let tr = state.tr;
    if (inCodeBlock || !text.includes('\n')) {
      tr = tr.replaceSelectionWith(schema.text(text), false).setStoredMarks([]);
    } else {
      const paragraph = schema.nodes.paragraph;
      const fragment = Fragment.from(text.split('\n').map(line => paragraph.create(null, line ? schema.text(line) : null)));
      tr = tr.replaceSelection(new Slice(fragment, 1, 1)).setStoredMarks([]);
    }
    view.dispatch(tr.scrollIntoView());
    this.editor.commands.focus();
    return true;
  }
  setLigaturesMode(mode) {
    this.ligaturesMode = normalizeLigaturesMode(mode);
    this.sourceLigatureUndo = null;
    if (this.mode === 'visual' && this.editor && !this.editor.isDestroyed) {
      this.editor.view.dispatch(this.editor.state.tr.setMeta(ligaturesPluginKey, { mode: this.ligaturesMode }));
    }
    this.hybridView?.setLigaturesMode?.(this.ligaturesMode);
  }

  setLineNumbers(enabled) {
    const next = Boolean(enabled);
    if (this.lineNumbersEnabled === next) return;
    this.lineNumbersEnabled = next;
    if (!next) {
      this.clearSourceLineNumbers();
      this.clearVisualLineNumbers();
      this.hybridView?.setLineNumbers?.(false);
      return;
    }
    if (this.sourceMode()) this.syncSourceLineNumbers({ immediate: true });
    else if (this.mode === 'visual') this.syncVisualLineNumbers({ immediate: true });
    else if (this.mode === 'hybrid') this.hybridView?.setLineNumbers?.(true);
  }

  refreshLineNumbers() {
    if (!this.lineNumbersEnabled) return;
    if (this.sourceMode()) this.syncSourceLineNumbers({ immediate: true });
    else if (this.mode === 'visual') this.positionVisualLineNumbers();
  }

  refreshSourceLineNumbers() {
    if (!this.lineNumbersEnabled || !this.sourceMode()) return;
    this.syncSourceLineNumbers({ immediate: true });
  }

  clearSourceLineNumbers() {
    clearTimeout(this.sourceLineTimer);
    this.sourceLineTimer = null;
    this.sourceLineCache = [];
    if (this.sourceLineGutter) {
      this.sourceLineGutter.replaceChildren();
      this.sourceLineGutter.style.width = '';
    }
  }

  scheduleSourceLineNumbers() {
    if (!this.lineNumbersEnabled || !this.sourceMode()) return;
    if (this.sourceElement.value.length >= 60_000) {
      clearTimeout(this.sourceLineTimer);
      this.sourceLineTimer = setTimeout(() => {
        this.sourceLineTimer = null;
        this.syncSourceLineNumbers({ immediate: true });
      }, 80);
      return;
    }
    this.syncSourceLineNumbers({ immediate: true });
  }

  syncSourceLineScroll() {
    if (!this.lineNumbersEnabled || !this.sourceMode() || !this.sourceLineGutter) return;
    this.sourceLineGutter.scrollTop = this.sourceElement.scrollTop;
    this.sourceLineGutter.scrollLeft = this.sourceElement.scrollLeft;
  }

  syncSourceLineLayout() {
    if (!this.lineNumbersEnabled || !this.sourceMode() || !this.sourceLineGutter) return;
    this.sourceLineGutter.style.width = `${this.sourceElement.clientWidth}px`;
    this.syncSourceLineScroll();
  }

  buildSourceLineRow(lineText, lineNumber) {
    const row = document.createElement('div');
    row.className = 'source-ln-row';
    row.dataset.line = String(lineNumber);
    const num = document.createElement('span');
    num.className = 'source-ln-num';
    num.textContent = String(lineNumber);
    row.append(document.createTextNode(lineText || '\u200B'), num);
    return row;
  }

  syncSourceLineNumbers({ immediate = false } = {}) {
    if (!this.lineNumbersEnabled || !this.sourceMode() || !this.sourceLineGutter) return;
    if (!immediate && this.sourceElement.value.length >= 60_000) {
      this.scheduleSourceLineNumbers();
      return;
    }
    clearTimeout(this.sourceLineTimer);
    this.sourceLineTimer = null;
    const lines = this.sourceElement.value.replace(/\r\n/g, '\n').split('\n');
    if (this.editorPrimary) {
      this.editorPrimary.style.setProperty('--ln-digits', String(gutterDigits(lines.length)));
    }
    const prev = this.sourceLineCache;
    const gutter = this.sourceLineGutter;
    let start = 0;
    const minLen = Math.min(prev.length, lines.length);
    while (start < minLen && prev[start] === lines[start]) start++;
    let suffix = 0;
    while (suffix < (minLen - start) && prev[prev.length - 1 - suffix] === lines[lines.length - 1 - suffix]) {
      suffix++;
    }
    if (prev.length === lines.length && gutter.children.length === lines.length) {
      const end = lines.length - suffix;
      for (let i = start; i < end; i++) {
        const row = gutter.children[i];
        if (row?.firstChild) row.firstChild.nodeValue = lines[i] || '\u200B';
      }
    } else if (gutter.children.length !== prev.length) {
      const fragment = document.createDocumentFragment();
      for (let i = 0; i < lines.length; i++) {
        fragment.append(this.buildSourceLineRow(lines[i], i + 1));
      }
      gutter.replaceChildren(fragment);
    } else {
      const prevEnd = prev.length - suffix;
      const nextEnd = lines.length - suffix;
      const anchor = gutter.children[prevEnd] || null;
      for (let i = prevEnd - 1; i >= start; i--) gutter.children[i]?.remove();
      const fragment = document.createDocumentFragment();
      for (let i = start; i < nextEnd; i++) {
        fragment.append(this.buildSourceLineRow(lines[i], i + 1));
      }
      gutter.insertBefore(fragment, anchor);
      if (prev.length !== lines.length) {
        for (let i = nextEnd; i < lines.length; i++) {
          const row = gutter.children[i];
          if (!row) break;
          row.dataset.line = String(i + 1);
          if (row.lastChild) row.lastChild.textContent = String(i + 1);
        }
      }
    }
    this.sourceLineCache = lines;
    this.syncSourceLineLayout();
  }

  clearVisualLineNumbers() {
    clearTimeout(this.visualLineTimer);
    this.visualLineTimer = null;
    this.visualLineResizeObserver?.disconnect();
    this.visualLineResizeObserver = null;
    this.visualLineGutter?.remove();
    this.visualLineGutter = null;
    this.visualLineNumbersCache = null;
  }

  syncVisualLineNumbers({ immediate = false } = {}) {
    if (!this.lineNumbersEnabled || this.mode !== 'visual' || !this.editor || this.editor.isDestroyed) {
      this.clearVisualLineNumbers();
      return;
    }
    if (!immediate) {
      clearTimeout(this.visualLineTimer);
      this.visualLineTimer = setTimeout(() => {
        this.visualLineTimer = null;
        this.syncVisualLineNumbers({ immediate: true });
      }, this.isLargeDocument() ? 250 : 80);
      return;
    }
    clearTimeout(this.visualLineTimer);
    this.visualLineTimer = null;
    const prefixLines = countPrefixLines(this.documentSource?.prefix || '');
    const starts = computeVisualBlockStartLines(this.visualBody(), prefixLines);
    this.visualLineNumbersCache = starts;
    if (this.editorPrimary) {
      this.editorPrimary.style.setProperty('--ln-digits', String(gutterDigits(starts.at(-1) || prefixLines + 1)));
    }
    if (!this.visualLineGutter || !this.visualLineGutter.isConnected) {
      this.visualLineGutter = document.createElement('div');
      this.visualLineGutter.className = 'visual-line-gutter';
      this.visualLineGutter.setAttribute('aria-hidden', 'true');
      this.visualElement.append(this.visualLineGutter);
    }
    if (typeof ResizeObserver === 'function' && !this.visualLineResizeObserver) {
      this.visualLineResizeObserver = new ResizeObserver(() => this.positionVisualLineNumbers());
      this.visualLineResizeObserver.observe(this.editor.view.dom);
      this.visualLineResizeObserver.observe(this.visualElement);
    }
    const count = Math.min(this.editor.state.doc.childCount, starts.length);
    const gutter = this.visualLineGutter;
    while (gutter.children.length > count) gutter.lastChild.remove();
    for (let i = 0; i < count; i++) {
      const label = String(starts[i]);
      let item = gutter.children[i];
      if (!item) {
        item = document.createElement('span');
        item.className = 'visual-line-num';
        gutter.append(item);
      }
      if (item.dataset.line !== label) item.dataset.line = label;
      if (item.textContent !== label) item.textContent = label;
    }
    this.positionVisualLineNumbers();
  }

  positionVisualLineNumbers() {
    if (!this.lineNumbersEnabled || this.mode !== 'visual' || !this.editor || this.editor.isDestroyed || !this.visualLineGutter) return;
    const hostRect = this.visualElement.getBoundingClientRect();
    const tiptapDom = this.editor.view.dom;
    const tiptapRect = tiptapDom.getBoundingClientRect();
    const tiptapPadLeft = parseFloat(getComputedStyle(tiptapDom).paddingLeft) || 72;
    const gutterWidth = this.visualLineGutter.offsetWidth || 36;
    const left = Math.max(4, Math.round((tiptapRect.left - hostRect.left) + this.visualElement.scrollLeft + tiptapPadLeft - 74 - gutterWidth));
    this.visualLineGutter.style.left = `${left}px`;
    const { doc } = this.editor.state;
    const count = Math.min(doc.childCount, this.visualLineGutter.children.length);
    let pos = 0;
    for (let i = 0; i < count; i++) {
      const node = doc.child(i);
      const dom = this.editor.view.nodeDOM(pos);
      const item = this.visualLineGutter.children[i];
      if (dom instanceof Element && item) {
        const rect = dom.getBoundingClientRect();
        const center = firstLineCenter(dom) ?? (rect.top + Math.min(rect.height, 25.5) / 2);
        const top = Math.round(center - hostRect.top + this.visualElement.scrollTop - 10);
        item.style.top = `${top}px`;
      }
      pos += node.nodeSize;
    }
  }

  replaceSourceSpan(from, to, text) {
    const field = this.sourceElement;
    const expected = field.value.slice(0, from) + text + field.value.slice(to);
    this.applyingSourceLigature = true;
    try {
      field.setSelectionRange(from, to);
      let applied = false;
      try { applied = document.execCommand('insertText', false, text); } catch { applied = false; }
      if (!applied || field.value !== expected) field.setRangeText(text, from, to, 'end');
      else field.setSelectionRange(from + text.length, from + text.length);
    } finally {
      this.applyingSourceLigature = false;
    }
  }

  applySourceInputLigature(event) {
    if (!this.sourceMode() || this.readonly || this.ligaturesMode !== 'replace') return false;
    if (event?.inputType !== 'insertText' || event?.data?.length !== 1) return false;
    const field = this.sourceElement;
    if (field.selectionStart !== field.selectionEnd) return false;
    const pos = field.selectionStart;
    if (pos < 2) return false;
    const value = field.value;
    const lineStart = value.lastIndexOf('\n', pos - 1) + 1;
    const rule = matchLigatureAtEnd(value.slice(lineStart, pos));
    if (!rule) return false;
    if (isMarkdownLigatureExcludedAt(value, pos - 1)) return false;
    const from = pos - rule.match.length;
    if (from < lineStart) return false;
    this.replaceSourceSpan(from, pos, rule.out);
    this.sourceLigatureUndo = { from, out: rule.out, orig: rule.orig };
    return true;
  }

  revertSourceLigature() {
    const undo = this.sourceLigatureUndo;
    if (!undo || this.readonly || this.ligaturesMode !== 'replace') return false;
    const field = this.sourceElement;
    if (field.selectionStart !== field.selectionEnd) return false;
    const end = field.selectionStart;
    if (end !== undo.from + undo.out.length) return false;
    if (field.value.slice(undo.from, end) !== undo.out) return false;
    this.sourceLigatureUndo = null;
    this.replaceSourceSpan(undo.from, end, undo.orig);
    return true;
  }

  syncSourceBackdropScroll() {
    if (!this.sourceBackdrop || !this.sourceSearchState.matches.length) return;
    this.sourceBackdrop.scrollTop = this.sourceElement.scrollTop;
    this.sourceBackdrop.scrollLeft = this.sourceElement.scrollLeft;
  }

  syncSourceBackdropLayout() {
    if (!this.sourceBackdrop || !this.sourceSearchState.matches.length) return;
    this.sourceBackdrop.style.width = `${this.sourceElement.clientWidth}px`;
    this.syncSourceBackdropScroll();
  }

  clearSourceSearchHighlights() {
    this.sourceSearchState = { matches: [], activeIndex: -1 };
    this.sourceElement.classList.remove('source-search-active');
    if (this.sourceBackdrop) {
      this.sourceBackdrop.replaceChildren();
      this.sourceBackdrop.style.width = '';
    }
  }

  setSourceSearchHighlights(matches = [], activeIndex = -1, { navigate = false } = {}) {
    if (!this.sourceMode() || !matches?.length) {
      this.clearSourceSearchHighlights();
      return;
    }
    this.sourceSearchState = { matches, activeIndex };
    if (this.sourceBackdrop) {
      const value = this.sourceElement.value;
      let renderMatches = matches;
      let renderActive = activeIndex;
      if (matches.length > 2000) {
        const center = Math.max(0, activeIndex);
        const startIdx = Math.max(0, center - 400);
        const endIdx = Math.min(matches.length, center + 400);
        renderMatches = matches.slice(startIdx, endIdx);
        renderActive = activeIndex >= startIdx && activeIndex < endIdx ? activeIndex - startIdx : -1;
      }
      const segments = buildSearchHighlightSegments(value, renderMatches, renderActive);
      const fragment = document.createDocumentFragment();
      for (const seg of segments) {
        if (seg.type === 'plain') {
          fragment.append(document.createTextNode(seg.text));
          continue;
        }
        const mark = document.createElement('mark');
        mark.className = [
          'search-match',
          seg.active ? 'search-match-active' : '',
          seg.hasGroups ? 'search-match-has-groups' : '',
        ].filter(Boolean).join(' ');
        for (const part of seg.parts) {
          if (!part.group) {
            mark.append(document.createTextNode(part.text));
          } else {
            const span = document.createElement('span');
            span.className = `search-group search-group-${part.group}${seg.active ? ' search-group-active' : ''}`;
            span.textContent = part.text;
            mark.append(span);
          }
        }
        fragment.append(mark);
      }
      if (value.endsWith('\n')) fragment.append(document.createTextNode(' '));
      this.sourceBackdrop.replaceChildren(fragment);
      this.sourceElement.classList.add('source-search-active');
      this.syncSourceBackdropLayout();
      if (navigate && activeIndex >= 0) {
        const activeMark = this.sourceBackdrop.querySelector('.search-match-active');
        if (activeMark) {
          const targetTop = Math.max(0, activeMark.offsetTop - this.sourceElement.clientHeight / 2 + activeMark.offsetHeight / 2);
          this.sourceElement.scrollTop = targetTop;
          this.syncSourceBackdropScroll();
        }
      }
    }
    if (navigate && activeIndex >= 0 && matches[activeIndex]) {
      this.sourceElement.setSelectionRange(matches[activeIndex].from, matches[activeIndex].to);
    }
  }

  formatSource(command, value) {
    const textarea = this.sourceElement;
    this.syncSnapshotSelection();
    const change = formatMarkdownSelection(textarea.value, textarea.selectionStart, textarea.selectionEnd, command, value);
    if (!change) return false;
    textarea.setRangeText(change.insert, change.from, change.to);
    textarea.setSelectionRange(change.start, change.end);
    textarea.focus();
    this.recordHistoryChange({ force: true });
    this.onChange();
    this.onSelectionChange();
    return true;
  }
}
