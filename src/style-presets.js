// ==> Section 1 - Style Preset Model <==
// A style preset is a named style (bold, italic, underline, color, font, quoted, centered) for one
// block type (H1 to H6 or Paragraph), optionally limited to one BBCode flavor. Applying one first
// clears the block's formatting (inline marks, quote, centering), then applies the preset; every
// other byte of the document stays as it was.
// Node-safe: no DOM imports. Loaded lazily, the first time a preset menu or Settings page opens.
import { parseMarkdown, serializeMarkdown, segmentMarkdown, normalizeColor, normalizeNodeJson } from './markdown.js';
import { normalizeFontName } from './fonts.js';

export const STYLE_PRESET_BLOCK_TYPES = Object.freeze([
  ['h1', 'H1'], ['h2', 'H2'], ['h3', 'H3'], ['h4', 'H4'], ['h5', 'H5'], ['h6', 'H6'], ['paragraph', 'Paragraph'],
]);
export const STYLE_PRESET_FLAVORS = Object.freeze([['any', 'Any'], ['nexus', 'Nexus'], ['steam', 'Steam']]);

const BLOCK_TYPE_LABELS = new Map(STYLE_PRESET_BLOCK_TYPES);
const FLAVOR_LABELS = new Map(STYLE_PRESET_FLAVORS);
// Marks that are content rather than formatting, kept when a preset clears a block's formatting.
const KEPT_MARK_TYPES = new Set(['link', 'wikiLink']);
// Wrappers that are formatting: a preset removes them from its block, then adds its own.
const WRAPPER_TYPES = new Set(['blockquote', 'centerBlock', 'rightBlock']);
// Literal text (inline code, raw inline HTML) is never restyled.
const LITERAL_MARK_TYPES = new Set(['code', 'rawInlineHtml']);
// Paragraphs inside lists and tables are list or table text, not body paragraphs.
const PARAGRAPH_PARENTS = new Set(['doc', 'blockquote', 'centerBlock', 'rightBlock', 'spoilerBlock', 'callout', 'toggleBlock']);
const NAME_MAX_LENGTH = 60;

export function blockTypeLabel(blockType) { return BLOCK_TYPE_LABELS.get(blockType) || blockType; }
export function flavorLabel(flavor) { return FLAVOR_LABELS.get(flavor) || 'Any'; }

// The preset block type of a node, or null. Shared by the Markdown walk below and the Visual
// editor's ProseMirror walk, so both count blocks the same way.
export function presetBlockType(typeName, attrs, parentTypeName, hasContent) {
  if (typeName === 'heading') {
    const level = Number(attrs?.level);
    return level >= 1 && level <= 6 ? `h${level}` : null;
  }
  if (typeName === 'paragraph' && hasContent && PARAGRAPH_PARENTS.has(parentTypeName)) return 'paragraph';
  return null;
}

function safeColor(value) {
  try { return value ? normalizeColor(value) : null; } catch { return null; }
}

export function normalizeStyle(style = {}) {
  return {
    bold: Boolean(style?.bold),
    italic: Boolean(style?.italic),
    underline: Boolean(style?.underline),
    color: safeColor(style?.color),
    font: normalizeFontName(style?.font),
    quoted: Boolean(style?.quoted),
    centered: Boolean(style?.centered),
  };
}

export function styleIsEmpty(style) {
  const clean = normalizeStyle(style);
  return !clean.bold && !clean.italic && !clean.underline && !clean.color && !clean.font && !clean.quoted && !clean.centered;
}

export function sameStyle(left, right) {
  return JSON.stringify(normalizeStyle(left)) === JSON.stringify(normalizeStyle(right));
}

// A short summary such as "Quoted · Bold · #e6a050 · Comic Sans MS".
export function styleSummary(style) {
  const clean = normalizeStyle(style);
  const parts = [clean.quoted && 'Quoted', clean.centered && 'Centered', clean.bold && 'Bold', clean.italic && 'Italic', clean.underline && 'Underline', clean.color, clean.font].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Plain';
}

