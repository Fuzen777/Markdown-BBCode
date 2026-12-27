// ==> Section 1 - In-Place HTML Source Editing <==
// Lazy chunk for src/html-block.js: edits one HTML block's or comment's source in a small
// CodeMirror editor inside the Visual document, like a single Hybrid block. Leaving it (Escape,
// Ctrl+Enter or focus moving away) parses the text again and replaces the node in one transaction:
// HTML stays an HTML block or comment, Markdown becomes ordinary Visual blocks, empty text removes it.
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, drawSelection } from '@codemirror/view';
import { defaultKeymap, history, undo, redo, selectAll } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { NodeSelection, Selection, TextSelection } from '@tiptap/pm/state';
import { parseMarkdown } from './markdown.js';
import { isRawBlockType, moveCaretBeside } from './html-block.js';
import { shortcutKey } from './shortcuts.js';

// Letter chords resolve through shortcutKey (Windows virtual keys) instead of CodeMirror's
// event.key bindings, as in Hybrid, so split layouts such as BÉPO azerty-ctrl behave.
const baseKeymap = defaultKeymap.filter(binding => !/^(?:Shift-)?(?:Mod|Ctrl)-(?:[a-z]|\/)$/i.test(binding.key || ''));
const EDITING_CHORDS = new Set(['z', 'y', 'a', 'c', 'v', 'x']);

// Nodes for the edited text: HTML stays raw, anything else is parsed as Markdown.
function replacementNodes(schema, text) {
  if (!text.trim()) return [];
  try {
    return (parseMarkdown(text).content || []).map(json => schema.nodeFromJSON(json));
  } catch {
    return [schema.nodes.rawBlock.create({ raw: text.replace(/\n+$/, '') })];
  }
}

export function applyRawHtmlEdit(editor, position, original, text, { focus = true } = {}) {
  const { state } = editor;
  const current = state.doc.nodeAt(position);
  if (!current || current.type !== original.type) return false;
  const view = editor.view;
  if (text === current.attrs.raw) {
    if (focus) {
      view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, position)));
      view.focus();
    }
    return true;
  }
  const nodes = replacementNodes(state.schema, text);
  // The edited block keeps its original spacing to its neighbours.
  if (nodes.length && isRawBlockType(nodes[0].type.name)) nodes[0] = nodes[0].type.create({ ...nodes[0].attrs, tightBefore: current.attrs.tightBefore }, null, nodes[0].marks);
  const lastIndex = nodes.length - 1;
  if (nodes.length && isRawBlockType(nodes[lastIndex].type.name)) nodes[lastIndex] = nodes[lastIndex].type.create({ ...nodes[lastIndex].attrs, tightAfter: current.attrs.tightAfter }, null, nodes[lastIndex].marks);
  let tr;
  try {
    tr = nodes.length
      ? state.tr.replaceWith(position, position + current.nodeSize, nodes)
      : state.tr.delete(position, position + current.nodeSize);
  } catch {
    tr = state.tr.setNodeMarkup(position, undefined, { ...current.attrs, raw: text.replace(/\n+$/, '') });
  }
  if (focus) {
    if (nodes.length === 1 && isRawBlockType(nodes[0].type.name)) tr.setSelection(NodeSelection.create(tr.doc, position));
    else tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(position, tr.doc.content.size)), 1));
    tr.scrollIntoView();
  }
  view.dispatch(tr);
  if (focus) view.focus();
  return true;
}

export function openRawHtmlEditor({ editor, getPos, getNode, host, selectRange, label = 'HTML Source', onClose }) {
  const container = document.createElement('div');
  container.className = 'html-block-editor';
  host.classList.add('is-editing');
  host.append(container);
  let closed = false;
  let code = null;

  // `leave` (-1 or 1) puts the caret before or after the block instead of selecting it.
  const finish = (save, focus = true, leave = 0) => {
    if (closed) return;
    closed = true;
    const text = code.state.doc.toString();
    const position = getPos();
    const node = getNode();
    code.destroy();
    container.remove();
    host.classList.remove('is-editing');
    onClose();
    if (save && typeof position === 'number') {
      const sizeAfter = editor.state.doc.content.size - position - node.nodeSize;
      applyRawHtmlEdit(editor, position, node, text, { focus });
      if (leave) moveCaretBeside(editor, leave < 0 ? position : editor.state.doc.content.size - sizeAfter, leave);
    }
  };

  // An arrow key past the first or last line leaves the block, unless nothing is there.
  const leaveWith = (direction, vertical) => view => {
    const { main } = view.state.selection;
    if (!main.empty) return false;
    if (vertical) {
      const [from, to] = [main.head, view.moveVertically(main, direction > 0).head].map(at => view.coordsAtPos(at));
      if (from && to && Math.abs(from.top - to.top) > 2) return false;
    } else if (main.head !== (direction > 0 ? view.state.doc.length : 0)) return false;
    const position = getPos();
    const beside = editor.state.doc.resolve(direction > 0 ? position + getNode().nodeSize : position);
    if (!Selection.findFrom(beside, direction)) return false;
    finish(true, true, direction);
    return true;
  };

  const raw = getNode().attrs.raw;
  const [anchor, head] = selectRange && selectRange[1] <= raw.length ? selectRange : [raw.length, raw.length];
  code = new EditorView({
    parent: container,
    state: EditorState.create({
      doc: raw,
      selection: { anchor, head },
      extensions: [
        history(),
        drawSelection(),
        markdown(),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': label, spellcheck: 'false' }),
        keymap.of([
          { key: 'Escape', run: () => { finish(true); return true; } },
          { key: 'Mod-Enter', run: () => { finish(true); return true; } },
          { key: 'ArrowUp', run: leaveWith(-1, true) },
          { key: 'ArrowDown', run: leaveWith(1, true) },
          { key: 'ArrowLeft', run: leaveWith(-1, false) },
          { key: 'ArrowRight', run: leaveWith(1, false) },
          ...baseKeymap,
        ]),
        EditorView.domEventHandlers({
          keydown: (event, view) => {
            if ((event.ctrlKey || event.metaKey) && !event.altKey) {
              const key = shortcutKey(event);
              const command = key === 'z' ? (event.shiftKey ? redo : undo) : key === 'y' ? redo : key === 'a' ? selectAll : null;
              if (command) {
                event.preventDefault();
                command(view);
                return true;
              }
            }
            return false;
          },
          blur: () => {
            setTimeout(() => { if (!closed && !code.hasFocus) finish(true, false); }, 0);
            return false;
          },
        }),
      ],
    }),
  });

  // Keep editing keys away from the Visual editor's and the app's own shortcuts (block selection on
  // Escape, Visual undo on Ctrl+Z); other chords such as Ctrl+S and function keys still reach the app.
  container.addEventListener('keydown', event => {
    const chord = event.ctrlKey || event.metaKey || event.altKey;
    if (/^F\d+$/.test(event.key)) return;
    if (!chord || EDITING_CHORDS.has(shortcutKey(event)) || /^(?:Arrow|Home|End|Page|Backspace|Delete|Enter|Tab)/.test(event.key)) event.stopPropagation();
  });
  container.addEventListener('mousedown', event => event.stopPropagation());
  code.focus();

  return { destroy: () => finish(false) };
}
