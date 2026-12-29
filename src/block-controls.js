// ==> Section 1 - Block Units, Aliases And Conversion <==
import { setButtonIcon, setMenuItemLabel } from './icons.js';
import { blockHighlightPluginKey, liftListItemInTr, parseMarkdown, serializeMarkdown } from './markdown.js';
import { installBlockClipboard } from './block-clipboard.js';
import { Fragment, Slice } from '@tiptap/pm/model';
import { Selection, TextSelection } from '@tiptap/pm/state';
import { canJoin } from '@tiptap/pm/transform';
import { closeHistory, isHistoryTransaction, redo, redoDepth, undo, undoDepth } from '@tiptap/pm/history';
import { shortcutKey, isTurnIntoShortcut } from './shortcuts.js';
import { firstLineCenter } from './first-line.js';
import { calloutExpandPluginKey, STANDARD_CALLOUT_TYPES } from './callout.js';
import { NEW_DIAGRAM_SOURCE } from './mermaid.js';
import { insertMathBlock } from './math.js';
import { toggleExpandPluginKey } from './toggle-details.js';
import { insertHtmlComment, isRawBlockType, openHtmlNodeEditor } from './html-block.js';
import { isFormatFeatureVisible } from './format-capabilities.js';
import { buildInlineCommands } from './inline-commands.js';

export const preserveBlockSelectionMeta = 'preserveBlockSelection';
// Blocks Turn Into leaves alone: a divider, and raw HTML or comments (edited as source instead).
const isFixedBlock = node => node?.type.name === 'horizontalRule' || node?.type.name === 'footnoteDefinition' || isRawBlockType(node?.type.name);
const blockHistoryActionMeta = 'blockHistoryAction';
// A block a style preset can apply to: a heading or paragraph with text, or a container holding one.
const isStyleableNode = node => ['heading', 'paragraph'].includes(node.type.name) && node.textContent.trim().length > 0;
function hasStyleableText(node) {
  if (!node) return false;
  if (isStyleableNode(node)) return true;
  let found = false;
  node.descendants(child => { if (!found && isStyleableNode(child)) found = true; return !found; });
  return found;
}

const listTypes = new Set(['bulletList', 'orderedList', 'taskList']);
const alignmentTypes = new Set(['centerBlock', 'rightBlock']);
const containerTypes = new Set(['callout', 'blockquote', 'spoilerBlock', 'centerBlock', 'rightBlock', 'toggleBlock']);
const realContainerTypes = new Set(['callout', 'toggleBlock', 'blockquote', 'spoilerBlock']);

const blockTypes = [
  { key: 'paragraph', label: 'Paragraph', aliases: ['text', 'p'] },
  { key: 'heading1', label: 'Heading 1', aliases: ['h1', 'title'] },
  { key: 'heading2', label: 'Heading 2', aliases: ['h2', 'subtitle'] },
  { key: 'heading3', label: 'Heading 3', aliases: ['h3'] },
  { key: 'bulletList', label: 'Bullet List', aliases: ['ul', 'list', 'bullet'] },
  { key: 'orderedList', label: 'Numbered List', aliases: ['ol', 'number', 'ordered'] },
  { key: 'taskList', label: 'Task List', aliases: ['todo', 'checkbox', 'check'] },
  { key: 'blockquote', label: 'Quote', aliases: ['blockquote'] },
  { key: 'codeBlock', label: 'Code Block', aliases: ['code', 'fence'] },
  { key: 'callout', label: 'Callout', aliases: [] },
  { key: 'toggle', label: 'Toggle', aliases: ['collapse', 'fold', 'details'] },
  { key: 'spoilerBlock', label: 'Spoiler Block', aliases: ['spoiler', 'hidden'] },
  { key: 'centerBlock', label: 'Centered Block', aliases: ['center', 'align'] },
  { key: 'rightBlock', label: 'Right-Aligned Block', aliases: ['right', 'align', 'alignright'] },
  { key: 'horizontalRule', label: 'Divider', aliases: ['hr', 'div', 'line', 'separator'], insertOnly: true },
  { key: 'htmlComment', label: 'Comment', aliases: ['html', 'note', 'remark', '<!--'], insertOnly: true },
  { key: 'image', label: 'Image', aliases: ['img', 'picture', 'photo'], insertOnly: true },
  { key: 'emoji', label: 'Emoji', aliases: ['emoticon', 'smiley', 'symbol'], insertOnly: true },
  { key: 'table', label: 'Table', aliases: ['grid'], insertOnly: true },
  { key: 'mermaid', label: 'Mermaid Diagram', aliases: ['flowchart', 'chart', 'graph'], insertOnly: true },
  { key: 'footnote', label: 'Footnote', aliases: ['note', 'reference', 'citation'], insertOnly: true },
  { key: 'mathBlock', label: 'Math', aliases: ['latex', 'katex', 'equation', 'formula'], insertOnly: true },
  { key: 'properties', label: 'Properties', aliases: ['yaml', 'frontmatter', 'metadata', 'meta', 'tags'], insertOnly: true },
];

const wrapOptions = [
  { key: 'toggleBlock', label: 'Toggle' },
  { key: 'callout', label: 'Callout' },
  { key: 'spoilerBlock', label: 'Spoiler Block' },
  { key: 'blockquote', label: 'Quote' },
  { key: 'bulletList', label: 'Bullet List' },
  { key: 'orderedList', label: 'Numbered List' },
  { key: 'taskList', label: 'Task List' },
];

function calloutTypeFromQuery(query) {
  const normalized = query.trim().toLowerCase();
  if (normalized === 'warn') return 'warning';
  return ['warning', 'tip', 'danger', 'info', 'caution'].includes(normalized) ? normalized : 'note';
}

function collectListItems(listNode, listPos, depth, units, containerAncestry) {
  const listType = listNode.type.name;
  listNode.forEach((item, itemOffset, itemIndex) => {
    const itemPos = listPos + 1 + itemOffset;
    units.push({
      kind: 'listItem',
      node: item,
      position: itemPos,
      parentList: listNode,
      parentListPos: listPos,
      listType,
      parentContainer: containerAncestry?.containerNode || null,
      parentContainerPos: containerAncestry?.containerPos ?? null,
      depth,
      indexInList: itemIndex,
      isContainer: false,
    });
    item.forEach((child, childOffset) => {
      if (listTypes.has(child.type.name)) {
        collectListItems(child, itemPos + 1 + childOffset, depth + 1, units, containerAncestry);
      } else if (containerTypes.has(child.type.name)) {
        collectContainerChildren(child, itemPos + 1 + childOffset, depth + 1, units);
      }
    });
  });
}

function collectContainerChildren(containerNode, containerPos, depth, units) {
  const parentType = containerNode.type.name;
  containerNode.forEach((child, childOffset, childIndex) => {
    if (parentType === 'toggleBlock' && child.type.name === 'toggleSummary') return;
    const childPos = containerPos + 1 + childOffset;
    if (listTypes.has(child.type.name)) {
      collectListItems(child, childPos, depth, units, { containerNode, containerPos, parentType });
    } else {
      units.push({
        kind: 'containerChild',
        node: child,
        position: childPos,
        parentContainer: containerNode,
        parentContainerPos: containerPos,
        parentType,
        depth,
        indexInParent: childIndex,
        isContainer: containerTypes.has(child.type.name),
      });
      if (containerTypes.has(child.type.name)) {
        collectContainerChildren(child, childPos, depth + 1, units);
      }
    }
  });
}

function unitsIn(documentNode) {
  const units = [];
  documentNode.forEach((node, position, index) => {
    if (listTypes.has(node.type.name)) {
      collectListItems(node, position, 0, units, null);
    } else {
      units.push({
        kind: 'block',
        node,
        position,
        depth: 0,
        indexInDoc: index,
        isContainer: containerTypes.has(node.type.name),
      });
      if (containerTypes.has(node.type.name)) {
        collectContainerChildren(node, position, 1, units);
      }
    }
  });
  return units;
}

function paragraphBlocks(node) {
  if (node.type.name === 'paragraph' || node.type.name === 'toggleSummary') return [{ type: 'paragraph', ...(node.toJSON().content ? { content: node.toJSON().content } : {}) }];
  if (node.type.name === 'heading') return [{ type: 'paragraph', content: node.toJSON().content }];
  if (node.type.name === 'codeBlock') return node.textContent.split('\n').map(text => ({ type: 'paragraph', content: text ? [{ type: 'text', text }] : undefined }));
  if (['bulletList', 'orderedList', 'taskList', 'listItem', 'taskItem', 'blockquote', 'callout', 'centerBlock', 'rightBlock', 'spoilerBlock', 'toggleBlock'].includes(node.type.name)) {
    const children = Array.from({ length: node.childCount }, (_, index) => node.child(index)).flatMap(paragraphBlocks);
    return node.type.name === 'callout' && node.attrs.title ? [{ type: 'paragraph', content: [{ type: 'text', text: node.attrs.title, marks: [{ type: 'bold' }] }] }, ...children] : children;
  }
  return [node.toJSON()];
}

function blockContent(type, original, schema, extraAttrs = {}) {
  const paragraphs = original ? paragraphBlocks(original) : [{ type: 'paragraph' }];
  if (type === 'paragraph') return paragraphs;
  if (type === 'horizontalRule') return [{ type: 'horizontalRule' }];
  if (type.startsWith('heading')) return paragraphs.map(paragraph => paragraph.type === 'paragraph' ? { ...paragraph, type: 'heading', attrs: { level: Number(type.at(-1)) } } : paragraph);
  if (type === 'codeBlock') {
    const text = paragraphs.map(paragraph => { const node = schema.nodeFromJSON(paragraph); return node.textBetween(0, node.content.size, '\n'); }).join('\n\n');
    return [{ type: 'codeBlock', content: text ? [{ type: 'text', text }] : undefined }];
  }
  if (type === 'mermaid') return [{ type: 'codeBlock', attrs: { language: 'mermaid' }, content: [{ type: 'text', text: NEW_DIAGRAM_SOURCE }] }];
  if (listTypes.has(type)) {
    return [{ type, content: paragraphs.map(paragraph => ({ type: type === 'taskList' ? 'taskItem' : 'listItem', attrs: type === 'taskList' ? { checked: false } : undefined, content: [paragraph] })) }];
  }
  if (type === 'table') {
    const cell = header => ({ type: header ? 'tableHeader' : 'tableCell', content: [{ type: 'paragraph' }] });
    return [{ type: 'table', content: [true, false, false].map(header => ({ type: 'tableRow', content: [cell(header), cell(header)] })) }];
  }
  if (type === 'toggle' || type === 'toggleBlock') {
    const headingLevel = original?.type?.name === 'heading' ? (Number(original.attrs?.level) || 0) : 0;
    const [first, ...rest] = paragraphs;
    const summaryContent = first?.content ? first.content : undefined;
    const bodyNodes = rest.length ? rest : [{ type: 'paragraph' }];
    return [{ type: 'toggleBlock', attrs: { open: false, ...extraAttrs }, content: [{ type: 'toggleSummary', ...(headingLevel > 0 ? { attrs: { headingLevel } } : {}), ...(summaryContent ? { content: summaryContent } : {}) }, ...bodyNodes] }];
  }
  if (!schema.nodes[type]) return paragraphs;
  return [{ type, attrs: type === 'callout' ? { type: 'note', title: '', fold: null, ...extraAttrs } : undefined, content: paragraphs }];
}

// Alignment is a block's layout, not a container: turning an aligned block into a quote, callout or spoiler
// puts the new container outside and keeps the aligned content inside it, which Nexus exports as [quote][center] or [quote][right].
const centeringKeepers = new Set(['blockquote', 'callout', 'spoilerBlock']);

function centeredConversion(unit, type, schema, extraAttrs = {}) {
  if (!unit || !centeringKeepers.has(type)) return null;
  let wrapper = null;
  let position = 0;
  if (alignmentTypes.has(unit.node.type.name)) {
    wrapper = unit.node;
    position = unit.position;
  } else if (unit.kind === 'containerChild' && alignmentTypes.has(unit.parentType) && unit.parentContainer.childCount === 1) {
    wrapper = unit.parentContainer;
    position = unit.parentContainerPos;
  }
  if (!wrapper) return null;
  const attrs = type === 'callout' ? { type: 'note', title: '', fold: null, ...extraAttrs } : null;
  return { from: position, to: position + wrapper.nodeSize, nodes: [schema.nodes[type].create(attrs, wrapper)] };
}

function convertToListItem(sourceUnit, targetListType, schema) {
  const targetItemType = targetListType === 'taskList' ? 'taskItem' : 'listItem';
  if (sourceUnit.kind === 'listItem') {
    if (sourceUnit.node.type.name === targetItemType) return sourceUnit.node;
    const attrs = targetItemType === 'taskItem' ? { checked: false } : null;
    const children = [];
    sourceUnit.node.forEach(child => children.push(child));
    if (children[0]?.type.name !== 'paragraph') children.unshift(schema.nodes.paragraph.create());
    return schema.nodes[targetItemType].create(attrs, children);
  }
  if (containerTypes.has(sourceUnit.node.type.name) || sourceUnit.node.type.name === 'table' || sourceUnit.node.type.name === 'codeBlock' || sourceUnit.node.type.name === 'horizontalRule') {
    const attrs = targetItemType === 'taskItem' ? { checked: false } : undefined;
    const content = sourceUnit.node.type.name === 'horizontalRule'
      ? [schema.nodes.paragraph.create()]
      : [schema.nodes.paragraph.create(), sourceUnit.node];
    return schema.nodes[targetItemType].create(attrs, content);
  }
  return schema.nodeFromJSON(blockContent(targetListType, sourceUnit.node, schema)[0]).firstChild;
}

function wrapUnitsAsPayload(units, targetKind, targetListType, schema) {
  if (targetKind === 'listItem') {
    return units.map(unit => convertToListItem(unit, targetListType, schema));
  }
  const nodes = [];
  let pendingListType = null;
  let pendingListAttrs = null;
  let pendingItems = [];
  const flushList = () => {
    if (!pendingItems.length) return;
    nodes.push(schema.nodes[pendingListType].create(pendingListAttrs, pendingItems));
    pendingListType = null;
    pendingListAttrs = null;
    pendingItems = [];
  };
  for (const unit of units) {
    if (unit.kind === 'listItem') {
      if (pendingListType && pendingListType === unit.listType) {
        pendingItems.push(unit.node);
      } else {
        flushList();
        pendingListType = unit.listType;
        pendingListAttrs = unit.parentList.attrs;
        pendingItems = [unit.node];
      }
    } else {
      flushList();
      nodes.push(unit.node);
    }
  }
  flushList();
  return nodes;
}

function serializeUnitsAsMarkdown(units, schema) {
  const nodes = wrapUnitsAsPayload(units, 'block', null, schema);
  if (!nodes.length) return '';
  return serializeMarkdown({ type: 'doc', content: nodes.map(node => node.toJSON()) }).replace(/(?:\r?\n)+$/, '');
}