function newPresetId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `preset-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function normalizePresetName(name, fallback = 'Preset') {
  const clean = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX_LENGTH);
  return clean || fallback;
}

export function normalizePreset(raw) {
  if (!raw || typeof raw !== 'object' || !BLOCK_TYPE_LABELS.has(raw.blockType)) return null;
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : newPresetId(),
    name: normalizePresetName(raw.name),
    blockType: raw.blockType,
    flavor: FLAVOR_LABELS.has(raw.flavor) ? raw.flavor : 'any',
    style: normalizeStyle(raw.style),
  };
}

// The contents of style-presets.json. Unknown or broken entries are dropped; ids stay unique.
export function normalizeStylePresets(raw) {
  const seen = new Set();
  const presets = [];
  for (const entry of Array.isArray(raw?.presets) ? raw.presets : []) {
    const preset = normalizePreset(entry);
    if (!preset) continue;
    if (seen.has(preset.id)) preset.id = newPresetId();
    seen.add(preset.id);
    presets.push(preset);
  }
  return { version: 1, presets };
}

export function createPreset({ name, blockType, flavor = 'any', style }) {
  return normalizePreset({ id: newPresetId(), name, blockType, flavor, style });
}

// Presets offered for one block type in a file of the given flavor ('nexus', 'steam' or null for
// a file without a BBCode format). Presets of the other flavor are hidden.
export function presetsFor(presets, blockType, flavor) {
  return presets.filter(preset => preset.blockType === blockType && (preset.flavor === 'any' || preset.flavor === flavor));
}

// ==> Section 2 - Reading Styles From Markdown <==
const isLiteralText = node => node.marks?.some(mark => LITERAL_MARK_TYPES.has(mark.type));
const styledTexts = content => (content || []).filter(node => node.type === 'text' && !isLiteralText(node) && node.text.trim());

// The style shared by all of a block's text, or null when it has no text to style. `wrappers` says
// whether the block sits in a quote or a centered block.
export function styleOfContent(content, { quoted = false, centered = false } = {}) {
  const texts = styledTexts(content);
  if (!texts.length) return null;
  const everyHas = type => texts.every(text => text.marks?.some(mark => mark.type === type));
  const shared = (type, attribute) => {
    const values = new Set(texts.map(text => text.marks?.find(mark => mark.type === type)?.attrs?.[attribute] ?? null));
    return values.size === 1 ? [...values][0] : null;
  };
  return normalizeStyle({ bold: everyHas('bold'), italic: everyHas('italic'), underline: everyHas('underline'), color: shared('textColor', 'color'), font: shared('fontFamily', 'font'), quoted, centered });
}

function styleMarks(style) {
  const clean = normalizeStyle(style);
  return [
    clean.bold && { type: 'bold' },
    clean.italic && { type: 'italic' },
    clean.underline && { type: 'underline' },
    clean.color && { type: 'textColor', attrs: { color: clean.color } },
    clean.font && { type: 'fontFamily', attrs: { font: clean.font } },
  ].filter(Boolean);
}

const marksKey = marks => JSON.stringify([...(marks || [])].sort((left, right) => left.type.localeCompare(right.type)));

// The block's inline content with all formatting marks replaced by the preset's. Links, inline
// code and raw HTML stay; adjacent text that ends up identical is merged.
export function restyleContent(content, style) {
  const added = styleMarks(style);
  const result = [];
  for (const child of content || []) {
    let next = child;
    if (child.type === 'text' && !isLiteralText(child)) {
      const marks = [...(child.marks || []).filter(mark => KEPT_MARK_TYPES.has(mark.type)), ...added];
      next = { type: 'text', text: child.text, ...(marks.length ? { marks } : {}) };
    }
    const previous = result.at(-1);
    if (previous?.type === 'text' && next.type === 'text' && !isLiteralText(previous) && !isLiteralText(next) && marksKey(previous.marks) === marksKey(next.marks)) {
      result[result.length - 1] = { ...previous, text: previous.text + next.text };
    } else result.push(next);
  }
  return result;
}

// Visits every node with its parent's type and its wrapper state: whether the quote and centered
// wrappers directly around it (up to the first other container) include a quote or a centering.
function walkNodes(node, visit, ancestors = []) {
  for (const child of node.content || []) {
    const chain = [];
    for (let index = ancestors.length; index >= 0; index--) {
      const ancestor = index === ancestors.length ? node : ancestors[index];
      if (!WRAPPER_TYPES.has(ancestor.type)) break;
      chain.push(ancestor.type);
    }
    visit(child, node.type, { quoted: chain.includes('blockquote'), centered: chain.includes('centerBlock') });
    walkNodes(child, visit, [...ancestors, node]);
  }
}

// Moves each target out of the quote and centered wrappers around it, splitting them where other
// blocks share them, then wraps it as its preset says (centered inside quoted).
function rewrapTargets(node, targets) {
  // A moved block no longer shares its old wrapper, so its tight spacing to those siblings goes.
  if (targets.has(node)) return [{ lifted: node.attrs?.tightAfter ? { ...node, attrs: { ...node.attrs, tightAfter: false } } : node, style: targets.get(node) }];
  if (!node.content) return [node];
  const children = node.content.flatMap(child => rewrapTargets(child, targets));
  if (WRAPPER_TYPES.has(node.type)) {
    const result = [];
    let group = [];
    for (const child of children) {
      if (!child.lifted) { group.push(child); continue; }
      if (group.length) result.push({ ...node, content: group });
      group = [];
      result.push(child);
    }
    if (group.length) result.push({ ...node, content: group });
    return result;
  }
  const wrap = ({ lifted: target, style }) => {
    let wrapped = target;
    if (style.centered) wrapped = { type: 'centerBlock', content: [wrapped] };
    if (style.quoted) wrapped = { type: 'blockquote', content: [wrapped] };
    return wrapped;
  };
  return [{ ...node, content: children.map(child => (child.lifted ? wrap(child) : child)) }];
}

const serializeBlock = node => serializeMarkdown({ type: 'doc', content: [node] }).replace(/\s+$/, '');

// Finds `text` in `raw` from `cursor`, also as CRLF. Returns { index, text } as found, or null.
function findText(raw, text, cursor) {
  if (!text) return null;
  for (const candidate of raw.includes('\r\n') ? [text.replace(/\n/g, '\r\n'), text] : [text]) {
    const index = raw.indexOf(candidate, cursor);
    if (index >= 0) return { index, text: candidate };
  }
  return null;
}

// Every block a preset can style, in document order. `ordinal` counts blocks of the same type.
// `from`/`to` locate the block's own Markdown in `body` when it is written as the editor writes it.
export function listPresetBlocks(body) {
  const counters = {};
  const blocks = [];
  for (const segment of segmentMarkdown(body)) {
    if (segment.type === 'space') continue;
    let doc;
    try { doc = parseMarkdown(segment.raw); } catch { continue; }
    let cursor = 0;
    walkNodes(doc, (node, parentType, wrappers) => {
      const blockType = presetBlockType(node.type, node.attrs, parentType, Boolean(node.content?.length));
      if (!blockType) return;
      counters[blockType] = (counters[blockType] ?? -1) + 1;
      const found = findText(segment.raw, serializeBlock(node), cursor);
      if (found) cursor = found.index + found.text.length;
      blocks.push({
        blockType,
        ordinal: counters[blockType],
        style: styleOfContent(node.content, wrappers),
        wrappers,
        node,
        doc,
        segment,
        from: found ? segment.start + found.index : null,
        to: found ? segment.start + found.index + found.text.length : null,
        crlf: Boolean(found?.text.includes('\r\n')),
      });
    });
  }
  return blocks;
}

// The styleable block at a body offset (a caret): the one whose Markdown holds it, else the first
// one of the top-level block holding it. Returns { blockType, ordinal, style } or null.
export function presetBlockAt(body, offset) {
  const blocks = listPresetBlocks(body);
  const inSegment = blocks.filter(block => offset >= block.segment.start && (offset < block.segment.end || (offset === block.segment.end && block.segment.end === body.length)));
  const block = inSegment.find(entry => entry.from !== null && offset >= entry.from && offset <= entry.to) || inSegment[0];
  return block ? { blockType: block.blockType, ordinal: block.ordinal, style: block.style } : null;
}

// Every styleable block inside the given body ranges (selected blocks), in document order.
// A block is inside when its own Markdown overlaps a range, or, when it could not be located,
// when its top-level block does.
export function presetBlocksIn(body, ranges) {
  const overlaps = (from, to) => ranges.some(range => from < range.to && to > range.from);
  return listPresetBlocks(body)
    .filter(block => (block.from !== null ? overlaps(block.from, block.to) : overlaps(block.segment.start, block.segment.end)))
    .map(block => ({ blockType: block.blockType, ordinal: block.ordinal, style: block.style }));
}

export function presetBlock(body, blockType, ordinal) {
  const block = listPresetBlocks(body).find(entry => entry.blockType === blockType && entry.ordinal === ordinal);
  return block ? { blockType: block.blockType, ordinal: block.ordinal, style: block.style } : null;
}

// ==> Section 3 - Applying A Preset <==
// Restyles one block (`ordinal`), several (`ordinals`) or every block of the preset's type (`all`). Returns the new body
// and how many blocks changed. A block found as written is replaced in place; a top-level block
// where one is not (unusual spacing or escaping) is rewritten as a whole.
export function applyStylePreset(body, preset, { ordinal = null, ordinals = null, all = false } = {}) {
  const clean = normalizePreset(preset);
  if (!clean) throw new Error('This preset is not valid.');
  const targets = listPresetBlocks(body).filter(block => block.blockType === clean.blockType && (all || block.ordinal === ordinal || Boolean(ordinals?.includes(block.ordinal))));
  const bySegment = new Map();
  for (const block of targets) {
    if (!bySegment.has(block.segment)) bySegment.set(block.segment, []);
    bySegment.get(block.segment).push(block);
  }
  const edits = [];
  let changed = 0;
  for (const [segment, blocks] of bySegment) {
    const restyled = blocks.map(block => normalizeNodeJson({ ...block.node, content: restyleContent(block.node.content, clean.style) }));
    const texts = restyled.map(serializeBlock);
    const rewrapped = blocks.filter(block => block.wrappers.quoted !== clean.style.quoted || block.wrappers.centered !== clean.style.centered);
    const changedHere = blocks.filter((block, index) => texts[index] !== serializeBlock(block.node) || rewrapped.includes(block)).length;
    if (!changedHere) continue;
    changed += changedHere;
    if (rewrapped.length) {
      blocks.forEach((block, index) => { block.node.content = restyled[index].content; });
      const targets = new Map(rewrapped.map(block => [block.node, clean.style]));
      const doc = normalizeNodeJson(rewrapTargets(blocks[0].doc, targets)[0]);
      const rawContent = segment.raw.replace(/\s+$/, '');
      let insert = serializeMarkdown(doc).replace(/\s+$/, '');
      if (segment.raw.includes('\r\n')) insert = insert.replace(/\r?\n/g, '\r\n');
      parseMarkdown(insert);
      edits.push({ from: segment.start, to: segment.start + rawContent.length, insert });
      continue;
    }
    if (blocks.every(block => block.from !== null)) {
      blocks.forEach((block, index) => {
        const insert = block.crlf ? texts[index].replace(/\n/g, '\r\n') : texts[index];
        if (insert !== body.slice(block.from, block.to)) edits.push({ from: block.from, to: block.to, insert });
      });
      continue;
    }
    blocks.forEach((block, index) => { block.node.content = restyled[index].content; });
    const rawContent = segment.raw.replace(/\s+$/, '');
    let insert = serializeMarkdown(blocks[0].doc).replace(/\s+$/, '');
    if (segment.raw.includes('\r\n')) insert = insert.replace(/\r?\n/g, '\r\n');
    parseMarkdown(insert);
    edits.push({ from: segment.start, to: segment.start + rawContent.length, insert });
  }
  let next = body;
  for (const edit of edits.sort((left, right) => right.from - left.from)) next = next.slice(0, edit.from) + edit.insert + next.slice(edit.to);
  return { body: next, changed };
}
