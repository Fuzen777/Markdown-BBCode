// ==> Section 1 - HTML Blocks And Comments <==
// Block-level HTML in a Markdown document becomes one of two atom nodes that keep their source
// byte for byte in `raw`:
// - htmlComment: a block that is a single `<!-- ... -->` comment, shown as a muted chip.
// - htmlBlock: any other block HTML, shown rendered through src/html-sanitize.js (never executed),
//   or as its source when nothing renderable survives.
// Clicking either (or Enter while it is selected) edits its source in place with a small
// CodeMirror editor, loaded on first use from src/html-block-editor.js.
// `tightBefore`/`tightAfter` record a missing blank line around the block so saving writes the
// same spacing back (see EditorMarkdownManager in src/markdown.js). Node-safe: the DOM is only
// touched inside the NodeView and renderHTML.
import { Node } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { sanitizedHtmlSpecs } from './html-sanitize.js';

export const HTML_NODE_TYPES = new Set(['htmlComment', 'htmlBlock']);
export const NEW_COMMENT_SOURCE = '<!-- Comment -->';
export const EDIT_EVENT = 'html-block-edit';

export function isHtmlNodeType(name) {
  return HTML_NODE_TYPES.has(name);
}

// Atom blocks that keep their Markdown in `raw`, with their spacing, and open an editor for it.
export function isRawBlockType(name) {
  return isHtmlNodeType(name) || name === 'mathBlock';
}

function rawAttributes() {
  return {
    raw: { default: '', parseHTML: element => element.getAttribute('data-raw') ?? '', renderHTML: () => ({}) },
    tightBefore: { default: false, rendered: false },
    tightAfter: { default: false, rendered: false },
  };
}

function commentSpec(raw) {
  return ['div', { class: 'html-comment', 'data-html-comment': '', 'data-raw': raw }, ['span', { class: 'html-comment-text' }, raw.trim()]];
}

function htmlBlockSpec(raw) {
  const specs = sanitizedHtmlSpecs(raw);
  if (specs) return ['div', { class: 'html-block', 'data-html-block': '', 'data-raw': raw }, ...specs];
  return ['div', { class: 'html-block is-source', 'data-html-block': '', 'data-raw': raw }, ['pre', { class: 'html-block-source' }, raw]];
}

function renderSpecInto(target, spec) {
  // Rebuild the display from the same spec renderHTML uses, so Visual, Hybrid and the clipboard agree.
  const build = item => {
    if (typeof item === 'string') return document.createTextNode(item);
    const [tag, attributes, ...children] = item;
    const element = document.createElement(tag);
    for (const [name, value] of Object.entries(attributes || {})) {
      if (value !== null && value !== undefined) element.setAttribute(name, value);
    }
    for (const child of children) element.append(build(child));
    return element;
  };
  const [, , ...children] = spec;
  target.replaceChildren(...children.map(build));
}

function rawHtmlNodeView(kind) {
  return ({ node, editor, getPos }) => {
    let currentNode = node;
    let session = null;
    let opening = false;

    const dom = document.createElement('div');
    dom.className = kind === 'htmlComment' ? 'html-comment' : 'html-block';
    dom.contentEditable = 'false';
    const display = document.createElement('div');
    display.className = 'html-block-display';
    dom.append(display);

    const renderDisplay = () => {
      const spec = kind === 'htmlComment' ? commentSpec(currentNode.attrs.raw) : htmlBlockSpec(currentNode.attrs.raw);
      dom.classList.toggle('is-source', spec[1].class.includes('is-source'));
      renderSpecInto(display, spec);
      dom.setAttribute('aria-label', kind === 'htmlComment' ? 'Edit Comment' : 'Edit HTML');
    };

    const startEditing = async (selectRange = null) => {
      if (session || opening || !editor.isEditable) return;
      opening = true;
      try {
        const { openRawHtmlEditor } = await import('./html-block-editor.js');
        if (session || typeof getPos() !== 'number') return;
        display.hidden = true;
        session = openRawHtmlEditor({
          editor,
          getPos,
          getNode: () => currentNode,
          host: dom,
          selectRange,
          onClose: () => {
            session = null;
            display.hidden = false;
            renderDisplay();
          },
        });
      } finally {
        opening = false;
      }
    };

    dom.addEventListener(EDIT_EVENT, event => startEditing(event.detail?.selectRange || null));
    dom.addEventListener('click', event => {
      if (session) return;
      // A link inside rendered HTML must never navigate the app window.
      if (event.target.closest?.('a')) event.preventDefault();
      if (event.target.closest?.('summary')) return;
      startEditing();
    });

    renderDisplay();

    return {
      dom,
      stopEvent: () => Boolean(session),
      ignoreMutation: () => true,
      selectNode: () => dom.classList.add('ProseMirror-selectednode'),
      deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
      update: updatedNode => {
        if (updatedNode.type !== currentNode.type) return false;
        currentNode = updatedNode;
        if (!session) renderDisplay();
        return true;
      },
      destroy: () => session?.destroy(),
    };
  };
}

