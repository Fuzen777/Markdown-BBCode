import { editingBlocks, ownsOffset } from './lint/lint-editing-block.js';
import { segmentMarkdown } from './markdown.js';
import { readDocumentSource } from './document-format.js';
import { matchOpeningFence, isClosingFence } from './code-fence.js';

// Find the single source character to toggle. A continuation line belongs to
// its item, even when a child list intervenes before the continuation.
export function sourceToggleTarget(text, offset) {
  let prefix;
  try { prefix = readDocumentSource(text).prefix.length; } catch { return null; }
  if (offset < prefix) return null;
  const block = segmentMarkdown(text.slice(prefix)).find(part =>
    offset - prefix >= part.start && (offset - prefix < part.end || offset === text.length && part.end + prefix === offset));
  if (!block || !['list', 'taskList', 'callout', 'blockquote', 'toggleBlock'].includes(block.type)) return null;
  const start = prefix + block.start;
  const relative = offset - start;
  const unit = editingBlocks(block.raw, 0).find(item => ownsOffset(item, Math.min(relative, block.raw.length - 1)));
  if (unit?.item !== undefined) {
    const marker = block.raw.slice(unit.start).match(/^(?:[ \t]*>[ \t]?)*[ \t]*(?:[-+*]|\d+[.)])[ \t]+\[([ xX])\](?=[ \t\r\n]|$)/);
    if (marker) return { kind: 'task', from: start + unit.start + marker[0].length - 2, insert: marker[1] === ' ' ? 'x' : ' ' };
  }
  if (block.type === 'toggleBlock') {
    const stack = [];
    let foldIndex = -1;
    let lastToggle = null;
    for (const match of block.raw.matchAll(/<(\/?)details(\s+open(?:=(?:"[^"]*"|'[^']*'|[^\s>]*))?)?\s*>/gi)) {
      if (match.index > relative && stack.length === 0) break;
      if (!match[1]) {
        foldIndex++;
        const isOpen = Boolean(match[2]);
        const entry = isOpen
          ? { kind: 'fold', from: start + match.index + '<details'.length, to: start + match.index + '<details'.length + match[2].length, insert: '', foldIndex }
          : { kind: 'fold', from: start + match.index + '<details'.length, to: start + match.index + '<details'.length, insert: ' open', foldIndex };
        if (match.index <= relative) stack.push(entry);
      } else if (stack.length) {
        const popped = stack.pop();
        if (match.index >= relative) { lastToggle = popped; break; }
      }
    }
    return stack.at(-1) || lastToggle;
  }
  const calls = [];
  let foldIndex = -1;
  let fence = null;
  for (const line of block.raw.matchAll(/[^\n]*(?:\n|$)/g)) {
    if (line.index > relative || !line[0]) break;
    const quote = line[0].match(/^(?:[ \t]*>[ \t]?)+/)?.[0] || '';
    const depth = quote.split('>').length - 1;
    calls.splice(depth);
    const body = line[0].slice(quote.length).trimEnd();
    if (fence && depth < fence.depth) fence = null;
    if (fence) {
      if (isClosingFence(body, fence.char, fence.length)) fence = null;
      continue;
    }
    const opening = matchOpeningFence(body);
    if (opening) { fence = { ...opening, depth }; continue; }
    const header = depth && body.match(/^\[![\w-]+\]([+-])?(?=\s|$)/);
    if (header) calls[depth - 1] = header[1] ? {
      kind: 'fold', from: start + line.index + quote.length + header[0].length - 1, insert: header[1] === '+' ? '-' : '+', foldIndex: ++foldIndex,
    } : null;
  }
  return calls.filter(Boolean).at(-1) || null;
}
