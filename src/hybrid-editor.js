// ==> Section 1 - Hybrid Markdown Editing And Live Preview <==
import { firstLineCenter } from './first-line.js';
import { EditorState, Compartment, StateEffect, StateField } from '@codemirror/state';
import { EditorView, keymap, drawSelection, Decoration, lineNumbers } from '@codemirror/view';
import { defaultKeymap, selectAll, cursorLineDown, cursorLineUp } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { generateHTML } from '@tiptap/core';
import { layOutPreviewTables } from './table-layout.js';
import { NEW_DIAGRAM_SOURCE, showPreviewDiagrams } from './mermaid.js';
import { showPreviewMath } from './math.js';
import { findFootnote, insertMarkdownFootnote } from './footnotes.js';
import { editorExtensions, parseMarkdown, segmentMarkdown, isHttpUrl, isImageUrl, richClipboardMarkdown } from './markdown.js';
import { installBlockClipboard } from './block-clipboard.js';
import { sourceToggleTarget } from './toggle-block.js';
import { setButtonIcon, setMenuItemLabel, createIcon } from './icons.js';
import { isTurnIntoShortcut, shortcutKey } from './shortcuts.js';
import { linkTitleFromFile, relativeMarkdownHref, formatWikiTarget } from './file-link-index.js';
import { createLinkExcerptController, LINK_HIDE_DELAY_MS } from './link-preview-card.js';
import {
  formatMarkdownSelection,
  inspectMarkdownFormatting,
  convertMarkdownBlock,
  combineBlocksAsCodeBlock,
  isRealContainerBlock,
  insertBlockIntoContainer,
  extractBlockFromContainer,
} from './source-formatting.js';
import { codeFenceFor } from './code-fence.js';
import { findDetailedMatches, splitMatchRanges, searchSliceClasses } from './find-replace.js';
import { getCodeHighlighter, loadCodeHighlighter } from './code-highlight-loader.js';
import { enhancePreviewCodeBlocks, refreshPreviewCodeBlocks } from './code-block-view.js';
import { updateRawCodeFenceInfo } from './code-block-meta.js';
import { replaceMarkdownImageAt, findMarkdownImages, loadImageViaProxy, reloadImageSafely } from './image-loader.js';
import { parseImageWidth } from './image-resize-model.js';
import { createImageResizeHandles } from './image-resize-ui.js';
import { MAX_HISTORY_STEPS } from './tab-history.js';
import { computeBlockStartLines, gutterDigits } from './line-numbers.js';
import { STANDARD_CALLOUT_TYPES } from './callout.js';
import { isFormatFeatureVisible } from './format-capabilities.js';
import { buildInlineCommands } from './inline-commands.js';
import {
  normalizeLigaturesMode,
  LIGATURE_LARGE_DOC_CEILING,
  findLigatureMatchesInPlainText,
  matchLigatureAtEnd,
  isMarkdownLigatureExcludedAt,
} from './ligatures.js';
import {
  createLivePreviewExtension,
  refreshLivePreviewEffect,
  mapRenderedOffsetToRaw,
  toggleMarkdownTaskCheckbox,
  continueMarkdownListOrQuote,
  indentMarkdownListLines,
  isListBlockMarkdown,
  parseMarkdownListItems,
} from './hybrid-live-preview.js';

const hybridBaseKeymap = defaultKeymap.filter(binding => !/^(?:Shift-)?(?:Mod|Ctrl)-(?:[a-z]|\/)$/i.test(binding.key || ''));
const HYBRID_LAZY_THRESHOLD = 60;
const HYBRID_LAZY_WINDOW = 25;

const setHybridSearchEffect = StateEffect.define();

const hybridSearchField = StateField.define({
  create: () => Decoration.none,
  update(decorations, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(setHybridSearchEffect)) return effect.value;
    }
    if (transaction.docChanged) return decorations.map(transaction.changes);
    return decorations;
  },
  provide: field => EditorView.decorations.from(field),
});

function clearPreviewSearchMarks(preview) {
  if (!preview) return;
  const marks = [...preview.querySelectorAll('mark.search-match, span.search-group')];
  if (!marks.length) return;
  for (const mark of marks.reverse()) {
    const parent = mark.parentNode;
    if (!parent) continue;
    while (mark.firstChild) parent.insertBefore(mark.firstChild, mark);
    mark.remove();
    parent.normalize();
  }
}

function collectPreviewTextNodes(preview) {
  const nodes = [];
  let text = '';
  const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue) return NodeFilter.FILTER_REJECT;
      if (parent.closest('.hybrid-image-retry')) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let current;
  while ((current = walker.nextNode())) {
    const start = text.length;
    text += current.nodeValue;
    nodes.push({ node: current, start, end: text.length });
  }
  return { text, nodes };
}

function buildMatchSpanParts(match) {
  const groups = (match.groupRanges || [])
    .map(gr => ({ group: gr.group, from: Math.max(match.from, gr.from), to: Math.min(match.to, gr.to) }))
    .filter(gr => gr.to > gr.from);
  if (!groups.length) return [{ from: match.from, to: match.to, group: 0 }];
  const cuts = new Set([match.from, match.to]);
  for (const gr of groups) { cuts.add(gr.from); cuts.add(gr.to); }
  const boundaries = [...cuts].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < boundaries.length - 1; i++) {
    const from = boundaries[i];
    const to = boundaries[i + 1];
    if (to <= from) continue;
    let best = null;
    for (const gr of groups) {
      if (gr.from <= from && gr.to >= to && (!best || (gr.to - gr.from) <= (best.to - best.from))) {
        best = gr;
      }
    }
    parts.push({ from, to, group: best ? ((best.group - 1) % 4) + 1 : 0 });
  }
  return parts;
}

function highlightPreviewMatches(preview, previewMatches) {
  if (!preview || !previewMatches.length) return;
  const { nodes } = collectPreviewTextNodes(preview);
  const prepared = previewMatches.map(match => ({ ...match, parts: buildMatchSpanParts(match) }));
  for (const entry of nodes) {
    const intersecting = prepared.filter(match => match.to > entry.start && match.from < entry.end);
    if (!intersecting.length) continue;
    const value = entry.node.nodeValue;
    const fragment = document.createDocumentFragment();
    let cursor = entry.start;
    for (const match of intersecting) {
      const mFrom = Math.max(entry.start, match.from);
      const mTo = Math.min(entry.end, match.to);
      if (mFrom > cursor) fragment.append(document.createTextNode(value.slice(cursor - entry.start, mFrom - entry.start)));
      if (mTo <= mFrom) continue;
      const mark = document.createElement('mark');
      mark.className = [
        'search-match',
        match.active ? 'search-match-active' : '',
        match.groupRanges?.length ? 'search-match-has-groups' : '',
      ].filter(Boolean).join(' ');
      for (const part of match.parts) {
        const pFrom = Math.max(mFrom, part.from);
        const pTo = Math.min(mTo, part.to);
        if (pTo <= pFrom) continue;
        const slice = value.slice(pFrom - entry.start, pTo - entry.start);
        if (part.group > 0) {
          const span = document.createElement('span');
          span.className = `search-group search-group-${part.group}${match.active ? ' search-group-active' : ''}`;
          span.textContent = slice;
          mark.append(span);
        } else {
          mark.append(document.createTextNode(slice));
        }
      }
      fragment.append(mark);
      cursor = mTo;
    }
    if (cursor < entry.end) fragment.append(document.createTextNode(value.slice(cursor - entry.start)));
    entry.node.replaceWith(fragment);
  }
}

