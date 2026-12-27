// Small Visual editing fixes: leaving inline code, links that stop at their end, arrow keys across line breaks beside images, links made while typing, and Enter in tables.
// Node-safe: the Markdown parser loads the same extension list without a DOM.
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { TableMap, addRowAfter, isInTable, selectedRect } from '@tiptap/pm/tables';

// ==> Section 1 - Inline Code Exit <==
// Which edge of inline code an empty selection sits on, or null: 'end' after its last character, 'start' before code that opens the paragraph.
function codeEdge(state) {
  const { selection, schema } = state;
  const code = schema.marks.code;
  if (!code || !(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  const before = $from.nodeBefore;
  const after = $from.nodeAfter;
  if (before && code.isInSet(before.marks) && !(after && code.isInSet(after.marks))) return 'end';
  if (!before && after && code.isInSet(after.marks)) return 'start';
  return null;
}

// The edge the caret has stepped out of: text typed there stays outside the code.
export function exitedCodeEdge(state) {
  const edge = codeEdge(state);
  return edge && state.storedMarks && !state.schema.marks.code.isInSet(state.storedMarks) ? edge : null;
}

const hasModifier = event => event.shiftKey || event.ctrlKey || event.altKey || event.metaKey;

// The browser keeps drawing the caret inside the code pill, so the exited position gets a caret of its own.
const codeExitPlugin = () => new Plugin({
  key: new PluginKey('codeExitCaret'),
  props: {
    attributes: state => (exitedCodeEdge(state) ? { class: 'code-exit-active' } : null),
    decorations(state) {
      const edge = exitedCodeEdge(state);
      if (!edge) return null;
      const caret = () => {
        const element = document.createElement('span');
        element.className = 'code-exit-caret';
        element.setAttribute('aria-hidden', 'true');
        return element;
      };
      return DecorationSet.create(state.doc, [Decoration.widget(state.selection.from, caret, { side: edge === 'end' ? 1 : -1, marks: [], key: `code-exit-${edge}`, ignoreSelection: true })]);
    },
    handleKeyDown(view, event) {
      if (hasModifier(event) || !['ArrowRight', 'ArrowLeft'].includes(event.key)) return false;
      const { state } = view;
      const edge = codeEdge(state);
      if (!edge) return false;
      const outward = event.key === (edge === 'end' ? 'ArrowRight' : 'ArrowLeft');
      const exited = Boolean(exitedCodeEdge(state));
      if (outward === exited) return false;
      const marks = outward ? state.schema.marks.code.removeFromSet(state.storedMarks || state.selection.$from.marks()) : null;
      view.dispatch(state.tr.setStoredMarks(marks));
      return true;
    },
  },
});

// ==> Section 2 - Pasted Link And Code End <==
export const PASTED_CONTENT_META = 'pastedContent';

const pastedEndPlugin = () => new Plugin({
  key: new PluginKey('pastedLinkEnd'),
  appendTransaction(transactions, oldState, newState) {
    if (!transactions.some(tr => tr.docChanged && (tr.getMeta('paste') || tr.getMeta('uiEvent') === 'paste' || tr.getMeta(PASTED_CONTENT_META)))) return null;
    const { selection, schema } = newState;
    if (!(selection instanceof TextSelection) || !selection.empty) return null;
    const active = newState.storedMarks || selection.$from.marks();
    // Pasting into existing inline code keeps typing in that code.
    const before = oldState.storedMarks || oldState.selection.$from.marks();
    const marks = active.filter(mark => ![schema.marks.link, schema.marks.code].includes(mark.type) || before.some(previous => previous.type === mark.type));
    return marks.length === active.length ? null : newState.tr.setStoredMarks(marks);
  },
});

// ==> Section 3 - Arrow Keys Across Line Breaks <==
// The stretches of a paragraph between its Shift+Enter line breaks, as offsets, with whether each holds an inline image.
export function hardBreakSegments(textblock) {
  const segments = [{ from: 0, to: 0, hasAtom: false }];
  textblock.forEach((child, offset) => {
    if (child.type.name === 'hardBreak') {
      segments.push({ from: offset + child.nodeSize, to: offset + child.nodeSize, hasAtom: false });
      return;
    }
    const segment = segments.at(-1);
    segment.to = offset + child.nodeSize;
    if (child.isLeaf && !child.isText) segment.hasAtom = true;
  });
  return segments;
}

const sameLine = (first, second) => Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top) > Math.min(first.bottom - first.top, second.bottom - second.top) / 2;

// Browsers can leave the caret where it is when the line above or below holds an image. Only those lines are handled here.
function moveAcrossHardBreak(view, direction) {
  const { state } = view;
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return false;
  const { $from } = selection;
  const segments = hardBreakSegments($from.parent);
  const index = segments.findIndex(segment => $from.parentOffset >= segment.from && $from.parentOffset <= segment.to);
  const current = segments[index];
  const target = segments[index + direction];
  if (!current || !target || !(current.hasAtom || target.hasAtom)) return false;
  const start = $from.start();
  const caret = view.coordsAtPos($from.pos);
  const edge = view.coordsAtPos(start + (direction > 0 ? current.to : current.from), direction > 0 ? -1 : 1);
  if (!sameLine(caret, edge)) return false;
  const targetEdge = view.coordsAtPos(start + (direction > 0 ? target.from : target.to), direction > 0 ? 1 : -1);
  let best = start + (direction > 0 ? target.from : target.to);
  let bestDistance = Math.abs(targetEdge.left - caret.left);
  const step = direction;
  for (let position = best + step; position >= start + target.from && position <= start + target.to; position += step) {
    const coords = view.coordsAtPos(position);
    if (!sameLine(coords, targetEdge)) break;
    const distance = Math.abs(coords.left - caret.left);
    if (distance < bestDistance) { best = position; bestDistance = distance; }
  }
  view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, best)).scrollIntoView());
  return true;
}