// ==> Section 2 - Floating Block Controls, Marquee And Menu <==
export class BlockControls {
  constructor(editor, host, callbacks = {}) {
    this.editor = editor;
    this.host = host;
    this.callbacks = callbacks;
    this.unitsDoc = editor.state.doc;
    this.units = unitsIn(this.unitsDoc);
    this.activeIndex = 0;
    this.selectedIndices = new Set();
    this.selectionAnchor = null;
    this.selectionCursor = null;
    this.dragState = null;
    this.marqueeState = null;
    this.suppressNextClick = false;
    this.menuOpenedFromHandle = false;
    this.menuSlash = false;
    this.menuInsert = false;
    this.calloutSubmenu = null;
    this.calloutTrigger = null;
    this.calloutCaret = null;
    this.calloutSubmenuAction = null;
    this.slashDismissed = null;
    this.slashQuery = '';
    this.lastHighlightKey = '';
    this.preserveSelectionCount = 0;
    this.activePreserveHistoryMeta = null;
    this.undoHistoryMeta = [];
    this.redoHistoryMeta = [];
    this.lastUndoDepth = undoDepth(editor.state);
    this.lastRedoDepth = redoDepth(editor.state);

    this.controls = document.createElement('div');
    this.controls.className = 'block-controls';
    this.controls.setAttribute('role', 'group');
    this.controls.setAttribute('aria-label', 'Block Controls');
    this.controls.style.position = 'fixed';
    this.handle = this.button('⋮⋮', 'Block Actions And Drag Handle', 'block-handle');
    this.handle.setAttribute('aria-haspopup', 'menu');
    this.handle.onclick = event => {
      if (this.suppressNextClick) { this.suppressNextClick = false; return; }
      if (event.shiftKey) {
        this.extendSelection(this.activeIndex);
        return;
      }
      if (event.ctrlKey || event.metaKey) {
        this.toggleSelection(this.activeIndex);
        return;
      }
      this.openMenu(false, false, '', { fromHandle: true });
    };
    this.handle.onkeydown = event => {
      if (event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault();
        event.stopPropagation();
        this.moveByStep(event.key === 'ArrowUp' ? -1 : 1, false, { skipContainers: event.shiftKey });
      }
    };
    const add = this.button('+', 'Insert Block After', 'block-add');
    add.onclick = () => this.openMenu(false, true);
    this.controls.append(this.handle, add);

    this.menu = document.createElement('div');
    this.menu.className = 'block-menu';
    this.menu.setAttribute('role', 'menu');
    this.menu.setAttribute('aria-label', 'Block Actions');
    this.menu.style.position = 'fixed';
    this.menu.hidden = true;

    this.indicator = document.createElement('div');
    this.indicator.className = 'block-drop-indicator';
    this.indicator.style.position = 'fixed';
    this.indicator.hidden = true;

    this.containerHighlight = document.createElement('div');
    this.containerHighlight.className = 'container-drop-target';
    this.containerHighlight.hidden = true;

    this.ghost = document.createElement('div');
    this.ghost.className = 'block-drag-ghost';
    this.ghost.hidden = true;

    this.marquee = document.createElement('div');
    this.marquee.className = 'block-marquee';
    this.marquee.hidden = true;

    this.multiBar = this.createMultiBar();
    this.removeClipboard = installBlockClipboard({
      active: target => this.selectedIndices.size && this.editor.isEditable && this.menu.hidden &&
        !document.querySelector('dialog[open]') && !this.isExternalInputTarget(target),
      serialize: () => this.clipboardSelection(),
      cut: () => this.deleteSelected(),
      paste: text => {
        const nodes = this.editor.schema.nodeFromJSON(parseMarkdown(text)).content;
        if (nodes.size) this.deleteUnits(this.selectedTopUnits(), nodes, { preserveHistorySelection: true });
      },
    });
    document.body.append(this.controls, this.menu, this.indicator, this.containerHighlight, this.ghost, this.marquee, this.multiBar);

    this.boundPointer = event => this.hover(event);
    this.boundScroll = () => { this.positionControls(); this.positionMultiBar(); };
    this.boundTransaction = ({ transaction } = {}) => {
      if (transaction?.getMeta(blockHighlightPluginKey) !== undefined) return;
      const prevUndo = this.lastUndoDepth;
      const nextUndo = undoDepth(this.editor.state);
      this.lastUndoDepth = nextUndo;
      this.lastRedoDepth = redoDepth(this.editor.state);
      const preserveSpec = transaction?.getMeta(preserveBlockSelectionMeta);
      const blockActionMeta = transaction?.getMeta(blockHistoryActionMeta) || this.activePreserveHistoryMeta;
      let restoreFocusToText = false;
      let keepSelectionUpdated = false;

      if (transaction?.docChanged) {
        if (isHistoryTransaction(transaction)) {
          let poppedMeta = null;
          if (nextUndo < prevUndo) {
            const count = prevUndo - nextUndo;
            for (let i = 0; i < count; i++) {
              poppedMeta = this.undoHistoryMeta.pop() ?? null;
              this.redoHistoryMeta.push(poppedMeta);
            }
            if (poppedMeta?.isBlockAction) {
              keepSelectionUpdated = true;
              this.refreshUnitsCache();
              if (poppedMeta.beforeRange) {
                this.selectUnitsInRange(poppedMeta.beforeRange.start, poppedMeta.beforeRange.end, false);
              } else {
                this.clearMultiSelection(true);
              }
            }
          } else if (nextUndo > prevUndo) {
            const count = nextUndo - prevUndo;
            for (let i = 0; i < count; i++) {
              poppedMeta = this.redoHistoryMeta.pop() ?? null;
              this.undoHistoryMeta.push(poppedMeta);
            }
            if (poppedMeta?.isBlockAction) {
              keepSelectionUpdated = true;
              this.refreshUnitsCache();
              if (poppedMeta.afterRange) {
                this.selectUnitsInRange(poppedMeta.afterRange.start, poppedMeta.afterRange.end, Boolean(poppedMeta.focusEnd));
              } else if (typeof poppedMeta.afterNear === 'number') {
                this.selectNavigableNear(poppedMeta.afterNear);
              } else {
                this.clearMultiSelection(true);
              }
            }
          }
          if (!keepSelectionUpdated) {
            restoreFocusToText = this.selectedIndices.size > 0;
            this.clearMultiSelection(false);
          }
        } else {
          if (this.lastRedoDepth === 0) this.redoHistoryMeta = [];
          if (nextUndo > this.undoHistoryMeta.length) {
            while (this.undoHistoryMeta.length < nextUndo - 1) this.undoHistoryMeta.push(null);
            this.undoHistoryMeta.push(blockActionMeta || null);
          } else if (blockActionMeta) {
            if (nextUndo > 0) this.undoHistoryMeta[nextUndo - 1] = blockActionMeta;
          } else if (nextUndo < this.undoHistoryMeta.length) {
            this.undoHistoryMeta.length = nextUndo;
          }

          if (this.preserveSelectionCount > 0 || preserveSpec) {
            keepSelectionUpdated = true;
            const mappedSpans = Array.isArray(preserveSpec)
              ? preserveSpec
              : this.selectedTopUnits().map(({ unit }) => ({
                  start: transaction.mapping.map(unit.position, 1),
                  end: transaction.mapping.map(unit.position + unit.node.nodeSize, -1),
                }));
            this.refreshUnitsCache();
            this.selectedIndices.clear();
            for (const span of mappedSpans) {
              for (let i = 0; i < this.units.length; i++) {
                const candidate = this.units[i];
                if (candidate.position >= span.start && candidate.position < span.end) {
                  const hasAncestor = [...this.selectedIndices].some(idx => {
                    const earlier = this.units[idx];
                    return earlier && candidate.position >= earlier.position && candidate.position < earlier.position + earlier.node.nodeSize;
                  });
                  if (!hasAncestor) this.selectedIndices.add(i);
                }
              }
            }
            const sorted = [...this.selectedIndices].sort((a, b) => a - b);
            this.selectionAnchor = sorted[0] ?? null;
            this.selectionCursor = sorted.at(-1) ?? null;
            if (this.selectionCursor !== null) this.activeIndex = this.selectionCursor;
            this.syncSelectionUI();
          } else {
            this.clearMultiSelection(false);
          }
        }
      }

      if (!keepSelectionUpdated) {
        this.update();
      } else {
        if (this.menu.hidden) this.activeIndex = this.selectionCursor ?? this.activeIndex;
        this.positionControls();
        this.positionMultiBar();
        this.syncHighlight();
      }
      if (restoreFocusToText && !this.editor.isDestroyed && !this.editor.view.hasFocus()) {
        this.editor.view.focus();
      }
    };
    this.boundOutside = event => {
      if (!this.menu.contains(event.target) && !this.controls.contains(event.target) && !this.calloutSubmenu?.contains(event.target)) {
        if (this.menuMode === 'slash') this.slashDismissed = this.currentSlashText();
        this.closeMenu();
      }
      if (this.wrapMenu && !this.wrapMenu.hidden && !this.wrapMenu.contains(event.target) && !this.wrapButton?.contains(event.target)) {
        this.wrapMenu.hidden = true;
      }
    };
    this.boundKey = event => this.keydown(event);
    this.boundEditorKey = event => this.editorKeydown(event);
    this.boundEditorMoveKey = event => this.editorMoveKeydown(event);
    this.boundCanvasClick = event => this.canvasClick(event);
    this.boundHostPointerDown = event => this.hostPointerDown(event);
    this.boundWindowPointerMove = event => this.marqueeMove(event);
    this.boundWindowPointerUp = event => this.marqueeEnd(event);
    this.boundControlsEnter = () => this.syncHighlight();
    this.boundControlsLeave = () => this.syncHighlight();

    document.addEventListener('pointermove', this.boundPointer);
    document.addEventListener('pointermove', this.boundWindowPointerMove);
    document.addEventListener('pointerup', this.boundWindowPointerUp);
    document.addEventListener('pointercancel', this.boundWindowPointerUp);
    host.addEventListener('scroll', this.boundScroll);
    window.addEventListener('resize', this.boundScroll);
    document.addEventListener('pointerdown', this.boundOutside);
    document.addEventListener('keydown', this.boundKey, true);
    editor.view.dom.addEventListener('keydown', this.boundEditorKey);
    // Capture phase: ProseMirror's own arrow handling would otherwise run first and turn the caret into a selection of a neighbouring divider, which then moves instead.
    editor.view.dom.addEventListener('keydown', this.boundEditorMoveKey, true);
    host.addEventListener('click', this.boundCanvasClick);
    host.addEventListener('pointerdown', this.boundHostPointerDown);
    this.controls.addEventListener('pointerenter', this.boundControlsEnter);
    this.controls.addEventListener('pointerleave', this.boundControlsLeave);

    this.handle.addEventListener('pointerdown', event => this.dragStart(event));
    this.handle.addEventListener('pointermove', event => this.dragMove(event));
    this.handle.addEventListener('pointerup', event => this.dragEnd(event, true));
    this.handle.addEventListener('pointercancel', event => this.dragEnd(event, false));

    this.resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
      this.positionControls();
      this.positionMultiBar();
    }) : null;
    this.resizeObserver?.observe(host);
    editor.on('transaction', this.boundTransaction);
    this.update();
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

    const makeIconBtn = (icon, label, action) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      setButtonIcon(btn, icon, label);
      btn.onclick = action;
      return btn;
    };

    const upBtn = makeIconBtn('arrow_upward', 'Move Selected Up', () => this.moveSelectedByStep(-1));
    const downBtn = makeIconBtn('arrow_downward', 'Move Selected Down', () => this.moveSelectedByStep(1));
    const dupBtn = makeIconBtn('content_copy', 'Duplicate Selected', () => this.duplicateSelected());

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

    this.presetsButton = makeIconBtn('format_color_text', 'Style Presets', () => {
      const request = this.stylePresetRequest(this.selectedTopUnits().map(entry => entry.unit));
      if (!request) return;
      const rect = this.presetsButton.getBoundingClientRect();
      this.callbacks.onStylePresets({ ...request, x: rect.left, y: rect.top - 6, above: true });
    });
    this.presetsButton.hidden = !this.callbacks.onStylePresets;
    const delBtn = makeIconBtn('delete', 'Delete Selected', () => this.deleteSelected());
    const clearBtn = makeIconBtn('close', 'Clear Block Selection', () => this.clearMultiSelection());

    bar.append(this.multiCount, upBtn, downBtn, dupBtn, wrapWrap, this.presetsButton, delBtn, clearBtn);
    return bar;
  }

  // A Style Presets request for these units (a handle's block or the selected blocks), or null when
  // none holds a heading or paragraph with text. List items hold list text, never preset targets.
  stylePresetRequest(units) {
    if (!this.callbacks.onStylePresets) return null;
    const styleable = units.filter(unit => unit && unit.kind !== 'listItem' && hasStyleableText(unit.node));
    if (!styleable.length) return null;
    return { ranges: styleable.map(unit => ({ from: unit.position, to: unit.position + unit.node.nodeSize })) };
  }

  button(text, label, className) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = className;
    if (className === 'block-handle' || className === 'block-add') setButtonIcon(button, className === 'block-handle' ? 'drag_indicator' : 'add', label);
    else button.textContent = text;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.onmousedown = event => event.preventDefault();
    return button;
  }

  currentUnit() { return this.units[this.activeIndex]; }

  // An alignment wrapper around a single block is that block's alignment rather than a container: moves carry the wrapper along and land beside it, never inside it.
  movableUnit(unit) {
    let current = unit;
    while (current?.kind === 'containerChild' && alignmentTypes.has(current.parentType) && current.parentContainer.childCount === 1) {
      const wrapper = this.units.find(candidate => candidate.kind !== 'listItem' && candidate.position === current.parentContainerPos);
      if (!wrapper) break;
      current = wrapper;
    }
    return current;
  }

  // A block leaving a shared alignment wrapper takes its alignment with it in a wrapper of its own.
  keepCentering(units, target, mode) {
    const schema = this.editor.schema;
    return units.map(unit => {
      if (unit.kind !== 'containerChild' || !alignmentTypes.has(unit.parentType)) return unit;
      const wrapperStart = unit.parentContainerPos;
      const wrapperEnd = wrapperStart + unit.parentContainer.nodeSize;
      const staysInside = mode === 'into-container'
        ? target.position >= wrapperStart && target.position < wrapperEnd
        : target.position > wrapperStart && target.position < wrapperEnd;
      return staysInside ? unit : { ...unit, node: schema.nodes[unit.parentType].create(null, unit.node) };
    });
  }

  movableEntry(entry) {
    const unit = this.movableUnit(entry.unit);
    return unit === entry.unit ? entry : { index: this.units.indexOf(unit), unit };
  }

  ownRect(unit) {
    if (!unit) return null;
    const element = this.editor.view.nodeDOM(unit.position);
    if (!(element instanceof Element)) return null;
    const outerRect = element.getBoundingClientRect();
    if (unit.node.type.name === 'callout') {
      const title = element.querySelector(':scope > .callout-title');
      const body = element.querySelector(':scope > [data-callout-body]');
      if (title && body && !body.hidden) return title.getBoundingClientRect();
      return outerRect;
    }
    if (unit.node.type.name === 'toggleBlock') {
      const summary = element.querySelector('.toggle-summary');
      if (summary && element.dataset.open === 'true') {
        const summaryRect = summary.getBoundingClientRect();
        return { left: outerRect.left, right: outerRect.right, top: summaryRect.top, bottom: summaryRect.bottom, width: outerRect.width, height: summaryRect.height };
      }
      return outerRect;
    }
    if (unit.kind !== 'listItem') return outerRect;
    let top = Infinity;
    let bottom = -Infinity;
    unit.node.forEach((child, childOffset) => {
      if (listTypes.has(child.type.name) || containerTypes.has(child.type.name)) return;
      const childDom = this.editor.view.nodeDOM(unit.position + 1 + childOffset);
      if (childDom instanceof Element) {
        const childRect = childDom.getBoundingClientRect();
        top = Math.min(top, childRect.top);
        bottom = Math.max(bottom, childRect.bottom);
      }
    });
    if (!Number.isFinite(top)) return outerRect;
    return { left: outerRect.left, right: outerRect.right, top, bottom, width: outerRect.width, height: bottom - top };
  }

  outerRect(unit) {
    if (!unit) return null;
    const element = this.editor.view.nodeDOM(unit.position);
    return element instanceof Element ? element.getBoundingClientRect() : null;
  }

  refreshUnitsCache() {
    const doc = this.editor.state.doc;
    if (this.unitsDoc !== doc) {
      this.unitsDoc = doc;
      this.units = unitsIn(doc);
    }
    return this.units;
  }

  unitIndexForPosition(pos) {
    const units = this.units;
    if (!units.length) return 0;
    let lo = 0;
    let hi = units.length - 1;
    let candidate = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (units[mid].position <= pos) {
        candidate = mid;
        lo = mid + 1;
      } else {
        hi = mid - 1;
      }
    }
    for (let index = candidate; index >= 0; index--) {
      const unit = units[index];
      const unitEnd = unit.position + unit.node.nodeSize;
      if (pos >= unit.position && pos <= unitEnd) return index;
      if (unit.depth === 0 && unitEnd < pos) break;
    }
    return 0;
  }

  clipboardSelection() {
    const { state, view } = this.editor;
    const units = this.selectedTopUnits().map(entry => entry.unit);
    if (!units.length && state.selection.empty) return null;
    const slice = units.length
      ? new Slice(Fragment.fromArray(wrapUnitsAsPayload(units, 'block', null, state.schema)), 0, 0)
      : state.selection.content();
    return view.serializeForClipboard(slice);
  }

  selectedTopUnits() {
    const raw = [...this.selectedIndices]
      .sort((a, b) => a - b)
      .map(index => ({ index, unit: this.units[index] }))
      .filter(entry => entry.unit);
    return raw.filter(entry => !raw.some(other =>
      other !== entry &&
      entry.unit.position >= other.unit.position &&
      entry.unit.position < other.unit.position + other.unit.node.nodeSize
    ));
  }

  extendSelection(targetIndex) {
    if (targetIndex < 0 || targetIndex >= this.units.length) return;
    const anchor = this.selectionAnchor ?? this.activeIndex;
    this.selectionAnchor = anchor;
    const [from, to] = [Math.min(anchor, targetIndex), Math.max(anchor, targetIndex)];
    this.selectedIndices.clear();
    for (let i = from; i <= to; i++) {
      const candidate = this.units[i];
      const hasAncestorInRange = this.units.slice(from, i).some(earlier =>
        candidate.position >= earlier.position && candidate.position < earlier.position + earlier.node.nodeSize
      );
      if (!hasAncestorInRange) this.selectedIndices.add(i);
    }
    if (this.selectedIndices.size && !this.editor.isDestroyed && this.editor.view.hasFocus()) this.editor.view.dom.blur();
    this.syncSelectionUI();
  }

  toggleSelection(targetIndex) {
    if (targetIndex < 0 || targetIndex >= this.units.length) return;
    this.selectionAnchor = targetIndex;
    if (this.selectedIndices.has(targetIndex)) this.selectedIndices.delete(targetIndex);
    else this.selectedIndices.add(targetIndex);
    if (this.selectedIndices.size && !this.editor.isDestroyed && this.editor.view.hasFocus()) this.editor.view.dom.blur();
    this.syncSelectionUI();
  }

  isExternalInputTarget(target) {
    return target instanceof Element && Boolean(target.closest('input, textarea, select, dialog, .properties-panel, #find-bar, #folder-sidebar, #outline-docked-pane, .drafts-panel, .popup-menu, .html-block-editor'));
  }

  isNavigableUnitIndex(index) {
    const unit = this.units[index];
    return Boolean(unit) && this.movableUnit(unit) === unit;
  }

  selectBlock(index) {
    const raw = this.units[index];
    if (!raw) return;
    const unit = this.movableUnit(raw);
    const idx = this.units.indexOf(unit);
    if (idx < 0) return;
    this.selectedIndices = new Set([idx]);
    this.selectionAnchor = idx;
    this.selectionCursor = idx;
    this.activeIndex = idx;
    if (!this.editor.isDestroyed && this.editor.view.hasFocus()) this.editor.view.dom.blur();
    this.positionControls();
    this.syncSelectionUI();
    this.editor.view.nodeDOM(unit.position)?.scrollIntoView?.({ block: 'nearest' });
  }

  stepBlockSelection(direction, extend = false) {
    if (!this.units.length) return;
    const sorted = [...this.selectedIndices].sort((a, b) => a - b);
    const cursor = this.selectionCursor ?? (direction < 0 ? sorted[0] : sorted.at(-1)) ?? this.activeIndex;
    let next = cursor + direction;
    while (next >= 0 && next < this.units.length && !this.isNavigableUnitIndex(next)) next += direction;
    if (next < 0 || next >= this.units.length) return;
    if (extend) {
      this.selectionCursor = next;
      this.activeIndex = next;
      this.extendSelection(next);
      this.positionControls();
      this.editor.view.nodeDOM(this.units[next].position)?.scrollIntoView?.({ block: 'nearest' });
    } else {
      this.selectBlock(next);
    }
  }

  enterSelectedBlock() {
    const idx = this.selectionCursor ?? [...this.selectedIndices].sort((a, b) => a - b)[0];
    const unit = this.units[idx];
    if (!unit || this.editor.isDestroyed) return;
    this.clearMultiSelection();
    const doc = this.editor.state.doc;
    if (isRawBlockType(unit.node.type.name)) {
      openHtmlNodeEditor(this.editor, unit.position);
      return;
    }
    const selection = unit.node.type.name === 'horizontalRule'
      ? Selection.near(doc.resolve(unit.position), 1)
      : TextSelection.near(doc.resolve(Math.min(unit.position + 1, doc.content.size)), 1);
    this.editor.view.dispatch(this.editor.state.tr.setSelection(selection).scrollIntoView());
    this.editor.view.focus();
  }

  clearMultiSelection(sync = true) {
    this.selectedIndices.clear();
    this.selectionAnchor = null;
    this.selectionCursor = null;
    if (this.wrapMenu) this.wrapMenu.hidden = true;
    if (sync) this.syncSelectionUI();
    else {
      this.multiBar.hidden = true;
      this.syncHighlight();
    }
  }

  syncSelectionUI() {
    const topUnits = this.selectedTopUnits();
    this.multiBar.hidden = topUnits.length === 0 || !this.editor.isEditable;
    if (!this.multiBar.hidden) {
      this.multiCount.textContent = `${topUnits.length} ${topUnits.length === 1 ? 'Block' : 'Blocks'}`;
      this.presetsButton.hidden = !this.stylePresetRequest(topUnits.map(entry => entry.unit));
      this.positionMultiBar();
    } else if (this.wrapMenu) {
      this.wrapMenu.hidden = true;
    }
    this.syncHighlight();
  }

  positionMultiBar() {
    if (this.multiBar.hidden) return;
    const hostRect = this.host.getBoundingClientRect();
    const width = this.multiBar.offsetWidth || 280;
    const left = Math.max(8, Math.min(hostRect.left + hostRect.width / 2 - width / 2, window.innerWidth - width - 8));
    const top = Math.max(hostRect.top + 8, Math.min(hostRect.bottom - 48, window.innerHeight - 52));
    this.multiBar.style.left = `${Math.round(left)}px`;
    this.multiBar.style.top = `${Math.round(top)}px`;
  }

  setHighlights(targets) {
    const key = targets.map(t => `${t.from}:${t.to}:${t.className}`).join('|');
    if (key === this.lastHighlightKey || this.editor.isDestroyed) return;
    this.lastHighlightKey = key;
    this.editor.view.dispatch(this.editor.state.tr.setMeta(blockHighlightPluginKey, targets));
  }

  syncHighlight() {
    if (!this.editor.isEditable) { this.setHighlights([]); return; }
    const ranges = this.selectedTopUnits().map(({ unit }) => ({
      from: unit.position,
      to: unit.position + unit.node.nodeSize,
      className: 'block-multi-selected',
    }));
    const unit = this.currentUnit();
    const menuOpen = !this.menu.hidden && this.menuMode !== 'slash' && this.menuMode !== 'inline';
    const hoveringControls = this.controls.matches(':hover') || this.controls.contains(document.activeElement);
    if (unit && (menuOpen || this.dragState?.active || hoveringControls)) {
      ranges.push({ from: unit.position, to: unit.position + unit.node.nodeSize, className: 'block-menu-target' });
    }
    this.setHighlights(ranges);
  }

  hover(event) {
    if (this.dragState || this.marqueeState) return;
    if (!this.menu.hidden || !this.editor.isEditable) return;
    const hostRect = this.host.getBoundingClientRect();
    if (this.controls.contains(event.target)) { this.controls.classList.remove('controls-hidden'); this.syncHighlight(); return; }
    if (event.clientX < hostRect.left || event.clientX > hostRect.right || event.clientY < hostRect.top || event.clientY > hostRect.bottom) return;

    this.controls.classList.remove('controls-hidden');
    const current = this.currentUnit();
    const currentRect = this.ownRect(current);
    const controlsRect = this.controls.getBoundingClientRect();
    const lockTop = currentRect ? Math.min(currentRect.top, controlsRect.top) - 4 : 0;
    const lockBottom = currentRect ? Math.max(currentRect.bottom, controlsRect.bottom) + 4 : 0;
    if (currentRect && !this.controls.hidden && event.clientX >= controlsRect.left - 4 && event.clientX <= currentRect.left && event.clientY >= lockTop && event.clientY <= lockBottom) {
      this.syncHighlight();
      return;
    }

    let bestIndex = -1;
    let bestDepth = -1;
    let bestDistance = Infinity;
    for (let index = 0; index < this.units.length; index++) {
      const unit = this.units[index];
      const rect = this.ownRect(unit);
      if (!rect) continue;
      if (event.clientY >= rect.top && event.clientY <= rect.bottom) {
        if (bestDistance > 0 || unit.depth >= bestDepth) {
          bestIndex = index;
          bestDepth = unit.depth;
          bestDistance = 0;
        }
      } else if (bestDistance > 0) {
        const distance = event.clientY < rect.top ? rect.top - event.clientY : event.clientY - rect.bottom;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestIndex = index;
          bestDepth = unit.depth;
        }
      }
    }
    if (bestIndex >= 0 && bestIndex !== this.activeIndex) {
      this.activeIndex = bestIndex;
      this.positionControls();
    }
    this.syncHighlight();
  }

  positionControls() {
    if (this.editor.isDestroyed) return;
    const unit = this.currentUnit();
    const rect = this.ownRect(unit);
    if (!rect) { this.controls.hidden = true; return; }
    const hostRect = this.host.getBoundingClientRect();
    this.controls.hidden = !this.editor.isEditable || rect.bottom < hostRect.top || rect.top > hostRect.bottom || hostRect.height === 0;
    const offset = unit.kind === 'listItem' && unit.listType !== 'taskList' ? 84 : 68;
    this.controls.style.left = `${Math.max(4, rect.left - offset)}px`;
    const lineCenter = firstLineCenter(this.editor.view.nodeDOM(unit.position));
    const desiredTop = lineCenter !== null ? lineCenter - 13 : rect.height < 26 ? rect.top + (rect.height - 26) / 2 : rect.top;
    this.controls.style.top = `${Math.max(hostRect.top, Math.min(desiredTop, hostRect.bottom - 26))}px`;
  }

  hostPointerDown(event) {
    if (!this.editor.isEditable || event.button !== 0) return;
    if (
      event.target.closest?.('.properties-panel, .block-controls, .block-menu, .bubble-menu, .multi-block-bar, .link-popover, .code-block-header, .code-lang-popover, .code-block-collapse-footer, .image-pill, .image-resize-handle, .image-lightbox, .table-row-handle, .table-col-handle, .table-add-col, .table-add-row, .callout-title, a, button, input, select, textarea')
    ) return;

    const hostRect = this.host.getBoundingClientRect();
    const domRect = this.editor.view.dom.getBoundingClientRect();
    const topUnits = this.units.filter(u => u.depth === 0);
    const lefts = topUnits.map(u => this.outerRect(u)?.left).filter(Number.isFinite);
    const firstBlockLeft = lefts.length ? Math.min(...lefts) : domRect.left + 72;
    const lastUnit = topUnits.at(-1);
    const lastBottom = lastUnit ? this.outerRect(lastUnit)?.bottom ?? domRect.top : domRect.top;
    const inLeftGutter = event.clientX < firstBlockLeft - 4 && event.clientX >= hostRect.left;
    const belowLastBlock = event.clientY > lastBottom + 4;
    if (!inLeftGutter && !belowLastBlock) {
      if (!event.shiftKey && !event.ctrlKey && !event.metaKey) this.clearMultiSelection();
      return;
    }

    this.marqueeState = {
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      additive: event.ctrlKey || event.metaKey,
      baseSelected: new Set((event.ctrlKey || event.metaKey) ? this.selectedIndices : []),
    };
  }

  marqueeMove(event) {
    if (!this.marqueeState) return;
    const dx = event.clientX - this.marqueeState.startX;
    const dy = event.clientY - this.marqueeState.startY;
    if (!this.marqueeState.active) {
      if (Math.hypot(dx, dy) < 6) return;
      this.marqueeState.active = true;
      this.closeMenu();
      if (!this.editor.isDestroyed && this.editor.view.hasFocus()) this.editor.view.dom.blur();
      window.getSelection()?.removeAllRanges();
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

    const hit = new Set(this.marqueeState.baseSelected);
    for (let index = 0; index < this.units.length; index++) {
      const unit = this.units[index];
      const rect = this.ownRect(unit);
      if (!rect) continue;
      if (rect.bottom >= top && rect.top <= bottom) {
        const coveredByContainer = [...hit].some(otherIdx => {
          const other = this.units[otherIdx];
          return other && unit.position >= other.position && unit.position < other.position + other.node.nodeSize;
        });
        if (!coveredByContainer) hit.add(index);
      }
    }
    this.selectedIndices = hit;
    this.syncSelectionUI();
  }

  marqueeEnd() {
    if (!this.marqueeState) return;
    const { active } = this.marqueeState;
    this.marqueeState = null;
    this.marquee.hidden = true;
    if (active) {
      this.suppressNextClick = true;
      const sorted = [...this.selectedIndices].sort((a, b) => a - b);
      this.selectionAnchor = sorted[0] ?? null;
      this.selectionCursor = sorted.at(-1) ?? null;
      if (this.selectionCursor !== null) this.activeIndex = this.selectionCursor;
    }
  }

  editorMoveKeydown(event) {
    // Keys typed in an HTML block's source editor (src/html-block-editor.js) belong to it.
    if (this.isExternalInputTarget(event.target)) return;
    if (
      event.key === 'Escape'
      && !event.defaultPrevented
      && !event.ctrlKey
      && !event.metaKey
      && !event.altKey
      && !event.shiftKey
      && this.editor.isEditable
      && this.menu.hidden
      && !this.selectedIndices.size
      && !document.querySelector('dialog[open]')
    ) {
      event.preventDefault();
      event.stopImmediatePropagation();
      this.selectBlock(this.unitIndexForPosition(this.editor.state.selection.$from.pos));
      return;
    }
    if (event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && event.key === 'Delete') {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (this.selectedIndices.size) this.deleteSelected();
      else {
        this.activeIndex = this.unitIndexForPosition(this.editor.state.selection.$from.pos);
        this.deleteBlock();
      }
      return;
    }
    if (event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const direction = event.key === 'ArrowUp' ? -1 : 1;
      const options = { skipContainers: event.shiftKey };
      if (this.selectedIndices.size) this.moveSelectedByStep(direction, options);
      else {
        this.activeIndex = this.unitIndexForPosition(this.editor.state.selection.$from.pos);
        this.moveByStep(direction, true, options);
      }
    }
  }

  editorKeydown(event) {
    if (!this.selectedIndices.size && (event.ctrlKey || event.metaKey || event.altKey)) return;
    if (this.selectedIndices.size && (event.key === 'Delete' || event.key === 'Backspace')) {
      event.preventDefault();
      event.stopPropagation();
      this.deleteSelected();
      return;
    }
    if (!event.defaultPrevented && this.selectedIndices.size && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && shortcutKey(event) === 'd') {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      this.duplicateSelected();
      return;
    }
    if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key.length === 1 || ['Enter', 'Backspace', 'Delete'].includes(event.key))) {
      this.controls.classList.add('controls-hidden');
      if (this.selectedIndices.size) this.clearMultiSelection(false);
      this.syncHighlight();
    }
  }

  canvasClick(event) {
    if (this.suppressNextClick) { this.suppressNextClick = false; return; }
    if (!this.editor.isEditable || event.button !== 0) return;
    const blocks = [...this.editor.view.dom.children];
    const lastDom = blocks.at(-1);
    if (!lastDom) return;
    const lastRect = lastDom.getBoundingClientRect();
    if (event.clientY <= lastRect.bottom + 4) return;
    const doc = this.editor.state.doc;
    const lastNode = doc.lastChild;
    if (lastNode && lastNode.type.name === 'paragraph' && lastNode.content.size === 0) {
      this.editor.commands.focus('end');
      return;
    }
    const endPos = doc.content.size;
    const tr = this.editor.state.tr.insert(endPos, this.editor.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.near(tr.doc.resolve(endPos + 1)));
    this.editor.view.dispatch(tr.scrollIntoView());
    this.editor.commands.focus();
  }

  currentSlashText() {
    const selection = this.editor.state.selection;
    const paragraph = selection.$from.parent;
    const before = paragraph.textContent.slice(0, selection.$from.parentOffset);
    return before.match(/(?:^|\s)(\/[\w ]*)$/)?.[1] || null;
  }

  update() {
    if (this.editor.isDestroyed) return;
    this.refreshUnitsCache();
    if (this.menu.hidden) this.activeIndex = this.unitIndexForPosition(this.editor.state.selection.$from.pos);
    this.activeIndex = Math.max(0, Math.min(this.activeIndex, this.units.length - 1));
    this.positionControls();
    this.positionMultiBar();
    const selection = this.editor.state.selection;
    const paragraph = selection.$from.parent;
    const beforeCursor = paragraph.textContent.slice(0, selection.$from.parentOffset);
    const slashMatch = paragraph.type.name === 'paragraph' && selection.empty ? beforeCursor.match(/(?:^|\s)(\/[\w ]*)$/) : null;
    const slashQuery = slashMatch ? slashMatch[1] : null;
    if (slashQuery && slashQuery !== this.slashDismissed) {
      const tokenOffset = slashMatch.index + (slashMatch[0].length - slashQuery.length);
      this.slashRange = { from: selection.$from.start() + tokenOffset, to: selection.$from.pos };
      this.slashQuery = slashQuery.slice(1);
      if (this.menu.hidden || this.menuMode === 'slash') this.openMenu(true, false, this.slashQuery);
    } else if (this.menuMode === 'slash') this.closeMenu(false);
    if (!slashQuery) { this.slashDismissed = null; this.slashQuery = ''; }
    this.syncHighlight();
  }

  // ==> Section 3 - Menus And Keyboard Interaction <==
  isUnitSelected(index) {
    if (!this.selectedIndices.size) return false;
    const unit = this.units[index];
    if (!unit) return false;
    if (this.selectedIndices.has(index)) return true;
    const movable = this.movableUnit(unit);
    const movableIndex = movable === unit ? index : this.units.indexOf(movable);
    if (movableIndex >= 0 && this.selectedIndices.has(movableIndex)) return true;
    return this.selectedTopUnits().some(entry => (
      unit.position >= entry.unit.position
      && unit.position < entry.unit.position + entry.unit.node.nodeSize
    ));
  }

  openMenu(slash, insert = false, query = '', { fromHandle = false } = {}) {
    if (!this.editor.isEditable) return;
    this.closeCalloutSubmenu();
    if (fromHandle && !slash && !insert && this.selectedIndices.size > 0 && !this.isUnitSelected(this.activeIndex)) {
      this.clearMultiSelection();
    }
    this.menuMode = slash ? 'slash' : insert ? 'insert' : 'actions';
    this.menuSlash = Boolean(slash);
    this.menuInsert = Boolean(insert);
    this.menuOpenedFromHandle = Boolean(fromHandle && !slash && !insert);
    this.menu.hidden = false;
    this.menu.replaceChildren();
    this.calloutTrigger = null;
    this.calloutCaret = null;
    this.calloutSubmenuAction = null;
    const title = document.createElement('div');
    title.className = 'block-menu-title';
    title.textContent = slash || insert ? 'Insert Block' : 'Turn Into';
    this.menu.append(title);
    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'block-menu-filter';
    filterInput.placeholder = 'Filter…';
    filterInput.setAttribute('aria-label', slash || insert ? 'Filter Insert Blocks' : 'Filter Turn Into Blocks');
    filterInput.spellcheck = false;
    filterInput.value = query;
    this.menu.append(filterInput);
    const selectedEntries = (!slash && !insert && this.selectedIndices.size > 0) ? this.selectedTopUnits() : [];
    const hasTable = node => {
      let found = node?.type.name === 'table';
      node?.descendants(child => { if (child.type.name === 'table') found = true; });
      return found;
    };
    const current = this.currentUnit();
    const hasConvertible = selectedEntries.length
      ? selectedEntries.some(entry => entry.unit && !hasTable(entry.unit.node) && !isFixedBlock(entry.unit.node))
      : Boolean(current && !hasTable(current.node) && !isFixedBlock(current.node));
    const allowCodeBlock = selectedEntries.length > 0 || Boolean(current);
    const format = this.callbacks.getFormatFilter?.() ?? null;
    const types = blockTypes.filter(type => {
      const schemaKey = type.key.replace(/heading\d/, 'heading').replace('toggle', 'toggleBlock');
      return (['properties', 'emoji', 'mermaid', 'footnote'].includes(type.key) || Boolean(this.editor.schema.nodes[schemaKey])) && isFormatFeatureVisible(format, type.key);
    });
    const typeButtons = [];
    const promoButtons = [];
    for (const type of types) {
      const canConvert = type.key === 'codeBlock' ? allowCodeBlock : hasConvertible;
      if (!slash && !insert && (!canConvert || type.insertOnly)) continue;
      const btn = this.addMenuItem(type.label, () => this.chooseType(type.key, slash, insert), false, type.key);
      btn.dataset.filterText = `${type.label} ${type.key} ${type.aliases.join(' ')}`.toLowerCase();
      if (type.key === 'callout') {
        btn.classList.add('has-submenu');
        const caret = document.createElement('span');
        caret.className = 'block-menu-submenu-caret';
        caret.setAttribute('aria-hidden', 'true');
        caret.textContent = '▸';
        btn.append(caret);
        this.calloutTrigger = btn;
        this.calloutCaret = caret;
        this.calloutSubmenuAction = calloutType => this.chooseType('callout', slash, insert, calloutType);
        btn.onpointerenter = () => {
          if (!filterInput.value.trim()) this.openCalloutSubmenu(btn, this.calloutSubmenuAction);
        };
        typeButtons.push(btn);
        for (const ct of STANDARD_CALLOUT_TYPES) {
          const promo = document.createElement('button');
          promo.type = 'button';
          promo.className = 'block-menu-item block-type-item callout-promo-item';
          promo.setAttribute('role', 'menuitem');
          promo.hidden = true;
          promo.dataset.calloutType = ct.value;
          promo.dataset.filterText = `callout ${ct.label} ${ct.value} ${(ct.aliases || []).join(' ')}`.toLowerCase();
          const dot = document.createElement('span');
          dot.className = 'callout-type-dot';
          dot.dataset.calloutTone = ct.tone;
          promo.append(dot, document.createTextNode(`Callout: ${ct.label}`));
          promo.onclick = () => this.chooseType('callout', slash, insert, ct.value);
          promo.onpointerenter = () => this.closeCalloutSubmenu();
          promoButtons.push(promo);
        }
      } else {
        btn.onpointerenter = () => this.closeCalloutSubmenu();
        typeButtons.push(btn);
      }
    }
    let divider = null;
    const actionButtons = [];
    if (!slash && !insert) {
      if (typeButtons.length) {
        divider = document.createElement('hr');
        divider.className = 'block-menu-divider';
        divider.setAttribute('role', 'separator');
        this.menu.append(divider);
      }
      const canMoveUp = this.findAdjacentTarget(-1) !== null;
      const canMoveDown = this.findAdjacentTarget(1) !== null;
      const presetRequest = this.stylePresetRequest(selectedEntries.length ? selectedEntries.map(entry => entry.unit) : [current]);
      for (const [label, icon, disabled, handler] of [
        ...(presetRequest ? [['Style Presets…', 'presets', false, () => {
          const rect = this.controls.getBoundingClientRect();
          this.closeMenu();
          this.callbacks.onStylePresets({ ...presetRequest, x: rect.left, y: rect.bottom + 4 });
        }]] : []),
        ['View In Source', 'viewSource', false, () => {
          const { position } = current;
          this.closeMenu();
          this.callbacks.onViewInSource?.(position);
        }],
        ['Duplicate Block', 'duplicate', false, () => this.duplicateBlock()],
        ['Move Up', 'up', !canMoveUp, () => this.moveByStep(-1)],
        ['Move Down', 'down', !canMoveDown, () => this.moveByStep(1)],
        ['Delete Block', 'delete', false, () => this.deleteBlock()],
      ]) {
        const btn = this.addMenuItem(label, handler, disabled, icon);
        btn.dataset.filterText = label.toLowerCase();
        btn.onpointerenter = () => this.closeCalloutSubmenu();
        actionButtons.push(btn);
      }
    }
    const empty = document.createElement('div');
    empty.className = 'block-menu-empty';
    empty.textContent = 'No Matching Blocks';
    empty.hidden = true;
    this.menu.append(empty);

    const applyMenuFilter = rawNeedle => {
      const needle = rawNeedle.trim().toLowerCase();
      let anyType = false;
      let anyAction = false;
      if (needle) this.closeCalloutSubmenu();
      if (this.calloutCaret) this.calloutCaret.hidden = Boolean(needle);
      for (const btn of typeButtons) {
        const match = !needle || btn.dataset.filterText.includes(needle);
        btn.hidden = !match;
        if (match) anyType = true;
      }
      let afterEl = this.calloutTrigger;
      for (const promo of promoButtons) {
        const match = Boolean(needle) && promo.dataset.filterText.includes(needle);
        promo.hidden = !match;
        if (match) {
          anyType = true;
          if (afterEl?.parentElement === this.menu) {
            afterEl.after(promo);
            afterEl = promo;
          } else {
            this.menu.insertBefore(promo, divider || empty);
          }
        } else {
          promo.remove();
        }
      }
      for (const btn of actionButtons) {
        const match = !needle || btn.dataset.filterText.includes(needle);
        btn.hidden = !match;
        if (match) anyAction = true;
      }
      if (divider) divider.hidden = !anyType || !anyAction;
      empty.hidden = anyType || anyAction;
      this.highlightedIndex = 0;
      this.highlightMenu();
    };
    filterInput.oninput = () => applyMenuFilter(filterInput.value);
    applyMenuFilter(query);

    const rectangle = this.controls.getBoundingClientRect();
    const coordinates = slash ? this.editor.view.coordsAtPos(this.editor.state.selection.from) : rectangle;
    const menuHeight = this.menu.offsetHeight || 220;
    const fitsBelow = coordinates.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? coordinates.bottom + 4 : Math.max(8, coordinates.top - menuHeight - 4);
    this.menu.style.left = `${Math.max(8, Math.min(coordinates.left, window.innerWidth - 240))}px`;
    this.menu.style.top = `${Math.round(top)}px`;
    this.syncHighlight();
    if (!slash) filterInput.focus({ preventScroll: true });
  }

  addMenuItem(label, action, disabled = false, iconKey = null) {
    const button = this.button(label, label, 'block-menu-item');
    if (iconKey) setMenuItemLabel(button, iconKey, label);
    button.setAttribute('role', 'menuitem');
    button.disabled = disabled;
    button.onclick = action;
    this.menu.append(button);
    return button;
  }

  visibleMenuButtons() {
    return [...this.menu.querySelectorAll('button:not(:disabled)')].filter(button => !button.hidden);
  }

  syncFormatFilter() {
    const format = this.callbacks.getFormatFilter?.() ?? null;
    if (this.wrapMenu) {
      for (const item of this.wrapMenu.children) {
        if (item.dataset?.feature) item.hidden = !isFormatFeatureVisible(format, item.dataset.feature);
      }
    }
  }

  highlightMenu() {
    const visible = this.visibleMenuButtons();
    if (this.highlightedIndex >= visible.length) this.highlightedIndex = 0;
    for (const button of this.menu.querySelectorAll('button')) button.classList.remove('selected');
    visible.forEach((button, index) => button.classList.toggle('selected', index === this.highlightedIndex));
    visible[this.highlightedIndex]?.scrollIntoView?.({ block: 'nearest' });
  }

  openInlineMenu() {
    if (!this.editor.isEditable) return false;
    this.callbacks.onHideBubbleMenu?.();
    this.closeCalloutSubmenu();
    const { from: selFrom, to: selTo } = this.editor.state.selection;
    this.menuMode = 'inline';
    this.menuSlash = false;
    this.menuInsert = false;
    this.menuOpenedFromHandle = false;
    this.menu.hidden = false;
    this.menu.setAttribute('aria-label', 'Format Selection');
    this.menu.replaceChildren();
    this.calloutTrigger = null;
    this.calloutCaret = null;
    this.calloutSubmenuAction = null;

    const filterInput = document.createElement('input');
    filterInput.type = 'search';
    filterInput.className = 'block-menu-filter';
    filterInput.placeholder = 'Filter formatting…';
    filterInput.setAttribute('aria-label', 'Filter Formatting');
    filterInput.spellcheck = false;
    this.menu.append(filterInput);

    const groups = buildInlineCommands({
      format: this.callbacks.getFormatFilter?.() ?? null,
      savedColors: this.callbacks.getSavedColors?.() ?? [],
    });
    const sections = [];

    for (const group of groups) {
      const title = document.createElement('div');
      title.className = 'block-menu-title';
      title.textContent = group.section;
      this.menu.append(title);
      const sectionButtons = [];

      for (const item of group.items) {
        const button = this.button(item.label, item.label, 'block-menu-item');
        button.setAttribute('role', 'menuitem');
        if (item.icon) {
          setMenuItemLabel(button, item.icon, item.label);
        } else if (item.swatch) {
          button.classList.add('block-type-item');
          const dot = document.createElement('span');
          dot.className = 'inline-color-dot';
          dot.style.backgroundColor = item.swatch;
          button.replaceChildren(dot, document.createTextNode(item.label));
        } else if (item.fontFamily) {
          button.style.fontFamily = item.fontFamily;
        }
        button.dataset.filterText = [item.label, ...(item.aliases || [])].join(' ').toLowerCase();
        button.onclick = () => {
          const savedScrollTop = this.host.scrollTop;
          this.closeMenu();
          this.editor.view.focus({ preventScroll: true });
          const currentSel = this.editor.state.selection;
          if (currentSel.from !== selFrom || currentSel.to !== selTo) {
            this.editor.view.dispatch(
              this.editor.state.tr.setSelection(TextSelection.create(this.editor.state.doc, selFrom, selTo)),
            );
          }
          this.callbacks.onInlineCommand?.(item.command, item.value);
          this.host.scrollTop = savedScrollTop;
        };
        this.menu.append(button);
        sectionButtons.push(button);
      }

      sections.push({ title, buttons: sectionButtons });
    }

    const empty = document.createElement('div');
    empty.className = 'block-menu-empty';
    empty.textContent = 'No Matching Commands';
    empty.hidden = true;
    this.menu.append(empty);

    const applyFilter = rawNeedle => {
      const needle = rawNeedle.trim().toLowerCase();
      let anyVisible = false;
      for (const section of sections) {
        let sectionVisible = false;
        for (const button of section.buttons) {
          const match = !needle || button.dataset.filterText.includes(needle);
          button.hidden = !match;
          if (match) {
            sectionVisible = true;
            anyVisible = true;
          }
        }
        section.title.hidden = !sectionVisible;
      }
      empty.hidden = anyVisible;
      this.highlightedIndex = 0;
      this.highlightMenu();
    };
    filterInput.oninput = () => applyFilter(filterInput.value);
    applyFilter('');

    const coordinates = this.editor.view.coordsAtPos(selFrom);
    const menuWidth = this.menu.offsetWidth || 230;
    const menuHeight = this.menu.offsetHeight || 260;
    const fitsBelow = coordinates.bottom + 4 + menuHeight <= window.innerHeight - 8;
    const top = fitsBelow ? coordinates.bottom + 4 : Math.max(8, coordinates.top - menuHeight - 4);
    this.menu.style.left = `${Math.max(8, Math.min(coordinates.left, window.innerWidth - menuWidth - 8))}px`;
    this.menu.style.top = `${Math.round(top)}px`;
    this.syncHighlight();
    filterInput.focus({ preventScroll: true });
    return true;
  }

  openTurnIntoMenu() {
    if (!this.editor.isEditable || !this.units.length) return false;
    if (!this.menu.hidden && (this.menuMode === 'actions' || this.menuMode === 'inline')) {
      this.closeMenu();
      this.editor.view.focus();
      return true;
    }
    if (!this.selectedIndices.size) {
      const selection = this.editor.state.selection;
      if (!selection.empty && selection.$from.parent.type.name !== 'codeBlock' && selection.$to.parent.type.name !== 'codeBlock') {
        return this.openInlineMenu();
      }
    }
    const unitIdx = this.selectedIndices.size
      ? (this.selectionCursor ?? [...this.selectedIndices].sort((a, b) => a - b)[0])
      : this.unitIndexForPosition(this.editor.state.selection.$from.pos);
    this.activeIndex = Math.max(0, Math.min(unitIdx ?? 0, this.units.length - 1));
    this.controls.classList.remove('controls-hidden');
    this.positionControls();
    this.openMenu(false, false);
    return true;
  }

  keydown(event) {
    if (this.dragState?.active && event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      this.cancelDrag();
      return;
    }
    if (
      isTurnIntoShortcut(event)
      && !event.defaultPrevented
      && this.editor.isEditable
      && !document.querySelector('dialog[open]')
      && !this.isExternalInputTarget(event.target)
      && (this.editor.view.dom.contains(event.target) || this.menu.contains(event.target) || this.selectedIndices.size)
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.openTurnIntoMenu();
      return;
    }
    if (
      this.selectedIndices.size
      && this.menu.hidden
      && this.editor.isEditable
      && !document.querySelector('dialog[open]')
      && !this.isExternalInputTarget(event.target)
    ) {
      if (event.key === 'Escape') {
        event.preventDefault(); event.stopPropagation();
        this.clearMultiSelection();
        return;
      }
      if (event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); event.stopImmediatePropagation();
        this.moveSelectedByStep(event.key === 'ArrowUp' ? -1 : 1, { skipContainers: event.shiftKey });
        return;
      }
      if (!event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key)) {
        event.preventDefault(); event.stopPropagation();
        this.stepBlockSelection(event.key === 'ArrowUp' ? -1 : 1, event.shiftKey);
        return;
      }
      if (!event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && event.key === 'Enter' && !event.target?.closest?.('.multi-block-bar button')) {
        event.preventDefault(); event.stopPropagation();
        this.enterSelectedBlock();
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey && (event.key === 'Delete' || event.key === 'Backspace')) {
        event.preventDefault(); event.stopPropagation();
        this.deleteSelected();
        return;
      }
      if (!event.defaultPrevented && (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && shortcutKey(event) === 'd') {
        event.preventDefault(); event.stopPropagation(); event.stopImmediatePropagation();
        this.duplicateSelected();
        return;
      }
      const key = shortcutKey(event);
      if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && key === 'z') {
        event.preventDefault(); event.stopPropagation();
        if (undo(this.editor.state, this.editor.view.dispatch) && !this.selectedIndices.size) {
          this.editor.commands.focus();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'y' || (event.shiftKey && key === 'z'))) {
        event.preventDefault(); event.stopPropagation();
        if (redo(this.editor.state, this.editor.view.dispatch) && !this.selectedIndices.size) {
          this.editor.commands.focus();
        }
        return;
      }
    }
    if (!this.menu.hidden && event.key === 'Escape' && !document.querySelector('dialog[open]')) {
      event.preventDefault(); event.stopPropagation();
      if (this.calloutSubmenu) {
        this.closeCalloutSubmenu();
        return;
      }
      const selectFromHandle = this.menuOpenedFromHandle;
      const targetIndex = this.activeIndex;
      const wasInline = this.menuMode === 'inline';
      this.slashDismissed = this.menuMode === 'slash' ? this.currentSlashText() : null;
      this.closeMenu();
      if (selectFromHandle) {
        if (targetIndex >= 0 && targetIndex < this.units.length) this.selectBlock(targetIndex);
      } else if (wasInline) {
        this.editor.view.focus();
      } else if (!this.selectedIndices.size) {
        this.editor.view.focus();
      }
      return;
    }
    if (this.menu.hidden || (this.menuMode === 'slash' ? (!this.editor.view.dom.contains(event.target) && !this.menu.contains(event.target) && !this.calloutSubmenu?.contains(event.target)) : (!this.menu.contains(event.target) && !this.calloutSubmenu?.contains(event.target)))) return;
    if (this.calloutSubmenu) {
      const subButtons = [...this.calloutSubmenu.querySelectorAll('button:not(:disabled)')];
      if (event.key === 'ArrowLeft') {
        event.preventDefault(); event.stopPropagation();
        this.closeCalloutSubmenu();
        return;
      }
      if (['ArrowDown', 'ArrowUp'].includes(event.key) && subButtons.length) {
        event.preventDefault(); event.stopPropagation();
        const currentIdx = subButtons.findIndex(btn => btn.classList.contains('selected'));
        const nextIdx = ((currentIdx >= 0 ? currentIdx : 0) + (event.key === 'ArrowDown' ? 1 : -1) + subButtons.length) % subButtons.length;
        subButtons.forEach((btn, i) => btn.classList.toggle('selected', i === nextIdx));
        subButtons[nextIdx].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (event.key === 'Enter' && subButtons.length) {
        event.preventDefault(); event.stopPropagation();
        (subButtons.find(btn => btn.classList.contains('selected')) || subButtons[0]).click();
        return;
      }
    }
    const buttons = this.visibleMenuButtons();
    if (
      event.key === 'ArrowRight'
      && this.calloutTrigger
      && buttons[this.highlightedIndex] === this.calloutTrigger
      && !this.calloutCaret?.hidden
      && this.calloutSubmenuAction
    ) {
      event.preventDefault(); event.stopPropagation();
      this.openCalloutSubmenu(this.calloutTrigger, this.calloutSubmenuAction);
      return;
    }
    if (['ArrowDown', 'ArrowUp'].includes(event.key) && buttons.length) {
      event.preventDefault(); event.stopPropagation();
      this.highlightedIndex = (this.highlightedIndex + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length;
      this.highlightMenu();
      buttons[this.highlightedIndex].scrollIntoView({ block: 'nearest' });
      if (this.menuMode !== 'slash' && !this.menu.querySelector('.block-menu-filter')) buttons[this.highlightedIndex].focus();
    } else if (event.key === 'Enter' && buttons.length) {
      event.preventDefault(); event.stopPropagation();
      buttons[this.highlightedIndex].click();
    }
  }

  openCalloutSubmenu(triggerBtn, onSelectType) {
    this.closeCalloutSubmenu();
    const submenu = document.createElement('div');
    submenu.className = 'block-menu block-dropdown-menu callout-submenu';
    submenu.setAttribute('role', 'menu');
    submenu.setAttribute('aria-label', 'Callout Types');
    submenu.style.position = 'fixed';
    submenu.style.visibility = 'hidden';
    submenu.onmousedown = event => event.preventDefault();
    const subButtons = [];
    for (const ct of STANDARD_CALLOUT_TYPES) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'block-menu-item block-type-item';
      item.setAttribute('role', 'menuitem');
      item.dataset.calloutType = ct.value;
      const dot = document.createElement('span');
      dot.className = 'callout-type-dot';
      dot.dataset.calloutTone = ct.tone;
      item.append(dot, document.createTextNode(ct.label));
      item.onpointerenter = () => subButtons.forEach(btn => btn.classList.toggle('selected', btn === item));
      item.onclick = () => onSelectType(ct.value);
      submenu.append(item);
      subButtons.push(item);
    }
    if (subButtons[0]) subButtons[0].classList.add('selected');
    document.body.append(submenu);
    const rect = triggerBtn.getBoundingClientRect();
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

  closeMenu(resetMode = true) {
    this.closeCalloutSubmenu();
    if (document.activeElement instanceof HTMLElement && this.menu.contains(document.activeElement)) {
      document.activeElement.blur();
    }
    this.menu.hidden = true;
    this.menu.setAttribute('aria-label', 'Block Actions');
    this.menuOpenedFromHandle = false;
    this.calloutTrigger = null;
    this.calloutCaret = null;
    this.calloutSubmenuAction = null;
    if (resetMode) this.menuMode = null;
    this.syncHighlight();
  }

  // ==> Section 4 - Undoable Unit & Multi-Block Operations <==
  selectionRangeFromEntries(entries) {
    if (!entries?.length) return null;
    const first = entries[0].unit;
    const last = entries.at(-1).unit;
    return { start: first.position, end: last.position + last.node.nodeSize };
  }

  closeHistoryBoundary() {
    if (!this.editor.isDestroyed) this.editor.view.dispatch(closeHistory(this.editor.state.tr));
  }

  preservingSelection(callback, historyMeta = null) {
    this.preserveSelectionCount++;
    const prevOverride = this.activePreserveHistoryMeta;
    if (historyMeta) this.activePreserveHistoryMeta = historyMeta;
    try { return callback(); }
    finally {
      this.preserveSelectionCount--;
      this.activePreserveHistoryMeta = prevOverride;
    }
  }

  dispatch(transaction, position, focusControls = false, { preserveScroll = false, historyMeta = null } = {}) {
    const safePosition = Math.min(Math.max(0, position), transaction.doc.content.size);
    transaction.setSelection(TextSelection.near(transaction.doc.resolve(safePosition)));
    if (historyMeta) transaction.setMeta(blockHistoryActionMeta, historyMeta);
    this.closeMenu();
    const prepared = preserveScroll ? transaction : transaction.scrollIntoView();
    this.editor.view.dispatch(closeHistory(prepared));
    if (!focusControls) this.editor.commands.focus();
  }

  replaceListItemWithNodes(unit, nodes, insertAfter, keepSelection = false) {
    const schema = this.editor.schema;
    const listType = unit.listType;
    const beforeItems = [];
    const afterItems = [];
    unit.parentList.forEach((child, offset, index) => {
      if (index < unit.indexInList) beforeItems.push(child);
      else if (index === unit.indexInList && insertAfter) beforeItems.push(child);
      else if (index > unit.indexInList) afterItems.push(child);
    });
    const replacement = [];
    if (beforeItems.length) replacement.push(schema.nodes[listType].create(unit.parentList.attrs, beforeItems));
    const insertedOffset = replacement.reduce((size, node) => size + node.nodeSize, 0);
    replacement.push(...nodes);
    if (afterItems.length) replacement.push(schema.nodes[listType].create(unit.parentList.attrs, afterItems));
    const insertAt = unit.parentListPos + insertedOffset;
    const insertEnd = insertAt + nodes.reduce((size, node) => size + node.nodeSize, 0);
    const tr = this.editor.state.tr.replaceWith(unit.parentListPos, unit.parentListPos + unit.parentList.nodeSize, replacement);
    this.dispatch(tr, insertAt + 1, keepSelection);
    if (keepSelection) this.selectUnitsInRange(insertAt, insertEnd);
  }

  chooseType(type, slash, insert, explicitCalloutType = null) {
    const state = this.editor.state;
    const schema = state.schema;
    // Properties live in the front matter, not in the body: drop the typed command and open the panel.
    if (type === 'properties') {
      if (slash && this.slashRange) this.editor.chain().focus().deleteRange(this.slashRange).run();
      this.closeMenu();
      this.callbacks.onAddProperties?.();
      return;
    }
    if (type === 'htmlComment' || type === 'mathBlock') {
      if (slash && this.slashRange) this.editor.chain().focus().deleteRange(this.slashRange).run();
      const current = insert && !slash ? this.currentUnit() : null;
      this.closeMenu();
      (type === 'mathBlock' ? insertMathBlock : insertHtmlComment)(this.editor, { afterPosition: current ? current.position : null });
      return;
    }
    if (type === 'footnote') {
      if (slash && this.slashRange) this.editor.chain().focus().deleteRange(this.slashRange).run();
      else if (insert) {
        const { node, position } = this.currentUnit();
        this.editor.view.dispatch(state.tr.setSelection(Selection.near(state.doc.resolve(position + node.nodeSize - 1), -1)));
      }
      this.closeMenu();
      this.callbacks.onInlineCommand?.('footnote');
      return;
    }
    if (type === 'emoji') {
      let range = slash && this.slashRange;
      const current = !range && insert ? this.currentUnit() : null;
      if (current) {
        const insertPos = current.position + current.node.nodeSize;
        this.dispatch(state.tr.insert(insertPos, schema.nodes.paragraph.create()), insertPos + 1);
      }
      this.closeMenu();
      range ||= { from: this.editor.state.selection.from, to: this.editor.state.selection.to };
      this.callbacks.onInsertEmoji?.(range);
      return;
    }
    if (type === 'image') {
      if (slash && this.slashRange) {
        this.editor.chain().focus().deleteRange(this.slashRange).run();
      } else if (insert) {
        const current = this.currentUnit();
        if (current) {
          const insertPos = current.position + current.node.nodeSize;
          const tr = state.tr.insert(insertPos, schema.nodes.paragraph.create());
          this.dispatch(tr, insertPos + 1);
        }
      }
      this.closeMenu();
      this.callbacks.onInsertImage?.();
      return;
    }

    const calloutType = explicitCalloutType || calloutTypeFromQuery(this.slashQuery);
    if (slash && this.slashRange) {
      const chain = this.editor.chain().focus().deleteRange(this.slashRange);
      if (!listTypes.has(type) && type !== 'paragraph') {
        chain.command(({ state: chainState, tr }) => {
          liftListItemInTr(chainState, tr);
          return true;
        });
      }
      if (type === 'table') chain.insertTable({ rows: 3, cols: 2, withHeaderRow: true }).run();
      else if (type === 'horizontalRule') chain.setHorizontalRule().run();
      else if (type.startsWith('heading')) chain.setHeading({ level: Number(type.at(-1)) }).run();
      else if (type === 'paragraph') chain.setParagraph().run();
      else if (listTypes.has(type)) chain.formatListItem(type).run();
      else if (type === 'codeBlock') chain.setCodeBlock().run();
      else if (type === 'mermaid') chain.setCodeBlock({ language: 'mermaid' }).command(({ tr }) => Boolean(tr.insertText(NEW_DIAGRAM_SOURCE))).run();
      else if (type === 'toggle') chain.setToggleBlock().run();
      else chain.wrapIn(type, type === 'callout' ? { type: calloutType, title: '', fold: null } : undefined).run();
      this.closeMenu();
      return;
    }

    const selectedEntries = (!slash && !insert && this.selectedIndices.size > 0) ? this.selectedTopUnits() : [];
    if (selectedEntries.length) {
      this.convertSelectedUnits(selectedEntries, type, type === 'callout' ? { type: calloutType } : {});
      return;
    }

    const unit = this.currentUnit();
    if (!unit) return;
    const sel = state.selection;
    const multiTextSelection = !insert && !sel.empty && !sel.$from.sameParent(sel.$to);
    if (!insert && !multiTextSelection && type === 'callout' && unit.node.type.name === 'callout') {
      if (unit.node.attrs.type === calloutType) {
        this.closeMenu();
        this.editor.commands.focus();
        return;
      }
      const tr = state.tr.setNodeMarkup(unit.position, undefined, { ...unit.node.attrs, type: calloutType });
      this.dispatch(tr, unit.position + 2, false);
      return;
    }
    if (!insert && !multiTextSelection && (type === 'toggle'
      ? unit.node.type.name === 'toggleBlock'
      : (unit.kind === 'block' || unit.kind === 'containerChild' ? unit.node.type.name === type : unit.listType === type))) {
      this.closeMenu();
      this.editor.commands.focus();
      return;
    }
    if (!insert && unit.kind === 'listItem' && listTypes.has(type)) {
      this.closeMenu();
      const chain = this.editor.chain().focus();
      if (!multiTextSelection) chain.setTextSelection(unit.position + 2);
      chain.formatListItem(type).run();
      return;
    }
    if (!insert && type === 'codeBlock') {
      this.convertEntriesToCodeBlock([{ index: this.activeIndex, unit }], { keepSelection: false, preserveScroll: false });
      return;
    }
    const centered = insert || multiTextSelection ? null : centeredConversion(unit, type, schema, type === 'callout' ? { type: calloutType } : {});
    if (centered) {
      this.dispatch(state.tr.replaceWith(centered.from, centered.to, centered.nodes), centered.from + 3, false);
      return;
    }
    const content = blockContent(type, insert ? null : unit.node, schema, type === 'callout' ? { type: calloutType } : {}).map(node => schema.nodeFromJSON(node));
    if (unit.kind === 'listItem') {
      if (listTypes.has(type) && insert && type === unit.listType) {
        const item = content[0].firstChild;
        const pos = unit.position + unit.node.nodeSize;
        this.dispatch(state.tr.insert(pos, item), pos + 1);
        return;
      }
      this.replaceListItemWithNodes(unit, content, insert, false);
      return;
    }
    const from = insert ? unit.position + unit.node.nodeSize : unit.position;
    const transaction = state.tr.replaceWith(from, insert ? from : from + unit.node.nodeSize, content);
    this.dispatch(transaction, from + 1, false);
  }

  convertEntriesToCodeBlock(selectedEntries, { keepSelection = true, preserveScroll = keepSelection } = {}) {
    if (!selectedEntries?.length) {
      this.closeMenu();
      return false;
    }
    const units = selectedEntries.map(({ unit }) => unit).filter(Boolean);
    if (!units.length || (units.length === 1 && units[0].node.type.name === 'codeBlock')) {
      this.closeMenu();
      if (!keepSelection) this.editor.commands.focus();
      return false;
    }
    const state = this.editor.state;
    const schema = state.schema;
    const codeText = serializeUnitsAsMarkdown(units, schema);
    const codeNode = schema.nodes.codeBlock.create(null, codeText ? schema.text(codeText) : null);
    const savedScrollTop = this.host.scrollTop;
    const beforeRange = keepSelection ? this.selectionRangeFromEntries(selectedEntries) : null;
    if (keepSelection) this.closeHistoryBoundary();

    const firstUnit = units[0];
    const selectedPosSet = new Set(units.map(u => u.position));
    const listGroups = new Map();
    const containerGroups = new Map();
    const directUnits = [];
    for (const unit of units) {
      if (unit.kind === 'listItem') {
        if (!listGroups.has(unit.parentListPos)) {
          listGroups.set(unit.parentListPos, { listPos: unit.parentListPos, list: unit.parentList, indices: new Set() });
        }
        listGroups.get(unit.parentListPos).indices.add(unit.indexInList);
      } else {
        if (unit.kind === 'containerChild') {
          const cPos = unit.parentContainerPos;
          if (!containerGroups.has(cPos)) containerGroups.set(cPos, { parent: unit.parentContainer, containerPos: cPos, count: 0 });
          containerGroups.get(cPos).count++;
        }
        directUnits.push(unit);
      }
    }

    const ops = [];
    const handledContainerPos = new Set();
    for (const group of listGroups.values()) {
      ops.push({ from: group.listPos, to: group.listPos + group.list.nodeSize, kind: 'list', group });
    }
    for (const [cPos, info] of containerGroups) {
      const needed = info.parent.type.name === 'toggleBlock' ? info.parent.childCount - 1 : info.parent.childCount;
      if (info.count >= needed && !selectedPosSet.has(cPos)) {
        handledContainerPos.add(cPos);
        const firstChild = info.parent.type.name === 'toggleBlock' ? cPos + 1 + info.parent.firstChild.nodeSize : cPos + 1;
        const isFirstContainer = units.some(u => u.parentContainerPos === cPos && u.position === firstUnit.position);
        if (isFirstContainer) {
          ops.push({ from: firstChild, to: cPos + info.parent.nodeSize - 1, kind: 'replaceContainerBody', node: codeNode });
        } else if ((info.parent.type.name === 'callout' && info.parent.attrs.title)
          || (info.parent.type.name === 'toggleBlock' && info.parent.firstChild.content.size > 0)) {
          ops.push({ from: firstChild, to: cPos + info.parent.nodeSize - 1, kind: 'replaceWithParagraph' });
        } else {
          ops.push({ from: cPos, to: cPos + info.parent.nodeSize, kind: 'delete' });
        }
      }
    }
    for (const unit of directUnits) {
      if (unit.kind === 'containerChild' && handledContainerPos.has(unit.parentContainerPos)) continue;
      if (unit.position === firstUnit.position) {
        ops.push({ from: unit.position, to: unit.position + unit.node.nodeSize, kind: 'replaceCode', node: codeNode });
      } else {
        ops.push({ from: unit.position, to: unit.position + unit.node.nodeSize, kind: 'delete' });
      }
    }
    ops.sort((a, b) => b.from - a.from);

    const tr = state.tr;
    let codeStartPos = null;
    let codeStepIndex = tr.steps.length;
    for (const op of ops) {
      if (op.kind === 'replaceCode' || op.kind === 'replaceContainerBody') {
        codeStartPos = op.from;
        tr.replaceWith(op.from, op.to, op.node);
        codeStepIndex = tr.steps.length;
      } else if (op.kind === 'replaceWithParagraph') {
        tr.replaceWith(op.from, op.to, schema.nodes.paragraph.create());
      } else if (op.kind === 'delete') {
        tr.delete(op.from, op.to);
      } else if (op.kind === 'list') {
        const isFirstList = firstUnit.kind === 'listItem' && firstUnit.parentListPos === op.from;
        const { indices, list } = op.group;
        const pieces = [];
        let keptBuffer = [];
        let insertedCode = false;
        const flushKept = () => {
          if (!keptBuffer.length) return;
          const attrs = list.type.name === 'orderedList' && pieces.some(p => p.type.name === 'orderedList')
            ? { ...list.attrs, start: 1 }
            : list.attrs;
          pieces.push(list.type.create(attrs, keptBuffer));
          keptBuffer = [];
        };
        list.forEach((item, _offset, idx) => {
          if (!indices.has(idx)) {
            keptBuffer.push(item);
            return;
          }
          if (isFirstList && !insertedCode) {
            flushKept();
            pieces.push(codeNode);
            insertedCode = true;
          }
        });
        flushKept();
        if (isFirstList) {
          let offset = 0;
          for (const piece of pieces) {
            if (piece === codeNode) { codeStartPos = op.from + offset; break; }
            offset += piece.nodeSize;
          }
        }
        tr.replaceWith(op.from, op.to, pieces);
        if (isFirstList) codeStepIndex = tr.steps.length;
      }
    }

    const finalStart = codeStartPos !== null ? tr.mapping.slice(codeStepIndex).map(codeStartPos, -1) : 0;
    const finalEnd = Math.min(finalStart + codeNode.nodeSize, tr.doc.content.size);
    this.clearMultiSelection(false);
    this.dispatch(tr, finalStart + 1, keepSelection, {
      preserveScroll,
      historyMeta: keepSelection && beforeRange ? { isBlockAction: true, beforeRange, afterRange: { start: finalStart, end: finalEnd } } : null,
    });
    if (keepSelection) this.selectUnitsInRange(finalStart, finalEnd, false, { scroll: false });
    if (preserveScroll) this.host.scrollTop = savedScrollTop;
    return true;
  }

  convertSelectedUnits(selectedEntries, type, extraAttrs = {}) {
    if (!selectedEntries.length) return;
    if (type === 'codeBlock') {
      this.convertEntriesToCodeBlock(selectedEntries, { keepSelection: true, preserveScroll: true });
      return;
    }
    const state = this.editor.state;
    const schema = state.schema;
    const hasTable = node => {
      let found = node?.type.name === 'table';
      node?.descendants(child => { if (child.type.name === 'table') found = true; });
      return found;
    };
    const convertible = selectedEntries.filter(({ unit }) => unit && !hasTable(unit.node) && !isFixedBlock(unit.node));
    if (!convertible.length) {
      this.closeMenu();
      return;
    }
    const savedScrollTop = this.host.scrollTop;
    const beforeRange = this.selectionRangeFromEntries(selectedEntries);
    this.closeHistoryBoundary();

    const listGroups = new Map();
    const directUnits = [];
    for (const { unit } of convertible) {
      if (unit.kind === 'listItem') {
        if (!listGroups.has(unit.parentListPos)) {
          listGroups.set(unit.parentListPos, { listPos: unit.parentListPos, list: unit.parentList, indices: new Set() });
        }
        listGroups.get(unit.parentListPos).indices.add(unit.indexInList);
      } else {
        directUnits.push(unit);
      }
    }

    const ops = [];
    for (const group of listGroups.values()) {
      ops.push({ from: group.listPos, to: group.listPos + group.list.nodeSize, kind: 'list', group });
    }
    for (const unit of directUnits) {
      const centered = centeredConversion(unit, type, schema, extraAttrs);
      ops.push(centered ? { ...centered, kind: 'centered' } : { from: unit.position, to: unit.position + unit.node.nodeSize, kind: 'block', unit });
    }
    ops.sort((a, b) => b.from - a.from);

    const tr = state.tr;
    const overallFrom = Math.min(...ops.map(op => op.from));
    const overallTo = Math.max(...ops.map(op => op.to));
    const startStepIndex = tr.steps.length;
    const buildConvertedNodes = node => blockContent(type, node, schema, extraAttrs).map(json => schema.nodeFromJSON(json));

    for (const op of ops) {
      if (op.kind === 'centered') {
        tr.replaceWith(op.from, op.to, op.nodes);
        continue;
      }
      if (op.kind === 'block') {
        if (type === 'callout' && op.unit.node.type.name === 'callout') {
          tr.setNodeMarkup(op.from, undefined, { ...op.unit.node.attrs, type: extraAttrs.type || 'note' });
        } else {
          tr.replaceWith(op.from, op.to, buildConvertedNodes(op.unit.node));
        }
        continue;
      }
      const liveFrom = tr.mapping.slice(startStepIndex).map(op.from, -1);
      const liveList = tr.doc.nodeAt(liveFrom);
      if (!liveList || !listTypes.has(liveList.type.name)) continue;
      const liveTo = liveFrom + liveList.nodeSize;
      const { indices } = op.group;
      if (listTypes.has(type) && liveList.type.name === type && indices.size >= liveList.childCount) continue;
      const pieces = [];
      let keptBuffer = [];
      let convertedListBuffer = [];
      const flushKept = () => {
        if (keptBuffer.length) {
          const attrs = liveList.type.name === 'orderedList' && pieces.length > 0
            ? { ...liveList.attrs, start: 1 }
            : liveList.attrs;
          pieces.push(liveList.type.create(attrs, keptBuffer));
          keptBuffer = [];
        }
      };
      const flushConvertedList = () => {
        if (convertedListBuffer.length) {
          const targetNode = schema.nodes[type];
          if (targetNode) pieces.push(targetNode.create(null, convertedListBuffer));
          convertedListBuffer = [];
        }
      };
      liveList.forEach((item, _offset, idx) => {
        if (!indices.has(idx)) {
          flushConvertedList();
          keptBuffer.push(item);
        } else if (listTypes.has(type)) {
          flushKept();
          convertedListBuffer.push(convertToListItem({ kind: 'listItem', node: item }, type, schema));
        } else {
          flushKept();
          pieces.push(...buildConvertedNodes(item));
        }
      });
      flushKept();
      flushConvertedList();
      tr.replaceWith(liveFrom, liveTo, pieces);
    }

    let mappedStart = tr.mapping.slice(startStepIndex).map(overallFrom, -1);
    let mappedEnd = tr.mapping.slice(startStepIndex).map(overallTo, 1);

    if (listTypes.has(type)) {
      const joinStepIndex = tr.steps.length;
      const boundaries = [];
      const canContainList = name => containerTypes.has(name) || listTypes.has(name) || name === 'listItem' || name === 'taskItem';
      const collectJoinBoundaries = (parent, parentPos) => {
        let childPos = parentPos;
        for (let i = 0; i < parent.childCount - 1; i++) {
          const child = parent.child(i);
          const boundary = childPos + child.nodeSize;
          const next = parent.child(i + 1);
          if (child.type.name === type && next.type.name === type && boundary >= mappedStart && boundary <= mappedEnd) {
            boundaries.push(boundary);
          }
          if (canContainList(child.type.name)) collectJoinBoundaries(child, childPos + 1);
          childPos = boundary;
        }
        const last = parent.lastChild;
        if (last && canContainList(last.type.name)) collectJoinBoundaries(last, childPos + 1);
      };
      collectJoinBoundaries(tr.doc, 0);
      for (const boundary of boundaries.sort((a, b) => b - a)) {
        if (canJoin(tr.doc, boundary)) tr.join(boundary);
      }
      mappedStart = tr.mapping.slice(joinStepIndex).map(mappedStart, -1);
      mappedEnd = tr.mapping.slice(joinStepIndex).map(mappedEnd, 1);
    }

    const afterRange = { start: mappedStart, end: mappedEnd };
    if (tr.docChanged) {
      this.clearMultiSelection(false);
      this.dispatch(tr, mappedStart + 1, true, {
        preserveScroll: true,
        historyMeta: { isBlockAction: true, beforeRange, afterRange },
      });
      this.selectUnitsInRange(mappedStart, mappedEnd, false, { scroll: false });
    } else {
      this.closeMenu();
    }
    this.host.scrollTop = savedScrollTop;
  }

  duplicateBlock() {
    if (this.selectedIndices.size) return this.duplicateSelected();
    const sel = this.editor.state.selection;
    if (!sel.empty && !sel.$from.sameParent(sel.$to)) {
      const seenPos = new Set();
      const overlapping = [];
      for (let index = 0; index < this.units.length; index++) {
        const entry = this.movableEntry({ index, unit: this.units[index] });
        const unit = entry.unit;
        if (seenPos.has(unit.position)) continue;
        if (unit.position + unit.node.nodeSize > sel.from && unit.position < sel.to) {
          const covered = overlapping.some(other => unit.position >= other.unit.position && unit.position < other.unit.position + other.unit.node.nodeSize);
          if (!covered) {
            seenPos.add(unit.position);
            overlapping.push(entry);
          }
        }
      }
      if (overlapping.length > 1) return this.duplicateEntries(overlapping, { preserveSelection: false });
    }
    this.activeIndex = this.menu.hidden ? this.unitIndexForPosition(sel.$from.pos) : this.activeIndex;
    const unit = this.movableUnit(this.currentUnit());
    if (!unit) return false;
    const position = unit.position + unit.node.nodeSize;
    this.dispatch(this.editor.state.tr.insert(position, unit.node), position + 1);
    return true;
  }

  deleteUnits(topUnits, replacement = null, { selectNext = false, preserveHistorySelection = false } = {}) {
    if (!topUnits.length) return;
    const recordBlockAction = selectNext || preserveHistorySelection;
    const beforeRange = recordBlockAction ? this.selectionRangeFromEntries(topUnits) : null;
    if (recordBlockAction) this.closeHistoryBoundary();
    const doc = this.editor.state.doc;
    const schema = this.editor.schema;
    const tr = this.editor.state.tr;
    const ops = this.collectDeleteOps(topUnits, doc);
    ops.sort((a, b) => b.from - a.from);
    let focusPos = ops.at(-1)?.from ?? 0;
    const stepIdx = tr.steps.length;
    for (const op of ops) {
      if (replacement && op === ops.at(-1)) {
        const first = topUnits[0].unit;
        if (first.kind === 'listItem' && first.position === op.from) {
          const list = tr.doc.nodeAt(first.parentListPos);
          const offset = first.position - first.parentListPos - 1;
          const before = list.content.cut(0, offset);
          const after = list.content.cut(offset + first.node.nodeSize);
          if (replacement.childCount === 1 && replacement.firstChild.type === list.type) {
            tr.replaceWith(op.from, op.to, replacement.firstChild.content);
          } else {
            const parts = [];
            if (before.size) parts.push(list.copy(before));
            replacement.forEach(node => parts.push(node));
            if (after.size) parts.push(list.copy(after));
            tr.replaceWith(first.parentListPos, first.parentListPos + list.nodeSize, parts);
          }
        } else tr.replaceWith(op.from, op.to, replacement);
      } else if (op.replaceWithParagraph) {
        tr.replaceWith(op.from, op.to, schema.nodes.paragraph.create());
      } else {
        tr.delete(op.from, op.to);
      }
    }
    if (tr.doc.childCount === 0) {
      tr.replaceWith(0, tr.doc.content.size, schema.nodes.paragraph.create());
      focusPos = 1;
    }
    const afterRange = replacement && beforeRange
      ? { start: tr.mapping.slice(stepIdx).map(beforeRange.start, -1), end: tr.mapping.slice(stepIdx).map(beforeRange.end, 1) }
      : null;
    this.clearMultiSelection(false);
    this.dispatch(tr, focusPos, selectNext, {
      preserveScroll: selectNext,
      historyMeta: recordBlockAction ? { isBlockAction: true, beforeRange, ...(afterRange ? { afterRange } : { afterNear: focusPos }) } : null,
    });
    if (selectNext) this.selectNavigableNear(focusPos);
  }

  collectDeleteOps(topUnits, doc, { keepContainerShell = false } = {}) {
    const selectedPosSet = new Set(topUnits.map(entry => entry.unit.position));
    const listGroups = new Map();
    const containerGroups = new Map();
    const ops = [];

    for (const { unit } of topUnits) {
      if (unit.kind === 'listItem') {
        const listPos = unit.parentListPos;
        if (!listGroups.has(listPos)) listGroups.set(listPos, { parent: unit.parentList, listPos, count: 0 });
        listGroups.get(listPos).count++;
      } else if (unit.kind === 'containerChild') {
        const cPos = unit.parentContainerPos;
        if (!containerGroups.has(cPos)) containerGroups.set(cPos, { parent: unit.parentContainer, containerPos: cPos, count: 0 });
        containerGroups.get(cPos).count++;
      }
    }

    const handledListPos = new Set();
    const handledContainerPos = new Set();

    for (const [listPos, info] of listGroups) {
      if (info.count >= info.parent.childCount) {
        handledListPos.add(listPos);
        const resolved = doc.resolve(listPos);
        const outerParent = resolved.parent;
        const isSoleBodyChild = containerTypes.has(outerParent.type.name)
          && (outerParent.type.name === 'toggleBlock' ? outerParent.childCount === 2 : outerParent.childCount === 1);
        if (isSoleBodyChild) {
          const outerPos = resolved.before();
          if (!selectedPosSet.has(outerPos)) {
            const keepWrapper = (outerParent.type.name === 'callout' && (keepContainerShell || outerParent.attrs.title))
              || (outerParent.type.name === 'toggleBlock' && (keepContainerShell || outerParent.firstChild.content.size > 0));
            if (keepWrapper) {
              ops.push({ from: listPos, to: listPos + info.parent.nodeSize, replaceWithParagraph: true });
            } else {
              ops.push({ from: outerPos, to: outerPos + outerParent.nodeSize, replaceWithParagraph: false });
            }
            continue;
          }
        }
        ops.push({ from: listPos, to: listPos + info.parent.nodeSize, replaceWithParagraph: false });
      }
    }

    for (const [cPos, info] of containerGroups) {
      const neededChildren = info.parent.type.name === 'toggleBlock' ? info.parent.childCount - 1 : info.parent.childCount;
      if (info.count >= neededChildren && !selectedPosSet.has(cPos)) {
        handledContainerPos.add(cPos);
        if (info.parent.type.name === 'callout' && (keepContainerShell || info.parent.attrs.title)) {
          ops.push({ from: cPos + 1, to: cPos + info.parent.nodeSize - 1, replaceWithParagraph: true });
        } else if (info.parent.type.name === 'toggleBlock' && (keepContainerShell || info.parent.firstChild.content.size > 0)) {
          ops.push({ from: cPos + 1 + info.parent.firstChild.nodeSize, to: cPos + info.parent.nodeSize - 1, replaceWithParagraph: true });
        } else {
          ops.push({ from: cPos, to: cPos + info.parent.nodeSize, replaceWithParagraph: false });
        }
      }
    }

    for (const { unit } of topUnits) {
      if (unit.kind === 'listItem' && handledListPos.has(unit.parentListPos)) continue;
      if (unit.kind === 'containerChild' && handledContainerPos.has(unit.parentContainerPos)) continue;
      ops.push({ from: unit.position, to: unit.position + unit.node.nodeSize, replaceWithParagraph: false });
    }
    return ops;
  }

  deleteBlock() {
    if (this.selectedIndices.size) { this.deleteSelected(); return true; }
    const unit = this.currentUnit();
    if (!unit) return false;
    this.deleteUnits([{ index: this.activeIndex, unit }]);
    return true;
  }

  findAdjacentTarget(direction, sourceUnit = this.currentUnit(), { skipContainers = false } = {}) {
    if (!sourceUnit) return null;
    const startIndex = this.units.indexOf(sourceUnit);
    if (startIndex < 0) return null;
    const sourceStart = sourceUnit.position;
    const sourceEnd = sourceUnit.position + sourceUnit.node.nodeSize;

    const inRealContainer = sourceUnit.parentContainer && realContainerTypes.has(sourceUnit.parentContainer.type.name);
    if (inRealContainer) {
      const parentPos = sourceUnit.parentContainerPos;
      const parentEnd = parentPos + sourceUnit.parentContainer.nodeSize;
      const parentUnit = this.units.find(u => u.position === parentPos);
      if (skipContainers && parentUnit) {
        return { mode: 'sibling', unit: this.movableUnit(parentUnit), after: direction > 0 };
      }
      if (direction < 0) {
        for (let index = startIndex - 1; index >= 0; index--) {
          const candidate = this.units[index];
          if (candidate.position <= parentPos) break;
          if (candidate.depth <= sourceUnit.depth) {
            if (!skipContainers && realContainerTypes.has(candidate.node.type.name)) {
              return { mode: 'into-container', unit: candidate, atStart: false };
            }
            return { mode: 'sibling', unit: this.movableUnit(candidate), after: false };
          }
        }
        if (parentUnit) return { mode: 'sibling', unit: this.movableUnit(parentUnit), after: false };
      } else {
        for (let index = startIndex + 1; index < this.units.length; index++) {
          const candidate = this.units[index];
          if (candidate.position >= parentEnd) break;
          if (candidate.position >= sourceStart && candidate.position < sourceEnd) continue;
          if (candidate.depth <= sourceUnit.depth) {
            if (!skipContainers && realContainerTypes.has(candidate.node.type.name)) {
              return { mode: 'into-container', unit: candidate, atStart: true };
            }
            return { mode: 'sibling', unit: this.movableUnit(candidate), after: true };
          }
        }
        if (parentUnit) return { mode: 'sibling', unit: this.movableUnit(parentUnit), after: true };
      }
    }

    if (direction < 0) {
      for (let index = startIndex - 1; index >= 0; index--) {
        const candidate = this.units[index];
        if (candidate.depth <= sourceUnit.depth) {
          if (!skipContainers && realContainerTypes.has(candidate.node.type.name)) {
            return { mode: 'into-container', unit: candidate, atStart: false };
          }
          return { mode: 'sibling', unit: this.movableUnit(candidate), after: false };
        }
      }
      return null;
    }
    for (let index = startIndex + 1; index < this.units.length; index++) {
      const candidate = this.units[index];
      if (candidate.position >= sourceStart && candidate.position < sourceEnd) continue;
      if (candidate.depth > sourceUnit.depth) continue;
      if (!skipContainers && realContainerTypes.has(candidate.node.type.name)) {
        return { mode: 'into-container', unit: candidate, atStart: true };
      }
      return { mode: 'sibling', unit: this.movableUnit(candidate), after: true };
    }
    return null;
  }

  moveByStep(direction, focusEditor = true, options = {}) {
    const source = this.movableUnit(this.currentUnit());
    const target = this.findAdjacentTarget(direction, source, options);
    if (!source || !target) { this.closeMenu(); return false; }
    this.moveUnits([{ index: this.units.indexOf(source), unit: source }], target, focusEditor);
    return true;
  }

  moveUnits(sourceEntries, dropTarget, focusEditor = true) {
    if (!sourceEntries.length || !dropTarget) { this.closeMenu(); return; }
    const schema = this.editor.schema;
    const sourceUnits = sourceEntries.map(entry => entry.unit);
    const target = dropTarget.unit;
    const mode = dropTarget.mode || 'sibling';
    const allListItems = sourceUnits.every(unit => unit.kind === 'listItem');

    if (sourceUnits.some(s => target.position >= s.position && target.position < s.position + s.node.nodeSize)) {
      this.closeMenu();
      return;
    }

    let insertPos;
    let payloadNodes;
    let replaceRange = null;
    let splitListPos = null;
    let expandTarget = null;

    if (mode === 'nest-list' && target.kind === 'listItem' && allListItems) {
      const items = sourceUnits.map(unit => convertToListItem(unit, target.listType, schema));
      const lastChild = target.node.lastChild;
      if (lastChild && lastChild.type.name === target.listType) {
        insertPos = target.position + target.node.nodeSize - 2;
        payloadNodes = items;
      } else {
        insertPos = target.position + target.node.nodeSize - 1;
        payloadNodes = [schema.nodes[target.listType].create(target.parentList.attrs, items)];
      }
    } else if (mode === 'into-container' && containerTypes.has(target.node.type.name)) {
      const containerHeadSize = target.node.type.name === 'toggleBlock' ? target.node.firstChild.nodeSize : 0;
      insertPos = dropTarget.atStart
        ? target.position + 1 + containerHeadSize
        : target.position + target.node.nodeSize - 1;
      payloadNodes = wrapUnitsAsPayload(this.keepCentering(sourceUnits, target, mode), 'block', null, schema);
      if (target.node.type.name === 'toggleBlock' || target.node.type.name === 'callout') {
        expandTarget = { pos: target.position, type: target.node.type.name };
      }
      if (
        target.node.type.name === 'callout' &&
        target.node.childCount === 1 &&
        target.node.firstChild.type.name === 'paragraph' &&
        target.node.firstChild.content.size === 0
      ) {
        replaceRange = { from: target.position + 1, to: target.position + target.node.nodeSize - 1 };
      } else if (
        target.node.type.name === 'toggleBlock' &&
        target.node.childCount === 2 &&
        target.node.child(1).type.name === 'paragraph' &&
        target.node.child(1).content.size === 0
      ) {
        replaceRange = { from: target.position + 1 + target.node.firstChild.nodeSize, to: target.position + target.node.nodeSize - 1 };
      }
    } else if (target.kind === 'listItem' && !allListItems) {
      // Moving a non-list block (such as a heading) past a list/task item must split the list
      // rather than absorbing the block into the list and stripping its block type.
      let resolvedTarget = target;
      while (resolvedTarget.kind === 'listItem') {
        const parentName = this.editor.state.doc.resolve(resolvedTarget.parentListPos).parent.type.name;
        if (parentName !== 'listItem' && parentName !== 'taskItem') break;
        const enclosing = [...this.units].reverse().find(unit =>
          unit.kind === 'listItem'
          && unit.position <= resolvedTarget.parentListPos
          && unit.position + unit.node.nodeSize > resolvedTarget.parentListPos,
        );
        if (!enclosing || enclosing === resolvedTarget) break;
        resolvedTarget = enclosing;
      }
      const splitIndex = dropTarget.after ? resolvedTarget.indexInList + 1 : resolvedTarget.indexInList;
      if (splitIndex <= 0) {
        insertPos = resolvedTarget.parentListPos;
      } else if (splitIndex >= resolvedTarget.parentList.childCount) {
        insertPos = resolvedTarget.parentListPos + resolvedTarget.parentList.nodeSize;
      } else {
        splitListPos = dropTarget.after ? resolvedTarget.position + resolvedTarget.node.nodeSize : resolvedTarget.position;
        insertPos = splitListPos + 1;
      }
      payloadNodes = wrapUnitsAsPayload(this.keepCentering(sourceUnits, { position: resolvedTarget.parentListPos }, mode), 'block', null, schema);
    } else {
      insertPos = dropTarget.after ? target.position + target.node.nodeSize : target.position;
      if (sourceUnits.some(s => insertPos >= s.position && insertPos <= s.position + s.node.nodeSize)) {
        this.closeMenu();
        return;
      }
      payloadNodes = target.kind === 'listItem'
        ? wrapUnitsAsPayload(sourceUnits, 'listItem', target.listType, schema)
        : wrapUnitsAsPayload(this.keepCentering(sourceUnits, target, mode), 'block', null, schema);
    }

    const deleteOps = this.collectDeleteOps(sourceEntries, this.editor.state.doc, { keepContainerShell: true });
    const beforeRange = !focusEditor || this.selectedIndices.size > 0 ? this.selectionRangeFromEntries(sourceEntries) : null;
    if (beforeRange) this.closeHistoryBoundary();
    const tr = this.editor.state.tr;
    if (splitListPos !== null) tr.split(splitListPos, 1);
    if (replaceRange) {
      tr.replaceWith(replaceRange.from, replaceRange.to, payloadNodes);
      insertPos = replaceRange.from;
    } else {
      tr.insert(insertPos, payloadNodes);
    }

    const stepIndexBeforeDeletes = tr.steps.length;
    const insertedByteSize = payloadNodes.reduce((sum, node) => sum + node.nodeSize, 0);
    const mappedDeletes = deleteOps
      .map(op => ({
        from: tr.mapping.map(op.from, 1),
        to: tr.mapping.map(op.to, -1),
        replaceWithParagraph: op.replaceWithParagraph,
      }))
      .sort((a, b) => b.from - a.from);

    for (const op of mappedDeletes) {
      if (op.replaceWithParagraph) {
        tr.replaceWith(op.from, op.to, schema.nodes.paragraph.create());
      } else {
        tr.delete(op.from, op.to);
        const $boundary = tr.doc.resolve(op.from);
        if (
          $boundary.nodeBefore
          && $boundary.nodeAfter
          && $boundary.nodeBefore.type === $boundary.nodeAfter.type
          && listTypes.has($boundary.nodeBefore.type.name)
          && canJoin(tr.doc, op.from)
        ) {
          tr.join(op.from);
        }
      }
    }
    const finalMappedStart = tr.mapping.slice(stepIndexBeforeDeletes).map(insertPos, -1);
    const finalMappedEnd = Math.min(finalMappedStart + insertedByteSize, tr.doc.content.size);
    const caretPos = Math.min(Math.max(1, finalMappedStart + 1), tr.doc.content.size);
    if (expandTarget) {
      const mappedContainerPos = tr.mapping.slice(stepIndexBeforeDeletes).map(expandTarget.pos, -1);
      tr.setMeta(expandTarget.type === 'toggleBlock' ? toggleExpandPluginKey : calloutExpandPluginKey, mappedContainerPos);
    }

    this.clearMultiSelection(false);
    this.dispatch(tr, caretPos, !focusEditor, {
      preserveScroll: !focusEditor,
      historyMeta: beforeRange ? { isBlockAction: true, beforeRange, afterRange: { start: finalMappedStart, end: finalMappedEnd }, focusEnd: finalMappedStart >= beforeRange.start } : null,
    });
    return { start: finalMappedStart, end: finalMappedEnd };
  }

  selectUnitsInRange(start, end, focusEnd = false, { scroll = true } = {}) {
    this.selectedIndices.clear();
    for (let i = 0; i < this.units.length; i++) {
      const unit = this.units[i];
      if (unit.position >= start && unit.position < end) {
        const hasAncestor = [...this.selectedIndices].some(idx => {
          const other = this.units[idx];
          return other && unit.position >= other.position && unit.position < other.position + other.node.nodeSize;
        });
        if (!hasAncestor) this.selectedIndices.add(i);
      }
    }
    const sorted = [...this.selectedIndices].sort((a, b) => a - b);
    this.selectionAnchor = sorted[0] ?? null;
    this.selectionCursor = focusEnd ? (sorted.at(-1) ?? null) : (sorted[0] ?? null);
    if (this.selectionCursor !== null) {
      this.activeIndex = this.selectionCursor;
      if (!this.editor.isDestroyed && this.editor.view.hasFocus()) this.editor.view.dom.blur();
      this.positionControls();
      if (scroll) this.editor.view.nodeDOM(this.units[this.selectionCursor].position)?.scrollIntoView?.({ block: 'nearest' });
    }
    this.syncSelectionUI();
  }

  selectNavigableNear(pos) {
    if (!this.units.length) return;
    let target = this.units.findIndex((unit, index) => this.isNavigableUnitIndex(index) && unit.position + unit.node.nodeSize > pos);
    if (target < 0) {
      for (let i = this.units.length - 1; i >= 0; i--) {
        if (this.isNavigableUnitIndex(i)) { target = i; break; }
      }
    }
    if (target >= 0) this.selectBlock(target);
  }

  moveSelectedByStep(direction, options = {}) {
    const entries = this.selectedTopUnits().map(entry => this.movableEntry(entry));
    if (!entries.length) return false;
    const edgeUnit = direction < 0 ? entries[0].unit : entries.at(-1).unit;
    const target = this.findAdjacentTarget(direction, edgeUnit, options);
    if (!target) return false;
    const range = this.moveUnits(entries, target, false);
    if (range) this.selectUnitsInRange(range.start, range.end, direction >= 0);
    return true;
  }

  duplicateEntries(rawEntries, { preserveSelection = true } = {}) {
    const seenPos = new Set();
    const entries = [];
    for (const entry of rawEntries) {
      const normalized = this.movableEntry(entry);
      if (normalized?.unit && !seenPos.has(normalized.unit.position)) {
        seenPos.add(normalized.unit.position);
        entries.push(normalized);
      }
    }
    if (!entries.length) return false;
    const doc = this.editor.state.doc;
    const schema = this.editor.schema;
    const units = entries.map(e => e.unit);
    const firstUnit = units[0];
    const lastUnit = units.at(-1);
    const sameList = units.every(u => u.kind === 'listItem' && u.parentListPos === firstUnit.parentListPos);

    let payload;
    let insertPos = lastUnit.position + lastUnit.node.nodeSize;
    if (sameList) {
      payload = units.map(u => u.node);
    } else {
      payload = wrapUnitsAsPayload(units, 'block', null, schema);
      const containerPos = firstUnit.parentContainerPos;
      const sameContainer = Number.isInteger(containerPos) && units.every(u => u.parentContainerPos === containerPos);
      const resolved = doc.resolve(lastUnit.position);
      if (sameContainer) {
        const containerDepth = doc.resolve(containerPos).depth + 1;
        if (resolved.depth > containerDepth) insertPos = resolved.after(containerDepth + 1);
      } else if (resolved.depth >= 1) {
        insertPos = resolved.after(1);
      }
    }

    const beforeRange = preserveSelection ? this.selectionRangeFromEntries(entries) : null;
    if (preserveSelection) this.closeHistoryBoundary();
    const payloadSize = payload.reduce((sum, node) => sum + node.nodeSize, 0);
    const tr = this.editor.state.tr.insert(insertPos, payload);
    this.clearMultiSelection(false);
    this.dispatch(tr, insertPos + 1, preserveSelection, {
      preserveScroll: preserveSelection,
      historyMeta: preserveSelection ? { isBlockAction: true, beforeRange, afterRange: { start: insertPos, end: insertPos + payloadSize } } : null,
    });
    if (preserveSelection) this.selectUnitsInRange(insertPos, insertPos + payloadSize);
    return true;
  }

  duplicateSelected() {
    return this.duplicateEntries(this.selectedTopUnits(), { preserveSelection: true });
  }

  deleteSelected() {
    const entries = this.selectedTopUnits();
    if (!entries.length) return;
    this.deleteUnits(entries, null, { selectNext: true });
  }

  wrapSelected(wrapType) {
    const entries = this.selectedTopUnits();
    if (!entries.length) return;
    const schema = this.editor.schema;
    const units = entries.map(e => e.unit);
    let wrapperNode;
    if (listTypes.has(wrapType)) {
      const items = units.map(unit => convertToListItem(unit, wrapType, schema));
      wrapperNode = schema.nodes[wrapType].create(null, items);
    } else {
      const innerNodes = wrapUnitsAsPayload(units, 'block', null, schema);
      if (wrapType === 'toggleBlock') {
        const firstNode = innerNodes[0];
        const useAsSummary = innerNodes.length > 1 && firstNode?.type.name === 'paragraph';
        const summary = schema.nodes.toggleSummary.create(null, useAsSummary ? firstNode.content : undefined);
        const body = useAsSummary ? innerNodes.slice(1) : innerNodes;
        wrapperNode = schema.nodes.toggleBlock.create({ open: false }, [summary, ...(body.length ? body : [schema.nodes.paragraph.create()])]);
      } else {
        const attrs = wrapType === 'callout' ? { type: 'note', title: '', fold: null } : undefined;
        wrapperNode = schema.nodes[wrapType]?.create(attrs, innerNodes);
      }
    }
    if (!wrapperNode) return;

    const beforeRange = this.selectionRangeFromEntries(entries);
    this.closeHistoryBoundary();
    const firstUnit = units[0];
    const insertPos = firstUnit.kind === 'listItem' && firstUnit.parentList.childCount === entries.filter(e => e.unit.parentListPos === firstUnit.parentListPos).length
      ? firstUnit.parentListPos
      : firstUnit.position;
    const deleteOps = this.collectDeleteOps(entries, this.editor.state.doc);
    const tr = this.editor.state.tr.insert(insertPos, wrapperNode);
    const stepIndexBeforeDeletes = tr.steps.length;
    const mappedDeletes = deleteOps
      .map(op => ({ from: tr.mapping.map(op.from), to: tr.mapping.map(op.to), replaceWithParagraph: op.replaceWithParagraph }))
      .sort((a, b) => b.from - a.from);
    for (const op of mappedDeletes) {
      if (op.replaceWithParagraph) tr.replaceWith(op.from, op.to, schema.nodes.paragraph.create());
      else tr.delete(op.from, op.to);
    }
    const finalStart = tr.mapping.slice(stepIndexBeforeDeletes).map(insertPos, -1);
    const finalEnd = Math.min(finalStart + wrapperNode.nodeSize, tr.doc.content.size);
    this.clearMultiSelection(false);
    this.dispatch(tr, Math.min(finalStart + 2, tr.doc.content.size), true, {
      preserveScroll: true,
      historyMeta: { isBlockAction: true, beforeRange, afterRange: { start: finalStart, end: finalEnd } },
    });
    this.selectUnitsInRange(finalStart, finalEnd);
  }

  // ==> Section 5 - Pointer Drag And Drop Lifecycle <==
  dragStart(event) {
    if (event.button !== 0 || !this.editor.isEditable || event.shiftKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const draggingSelected = this.selectedIndices.has(this.activeIndex) && this.selectedIndices.size > 0;
    const entries = (draggingSelected
      ? this.selectedTopUnits()
      : (this.currentUnit() ? [{ index: this.activeIndex, unit: this.currentUnit() }] : [])).map(entry => this.movableEntry(entry));
    this.dragState = {
      pointerId: event.pointerId,
      entries,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
      dropTarget: null,
    };
    this.handle.setPointerCapture(event.pointerId);
  }

  computeDropTarget(clientX, clientY, sourceEntries) {
    const sourceUnits = sourceEntries.map(entry => entry.unit);
    const isInsideSource = pos => sourceUnits.some(s => pos >= s.position && pos < s.position + s.node.nodeSize);

    for (const unit of this.units) {
      if (!unit.isContainer || isInsideSource(unit.position)) continue;
      if (unit.node.type.name === 'callout') {
        const outerDom = this.editor.view.nodeDOM(unit.position);
        const titleDom = outerDom instanceof Element ? outerDom.querySelector(':scope > .callout-title') : null;
        if (titleDom) {
          const titleRect = titleDom.getBoundingClientRect();
          const outerRect = outerDom.getBoundingClientRect();
          const bodyDom = outerDom.querySelector(':scope > [data-callout-body]');
          const collapsed = bodyDom?.hidden;
          const activeBox = collapsed ? outerRect : titleRect;
          if (clientX >= activeBox.left && clientX <= activeBox.right && clientY >= activeBox.top + 4 && clientY <= activeBox.bottom - 4) {
            return { mode: 'into-container', unit, rect: outerRect };
          }
        }
      } else if (unit.node.type.name === 'toggleBlock') {
        const outerDom = this.editor.view.nodeDOM(unit.position);
        const summaryDom = outerDom instanceof Element ? outerDom.querySelector('.toggle-summary') : null;
        if (summaryDom) {
          const summaryRect = summaryDom.getBoundingClientRect();
          const outerRect = outerDom.getBoundingClientRect();
          const collapsed = outerDom.dataset.open === 'false';
          const activeBox = collapsed ? outerRect : summaryRect;
          if (clientX >= activeBox.left && clientX <= activeBox.right && clientY >= activeBox.top + 4 && clientY <= activeBox.bottom - 4) {
            return { mode: 'into-container', unit, rect: outerRect };
          }
        }
      }
    }

    let best = null;
    let bestDepth = -1;
    let bestDistance = Infinity;
    for (const candidate of this.units) {
      if (isInsideSource(candidate.position)) continue;
      const rect = this.ownRect(candidate);
      const fullRect = this.outerRect(candidate) || rect;
      if (!rect) continue;

      if (candidate.isContainer && clientY >= fullRect.bottom - 5 && clientY <= fullRect.bottom + 8) {
        if (bestDistance > 0 || candidate.depth <= bestDepth) {
          bestDistance = 0;
          bestDepth = candidate.depth;
          best = { mode: 'sibling', unit: candidate, after: true, rect: fullRect };
        }
        continue;
      }

      if (clientY >= rect.top && clientY <= rect.bottom) {
        if (bestDistance > 0 || candidate.depth >= bestDepth) {
          bestDistance = 0;
          bestDepth = candidate.depth;
          best = { mode: 'sibling', unit: candidate, after: clientY > (rect.top + rect.bottom) / 2, rect };
        }
      } else if (bestDistance > 0) {
        const distance = clientY < rect.top ? rect.top - clientY : clientY - rect.bottom;
        if (distance < bestDistance) {
          bestDistance = distance;
          bestDepth = candidate.depth;
          best = { mode: 'sibling', unit: candidate, after: clientY > (rect.top + rect.bottom) / 2, rect };
        }
      }
    }

    if (best && best.unit.kind === 'listItem' && best.after && clientX >= best.rect.left + 24 && sourceUnits.every(unit => unit.kind === 'listItem')) {
      return {
        mode: 'nest-list',
        unit: best.unit,
        after: true,
        rect: {
          ...best.rect,
          left: best.rect.left + 24,
          width: Math.max(40, best.rect.width - 24),
        },
      };
    }
    if (best) best.unit = this.movableUnit(best.unit);
    return best;
  }

  dragMove(event) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    if (!this.dragState.entries.length) return;
    if (!this.dragState.active) {
      if (Math.hypot(event.clientX - this.dragState.startX, event.clientY - this.dragState.startY) < 4) return;
      this.dragState.active = true;
      this.suppressNextClick = true;
      this.closeMenu();
      const firstUnit = this.dragState.entries[0].unit;
      this.ghost.textContent = this.dragState.entries.length > 1
        ? `${this.dragState.entries.length} Blocks`
        : (firstUnit.node.textContent.trim().slice(0, 60) || firstUnit.node.type.name);
      this.ghost.hidden = false;
      this.syncHighlight();
    }
    this.ghost.style.left = `${event.clientX + 12}px`;
    this.ghost.style.top = `${event.clientY + 12}px`;

    const hostRect = this.host.getBoundingClientRect();
    if (event.clientY < hostRect.top + 36) this.host.scrollTop -= 12;
    else if (event.clientY > hostRect.bottom - 36) this.host.scrollTop += 12;

    const target = this.computeDropTarget(event.clientX, event.clientY, this.dragState.entries);
    this.dragState.dropTarget = target;
    if (!target) {
      this.indicator.hidden = true;
      this.containerHighlight.hidden = true;
      return;
    }
    if (target.mode === 'into-container') {
      this.indicator.hidden = true;
      Object.assign(this.containerHighlight.style, {
        left: `${Math.round(target.rect.left)}px`,
        top: `${Math.round(target.rect.top)}px`,
        width: `${Math.round(target.rect.width)}px`,
        height: `${Math.round(target.rect.height)}px`,
      });
      this.containerHighlight.hidden = false;
      return;
    }
    this.containerHighlight.hidden = true;
    this.indicator.classList.toggle('nested-drop', target.mode === 'nest-list');
    Object.assign(this.indicator.style, {
      left: `${target.rect.left}px`,
      top: `${target.after ? target.rect.bottom : target.rect.top}px`,
      width: `${target.rect.width}px`,
    });
    this.indicator.hidden = false;
  }

  dragEnd(event, commit) {
    if (!this.dragState || event.pointerId !== this.dragState.pointerId) return;
    if (this.handle.hasPointerCapture(event.pointerId)) this.handle.releasePointerCapture(event.pointerId);
    const { active, entries, dropTarget } = this.dragState;
    this.endDrag();
    if (commit && active && dropTarget) this.moveUnits(entries, dropTarget);
  }

  cancelDrag() {
    if (!this.dragState) return;
    if (this.handle.hasPointerCapture(this.dragState.pointerId)) this.handle.releasePointerCapture(this.dragState.pointerId);
    this.suppressNextClick = false;
    this.endDrag();
  }

  endDrag() {
    this.dragState = null;
    this.indicator.hidden = true;
    this.indicator.classList.remove('nested-drop');
    this.containerHighlight.hidden = true;
    this.ghost.hidden = true;
    this.syncHighlight();
  }

  destroy() {
    this.removeClipboard();
    this.resizeObserver?.disconnect();
    this.editor.off('transaction', this.boundTransaction);
    document.removeEventListener('pointermove', this.boundPointer);
    document.removeEventListener('pointermove', this.boundWindowPointerMove);
    document.removeEventListener('pointerup', this.boundWindowPointerUp);
    document.removeEventListener('pointercancel', this.boundWindowPointerUp);
    this.host.removeEventListener('scroll', this.boundScroll);
    window.removeEventListener('resize', this.boundScroll);
    document.removeEventListener('pointerdown', this.boundOutside);
    document.removeEventListener('keydown', this.boundKey, true);
    if (!this.editor.isDestroyed) {
      this.editor.view.dom.removeEventListener('keydown', this.boundEditorKey);
      this.editor.view.dom.removeEventListener('keydown', this.boundEditorMoveKey, true);
    }
    this.host.removeEventListener('click', this.boundCanvasClick);
    this.host.removeEventListener('pointerdown', this.boundHostPointerDown);
    this.controls.removeEventListener('pointerenter', this.boundControlsEnter);
    this.controls.removeEventListener('pointerleave', this.boundControlsLeave);
    this.controls.remove();
    this.closeCalloutSubmenu();
    this.menu.remove();
    this.indicator.remove();
    this.containerHighlight.remove();
    this.ghost.remove();
    this.marquee.remove();
    this.multiBar.remove();
  }
}
