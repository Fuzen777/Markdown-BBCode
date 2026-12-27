// ==> Section 1 - One Position Across Visual, Hybrid And Source <==
// A position is an offset in the document's Markdown. Source and Hybrid use it directly; Visual pairs its top-level nodes
// with the Markdown's blocks and lines up the text inside them. Node-safe.
import { segmentMarkdown } from './markdown.js';

// Markup that a reader doesn't see, skipped as a whole where the visible text doesn't continue with it.
const HIDDEN_MARKUP = /\[\^[^\][\s]+\]:|!\[[^\]\n]*\]\([^)\n]*\)|\]\((?:[^()\n]|\([^()\n]*\))*\)|\]\[[^\]\n]*\]|\[\[[^\]|\n]*\||\[![\w-]+\][^\n]*|<!--[\s\S]*?-->|<\/?[a-z][^>\n]*>|&#?\w+;/iy;
// Stands for an image, an equation or a footnote reference in a node's text.
const OBJECT = '\uFFFC';
const OBJECT_MARKUP = /[^\p{L}\p{N}]*?(!\[[^\]\n]*\](?:\([^)\n]*\)|\[[^\]\n]*\])|<img[^>\n]*>|\$\$?(?:\\.|[^\\$\n])+\$\$?|\[\^[^\][\s]+\](?!:))/iuy;
const SPACE_AFTER_MARKUP = /[^\p{L}\p{N}\s]*\s/uy;

const NODE_KINDS = { bulletList: 'list', orderedList: 'list', codeBlock: 'code', htmlBlock: 'html', htmlComment: 'html', rawBlock: 'def', horizontalRule: 'hr', image: 'paragraph', toggleBlock: 'toggle' };
const TOKEN_KINDS = { bulletList: 'list', orderedList: 'list', codeBlock: 'code', htmlComment: 'html', htmlBlock: 'html', text: 'paragraph', horizontalRule: 'hr' };

