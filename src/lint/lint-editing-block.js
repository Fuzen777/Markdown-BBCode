import { segmentMarkdown } from '../markdown.js';
import { readDocumentSource } from '../document-format.js';
import { Lexer } from 'marked';

// Markdown list items can resume after a nested list. Walk the block tokens so
// each line belongs to the deepest item, including inside quotes and callouts.
function listUnits(block, start, ordinal) {
  const lines = block.raw.match(/[^\n]*\n|[^\n]+$/g) || [];
  const outer = { start, end: start + block.raw.length, ordinal, ranges: [] };
  const owners = lines.map(() => outer);
  const items = [];
  const lineOffsets = [start];
  for (const line of lines) lineOffsets.push(lineOffsets.at(-1) + line.length);
  function visit(tokens, firstLine) {
    let line = firstLine;
    for (const token of tokens) {
      const breaks = token.raw.match(/\n/g)?.length ?? 0;
      if (token.type === 'list_item' && line < lines.length) {
        const endLine = Math.min(lines.length, line + breaks + (token.raw.endsWith('\n') ? 0 : 1));
        const unit = { start: lineOffsets[line], end: lineOffsets[endLine], ordinal, item: items.length, ranges: [] };
        items.push(unit);
        owners.fill(unit, line, endLine);
      }
      if (token.type === 'list') visit(token.items, line);
      else if (token.type === 'list_item' || token.type === 'blockquote') visit(token.tokens, line);
      line += breaks;
    }
  }
  visit(Lexer.lex(block.raw), 0);
  for (let line = 0; line < owners.length; line++) {
    const ranges = owners[line].ranges;
    if (ranges.at(-1)?.end === lineOffsets[line]) ranges.at(-1).end = lineOffsets[line + 1];
    else ranges.push({ start: lineOffsets[line], end: lineOffsets[line + 1] });
  }
  if (outer.ranges.length) outer.start = outer.ranges[0].start;
  return [outer, ...items].filter(unit => unit.ranges.length);
}

export function ownsOffset(unit, offset) {
  return offset >= unit.start && offset < unit.end &&
    (!unit.ranges || unit.ranges.some(range => offset >= range.start && offset < range.end));
}

// Source coordinates are shared by the warning filter and the worker's fix edits.
export function editingBlocks(text, prefix) {
  const units = [];
  if (prefix) units.push({ start: 0, end: prefix, ordinal: -1 });
  let ordinal = -1;
  for (const block of segmentMarkdown(text.slice(prefix))) {
    const start = prefix + block.start;
    if (block.type !== 'space') ordinal++;
    if (['list', 'taskList', 'blockquote', 'callout'].includes(block.type)) units.push(...listUnits(block, start, ordinal));
    else units.push({ start, end: prefix + block.end, ordinal: block.type === 'space' ? null : ordinal });
  }
  return units;
}

export function mappedOffset(offset, edits) {
  let change = 0;
  for (const edit of edits) {
    if (offset <= edit.from) break;
    if (offset < edit.to) return edit.from + change + edit.insert.length;
    change += edit.insert.length - (edit.to - edit.from);
  }
  return offset + change;
}

export function editingUnit(editor, units) {
  if (editor.mode === 'visual') {
    const { $head } = editor.editor.state.selection;
    const ordinal = $head.index(0);
    const candidates = units.filter(unit => unit.ordinal === ordinal);
    if (!candidates.some(unit => unit.item !== undefined)) return candidates[0];
    let itemPos;
    for (let depth = $head.depth; depth > 0; depth--) {
      if (['taskItem', 'listItem'].includes($head.node(depth).type.name)) { itemPos = $head.before(depth); break; }
    }
    let index = -1;
    let matched;
    $head.node(1).descendants((node, pos) => {
      if (['listItem', 'taskItem'].includes(node.type.name)) {
        index++;
        if ($head.start(1) + pos === itemPos) matched = candidates.find(unit => unit.item === index);
      }
    });
    return matched ?? candidates.find(unit => unit.item === undefined);
  }
  let offset;
  if (editor.mode === 'source') {
    const field = editor.sourceElement;
    offset = field.selectionDirection === 'backward' ? field.selectionStart : field.selectionEnd;
  } else {
    const hybrid = editor.hybridView;
    const block = hybrid.blocks[hybrid.activeIndex];
    if (!block || !hybrid.code) return null;
    const head = hybrid.code.state.selection.main.head;
    const line = hybrid.code.state.doc.lineAt(head);
    const rawHead = block.raw.includes('\r\n')
      ? block.raw.split('\n', line.number - 1).reduce((sum, rawLine) => sum + rawLine.length + 1, 0) + head - line.from : head;
    offset = editor.documentSource.prefix.length + block.start + rawHead;
  }
  return units.find(unit => ownsOffset(unit, offset)) || units.find(unit => ownsOffset(unit, offset - 1));
}

export function sourceUnits(editor, text) {
  try {
    const prefix = editor.documentSource?.prefix ?? readDocumentSource(text, /\.mdbbcode$/i.test(editor.path || '')).prefix;
    return editingBlocks(text, prefix.length);
  } catch {
    // Source may hold an unfinished YAML header or Markdown that cannot be segmented.
    return [];
  }
}
