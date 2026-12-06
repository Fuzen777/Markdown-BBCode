// ==> Section 1 - Map Lint Lines Onto Editor Positions <==
import { Lexer } from 'marked';

// Character offset of a 1-based line/column inside source (CRLF-aware: offsets index the raw string).
export function lineColumnToOffset(source, line, column = 1) {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = source.indexOf('\n', offset);
    if (next < 0) return source.length;
    offset = next + 1;
  }
  const lineEnd = source.indexOf('\n', offset);
  const end = lineEnd < 0 ? source.length : lineEnd;
  return Math.min(offset + Math.max(0, column - 1), end);
}

export function countLines(source) {
  let lines = 1;
  for (let index = source.indexOf('\n'); index >= 0; index = source.indexOf('\n', index + 1)) lines++;
  return lines;
}

// Index of the block whose [start, end) span contains offset (offset relative to the block source).
export function blockIndexAtOffset(blocks, offset) {
  if (!blocks?.length) return -1;
  for (let index = 0; index < blocks.length; index++) {
    if (offset < blocks[index].end) return index;
  }
  return blocks.length - 1;
}

// Visual mode has no line mapping; approximate with the n-th non-space top-level block.
export function contentBlockOrdinal(blocks, blockIndex) {
  let ordinal = -1;
  for (let index = 0; index <= blockIndex && index < blocks.length; index++) {
    if (blocks[index].type !== 'space') ordinal++;
  }
  return Math.max(0, ordinal);
}

/**
 * Splits CommonMark list blocks that mix task and non-task top-level items so
 * block ordinals match Tiptap's separate bulletList and taskList nodes.
 */
export function splitMixedTaskListBlocks(blocks) {
  if (!blocks?.length) return [];
  const out = [];
  for (const block of blocks) {
    if (block.type !== 'list' && block.type !== 'taskList') {
      out.push(block);
      continue;
    }
    let items;
    try {
      const nonSpace = Lexer.lex(block.raw).filter(token => token.type !== 'space');
      items = nonSpace.length === 1 && nonSpace[0].type === 'list' ? nonSpace[0].items : null;
    } catch {
      items = null;
    }
    if (!items || items.length < 2 || items.every(item => Boolean(item.task) === Boolean(items[0].task))) {
      out.push(block);
      continue;
    }
    let cursor = 0;
    let runStart = 0;
    let currentTask = Boolean(items[0].task);
    for (let i = 0; i < items.length; i++) {
      const pos = block.raw.indexOf(items[i].raw, cursor);
      if (pos < 0) {
        out.push(block);
        runStart = -1;
        break;
      }
      if (i > 0 && Boolean(items[i].task) !== currentTask) {
        out.push({
          ...block,
          type: currentTask ? 'taskList' : 'list',
          raw: block.raw.slice(runStart, pos),
          start: block.start + runStart,
          end: block.start + pos,
        });
        runStart = pos;
        currentTask = Boolean(items[i].task);
      }
      cursor = pos + items[i].raw.length;
    }
    if (runStart >= 0) {
      out.push({
        ...block,
        type: currentTask ? 'taskList' : 'list',
        raw: block.raw.slice(runStart),
        start: block.start + runStart,
        end: block.end,
      });
    }
  }
  return out;
}

const LIST_CONTAINER_BLOCKS = new Set(['list', 'taskList', 'blockquote', 'callout']);

// Maps an offset relative to `block.raw` onto its depth-first `list_item` index (or -1 if
// the offset is outside list items, such as a blockquote intro paragraph).
export function listItemIndexInBlock(block, relativeOffset) {
  if (!block || !LIST_CONTAINER_BLOCKS.has(block.type)) return -1;
  const lines = block.raw.match(/[^\n]*\n|[^\n]+$/g) || [];
  if (!lines.length) return -1;
  const owners = new Array(lines.length).fill(-1);
  let itemCount = 0;
  function visit(tokens, firstLine) {
    let line = firstLine;
    for (const token of tokens || []) {
      const breaks = token.raw?.match(/\n/g)?.length ?? 0;
      if (token.type === 'list_item' && line < lines.length) {
        const endLine = Math.min(lines.length, line + breaks + (token.raw.endsWith('\n') ? 0 : 1));
        owners.fill(itemCount++, line, endLine);
      }
      if (token.type === 'list') visit(token.items, line);
      else if (token.type === 'list_item' || token.type === 'blockquote') visit(token.tokens, line);
      line += breaks;
    }
  }
  try {
    visit(Lexer.lex(block.raw), 0);
  } catch {
    return -1;
  }
  let pos = 0;
  const clamped = Math.max(0, Math.min(relativeOffset, Math.max(0, block.raw.length - 1)));
  for (let i = 0; i < lines.length; i++) {
    pos += lines[i].length;
    if (clamped < pos || i === lines.length - 1) return owners[i];
  }
  return -1;
}