// Where each character of `visible` is in `raw` (whitespace is loose). `matched` is false when some of it isn't there.
export function alignVisibleText(visible, raw) {
  const offsets = new Array(visible.length + 1);
  let at = raw.match(/^ {0,3}(?:`{3,}|~{3,})[^\n]*\n/)?.[0].length ?? 0;
  let last = at;
  let matched = true;
  for (let index = 0; index < visible.length; index++) {
    const character = visible[index];
    if (/\s/.test(character)) {
      SPACE_AFTER_MARKUP.lastIndex = at;
      const space = SPACE_AFTER_MARKUP.exec(raw);
      offsets[index] = space ? at + space[0].length - 1 : last;
      if (space) at = last = at + space[0].length;
      continue;
    }
    if (character === OBJECT) {
      OBJECT_MARKUP.lastIndex = at;
      const object = OBJECT_MARKUP.exec(raw);
      offsets[index] = object ? at + object[0].length - object[1].length : last;
      if (object) at = last = at + object[0].length;
      continue;
    }
    let found = at;
    while (found < raw.length && raw[found] !== character) {
      HIDDEN_MARKUP.lastIndex = found;
      const hidden = HIDDEN_MARKUP.exec(raw);
      // Letters and digits between two visible characters mean that this is another text.
      if (!hidden && /[\p{L}\p{N}]/u.test(raw[found]) && !/^\s*\d+[.)]/.test(raw.slice(raw.lastIndexOf('\n', found) + 1, found + 12))) { found = raw.length; break; }
      found += hidden ? hidden[0].length : 1;
    }
    if (found >= raw.length) { matched = false; offsets[index] = last; continue; }
    offsets[index] = found;
    at = last = found + 1;
  }
  offsets[visible.length] = last;
  return { offsets, matched };
}

// Pairs a block with one in another view: exact text, else the same place among blocks of its kind, else its place, else the last block.
export function resolveBlock(target, candidates, matches) {
  if (!candidates.length) return { index: -1, via: 'none' };
  const byDistance = candidates.map((_, index) => index).sort((a, b) => Math.abs(a - target.ordinal) - Math.abs(b - target.ordinal));
  const exact = target.empty ? undefined : byDistance.find(index => matches(candidates[index]));
  if (exact !== undefined) return { index: exact, via: 'exact' };
  let seen = -1;
  const sameKind = candidates.findIndex(candidate => candidate.kind === target.kind && ++seen === target.kindOrdinal);
  if (sameKind >= 0) return { index: sameKind, via: 'same-type-ordinal' };
  if (target.ordinal < candidates.length) return { index: target.ordinal, via: 'ordinal' };
  return { index: candidates.length - 1, via: 'clamped' };
}

function describe(blocks, index, empty) {
  const { kind } = blocks[index];
  return { ordinal: index, kind, kindOrdinal: blocks.slice(0, index).filter(block => block.kind === kind).length, empty };
}

// ==> Section 2 - Visual Nodes And Markdown Blocks <==
let segmented = { body: null, blocks: [] };
export function contentBlocks(body) {
  if (segmented.body !== body) {
    segmented = { body, blocks: segmentMarkdown(body).filter(block => block.type !== 'space').map(block => ({ ...block, kind: TOKEN_KINDS[block.type] || block.type })) };
  }
  return segmented.blocks;
}

function nodeBlocks(doc) {
  const blocks = [];
  doc.forEach((node, position) => blocks.push({ node, position, kind: NODE_KINDS[node.type.name] || node.type.name }));
  return blocks;
}

// The text of a top-level node and the document position of each of its characters.
function nodeText({ node, position }) {
  let text = '';
  const positions = [];
  if (node.isText || node.isAtom) return { text, positions: [position] };
  node.descendants((child, at) => {
    const start = position + 1 + at;
    if (child.isText) {
      for (let index = 0; index < child.text.length; index++) positions.push(start + index);
      text += child.text;
    } else if (child.isInline && child.isLeaf) {
      positions.push(start);
      text += child.type.name === 'hardBreak' ? '\n' : OBJECT;
    } else if (child.isBlock && text) {
      positions.push(start);
      text += '\n';
    }
    return true;
  });
  positions.push(positions.length ? positions.at(-1) + 1 : position + 1);
  return { text, positions };
}

// The offset in `body` of a position in Visual.
export function visualToSource(doc, position, body) {
  const nodes = nodeBlocks(doc);
  const blocks = contentBlocks(body);
  if (!nodes.length || !blocks.length) return 0;
  const index = Math.min(doc.resolve(position).index(0), nodes.length - 1);
  const { text, positions } = nodeText(nodes[index]);
  const aligned = new Map();
  const align = block => {
    if (!aligned.has(block)) aligned.set(block, alignVisibleText(text, block.raw));
    return aligned.get(block);
  };
  const block = blocks[resolveBlock(describe(nodes, index, !text.trim()), blocks, candidate => align(candidate).matched).index];
  if (position <= nodes[index].position) return block.start;
  let character = positions.findIndex(at => at >= position);
  if (character < 0) character = positions.length - 1;
  const { offsets } = align(block);
  // After a character, stay beside it: "**bold**|" and "**bold|**" look the same, and the first letter starts after its markup.
  const atWordEnd = character > 0 && positions[character - 1] === position - 1 && !/[\s\uFFFC]/.test(text[character - 1]);
  const offset = atWordEnd ? offsets[character - 1] + 1 : offsets[character];
  return block.start + Math.min(offset, block.raw.trimEnd().length);
}

// The position in Visual of an offset in `body`.
export function sourceToVisual(doc, offset, body) {
  const nodes = nodeBlocks(doc);
  const blocks = contentBlocks(body);
  if (!nodes.length || !blocks.length) return 0;
  let index = blocks.findIndex(block => offset < block.end);
  if (index < 0) index = blocks.length - 1;
  const block = blocks[index];
  const read = new Map();
  const readNode = candidate => {
    if (!read.has(candidate)) {
      const content = nodeText(candidate);
      read.set(candidate, { ...content, ...alignVisibleText(content.text, block.raw) });
    }
    return read.get(candidate);
  };
  const matches = candidate => Boolean(readNode(candidate).text.trim()) && readNode(candidate).matched;
  const node = nodes[resolveBlock(describe(blocks, index, false), nodes, matches).index];
  const { text, positions, offsets } = readNode(node);
  const local = offset - block.start;
  let character = 0;
  while (character < text.length && offsets[character] < local) character++;
  // Between two characters the position belongs to the one just before it, except at the start of a line.
  return character > 0 && (positions[character] === positions[character - 1] + 1 || character === text.length) ? positions[character - 1] + 1 : positions[character];
}