function blockEndsWithHeading(block) {
  if (block?.type === 'heading') return true;
  if (block?.type !== 'centerBlock' && block?.type !== 'rightBlock') return false;
  const open = block.raw.match(/^<div\s+style=(['"])\s*text-align:\s*(?:center|right)\s*;?\s*\1\s*>/i);
  const close = block.raw.match(/<\/div\s*>\s*$/i);
  if (!open || !close) return false;
  const inner = block.raw.slice(open[0].length, close.index).trimEnd();
  const lastLine = inner.split(/\r?\n/).at(-1) || '';
  return /^ {0,3}#{1,6}(?:[ \t]|$)/.test(lastLine);
}

export const blockTemplates = {
  paragraph: 'Text',
  heading1: '# Heading',
  heading2: '## Heading',
  heading3: '### Heading',
  bullet: '- Item',
  numbered: '1. Item',
  task: '- [ ] Task',
  quote: '> Quote',
  code: '```\nCode\n```',
  callout: '> [!note] Note\n> Callout text',
  toggle: '<details>\n<summary>Toggle</summary>\n\nDetails\n\n</details>',
  spoiler: '||\n\nHidden text\n\n||',
  center: '<div style="text-align: center">\n\nCentered text\n\n</div>',
  right: '<div style="text-align: right">\n\nRight-aligned text\n\n</div>',
  divider: '---',
  comment: '<!-- Comment -->',
  mermaid: `\`\`\`mermaid\n${NEW_DIAGRAM_SOURCE}\n\`\`\``,
  math: '$$\nE = mc^2\n$$',
  table: '| Column 1 | Column 2 |\n| --- | --- |\n| Text | Text |',
};

function blockTemplateForKey(key, newline) {
  if (key.startsWith('callout:')) {
    const type = key.slice('callout:'.length);
    const meta = STANDARD_CALLOUT_TYPES.find(entry => entry.value === type);
    return `> [!${type}] ${meta?.label || type}${newline}> Callout text`;
  }
  return blockTemplates[key].replaceAll('\n', newline);
}

const hybridBlockItems = [
  { key: 'paragraph', label: 'Paragraph', aliases: ['text', 'p'] },
  { key: 'heading1', label: 'Heading 1', aliases: ['h1', 'title'] },
  { key: 'heading2', label: 'Heading 2', aliases: ['h2', 'subtitle'] },
  { key: 'heading3', label: 'Heading 3', aliases: ['h3'] },
  { key: 'bullet', label: 'Bullet List', aliases: ['ul', 'list'] },
  { key: 'numbered', label: 'Numbered List', aliases: ['ol', 'number', 'ordered'] },
  { key: 'task', label: 'Task List', aliases: ['todo', 'checkbox', 'check'] },
  { key: 'quote', label: 'Quote', aliases: ['blockquote'] },
  { key: 'code', label: 'Code', aliases: ['codeblock', 'fence'] },
  { key: 'callout', label: 'Callout', aliases: [] },
  { key: 'toggle', label: 'Toggle', aliases: ['collapse', 'fold', 'details'] },
  { key: 'spoiler', label: 'Spoiler Block', aliases: ['hidden', 'spoilerblock'] },
  { key: 'center', label: 'Centered Block', aliases: ['align', 'centerblock'] },
  { key: 'right', label: 'Right-Aligned Block', aliases: ['align', 'rightblock', 'alignright'] },
  { key: 'divider', label: 'Divider', aliases: ['hr', 'div', 'line', 'separator'] },
  { key: 'comment', label: 'Comment', aliases: ['html', 'note', 'remark', '<!--'] },
  { key: 'image', label: 'Image', aliases: ['img', 'picture', 'photo'] },
  { key: 'emoji', label: 'Emoji', aliases: ['emoticon', 'smiley', 'symbol'] },
  { key: 'table', label: 'Table', aliases: ['grid'] },
  { key: 'mermaid', label: 'Mermaid Diagram', aliases: ['flowchart', 'chart', 'graph'] },
  { key: 'footnote', label: 'Footnote', aliases: ['note', 'reference', 'citation'] },
  { key: 'math', label: 'Math', aliases: ['latex', 'katex', 'equation', 'formula'] },
  { key: 'properties', label: 'Properties', aliases: ['yaml', 'frontmatter', 'metadata', 'meta', 'tags'] },
];

const turnIntoChoices = [
  ['paragraph', 'Paragraph'],
  ['heading1', 'Heading 1'],
  ['heading2', 'Heading 2'],
  ['heading3', 'Heading 3'],
  ['bulletList', 'Bullet List'],
  ['orderedList', 'Numbered List'],
  ['taskList', 'Task List'],
  ['blockquote', 'Quote'],
  ['codeBlock', 'Code Block'],
  ['callout', 'Callout'],
  ['toggle', 'Toggle'],
  ['spoilerBlock', 'Spoiler Block'],
  ['centerBlock', 'Centered Block'],
  ['rightBlock', 'Right-Aligned Block'],
];

const wrapOptions = [
  { key: 'toggleBlock', label: 'Toggle' },
  { key: 'callout', label: 'Callout' },
  { key: 'spoilerBlock', label: 'Spoiler Block' },
  { key: 'blockquote', label: 'Quote' },
  { key: 'centerBlock', label: 'Centered Block' },
  { key: 'rightBlock', label: 'Right-Aligned Block' },
];

function clickedPlainOffset(root, clientX, clientY) {
  let node = null;
  let offset = 0;
  if (typeof document.caretPositionFromPoint === 'function') {
    const pos = document.caretPositionFromPoint(clientX, clientY);
    if (pos) { node = pos.offsetNode; offset = pos.offset; }
  } else if (typeof document.caretRangeFromPoint === 'function') {
    const caretRange = document.caretRangeFromPoint(clientX, clientY);
    if (caretRange) { node = caretRange.startContainer; offset = caretRange.startOffset; }
  }
  if (!node || !root.contains(node)) return 0;
  try {
    const measure = document.createRange();
    measure.selectNodeContents(root);
    measure.setEnd(node, offset);
    return measure.toString().length;
  } catch {
    return 0;
  }
}

function wrapCombinedMarkdown(combined, targetType, newline) {
  const clean = combined.replace(/\r?\n$/, '');
  const lines = clean.split(/\r?\n/);
  if (targetType === 'toggleBlock') return `<details>${newline}<summary>Toggle</summary>${newline.repeat(2)}${clean}${newline.repeat(2)}</details>`;
  if (targetType === 'callout') return ['> [!note]', ...lines.map(line => (line ? `> ${line}` : '>'))].join(newline);
  if (targetType === 'blockquote') return lines.map(line => (line ? `> ${line}` : '>')).join(newline);
  if (targetType === 'spoilerBlock') return `||${newline.repeat(2)}${clean}${newline.repeat(2)}||`;
  if (targetType === 'centerBlock') return `<div style="text-align: center">${newline.repeat(2)}${clean}${newline.repeat(2)}</div>`;
  if (targetType === 'rightBlock') return `<div style="text-align: right">${newline.repeat(2)}${clean}${newline.repeat(2)}</div>`;
  return clean;
}

export class HybridEditor {
  constructor(host, body, onChange, onSelection, callbacks = {}) {
    this.host = host;
    // The scroll container. It differs from `host` when other content (the Properties panel) sits above the blocks.
    this.scroller = callbacks.scroller || host;
    this.body = body;
    this.newline = body.includes('\r\n') ? '\r\n' : '\n';
    this.onChange = onChange;
    this.onSelection = onSelection;
    this.callbacks = callbacks;
    this.activeIndex = null;
    this.activeDirty = false;
    this.undoStack = [];
    this.redoStack = [];
    this.lastEditTime = 0;
    this.readonly = false;
    this.editable = new Compartment();
    this.activeMenuCleanup = null;
    this.dragState = null;
    this.units = [];
    this.selectedIndices = new Set();
    this.selectionAnchor = null;
    this.selectionCursor = null;
    this.marqueeState = null;
    this.suppressNextClick = false;
    this.bubbleListeners = new Set();

    this.slashMatches = [];
    this.slashHighlight = 0;
    this.slashContext = null;
    this.hoveredLink = null;
    this.hoveredLinkIsWiki = false;
    this.hoveredLinkRect = null;
    this.linkHideTimer = null;
    this.hoveredImageData = null;
    this.imageHideTimer = null;
    this.calloutSubmenu = null;
    this.ligaturesMode = normalizeLigaturesMode(callbacks.getLigaturesMode?.());
    this.lineNumbersEnabled = Boolean(callbacks.lineNumbers);
    this.prefixLines = Math.max(0, Number(callbacks.prefixLines) || 0);
    this.lineNumbersCompartment = new Compartment();
    this.blockStartLines = [];
    this.codeLigatureUndo = null;
    this.applyingCodeLigature = false;
    this.previewObserver = null;
    this.searchState = { matches: [], activeIndex: -1, query: '', caseSensitive: false, regex: false };

    this.indicator = document.createElement('div');
    this.indicator.className = 'block-drop-indicator';
    this.indicator.style.position = 'fixed';
    this.indicator.hidden = true;
    this.ghost = document.createElement('div');
    this.ghost.className = 'block-drag-ghost';
    this.ghost.hidden = true;
    this.marquee = document.createElement('div');
    this.marquee.className = 'block-marquee';
    this.marquee.hidden = true;
    this.multiBar = this.createMultiBar();
    this.slashMenu = document.createElement('div');
    this.slashMenu.className = 'block-dropdown-menu hybrid-slash-menu';
    this.slashMenu.setAttribute('role', 'menu');
    this.slashMenu.setAttribute('aria-label', 'Insert Block');
    this.slashMenu.hidden = true;
    this.slashMenu.onmousedown = event => event.preventDefault();
    this.linkPopover = this.createLinkPopover();
    this.imageOverlay = this.createImageOverlay();

    document.body.append(this.indicator, this.ghost, this.marquee, this.multiBar, this.slashMenu, this.linkPopover, this.imageOverlay);

    this.boundDragEscape = event => {
      if (event.key === 'Escape' && !this.linkPopover.hidden) {
        this.hideLinkPopover();
      }
      if (this.callbacks.linkPicker?.handleKeyDown(event)) return;
      if (this.dragState?.active && event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.cancelDrag();
        return;
      }
      if (this.handleCalloutSubmenuKey(event)) return;
      if (event.key === 'Escape' && !this.slashMenu.hidden) {
        event.preventDefault();
        event.stopPropagation();
        this.closeSlashMenu();
        return;
      }
      if (
        event.key === 'Escape'
        && !this.dragState?.active
        && !document.querySelector('dialog[open]')
        && !this.host.querySelector('.hybrid-action-menu, .hybrid-insert-menu, .hybrid-turn-menu')
        && document.activeElement instanceof Element
        && document.activeElement.closest('.hybrid-block-controls > button.block-handle')
      ) {
        const blockEl = document.activeElement.closest('.hybrid-block');
        const liveIndex = Number(blockEl?.dataset.block);
        if (Number.isInteger(liveIndex) && liveIndex >= 0 && liveIndex < this.blocks.length) {
          event.preventDefault();
          event.stopPropagation();
          if (this.activeIndex !== null && !this.restoreActiveToPreview()) this.render();
          const range = this.blockUnitRange(liveIndex);
          if (range) this.selectBlockUnitRange(range[0], range[1]);
          return;
        }
      }
      if (
        isTurnIntoShortcut(event)
        && !event.defaultPrevented
        && !this.readonly
        && !document.querySelector('dialog[open]')
        && !this.isExternalInputTarget(event.target)
        && (this.host.contains(event.target) || this.selectedIndices.size)
      ) {
        event.preventDefault();
        event.stopPropagation();
        this.openTurnIntoMenu();
        return;
      }
      if (
        this.selectedIndices.size
        && !this.code?.hasFocus
        && !document.querySelector('dialog[open]')
        && !this.isExternalInputTarget(event.target)
        && !this.host.querySelector('.hybrid-action-menu, .hybrid-insert-menu, .hybrid-turn-menu')
      ) {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this.clearMultiSelection();
          return;
        }
        if (event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key) && !this.readonly) {
          event.preventDefault();
          event.stopImmediatePropagation();
          this.moveSelectedByStep(event.key === 'ArrowUp' ? -1 : 1, { skipContainers: event.shiftKey });
          return;
        }
        if (!event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          this.stepBlockSelection(event.key === 'ArrowUp' ? -1 : 1, event.shiftKey);
          return;
        }
        if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'Enter' && !this.readonly && !event.target?.closest?.('.multi-block-bar button')) {
          event.preventDefault();
          event.stopPropagation();
          this.enterSelectedBlock();
          return;
        }
        if (!this.readonly && !event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Delete' || event.key === 'Backspace')) {
          event.preventDefault();
          event.stopPropagation();
          this.deleteSelected();
          return;
        }
        if (!this.readonly && !event.defaultPrevented && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && shortcutKey(event) === 'd') {
          event.preventDefault();
          event.stopImmediatePropagation();
          this.duplicateSelected();
        }
      }
    };
    this.boundScroll = () => { this.positionMultiBar(); this.hideLinkPopover(); this.hideImagePopover(); this.notifyBubble(); };
    this.boundHostPointerDown = event => this.hostPointerDown(event);
    this.boundWindowPointerMove = event => { this.marqueeMove(event); this.previewPointerMove(event); };
    this.boundWindowPointerUp = event => this.marqueeEnd(event);
    this.boundOutsideMenu = event => {
      if (!this.wrapMenu?.hidden && !this.wrapMenu.contains(event.target) && event.target !== this.wrapButton) {
        this.wrapMenu.hidden = true;
      }
      if (!this.slashMenu.hidden && !this.slashMenu.contains(event.target) && !this.host.contains(event.target)) {
        this.closeSlashMenu();
      }
    };
    this.boundMediaError = event => {
      const img = event.target;
      if (img?.tagName !== 'IMG' || !img.closest?.('.hybrid-preview')) return;
      this.handlePreviewBrokenImage(img);
    };
    this.boundMediaLoad = event => {
      const img = event.target;
      if (img?.tagName !== 'IMG' || !img.closest?.('.hybrid-preview')) return;
      delete img.dataset.broken;
      const wrap = img.parentElement;
      if (wrap?.classList.contains('hybrid-broken-wrap')) {
        wrap.replaceWith(img);
      }
      if (this.hoveredImageData?.img === img) this.updateImagePopover();
    };

    this.scroller.addEventListener('scroll', this.boundScroll);
    window.addEventListener('resize', this.boundScroll);
    this.scroller.addEventListener('pointerdown', this.boundHostPointerDown);
    document.addEventListener('pointerdown', this.boundOutsideMenu);
    document.addEventListener('pointermove', this.boundWindowPointerMove);
    document.addEventListener('pointerup', this.boundWindowPointerUp);
    document.addEventListener('pointercancel', this.boundWindowPointerUp);
    document.addEventListener('keydown', this.boundDragEscape, true);
    this.host.addEventListener('error', this.boundMediaError, true);
    this.host.addEventListener('load', this.boundMediaLoad, true);
    this.removeClipboard = installBlockClipboard({
      active: target => this.selectedIndices.size && !this.code?.hasFocus && !this.readonly &&
        !document.querySelector('dialog[open]') && !this.isExternalInputTarget(target),
      markdown: () => this.selectedClipboardText(),
      cut: () => this.deleteSelected(),
      paste: text => this.pasteOverSelection(text),
    });
    this.render();
  }

  createLinkPopover() {
    const popover = document.createElement('div');
    popover.className = 'link-popover hybrid-link-popover';
    popover.setAttribute('role', 'toolbar');
    popover.setAttribute('aria-label', 'Link Actions');
    popover.hidden = true;

    const actionsRow = document.createElement('div');
    actionsRow.className = 'link-popover-actions';

    this.linkUrlLabel = document.createElement('span');
    this.linkUrlLabel.className = 'link-popover-url';
    const makeBtn = (icon, label, action) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      setButtonIcon(btn, icon, label);
      btn.onmousedown = event => event.preventDefault();
      btn.onclick = action;
      return btn;
    };
    const openHoveredLink = () => {
      const href = this.hoveredLink;
      if (!href) return;
      const rect = this.linkOpenBtn.getBoundingClientRect();
      const coords = { x: rect.left, y: rect.bottom + 4 };
      if (this.hoveredLinkIsWiki) this.callbacks.onOpenLocalLink?.(href, { ...coords, isWiki: true });
      else this.callbacks.onOpenUrl?.(href, coords);
    };
    this.linkOpenBtn = makeBtn('open_in_new', 'Open Link', openHoveredLink);
    this.linkRevealBtn = makeBtn('folder_open', 'Reveal In Explorer', () => {
      const href = this.hoveredLink;
      if (href) this.callbacks.onRevealLocalLink?.(href, { isWiki: Boolean(this.hoveredLinkIsWiki) });
    });
    this.linkCopyBtn = makeBtn('content_copy', 'Copy Link URL', () => {
      if (this.hoveredLink) navigator.clipboard?.writeText(this.hoveredLink).catch(() => {});
    });
    actionsRow.append(this.linkUrlLabel, this.linkOpenBtn, this.linkRevealBtn, this.linkCopyBtn);
    popover.append(actionsRow);
    this.linkExcerpt = createLinkExcerptController(popover, {
      loadPreview: (target, options) => this.callbacks.loadLocalLinkPreview?.(target, options),
      onReposition: () => this.positionLinkPopover(),
      onOpenTarget: openHoveredLink,
    });
    popover.addEventListener('pointerenter', () => clearTimeout(this.linkHideTimer));
    popover.addEventListener('pointerleave', () => this.scheduleHideLink());
    return popover;
  }

  positionLinkPopover() {
    const rect = this.hoveredLinkRect;
    if (!rect || this.linkPopover.hidden) return;
    const width = this.linkPopover.offsetWidth || 200;
    const height = this.linkPopover.offsetHeight || 34;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const top = rect.bottom + 6 + height < window.innerHeight - 8 ? rect.bottom + 6 : Math.max(8, rect.top - height - 6);
    this.linkPopover.style.left = `${Math.round(left)}px`;
    this.linkPopover.style.top = `${Math.round(top)}px`;
  }

  createImageOverlay() {
    const pill = document.createElement('div');
    pill.className = 'image-pill hybrid-image-pill';
    pill.setAttribute('role', 'toolbar');
    pill.setAttribute('aria-label', 'Image Actions');
    pill.hidden = true;

    this.imageStatus = document.createElement('span');
    this.imageStatus.className = 'image-pill-status';

    const makeBtn = (icon, label, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      setButtonIcon(button, icon, label);
      button.onmousedown = event => event.preventDefault();
      button.onclick = action;
      return button;
    };

    this.imageRetryBtn = makeBtn('refresh', 'Retry Image', () => {
      const data = this.hoveredImageData;
      if (!data?.img?.isConnected || !data.src) return;
      this.retryPreviewImage(data.img, data.src);
    });
    this.imageRetryBtn.hidden = true;
    this.imageAlignLeftBtn = makeBtn('format_align_left', 'Align Left', () => {
      const data = this.hoveredImageData;
      if (data) this.setImageAlignmentInBlock(data.blockIndex, 'left');
    });
    this.imageAlignCenterBtn = makeBtn('format_align_center', 'Align Center', () => {
      const data = this.hoveredImageData;
      if (data) this.setImageAlignmentInBlock(data.blockIndex, 'center');
    });
    this.imageAlignRightBtn = makeBtn('format_align_right', 'Align Right', () => {
      const data = this.hoveredImageData;
      if (data) this.setImageAlignmentInBlock(data.blockIndex, 'right');
    });
    this.imageZoomBtn = makeBtn('zoom_in', 'Zoom Image', () => {
      const data = this.hoveredImageData;
      if (!data) return;
      const idx = this.hybridImageDocumentIndex(data.blockIndex, data.imageOrdinal);
      if (idx >= 0) this.callbacks.onOpenImageLightbox?.(idx);
    });
    this.imageResetSizeBtn = makeBtn('restart_alt', 'Reset Image Size', () => {
      const data = this.hoveredImageData;
      if (!data || this.readonly) return;
      this.updateImageInBlock(data.blockIndex, data.imageOrdinal, { src: data.src, alt: data.alt, width: null });
    });
    this.imageResetSizeBtn.hidden = true;
    this.imageEditBtn = makeBtn('edit', 'Edit Image', () => {
      const data = this.hoveredImageData;
      if (!data) return;
      this.hideImagePopover();
      this.callbacks.onEditImage?.({
        mode: 'hybrid',
        blockIndex: data.blockIndex,
        imageOrdinal: data.imageOrdinal,
        src: data.src,
        alt: data.alt,
      });
    });
    this.imageCopyBtn = makeBtn('content_copy', 'Copy Image URL', () => {
      const src = this.hoveredImageData?.src;
      if (src) navigator.clipboard?.writeText(src).catch(() => {});
    });
    this.imageDeleteBtn = makeBtn('delete', 'Delete Image', () => {
      const data = this.hoveredImageData;
      if (!data || this.readonly) return;
      this.hideImagePopover();
      this.updateImageInBlock(data.blockIndex, data.imageOrdinal, null);
    });

    const alignDivider = document.createElement('span');
    alignDivider.className = 'image-pill-divider';
    pill.append(
      this.imageStatus,
      this.imageRetryBtn,
      alignDivider,
      this.imageAlignLeftBtn,
      this.imageAlignCenterBtn,
      this.imageAlignRightBtn,
      this.imageZoomBtn,
      this.imageResetSizeBtn,
      this.imageEditBtn,
      this.imageCopyBtn,
      this.imageDeleteBtn,
    );
    pill.addEventListener('pointerenter', () => clearTimeout(this.imageHideTimer));
    pill.addEventListener('pointerleave', () => this.scheduleHideImage());
    this.imageResize = createImageResizeHandles({
      onHoverEnter: () => clearTimeout(this.imageHideTimer),
      onHoverLeave: () => this.scheduleHideImage(),
      getTarget: () => {
        const data = this.hoveredImageData;
        if (!data?.img?.isConnected || this.readonly) return null;
        const preview = data.img.closest('.hybrid-preview');
        const colWidth = preview ? Math.max(120, preview.clientWidth - 24) : this.scroller.clientWidth;
        return {
          img: data.img,
          editable: !this.readonly,
          columnWidth: colWidth,
          centered: this.blockAlignment(data.blockIndex) === 'center',
          meta: data,
        };
      },
      onCommit: (data, width) => {
        if (!data || this.readonly) return;
        this.updateImageInBlock(data.blockIndex, data.imageOrdinal, { src: data.src, alt: data.alt, width });
      },
    });
    return pill;
  }

  hybridImageDocumentIndex(blockIndex, imageOrdinal) {
    let offset = 0;
    for (let i = 0; i < blockIndex && i < this.blocks.length; i++) {
      offset += findMarkdownImages(this.blocks[i].raw).length;
    }
    return offset + imageOrdinal;
  }

  blockAlignment(blockIndex) {
    const raw = String(this.blocks[blockIndex]?.raw || '').trim();
    if (/^<div\s+style=(['"])\s*text-align:\s*center\s*;?\s*\1\s*>[\s\S]*<\/div>$/i.test(raw)) return 'center';
    if (/^<div\s+style=(['"])\s*text-align:\s*right\s*;?\s*\1\s*>[\s\S]*<\/div>$/i.test(raw)) return 'right';
    return 'left';
  }

  setImageAlignmentInBlock(blockIndex, align) {
    if (this.readonly || blockIndex < 0 || blockIndex >= this.blocks.length) return false;
    const block = this.blocks[blockIndex];
    const ending = block.raw.match(/\r?\n$/)?.[0] || '';
    const rawBody = ending ? block.raw.slice(0, -ending.length) : block.raw;
    const match = rawBody.trim().match(/^<div\s+style=(['"])\s*text-align:\s*(?:center|right)\s*;?\s*\1\s*>([\s\S]*)<\/div>$/i);
    const inner = (match ? match[2] : rawBody).trim();
    let nextBody = inner;
    if (align === 'center') nextBody = `<div style="text-align: center">\n\n${inner}\n\n</div>`;
    else if (align === 'right') nextBody = `<div style="text-align: right">\n\n${inner}\n\n</div>`;
    const nextRaw = `${nextBody}${ending}`;
    if (nextRaw === block.raw) return false;
    this.remember(true);
    const delta = nextRaw.length - block.raw.length;
    this.body = this.body.slice(0, block.start) + nextRaw + this.body.slice(block.end);
    block.raw = nextRaw;
    block.end += delta;
    for (let next = blockIndex + 1; next < this.blocks.length; next++) {
      this.blocks[next].start += delta;
      this.blocks[next].end += delta;
    }
    const preview = this.host.children[blockIndex]?.querySelector('.hybrid-preview');
    if (preview) this.renderPreviewContent(preview, block, blockIndex);
    else this.render(null, false, null, { preserveScroll: true });
    this.buildUnits();
    this.onChange();
    return true;
  }

  handlePreviewBrokenImage(img) {
    if (!img?.isConnected) return;
    const rawSrc = img.dataset.originalSrc || img.getAttribute('src') || '';
    if (rawSrc && !img.dataset.originalSrc && !/^blob:|^data:/i.test(rawSrc)) {
      img.dataset.originalSrc = rawSrc;
    }
    img.dataset.broken = 'true';
    if (!img.parentElement?.classList.contains('hybrid-broken-wrap')) {
      const wrap = document.createElement('span');
      wrap.className = 'hybrid-broken-wrap';
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'hybrid-image-retry';
      retry.setAttribute('aria-label', 'Retry Image');
      retry.textContent = 'Retry';
      img.replaceWith(wrap);
      wrap.append(img, retry);
    }
    if (this.hoveredImageData?.img === img) this.updateImagePopover();
    if (
      /^https?:\/\//i.test(rawSrc)
      && img.dataset.proxyAttempted !== rawSrc
      && typeof this.callbacks.fetchRemoteImage === 'function'
    ) {
      img.dataset.proxyAttempted = rawSrc;
      void loadImageViaProxy(img, rawSrc, this.callbacks.fetchRemoteImage).then(ok => {
        if (!ok) return;
        const wrap = img.parentElement;
        if (wrap?.classList.contains('hybrid-broken-wrap')) wrap.replaceWith(img);
        if (this.hoveredImageData?.img === img) this.updateImagePopover();
      });
    }
  }

  retryPreviewImage(img, explicitSrc = '') {
    const rawSrc = explicitSrc || img.dataset.originalSrc || img.getAttribute('src') || '';
    if (!rawSrc) return;
    if (!img.dataset.originalSrc && !/^blob:|^data:/i.test(rawSrc)) img.dataset.originalSrc = rawSrc;
    const wrap = img.parentElement;
    if (wrap?.classList.contains('hybrid-broken-wrap')) wrap.replaceWith(img);
    void reloadImageSafely(img, rawSrc, {
      fetchRemoteImage: this.callbacks.fetchRemoteImage,
      onDone: () => {
        if (this.hoveredImageData?.img === img) this.updateImagePopover();
      },
    });
    if (this.hoveredImageData?.img === img) this.updateImagePopover();
  }

  previewImageData(img) {
    const shell = img?.closest?.('.hybrid-block');
    const preview = img?.closest?.('.hybrid-preview');
    const blockIndex = Number(shell?.dataset.block);
    if (!preview || !Number.isInteger(blockIndex) || blockIndex < 0) return null;
    const imgs = [...preview.querySelectorAll('img:not(.ProseMirror-separator)')];
    const imageOrdinal = imgs.indexOf(img);
    if (imageOrdinal < 0) return null;
    const rawSrc = img.dataset.originalSrc || img.getAttribute('src') || '';
    const alt = img.getAttribute('alt') || '';
    return { img, blockIndex, imageOrdinal, src: rawSrc, alt };
  }

  updateImagePopover() {
    const data = this.hoveredImageData;
    const img = data?.img;
    if (!data || !img?.isConnected) { this.hideImagePopover(); return; }
    const rect = img.getBoundingClientRect();
    const hostRect = this.scroller.getBoundingClientRect();
    if (hostRect.height < 24 || hostRect.width < 100 || rect.bottom < hostRect.top || rect.top > hostRect.bottom) {
      this.hideImagePopover();
      return;
    }
    const broken = img.dataset.broken === 'true' || (img.complete && img.naturalWidth === 0 && Boolean(data.src));
    this.imageStatus.textContent = broken ? 'Broken Image' : (data.alt || 'No Alt Text');
    this.imageStatus.classList.toggle('broken', broken);
    this.imageRetryBtn.hidden = !broken;
    const currentAlign = this.blockAlignment(data.blockIndex);
    const format = this.callbacks.getFormatFilter?.() ?? null;
    this.imageAlignCenterBtn.hidden = !isFormatFeatureVisible(format, 'center');
    this.imageAlignRightBtn.hidden = !isFormatFeatureVisible(format, 'right');
    this.imageAlignLeftBtn.setAttribute('aria-pressed', String(currentAlign === 'left'));
    this.imageAlignCenterBtn.setAttribute('aria-pressed', String(currentAlign === 'center'));
    this.imageAlignRightBtn.setAttribute('aria-pressed', String(currentAlign === 'right'));
    this.imageAlignLeftBtn.disabled = this.readonly;
    this.imageAlignCenterBtn.disabled = this.readonly;
    this.imageAlignRightBtn.disabled = this.readonly;
    this.imageResetSizeBtn.hidden = !parseImageWidth(img.getAttribute('width'));
    this.imageResetSizeBtn.disabled = this.readonly;
    this.imageEditBtn.disabled = this.readonly;
    this.imageDeleteBtn.disabled = this.readonly;
    this.imageOverlay.hidden = false;
    const width = this.imageOverlay.offsetWidth || 200;
    const height = this.imageOverlay.offsetHeight || 34;
    const maxRight = Math.min(window.innerWidth - 8, hostRect.right - 6);
    const left = Math.max(hostRect.left + 6, Math.min(rect.left, maxRight - width));
    const aboveTop = rect.top - height - 6;
    const belowTop = rect.bottom + 6;
    const top = aboveTop >= hostRect.top + 4 ? aboveTop : Math.min(hostRect.bottom - height - 6, belowTop);
    this.imageOverlay.style.left = `${Math.round(left)}px`;
    this.imageOverlay.style.top = `${Math.round(top)}px`;
    this.imageResize?.show(rect, !this.readonly && !broken);
  }

  scheduleHideImage() {
    if (this.imageResize?.isDragging()) return;
    clearTimeout(this.imageHideTimer);
    this.imageHideTimer = setTimeout(() => {
      if (!this.imageOverlay.matches(':hover') && !this.imageResize?.isDragging()) this.hideImagePopover();
    }, 150);
  }

  refreshCodeBlockPrefs() {
    refreshPreviewCodeBlocks(this.host);
  }

  updateCodeFenceInBlock(blockIndex, patch) {
    if (this.readonly || blockIndex < 0 || blockIndex >= this.blocks.length) return false;
    const block = this.blocks[blockIndex];
    const nextRaw = updateRawCodeFenceInfo(block.raw, patch);
    if (!nextRaw || nextRaw === block.raw) return false;
    this.remember(true);
    const delta = nextRaw.length - block.raw.length;
    this.body = this.body.slice(0, block.start) + nextRaw + this.body.slice(block.end);
    block.raw = nextRaw;
    block.end += delta;
    for (let next = blockIndex + 1; next < this.blocks.length; next++) {
      this.blocks[next].start += delta;
      this.blocks[next].end += delta;
    }
    const preview = this.host.children[blockIndex]?.querySelector('.hybrid-preview');
    if (preview) this.renderPreviewContent(preview, block, blockIndex);
    else this.render(null, false, null, { preserveScroll: true });
    this.buildUnits();
    this.onChange();
    return true;
  }

  hideImagePopover() {
    if (this.imageResize?.isDragging()) return;
    clearTimeout(this.imageHideTimer);
    this.hoveredImageData = null;
    this.imageOverlay.hidden = true;
    this.imageResize?.hide();
  }

  updateImageInBlock(blockIndex, imageOrdinal, replacement) {
    if (this.readonly || blockIndex < 0 || blockIndex >= this.blocks.length) return false;
    const block = this.blocks[blockIndex];
    const nextRaw = replaceMarkdownImageAt(block.raw, imageOrdinal, replacement);
    if (nextRaw === null) return false;
    this.remember(true);
    const delta = nextRaw.length - block.raw.length;
    this.body = this.body.slice(0, block.start) + nextRaw + this.body.slice(block.end);
    if (!nextRaw.trim()) {
      this.render(null, false, null, { preserveScroll: true });
      this.onChange();
      return true;
    }
    block.raw = nextRaw;
    block.end += delta;
    for (let next = blockIndex + 1; next < this.blocks.length; next++) {
      this.blocks[next].start += delta;
      this.blocks[next].end += delta;
    }
    const preview = this.host.children[blockIndex]?.querySelector('.hybrid-preview');
    if (preview) this.renderPreviewContent(preview, block, blockIndex);
    else this.render(null, false, null, { preserveScroll: true });
    this.buildUnits();
    this.onChange();
    return true;
  }

  previewPointerMove(event) {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (this.imageOverlay.contains(target) || this.imageResize?.contains(target)) {
      clearTimeout(this.imageHideTimer);
    } else {
      const rawImg = this.host.contains(target) ? target.closest('.hybrid-preview img') : null;
      const img = rawImg && !rawImg.classList.contains('ProseMirror-separator') ? rawImg : null;
      if (img) {
        clearTimeout(this.imageHideTimer);
        if (this.hoveredImageData?.img !== img) {
          this.hoveredImageData = this.previewImageData(img);
          this.updateImagePopover();
        }
      } else if (this.hoveredImageData) {
        this.scheduleHideImage();
      }
    }
    if (this.linkPopover.contains(target)) { clearTimeout(this.linkHideTimer); return; }
    const link = this.host.contains(target) ? target.closest('.hybrid-preview a, .hybrid-preview span.wiki-link[data-wiki-target], .hybrid-live-link') : null;
    const isWiki = Boolean(link?.matches?.('span.wiki-link[data-wiki-target]'));
    const href = isWiki ? link?.getAttribute('data-wiki-target') : (link?.getAttribute('data-href') || link?.getAttribute('href'));
    if (link && href) {
      clearTimeout(this.linkHideTimer);
      this.hoveredLink = href;
      this.hoveredLinkIsWiki = isWiki;
      this.hoveredLinkRect = link.getBoundingClientRect();
      const localTarget = isWiki || !/^(?:https?:\/\/|mailto:|#)/i.test(href);
      const folderTarget = localTarget && href.split(/[?#]/)[0].endsWith('/');
      setButtonIcon(this.linkOpenBtn, folderTarget ? 'folder' : 'open_in_new', folderTarget ? 'Open Folder' : 'Open Link');
      this.linkRevealBtn.hidden = !localTarget;
      const displayLabel = isWiki ? `[[${href}]]` : href;
      this.linkUrlLabel.textContent = displayLabel.length > 36 ? displayLabel.slice(0, 33) + '…' : displayLabel;
      this.linkUrlLabel.title = href;
      this.linkPopover.hidden = false;
      this.positionLinkPopover();
      this.linkExcerpt?.schedule(href, { isWiki });
    } else if (!this.linkPopover.hidden) {
      this.scheduleHideLink();
    }
  }

  scheduleHideLink() {
    clearTimeout(this.linkHideTimer);
    this.linkHideTimer = setTimeout(() => {
      if (!this.linkPopover.matches(':hover')) this.hideLinkPopover();
    }, LINK_HIDE_DELAY_MS);
  }

  hideLinkPopover() {
    clearTimeout(this.linkHideTimer);
    this.hoveredLink = null;
    this.hoveredLinkIsWiki = false;
    this.hoveredLinkRect = null;
    this.linkExcerpt?.clear();
    this.linkPopover.hidden = true;
  }

  syncFormatFilter() {
    const format = this.callbacks.getFormatFilter?.() ?? null;
    if (this.wrapMenu) {
      for (const item of this.wrapMenu.children) {
        if (item.dataset?.feature) item.hidden = !isFormatFeatureVisible(format, item.dataset.feature);
      }
    }
  }

  createMultiBar() {
    const bar = document.createElement('div');
    bar.className = 'multi-block-bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Selected Blocks Actions');
    bar.hidden = true;
    bar.onmousedown = event => event.preventDefault();
    this.multiCount = document.createElement('span');
    this.multiCount.className = 'multi-block-count';
    const makeBtn = (icon, label, action) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      setButtonIcon(btn, icon, label);
      btn.onclick = action;
      return btn;
    };

    const wrapWrap = document.createElement('div');
    wrapWrap.className = 'multi-wrap-dropdown';
    this.wrapButton = document.createElement('button');
    this.wrapButton.type = 'button';
    this.wrapButton.className = 'multi-wrap-button';
    this.wrapButton.textContent = 'Wrap In ▾';
    this.wrapButton.setAttribute('aria-label', 'Wrap Selected Blocks');
    this.wrapButton.setAttribute('aria-haspopup', 'menu');
    this.wrapMenu = document.createElement('div');
    this.wrapMenu.className = 'block-dropdown-menu multi-wrap-menu';
    this.wrapMenu.setAttribute('role', 'menu');
    this.wrapMenu.hidden = true;
    for (const option of wrapOptions) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'block-menu-item';
      item.setAttribute('role', 'menuitem');
      item.dataset.feature = option.key;
      setMenuItemLabel(item, option.key, option.label);
      item.onclick = () => {
        this.wrapMenu.hidden = true;
        this.wrapSelected(option.key);
      };
      this.wrapMenu.append(item);
    }
    this.wrapButton.onclick = () => {
      this.syncFormatFilter();
      this.wrapMenu.hidden = !this.wrapMenu.hidden;
    };
    wrapWrap.append(this.wrapButton, this.wrapMenu);

    this.presetsButton = makeBtn('format_color_text', 'Style Presets', () => {
      const request = this.stylePresetRequest(this.selectedTopUnits().map(entry => entry.unit));
      if (!request) return;
      const rect = this.presetsButton.getBoundingClientRect();
      this.callbacks.onStylePresets({ ...request, x: rect.left, y: rect.top - 6, above: true });
    });
    this.presetsButton.hidden = !this.callbacks.onStylePresets;

    bar.append(
      this.multiCount,
      makeBtn('arrow_upward', 'Move Selected Up', () => this.moveSelectedByStep(-1)),
      makeBtn('arrow_downward', 'Move Selected Down', () => this.moveSelectedByStep(1)),
      makeBtn('content_copy', 'Duplicate Selected', () => this.duplicateSelected()),
      wrapWrap,
      this.presetsButton,
      makeBtn('delete', 'Delete Selected', () => this.deleteSelected()),
      makeBtn('close', 'Clear Block Selection', () => this.clearMultiSelection()),
    );
    return bar;
  }

  // A Style Presets request for these units (one block or the selected blocks), or null when none
  // can hold a heading or paragraph. List items and code hold no preset targets.
  stylePresetRequest(units) {
    if (!this.callbacks.onStylePresets) return null;
    const styleable = units.filter(unit => unit && unit.kind !== 'listItem' && !['space', 'code', 'list', 'taskList', 'table', 'hr'].includes(unit.type));
    if (!styleable.length) return null;
    return { bodyRanges: styleable.map(unit => ({ from: unit.start, to: unit.end })) };
  }

  openCalloutSubmenu(triggerButton, onSelectType) {
    this.closeCalloutSubmenu();
    const submenu = document.createElement('div');
    submenu.className = 'block-dropdown-menu callout-submenu';
    submenu.setAttribute('role', 'menu');
    submenu.setAttribute('aria-label', 'Callout Types');
    submenu.style.position = 'fixed';
    submenu.style.visibility = 'hidden';
    submenu.onmousedown = event => event.preventDefault();
    const buttons = [];
    for (const ct of STANDARD_CALLOUT_TYPES) {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'block-menu-item block-type-item';
      option.setAttribute('role', 'menuitem');
      option.dataset.calloutType = ct.value;
      const dot = document.createElement('span');
      dot.className = 'callout-type-dot';
      dot.dataset.calloutTone = ct.tone;
      option.append(dot, document.createTextNode(ct.label));
      option.onpointerenter = () => buttons.forEach(btn => btn.classList.toggle('selected', btn === option));
      option.onclick = () => onSelectType(ct.value);
      submenu.append(option);
      buttons.push(option);
    }
    if (buttons[0]) buttons[0].classList.add('selected');
    document.body.append(submenu);
    const rect = triggerButton.getBoundingClientRect();
    const width = submenu.offsetWidth || 190;
    const height = submenu.offsetHeight || 280;
    const left = rect.right + 4 + width <= window.innerWidth - 8
      ? rect.right + 4
      : Math.max(8, rect.left - width - 4);
    const top = Math.max(8, Math.min(rect.top - 4, window.innerHeight - height - 8));
    submenu.style.left = `${Math.round(left)}px`;
    submenu.style.top = `${Math.round(top)}px`;
    submenu.style.visibility = '';
    this.calloutSubmenu = submenu;
  }

  closeCalloutSubmenu() {
    this.calloutSubmenu?.remove();
    this.calloutSubmenu = null;
  }

  attachCalloutMenuSupport(container, triggerButton, { getQuery, onSelectType }) {
    triggerButton.classList.add('has-submenu');
    const caret = document.createElement('span');
    caret.className = 'block-menu-submenu-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.textContent = '▸';
    triggerButton.append(caret);
    const openSubmenu = () => {
      if (!getQuery().trim()) this.openCalloutSubmenu(triggerButton, onSelectType);
    };
    triggerButton._openCalloutSubmenu = openSubmenu;
    triggerButton.addEventListener('pointerenter', openSubmenu);
    const promos = [];
    for (const ct of STANDARD_CALLOUT_TYPES) {
      const promo = document.createElement('button');
      promo.type = 'button';
      promo.className = 'block-menu-item block-type-item callout-promo-item';
      promo.setAttribute('role', 'menuitem');
      promo.hidden = true;
      promo.dataset.calloutPromo = 'true';
      promo.dataset.calloutType = ct.value;
      promo.dataset.filterText = `callout ${ct.label} ${ct.value} ${(ct.aliases || []).join(' ')}`.toLowerCase();
      const dot = document.createElement('span');
      dot.className = 'callout-type-dot';
      dot.dataset.calloutTone = ct.tone;
      promo.append(dot, document.createTextNode(`Callout: ${ct.label}`));
      promo.onclick = () => onSelectType(ct.value);
      container.append(promo);
      promos.push(promo);
    }
    return promos;
  }

  handleCalloutSubmenuKey(event) {
    if (this.calloutSubmenu) {
      const buttons = [...this.calloutSubmenu.querySelectorAll('button:not(:disabled)')];
      if (event.key === 'Escape' || event.key === 'ArrowLeft') {
        event.preventDefault();
        event.stopPropagation();
        this.closeCalloutSubmenu();
        return true;
      }
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && buttons.length) {
        event.preventDefault();
        event.stopPropagation();
        const cur = buttons.findIndex(btn => btn.classList.contains('selected'));
        const next = ((cur >= 0 ? cur : 0) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
        buttons.forEach((btn, i) => btn.classList.toggle('selected', i === next));
        buttons[next].scrollIntoView({ block: 'nearest' });
        return true;
      }
      if (event.key === 'Enter' && buttons.length) {
        event.preventDefault();
        event.stopPropagation();
        (buttons.find(btn => btn.classList.contains('selected')) || buttons[0]).click();
        return true;
      }
    }
    if (event.key === 'ArrowRight') {
      const activeMenu = !this.slashMenu.hidden
        ? this.slashMenu
        : this.host.querySelector('.hybrid-turn-menu, .hybrid-insert-menu');
      const selected = activeMenu?.querySelector('button.selected:not(:disabled)');
      if (selected && !selected.hidden && selected._openCalloutSubmenu && !selected.querySelector('.block-menu-submenu-caret')?.hidden) {
        event.preventDefault();
        event.stopPropagation();
        selected._openCalloutSubmenu();
        return true;
      }
    }
    return false;
  }

  closeMenus() {
    this.activeMenuCleanup?.();
    this.activeMenuCleanup = null;
    this.closeCalloutSubmenu();
    this.closeSlashMenu();
    if (this.wrapMenu) this.wrapMenu.hidden = true;
    for (const menu of this.host.querySelectorAll('.hybrid-insert-menu, .hybrid-action-menu, .hybrid-turn-menu')) menu.remove();
  }

  closeSlashMenu() {
    this.closeCalloutSubmenu();
    if (document.activeElement instanceof HTMLElement && this.slashMenu.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    this.slashMenu.hidden = true;
    this.slashMatches = [];
    this.slashHighlight = 0;
    this.slashContext = null;
  }

  notifyBubble() {
    for (const fn of this.bubbleListeners) fn();
  }

  createBubbleAdapter() {
    return {
      isDestroyed: () => !this.host.isConnected,
      isEditable: () => !this.readonly,
      hasFocus: () => Boolean(this.code?.hasFocus),
      hasSelection: () => Boolean(this.code && !this.code.state.selection.main.empty && this.blocks[this.activeIndex]?.type !== 'code'),
      getCoords: () => {
        if (!this.code) return null;
        const range = this.code.state.selection.main;
        return [this.code.coordsAtPos(range.from), this.code.coordsAtPos(range.to)];
      },
      getState: () => this.formattingState(),
      subscribe: fn => this.bubbleListeners.add(fn),
      unsubscribe: fn => this.bubbleListeners.delete(fn),
    };
  }

  val() { return this.body; }

  selectedText() {
    const blocks = this.selectedTopUnits();
    if (blocks.length) return blocks.map(({ unit }) => this.body.slice(unit.start, unit.end)).join('').trimEnd();
    const selection = this.code?.state.selection.main;
    return selection && !selection.empty ? this.code.state.sliceDoc(selection.from, selection.to) : '';
  }

  captureHistorySnapshot(meta = {}) {
    const selected = this.selectedTopUnits().filter(({ unit }) => unit.type !== 'space');
    const selectedRange = selected.length
      ? { start: selected[0].unit.start, end: selected.at(-1).unit.end }
      : null;
    const activeBlock = this.activeIndex !== null ? this.blocks[this.activeIndex] : null;
    const cursorOffset = this.code ? this.code.state.selection.main.head : null;
    return {
      body: this.body,
      activeOffset: activeBlock ? activeBlock.start : null,
      cursorOffset,
      selectedRange,
      blockAction: Boolean(meta.blockAction || selected.length > 0),
    };
  }

  remember(force = false, meta = {}) {
    if (force || Date.now() - this.lastEditTime > 500 || (meta.blockAction && !this.undoStack.at(-1)?.blockAction)) {
      this.undoStack.push(this.captureHistorySnapshot(meta));
      if (this.undoStack.length > MAX_HISTORY_STEPS) this.undoStack.shift();
    }
    this.lastEditTime = Date.now();
    this.redoStack = [];
  }

  undo(redo = false) {
    const from = redo ? this.redoStack : this.undoStack;
    if (!from.length || this.readonly) return false;
    const target = from.pop();
    const reverse = this.captureHistorySnapshot({ blockAction: Boolean(target.blockAction || this.selectedIndices.size > 0) });
    const pushTarget = redo ? this.undoStack : this.redoStack;
    pushTarget.push(reverse);
    if (pushTarget.length > MAX_HISTORY_STEPS) pushTarget.shift();
    const prevBody = this.body;
    this.body = target.body;
    const isBlockUndo = Boolean(target.blockAction || (target.selectedRange && target.activeOffset === null));
    this.clearMultiSelection(false);
    if (isBlockUndo) {
      this.render(null, false, null, { preserveScroll: true });
      if (target.selectedRange) {
        this.selectNonSpaceInRange(target.selectedRange.start, target.selectedRange.end);
      } else {
        let diffAt = 0;
        while (diffAt < prevBody.length && diffAt < this.body.length && prevBody[diffAt] === this.body[diffAt]) diffAt++;
        this.selectNavigableNear(diffAt);
      }
      this.onChange();
      return true;
    }
    if (target.activeOffset !== null) {
      this.render(target.activeOffset, true, target.cursorOffset);
    } else {
      let diffAt = 0;
      while (diffAt < prevBody.length && diffAt < this.body.length && prevBody[diffAt] === this.body[diffAt]) diffAt++;
      this.render(Math.min(diffAt, Math.max(0, this.body.length - 1)), true);
    }
    this.onChange();
    return true;
  }

  exportHistoryState() {
    return {
      body: this.body,
      undoStack: this.undoStack.slice(-MAX_HISTORY_STEPS),
      redoStack: this.redoStack.slice(-MAX_HISTORY_STEPS),
      scrollTop: this.scroller?.scrollTop ?? 0,
    };
  }

  restoreHistoryState(saved) {
    if (!saved || saved.body !== this.body) return false;
    this.undoStack = Array.isArray(saved.undoStack) ? saved.undoStack.slice(-MAX_HISTORY_STEPS) : [];
    this.redoStack = Array.isArray(saved.redoStack) ? saved.redoStack.slice(-MAX_HISTORY_STEPS) : [];
    if (typeof saved.scrollTop === 'number' && this.scroller) this.scroller.scrollTop = saved.scrollTop;
    return true;
  }

  applyHistoryBody(nextBody, { scrollTop } = {}) {
    if (this.readonly || typeof nextBody !== 'string') return false;
    this.clearMultiSelection(false);
    this.body = nextBody;
    this.render(null, false, null, { preserveScroll: true });
    if (typeof scrollTop === 'number' && this.scroller) this.scroller.scrollTop = scrollTop;
    this.onChange();
    return true;
  }

  selectAll() {
    if (!this.code) return false;
    return selectAll(this.code);
  }

  applyPreviewLigatures(preview) {
    if (!preview || this.ligaturesMode !== 'aesthetic' || this.body.length > LIGATURE_LARGE_DOC_CEILING) return;
    const textNodes = [];
    const walker = document.createTreeWalker(preview, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || !node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (parent.closest('code, pre, a, .wiki-link, .hybrid-image-retry, script, style, .raw-inline-html, .html-comment, .html-block')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let current;
    while ((current = walker.nextNode())) textNodes.push(current);
    for (const node of textNodes) {
      const value = node.nodeValue;
      const hits = findLigatureMatchesInPlainText(value, { excludeLineStartDivider: true });
      if (!hits.length) continue;
      const fragment = document.createDocumentFragment();
      let cursor = 0;
      for (const hit of hits) {
        if (hit.from > cursor) fragment.append(document.createTextNode(value.slice(cursor, hit.from)));
        const outer = document.createElement('span');
        outer.className = 'ligature-aesthetic';
        outer.dataset.ligature = hit.out;
        const inner = document.createElement('span');
        inner.className = 'ligature-hidden';
        inner.textContent = hit.match;
        outer.append(inner);
        fragment.append(outer);
        cursor = hit.to;
      }
      if (cursor < value.length) fragment.append(document.createTextNode(value.slice(cursor)));
      node.replaceWith(fragment);
    }
  }

  renderPreviewContent(preview, block, index) {
    preview.setAttribute('aria-label', block.raw.trim() ? `Edit Block ${index + 1}` : `Edit Blank Line ${index + 1}`);
    if (!block.raw.trim()) {
      preview.replaceChildren();
      return;
    }
    try {
      preview.innerHTML = generateHTML(parseMarkdown(block.raw), editorExtensions);
      for (const checkbox of preview.querySelectorAll('input[type="checkbox"]')) {
        checkbox.disabled = this.readonly;
      }
      if (this.ligaturesMode === 'aesthetic') this.applyPreviewLigatures(preview);
      this.highlightPreviewElement(preview);
      layOutPreviewTables(preview);
      showPreviewDiagrams(preview);
      enhancePreviewCodeBlocks(preview, {
        rawBlock: block.raw,
        getPrefs: () => this.callbacks.getCodeBlockPrefs?.() || { wrap: true, maxLines: 40 },
        onToggleWrap: () => this.callbacks.onToggleCodeBlockWrap?.(),
        onUpdateFence: patch => this.updateCodeFenceInBlock(index, patch),
        createIcon,
        isEditable: () => !this.readonly,
      });
      showPreviewMath(preview);
      for (const img of preview.querySelectorAll('img:not(.ProseMirror-separator)')) {
        if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
          this.handlePreviewBrokenImage(img);
        }
      }
    } catch {
      const raw = document.createElement('pre');
      raw.className = 'raw-block';
      raw.textContent = block.raw;
      preview.replaceChildren(raw);
    }
  }

  highlightPreviewElement(preview) {
    const codeEls = preview?.querySelectorAll('pre > code[class*="language-"]');
    if (!codeEls?.length) return;
    const highlighter = getCodeHighlighter();
    if (!highlighter) {
      void loadCodeHighlighter(() => {
        if (!this.destroyed && this.host?.isConnected) this.highlightAllPreviews();
      });
      return;
    }
    for (const codeEl of codeEls) {
      if (codeEl.dataset.highlighted !== undefined) continue;
      const match = codeEl.className.match(/\blanguage-([^\s]+)/);
      if (match?.[1]) highlighter.highlightCodeElement(codeEl, match[1]);
    }
  }

  highlightAllPreviews() {
    if (!this.host) return;
    for (const preview of this.host.querySelectorAll('.hybrid-preview')) {
      this.highlightPreviewElement(preview);
    }
  }

  buildPreviewElement(block, index, { lazy = false } = {}) {
    const preview = document.createElement('div');
    preview.className = 'hybrid-preview tiptap';
    preview.tabIndex = 0;
    preview.setAttribute('role', 'button');
    if (lazy && block.raw.trim()) {
      preview.dataset.lazyPreview = 'true';
      preview.setAttribute('aria-label', `Edit Block ${index + 1}`);
      const lineCount = Math.max(1, (block.raw.match(/\n/g) || []).length + 1);
      preview.style.minHeight = `${Math.min(420, Math.max(24, lineCount * 22))}px`;
    } else {
      this.renderPreviewContent(preview, block, index);
    }

    preview.onclick = event => {
      const liveIndex = Number(preview.parentElement?.dataset.block ?? index);
      const footnote = event.target.closest('.footnote-reference, .footnote-label');
      if (footnote) {
        event.stopPropagation();
        this.callbacks.onFootnote?.(footnote, liveIndex);
        return;
      }
      if (event.target.closest('summary')) return;
      if (event.target.matches('input[type="checkbox"]')) {
        event.preventDefault();
        event.stopPropagation();
        if (this.readonly) return;
        const boxes = [...preview.querySelectorAll('input[type="checkbox"]')];
        const boxIndex = boxes.indexOf(event.target);
        const targetBlock = this.blocks[liveIndex];
        const toggled = targetBlock ? toggleMarkdownTaskCheckbox(targetBlock.raw, boxIndex) : null;
        if (toggled !== null) {
          this.remember(true);
          const delta = toggled.length - targetBlock.raw.length;
          this.body = this.body.slice(0, targetBlock.start) + toggled + this.body.slice(targetBlock.end);
          targetBlock.raw = toggled;
          targetBlock.end += delta;
          for (let next = liveIndex + 1; next < this.blocks.length; next++) {
            this.blocks[next].start += delta;
            this.blocks[next].end += delta;
          }
          this.renderPreviewContent(preview, targetBlock, liveIndex);
          this.buildUnits();
          this.onChange();
        }
        return;
      }
      if (event.target.closest('.hybrid-image-retry')) {
        event.preventDefault();
        event.stopPropagation();
        const wrap = event.target.closest('.hybrid-broken-wrap');
        const img = wrap?.querySelector('img');
        if (img) this.retryPreviewImage(img);
        return;
      }
      if (event.target.matches?.('img:not(.ProseMirror-separator)')) {
        event.preventDefault();
        event.stopPropagation();
        this.hoveredImageData = this.previewImageData(event.target);
        this.updateImagePopover();
        return;
      }
      const link = event.target.closest('a');
      const wiki = event.target.closest('span.wiki-link[data-wiki-target]');
      if ((event.ctrlKey || event.metaKey) && link) {
        const href = link.getAttribute('href');
        if (href) {
          event.preventDefault();
          event.stopPropagation();
          this.callbacks.onOpenUrl?.(href, { x: event.clientX, y: event.clientY });
          return;
        }
      }
      if ((event.ctrlKey || event.metaKey) && wiki) {
        const target = wiki.getAttribute('data-wiki-target');
        if (target) {
          event.preventDefault();
          event.stopPropagation();
          this.callbacks.onOpenLocalLink?.(target, { isWiki: true, x: event.clientX, y: event.clientY });
          return;
        }
      }
      event.preventDefault();
      this.clearMultiSelection(false);
      const currentBlock = this.blocks[liveIndex];
      const ending = currentBlock?.raw.match(/\r?\n$/)?.[0] || '';
      const editableText = currentBlock ? (ending ? currentBlock.raw.slice(0, -ending.length) : currentBlock.raw) : '';
      const plainOffset = clickedPlainOffset(preview, event.clientX, event.clientY);
      const rawOffset = mapRenderedOffsetToRaw(editableText, plainOffset);
      this.activate(liveIndex, true, rawOffset);
    };

    preview.ondblclick = event => {
      if (!event.target.matches?.('img:not(.ProseMirror-separator)')) return;
      const data = this.previewImageData(event.target);
      if (!data) return;
      event.preventDefault();
      event.stopPropagation();
      const idx = this.hybridImageDocumentIndex(data.blockIndex, data.imageOrdinal);
      if (idx >= 0) this.callbacks.onOpenImageLightbox?.(idx);
    };

    preview.onkeydown = event => {
      if (event.key === 'Enter') {
        event.preventDefault();
        const liveIndex = Number(preview.parentElement?.dataset.block ?? index);
        this.clearMultiSelection(false);
        this.activate(liveIndex, true);
      }
    };
    return preview;
  }

  hydratePreview(index) {
    if (index < 0 || index >= this.blocks.length) return;
    const shell = this.host.children[index];
    const preview = shell?.querySelector('.hybrid-preview[data-lazy-preview="true"]');
    if (!preview) return;
    delete preview.dataset.lazyPreview;
    preview.style.minHeight = '';
    this.previewObserver?.unobserve(shell);
    this.renderPreviewContent(preview, this.blocks[index], index);
    if (this.searchState.matches.length) this.applyPreviewSearchHighlightsForBlock(index);
  }

  render(activeOffset = null, focus = true, cursorOffset = null, { preserveScroll = false } = {}) {
    const savedScrollTop = this.scroller.scrollTop;
    this.previewObserver?.disconnect();
    this.previewObserver = null;
    this.closeMenus();
    this.hideLinkPopover();
    this.hideImagePopover();
    this.code?.destroy();
    this.code = null;
    this.activeIndex = null;
    this.activeDirty = false;
    this.host.replaceChildren();
    this.blocks = segmentMarkdown(this.body);
    if (!this.blocks.length) this.blocks = [{ start: 0, end: 0, raw: '', type: 'paragraph' }];
    const initialActiveIdx = activeOffset !== null
      ? Math.max(0, this.blocks.findIndex(block => activeOffset >= block.start && activeOffset < block.end))
      : 0;
    const useLazy = this.blocks.length > HYBRID_LAZY_THRESHOLD;
    if (useLazy && typeof IntersectionObserver === 'function') {
      this.previewObserver = new IntersectionObserver(entries => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const idx = Number(entry.target?.dataset?.block);
          if (Number.isInteger(idx)) this.hydratePreview(idx);
        }
      }, { root: this.scroller, rootMargin: '600px 0px' });
    }
    // Blank lines render like Visual: the first one between two content blocks is a paragraph-sized gap,
    // the others (leading, trailing, repeated) take no height until activated. Source still shows them all.
    const lastContentIndex = this.blocks.findLastIndex(block => block.type !== 'space');
    const fragment = document.createDocumentFragment();
    if (this.lineNumbersEnabled) this.computeLineNumberOffsets();
    else this.blockStartLines = [];
    this.blocks.forEach((block, index) => {
      const shell = document.createElement('section');
      shell.className = 'hybrid-block';
      shell.classList.toggle('blank-block', block.type === 'space');
      shell.classList.toggle('list-block', (block.type === 'list' || block.type === 'taskList') && isListBlockMarkdown(block.raw));
      const separatorGap = block.type === 'space' && index > 0 && this.blocks[index - 1].type !== 'space' && index < lastContentIndex;
      shell.classList.toggle('collapsed-blank', block.type === 'space' && !separatorGap);
      if (blockEndsWithHeading(block) && index + 1 < this.blocks.length && this.blocks[index + 1].type !== 'space') {
        shell.dataset.tightAfter = 'true';
      }
      shell.dataset.block = index;
      const lazy = useLazy && block.type !== 'space' && Math.abs(index - initialActiveIdx) > HYBRID_LAZY_WINDOW;
      shell.append(this.controls(index), this.buildPreviewElement(block, index, { lazy }));
      if (this.lineNumbersEnabled) this.ensureShellLineNumber(shell, index);
      shell.addEventListener('pointermove', () => this.scheduleAlignControls(shell));
      shell.addEventListener('focusin', () => this.scheduleAlignControls(shell));
      fragment.append(shell);
      if (lazy && this.previewObserver) this.previewObserver.observe(shell);
    });
    this.host.append(fragment);
    this.buildUnits();
    if (activeOffset !== null) {
      const index = this.blocks.findIndex(block => activeOffset >= block.start && activeOffset < block.end);
      this.mount(index >= 0 ? index : this.blocks.length - 1, focus, cursorOffset);
    }
    if (activeOffset === null || preserveScroll) {
      this.scroller.scrollTop = savedScrollTop;
    }
    this.syncSelectionUI();
    if (this.searchState.matches.length) this.applyPreviewSearchHighlights();
    this.notifyBubble();
    this.onSelection();
    this.callbacks.onRendered?.();
  }

  canRestoreIncrementally(index) {
    if (index === null || index < 0 || index >= this.blocks.length) return false;
    if (!this.activeDirty) return true;
    const block = this.blocks[index];
    if (!block.raw.trim() || block.raw.startsWith('\n')) return false;
    const pieces = segmentMarkdown(block.raw);
    return pieces.length === 1 && pieces[0].type === block.type;
  }

  restoreActiveToPreview() {
    if (this.activeIndex === null) return true;
    const oldIndex = this.activeIndex;
    if (!this.canRestoreIncrementally(oldIndex)) return false;
    this.closeMenus();
    this.hideLinkPopover();
    this.hideImagePopover();
    this.code?.destroy();
    this.code = null;
    this.activeIndex = null;
    this.activeDirty = false;
    const shell = this.host.children[oldIndex];
    if (shell) {
      shell.classList.remove('active');
      shell.querySelector('.hybrid-source')?.remove();
      shell.append(this.buildPreviewElement(this.blocks[oldIndex], oldIndex));
      this.ensureShellLineNumber(shell, oldIndex);
      if (this.searchState.matches.length) this.applyPreviewSearchHighlightsForBlock(oldIndex);
    }
    this.buildUnits();
    this.notifyBubble();
    this.onSelection();
    this.callbacks.onRendered?.();
    return true;
  }

  activate(index, focus = true, cursorOffset = null) {
    if (this.readonly || index < 0 || index >= this.blocks.length) return;
    if (index === this.activeIndex) {
      if (cursorOffset !== null && this.code) {
        const clamped = Math.max(0, Math.min(cursorOffset, this.code.state.doc.length));
        this.code.dispatch({ selection: { anchor: clamped, head: clamped } });
      }
      if (focus) this.code?.focus();
      return;
    }
    if (this.activeIndex !== null) {
      if (this.restoreActiveToPreview()) {
        this.mount(index, focus, cursorOffset);
        this.notifyBubble();
        this.onSelection();
        return;
      }
      const offset = this.blocks[index].start;
      this.lastEditTime = 0;
      this.render(offset, focus, cursorOffset);
      return;
    }
    this.lastEditTime = 0;
    this.mount(index, focus, cursorOffset);
    this.notifyBubble();
    this.onSelection();
  }

  shiftEnter(view) {
    if (this.readonly) return false;
    const block = this.blocks[this.activeIndex];
    if (!block || block.type === 'code') return false;
    const { from, to, head } = view.state.selection.main;
    const line = view.state.doc.lineAt(head);
    const isHeadingLine = /^ {0,3}#{1,6}(?:[ \t]|$)/.test(line.text);
    const insert = isHeadingLine ? this.newline : `\\${this.newline}`;
    view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length, head: from + insert.length },
      scrollIntoView: true,
    });
    return true;
  }

  mount(index, focus = true, cursorOffset = null) {
    this.activeIndex = index;
    this.activeDirty = false;
    const shell = this.host.children[index];
    shell.classList.add('active');
    shell.querySelector('.hybrid-preview')?.remove();
    const parent = document.createElement('div');
    parent.className = 'hybrid-source';
    shell.append(parent);
    const ending = this.blocks[index].raw.match(/\r?\n$/)?.[0] || '';
    const editableText = ending ? this.blocks[index].raw.slice(0, -ending.length) : this.blocks[index].raw;
    const selectionAnchor = cursorOffset !== null ? Math.max(0, Math.min(cursorOffset, editableText.length)) : 0;

    this.code = new EditorView({
      parent,
      state: EditorState.create({
        doc: editableText,
        selection: { anchor: selectionAnchor, head: selectionAnchor },
        extensions: [
          EditorState.lineSeparator.of(this.newline),
          markdown(),
          createLivePreviewExtension({
            onOpenUrl: this.callbacks.onOpenUrl,
            onOpenLocalLink: this.callbacks.onOpenLocalLink,
            isReadOnly: () => this.readonly,
            getLigaturesMode: () => this.ligaturesMode,
            getSearchMatches: () => {
              const block = this.blocks[this.activeIndex];
              if (!block || !this.searchState.matches.length) return [];
              return this.searchState.matches.map(m => ({ from: m.from - block.start, to: m.to - block.start }));
            },
          }),
          hybridSearchField,
          this.lineNumbersCompartment.of(this.buildLineNumbersExtension(index)),
          EditorView.inputHandler.of((view, from, to, text) => this.handleCodeInputLigature(view, from, to, text)),
          drawSelection(),
          EditorView.lineWrapping,
          this.editable.of(EditorView.editable.of(!this.readonly)),
          EditorView.contentAttributes.of({ 'aria-label': 'Active Block Markdown' }),
          keymap.of([
            { key: 'ArrowDown', run: view => this.slashMenuKey(1) || this.navigate(view, 1) },
            { key: 'ArrowUp', run: view => this.slashMenuKey(-1) || this.navigate(view, -1) },
            { key: 'Shift-Enter', run: view => this.shiftEnter(view) },
            { key: 'Enter', run: view => this.confirmSlashMenu() || this.continueOnEnter(view) },
            { key: 'Tab', run: view => this.indentLines(view, false) },
            { key: 'Shift-Tab', run: view => this.indentLines(view, true) },
            { key: 'Backspace', run: view => this.revertCodeLigature(view) || this.backspaceAtEdge(view) },
            { key: 'Delete', run: view => this.deleteAtEdge(view) },
            { key: 'Shift-Delete', run: () => this.deleteActiveBlock() },
            { key: 'Alt-ArrowUp', run: () => this.moveActiveBlock(-1) },
            { key: 'Alt-ArrowDown', run: () => this.moveActiveBlock(1) },
            { key: 'Shift-Alt-ArrowUp', run: () => this.moveActiveBlock(-1, { skipContainers: true }) },
            { key: 'Shift-Alt-ArrowDown', run: () => this.moveActiveBlock(1, { skipContainers: true }) },
            {
              key: 'Escape',
              run: () => {
                if (!this.slashMenu.hidden) { this.closeSlashMenu(); return true; }
                const oldIndex = this.activeIndex;
                const blockStart = this.blocks[oldIndex]?.start ?? 0;
                const headOffset = blockStart + (this.code?.state.selection.main.head || 0);
                const restored = this.restoreActiveToPreview();
                if (!restored) this.render();
                const unitIndex = this.unitIndexForOffset(headOffset);
                if (unitIndex >= 0) this.selectBlock(unitIndex);
                return true;
              },
            },
            ...hybridBaseKeymap,
          ]),
          EditorView.domEventHandlers({
            paste: (event, view) => {
              if (this.readonly) return false;
              const pasted = event.clipboardData?.getData('text/plain')?.trim();
              const range = view.state.selection.main;
              if (this.blocks[this.activeIndex]?.type !== 'code' && !(pasted && (isImageUrl(pasted) || isHttpUrl(pasted)))) {
                const markdown = richClipboardMarkdown(event.clipboardData?.getData('text/html') || '', event.clipboardData?.getData('text/plain'));
                if (!markdown) return false;
                event.preventDefault();
                const insert = markdown.replaceAll('\n', this.newline);
                view.dispatch(view.state.replaceSelection(insert), { scrollIntoView: true });
                return true;
              }
              if (range.empty) {
                if (this.blocks[this.activeIndex]?.type === 'code' || !isImageUrl(pasted)) return false;
                event.preventDefault();
                const markdownImg = `![](${pasted})`;
                view.dispatch({
                  changes: { from: range.from, to: range.to, insert: markdownImg },
                  selection: { anchor: range.from + markdownImg.length, head: range.from + markdownImg.length },
                  scrollIntoView: true,
                });
                return true;
              }
              if (!isHttpUrl(pasted)) return false;
              event.preventDefault();
              this.format('link', pasted);
              return true;
            },
            blur: () => {
              const codeView = this.code;
              setTimeout(() => { if (this.code === codeView && codeView && !codeView.hasFocus) this.callbacks.linkPicker?.close(); }, 120);
              return false;
            },
          }),
          EditorView.updateListener.of(update => {
            if (update.docChanged) {
              this.activeDirty = true;
              this.remember();
              const block = this.blocks[this.activeIndex];
              const prevRaw = block.raw;
              const raw = update.state.doc.toString() + ending;
              const delta = raw.length - prevRaw.length;
              this.body = this.body.slice(0, block.start) + raw + this.body.slice(block.end);
              block.raw = raw;
              block.end += delta;
              for (let next = this.activeIndex + 1; next < this.blocks.length; next++) {
                this.blocks[next].start += delta;
                this.blocks[next].end += delta;
              }
              if (this.lineNumbersEnabled) {
                const lineDelta = (raw.match(/\n/g) || []).length - (prevRaw.match(/\n/g) || []).length;
                if (lineDelta !== 0) {
                  for (let next = this.activeIndex + 1; next < this.blocks.length; next++) {
                    this.blockStartLines[next] = (this.blockStartLines[next] ?? (this.prefixLines + 1)) + lineDelta;
                    const label = this.host.children[next]?.querySelector(':scope > .hybrid-line-number');
                    if (label) label.textContent = String(this.blockStartLines[next]);
                  }
                  this.updateLineNumberDigits();
                }
              }
              shell.classList.toggle('list-block', (block.type === 'list' || block.type === 'taskList' || isListBlockMarkdown(raw)));
              this.updateUnitsForActiveBlock(this.activeIndex, delta);
              this.onChange();
            }
            if (update.docChanged || update.selectionSet) {
              if (!this.applyingCodeLigature) this.codeLigatureUndo = null;
              if (update.selectionSet && update.view.hasFocus) {
                const main = update.state.selection.main;
                const domSel = update.view.root.getSelection?.() || document.getSelection();
                if (domSel?.focusNode && update.view.contentDOM.contains(domSel.focusNode)) {
                  try {
                    const domHead = update.view.posAtDOM(domSel.focusNode, domSel.focusOffset);
                    const domAnchor = domSel.anchorNode && update.view.contentDOM.contains(domSel.anchorNode)
                      ? update.view.posAtDOM(domSel.anchorNode, domSel.anchorOffset)
                      : domHead;
                    if (domHead !== main.head || domAnchor !== main.anchor) {
                      const targetHead = update.view.domAtPos(main.head, main.empty ? (main.assoc || 1) : (main.head === main.from ? 1 : -1));
                      if (main.empty) {
                        domSel.collapse(targetHead.node, targetHead.offset);
                      } else {
                        const targetAnchor = update.view.domAtPos(main.anchor, main.anchor === main.from ? 1 : -1);
                        domSel.setBaseAndExtent(targetAnchor.node, targetAnchor.offset, targetHead.node, targetHead.offset);
                      }
                    }
                  } catch { /* Ignore transient DOM nodes during block teardown. */ }
                }
              }
              this.syncSlashMenu(update.view);
              this.syncLinkPicker(update.view);
              if (shell.classList.contains('list-block')) this.scheduleAlignControls(shell);
              this.notifyBubble();
              this.onSelection();
            }
          }),
        ],
      }),
    });
    if (shell.classList.contains('list-block')) this.scheduleAlignControls(shell);
    if (this.searchState.matches.length) this.applyCodeSearchDecorations();
    this.callbacks.onRendered?.();
    if (focus) this.code.focus();
  }

  updateLineNumberDigits() {
    const primary = this.scroller?.closest?.('.editor-pane-surface, #editor-primary');
    if (!primary) return;
    const totalLines = this.prefixLines + (this.body.match(/\n/g) || []).length + 1;
    primary.style.setProperty('--ln-digits', String(gutterDigits(totalLines)));
  }

  computeLineNumberOffsets() {
    this.blockStartLines = computeBlockStartLines(this.blocks, this.prefixLines);
    this.updateLineNumberDigits();
  }

  buildLineNumbersExtension(index) {
    if (!this.lineNumbersEnabled) return [];
    return lineNumbers({
      formatNumber: lineNo => String((this.blockStartLines[index] ?? (this.prefixLines + 1)) + lineNo - 1),
    });
  }

  ensureShellLineNumber(shell, index) {
    if (!shell) return;
    const existing = shell.querySelector(':scope > .hybrid-line-number');
    if (!this.lineNumbersEnabled || !this.blocks[index] || this.blocks[index].type === 'space') {
      existing?.remove();
      return;
    }
    const lineNo = String(this.blockStartLines[index] ?? (this.prefixLines + 1));
    if (existing) {
      if (existing.textContent !== lineNo) existing.textContent = lineNo;
      return;
    }
    const label = document.createElement('span');
    label.className = 'hybrid-line-number';
    label.setAttribute('aria-hidden', 'true');
    label.textContent = lineNo;
    shell.append(label);
  }

  syncLineNumbersUI() {
    if (this.lineNumbersEnabled) this.computeLineNumberOffsets();
    else this.blockStartLines = [];
    for (let i = 0; i < this.blocks.length; i++) {
      this.ensureShellLineNumber(this.host.children[i], i);
    }
    if (this.code && this.activeIndex !== null) {
      this.code.dispatch({
        effects: this.lineNumbersCompartment.reconfigure(this.buildLineNumbersExtension(this.activeIndex)),
      });
    }
  }

  setLineNumbers(enabled) {
    const next = Boolean(enabled);
    if (next === this.lineNumbersEnabled) return;
    this.lineNumbersEnabled = next;
    this.syncLineNumbersUI();
  }

  setPrefixLines(prefixLines) {
    const next = Math.max(0, Number(prefixLines) || 0);
    if (next === this.prefixLines) return;
    this.prefixLines = next;
    if (this.lineNumbersEnabled) this.syncLineNumbersUI();
  }

  syncLinkPicker(view) {
    const picker = this.callbacks.linkPicker;
    const block = this.blocks[this.activeIndex];
    if (this.readonly || !picker || typeof this.callbacks.searchLinkFiles !== 'function' || block?.type === 'code' || !view.hasFocus) {
      picker?.close();
      return;
    }
    const cursor = view.state.selection.main;
    if (!cursor.empty) { picker.close(); return; }
    const line = view.state.doc.lineAt(cursor.head);
    const cleanText = line.text.endsWith('\r') ? line.text.slice(0, -1) : line.text;
    const col = Math.min(cursor.head - line.from, cleanText.length);
    const trigger = picker.detectTrigger(cleanText.slice(0, col), cleanText.slice(col));
    if (!trigger) { picker.close(); return; }
    this.closeSlashMenu();
    const coords = view.coordsAtPos(cursor.head);
    void picker.openOrUpdate({
      trigger,
      anchorRect: coords ? { left: coords.left, top: coords.top, bottom: coords.bottom } : { left: 100, top: 100, bottom: 120 },
      searchFiles: this.callbacks.searchLinkFiles,
      searchHeadings: this.callbacks.searchLinkHeadings,
      onChoose: (entry, activeTrigger, snapshot) => {
        if (!this.code) return;
        const head = this.code.state.selection.main.head;
        const replaceFrom = Math.max(0, head - activeTrigger.triggerLength);
        const replaceTo = Math.min(this.code.state.doc.length, head + activeTrigger.consumeAfter);
        const docPath = this.callbacks.path || null;
        let inserted;
        if (activeTrigger.kind === 'emoji') {
          inserted = entry.emoji;
        } else if (activeTrigger.kind === 'wiki-heading') {
          const prefix = entry.filePrefix ?? activeTrigger.fileQuery ?? '';
          inserted = `[[${prefix}#${entry.text}]]`;
        } else if (activeTrigger.kind === 'at-heading' || activeTrigger.kind === 'hash-heading') {
          inserted = `[${entry.text}](#${entry.slug || ''})`;
        } else if (activeTrigger.kind === 'wiki') {
          inserted = `[[${formatWikiTarget(entry, snapshot, docPath, this.callbacks.getFolderRoot?.())}]]`;
        } else {
          inserted = `[${linkTitleFromFile(entry)}](${relativeMarkdownHref(docPath, entry.path, { isDir: Boolean(entry.isDir) })})`;
        }
        this.code.dispatch({
          changes: { from: replaceFrom, to: replaceTo, insert: inserted },
          selection: { anchor: replaceFrom + inserted.length, head: replaceFrom + inserted.length },
          scrollIntoView: true,
        });
        this.code.focus();
      },
    });
  }

  syncSlashMenu(view) {
    if (this.readonly) { this.closeSlashMenu(); return; }
    const cursor = view.state.selection.main;
    if (!cursor.empty) { this.closeSlashMenu(); return; }
    const line = view.state.doc.lineAt(cursor.head);
    const cleanText = line.text.endsWith('\r') ? line.text.slice(0, -1) : line.text;
    if (cursor.head !== line.from + cleanText.length) { this.closeSlashMenu(); return; }
    const match = cleanText.match(/^([ \t]*)\/([a-z0-9-]*)$/i);
    if (!match) { this.closeSlashMenu(); return; }
    const query = match[2];
    this.slashContext = { from: line.from + match[1].length, to: line.from + cleanText.length, isWholeSingleLine: line.number === 1 && view.state.doc.lines === 1 };
    this.slashHighlight = 0;
    this.renderSlashMenu(view.coordsAtPos(cursor.head), query);
  }

  renderSlashMenu(coords, query = '') {
    this.slashMenu.replaceChildren();
    const title = document.createElement('div');
    title.className = 'block-menu-title';
    title.textContent = 'Insert Block';
    this.slashMenu.append(title);

    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'block-menu-filter';
    filterInput.placeholder = 'Filter…';
    filterInput.setAttribute('aria-label', 'Filter Insert Blocks');
    filterInput.spellcheck = false;
    filterInput.value = query;
    this.slashMenu.append(filterInput);

    const empty = document.createElement('div');
    empty.className = 'block-menu-empty';
    empty.textContent = 'No Matching Blocks';

    const format = this.callbacks.getFormatFilter?.() ?? null;
    const items = [];
    for (const item of hybridBlockItems) {
      if (!isFormatFeatureVisible(format, item.key)) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'block-menu-item';
      button.setAttribute('role', 'menuitem');
      setMenuItemLabel(button, item.key, item.label);
      button.dataset.filterText = `${item.label} ${item.key} ${item.aliases.join(' ')}`.toLowerCase();
      button.onclick = () => this.applySlashChoice(item);
      this.slashMenu.append(button);
      items.push({ item, button });
      if (item.key === 'callout') {
        const promos = this.attachCalloutMenuSupport(this.slashMenu, button, {
          getQuery: () => filterInput.value,
          onSelectType: ct => this.applySlashChoice({ key: `callout:${ct}`, label: `Callout: ${ct}` }),
        });
        for (const promo of promos) {
          const ct = STANDARD_CALLOUT_TYPES.find(entry => entry.value === promo.dataset.calloutType);
          items.push({ item: { key: `callout:${ct.value}`, label: `Callout: ${ct.label}`, aliases: ct.aliases || [], isPromo: true }, button: promo });
        }
      } else {
        button.addEventListener('pointerenter', () => this.closeCalloutSubmenu());
      }
    }
    this.slashMenu.append(empty);

    const applyFilter = rawNeedle => {
      const needle = rawNeedle.trim().toLowerCase();
      this.slashMatches = [];
      if (needle) this.closeCalloutSubmenu();
      for (const caret of this.slashMenu.querySelectorAll('.block-menu-submenu-caret')) caret.hidden = Boolean(needle);
      for (const entry of items) {
        const matched = entry.item.isPromo
          ? Boolean(needle) && entry.button.dataset.filterText.includes(needle)
          : (!needle || entry.button.dataset.filterText.includes(needle));
        entry.button.hidden = !matched;
        if (matched) this.slashMatches.push(entry.item);
      }
      items.forEach(({ button }) => {
        button.onpointerenter = () => {
          if (!button._openCalloutSubmenu) this.closeCalloutSubmenu();
          const visible = [...this.slashMenu.querySelectorAll('button')].filter(child => !child.hidden);
          const visIndex = visible.indexOf(button);
          if (visIndex >= 0) {
            this.slashHighlight = visIndex;
            visible.forEach((child, i) => child.classList.toggle('selected', i === visIndex));
          }
        };
      });
      this.slashHighlight = 0;
      const visibleButtons = items.filter(entry => !entry.button.hidden).map(entry => entry.button);
      for (const { button } of items) button.classList.remove('selected');
      if (visibleButtons[0]) visibleButtons[0].classList.add('selected');
      empty.hidden = visibleButtons.length > 0;
    };

    filterInput.oninput = () => applyFilter(filterInput.value);
    this.slashMenu.onkeydown = event => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.closeSlashMenu();
        this.code?.focus();
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        this.slashMenuKey(event.key === 'ArrowDown' ? 1 : -1);
      } else if (event.key === 'Enter' && !event.isComposing) {
        event.preventDefault();
        event.stopPropagation();
        this.confirmSlashMenu();
      }
    };

    applyFilter(query);
    this.slashMenu.hidden = false;
    const rect = coords || this.host.children[this.activeIndex]?.getBoundingClientRect() || { left: 100, top: 100, bottom: 120 };
    const menuHeight = this.slashMenu.offsetHeight || 220;
    const fitsBelow = rect.bottom + 6 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? rect.bottom + 6 : Math.max(8, rect.top - menuHeight - 6);
    this.slashMenu.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 240))}px`;
    this.slashMenu.style.top = `${Math.round(top)}px`;
  }

  slashMenuKey(delta) {
    if (this.slashMenu.hidden || !this.slashMatches.length) return false;
    this.slashHighlight = (this.slashHighlight + delta + this.slashMatches.length) % this.slashMatches.length;
    const buttons = [...this.slashMenu.querySelectorAll('button')].filter(btn => !btn.hidden);
    for (const btn of this.slashMenu.querySelectorAll('button')) btn.classList.remove('selected');
    buttons.forEach((btn, i) => btn.classList.toggle('selected', i === this.slashHighlight));
    buttons[this.slashHighlight]?.scrollIntoView({ block: 'nearest' });
    return true;
  }

  confirmSlashMenu() {
    if (this.slashMenu.hidden || !this.slashMatches.length) return false;
    this.applySlashChoice(this.slashMatches[this.slashHighlight] || this.slashMatches[0]);
    return true;
  }

  applySlashChoice(item) {
    const context = this.slashContext;
    const code = this.code;
    this.closeSlashMenu();
    if (!code || !context) return;
    if (item.key === 'properties') {
      code.dispatch({ changes: { from: context.from, to: context.to, insert: '' }, selection: { anchor: context.from } });
      this.callbacks.onAddProperties?.();
      return;
    }
    if (item.key === 'image') {
      code.dispatch({ changes: { from: context.from, to: context.to, insert: '' }, selection: { anchor: context.from } });
      code.focus();
      this.callbacks.onInsertImage?.();
      return;
    }
    if (item.key === 'footnote') {
      code.dispatch({ changes: { from: context.from, to: context.to, insert: '' }, selection: { anchor: context.from } });
      this.callbacks.onInlineCommand?.('footnote');
      return;
    }
    if (item.key === 'emoji') {
      code.focus();
      this.insertEmojiAt(context.from, context.to);
      return;
    }
    const rawTemplate = blockTemplateForKey(item.key, this.newline);
    if (context.isWholeSingleLine && this.activeIndex !== null) {
      const block = this.blocks[this.activeIndex];
      const before = this.body.slice(0, block.start);
      const ending = block.raw.match(/\r?\n$/)?.[0] || '';
      const after = this.body.slice(block.end);
      const suffix = ending || (after && !after.startsWith('\n') ? this.newline.repeat(2) : '');
      this.remember(true);
      this.body = before + rawTemplate + suffix + after;
      this.render(before.length, true);
      this.onChange();
      return;
    }
    code.dispatch({
      changes: { from: context.from, to: context.to, insert: rawTemplate },
      selection: { anchor: context.from + rawTemplate.length },
    });
    code.focus();
  }

  // Writes the colon that starts an emoji search, with the picker already open.
  insertEmojiAt(from, to) {
    if (this.callbacks.linkPicker) this.callbacks.linkPicker.browseEmoji = true;
    this.code.dispatch({ changes: { from, to, insert: ':' }, selection: { anchor: from + 1 } });
  }

  continueOnEnter(view) {
    if (this.readonly) return false;
    const cursor = view.state.selection.main;
    if (!cursor.empty) return false;
    const docText = view.state.doc.toString();
    const edit = continueMarkdownListOrQuote(docText, cursor.head);
    if (!edit) return false;
    view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: edit.cursor, head: edit.cursor },
    });
    return true;
  }

  indentLines(view, outdent) {
    if (this.readonly) return false;
    const range = view.state.selection.main;
    const edit = indentMarkdownListLines(view.state.doc.toString(), range.from, range.to, outdent);
    if (!edit) return false;
    view.dispatch({
      changes: { from: edit.from, to: edit.to, insert: edit.insert },
      selection: { anchor: edit.selectionStart, head: edit.selectionEnd },
    });
    return true;
  }

  handleCodeInputLigature(view, from, to, text) {
    if (this.readonly || this.ligaturesMode !== 'replace' || text.length !== 1 || from !== to) return false;
    if (this.blocks[this.activeIndex]?.type === 'code') return false;
    const docText = view.state.doc.toString();
    if (isMarkdownLigatureExcludedAt(docText, from - 1)) return false;
    const line = view.state.doc.lineAt(from);
    const textBefore = view.state.doc.sliceString(line.from, from);
    if (/(?:https?:\/\/|mailto:)[^\s]*$/i.test(textBefore)) return false;
    const rule = matchLigatureAtEnd(textBefore + text);
    if (!rule) return false;
    const replaceFrom = from - (rule.match.length - text.length);
    if (replaceFrom < line.from) return false;
    this.remember();
    this.applyingCodeLigature = true;
    try {
      view.dispatch({
        changes: { from: replaceFrom, to, insert: rule.out },
        selection: { anchor: replaceFrom + rule.out.length },
        scrollIntoView: true,
      });
    } finally {
      this.applyingCodeLigature = false;
    }
    this.codeLigatureUndo = { from: replaceFrom, out: rule.out, orig: rule.orig };
    return true;
  }

  revertCodeLigature(view) {
    const undo = this.codeLigatureUndo;
    if (!undo || this.readonly || this.ligaturesMode !== 'replace') return false;
    const sel = view.state.selection.main;
    if (!sel.empty || sel.head !== undo.from + undo.out.length) return false;
    if (view.state.doc.sliceString(undo.from, sel.head) !== undo.out) return false;
    this.codeLigatureUndo = null;
    this.applyingCodeLigature = true;
    try {
      view.dispatch({
        changes: { from: undo.from, to: sel.head, insert: undo.orig },
        selection: { anchor: undo.from + undo.orig.length },
        scrollIntoView: true,
      });
    } finally {
      this.applyingCodeLigature = false;
    }
    return true;
  }

  setLigaturesMode(mode) {
    const next = normalizeLigaturesMode(mode);
    this.codeLigatureUndo = null;
    if (next === this.ligaturesMode) return;
    this.ligaturesMode = next;
    this.code?.dispatch({ effects: refreshLivePreviewEffect.of(null) });
    for (let i = 0; i < this.blocks.length; i++) {
      if (i === this.activeIndex) continue;
      const preview = this.host.children[i]?.querySelector('.hybrid-preview');
      if (!preview) continue;
      this.renderPreviewContent(preview, this.blocks[i], i);
      if (this.searchState.matches.length) this.applyPreviewSearchHighlightsForBlock(i);
    }
  }

  backspaceAtEdge(view) {
    if (this.readonly || this.activeIndex === null || this.activeIndex === 0) return false;
    const cursor = view.state.selection.main;
    if (!cursor.empty || cursor.head !== 0) return false;
    const index = this.activeIndex;
    const current = this.blocks[index];
    const previous = this.blocks[index - 1];
    if (current.type === 'space') {
      this.remember(true);
      const targetOffset = previous.start;
      const targetLen = previous.raw.replace(/\r?\n$/, '').length;
      this.body = this.body.slice(0, current.start) + this.body.slice(current.end);
      this.render(targetOffset, true, targetLen);
      this.onChange();
      return true;
    }
    if (previous.type === 'space') {
      this.remember(true);
      const nextOffset = current.start - previous.raw.length;
      this.body = this.body.slice(0, previous.start) + this.body.slice(previous.end);
      this.render(nextOffset, true, 0);
      this.onChange();
      return true;
    }
    return false;
  }

  deleteAtEdge(view) {
    if (this.readonly || this.activeIndex === null || this.activeIndex >= this.blocks.length - 1) return false;
    const cursor = view.state.selection.main;
    if (!cursor.empty || cursor.head !== view.state.doc.length) return false;
    const index = this.activeIndex;
    const next = this.blocks[index + 1];
    if (next.type !== 'space') return false;
    this.remember(true);
    const keepOffset = cursor.head;
    const blockStart = this.blocks[index].start;
    this.body = this.body.slice(0, next.start) + this.body.slice(next.end);
    this.render(blockStart, true, keepOffset);
    this.onChange();
    return true;
  }

  navigate(view, direction) {
    const cursor = view.state.selection.main;
    if (!cursor.empty) return false;
    const currentLine = view.state.doc.lineAt(cursor.head);
    const col = cursor.head - currentLine.from;
    const beforeTop = view.coordsAtPos(cursor.head)?.top;
    const atBoundary = (direction < 0 && currentLine.number === 1) || (direction > 0 && currentLine.number === view.state.doc.lines);
    const moved = (direction > 0 ? cursorLineDown : cursorLineUp)(view);
    const afterHead = view.state.selection.main.head;
    const afterLine = view.state.doc.lineAt(afterHead).number;
    const afterTop = view.coordsAtPos(afterHead)?.top;
    if (moved && (afterLine !== currentLine.number || (afterHead !== cursor.head && beforeTop !== undefined && afterTop !== undefined && Math.abs(afterTop - beforeTop) > 2))) {
      return true;
    }
    if (!atBoundary) {
      const targetLine = view.state.doc.line(currentLine.number + direction);
      const targetPos = Math.min(targetLine.to, targetLine.from + col);
      view.dispatch({ selection: { anchor: targetPos, head: targetPos }, scrollIntoView: true });
      return true;
    }
    let next = this.activeIndex + direction;
    if (
      next > 0
      && next < this.blocks.length
      && this.blocks[next].type === 'space'
      && this.blocks[next - 1].type !== 'space'
      && next + direction >= 0
      && next + direction < this.blocks.length
    ) {
      next += direction;
    }
    if (next < 0 || next >= this.blocks.length) return false;

    const targetRaw = this.blocks[next].raw;
    const ending = targetRaw.match(/\r?\n$/)?.[0] || '';
    const targetDoc = ending ? targetRaw.slice(0, -ending.length) : targetRaw;
    let targetOffset = 0;
    if (direction < 0) {
      const lastNl = targetDoc.lastIndexOf('\n');
      const lastStart = lastNl < 0 ? 0 : lastNl + 1;
      targetOffset = Math.min(targetDoc.length, lastStart + col);
    } else {
      const firstNl = targetDoc.indexOf('\n');
      const firstEnd = firstNl < 0 ? targetDoc.length : firstNl;
      targetOffset = Math.min(firstEnd, col);
    }
    this.activate(next, true, targetOffset);
    return true;
  }

  // ==> Section 2 - Block Operations, Turn Into And Selection <==
  // Lines change height while editing (a paragraph turned into a heading), so realign on every hover frame rather than once.
  scheduleAlignControls(shell) {
    if (shell.alignFrame) return;
    shell.alignFrame = requestAnimationFrame(() => {
      shell.alignFrame = 0;
      if (shell.isConnected) this.alignControls(shell);
    });
  }

  alignControls(shell) {
    const controls = shell.querySelector(':scope > .hybrid-block-controls');
    const activeItemLine = shell.classList.contains('active') && shell.classList.contains('list-block')
      ? shell.querySelector('.cm-line.hybrid-active-item')
      : null;
    const content = activeItemLine || shell.querySelector(':scope > .hybrid-preview, :scope > .hybrid-source');
    const lineCenter = firstLineCenter(content);
    const container = controls?.offsetParent;
    if (!controls || lineCenter === null || !container) return;
    const offset = lineCenter - container.getBoundingClientRect().top - controls.offsetHeight / 2;
    controls.style.top = `${Math.round(offset * 2) / 2}px`;
  }

  controls(index) {
    const controls = document.createElement('div');
    controls.className = 'hybrid-block-controls';
    const drag = document.createElement('button');
    setButtonIcon(drag, 'drag_indicator', `Drag Block ${index + 1}`);
    drag.classList.add('block-handle');
    drag.onclick = event => {
      const liveIndex = Number(controls.parentElement?.dataset.block ?? index);
      if (this.suppressNextClick) { this.suppressNextClick = false; return; }
      const range = this.blockUnitRange(liveIndex);
      if (!range) return;
      if (event.shiftKey) {
        event.preventDefault();
        this.extendSelection(range[1], range[0]);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        this.toggleBlockUnits(range[0], range[1]);
        return;
      }
      event.preventDefault();
      drag.focus({ preventScroll: true });
    };
    drag.addEventListener('pointerdown', event => this.dragStart(event, Number(controls.parentElement?.dataset.block ?? index), drag));
    drag.addEventListener('pointermove', event => this.dragMove(event));
    drag.addEventListener('pointerup', event => this.dragEnd(event, drag, true));
    drag.addEventListener('pointercancel', event => this.dragEnd(event, drag, false));

    const add = document.createElement('button');
    setButtonIcon(add, 'add', `Insert After Block ${index + 1}`);
    add.onclick = () => this.showInsertMenu(controls.parentElement, Number(controls.parentElement?.dataset.block ?? index));

    const actions = document.createElement('button');
    setButtonIcon(actions, 'more_horiz', `Block ${index + 1} Actions`);
    actions.setAttribute('aria-haspopup', 'menu');
    actions.onclick = () => {
      const liveIndex = Number(controls.parentElement?.dataset.block ?? index);
      const existing = controls.querySelector('.hybrid-action-menu');
      if (existing) { this.closeMenus(); return; }
      this.closeMenus();
      const menu = document.createElement('div');
      menu.className = 'hybrid-action-menu';
      menu.role = 'menu';

      const appendAction = (icon, label, disabled, onClick) => {
        const button = document.createElement('button');
        setMenuItemLabel(button, icon, label);
        button.role = 'menuitem';
        button.disabled = disabled;
        button.onclick = onClick;
        menu.append(button);
        return button;
      };

      appendAction('up', 'Move Up', liveIndex === 0, () => { this.closeMenus(); this.blockAction(liveIndex, 'up'); });
      appendAction('down', 'Move Down', liveIndex === this.blocks.length - 1, () => { this.closeMenus(); this.blockAction(liveIndex, 'down'); });

      const turnTrigger = appendAction('paragraph', 'Turn Into ▸', this.blocks[liveIndex]?.type === 'space', () => {
        const sub = menu.querySelector('.hybrid-turn-menu');
        if (sub) { sub.remove(); return; }
        openTurnSubmenu();
      });
      turnTrigger.replaceChildren(createIcon('edit'), document.createTextNode('Turn Into ▸'));
      const openTurnSubmenu = () => {
        if (turnTrigger.disabled || menu.querySelector('.hybrid-turn-menu')) return;
        const sub = document.createElement('div');
        sub.className = 'block-dropdown-menu hybrid-turn-menu';
        sub.setAttribute('role', 'menu');
        const filterInput = this.attachMenuFilter(sub, 'Filter Turn Into Blocks', subMenuItems => {
          sub.dataset.hasMatches = String(subMenuItems.some(btn => !btn.hidden));
        });
        const format = this.callbacks.getFormatFilter?.() ?? null;
        for (const [key, label] of turnIntoChoices) {
          if (!isFormatFeatureVisible(format, key)) continue;
          const opt = document.createElement('button');
          opt.type = 'button';
          opt.className = 'block-menu-item';
          opt.setAttribute('role', 'menuitem');
          setMenuItemLabel(opt, key, label);
          const meta = hybridBlockItems.find(item => item.key === key || item.label === label);
          opt.dataset.filterText = `${label} ${(meta?.aliases || []).join(' ')}`.toLowerCase();
          opt.onclick = () => {
            this.closeMenus();
            const selectedEntries = this.selectedIndices.size > 0 ? this.selectedTopUnits().filter(({ unit: entry }) => entry.type !== 'space') : [];
            if (selectedEntries.length > 1) this.turnIntoSelected(selectedEntries, key);
            else if (selectedEntries.length === 1) this.turnIntoItemOrBlock(selectedEntries[0].unit, key, false);
            else this.turnIntoBlock(liveIndex, key);
          };
          sub.append(opt);
          if (key === 'callout') {
            this.attachCalloutMenuSupport(sub, opt, {
              getQuery: () => filterInput.value,
              onSelectType: ct => { this.closeMenus(); this.turnIntoBlock(liveIndex, `callout:${ct}`); },
            });
          } else {
            opt.addEventListener('pointerenter', () => this.closeCalloutSubmenu());
          }
        }
        menu.append(sub);
        filterInput.focus({ preventScroll: true });
      };

      // With blocks selected and this block among them, presets apply to the selection.
      const presetBlock = this.blocks[liveIndex];
      const selected = this.selectedTopUnits().map(entry => entry.unit);
      const inSelection = presetBlock && selected.some(unit => unit.start < presetBlock.end && unit.end > presetBlock.start);
      const presetRequest = this.stylePresetRequest(inSelection ? selected : [presetBlock ? { kind: 'block', type: presetBlock.type, start: presetBlock.start, end: presetBlock.end } : null]);
      if (presetRequest) {
        appendAction('presets', 'Style Presets…', false, () => {
          const rect = actions.getBoundingClientRect();
          this.closeMenus();
          this.callbacks.onStylePresets({ ...presetRequest, x: rect.left, y: rect.bottom + 4 });
        });
      }
      if (presetBlock && presetBlock.type !== 'space') {
        appendAction('viewSource', 'View In Source', false, () => {
          const { start } = this.blocks[liveIndex];
          this.closeMenus();
          this.callbacks.onViewInSource?.({ from: start, to: start });
        });
      }
      appendAction('duplicate', 'Duplicate', false, () => { this.closeMenus(); this.blockAction(liveIndex, 'duplicate'); });
      appendAction('delete', 'Delete', false, () => { this.closeMenus(); this.blockAction(liveIndex, 'delete'); });

      menu.onkeydown = event => {
        const sub = menu.querySelector('.hybrid-turn-menu');
        if (event.key === 'Escape') { event.stopPropagation(); this.closeMenus(); actions.focus(); return; }
        const scope = sub && sub.contains(event.target) ? sub : menu;
        const buttons = [...scope.querySelectorAll('button:not(:disabled)')].filter(btn => !btn.hidden);
        if (['ArrowDown', 'ArrowUp'].includes(event.key) && buttons.length) {
          event.preventDefault();
          event.stopPropagation();
          if (sub && scope === sub) {
            const nextIdx = (this.highlightedMenuIndex(sub) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
            this.setMenuHighlight(sub, nextIdx);
          } else {
            buttons[(buttons.indexOf(document.activeElement) + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length].focus();
          }
        } else if (event.key === 'Enter' && sub && scope === sub && event.target.matches('.block-menu-filter') && buttons.length) {
          event.preventDefault();
          event.stopPropagation();
          (sub.querySelector('button.selected:not(:disabled)') || buttons[0]).click();
        }
      };
      menu.onfocusout = event => { if (event.relatedTarget && !menu.contains(event.relatedTarget) && !this.calloutSubmenu?.contains(event.relatedTarget)) this.closeMenus(); };
      controls.append(menu);
      menu.querySelector('button:not(:disabled)')?.focus();
    };
    controls.append(drag, add, actions);
    return controls;
  }

  attachMenuFilter(menu, ariaLabel, onUpdate) {
    const input = document.createElement('input');
    input.type = 'search';
    input.className = 'block-menu-filter';
    input.placeholder = 'Filter…';
    input.setAttribute('aria-label', ariaLabel);
    input.spellcheck = false;
    input.onkeydown = event => {
      if (event.key === 'Enter' && !event.isComposing) {
        const active = menu.querySelector('button.selected:not(:disabled)') || [...menu.querySelectorAll('button:not(:disabled)')].find(b => !b.hidden);
        if (active) {
          event.preventDefault();
          event.stopPropagation();
          active.click();
        }
      }
    };
    const empty = document.createElement('div');
    empty.className = 'block-menu-empty';
    empty.textContent = 'No Matching Blocks';
    empty.hidden = true;
    input.oninput = () => {
      const needle = input.value.trim().toLowerCase();
      const buttons = [...menu.querySelectorAll('button.block-menu-item, button[role="menuitem"]')];
      let anyVisible = false;
      if (needle) this.closeCalloutSubmenu();
      for (const caret of menu.querySelectorAll('.block-menu-submenu-caret')) caret.hidden = Boolean(needle);
      for (const btn of buttons) {
        const hay = btn.dataset.filterText || btn.textContent.toLowerCase();
        const show = btn.dataset.calloutPromo === 'true'
          ? Boolean(needle) && hay.includes(needle)
          : (!needle || hay.includes(needle));
        btn.hidden = !show;
        if (show) anyVisible = true;
      }
      empty.hidden = anyVisible;
      menu.append(empty);
      this.setMenuHighlight(menu, 0);
      onUpdate?.(buttons);
    };
    menu.append(input);
    return input;
  }

  highlightedMenuIndex(menu) {
    const visible = [...menu.querySelectorAll('button:not(:disabled)')].filter(btn => !btn.hidden);
    const idx = visible.findIndex(btn => btn.classList.contains('selected'));
    return idx >= 0 ? idx : 0;
  }

  setMenuHighlight(menu, index) {
    const visible = [...menu.querySelectorAll('button:not(:disabled)')].filter(btn => !btn.hidden);
    for (const btn of menu.querySelectorAll('button')) btn.classList.remove('selected');
    if (!visible.length) return;
    const clamped = ((index % visible.length) + visible.length) % visible.length;
    visible[clamped].classList.add('selected');
    visible[clamped].scrollIntoView({ block: 'nearest' });
  }

  turnIntoBlock(index, targetType, forceFocus = false) {
    if (this.readonly || index < 0 || index >= this.blocks.length) return false;
    const block = this.blocks[index];
    const nextRaw = convertMarkdownBlock(block.raw, targetType);
    if (nextRaw === block.raw) return false;
    this.remember(true);
    const shouldFocus = forceFocus || this.activeIndex === index;
    this.body = this.body.slice(0, block.start) + nextRaw + this.body.slice(block.end);
    this.render(shouldFocus ? block.start : null, shouldFocus);
    this.onChange();
    return true;
  }

  turnIntoItemOrBlock(unit, targetType, focusResult = true) {
    if (this.readonly || !unit || unit.type === 'space') return false;
    const block = this.blocks[unit.blockIndex];
    if (!block) return false;
    const savedScrollTop = this.scroller.scrollTop;
    if (unit.kind !== 'listItem' || this.groupCoversWholeBlock(unit.blockIndex, [unit])) {
      const convertedRaw = convertMarkdownBlock(block.raw, targetType);
      this.remember(true, { blockAction: !focusResult });
      this.clearMultiSelection(false);
      if (convertedRaw === block.raw) {
        if (!focusResult) {
          const idx = this.units.findIndex(entry => entry.type !== 'space' && entry.start >= block.start && entry.start < block.end);
          if (idx >= 0) this.selectBlock(idx, { scroll: false });
        }
        return false;
      }
      const shouldFocus = focusResult || this.activeIndex === unit.blockIndex;
      this.body = this.body.slice(0, block.start) + convertedRaw + this.body.slice(block.end);
      this.render(shouldFocus ? block.start : null, shouldFocus, null, { preserveScroll: !focusResult });
      if (!focusResult) {
        this.selectNonSpaceInRange(block.start, block.start + convertedRaw.length, { scroll: false });
        this.scroller.scrollTop = savedScrollTop;
      }
      this.onChange();
      return true;
    }
    const dedent = unit.indent > 0
      ? unit.raw.split(/\r?\n/).map(line => line.replace(new RegExp(`^[ \\t]{1,${unit.indent}}`), '')).join(this.newline)
      : unit.raw;
    const converted = convertMarkdownBlock(dedent, targetType).replace(/\r?\n$/, '');
    if (!converted || converted === dedent.replace(/\r?\n$/, '')) return false;
    this.remember(true, { blockAction: !focusResult });
    const hadTrailingEol = /\r?\n$/.test(this.body);
    const beforeInBlock = this.body.slice(block.start, unit.start).replace(/\r?\n$/, '');
    const afterInBlock = this.body.slice(unit.end, block.end).replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    const middlePieces = [beforeInBlock, converted, afterInBlock].filter(Boolean);
    const blockEol = block.raw.match(/\r?\n$/)?.[0] || '';
    const replacement = middlePieces.join(this.newline.repeat(2)) + blockEol;
    const prefixInBlock = beforeInBlock ? beforeInBlock + this.newline.repeat(2) : '';
    const targetOffset = block.start + prefixInBlock.length;
    let nextBody = this.body.slice(0, block.start) + replacement + this.body.slice(block.end);
    if (!hadTrailingEol && block.end === this.body.length) nextBody = nextBody.replace(/\r?\n$/, '');
    else if (hadTrailingEol && nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
    this.clearMultiSelection(false);
    this.body = nextBody;
    this.render(focusResult ? targetOffset : null, focusResult, null, { preserveScroll: !focusResult });
    if (!focusResult) {
      this.selectNonSpaceInRange(targetOffset, targetOffset + converted.length, { scroll: false });
      this.scroller.scrollTop = savedScrollTop;
    }
    this.onChange();
    return true;
  }

  turnIntoSelected(selectedEntries, targetType) {
    if (this.readonly || !selectedEntries?.length) return false;
    const savedScrollTop = this.scroller.scrollTop;
    this.remember(true, { blockAction: true });
    const hadTrailingEol = /\r?\n$/.test(this.body);

    if (targetType === 'codeBlock') {
      const topUnits = selectedEntries
        .map(entry => entry.unit ? entry : null)
        .filter(entry => entry && entry.unit.type !== 'space')
        .sort((a, b) => a.unit.start - b.unit.start);
      if (!topUnits.length) return false;
      const isContiguousWhole = topUnits.every((entry, idx) => {
        if (entry.unit.kind === 'listItem' && !this.groupCoversWholeBlock(entry.unit.blockIndex, topUnits.filter(e => e.unit.blockIndex === entry.unit.blockIndex).map(e => e.unit))) {
          return false;
        }
        if (idx === 0) return true;
        const prev = topUnits[idx - 1].unit;
        for (let b = prev.blockIndex + 1; b < entry.unit.blockIndex; b++) {
          if (this.blocks[b]?.type !== 'space') return false;
        }
        return true;
      });
      let nextBody;
      let rangeStart = 0;
      let rangeEnd = 0;
      if (isContiguousWhole) {
        const firstBlock = this.blocks[topUnits[0].unit.blockIndex];
        const lastBlock = this.blocks[topUnits.at(-1).unit.blockIndex];
        const rawSlice = this.body.slice(firstBlock.start, lastBlock.end).replace(/(?:\r?\n)+$/, '');
        const fence = codeFenceFor(rawSlice);
        const fenced = [fence, rawSlice, fence].join(this.newline);
        const tail = this.body.slice(lastBlock.end);
        const needTrailingNl = !tail && hadTrailingEol;
        rangeStart = firstBlock.start;
        rangeEnd = rangeStart + fenced.length;
        nextBody = this.body.slice(0, firstBlock.start) + fenced + (tail ? this.newline.repeat(2) + tail.replace(/^\r?\n+/, '') : (needTrailingNl ? this.newline : ''));
      } else {
        const { movedRaws, removeSet, partialMap } = this.extractUnitSelections(topUnits);
        const insertPos = topUnits[0].unit.start;
        const beforePieces = [];
        const afterPieces = [];
        for (let i = 0; i < this.blocks.length; i++) {
          if (removeSet.has(i)) continue;
          const text = partialMap.has(i) ? partialMap.get(i) : this.blocks[i].raw;
          if (partialMap.has(i) && !text.trim()) continue;
          if (this.blocks[i].start < insertPos) beforePieces.push(text);
          else afterPieces.push(text);
        }
        const remainingBefore = beforePieces.join('');
        const remainingAfter = afterPieces.join('');
        const fenced = combineBlocksAsCodeBlock(movedRaws, this.newline);
        const prefixAndFenced = this.joinBlocks([remainingBefore, fenced].filter(Boolean));
        rangeStart = remainingBefore ? prefixAndFenced.length - fenced.length : 0;
        rangeEnd = prefixAndFenced.length;
        nextBody = this.joinBlocks([remainingBefore, fenced, remainingAfter].filter(Boolean));
        if (hadTrailingEol && nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
      }
      this.clearMultiSelection(false);
      this.body = nextBody;
      this.render(null, false, null, { preserveScroll: true });
      this.selectNonSpaceInRange(rangeStart, rangeEnd, { scroll: false });
      this.scroller.scrollTop = savedScrollTop;
      this.onChange();
      return true;
    }

    const listTarget = targetType === 'bulletList' || targetType === 'orderedList' || targetType === 'taskList';
    const byBlock = new Map();
    for (const { unit } of selectedEntries) {
      if (unit.type === 'space') continue;
      if (!byBlock.has(unit.blockIndex)) byBlock.set(unit.blockIndex, []);
      byBlock.get(unit.blockIndex).push(unit);
    }

    const pieces = [];
    for (let i = 0; i < this.blocks.length; i++) {
      const block = this.blocks[i];
      if (!byBlock.has(i)) {
        if (block.type !== 'space') pieces.push({ raw: block.raw.replace(/(?:\r?\n)+$/, ''), converted: false, isList: false });
        continue;
      }
      const group = byBlock.get(i).sort((a, b) => a.start - b.start);
      const isWholeBlock = group[0].kind !== 'listItem' || this.groupCoversWholeBlock(i, group);
      if (isWholeBlock) {
        const converted = convertMarkdownBlock(block.raw, targetType).replace(/(?:\r?\n)+$/, '');
        pieces.push({ raw: converted, converted: true, isList: listTarget });
        continue;
      }
      let cursor = block.start;
      for (const unit of group) {
        const beforeSlice = this.body.slice(cursor, unit.start).replace(/^\r?\n+/, '').replace(/(?:\r?\n)+$/, '');
        if (beforeSlice) pieces.push({ raw: beforeSlice, converted: false, isList: false });
        const dedent = unit.indent > 0
          ? unit.raw.split(/\r?\n/).map(line => line.replace(new RegExp(`^[ \\t]{1,${unit.indent}}`), '')).join(this.newline)
          : unit.raw;
        const converted = convertMarkdownBlock(dedent, targetType).replace(/(?:\r?\n)+$/, '');
        pieces.push({ raw: converted, converted: true, isList: listTarget });
        cursor = unit.end;
      }
      const tailSlice = this.body.slice(cursor, block.end).replace(/^\r?\n+/, '').replace(/(?:\r?\n)+$/, '');
      if (tailSlice) pieces.push({ raw: tailSlice, converted: false, isList: false });
    }

    let nextBody = '';
    let rangeStart = null;
    let rangeEnd = 0;
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if (!piece.raw) continue;
      if (nextBody) {
        const prev = pieces[i - 1];
        const singleJoin = prev?.converted && piece.converted && piece.isList;
        nextBody += singleJoin ? this.newline : this.newline.repeat(2);
      }
      const start = nextBody.length;
      nextBody += piece.raw;
      if (piece.converted) {
        if (rangeStart === null) rangeStart = start;
        rangeEnd = nextBody.length;
      }
    }
    if (hadTrailingEol && nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;

    this.clearMultiSelection(false);
    this.body = nextBody;
    this.render(null, false, null, { preserveScroll: true });
    if (rangeStart !== null) this.selectNonSpaceInRange(rangeStart, rangeEnd, { scroll: false });
    this.scroller.scrollTop = savedScrollTop;
    this.onChange();
    return true;
  }

  turnIntoActive(targetType) {
    if (this.activeIndex === null) return false;
    const block = this.blocks[this.activeIndex];
    const headOffset = (block?.start ?? 0) + (this.code ? this.code.state.selection.main.head : 0);
    const unit = this.units[this.unitIndexForOffset(headOffset)];
    return this.turnIntoItemOrBlock(unit || { kind: 'block', blockIndex: this.activeIndex, type: block?.type }, targetType, true);
  }

  openInlineCommandMenu(selFrom, selTo) {
    if (this.readonly || !this.code) return false;
    this.callbacks.onHideBubbleMenu?.();
    const caretCoords = this.code.coordsAtPos(selFrom);
    const activeUnitRect = this.host.querySelector('.hybrid-block.active')?.getBoundingClientRect();
    const anchor = caretCoords || activeUnitRect || { left: 100, top: 100, bottom: 120 };

    this.closeMenus();
    const menu = document.createElement('div');
    menu.className = 'block-dropdown-menu hybrid-turn-menu hybrid-inline-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Format Selection');
    menu.style.visibility = 'hidden';

    const sectionRecords = [];
    const filterInput = this.attachMenuFilter(menu, 'Filter Formatting', () => {
      for (const rec of sectionRecords) {
        rec.title.hidden = !rec.buttons.some(btn => !btn.hidden);
      }
    });
    filterInput.placeholder = 'Filter formatting…';

    const groups = buildInlineCommands({
      format: this.callbacks.getFormatFilter?.() ?? null,
      savedColors: this.callbacks.getSavedColors?.() ?? [],
    });

    for (const group of groups) {
      const title = document.createElement('div');
      title.className = 'block-menu-title';
      title.textContent = group.section;
      menu.append(title);
      const sectionButtons = [];

      for (const item of group.items) {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'block-menu-item';
        option.setAttribute('role', 'menuitem');
        if (item.icon) {
          setMenuItemLabel(option, item.icon, item.label);
        } else if (item.swatch) {
          option.classList.add('block-type-item');
          const dot = document.createElement('span');
          dot.className = 'inline-color-dot';
          dot.style.backgroundColor = item.swatch;
          option.replaceChildren(dot, document.createTextNode(item.label));
        } else if (item.fontFamily) {
          option.textContent = item.label;
          option.style.fontFamily = item.fontFamily;
        } else {
          option.textContent = item.label;
        }
        option.dataset.filterText = [item.label, ...(item.aliases || [])].join(' ').toLowerCase();
        option.onclick = () => {
          const savedScrollTop = this.scroller.scrollTop;
          this.closeMenus();
          this.code?.focus();
          if (this.code) {
            const current = this.code.state.selection.main;
            if (current.from !== selFrom || current.to !== selTo) {
              this.code.dispatch({ selection: { anchor: selFrom, head: selTo } });
            }
          }
          this.callbacks.onInlineCommand?.(item.command, item.value);
          this.scroller.scrollTop = savedScrollTop;
        };
        menu.append(option);
        sectionButtons.push(option);
      }

      sectionRecords.push({ title, buttons: sectionButtons });
    }

    const originalOnInput = filterInput.oninput;
    filterInput.oninput = () => {
      originalOnInput?.();
      const emptyEl = menu.querySelector('.block-menu-empty');
      if (emptyEl) emptyEl.textContent = 'No Matching Commands';
    };

    menu.onkeydown = event => {
      const buttons = [...menu.querySelectorAll('button:not(:disabled)')].filter(btn => !btn.hidden);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenus();
        this.code?.focus();
      } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && buttons.length) {
        event.preventDefault();
        event.stopPropagation();
        const nextIdx = this.highlightedMenuIndex(menu) + (event.key === 'ArrowDown' ? 1 : -1);
        this.setMenuHighlight(menu, nextIdx);
      }
    };
    menu.onfocusout = event => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget)) this.closeMenus();
    };
    const onOutside = event => {
      if (!menu.contains(event.target)) this.closeMenus();
    };
    const timer = setTimeout(() => {
      if (menu.isConnected) document.addEventListener('pointerdown', onOutside);
    }, 0);
    this.activeMenuCleanup = () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', onOutside);
    };

    this.host.append(menu);
    const menuWidth = menu.offsetWidth || 230;
    const menuHeight = menu.offsetHeight || 280;
    const fitsBelow = anchor.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? anchor.bottom + 4 : Math.max(8, anchor.top - menuHeight - 4);
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - menuWidth - 8));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = '';
    this.setMenuHighlight(menu, 0);
    filterInput.focus({ preventScroll: true });
    return true;
  }

  openTurnIntoMenu() {
    if (this.readonly) return false;
    if (this.host.querySelector('.hybrid-turn-standalone, .hybrid-inline-menu')) {
      this.closeMenus();
      this.code?.focus();
      return true;
    }
    const wasEditing = this.activeIndex !== null && Boolean(this.code);
    let unit = null;
    if (wasEditing) {
      const block = this.blocks[this.activeIndex];
      if (!block || block.type === 'space') return false;
      const main = this.code.state.selection.main;
      if (main.from !== main.to && block.type !== 'code') {
        return this.openInlineCommandMenu(main.from, main.to);
      }
      const headOffset = block.start + main.head;
      unit = this.units[this.unitIndexForOffset(headOffset)] || { kind: 'block', blockIndex: this.activeIndex, start: block.start, end: block.end, raw: block.raw, indent: 0, type: block.type };
    } else if (this.selectedIndices.size) {
      const candidate = this.units[this.selectionCursor];
      unit = candidate && candidate.type !== 'space' ? candidate : this.selectedTopUnits().find(({ unit: entry }) => entry.type !== 'space')?.unit || null;
    }
    if (!unit || unit.type === 'space') return false;

    const caretCoords = wasEditing ? this.code?.coordsAtPos(this.code.state.selection.main.head) : null;
    const unitRect = this.unitOwnRect(unit) || this.unitElement(unit)?.getBoundingClientRect() || { left: 100, top: 100, bottom: 120 };
    const anchor = caretCoords ? { left: unitRect.left, top: caretCoords.top, bottom: caretCoords.bottom } : unitRect;

    this.closeMenus();
    const menu = document.createElement('div');
    menu.className = 'block-dropdown-menu hybrid-turn-menu hybrid-turn-standalone';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Turn Into');
    menu.style.visibility = 'hidden';

    const title = document.createElement('div');
    title.className = 'block-menu-title';
    title.textContent = 'Turn Into';
    menu.append(title);
    const filterInput = this.attachMenuFilter(menu, 'Filter Turn Into Blocks');

    const convertByKey = targetKey => {
      this.closeMenus();
      const selectedEntries = !wasEditing ? this.selectedTopUnits().filter(({ unit: entry }) => entry.type !== 'space') : [];
      if (selectedEntries.length > 1) {
        this.turnIntoSelected(selectedEntries, targetKey);
      } else {
        this.turnIntoItemOrBlock(unit, targetKey, wasEditing);
      }
    };

    const format = this.callbacks.getFormatFilter?.() ?? null;
    for (const [key, label] of turnIntoChoices) {
      if (!isFormatFeatureVisible(format, key)) continue;
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'block-menu-item';
      option.setAttribute('role', 'menuitem');
      setMenuItemLabel(option, key, label);
      const meta = hybridBlockItems.find(item => item.key === key || item.label === label);
      option.dataset.filterText = `${label} ${(meta?.aliases || []).join(' ')}`.toLowerCase();
      option.onclick = () => convertByKey(key);
      menu.append(option);
      if (key === 'callout') {
        this.attachCalloutMenuSupport(menu, option, {
          getQuery: () => filterInput.value,
          onSelectType: ct => convertByKey(`callout:${ct}`),
        });
      } else {
        option.addEventListener('pointerenter', () => this.closeCalloutSubmenu());
      }
    }

    menu.onkeydown = event => {
      const buttons = [...menu.querySelectorAll('button:not(:disabled)')].filter(btn => !btn.hidden);
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.closeMenus();
        if (wasEditing) this.code?.focus();
      } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && buttons.length) {
        event.preventDefault();
        event.stopPropagation();
        const nextIdx = this.highlightedMenuIndex(menu) + (event.key === 'ArrowDown' ? 1 : -1);
        this.setMenuHighlight(menu, nextIdx);
      }
    };
    menu.onfocusout = event => {
      if (event.relatedTarget && !menu.contains(event.relatedTarget) && !this.calloutSubmenu?.contains(event.relatedTarget)) this.closeMenus();
    };
    const onOutside = event => {
      if (!menu.contains(event.target) && !this.calloutSubmenu?.contains(event.target)) this.closeMenus();
    };
    const timer = setTimeout(() => {
      if (menu.isConnected) document.addEventListener('pointerdown', onOutside);
    }, 0);
    this.activeMenuCleanup = () => {
      clearTimeout(timer);
      document.removeEventListener('pointerdown', onOutside);
    };

    this.host.append(menu);
    const menuWidth = menu.offsetWidth || 210;
    const menuHeight = menu.offsetHeight || 280;
    const fitsBelow = anchor.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? anchor.bottom + 4 : Math.max(8, anchor.top - menuHeight - 4);
    const left = Math.max(8, Math.min(anchor.left, window.innerWidth - menuWidth - 8));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;
    menu.style.visibility = '';
    this.setMenuHighlight(menu, 0);
    filterInput.focus({ preventScroll: true });
    return true;
  }

  wrapSelected(targetType) {
    const topUnits = this.selectedTopUnits().filter(({ unit }) => unit.type !== 'space');
    if (!topUnits.length || this.readonly) return false;
    this.remember(true);
    const hadTrailingEol = /\r?\n$/.test(this.body);
    const { movedRaws, removeSet, partialMap } = this.extractUnitSelections(topUnits);
    const insertPos = topUnits[0].unit.start;
    const beforePieces = [];
    const afterPieces = [];
    for (let i = 0; i < this.blocks.length; i++) {
      if (removeSet.has(i)) continue;
      const text = partialMap.has(i) ? partialMap.get(i) : this.blocks[i].raw;
      if (partialMap.has(i) && !text.trim()) continue;
      if (this.blocks[i].start < insertPos) beforePieces.push(text);
      else afterPieces.push(text);
    }
    const remainingBefore = beforePieces.join('');
    const remainingAfter = afterPieces.join('');
    // Aligning wraps each block on its own, so every block keeps its own alignment.
    const wrapped = (targetType === 'centerBlock' || targetType === 'rightBlock')
      ? this.joinBlocks(movedRaws.filter(raw => raw.trim()).map(raw => wrapCombinedMarkdown(raw, targetType, this.newline)))
      : wrapCombinedMarkdown(this.joinBlocks(movedRaws), targetType, this.newline);
    const prefixAndWrapped = this.joinBlocks([remainingBefore, wrapped].filter(Boolean));
    const wrapStart = remainingBefore ? prefixAndWrapped.length - wrapped.length : 0;
    const wrapEnd = prefixAndWrapped.length;
    let nextBody = this.joinBlocks([remainingBefore, wrapped, remainingAfter].filter(Boolean));
    if (hadTrailingEol && nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
    this.selectedIndices.clear();
    this.body = nextBody;
    this.render();
    this.selectNonSpaceInRange(wrapStart, wrapEnd);
    this.onChange();
    return true;
  }

  selectNonSpaceInRange(rangeStart, rangeEnd, { scroll = true } = {}) {
    this.selectedIndices.clear();
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (unit.type === 'space' || unit.start < rangeStart || unit.start >= rangeEnd) continue;
      const hasAncestor = [...this.selectedIndices].some(idx => {
        const other = this.units[idx];
        return other && unit.start >= other.start && unit.start < other.end;
      });
      if (!hasAncestor) this.selectedIndices.add(i);
    }
    const sorted = this.selectedUnitIndicesSorted();
    this.selectionAnchor = sorted[0] ?? null;
    this.selectionCursor = sorted.at(-1) ?? null;
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
    if (scroll && this.selectionCursor !== null) this.unitElement(this.units[this.selectionCursor])?.scrollIntoView?.({ block: 'nearest' });
  }

  blockAction(index, action) {
    if (this.readonly) return;
    if (action === 'up' || action === 'down') { this.move(index, index + (action === 'up' ? -1 : 1)); return; }
    this.remember(true);
    const block = this.blocks[index];
    const duplicate = block.type === 'space' ? block.raw + block.raw : this.joinBlocks([block.raw, block.raw]);
    this.body = this.body.slice(0, block.start) + (action === 'duplicate' ? duplicate : '') + this.body.slice(block.end);
    this.render();
    this.onChange();
  }

  showInsertMenu(shell, index) {
    if (this.readonly || shell.querySelector('.hybrid-insert-menu')) return;
    this.closeMenus();
    const menu = document.createElement('div');
    menu.className = 'hybrid-insert-menu';
    menu.setAttribute('role', 'menu');
    const filterInput = this.attachMenuFilter(menu, 'Filter Insert Blocks');
    const insertKey = chosenKey => {
      this.closeMenus();
      if (chosenKey === 'properties') { this.callbacks.onAddProperties?.(); return; }
      const block = this.blocks[index];
      if (chosenKey === 'footnote') {
        this.selectBody({ from: block.start + block.raw.trimEnd().length });
        this.callbacks.onInlineCommand?.('footnote');
        return;
      }
      if (chosenKey === 'image' || chosenKey === 'emoji') {
        this.remember(true);
        const before = this.body.slice(0, block.end);
        const separator = before && !/\r?\n[ \t]*\r?\n$/.test(before) ? (before.endsWith('\n') ? this.newline : this.newline.repeat(2)) : '';
        const offset = before.length + separator.length;
        this.body = before + separator + this.newline.repeat(2) + this.body.slice(block.end);
        this.render(offset, true);
        this.onChange();
        if (chosenKey === 'emoji') this.insertEmojiAt(0, 0);
        else this.callbacks.onInsertImage?.();
        return;
      }
      this.remember(true);
      const before = this.body.slice(0, block.end);
      const separator = before && !/\r?\n[ \t]*\r?\n$/.test(before) ? (before.endsWith('\n') ? this.newline : this.newline.repeat(2)) : '';
      const raw = blockTemplateForKey(chosenKey, this.newline);
      const offset = before.length + separator.length;
      this.body = before + separator + raw + this.newline.repeat(2) + this.body.slice(block.end);
      this.render(offset);
      this.onChange();
    };

    const format = this.callbacks.getFormatFilter?.() ?? null;
    for (const item of hybridBlockItems) {
      if (!isFormatFeatureVisible(format, item.key)) continue;
      const button = document.createElement('button');
      setMenuItemLabel(button, item.key, item.label);
      button.setAttribute('role', 'menuitem');
      button.dataset.filterText = `${item.label} ${item.aliases.join(' ')}`.toLowerCase();
      button.onclick = () => insertKey(item.key);
      menu.append(button);
      if (item.key === 'callout') {
        this.attachCalloutMenuSupport(menu, button, {
          getQuery: () => filterInput.value,
          onSelectType: ct => insertKey(`callout:${ct}`),
        });
      } else {
        button.addEventListener('pointerenter', () => this.closeCalloutSubmenu());
      }
    }
    menu.onkeydown = event => {
      const buttons = [...menu.querySelectorAll('button')].filter(btn => !btn.hidden);
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closeMenus(); this.code?.focus(); }
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && buttons.length) {
        event.preventDefault();
        this.setMenuHighlight(menu, this.highlightedMenuIndex(menu) + (event.key === 'ArrowDown' ? 1 : -1));
      }
    };
    menu.onfocusout = event => { if (event.relatedTarget && !menu.contains(event.relatedTarget) && !this.calloutSubmenu?.contains(event.relatedTarget)) this.closeMenus(); };
    const onOutside = event => { if (!menu.contains(event.target) && !this.calloutSubmenu?.contains(event.target)) this.closeMenus(); };
    const timer = setTimeout(() => { if (menu.isConnected) document.addEventListener('pointerdown', onOutside); }, 0);
    this.activeMenuCleanup = () => { clearTimeout(timer); document.removeEventListener('pointerdown', onOutside); };
    shell.append(menu);
    this.setMenuHighlight(menu, 0);
    setTimeout(() => { if (menu.isConnected) filterInput.focus({ preventScroll: true }); }, 0);
  }

  joinBlocks(blocks) {
    return blocks.reduce((result, raw) => result + (result && !/\r?\n[ \t]*\r?\n$/.test(result) ? (result.endsWith('\n') ? this.newline : this.newline.repeat(2)) : '') + raw, '');
  }

  move(from, to) {
    if (this.readonly || from === to || to < 0 || to >= this.blocks.length) return;
    this.remember(true);
    const blocks = this.blocks.map(block => block.raw);
    const [moved] = blocks.splice(from, 1);
    blocks.splice(to, 0, moved);
    // Only terminate a moved final line when another line follows; do not invent blank separators.
    this.body = blocks.map((raw, index) => index < blocks.length - 1 && !raw.endsWith('\n') ? raw + this.newline : raw).join('');
    this.render();
    this.onChange();
  }

  isExternalInputTarget(target) {
    return target instanceof Element && Boolean(target.closest('input, textarea, select, dialog, .properties-panel, #find-bar, #folder-sidebar, #outline-docked-pane, .drafts-panel, .popup-menu'));
  }

  unitsForBlock(blockIndex) {
    const block = this.blocks[blockIndex];
    if (!block) return [];
    const shell = this.host.children[blockIndex];
    const isList = (block.type === 'list' || block.type === 'taskList') && isListBlockMarkdown(block.raw);
    if (isList && shell) {
      const items = parseMarkdownListItems(block.raw);
      const preview = shell.querySelector('.hybrid-preview');
      const isHydrated = preview && preview.dataset.lazyPreview !== 'true';
      const lisCount = isHydrated ? preview.querySelectorAll('li').length : items.length;
      if (items.length && items.length === lisCount) {
        return items.map(item => ({
          kind: 'listItem',
          blockIndex,
          itemIndex: item.index,
          start: block.start + item.startOffset,
          end: block.start + item.endOffset,
          ownEnd: block.start + item.ownEndOffset,
          offsetInBlock: item.startOffset,
          indent: item.indent,
          startLine: item.startLine,
          ownEndLine: item.ownEndLine,
          raw: this.body.slice(block.start + item.startOffset, block.start + item.endOffset),
          type: 'listItem',
        }));
      }
    }
    return [{
      kind: 'block',
      blockIndex,
      itemIndex: null,
      start: block.start,
      end: block.end,
      ownEnd: block.end,
      offsetInBlock: 0,
      indent: 0,
      startLine: 0,
      ownEndLine: 0,
      raw: block.raw,
      type: block.type,
    }];
  }

  buildUnits() {
    const units = [];
    for (let blockIndex = 0; blockIndex < this.blocks.length; blockIndex++) {
      for (const unit of this.unitsForBlock(blockIndex)) units.push(unit);
    }
    this.units = units;
  }

  updateUnitsForActiveBlock(blockIndex, delta) {
    if (!this.units.length || blockIndex < 0 || blockIndex >= this.blocks.length) {
      this.buildUnits();
      return;
    }
    let startIdx = -1;
    let endIdx = -1;
    for (let i = 0; i < this.units.length; i++) {
      if (this.units[i].blockIndex === blockIndex) {
        if (startIdx < 0) startIdx = i;
        endIdx = i + 1;
      } else if (endIdx >= 0) {
        break;
      }
    }
    if (startIdx < 0) {
      this.buildUnits();
      return;
    }
    if (delta) {
      for (let i = endIdx; i < this.units.length; i++) {
        this.units[i].start += delta;
        this.units[i].end += delta;
        this.units[i].ownEnd += delta;
      }
    }
    const replacement = this.unitsForBlock(blockIndex);
    this.units.splice(startIdx, endIdx - startIdx, ...replacement);
  }

  unitIndexForOffset(offset) {
    let best = -1;
    for (let index = 0; index < this.units.length; index++) {
      const unit = this.units[index];
      if (offset >= unit.start && (offset < unit.end || (offset === unit.end && index === this.units.length - 1))) {
        best = index;
      }
    }
    if (best >= 0) return best;
    return this.units.length ? Math.max(0, this.units.length - 1) : -1;
  }

  blockUnitRange(blockIndex) {
    const indices = [];
    for (let index = 0; index < this.units.length; index++) {
      if (this.units[index].blockIndex === blockIndex) indices.push(index);
    }
    return indices.length ? [indices[0], indices.at(-1)] : null;
  }

  unitElement(unit) {
    if (!unit) return null;
    const shell = this.host.children[unit.blockIndex];
    if (!shell) return null;
    if (unit.kind !== 'listItem') return shell;
    return shell.querySelectorAll('.hybrid-preview li')[unit.itemIndex] || shell;
  }

  unitOwnRect(unit) {
    const element = this.unitElement(unit);
    if (!element) return null;
    const outer = element.getBoundingClientRect();
    if (unit.kind !== 'listItem') return outer;
    let top = Infinity;
    let bottom = -Infinity;
    const visit = container => {
      for (const child of container.children) {
        if (child.matches('ul, ol')) continue;
        if (child.tagName === 'DIV' && child.querySelector(':scope > ul, :scope > ol')) {
          visit(child);
          continue;
        }
        const rect = child.getBoundingClientRect();
        if (rect.height > 0) {
          top = Math.min(top, rect.top);
          bottom = Math.max(bottom, rect.bottom);
        }
      }
    };
    visit(element);
    if (!Number.isFinite(top)) return outer;
    return { left: outer.left, right: outer.right, top, bottom, width: outer.width, height: bottom - top };
  }

  selectedTopUnits() {
    const raw = [...this.selectedIndices]
      .filter(index => index >= 0 && index < this.units.length)
      .sort((a, b) => a - b)
      .map(index => ({ index, unit: this.units[index] }));
    return raw.filter(entry => !raw.some(other =>
      other !== entry
      && entry.unit.start >= other.unit.start
      && entry.unit.start < other.unit.end,
    ));
  }

  toggleBlockUnits(firstIndex, lastIndex) {
    this.selectionAnchor = firstIndex;
    this.selectionCursor = lastIndex;
    let anySelected = false;
    for (let index = firstIndex; index <= lastIndex; index++) {
      if (this.selectedIndices.has(index)) { anySelected = true; break; }
    }
    for (let index = firstIndex; index <= lastIndex; index++) {
      if (anySelected) this.selectedIndices.delete(index);
      else this.selectedIndices.add(index);
    }
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
  }

  selectBlock(index, { scroll = true } = {}) {
    if (!this.units.length) return;
    const clamped = Math.max(0, Math.min(index, this.units.length - 1));
    this.selectedIndices = new Set([clamped]);
    this.selectionAnchor = clamped;
    this.selectionCursor = clamped;
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.hybrid-block-controls > button.block-handle')) {
      document.activeElement.blur();
    }
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
    if (scroll) this.unitElement(this.units[clamped])?.scrollIntoView?.({ block: 'nearest' });
  }

  selectBlockUnitRange(firstIndex, lastIndex = firstIndex, { scroll = true } = {}) {
    if (!this.units.length) return;
    const start = Math.max(0, Math.min(firstIndex, this.units.length - 1));
    const end = Math.max(start, Math.min(lastIndex, this.units.length - 1));
    if (start === end) { this.selectBlock(start, { scroll }); return; }
    this.selectedIndices = new Set();
    for (let index = start; index <= end; index++) this.selectedIndices.add(index);
    this.selectionAnchor = start;
    this.selectionCursor = start;
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest('.hybrid-block-controls > button.block-handle')) {
      document.activeElement.blur();
    }
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
    if (scroll) this.unitElement(this.units[start])?.scrollIntoView?.({ block: 'nearest' });
  }

  stepBlockSelection(direction, extend = false) {
    if (!this.units.length) return;
    const sorted = this.selectedUnitIndicesSorted();
    const cursor = this.selectionCursor ?? (direction < 0 ? sorted[0] : sorted.at(-1)) ?? 0;
    const hasContent = this.units.some(unit => unit.type !== 'space');
    let next = cursor + direction;
    while (next >= 0 && next < this.units.length && hasContent && this.units[next].type === 'space') {
      next += direction;
    }
    if (next < 0 || next >= this.units.length) return;
    if (extend) {
      this.selectionCursor = next;
      this.extendSelection(next);
      this.unitElement(this.units[next])?.scrollIntoView?.({ block: 'nearest' });
    } else {
      this.selectBlock(next);
    }
  }

  enterSelectedBlock() {
    if (this.readonly) return;
    const target = this.selectionCursor ?? this.selectedUnitIndicesSorted()[0] ?? 0;
    const unit = this.units[target];
    this.clearMultiSelection();
    if (!unit) return;
    this.activate(unit.blockIndex, true, unit.offsetInBlock || 0);
  }

  extendSelection(targetIndex, fallbackAnchor = null) {
    if (targetIndex < 0 || targetIndex >= this.units.length) return;
    const anchor = this.selectionAnchor ?? fallbackAnchor ?? targetIndex;
    this.selectionAnchor = anchor;
    this.selectionCursor = targetIndex;
    const [from, to] = [Math.min(anchor, targetIndex), Math.max(anchor, targetIndex)];
    this.selectedIndices.clear();
    let hasContent = false;
    for (let i = from; i <= to; i++) {
      if (this.units[i]?.type !== 'space') hasContent = true;
    }
    for (let i = from; i <= to; i++) {
      const candidate = this.units[i];
      if (!candidate || (hasContent && candidate.type === 'space')) continue;
      const hasAncestor = this.units.slice(from, i).some(earlier =>
        candidate.start >= earlier.start && candidate.start < earlier.end,
      );
      if (!hasAncestor) this.selectedIndices.add(i);
    }
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
  }

  toggleSelection(targetIndex) {
    if (targetIndex < 0 || targetIndex >= this.units.length) return;
    this.selectionAnchor = targetIndex;
    this.selectionCursor = targetIndex;
    if (this.selectedIndices.has(targetIndex)) this.selectedIndices.delete(targetIndex);
    else this.selectedIndices.add(targetIndex);
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
  }

  clearMultiSelection(sync = true) {
    if (!this.selectedIndices.size && this.selectionAnchor === null && this.selectionCursor === null) return;
    this.selectedIndices.clear();
    this.selectionAnchor = null;
    this.selectionCursor = null;
    if (this.wrapMenu) this.wrapMenu.hidden = true;
    if (sync) this.syncSelectionUI();
  }

  syncSelectionUI() {
    this.onSelection();
    for (const shell of this.host.children) {
      shell.classList.remove('multi-selected');
      for (const li of shell.querySelectorAll('.hybrid-preview li.block-multi-selected')) {
        li.classList.remove('block-multi-selected');
      }
    }
    const topUnits = this.selectedTopUnits();
    for (const { unit } of topUnits) {
      const element = this.unitElement(unit);
      if (!element) continue;
      if (unit.kind === 'listItem') element.classList.add('block-multi-selected');
      else element.classList.add('multi-selected');
    }
    const count = topUnits.length;
    this.multiBar.hidden = count === 0 || this.readonly;
    if (!this.multiBar.hidden) {
      this.multiCount.textContent = `${count} ${count === 1 ? 'Block' : 'Blocks'}`;
      this.presetsButton.hidden = !this.stylePresetRequest(topUnits.map(entry => entry.unit));
      this.positionMultiBar();
    } else if (this.wrapMenu) {
      this.wrapMenu.hidden = true;
    }
  }

  positionMultiBar() {
    if (this.multiBar.hidden) return;
    const hostRect = this.scroller.getBoundingClientRect();
    const width = this.multiBar.offsetWidth || 280;
    const left = Math.max(8, Math.min(hostRect.left + hostRect.width / 2 - width / 2, window.innerWidth - width - 8));
    const top = Math.max(hostRect.top + 8, Math.min(hostRect.bottom - 48, window.innerHeight - 52));
    this.multiBar.style.left = `${Math.round(left)}px`;
    this.multiBar.style.top = `${Math.round(top)}px`;
  }

  hostPointerDown(event) {
    if (this.readonly || event.button !== 0) return;
    if (event.target.closest?.('.hybrid-block-controls, .hybrid-insert-menu, .hybrid-action-menu, .hybrid-turn-menu, .hybrid-slash-menu, .multi-block-bar, .properties-panel, .cm-editor, summary, button, input, select, a')) return;
    const hostRect = this.scroller.getBoundingClientRect();
    const firstPreview = this.host.querySelector('.hybrid-block:not(.blank-block) > :is(.hybrid-preview, .hybrid-source)');
    const firstLeft = firstPreview ? firstPreview.getBoundingClientRect().left : NaN;
    const previewLeft = Number.isFinite(firstLeft) ? firstLeft : hostRect.left + 108;
    const shells = [...this.host.children];
    const lastShell = shells.at(-1);
    const lastBottom = lastShell ? lastShell.getBoundingClientRect().bottom : hostRect.top;
    const inLeftGutter = event.clientX < previewLeft - 4 && event.clientX >= hostRect.left;
    const belowLastBlock = event.clientY > lastBottom + 4;
    if (!inLeftGutter && !belowLastBlock) {
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) this.clearMultiSelection();
      return;
    }
    this.marqueeState = {
      startX: event.clientX,
      startY: event.clientY,
      belowLastBlock,
      active: false,
      baseSelected: new Set((event.ctrlKey || event.metaKey) ? this.selectedIndices : []),
    };
  }

  marqueeMove(event) {
    if (!this.marqueeState) return;
    if (!this.marqueeState.active) {
      if (Math.hypot(event.clientX - this.marqueeState.startX, event.clientY - this.marqueeState.startY) < 6) return;
      this.marqueeState.active = true;
      this.closeMenus();
    }
    const left = Math.min(this.marqueeState.startX, event.clientX);
    const top = Math.min(this.marqueeState.startY, event.clientY);
    const right = Math.max(this.marqueeState.startX, event.clientX);
    const bottom = Math.max(this.marqueeState.startY, event.clientY);
    Object.assign(this.marquee.style, {
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      width: `${Math.round(right - left)}px`,
      height: `${Math.round(bottom - top)}px`,
    });
    this.marquee.hidden = false;

    const rawHits = [];
    this.units.forEach((unit, index) => {
      const rect = this.unitOwnRect(unit);
      if (rect && rect.height && rect.bottom >= top && rect.top <= bottom) rawHits.push(index);
    });
    const hasContent = rawHits.some(index => this.units[index]?.type !== 'space');
    const next = new Set(this.marqueeState.baseSelected);
    for (const index of rawHits) {
      const unit = this.units[index];
      if (hasContent && unit?.type === 'space') continue;
      const coveredByAncestor = [...next].some(otherIdx => {
        const other = this.units[otherIdx];
        return other && unit.start >= other.start && unit.start < other.end;
      });
      if (!coveredByAncestor) next.add(index);
    }
    this.selectedIndices = next;
    if (this.code?.hasFocus) this.code.contentDOM.blur();
    this.syncSelectionUI();
  }

  marqueeEnd() {
    if (!this.marqueeState) return;
    const { active, belowLastBlock } = this.marqueeState;
    this.marqueeState = null;
    this.marquee.hidden = true;
    if (active) {
      this.suppressNextClick = true;
      const sorted = this.selectedUnitIndicesSorted();
      this.selectionAnchor = sorted[0] ?? null;
      this.selectionCursor = sorted.at(-1) ?? null;
      return;
    }
    if (belowLastBlock) {
      this.clearMultiSelection(false);
      const lastIndex = this.blocks.length - 1;
      const last = this.blocks[lastIndex];
      if (!last || !last.raw.trim()) {
        this.activate(Math.max(0, lastIndex), true, 0);
        return;
      }
      this.remember(true);
      const ending = last.raw.endsWith('\n') ? '' : this.newline;
      const offset = this.body.length + ending.length + this.newline.length;
      this.body = this.body + ending + this.newline;
      this.render(offset, true, 0);
      this.onChange();
    }
  }

  selectedUnitIndicesSorted() {
    return [...this.selectedIndices].filter(i => i >= 0 && i < this.units.length).sort((a, b) => a - b);
  }

  selectedBlockIndicesSorted() {
    return [...new Set(this.selectedTopUnits().map(({ unit }) => unit.blockIndex))].sort((a, b) => a - b);
  }

  groupCoversWholeBlock(blockIndex, topUnitsInBlock) {
    const blockUnits = this.units.filter(u => u.blockIndex === blockIndex);
    if (!blockUnits.length) return false;
    if (topUnitsInBlock.some(unit => unit.kind === 'block')) return true;
    const minIndent = Math.min(...blockUnits.map(unit => unit.indent));
    const rootUnits = blockUnits.filter(unit => unit.indent === minIndent);
    const covered = new Set(topUnitsInBlock.map(unit => unit.itemIndex));
    return rootUnits.every(unit => covered.has(unit.itemIndex));
  }

  findSiblingListPartner(unitIndex, direction, excludedEndOffset = null) {
    const unit = this.units[unitIndex];
    if (!unit || unit.kind !== 'listItem') return -1;
    const enclosing = [...this.units].reverse().find(other =>
      other.blockIndex === unit.blockIndex
      && other !== unit
      && other.start <= unit.start
      && other.end >= unit.end,
    );
    let candidate = unitIndex + direction;
    while (candidate >= 0 && candidate < this.units.length) {
      const other = this.units[candidate];
      if (other.blockIndex !== unit.blockIndex) break;
      if (enclosing && (other.start < enclosing.start || other.end > enclosing.end)) break;
      if (other.indent < unit.indent) break;
      if (other.indent === unit.indent) {
        if (excludedEndOffset === null || other.start >= excludedEndOffset || other.end <= unit.start) return candidate;
      }
      candidate += direction;
    }
    return -1;
  }

  swapByteSpans(firstStart, firstEnd, secondStart, secondEnd) {
    const rawFirst = this.body.slice(firstStart, firstEnd);
    const rawSecond = this.body.slice(secondStart, secondEnd);
    const gap = this.body.slice(firstEnd, secondStart);
    const secondEol = rawSecond.match(/\r?\n$/)?.[0] || '';
    const firstEol = rawFirst.match(/\r?\n$/)?.[0] || '';
    const bodyFirst = firstEol ? rawFirst.slice(0, -firstEol.length) : rawFirst;
    const bodySecond = secondEol ? rawSecond.slice(0, -secondEol.length) : rawSecond;
    const sep = firstEol || secondEol || this.newline;
    const replacement = bodySecond + sep + gap + bodyFirst + secondEol;
    return {
      nextBody: this.body.slice(0, firstStart) + replacement + this.body.slice(secondEnd),
      newFirstStart: firstStart,
      newSecondStart: firstStart + bodySecond.length + sep.length + gap.length,
      replacementLength: replacement.length,
    };
  }

  extractWithSingleSeparators(indices) {
    const removeSet = new Set(indices);
    const movedRaws = indices.map(i => this.blocks[i].raw);
    for (const index of indices) {
      if (this.blocks[index].type !== 'space' && index + 1 < this.blocks.length && !removeSet.has(index + 1) && this.blocks[index + 1].type === 'space') {
        removeSet.add(index + 1);
      }
    }
    return { movedRaws, removeSet };
  }

  removeRangesFromText(rawText, relRanges) {
    const sorted = [...relRanges].sort((a, b) => b[0] - a[0]);
    let next = rawText;
    for (const [start, end] of sorted) {
      next = next.slice(0, start) + next.slice(end);
    }
    return next.replace(/(?:\r?\n){3,}$/, this.newline);
  }

  extractUnitSelections(topUnits) {
    const byBlock = new Map();
    for (const { unit } of topUnits) {
      if (!byBlock.has(unit.blockIndex)) byBlock.set(unit.blockIndex, []);
      byBlock.get(unit.blockIndex).push(unit);
    }
    const removeSet = new Set();
    const partialMap = new Map();
    const movedRaws = [];
    for (let blockIndex = 0; blockIndex < this.blocks.length; blockIndex++) {
      const group = byBlock.get(blockIndex);
      if (!group) continue;
      if (this.groupCoversWholeBlock(blockIndex, group)) {
        removeSet.add(blockIndex);
        movedRaws.push(this.blocks[blockIndex].raw);
        if (this.blocks[blockIndex].type !== 'space' && blockIndex + 1 < this.blocks.length && !byBlock.has(blockIndex + 1) && this.blocks[blockIndex + 1].type === 'space') {
          removeSet.add(blockIndex + 1);
        }
      } else {
        const block = this.blocks[blockIndex];
        const blockUnits = [...group].sort((a, b) => a.start - b.start);
        movedRaws.push(blockUnits.map(u => u.raw).join(''));
        partialMap.set(blockIndex, this.removeRangesFromText(block.raw, blockUnits.map(u => [u.start - block.start, u.end - block.start])));
      }
    }
    return { movedRaws, removeSet, partialMap };
  }

  moveSelectedToSlot(dropSlot, direction = 1) {
    const topUnits = this.selectedTopUnits();
    if (!topUnits.length || this.readonly) return false;
    this.remember(true);
    const hadTrailingEol = /\r?\n$/.test(this.body);
    const { movedRaws, removeSet, partialMap } = this.extractUnitSelections(topUnits);
    const remaining = [];
    let mappedInsertIndex = 0;
    for (let i = 0; i < this.blocks.length; i++) {
      if (i < dropSlot && !removeSet.has(i)) mappedInsertIndex++;
      if (!removeSet.has(i)) {
        const text = partialMap.has(i) ? partialMap.get(i) : this.blocks[i].raw;
        if (partialMap.has(i) && !text.trim()) {
          if (i < dropSlot) mappedInsertIndex = Math.max(0, mappedInsertIndex - 1);
        } else {
          remaining.push(text);
        }
      }
    }
    while (remaining.length && !remaining[0].trim()) {
      remaining.shift();
      if (mappedInsertIndex > 0) mappedInsertIndex--;
    }
    while (remaining.length && !remaining.at(-1).trim()) remaining.pop();
    const movedCombined = this.joinBlocks(movedRaws);
    const before = remaining.slice(0, mappedInsertIndex);
    const after = remaining.slice(mappedInsertIndex);
    let nextBody = this.joinBlocks([...before, movedCombined, ...after]);
    if (!hadTrailingEol) nextBody = nextBody.replace(/\r?\n$/, '');
    else if (nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
    const movedStartOffset = before.length ? this.joinBlocks([...before, '']).length : 0;
    this.selectedIndices.clear();
    this.body = nextBody;
    this.render();
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (unit.type !== 'space' && unit.start >= movedStartOffset && unit.end <= movedStartOffset + movedCombined.length) {
        const hasAncestor = [...this.selectedIndices].some(idx => {
          const other = this.units[idx];
          return other && unit.start >= other.start && unit.start < other.end;
        });
        if (!hasAncestor) this.selectedIndices.add(i);
      }
    }
    const sorted = this.selectedUnitIndicesSorted();
    this.selectionAnchor = sorted[0] ?? null;
    this.selectionCursor = direction < 0 ? (sorted[0] ?? null) : (sorted.at(-1) ?? null);
    this.syncSelectionUI();
    if (this.selectionCursor !== null) {
      this.unitElement(this.units[this.selectionCursor])?.scrollIntoView?.({ block: 'nearest' });
    }
    this.onChange();
    return true;
  }

  moveSelectedByStep(direction, { skipContainers = false } = {}) {
    const topUnits = this.selectedTopUnits();
    if (!topUnits.length || this.readonly) return false;
    const first = topUnits[0];
    const last = topUnits.at(-1);
    const singleBlockList = first.unit.kind === 'listItem'
      && topUnits.every(({ unit }) => unit.kind === 'listItem' && unit.blockIndex === first.unit.blockIndex && unit.indent === first.unit.indent)
      && !this.groupCoversWholeBlock(first.unit.blockIndex, topUnits.map(entry => entry.unit));

    if (singleBlockList) {
      const edgeEntry = direction < 0 ? first : last;
      const partnerIdx = this.findSiblingListPartner(edgeEntry.index, direction, direction < 0 ? null : last.unit.end);
      if (partnerIdx >= 0) {
        this.remember(true);
        const partner = this.units[partnerIdx];
        const selStart = first.unit.start;
        const selEnd = last.unit.end;
        const selLen = selEnd - selStart;
        const swap = direction < 0
          ? this.swapByteSpans(partner.start, partner.end, selStart, selEnd)
          : this.swapByteSpans(selStart, selEnd, partner.start, partner.end);
        const movedStart = direction < 0 ? swap.newFirstStart : swap.newSecondStart;
        const movedEnd = movedStart + selLen;
        this.selectedIndices.clear();
        this.body = swap.nextBody;
        this.render();
        for (let i = 0; i < this.units.length; i++) {
          const unit = this.units[i];
          if (unit.kind === 'listItem' && unit.indent === first.unit.indent && unit.start >= movedStart && unit.start < movedEnd) {
            this.selectedIndices.add(i);
          }
        }
        const sorted = this.selectedUnitIndicesSorted();
        this.selectionAnchor = sorted[0] ?? null;
        this.selectionCursor = direction < 0 ? (sorted[0] ?? null) : (sorted.at(-1) ?? null);
        this.syncSelectionUI();
        if (this.selectionCursor !== null) {
          this.unitElement(this.units[this.selectionCursor])?.scrollIntoView?.({ block: 'nearest' });
        }
        this.onChange();
        return true;
      }
    }

    const edgeBlock = direction < 0 ? first.unit.blockIndex : last.unit.blockIndex;
    const coveredBlocks = new Set(
      topUnits
        .map(entry => entry.unit.blockIndex)
        .filter(blockIdx => this.groupCoversWholeBlock(blockIdx, topUnits.filter(e => e.unit.blockIndex === blockIdx).map(e => e.unit))),
    );
    let partner = edgeBlock + direction;
    while (partner >= 0 && partner < this.blocks.length && (coveredBlocks.has(partner) || this.blocks[partner].type === 'space')) {
      partner += direction;
    }
    if (partner < 0 || partner >= this.blocks.length) return false;

    if (!skipContainers && isRealContainerBlock(this.blocks[partner].raw)) {
      const { movedRaws, removeSet, partialMap } = this.extractUnitSelections(topUnits);
      const movedCombined = this.joinBlocks(movedRaws);
      const inserted = insertBlockIntoContainer(this.blocks[partner].raw, movedCombined, direction > 0, this.newline);
      if (inserted) {
        this.remember(true);
        const hadTrailingEol = /\r?\n$/.test(this.body);
        removeSet.delete(partner);
        const remaining = [];
        let containerPos = -1;
        for (let i = 0; i < this.blocks.length; i++) {
          if (removeSet.has(i)) continue;
          let text = partialMap.has(i) ? partialMap.get(i) : this.blocks[i].raw;
          if (i === partner) {
            containerPos = remaining.length;
            text = inserted.containerRaw;
          }
          if (partialMap.has(i) && !text.trim()) continue;
          if (text.trim() || (remaining.length && remaining.at(-1).trim())) {
            remaining.push(text);
          }
        }
        while (remaining.length && !remaining[0].trim()) { remaining.shift(); if (containerPos > 0) containerPos--; }
        while (remaining.length && !remaining.at(-1).trim()) remaining.pop();
        const rawList = remaining.map((raw, idx) => idx < remaining.length - 1 && !raw.endsWith('\n') ? raw + this.newline : raw);
        let nextBody = rawList.join('');
        if (!hadTrailingEol) nextBody = nextBody.replace(/\r?\n$/, '');
        else if (nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
        let containerStart = 0;
        for (let idx = 0; idx < containerPos; idx++) containerStart += rawList[idx].length;
        this.selectedIndices.clear();
        this.body = nextBody;
        this.render();
        this.selectNonSpaceInRange(containerStart, containerStart + inserted.containerRaw.length);
        this.onChange();
        return true;
      }
    }

    return this.moveSelectedToSlot(direction < 0 ? partner : partner + 1, direction);
  }

  selectNavigableNear(offset) {
    let target = this.units.findIndex(unit => unit.type !== 'space' && unit.end > offset);
    if (target < 0) {
      for (let i = this.units.length - 1; i >= 0; i--) {
        if (this.units[i].type !== 'space') { target = i; break; }
      }
    }
    if (target >= 0) this.selectBlock(target);
  }

  duplicateSelected() {
    const topUnits = this.selectedTopUnits();
    if (!topUnits.length || this.readonly) return false;
    this.remember(true);
    const first = topUnits[0].unit;
    const samePartialList = first.kind === 'listItem'
      && topUnits.every(({ unit }) => unit.kind === 'listItem' && unit.blockIndex === first.blockIndex)
      && !this.groupCoversWholeBlock(first.blockIndex, topUnits.map(entry => entry.unit));
    if (samePartialList) {
      const last = topUnits.at(-1).unit;
      const slice = topUnits.map(({ unit }) => unit.raw).join('');
      const needsNl = !this.body.slice(0, last.end).endsWith('\n');
      const hadTrailingEol = /\r?\n$/.test(this.body);
      const dupStart = last.end + (needsNl ? this.newline.length : 0);
      const dupEnd = dupStart + slice.length;
      let nextBody = this.body.slice(0, last.end) + (needsNl ? this.newline : '') + slice + this.body.slice(last.end);
      if (!hadTrailingEol && last.end === this.body.length) nextBody = nextBody.replace(/\r?\n$/, '');
      this.clearMultiSelection(false);
      this.body = nextBody;
      this.render();
      this.selectNonSpaceInRange(dupStart, dupEnd);
      this.onChange();
      return true;
    }
    const indices = this.selectedBlockIndicesSorted();
    const lastBlock = this.blocks[indices.at(-1)];
    const movedCombined = this.joinBlocks(topUnits.map(entry => entry.unit.raw));
    const before = this.body.slice(0, lastBlock.end);
    const after = this.body.slice(lastBlock.end);
    const prefixAndDup = this.joinBlocks([before, movedCombined]);
    const dupStart = prefixAndDup.length - movedCombined.length;
    const dupEnd = prefixAndDup.length;
    const nextBody = after ? this.joinBlocks([prefixAndDup, after]) : prefixAndDup;
    this.clearMultiSelection(false);
    this.body = nextBody;
    this.render();
    this.selectNonSpaceInRange(dupStart, dupEnd);
    this.onChange();
    return true;
  }

  toggleCurrentBlock(target) {
    if (this.readonly) return false;
    const details = target.closest('details[data-callout-fold], details[data-toggle-block]');
    if (details) { details.open = !details.open; return true; }
    const selected = this.selectedTopUnits();
    if (selected.length > 1) return false;
    const unit = selected[0]?.unit;
    const index = unit?.blockIndex ?? this.activeIndex ?? Number(target.closest('.hybrid-block')?.dataset.block);
    const block = this.blocks[index];
    if (!block) return false;
    const code = index === this.activeIndex ? this.code : null;
    const line = code?.state.doc.lineAt(code.state.selection.main.head);
    const offset = unit ? unit.start - block.start : line ? block.raw.split('\n', line.number - 1).reduce((sum, text) => sum + text.length + 1, 0) : 0;
    const edit = sourceToggleTarget(block.raw, offset);
    if (!edit) return false;
    if (edit.kind === 'task') {
      const from = edit.from - (block.raw.slice(0, edit.from).match(/\r\n/g)?.length || 0);
      if (code) code.dispatch({ changes: { from, to: from + 1, insert: edit.insert } });
      else this.replaceBodyRange(block.start + edit.from, block.start + edit.from + 1, edit.insert);
      return true;
    }
    if (code && !this.restoreActiveToPreview()) this.render();
    const disclosure = this.host.children[index]?.querySelectorAll('details[data-callout-fold], details[data-toggle-block]')[edit.foldIndex];
    if (!disclosure) return false;
    disclosure.open = !disclosure.open;
    if (!selected.length) disclosure.querySelector('summary')?.focus();
    return true;
  }

  selectedClipboardText() {
    const units = this.selectedTopUnits().map(entry => entry.unit);
    let markdown = '';
    for (const [index, unit] of units.entries()) {
      const indent = unit.kind === 'listItem' ? unit.raw.match(/^[ \t]*/)[0] : '';
      const raw = indent ? unit.raw.split('\n').map(line => line.startsWith(indent) ? line.slice(indent.length) : line).join('\n') : unit.raw;
      if (index && !(units[index - 1].kind === 'listItem' && units[index - 1].blockIndex === unit.blockIndex)) markdown += this.newline;
      if (index && !markdown.endsWith('\n')) markdown += this.newline;
      markdown += raw;
    }
    return markdown;
  }

  pasteOverSelection(text) {
    const entries = this.selectedTopUnits();
    if (!entries.length || this.readonly) return;
    const first = entries[0].unit;
    const indent = first.kind === 'listItem' ? first.raw.match(/^[ \t]*/)[0] : '';
    const ending = first.raw.match(/\r?\n$/)?.[0] || '';
    let replacement = text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
      .map(line => line ? indent + line : '').join(this.newline) + ending;
    if (first.kind === 'listItem' && !isListBlockMarkdown(text)) {
      const block = this.blocks[first.blockIndex];
      if (first.start > block.start) replacement = this.newline + replacement;
      if (first.end < block.end) replacement += this.newline;
    }
    this.remember(true);
    for (const { unit } of entries.reverse()) {
      this.body = this.body.slice(0, unit.start) + (unit === first ? replacement : '') + this.body.slice(unit.end);
    }
    this.clearMultiSelection(false);
    this.render(first.start, true);
    this.onChange();
  }

  deleteSelected() {
    const topUnits = this.selectedTopUnits();
    if (!topUnits.length || this.readonly) return false;
    this.remember(true);
    const firstStart = topUnits[0].unit.start;
    const hadTrailingEol = /\r?\n$/.test(this.body);
    const { removeSet, partialMap } = this.extractUnitSelections(topUnits);
    const remaining = [];
    for (let i = 0; i < this.blocks.length; i++) {
      if (removeSet.has(i)) continue;
      const text = partialMap.has(i) ? partialMap.get(i) : this.blocks[i].raw;
      if (partialMap.has(i) && !text.trim()) continue;
      remaining.push(text);
    }
    while (remaining.length && !remaining[0].trim()) remaining.shift();
    while (remaining.length && !remaining.at(-1).trim()) remaining.pop();
    let nextBody = remaining.join('');
    if (!hadTrailingEol) nextBody = nextBody.replace(/\r?\n$/, '');
    else if (nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
    this.clearMultiSelection(false);
    this.body = nextBody;
    this.render();
    this.selectNavigableNear(firstStart);
    this.onChange();
    return true;
  }

  deleteActiveBlock() {
    if (this.readonly) return false;
    if (this.selectedIndices.size) return this.deleteSelected();
    if (this.activeIndex === null || !this.blocks[this.activeIndex]) return false;
    const index = this.activeIndex;
    const block = this.blocks[index];
    const headOffset = block.start + (this.code ? this.code.state.selection.main.head : 0);
    const unitIndex = this.unitIndexForOffset(headOffset);
    const unit = this.units[unitIndex];
    if (unit && unit.kind === 'listItem' && !this.groupCoversWholeBlock(index, [unit])) {
      this.remember(true);
      const hadTrailingEol = /\r?\n$/.test(this.body);
      const nextBlockRaw = this.removeRangesFromText(block.raw, [[unit.start - block.start, unit.end - block.start]]);
      let nextBody = this.body.slice(0, block.start) + nextBlockRaw + this.body.slice(block.end);
      if (!hadTrailingEol) nextBody = nextBody.replace(/\r?\n$/, '');
      else if (nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
      const targetOffset = Math.min(unit.start, Math.max(block.start, block.start + nextBlockRaw.replace(/\r?\n$/, '').length));
      this.body = nextBody;
      this.render(targetOffset, true, Math.max(0, targetOffset - block.start));
      this.onChange();
      return true;
    }
    this.remember(true);
    if (block.type === 'space') {
      this.body = this.body.slice(0, block.start) + this.body.slice(block.end);
      this.render(Math.min(block.start, Math.max(0, this.body.length - 1)), true, 0);
      this.onChange();
      return true;
    }
    const hadTrailingEol = /\r?\n$/.test(this.body);
    const { removeSet } = this.extractWithSingleSeparators([index]);
    const surviving = this.blocks
      .map((item, idx) => ({ item, idx }))
      .filter(({ idx }) => !removeSet.has(idx));
    while (surviving.length && surviving[0].item.type === 'space') surviving.shift();
    while (surviving.length && surviving.at(-1).item.type === 'space') surviving.pop();
    let nextBody = surviving.map(({ item }) => item.raw).join('');
    if (!hadTrailingEol) nextBody = nextBody.replace(/\r?\n$/, '');
    else if (nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
    let targetOffset = 0;
    const contentEntries = surviving.filter(({ item }) => item.type !== 'space');
    const targetEntry = contentEntries.find(({ idx }) => idx > index) || contentEntries.at(-1);
    if (targetEntry) {
      const targetPos = surviving.indexOf(targetEntry);
      for (let i = 0; i < targetPos; i++) targetOffset += surviving[i].item.raw.length;
    }
    this.body = nextBody;
    this.render(targetOffset, true, 0);
    this.onChange();
    return true;
  }

  moveActiveBlock(direction, { skipContainers = false } = {}) {
    if (this.selectedIndices.size) return this.moveSelectedByStep(direction, { skipContainers });
    if (this.readonly || this.activeIndex === null) return false;
    const index = this.activeIndex;
    const current = this.blocks[index];
    if (!current) return false;
    const cursorPos = this.code ? this.code.state.selection.main.head : 0;
    const unitIndex = this.unitIndexForOffset(current.start + cursorPos);
    const activeUnit = this.units[unitIndex];
    if (activeUnit && activeUnit.kind === 'listItem') {
      const partnerIdx = this.findSiblingListPartner(unitIndex, direction);
      if (partnerIdx >= 0) {
        this.remember(true);
        const partner = this.units[partnerIdx];
        const relOffset = Math.max(0, (current.start + cursorPos) - activeUnit.start);
        const swap = direction < 0
          ? this.swapByteSpans(partner.start, partner.end, activeUnit.start, activeUnit.end)
          : this.swapByteSpans(activeUnit.start, activeUnit.end, partner.start, partner.end);
        const movedStart = direction < 0 ? swap.newFirstStart : swap.newSecondStart;
        const targetOffset = movedStart + relOffset;
        this.body = swap.nextBody;
        this.render(targetOffset, true, targetOffset - current.start);
        this.onChange();
        return true;
      }
    }
    if (!skipContainers && current.type !== 'space' && isRealContainerBlock(current.raw)) {
      const extracted = extractBlockFromContainer(current.raw, cursorPos, direction, this.newline);
      if (extracted?.internal) {
        this.remember(true);
        this.body = this.body.slice(0, current.start) + extracted.containerRaw + this.body.slice(current.end);
        this.render(current.start, true, extracted.cursorOffset);
        this.onChange();
        return true;
      }
      if (extracted && !extracted.internal) {
        this.remember(true);
        const hadTrailingEol = /\r?\n$/.test(this.body);
        const before = this.body.slice(0, current.start);
        const after = this.body.slice(current.end);
        const parts = (extracted.beforeContainer
          ? [extracted.extractedRaw, extracted.containerRemainder]
          : [extracted.containerRemainder, extracted.extractedRaw]
        ).filter(Boolean).map(part => part.replace(/(?:\r?\n)+$/, ''));
        const insertedText = parts.join(this.newline.repeat(2));
        const afterSep = after ? (/^\r?\n/.test(after) ? this.newline : this.newline.repeat(2)) : (hadTrailingEol ? this.newline : '');
        let nextBody = before + insertedText + afterSep + after;
        if (!hadTrailingEol && !after) nextBody = nextBody.replace(/\r?\n$/, '');
        const movedStart = extracted.beforeContainer
          ? before.length
          : before.length + (parts.length > 1 ? parts[0].length + this.newline.repeat(2).length : 0);
        this.body = nextBody;
        this.render(movedStart, true, 0);
        this.onChange();
        return true;
      }
    }
    if (current.type === 'space') {
      const target = index + direction;
      if (target < 0 || target >= this.blocks.length) return false;
      this.remember(true);
      const rawBlocks = this.blocks.map(block => block.raw);
      const [moved] = rawBlocks.splice(index, 1);
      rawBlocks.splice(target, 0, moved);
      const nextRawBlocks = rawBlocks.map((raw, slot) => slot < rawBlocks.length - 1 && !raw.endsWith('\n') ? raw + this.newline : raw);
      this.body = nextRawBlocks.join('');
      let offset = 0;
      for (let slot = 0; slot < target; slot++) offset += nextRawBlocks[slot].length;
      this.render(offset, true);
      this.onChange();
      return true;
    }
    let partner = index + direction;
    while (partner >= 0 && partner < this.blocks.length && this.blocks[partner].type === 'space') partner += direction;
    if (partner < 0 || partner >= this.blocks.length) return false;
    if (!skipContainers && isRealContainerBlock(this.blocks[partner].raw)) {
      const inserted = insertBlockIntoContainer(this.blocks[partner].raw, current.raw, direction > 0, this.newline);
      if (inserted) {
        this.remember(true);
        const hadTrailingEol = /\r?\n$/.test(this.body);
        const { removeSet } = this.extractWithSingleSeparators([index]);
        removeSet.delete(partner);
        const surviving = [];
        let partnerEntry = null;
        for (let i = 0; i < this.blocks.length; i++) {
          if (removeSet.has(i)) continue;
          const raw = i === partner ? inserted.containerRaw : this.blocks[i].raw;
          if (!raw.trim() && (!surviving.length || !surviving.at(-1).raw.trim())) continue;
          const entry = { i, raw };
          if (i === partner) partnerEntry = entry;
          surviving.push(entry);
        }
        while (surviving.length && !surviving[0].raw.trim()) surviving.shift();
        while (surviving.length && !surviving.at(-1).raw.trim()) surviving.pop();
        const rawList = surviving.map((entry, slot) => slot < surviving.length - 1 && !entry.raw.endsWith('\n') ? entry.raw + this.newline : entry.raw);
        let nextBody = rawList.join('');
        if (!hadTrailingEol) nextBody = nextBody.replace(/\r?\n$/, '');
        else if (nextBody && !/\r?\n$/.test(nextBody)) nextBody += this.newline;
        const partnerPos = surviving.indexOf(partnerEntry);
        let offset = 0;
        for (let slot = 0; slot < partnerPos; slot++) offset += rawList[slot].length;
        this.body = nextBody;
        this.render(offset, true, inserted.cursorOffset);
        this.onChange();
        return true;
      }
    }
    this.remember(true);
    const rawBlocks = this.blocks.map(block => block.raw);
    const splitEnd = raw => {
      const body = raw.replace(/\r?\n$/, '');
      return [body, raw.slice(body.length)];
    };
    const [sourceBody, sourceEol] = splitEnd(rawBlocks[index]);
    const [partnerBody, partnerEol] = splitEnd(rawBlocks[partner]);
    rawBlocks[index] = partnerBody + sourceEol;
    rawBlocks[partner] = sourceBody + partnerEol;
    const nextRawBlocks = rawBlocks.map((raw, slot) => slot < rawBlocks.length - 1 && !raw.endsWith('\n') ? raw + this.newline : raw);
    this.body = nextRawBlocks.join('');
    let offset = 0;
    for (let slot = 0; slot < partner; slot++) offset += nextRawBlocks[slot].length;
    this.render(offset, true, cursorPos);
    this.onChange();
    return true;
  }

  duplicateActiveBlock() {
    if (this.selectedIndices.size) return this.duplicateSelected();
    if (this.readonly || !this.blocks.length) return false;
    const focusedAttr = document.activeElement?.closest?.('.hybrid-block')?.dataset?.block;
    const focusedBlock = focusedAttr !== undefined ? Number(focusedAttr) : NaN;
    const targetIndex = this.activeIndex ?? (Number.isInteger(focusedBlock) ? focusedBlock : 0);
    this.blockAction(targetIndex, 'duplicate');
    return true;
  }

  dragStart(event, index, handle) {
    if (event.button !== 0 || this.readonly || event.shiftKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const draggingSelected = this.selectedTopUnits().some(entry => entry.unit.blockIndex === index) && this.selectedIndices.size > 0;
    this.dragState = { pointerId: event.pointerId, index, draggingSelected, handle, startX: event.clientX, startY: event.clientY, active: false, dropSlot: null };
    handle.setPointerCapture(event.pointerId);
  }

  dragMove(event) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    if (!this.dragState.active) {
      if (Math.hypot(event.clientX - this.dragState.startX, event.clientY - this.dragState.startY) < 4) return;
      this.dragState.active = true;
      this.suppressNextClick = true;
      this.closeMenus();
      this.ghost.textContent = this.dragState.draggingSelected && this.selectedIndices.size > 1
        ? `${this.selectedIndices.size} Blocks`
        : (this.blocks[this.dragState.index]?.raw.trim().slice(0, 60) || `Block ${this.dragState.index + 1}`);
      this.ghost.hidden = false;
    }
    this.ghost.style.left = `${event.clientX + 12}px`;
    this.ghost.style.top = `${event.clientY + 12}px`;
    const hostRect = this.scroller.getBoundingClientRect();
    if (event.clientY < hostRect.top + 36) this.scroller.scrollTop -= 12;
    else if (event.clientY > hostRect.bottom - 36) this.scroller.scrollTop += 12;

    const shells = [...this.host.children];
    let targetIndex = shells.length - 1;
    let after = true;
    for (let index = 0; index < shells.length; index++) {
      const rect = shells[index].getBoundingClientRect();
      if (event.clientY < rect.bottom) { targetIndex = index; after = event.clientY > (rect.top + rect.bottom) / 2; break; }
    }
    if (targetIndex < 0) return;
    const targetRect = shells[targetIndex].getBoundingClientRect();
    this.dragState.dropSlot = targetIndex + (after ? 1 : 0);
    Object.assign(this.indicator.style, { left: `${targetRect.left}px`, top: `${after ? targetRect.bottom : targetRect.top}px`, width: `${targetRect.width}px` });
    this.indicator.hidden = false;
  }

  dragEnd(event, handle, commit) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    const { active, index, draggingSelected, dropSlot } = this.dragState;
    this.endDrag();
    if (commit && active && dropSlot !== null) {
      if (draggingSelected) {
        this.moveSelectedToSlot(dropSlot);
      } else {
        const destination = dropSlot > index ? dropSlot - 1 : dropSlot;
        this.move(index, destination);
      }
    }
  }

  cancelDrag() {
    if (!this.dragState) return;
    if (this.dragState.handle.hasPointerCapture(this.dragState.pointerId)) this.dragState.handle.releasePointerCapture(this.dragState.pointerId);
    this.endDrag();
  }

  endDrag() {
    this.dragState = null;
    this.indicator.hidden = true;
    this.ghost.hidden = true;
  }

  format(command, value) {
    if (this.readonly) return false;
    if (command === 'turnInto') return this.turnIntoActive(value);
    if (!this.code) this.activate(0);
    const range = this.code.state.selection.main;
    const change = formatMarkdownSelection(this.code.state.doc.toString(), range.from, range.to, command, value);
    if (!change) return false;
    this.code.dispatch({ changes: { from: change.from, to: change.to, insert: change.insert }, selection: { anchor: change.start, head: change.end } });
    this.code.focus();
    return true;
  }

  formattingState() {
    return this.code ? inspectMarkdownFormatting(this.code.state.doc.toString(), this.code.state.selection.main.from, this.code.state.selection.main.to) : null;
  }

  selectBodyRange(from, to, focus = false, { center = false } = {}) {
    let blockIndex = this.blocks.findIndex(block => from >= block.start && from < block.end);
    if (blockIndex < 0) blockIndex = this.blocks.length - 1;
    this.activate(blockIndex, focus);
    if (!this.code) return;
    const block = this.blocks[blockIndex];
    const length = this.code.state.doc.length;
    const anchor = Math.max(0, Math.min(from - block.start, length));
    const head = Math.max(anchor, Math.min(to - block.start, length));
    this.code.dispatch({
      selection: { anchor, head },
      effects: EditorView.scrollIntoView(head, center ? { y: 'center' } : undefined),
    });
  }

  clearSearchHighlights() {
    this.searchState = { matches: [], activeIndex: -1, query: '', caseSensitive: false, regex: false };
    this.code?.dispatch({ effects: [setHybridSearchEffect.of(Decoration.none), refreshLivePreviewEffect.of(null)] });
    for (const shell of this.host.children) {
      const preview = shell.querySelector('.hybrid-preview');
      if (preview && preview.dataset.lazyPreview !== 'true') clearPreviewSearchMarks(preview);
    }
  }

  applyCodeSearchDecorations() {
    if (!this.code) return;
    const block = this.blocks[this.activeIndex];
    if (!block) return;
    const { matches, activeIndex } = this.searchState;
    const docLen = this.code.state.doc.length;
    if (!matches.length || !docLen) {
      this.code.dispatch({ effects: setHybridSearchEffect.of(Decoration.none) });
      return;
    }
    const decorations = [];
    for (let index = 0; index < matches.length; index++) {
      const match = matches[index];
      const from = Math.max(0, match.from - block.start);
      const to = Math.min(docLen, match.to - block.start);
      if (to <= from) continue;
      const isActive = index === activeIndex;
      const groups = (match.groupRanges || [])
        .map(gr => ({ group: gr.group, from: Math.max(from, gr.from - block.start), to: Math.min(to, gr.to - block.start) }))
        .filter(gr => gr.to > gr.from);
      const hasGroups = groups.length > 0;
      const slices = splitMatchRanges(from, to, groups);
      const sliced = slices.length > 1;
      for (const slice of slices) {
        decorations.push(Decoration.mark({
          class: searchSliceClasses(slice, { active: isActive, hasGroups, sliced }),
        }).range(slice.from, slice.to));
      }
    }
    this.code.dispatch({ effects: [setHybridSearchEffect.of(Decoration.set(decorations, true)), refreshLivePreviewEffect.of(null)] });
  }

  applyPreviewSearchHighlightsForBlock(blockIndex) {
    const shell = this.host.children[blockIndex];
    let preview = shell?.querySelector('.hybrid-preview');
    if (!preview) return;
    const block = this.blocks[blockIndex];
    const { matches, activeIndex, query, caseSensitive, regex } = this.searchState;
    const blockMatches = [];
    if (block && matches.length && query) {
      for (let globalIndex = 0; globalIndex < matches.length; globalIndex++) {
        const match = matches[globalIndex];
        if (match.from < block.end && match.to > block.start) {
          blockMatches.push({ match, globalIndex });
        }
      }
    }
    if (preview.dataset.lazyPreview === 'true') {
      if (!blockMatches.length) return;
      this.hydratePreview(blockIndex);
      preview = shell?.querySelector('.hybrid-preview');
      if (!preview) return;
    }
    clearPreviewSearchMarks(preview);
    if (!blockMatches.length) return;
    const { text } = collectPreviewTextNodes(preview);
    if (!text) return;
    const previewMatches = findDetailedMatches(text, query, { caseSensitive, regex }).matches;
    if (!previewMatches.length) return;
    const prepared = [];
    if (previewMatches.length === blockMatches.length) {
      for (let i = 0; i < previewMatches.length; i++) {
        prepared.push({ ...previewMatches[i], active: blockMatches[i].globalIndex === activeIndex });
      }
    } else {
      let cursor = 0;
      for (const bm of blockMatches) {
        const needle = caseSensitive ? bm.match.matchText : bm.match.matchText.toLowerCase();
        let found = -1;
        for (let p = cursor; p < previewMatches.length; p++) {
          const candidate = caseSensitive ? previewMatches[p].matchText : previewMatches[p].matchText.toLowerCase();
          if (candidate === needle) { found = p; break; }
        }
        if (found >= 0) {
          prepared.push({ ...previewMatches[found], active: bm.globalIndex === activeIndex });
          cursor = found + 1;
        }
      }
      if (!prepared.length) {
        for (const pm of previewMatches) prepared.push({ ...pm, active: false });
      }
    }
    highlightPreviewMatches(preview, prepared);
  }

  applyPreviewSearchHighlights() {
    for (let index = 0; index < this.blocks.length; index++) {
      if (index === this.activeIndex) continue;
      this.applyPreviewSearchHighlightsForBlock(index);
    }
  }

  setSearchHighlights(matches = [], activeIndex = -1, { navigate = false, query = '', caseSensitive = false, regex = false } = {}) {
    this.searchState = { matches: matches || [], activeIndex, query, caseSensitive, regex };
    this.applyCodeSearchDecorations();
    this.applyPreviewSearchHighlights();
    if (!navigate || activeIndex < 0 || activeIndex >= this.searchState.matches.length) return;
    const match = this.searchState.matches[activeIndex];
    const blockIndex = this.blocks.findIndex(block => match.from >= block.start && match.from < block.end);
    if (blockIndex < 0) return;
    if (blockIndex === this.activeIndex && this.code) {
      const block = this.blocks[blockIndex];
      const head = Math.max(0, Math.min(match.to - block.start, this.code.state.doc.length));
      this.code.dispatch({ effects: EditorView.scrollIntoView(head, { y: 'center' }) });
      return;
    }
    const shell = this.host.children[blockIndex];
    const activePreviewEl = shell?.querySelector('.hybrid-preview .search-match-active');
    if (activePreviewEl) {
      const collapsedCode = activePreviewEl.closest('.code-block-shell[data-collapsed="true"]');
      collapsedCode?.querySelector(':scope > .code-block-collapse-footer > .code-collapse-toggle')?.click();
      let ancestor = activePreviewEl.closest('details');
      while (ancestor) {
        ancestor.open = true;
        ancestor = ancestor.parentElement?.closest('details');
      }
      activePreviewEl.scrollIntoView({ block: 'center', inline: 'nearest' });
      return;
    }
    this.selectBodyRange(match.from, match.to, false, { center: true });
  }

  replaceBodyRange(from, to, replacement) {
    if (this.readonly) return false;
    const blockIndex = this.blocks.findIndex(block => from >= block.start && from < block.end);
    if (blockIndex >= 0) {
      this.activate(blockIndex, false);
      const block = this.blocks[blockIndex];
      const length = this.code ? this.code.state.doc.length : 0;
      if (this.code && to - block.start <= length) {
        const relFrom = Math.max(0, from - block.start);
        const relTo = Math.max(relFrom, to - block.start);
        this.code.dispatch({ changes: { from: relFrom, to: relTo, insert: replacement }, selection: { anchor: relFrom, head: relFrom + replacement.length } });
        return true;
      }
    }
    this.remember(true);
    this.body = this.body.slice(0, from) + replacement + this.body.slice(to);
    this.render(from, false);
    this.onChange();
    return true;
  }

  replaceAllInBody(matches, replacement) {
    if (this.readonly || !matches.length) return false;
    this.remember(true);
    let nextBody = this.body;
    for (const match of [...matches].reverse()) {
      const value = typeof replacement === 'function' ? replacement(match) : replacement;
      nextBody = nextBody.slice(0, match.from) + value + nextBody.slice(match.to);
    }
    this.body = nextBody;
    const activeStart = this.activeIndex !== null ? this.blocks[this.activeIndex]?.start ?? null : null;
    this.render(activeStart, false);
    this.onChange();
    return true;
  }

  pastePlainText(rawText, stripMarkdown) {
    if (this.readonly || typeof rawText !== 'string' || !rawText) return false;
    if (this.selectedIndices.size) {
      const plain = stripMarkdown(rawText).replace(/\r?\n/g, this.newline);
      return this.pasteOverSelection(plain);
    }
    if (!this.code) this.activate(0, true, 0);
    if (!this.code) return false;
    const range = this.code.state.selection.main;
    const beforeLines = this.code.state.doc.sliceString(0, range.from).split(/\r?\n/);
    let inFence = false;
    let fenceChar = '';
    let fenceLen = 0;
    for (const line of beforeLines) {
      if (!inFence) {
        const m = line.match(/^ {0,3}(`{3,}|~{3,})/);
        if (m) { inFence = true; fenceChar = m[1][0]; fenceLen = m[1].length; }
      } else if (new RegExp(`^ {0,3}${fenceChar}{${fenceLen},}[ \\t]*$`).test(line)) {
        inFence = false;
      }
    }
    const text = (inFence
      ? rawText.replace(/^\uFEFF/, '').replace(/\r?\n/g, '\n')
      : stripMarkdown(rawText)).replace(/\r?\n/g, this.newline);
    if (!text) return false;
    this.code.dispatch({
      changes: { from: range.from, to: range.to, insert: text },
      selection: { anchor: range.from + text.length, head: range.from + text.length },
      scrollIntoView: true,
    });
    this.code.focus();
    return true;
  }

  focus() { if (!this.code) this.activate(0); else this.code.focus(); }

  // Focuses the n-th content (non-blank) block, which pairs with Visual's n-th top-level node on mode switches.
  focusContentBlock(contentIndex) {
    let seen = -1;
    const index = this.blocks.findIndex(block => block.type !== 'space' && ++seen === contentIndex);
    if (index < 0) { this.focus(); return; }
    this.activate(index, true, 0);
  }

  // The active block's selection as offsets in the body, and the block and selection for such offsets.
  bodySelection() {
    const block = this.blocks[this.activeIndex];
    if (!block || !this.code) return null;
    const { from, to } = this.code.state.selection.main;
    const windows = block.raw.includes('\r\n');
    const rawOffset = position => position + (windows ? this.code.state.doc.lineAt(position).number - 1 : 0);
    return { from: block.start + rawOffset(from), to: block.start + rawOffset(to) };
  }

  // Adds a footnote after the selection and puts the caret in its definition.
  insertFootnote() {
    const selection = this.bodySelection();
    if (this.readonly || !selection) return;
    this.remember(true);
    const { body, caret } = insertMarkdownFootnote(this.body, selection.to, this.newline);
    this.body = body;
    this.render(caret, true);
    this.selectBody({ from: caret, to: caret });
    this.onChange();
  }

  // Scrolls to a footnote's definition, or back to the reference that was followed. The blocks stay as they are.
  showFootnote(id, definition, fromBlock = null) {
    const offsets = findFootnote(this.body, id, definition);
    const blocks = offsets.map(offset => this.blocks.findIndex(block => offset >= block.start && offset < block.end));
    const index = !definition && blocks.includes(this.footnoteOrigin) ? this.footnoteOrigin : blocks[0];
    if (definition) this.footnoteOrigin = fromBlock;
    return index >= 0 ? this.host.querySelector(`.hybrid-block[data-block="${index}"]`) : null;
  }

  selectBody({ from, to }) {
    const found = this.blocks.findIndex(block => from < block.end);
    const index = found < 0 ? this.blocks.length - 1 : found;
    if (index < 0) { this.focus(); return; }
    const block = this.blocks[index];
    const position = offset => block.raw.slice(0, Math.max(0, offset - block.start)).replaceAll('\r\n', '\n').length;
    this.activate(index, true, position(from));
    if (to > from && this.code) {
      const { length } = this.code.state.doc;
      this.code.dispatch({ selection: { anchor: Math.min(position(from), length), head: Math.min(position(to), length) } });
    }
  }

  selectionBookmark() { return this.code ? { from: this.code.state.selection.main.from, to: this.code.state.selection.main.to } : { from: 0, to: 0 }; }

  restoreSelection(bookmark) { this.focus(); this.code.dispatch({ selection: { anchor: bookmark.from, head: bookmark.to } }); }

  readOnly(value) { this.readonly = value; this.code?.dispatch({ effects: this.editable.reconfigure(EditorView.editable.of(!value)) }); }

  applyTrailingSpaceFixes(body, mapOffset) {
    const block = this.blocks[this.activeIndex];
    const selection = this.code?.state.selection.main;
    const focused = this.code?.hasFocus;
    this.remember(true);
    this.body = body;
    const start = block ? mapOffset(block.start) : null;
    this.render(start, focused);
    if (selection && this.code) {
      const map = position => Math.min(this.code.state.doc.length, Math.max(0, mapOffset(block.start + position) - start));
      this.code.dispatch({ selection: { anchor: map(selection.anchor), head: map(selection.head) } });
    }
    this.onChange();
  }

  destroy() {
    this.destroyed = true;
    this.previewObserver?.disconnect();
    this.previewObserver = null;
    this.removeClipboard();
    this.closeMenus();
    this.callbacks.linkPicker?.close();
    this.hideLinkPopover();
    this.hideImagePopover();
    this.endDrag();
    this.bubbleListeners.clear();
    this.scroller.removeEventListener('scroll', this.boundScroll);
    window.removeEventListener('resize', this.boundScroll);
    this.scroller.removeEventListener('pointerdown', this.boundHostPointerDown);
    this.host.removeEventListener('error', this.boundMediaError, true);
    this.host.removeEventListener('load', this.boundMediaLoad, true);
    document.removeEventListener('pointerdown', this.boundOutsideMenu);
    document.removeEventListener('pointermove', this.boundWindowPointerMove);
    document.removeEventListener('pointerup', this.boundWindowPointerUp);
    document.removeEventListener('pointercancel', this.boundWindowPointerUp);
    document.removeEventListener('keydown', this.boundDragEscape, true);
    this.indicator.remove();
    this.ghost.remove();
    this.marquee.remove();
    this.multiBar.remove();
    this.slashMenu.remove();
    this.linkPopover.remove();
    this.imageResize?.destroy();
    this.imageOverlay.remove();
    this.code?.destroy();
    this.host.replaceChildren();
  }
}