// Enter on a selected HTML node opens its source editor.
export function enterOpensEditor(name) {
  return ({ editor }) => {
    const { selection } = editor.state;
    if (!(selection instanceof NodeSelection) || selection.node.type.name !== name || !editor.isEditable) return false;
    editor.view.nodeDOM(selection.from)?.dispatchEvent(new CustomEvent(EDIT_EVENT));
    return true;
  };
}

export const HtmlComment = Node.create({
  name: 'htmlComment',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: rawAttributes,
  parseHTML: () => [{ tag: 'div[data-html-comment]', priority: 100 }],
  renderHTML: ({ node }) => commentSpec(node.attrs.raw),
  parseMarkdown: (token, helpers) => helpers.createNode('htmlComment', { raw: token.raw, tightBefore: Boolean(token.tightBefore), tightAfter: Boolean(token.tightAfter) }),
  renderMarkdown: node => node.attrs.raw,
  addNodeView() { return rawHtmlNodeView('htmlComment'); },
  addKeyboardShortcuts() { return { Enter: enterOpensEditor(this.name) }; },
});

export const HtmlBlock = Node.create({
  name: 'htmlBlock',
  group: 'block',
  atom: true,
  selectable: true,
  draggable: false,
  addAttributes: rawAttributes,
  parseHTML: () => [{ tag: 'div[data-html-block]', priority: 100 }],
  renderHTML: ({ node }) => htmlBlockSpec(node.attrs.raw),
  parseMarkdown: (token, helpers) => helpers.createNode('htmlBlock', { raw: token.raw, tightBefore: Boolean(token.tightBefore), tightAfter: Boolean(token.tightAfter) }),
  renderMarkdown: node => node.attrs.raw,
  addNodeView() { return rawHtmlNodeView('htmlBlock'); },
  addKeyboardShortcuts() { return { Enter: enterOpensEditor(this.name) }; },
});

// Selects an HTML node and opens its source editor (Enter in block selection mode).
export function openHtmlNodeEditor(editor, position) {
  const node = editor.state.doc.nodeAt(position);
  if (!node || !isRawBlockType(node.type.name)) return false;
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, position)).scrollIntoView());
  editor.view.focus();
  editor.view.nodeDOM(position)?.dispatchEvent(new CustomEvent(EDIT_EVENT));
  return true;
}

// Inserts a new comment and opens its editor with "Comment" selected.
export function insertHtmlComment(editor, options) {
  return insertEditableBlock(editor, editor.schema.nodes.htmlComment.create({ raw: NEW_COMMENT_SOURCE }), options, { selectRange: [5, 12] });
}

// Inserts a block at the caret's block (replacing it when it is an empty paragraph, else
// after it, at the deepest level that accepts a block) and opens its editor.
// With `afterPosition` (a block's start, from the Insert menu) it goes right after that block.
export function insertEditableBlock(editor, node, { afterPosition = null } = {}, detail = null) {
  const { state } = editor;
  const { type } = node;
  const { $from } = state.selection;
  let insertAt = null;
  let replaceTo = null;
  if (afterPosition !== null) {
    const $block = state.doc.resolve(afterPosition);
    const block = $block.nodeAfter;
    if (block && $block.parent.canReplaceWith($block.index() + 1, $block.index() + 1, type)) insertAt = afterPosition + block.nodeSize;
  }
  for (let depth = insertAt === null ? $from.depth : 0; depth >= 1; depth--) {
    const parent = $from.node(depth - 1);
    const index = $from.index(depth - 1);
    const block = $from.node(depth);
    if (block.type.name === 'paragraph' && block.content.size === 0 && parent.canReplaceWith(index, index + 1, type)) {
      insertAt = $from.before(depth);
      replaceTo = $from.after(depth);
      break;
    }
    if (parent.canReplaceWith(index + 1, index + 1, type)) {
      insertAt = $from.after(depth);
      break;
    }
  }
  if (insertAt === null) return false;
  const tr = replaceTo === null ? state.tr.insert(insertAt, node) : state.tr.replaceWith(insertAt, replaceTo, node);
  tr.setSelection(NodeSelection.create(tr.doc, insertAt)).scrollIntoView();
  editor.view.dispatch(tr);
  const open = () => editor.view.nodeDOM(insertAt)?.dispatchEvent(new CustomEvent(EDIT_EVENT, { detail }));
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(open);
  else open();
  return true;
}