const hardBreakArrowPlugin = () => new Plugin({
  key: new PluginKey('hardBreakArrows'),
  props: {
    handleKeyDown(view, event) {
      if (hasModifier(event) || event.isComposing || !['ArrowDown', 'ArrowUp'].includes(event.key)) return false;
      return moveAcrossHardBreak(view, event.key === 'ArrowDown' ? 1 : -1);
    },
  },
});

// ==> Section 4 - Links Made While Typing <==
// The bare web address that ends `text`, following GitHub's autolink rules: trailing punctuation and an unmatched closing parenthesis stay outside.
export function trailingBareUrl(text) {
  const match = text.match(/(?:^|[\s(*_~"'])((?:https?:\/\/|www\.)[^\s<>]+)$/i);
  if (!match) return null;
  let url = match[1];
  for (;;) {
    const last = url.at(-1);
    if (/[?!.,:;*_~'"]/.test(last)) url = url.slice(0, -1);
    else if (last === ')' && url.split(')').length > url.split('(').length) url = url.slice(0, -1);
    else break;
  }
  const host = url.replace(/^https?:\/\//i, '').split(/[/?#]/)[0];
  if (!/^[^\s@[\]\\]+$/.test(host) || (/^www\./i.test(host) && !/^www\.[^.]+\../i.test(host))) return null;
  const from = text.length - match[1].length;
  return { from, to: from + url.length, href: /^www\./i.test(url) ? `http://${url}` : url };
}

// A complete `[label](url)` that ends `text`; images (`![…](…)`) and escaped brackets don't count.
export function trailingMarkdownLink(text) {
  const match = text.match(/(^|[^!\\])\[([^[\]]+)\]\(((?:[^\s()<>]|\([^\s()<>]*\))+)\)$/);
  if (!match || !match[2].trim() || /^(?:javascript|vbscript|data|file):/i.test(match[3])) return null;
  const from = match.index + match[1].length;
  return { from, to: text.length, labelFrom: from + 1, labelTo: from + 1 + match[2].length, href: match[3] };
}

function rangeHasLiteralMark(state, from, to) {
  return ['link', 'code', 'rawInlineHtml', 'wikiLink'].some(name => state.schema.marks[name] && state.doc.rangeHasMark(from, to, state.schema.marks[name]));
}

// The typed character goes in first and the link becomes a separate undo step, so Ctrl+Z removes the link and keeps the text.
function linkWhileTyping(view, from, to, typed) {
  const { state } = view;
  const link = state.schema.marks.link;
  if (!link || from !== to || (typed !== ' ' && typed !== ')') || view.composing) return false;
  const $from = state.doc.resolve(from);
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return false;
  const start = $from.start();
  const before = $from.parent.textBetween(0, $from.parentOffset, undefined, '\ufffc');
  const typedMarks = state.storedMarks || $from.marks();
  if (state.schema.marks.code?.isInSet(typedMarks)) return false;

  let change;
  if (typed === ' ') {
    const url = trailingBareUrl(before);
    if (!url || rangeHasLiteralMark(state, start + url.from, start + url.to)) return false;
    change = tr => tr.addMark(start + url.from, start + url.to, link.create({ href: url.href }));
  } else {
    const found = trailingMarkdownLink(`${before})`);
    if (!found || rangeHasLiteralMark(state, start + found.from, start + found.labelFrom) || rangeHasLiteralMark(state, start + found.labelTo, from)) return false;
    change = tr => tr
      .delete(start + found.labelTo, start + found.to)
      .addMark(start + found.labelFrom, start + found.labelTo, link.create({ href: found.href }))
      .delete(start + found.from, start + found.labelFrom);
  }
  view.dispatch(state.tr.insertText(typed, from, to).scrollIntoView());
  view.dispatch(closeHistory(change(view.state.tr).setStoredMarks(typedMarks.filter(mark => mark.type !== link))));
  view.dispatch(closeHistory(view.state.tr).setStoredMarks(view.state.storedMarks));
  return true;
}

const typedLinkPlugin = () => new Plugin({
  key: new PluginKey('typedLinks'),
  props: { handleTextInput: linkWhileTyping },
});

// ==> Section 5 - Enter In Tables <==
// Inserts a row below the caret's row (or below the selected cells) and puts the caret in the same column of the new row. The selection must be in a table.
export function insertRowBelow({ state, view }) {
  const { bottom, left, tableStart } = selectedRect(state);
  addRowAfter(state, tr => {
    const table = tr.doc.nodeAt(tableStart - 1);
    const cell = tableStart + TableMap.get(table).positionAt(bottom, left, table);
    tr.setSelection(TextSelection.near(tr.doc.resolve(cell + 1)));
    view.dispatch(tr.scrollIntoView());
  });
}

// Enter goes to the same column of the next row, adding a row after the last one. Text nested deeper in a cell (a pasted list) keeps Enter's usual behaviour.
function enterInTable({ state, view }) {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !isInTable(state)) return false;
  const { $from, $to } = selection;
  if (!['tableCell', 'tableHeader'].includes($from.node(-1)?.type.name) || !$from.sameParent($to)) return false;
  const { map, table, tableStart, bottom, left } = selectedRect(state);
  if (bottom < map.height) {
    const cell = tableStart + TableMap.get(table).positionAt(bottom, left, table);
    view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(cell + 1))).scrollIntoView());
    return true;
  }
  view.dispatch(closeHistory(state.tr));
  insertRowBelow({ state: view.state, view });
  view.dispatch(closeHistory(view.state.tr));
  return true;
}

export const EditingCraft = Extension.create({
  name: 'editingCraft',
  priority: 1100,
  addKeyboardShortcuts() {
    return { Enter: () => enterInTable(this.editor) };
  },
  addProseMirrorPlugins() {
    return [codeExitPlugin(), pastedEndPlugin(), hardBreakArrowPlugin(), typedLinkPlugin()];
  },
});
