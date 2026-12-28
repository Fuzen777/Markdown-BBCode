// ==> Section 1 - Markdown Extension Delimiters <==
import { Mark, Node, Extension, InputRule, markInputRule, textblockTypeInputRule, getSchema, isNodeActive, mergeAttributes } from '@tiptap/core';
import { DOMParser as ProseMirrorDOMParser, NodeRange, Slice } from '@tiptap/pm/model';
import { findWrapping, liftTarget } from '@tiptap/pm/transform';
import { Plugin, PluginKey, EditorState, TextSelection } from '@tiptap/pm/state';
import { liftListItem } from '@tiptap/pm/schema-list';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import { Table, TableRow, TableCell, TableHeader } from '@tiptap/extension-table';
import { Callout, calloutTitle } from './callout.js';
import { ToggleSummary, ToggleBlock } from './toggle-details.js';
import { SearchHighlight } from './find-replace.js';
import { Ligatures } from './ligatures.js';
import { EditingCraft, PASTED_CONTENT_META } from './editing-craft.js';
import { getCodeHighlighter, loadCodeHighlighter } from './code-highlight-loader.js';
import { steamDocumentToBBCodeParts, RAW_HTML_WARNING, RAW_BLOCK_WARNING, WIKI_LINK_WARNING, isHiddenBlock, isRawInlineHtml, withoutRawInlineHtml, isWikiLink, withoutWikiLink, isInlineHtmlComment, withoutNestedHtmlComments } from './steam-bbcode.js';
import { codeFenceFor, matchOpeningFence, isClosingFence } from './code-fence.js';
import { parseCodeFenceInfo, serializeCodeFenceInfo } from './code-block-meta.js';
import { createCodeBlockNodeView } from './code-block-view.js';
import { MarkdownManager } from '@tiptap/markdown';
import { VisualListItems, indentAcrossListBoundary } from './visual-list-items.js';
import { localLinkKind, wikiLinkKind } from './file-link-index.js';
import { tableNodeView } from './table-layout.js';
import { MERMAID_WARNING, isMermaidBlock, mermaidNodeView, mermaidPlugin } from './mermaid.js';
import { cleanPastedHtml, detectPasteSource, vscodeCodeLanguage } from './paste-cleanup.js';
import { HIGHLIGHT_SPAN, HIGHLIGHT_WARNING } from './highlight-syntax.js';
import { INTERNAL_LINK_WARNING, isInternalAnchorHref } from './heading-links.js';
import { isCdnImageUrl } from './image-loader.js';
import { parseImageWidth, parseSimpleImgTag, formatResizedImageMarkdown } from './image-resize-model.js';
import { Marked } from 'marked';
import { HtmlComment, HtmlBlock, RawBlock, isRawBlockType } from './html-block.js';
import { LinkReferences, groupDefinitions, isLinkDefinitions, referenceOf, withReferenceLabels } from './link-references.js';
import { MATH_WARNING, MathBlock, MathInline, containsMath, escapeMathInText, isMathNode, isRawInline, withoutMath } from './math.js';
import { FOOTNOTE_WARNING, FootnoteDefinition, FootnoteReference, containsFootnote, footnoteBlocks, rememberFootnotes } from './footnotes.js';
import { isStandaloneHtmlComment } from './html-sanitize.js';
import { normalizeFontName, normalizeFontStack, FONT_SPAN_OPENING, fontSpanOpening } from './fonts.js';
import { parseCssColor } from './colors.js';

// Where a tag such as `<div` first appears, in any case. Marked asks this for every paragraph with the whole rest of the document.
function indexOfTag(source, tag) {
  for (let index = source.indexOf('<'); index >= 0; index = source.indexOf('<', index + 1)) {
    if (source.slice(index, index + tag.length).toLowerCase() === tag) return index;
  }
  return -1;
}

function closingDelimiter(source, openingLength, closingPattern, openingPattern, lineOnly = false) {
  let depth = 1;
  for (let index = openingLength; index < source.length; index++) {
    if (index > 0 && source[index - 1] === '\n') {
      const lineEnd = source.indexOf('\n', index);
      const line = source.slice(index, lineEnd < 0 ? source.length : lineEnd);
      const openFence = matchOpeningFence(line);
      if (openFence) {
        let cursor = lineEnd < 0 ? source.length : lineEnd + 1;
        while (cursor < source.length) {
          const nextEnd = source.indexOf('\n', cursor);
          const nextLine = source.slice(cursor, nextEnd < 0 ? source.length : nextEnd);
          if (isClosingFence(nextLine, openFence.char, openFence.length)) {
            cursor = nextEnd < 0 ? source.length : nextEnd + 1;
            break;
          }
          if (nextEnd < 0) {
            cursor = source.length;
            break;
          }
          cursor = nextEnd + 1;
        }
        index = cursor - 1;
        continue;
      }
    }
    if (source[index] === '\\') { index++; continue; }
    if (source[index] === '`') {
      let runEnd = index + 1;
      while (runEnd < source.length && source[runEnd] === '`') runEnd++;
      const runLen = runEnd - index;
      let scan = runEnd;
      let foundEnd = -1;
      while (scan < source.length) {
        if (source[scan] === '`') {
          let closeEnd = scan + 1;
          while (closeEnd < source.length && source[closeEnd] === '`') closeEnd++;
          if (closeEnd - scan === runLen) {
            foundEnd = closeEnd;
            break;
          }
          scan = closeEnd;
        } else {
          scan++;
        }
      }
      index = (foundEnd >= 0 ? foundEnd : runEnd) - 1;
      continue;
    }
    const remaining = source.slice(index);
    const closing = remaining.match(closingPattern);
    if (closing && (!lineOnly || source[index - 1] === '\n') && --depth === 0) return { content: source.slice(openingLength, index), raw: source.slice(0, index + closing[0].length) };
    const opening = openingPattern && remaining.match(openingPattern);
    if (opening) { depth++; index += opening[0].length - 1; }
  }
  return null;
}

export function normalizeColor(value) {
  const color = String(value || '').trim().toLowerCase();
  if (/^#[\da-f]{6}$/.test(color)) return color;
  if (/^#[\da-f]{3}$/.test(color)) return '#' + [...color.slice(1)].map(character => character.repeat(2)).join('');
  throw new Error('Use a hexadecimal colour such as #e6a050.');
}

export function isHttpUrl(value) {
  return /^https?:\/\/[^\s<>[\]]+$/i.test(String(value || '').trim());
}

export function isImageUrl(value) {
  const trimmed = String(value || '').trim();
  if (!isHttpUrl(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    const path = url.pathname.toLowerCase();
    if (/\.(?:png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i.test(path)) return true;
    const format = url.searchParams.get('format') || url.searchParams.get('fm') || '';
    if (/^(?:png|jpe?g|gif|webp|avif|bmp)$/i.test(format)) return true;
    return isCdnImageUrl(url);
  } catch {
    return false;
  }
}

const Highlight = Mark.create({
  name: 'highlight', priority: 1090,
  parseHTML: () => [{ tag: 'mark' }],
  renderHTML: () => ['mark', 0],
  parseMarkdown: (token, helpers) => helpers.applyMark('highlight', helpers.parseInline(token.tokens)),
  renderMarkdown: (node, helpers) => `==${helpers.renderChildren(node)}==`,
  markdownTokenizer: {
    name: 'highlight', level: 'inline', start: source => source.search(/(?<!=)==(?![=\s])/),
    tokenize(source, tokens, lexer) {
      if (!/^==(?![=\s])/.test(source)) return;
      const match = closingDelimiter(source, 2, /^==(?!=)/);
      if (!match || !match.content || /\s$|\n\n/.test(match.content)) return;
      return { type: 'highlight', ...match, tokens: lexer.inlineTokens(match.content) };
    },
  },
  addInputRules() { return [markInputRule({ find: /(?:^|[^=])(==([^\s=](?:[^=]*[^\s=])?)==)$/, type: this.type })]; },
});

const InlineSpoiler = Mark.create({
  name: 'spoiler', priority: 1100,
  parseHTML: () => [{ tag: 'span[data-spoiler]' }],
  renderHTML: () => ['span', { 'data-spoiler': 'true' }, 0],
  parseMarkdown: (token, helpers) => helpers.applyMark('spoiler', helpers.parseInline(token.tokens)),
  renderMarkdown: (node, helpers) => `||${helpers.renderChildren(node)}||`,
  markdownTokenizer: {
    name: 'spoiler', level: 'inline', start: source => source.indexOf('||'),
    tokenize(source, tokens, lexer) {
      if (!source.startsWith('||') || source.startsWith('||\n')) return;
      const match = closingDelimiter(source, 2, /^\|\|/);
      if (!match || match.content.includes('\n\n')) return;
      return { type: 'spoiler', ...match, tokens: lexer.inlineTokens(match.content) };
    },
  },
  addInputRules() { return [markInputRule({ find: /(?:^|\s)(\|\|([^|]+)\|\|)$/, type: this.type })]; },
});

const SpoilerBlock = Node.create({
  name: 'spoilerBlock', group: 'block', content: 'block+', defining: true,
  parseHTML: () => [{ tag: 'div[data-spoiler-block]' }],
  renderHTML: () => ['div', { 'data-spoiler-block': 'true' }, 0],
  parseMarkdown: (token, helpers) => helpers.createNode('spoilerBlock', {}, helpers.parseChildren(token.tokens)),
  renderMarkdown: (node, helpers) => `||\n\n${helpers.renderChildren(node, '\n\n')}\n\n||`,
  markdownTokenizer: {
    name: 'spoilerBlock', level: 'block', start: source => (source.includes('||') ? source.search(/^\|\|[ \t]*$/m) : -1),
    tokenize(source, tokens, lexer) {
      const opening = source.match(/^\|\|[ \t]*\n/);
      if (!opening) return;
      const match = closingDelimiter(source, opening[0].length, /^\|\|[ \t]*(?:\n|$)/, null, true);
      if (!match) return;
      return { type: 'spoilerBlock', ...match, tokens: lexer.blockTokens(match.content.trim()) };
    },
  },
});

const ALIGNMENT_BLOCK_TYPES = new Set(['centerBlock', 'rightBlock']);

function alignmentAncestorDepth($from, $to, nodeType) {
  const maxDepth = Math.min($from.depth, $to.depth);
  for (let depth = maxDepth; depth > 0; depth--) {
    if ($from.before(depth) === $to.before(depth) && $from.node(depth).type === nodeType) return depth;
  }
  return -1;
}

function wrapRangePerBlock(tr, range, type, apply = true) {
  if (range.endIndex - range.startIndex < 2) {
    const wrapping = findWrapping(range, type);
    if (!wrapping) return false;
    if (apply) tr.wrap(range, wrapping);
    return true;
  }
  const childRanges = [];
  let position = range.start;
  for (let index = range.startIndex; index < range.endIndex; index++) {
    const child = range.parent.child(index);
    const childRange = new NodeRange(tr.doc.resolve(position), tr.doc.resolve(position + child.nodeSize), range.depth);
    const wrapping = findWrapping(childRange, type);
    if (!wrapping) return false;
    childRanges.push({ childRange, wrapping });
    position += child.nodeSize;
  }
  if (apply) {
    for (const { childRange, wrapping } of childRanges.reverse()) tr.wrap(childRange, wrapping);
  }
  return true;
}

// Aligning several blocks gives each block its own wrapper, and switching between Center and Right swaps or re-wraps without nesting.
function toggleAlignmentCommand(typeName, otherTypeName) {
  return ({ state, tr, dispatch, commands }) => {
    const type = state.schema.nodes[typeName];
    const otherType = state.schema.nodes[otherTypeName];
    if (!type) return false;
    if (isNodeActive(state, type)) return commands.lift(type);
    if (otherType && isNodeActive(state, otherType)) {
      const { $from, $to } = state.selection;
      const depth = alignmentAncestorDepth($from, $to, otherType);
      if (depth > 0) {
        const otherNode = $from.node(depth);
        if (otherNode.childCount === 1 || ($from.index(depth) === 0 && $to.indexAfter(depth) === otherNode.childCount)) {
          if (dispatch) tr.setNodeMarkup($from.before(depth), type);
          return true;
        }
        const liftRange = $from.blockRange($to, node => node === otherNode);
        const target = liftRange ? liftTarget(liftRange) : null;
        if (liftRange && target !== null) {
          if (!dispatch) return true;
          tr.lift(liftRange, target);
          const $liftedFrom = tr.selection.$from;
          const $liftedTo = tr.selection.$to;
          const nextRange = new NodeRange(
            tr.doc.resolve($liftedFrom.before(target + 1)),
            tr.doc.resolve($liftedTo.after(target + 1)),
            target,
          );
          return wrapRangePerBlock(tr, nextRange, type, true);
        }
      }
    }
    const range = state.selection.$from.blockRange(state.selection.$to);
    return range ? wrapRangePerBlock(tr, range, type, Boolean(dispatch)) : false;
  };
}

function createAlignmentBlock(name, align, commandName, otherName) {
  const openingPattern = new RegExp(`^<div\\s+style=(['"])\\s*text-align:\\s*${align}\\s*;?\\s*\\1\\s*>`, 'i');
  return Node.create({
    name, group: 'block', content: 'block+', defining: true,
    parseHTML: () => [{ tag: 'div', getAttrs: element => (element.style.textAlign === align ? {} : false) }],
    renderHTML: () => ['div', { style: `text-align: ${align}` }, 0],
    parseMarkdown: (token, helpers) => helpers.createNode(name, {}, helpers.parseChildren(token.tokens)),
    renderMarkdown: (node, helpers) => `<div style="text-align: ${align}">\n\n${helpers.renderChildren(node, '\n\n')}\n\n</div>`,
    addCommands() {
      return { [commandName]: () => toggleAlignmentCommand(name, otherName) };
    },
    markdownTokenizer: {
      name, level: 'block', start: source => indexOfTag(source, '<div'),
      tokenize(source, tokens, lexer) {
        const opening = source.match(openingPattern);
        if (!opening) return;
        const match = closingDelimiter(source, opening[0].length, /^<\/div\s*>/i, /^<div\b[^>]*>/i);
        if (!match) return;
        return { type: name, ...match, tokens: lexer.blockTokens(match.content.trim()) };
      },
    },
  });
}

const CenterBlock = createAlignmentBlock('centerBlock', 'center', 'toggleCenter', 'rightBlock');
const RightBlock = createAlignmentBlock('rightBlock', 'right', 'toggleRight', 'centerBlock');

const TextColor = Mark.create({
  name: 'textColor',
  addAttributes: () => ({ color: { default: '#e6a050' } }),
  parseHTML: () => [{ tag: 'span[style]', getAttrs: element => {
    const raw = element.getAttribute('style')?.match(/(?:^|;)\s*color\s*:\s*([^;]+)/i)?.[1];
    const color = parseCssColor(raw);
    return color ? { color } : false;
  } }],
  renderHTML: ({ mark }) => ['span', { style: `color: ${normalizeColor(mark.attrs.color)}` }, 0],
  parseMarkdown: (token, helpers) => helpers.applyMark('textColor', helpers.parseInline(token.tokens), { color: token.color }),
  renderMarkdown: (node, helpers) => `<span style="color: ${normalizeColor(node.attrs.color)}">${helpers.renderChildren(node)}</span>`,
  markdownTokenizer: {
    name: 'textColor', level: 'inline', start: source => indexOfTag(source, '<span'),
    tokenize(source, tokens, lexer) {
      const opening = source.match(/^<span\s+style=(['"])\s*color:\s*(#[\da-f]{3}(?:[\da-f]{3})?)\s*;?\s*\1\s*>/i);
      if (!opening) return;
      const match = closingDelimiter(source, opening[0].length, /^<\/span\s*>/i, /^<span\b[^>]*>/i);
      if (!match || match.content.includes('\n\n')) return;
      return { type: 'textColor', ...match, color: normalizeColor(opening[2]), tokens: lexer.inlineTokens(match.content) };
    },
  },
});

// A Nexus font (src/fonts.js), stored as <span style="font-family: Georgia">…</span>. Any other
// font fails the tokenizer and stays literal inline HTML.
const FontFamily = Mark.create({
  name: 'fontFamily',
  addAttributes: () => ({ font: { default: 'Georgia' } }),
  parseHTML: () => [{ tag: 'span[style]', getAttrs: element => {
    const font = normalizeFontStack(element.getAttribute('style')?.match(/(?:^|;)\s*font-family\s*:\s*([^;]+)/i)?.[1]);
    return font ? { font } : false;
  } }],
  renderHTML: ({ mark }) => ['span', { style: `font-family: ${normalizeFontName(mark.attrs.font) || 'inherit'}` }, 0],
  parseMarkdown: (token, helpers) => helpers.applyMark('fontFamily', helpers.parseInline(token.tokens), { font: token.font }),
  renderMarkdown: (node, helpers) => `${fontSpanOpening(normalizeFontName(node.attrs.font) || 'Georgia')}${helpers.renderChildren(node)}</span>`,
  markdownTokenizer: {
    name: 'fontFamily', level: 'inline', start: source => indexOfTag(source, '<span'),
    tokenize(source, tokens, lexer) {
      const opening = source.match(FONT_SPAN_OPENING);
      const font = normalizeFontName(opening?.[2]);
      if (!font) return;
      const match = closingDelimiter(source, opening[0].length, /^<\/span\s*>/i, /^<span\b[^>]*>/i);
      if (!match || match.content.includes('\n\n')) return;
      return { type: 'fontFamily', ...match, font, tokens: lexer.inlineTokens(match.content) };
    },
  },
});

// An inline HTML tag that is not one of the editor's wrappers, such as `<name>` in "Started <name>"
// or `<kbd>`: kept as literal text in a chip, never executed, and written back byte for byte.
// EditorMarkdownManager.parseInlineTokens routes Marked's inline `html` tokens here; block HTML
// still fails validateTokens. `code: true` keeps its text unescaped and free of input rules, and
// the low priority keeps it innermost among marks, like inline code.
const RawInlineHtml = Mark.create({
  name: 'rawInlineHtml',
  code: true,
  inclusive: false,
  priority: 50,
  // An inline `<!-- comment -->` is shown muted and left out of BBCode exports.
  addAttributes: () => ({
    comment: {
      default: false,
      parseHTML: element => element.classList.contains('is-comment'),
      renderHTML: attributes => (attributes.comment ? { class: 'is-comment' } : {}),
    },
  }),
  parseHTML: () => [{ tag: 'span.raw-inline-html' }],
  renderHTML: ({ HTMLAttributes }) => ['span', mergeAttributes({ class: 'raw-inline-html', spellcheck: 'false' }, HTMLAttributes), 0],
  parseMarkdown: (token, helpers) => helpers.applyMark('rawInlineHtml', [{ type: 'text', text: token.raw }], token.raw.startsWith('<!--') ? { comment: true } : undefined),
  renderMarkdown: (node, helpers) => helpers.renderChildren(node),
});

// Wiki-style backlinks (`[[Page]]` and `[[Page|Alias]]`): preserved verbatim as Obsidian/wiki links
// in Markdown while rendering as styled display labels in Visual and Hybrid.
const WikiLink = Mark.create({
  name: 'wikiLink',
  code: true,
  excludes: '',
  inclusive: false,
  priority: 55,
  addAttributes: () => ({
    target: { default: '' },
    hasAlias: { default: false },
  }),
  parseHTML: () => [{
    tag: 'span[data-wiki-target]',
    getAttrs: element => ({
      target: element.getAttribute('data-wiki-target') || '',
      hasAlias: element.getAttribute('data-wiki-has-alias') === 'true',
    }),
  }],
  renderHTML: ({ mark }) => ['span', {
    class: 'wiki-link',
    'data-wiki-target': mark.attrs.target,
    'data-local-link': wikiLinkKind(mark.attrs.target),
    ...(mark.attrs.hasAlias ? { 'data-wiki-has-alias': 'true' } : {}),
    spellcheck: 'false',
    title: mark.attrs.target,
  }, 0],
  parseMarkdown: (token, helpers) => helpers.applyMark(
    'wikiLink',
    [{ type: 'text', text: token.alias ?? token.target }],
    { target: token.target, hasAlias: token.alias !== null },
  ),
  renderMarkdown: node => {
    const label = (node.content || []).map(child => child.text || '').join('');
    return node.attrs.hasAlias ? `[[${node.attrs.target}|${label}]]` : `[[${label}]]`;
  },
  markdownTokenizer: {
    name: 'wikiLink',
    level: 'inline',
    start: source => source.indexOf('[['),
    tokenize(source) {
      const match = source.match(/^\[\[([^[\]\r\n|]+?)(?:\|([^[\]\r\n]+?))?\]\]/);
      if (!match || !match[1].trim()) return;
      return { type: 'wikiLink', raw: match[0], target: match[1], alias: match[2] ?? null };
    },
  },
  addInputRules() {
    return [
      new InputRule({
        find: /\[\[([^[\]\r\n|]+?)(?:\|([^[\]\r\n]+?))?\]\]$/,
        handler: ({ state, range, match }) => {
          const target = match[1];
          if (!target.trim()) return null;
          const $from = state.doc.resolve(range.from);
          if ($from.parent.type.spec.code) return null;
          const codeMark = state.schema.marks.code;
          if (codeMark && (codeMark.isInSet($from.marks()) || state.doc.rangeHasMark(range.from, range.to, codeMark))) return null;
          const hasAlias = match[2] !== undefined;
          const label = hasAlias ? match[2] : target;
          const existingMarks = $from.marks().filter(mark => mark.type !== this.type && mark.type.name !== 'rawInlineHtml');
          const textNode = state.schema.text(label, [...existingMarks, this.type.create({ target, hasAlias })]);
          state.tr.replaceWith(range.from, range.to, textNode);
          state.tr.setStoredMarks(existingMarks);
        },
      }),
    ];
  },
});

export const blockHighlightPluginKey = new PluginKey('blockHighlight');
export const activePlaceholderPluginKey = new PluginKey('activePlaceholder');
export const codeHighlightPluginKey = new PluginKey('codeHighlight');

function addCodeHighlightDecorationsForNode(node, pos, highlighter, decorations) {
  const lang = String(node.attrs?.language || '').trim();
  const text = node.textContent || '';
  if (!lang || !text || text.length > 50_000) return false;
  if (!highlighter) return true;
  for (const tok of highlighter.tokenizeCode(text, lang)) {
    const from = pos + 1 + tok.from;
    const to = pos + 1 + tok.to;
    if (to > from && to <= pos + 1 + text.length) {
      decorations.push(Decoration.inline(from, to, { class: `tok-${tok.type}` }));
    }
  }
  return false;
}

function buildCodeHighlightDecorations(doc) {
  const highlighter = getCodeHighlighter();
  const decorations = [];
  let needsLoad = false;
  doc.descendants((node, pos) => {
    if (node.type.name !== 'codeBlock') return true;
    if (addCodeHighlightDecorationsForNode(node, pos, highlighter, decorations)) {
      needsLoad = true;
    }
    return false;
  });
  return {
    set: decorations.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty,
    needsLoad,
  };
}

function updateCodeHighlightDecorations(transaction, previous, newDoc) {
  const highlighter = getCodeHighlighter();
  if (!highlighter || !previous?.set) return buildCodeHighlightDecorations(newDoc);
  let set = previous.set.map(transaction.mapping, newDoc);
  const changedSpans = [];
  for (const map of transaction.mapping.maps) {
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const mappedFrom = transaction.mapping.maps[transaction.mapping.maps.length - 1] === map
        ? newStart
        : transaction.mapping.slice(transaction.mapping.maps.indexOf(map) + 1).map(newStart, -1);
      const mappedTo = transaction.mapping.maps[transaction.mapping.maps.length - 1] === map
        ? newEnd
        : transaction.mapping.slice(transaction.mapping.maps.indexOf(map) + 1).map(newEnd, 1);
      changedSpans.push([Math.min(mappedFrom, mappedTo), Math.max(mappedFrom, mappedTo)]);
    });
  }
  if (!changedSpans.length) return { set, needsLoad: false };

  const refreshedCodePositions = new Set();
  const added = [];
  for (const [spanFrom, spanTo] of changedSpans) {
    const clampedFrom = Math.max(0, Math.min(spanFrom, newDoc.content.size));
    const clampedTo = Math.max(clampedFrom, Math.min(spanTo, newDoc.content.size));
    newDoc.nodesBetween(clampedFrom, clampedTo, (node, pos) => {
      if (node.type.name !== 'codeBlock') return true;
      if (refreshedCodePositions.has(pos)) return false;
      refreshedCodePositions.add(pos);
      const blockFrom = pos;
      const blockTo = pos + node.nodeSize;
      const stale = set.find(blockFrom, blockTo);
      if (stale.length) set = set.remove(stale);
      addCodeHighlightDecorationsForNode(node, pos, highlighter, added);
      return false;
    });
  }
  if (added.length) set = set.add(newDoc, added);
  return { set, needsLoad: false };
}

const CodeHighlight = Extension.create({
  name: 'codeHighlight',
  addProseMirrorPlugins() {
    let activeView = null;
    const triggerLoadIfNeeded = needsLoad => {
      if (!needsLoad || getCodeHighlighter() || !activeView || activeView.isDestroyed) return;
      void loadCodeHighlighter(() => {
        if (activeView && !activeView.isDestroyed) {
          activeView.dispatch(activeView.state.tr.setMeta(codeHighlightPluginKey, true));
        }
      });
    };
    return [
      new Plugin({
        key: codeHighlightPluginKey,
        view(editorView) {
          activeView = editorView;
          const current = codeHighlightPluginKey.getState(editorView.state);
          triggerLoadIfNeeded(current?.needsLoad);
          return {
            update(view) {
              activeView = view;
              const state = codeHighlightPluginKey.getState(view.state);
              triggerLoadIfNeeded(state?.needsLoad);
            },
            destroy() { activeView = null; },
          };
        },
        state: {
          init: (_config, state) => buildCodeHighlightDecorations(state.doc),
          apply(transaction, previous, _oldState, newState) {
            if (!transaction.docChanged && !transaction.getMeta(codeHighlightPluginKey)) return previous;
            if (transaction.docChanged && !transaction.getMeta(codeHighlightPluginKey) && !previous?.needsLoad) {
              return updateCodeHighlightDecorations(transaction, previous, newState.doc);
            }
            return buildCodeHighlightDecorations(newState.doc);
          },
        },
        props: {
          decorations(state) {
            return codeHighlightPluginKey.getState(state)?.set || DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

function normalizeHighlightRanges(value) {
  if (!value) return [];
  const list = Array.isArray(value) ? value : [value];
  return list
    .filter(item => item && Number.isInteger(item.from) && Number.isInteger(item.to) && item.to > item.from)
    .map(item => ({ from: item.from, to: item.to, className: item.className || 'block-menu-target' }));
}

const BlockHighlight = Extension.create({
  name: 'blockHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockHighlightPluginKey,
        state: {
          init: () => [],
          apply(transaction, previous) {
            const meta = transaction.getMeta(blockHighlightPluginKey);
            if (meta !== undefined) return normalizeHighlightRanges(meta);
            if (previous.length && transaction.docChanged) {
              return previous
                .map(item => ({
                  from: transaction.mapping.map(item.from),
                  to: transaction.mapping.map(item.to),
                  className: item.className,
                }))
                .filter(item => item.from < item.to);
            }
            return previous;
          },
        },
        props: {
          decorations(state) {
            const targets = blockHighlightPluginKey.getState(state);
            if (!targets?.length) return DecorationSet.empty;
            const decorations = [];
            for (const target of targets) {
              if (target.from < 0 || target.to > state.doc.content.size) continue;
              const node = state.doc.nodeAt(target.from);
              if (node && target.from + node.nodeSize === target.to) {
                decorations.push(Decoration.node(target.from, target.to, { class: target.className }));
              }
            }
            return decorations.length ? DecorationSet.create(state.doc, decorations) : DecorationSet.empty;
          },
        },
      }),
    ];
  },
});

const ActivePlaceholder = Extension.create({
  name: 'activePlaceholder',
  addProseMirrorPlugins() {
    const editor = this.editor;
    return [
      new Plugin({
        key: activePlaceholderPluginKey,
        state: {
          init: () => false,
          apply(transaction, previous) {
            const meta = transaction.getMeta(activePlaceholderPluginKey);
            return meta !== undefined ? Boolean(meta) : previous;
          },
        },
        props: {
          handleDOMEvents: {
            focus(view) {
              view.dispatch(view.state.tr.setMeta(activePlaceholderPluginKey, true));
              return false;
            },
            blur(view) {
              view.dispatch(view.state.tr.setMeta(activePlaceholderPluginKey, false));
              return false;
            },
          },
          decorations(state) {
            if (!editor.isEditable) return DecorationSet.empty;
            const focused = activePlaceholderPluginKey.getState(state) || (!editor.isDestroyed && editor.view?.hasFocus?.());
            if (!focused) return DecorationSet.empty;
            const { selection } = state;
            const parent = selection.$from.parent;
            if (!selection.empty || parent.type.name !== 'paragraph' || parent.content.size !== 0) return DecorationSet.empty;
            const from = selection.$from.before();
            return DecorationSet.create(state.doc, [
              Decoration.node(from, from + parent.nodeSize, {
                class: 'is-empty-placeholder',
                'data-placeholder': "Type '/' for commands…",
              }),
            ]);
          },
        },
      }),
    ];
  },
});

const SmartUrlPaste = Extension.create({
  name: 'smartUrlPaste',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handlePaste(view, event) {
            if (!view.editable) return false;
            const { selection } = view.state;
            if (isSelectionInCode(view.state)) return false;
            const text = event.clipboardData?.getData('text/plain')?.trim();
            if (selection.empty) {
              if (!isImageUrl(text)) return false;
              const imageNode = view.state.schema.nodes.image?.create({ src: text, alt: '' });
              if (!imageNode) return false;
              view.dispatch(view.state.tr.replaceSelectionWith(imageNode).scrollIntoView());
              return true;
            }
            const linkMark = view.state.schema.marks.link;
            if (!isHttpUrl(text) || !linkMark) return false;
            view.dispatch(view.state.tr.addMark(selection.from, selection.to, linkMark.create({ href: text })));
            return true;
          },
        },
      }),
    ];
  },
});

function hasRichHtmlMarkup(html) {
  if (!html) return false;
  if (/data-pm-slice=/i.test(html)) return true;
  return /<\/?(?:h[1-6]|ul|ol|li|table|thead|tbody|tr|th|td|blockquote|strong|b|em|i|u|s|del|img|hr)\b|<a\b[^>]*\bhref=/i.test(html);
}

const WINDOWS_PATH_SPAN_PATTERN = /(?:[A-Za-z]:\\|\\\\[^\\]+\\)[^\s"'`<>|]*/g;

function isWindowsPathText(text) {
  return !text.includes('\n') && /^(?:[A-Za-z]:\\|\\\\[^\\]+\\)/.test(text);
}

function hasExplicitMarkdown(docJson, rawText) {
  let hasNonLinkFormatting = false;
  let hasLinkMark = false;
  const walk = node => {
    if (!node) return;
    if (node.type !== 'doc' && node.type !== 'paragraph' && node.type !== 'text') {
      hasNonLinkFormatting = true;
    }
    if (node.marks?.length) {
      for (const mark of node.marks) {
        if (mark.type === 'link') hasLinkMark = true;
        else hasNonLinkFormatting = true;
      }
    }
    node.content?.forEach(walk);
  };
  walk(docJson);
  if (hasNonLinkFormatting) return true;
  if (hasLinkMark && /\[[^\]]*\]\([^)]+\)|<(?:https?:\/\/|mailto:)/i.test(rawText)) return true;
  const maskedRaw = rawText.replace(WINDOWS_PATH_SPAN_PATTERN, match => match.replaceAll('\\', '/'));
  if (/\\[\\`*_{}[\]()#+\-.!|>~=]/.test(maskedRaw)) {
    const normalizedRaw = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    const plainText = (docJson.content || []).map(node => (node.content || []).map(child => child.text || '').join('')).join('\n\n');
    if (plainText !== normalizedRaw) return true;
  }
  return false;
}

function containsNodeType(node, type) {
  return node?.type === type || (node?.content || []).some(child => containsNodeType(child, type));
}

export function parsePastedMarkdown(rawText, html = '') {
  const trimmed = String(rawText || '').trim();
  if (!trimmed || hasRichHtmlMarkup(html) || isHttpUrl(trimmed) || isWindowsPathText(trimmed)) return null;
  try {
    const parsed = parseMarkdown(rawText);
    // Pasted HTML source stays literal text rather than becoming a rendered HTML block.
    if (containsNodeType(parsed, 'htmlBlock') || containsNodeType(parsed, 'rawBlock')) return null;
    return hasExplicitMarkdown(parsed, rawText) ? parsed : null;
  } catch {
    return null;
  }
}

function extractPlainTextFromJson(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text || '';
  if (node.type === 'hardBreak') return '\n';
  if (node.type === 'image') return node.attrs?.alt || '';
  if (isMathNode(node) || isRawInline(node)) return node.attrs?.raw || '';
  if (node.type === 'footnoteDefinition') return footnoteBlocks(node).map(extractPlainTextFromJson).join('\n');
  if (node.type === 'horizontalRule') return '---';
  if (node.type === 'tableRow') {
    return (node.content || []).map(cell => extractPlainTextFromJson(cell).replace(/\n+/g, ' ')).filter(Boolean).join('\t');
  }
  const childTexts = (node.content || []).map(extractPlainTextFromJson);
  if (node.type === 'paragraph' || node.type === 'heading' || node.type === 'codeBlock') {
    return childTexts.join('');
  }
  const body = childTexts.filter(text => text.length > 0).join('\n');
  if (node.type === 'callout') {
    const rawTitle = String(node.attrs?.title || '');
    const title = rawTitle ? (extractPlainTextFromJson(parseMarkdown(rawTitle)) || rawTitle) : calloutTitle(node.attrs || {});
    return title ? (body ? `${title}\n${body}` : title) : body;
  }
  return body;
}

/**
 * Strips Markdown block and inline formatting to plain text when clipboard text
 * contains explicit Markdown syntax; leaves plain strings, paths, and bare URLs intact.
 */
export function stripMarkdownFormatting(rawText) {
  const normalized = String(rawText ?? '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  const trimmed = normalized.trim();
  if (!trimmed || isHttpUrl(trimmed) || isWindowsPathText(trimmed)) {
    return normalized;
  }
  try {
    const parsed = parseMarkdown(normalized);
    if (containsNodeType(parsed, 'rawBlock') || !hasExplicitMarkdown(parsed, normalized)) return normalized;
    const stripped = extractPlainTextFromJson(parsed);
    return stripped || normalized;
  } catch {
    return normalized;
  }
}

function isSelectionInCode(state) {
  const { selection, schema } = state;
  const { $from, $to } = selection;
  if ($from.parent.type.name === 'codeBlock' || $to.parent.type.name === 'codeBlock') return true;
  let inCodeBlock = false;
  state.doc.nodesBetween(selection.from, selection.to, node => {
    if (node.type.name === 'codeBlock') inCodeBlock = true;
  });
  if (inCodeBlock) return true;
  const codeMark = schema.marks.code;
  if (!codeMark) return false;
  if (selection.empty) {
    const marks = state.storedMarks || $from.marks();
    return Boolean(codeMark.isInSet(marks));
  }
  return Boolean(codeMark.isInSet($from.marks()) || codeMark.isInSet($to.marks()));
}

// Several lines of code copied from VS Code become one code block in their language.
function pasteCodeBlock(view, event) {
  const language = vscodeCodeLanguage(event.clipboardData);
  const text = (event.clipboardData?.getData('text/plain') || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!language || !text.includes('\n')) return false;
  const { schema, tr } = view.state;
  view.dispatch(tr.replaceSelectionWith(schema.nodes.codeBlock.create({ language }, schema.text(text))).setMeta(PASTED_CONTENT_META, true).scrollIntoView());
  return true;
}

// The Markdown for rich text on the clipboard, for Hybrid's active block; null when its plain text is the better paste.
export function richClipboardMarkdown(html, text) {
  const plain = String(text || '').trim();
  if (!hasRichHtmlMarkup(html) || /data-pm-slice=/i.test(html) || isHttpUrl(plain)) return null;
  const app = detectPasteSource(html);
  if (app === 'vscode' || (!app && parsePastedMarkdown(text))) return null;
  try {
    const { body } = new DOMParser().parseFromString(cleanPastedHtml(html), 'text/html');
    return serializeMarkdown(ProseMirrorDOMParser.fromSchema(documentSchema).parse(body).toJSON()).trim() || null;
  } catch {
    return null;
  }
}

const MarkdownPaste = Extension.create({
  name: 'markdownPaste',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          transformPastedHTML: html => cleanPastedHtml(html),
          handlePaste(view, event) {
            if (!view.editable || isSelectionInCode(view.state)) return false;
            if (pasteCodeBlock(view, event)) return true;
            const text = event.clipboardData?.getData('text/plain') || '';
            const html = event.clipboardData?.getData('text/html') || '';
            const parsed = parsePastedMarkdown(text, html);
            if (!parsed) return false;
            const parsedDoc = view.state.schema.nodeFromJSON(parsed);
            if (!parsedDoc.childCount) return false;
            const { $from, $to } = view.state.selection;
            const singleParagraph = parsedDoc.childCount === 1 && parsedDoc.firstChild.type.name === 'paragraph';
            const openStart = singleParagraph
              || (parsedDoc.firstChild.type.name === 'paragraph' && $from.parent.content.size > 0 && $from.parentOffset > 0)
              ? 1 : 0;
            const openEnd = singleParagraph
              || (parsedDoc.lastChild.type.name === 'paragraph' && $to.parent.content.size > 0 && $to.parentOffset < $to.parent.content.size)
              ? 1 : 0;
            const slice = new Slice(parsedDoc.content, openStart, openEnd);
            view.dispatch(view.state.tr.replaceSelection(slice).setMeta(PASTED_CONTENT_META, true).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});

const ListIndentShortcuts = Extension.create({
  name: 'listIndentShortcuts',
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        if (this.editor.isActive('table')) return false;
        return this.editor.chain().sinkListItem('taskItem').run() || this.editor.chain().sinkListItem('listItem').run() || indentAcrossListBoundary(this.editor);
      },
      'Shift-Tab': () => {
        if (this.editor.isActive('table')) return false;
        return this.editor.chain().liftListItem('taskItem').run() || this.editor.chain().liftListItem('listItem').run();
      },
    };
  },
});

export function liftListItemInTr(state, tr) {
  const schema = state.schema;
  for (const name of ['taskItem', 'listItem']) {
    const itemType = schema.nodes[name];
    if (!itemType) continue;
    const freshState = EditorState.create({ schema, doc: tr.doc, selection: tr.selection });
    let resultTr = null;
    if (liftListItem(itemType)(freshState, nextTr => { resultTr = nextTr; }) && resultTr) {
      for (const step of resultTr.steps) tr.step(step);
      return true;
    }
  }
  return false;
}

function ensureCanReplaceWithHeading(state, tr, headingType) {
  for (let step = 0; step < 20; step++) {
    const { $from } = tr.selection;
    if ($from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), headingType)) return true;
    if (!liftListItemInTr(state, tr)) return false;
  }
  return false;
}

// ==> Section 2 - Shared Document Model <==
function leadingSeparatorNewlines(token) {
  const leading = (token?.raw || '').match(/^(?:[ \t]*\r?\n)+/)?.[0] || '';
  return (leading.match(/\n/g) || []).length;
}

function trailingSeparatorNewlines(token) {
  const trailing = (token?.raw || '').match(/(?:\r?\n[ \t]*)+$/)?.[0] || '';
  return (trailing.match(/\n/g) || []).length;
}

function trailingCenterHeadingToken(token) {
  let current = token;
  while (current && ALIGNMENT_BLOCK_TYPES.has(current.type)) {
    const tokens = (current.tokens || []).filter(child => child && child.type !== 'space');
    current = tokens.at(-1);
  }
  return current?.type === 'heading' ? current : null;
}

function endsWithHeadingNode(node) {
  let current = node;
  while (current && ALIGNMENT_BLOCK_TYPES.has(current.type)) {
    current = current.content?.at(-1);
  }
  return current?.type === 'heading';
}

function endsWithTightHeading(node) {
  let current = node;
  while (current && ALIGNMENT_BLOCK_TYPES.has(current.type)) {
    current = current.content?.at(-1);
  }
  return current?.type === 'heading' && Boolean(current?.attrs?.tightAfter);
}

function markTightHeadings(tokens) {
  if (!Array.isArray(tokens)) return;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (!token) continue;
    if (Array.isArray(token.tokens)) markTightHeadings(token.tokens);
    if (Array.isArray(token.items)) markTightHeadings(token.items);
    if (Array.isArray(token.nestedTokens)) markTightHeadings(token.nestedTokens);
    const next = tokens[index + 1];
    const gapNewlines = next && next.type !== 'space'
      ? trailingSeparatorNewlines(token) + leadingSeparatorNewlines(next)
      : 0;
    const isTightNext = Boolean(next && next.type !== 'space' && gapNewlines < 2);
    if ((token.type === 'html' && token.block) || token.type === 'def' || token.type === 'rawBlock' || token.type === 'mathBlock' || token.type === 'footnoteDefinition') {
      const previous = tokens[index - 1];
      const gapBefore = previous && previous.type !== 'space'
        ? trailingSeparatorNewlines(previous) + leadingSeparatorNewlines(token)
        : 2;
      token.tightBefore = gapBefore < 2;
      token.tightAfter = isTightNext;
    } else if (token.type === 'heading') {
      token.tightAfter = Boolean(token.tightAfter || isTightNext);
    } else if (ALIGNMENT_BLOCK_TYPES.has(token.type) && isTightNext) {
      const innerHeading = trailingCenterHeadingToken(token);
      if (innerHeading) innerHeading.tightAfter = true;
    }
  }
}

function liftToReplaceableParent(state, tr, targetType) {
  for (let step = 0; step < 20; step++) {
    const { $from } = tr.selection;
    if ($from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), targetType)) return true;
    if (!liftListItemInTr(state, tr)) return false;
  }
  return false;
}

const EditorStarterKit = StarterKit.extend({
  addExtensions() {
    return this.parent().map(extension => {
      // Tiptap's Code mark excludes every other mark ('_'), so Markdown such as **`x`** or a link
      // around `code` produced text with bold+code that the schema rejected (Visual fell back to Source).
      // Inline code may carry the other inline marks, as CommonMark allows.
      // A lower priority sorts code last among a text node's marks, so it serializes innermost
      // (*`x`* stays *`x`*, not `*x*`, and code text is never wrapped in other syntax).
      if (extension.name === 'code') {
        return extension.extend({
          excludes: '',
          priority: 50,
          renderHTML({ HTMLAttributes }) {
            return ['code', mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { spellcheck: 'false' }), 0];
          },
        });
      }
      if (extension.name === 'link') {
        return extension.extend({
          addAttributes() { return { ...this.parent?.(), reference: { default: null, rendered: false } }; },
          parseMarkdown: (token, helpers) => helpers.applyMark('link', helpers.parseInline(token.tokens || []), { href: token.href, title: token.title || null, reference: referenceOf(token) }),
          renderMarkdown(node, helpers) {
            const { href, reference } = node.attrs || {};
            return reference && reference.href === href ? `[${helpers.renderChildren(node)}${reference.ending}` : this.parent?.(node, helpers);
          },
          renderHTML({ HTMLAttributes }) {
            const spec = this.parent?.({ HTMLAttributes });
            if (!Array.isArray(spec)) return spec;
            const kind = localLinkKind(HTMLAttributes?.href);
            const anchorAttr = isInternalAnchorHref(HTMLAttributes?.href) ? { 'data-anchor-link': 'true' } : {};
            return [spec[0], mergeAttributes(spec[1], { spellcheck: 'false', ...(kind ? { 'data-local-link': kind } : {}), ...anchorAttr }), ...spec.slice(2)];
          },
        });
      }
      if (extension.name === 'listItem') {
        const baseParse = extension.config.parseMarkdown;
        const baseRender = extension.config.renderMarkdown;
        return extension.extend({
          parseMarkdown(token, helpers) {
            const parsed = baseParse ? baseParse(token, helpers) : [];
            const firstToken = token?.tokens?.[0];
            const inlineTokens = firstToken?.type === 'text' ? firstToken.tokens : null;
            const isStandaloneNbsp = Array.isArray(inlineTokens)
              && inlineTokens.length === 1
              && inlineTokens[0].type === 'text'
              && (inlineTokens[0].raw === '&nbsp;' || inlineTokens[0].raw === '\u00A0');
            if (isStandaloneNbsp && parsed && !Array.isArray(parsed) && parsed.type === 'listItem') {
              const lead = parsed.content?.[0];
              if (
                lead?.type === 'paragraph'
                && lead.content?.length === 1
                && lead.content[0].type === 'text'
                && !lead.content[0].marks?.length
                && (lead.content[0].text === '&nbsp;' || lead.content[0].text === '\u00A0')
              ) {
                parsed.content[0] = { type: 'paragraph', content: [] };
              }
            }
            return parsed;
          },
          renderMarkdown(node, helpers, ctx) {
            const output = baseRender ? baseRender(node, helpers, ctx) : '';
            const first = node?.content?.[0];
            const emptyLeading = first?.type === 'paragraph' && !(first.content?.length);
            const nestedBulletAfterFirst = (ctx?.level ?? 1) > 1 && ctx?.parentType === 'bulletList' && (ctx?.index ?? 0) > 0;
            if (emptyLeading && nestedBulletAfterFirst && output.startsWith('- &nbsp;')) {
              return `- ${output.slice('- &nbsp;'.length)}`;
            }
            return output;
          },
        });
      }
      if (extension.name === 'blockquote') {
        return extension.extend({
          addInputRules() { return []; },
          renderMarkdown(node, helpers) {
            const body = helpers.renderChildren(node, '\n\n');
            if (!body) return '> ';
            return body.split('\n').map(line => (line.trim() === '' ? '>' : `> ${line}`)).join('\n');
          },
        });
      }
      if (extension.name === 'heading') {
        return extension.extend({
          addAttributes() {
            return {
              ...this.parent?.(),
              tightAfter: {
                default: false,
                parseHTML: element => element.dataset.tightAfter === 'true',
                renderHTML: attributes => (attributes.tightAfter ? { 'data-tight-after': 'true' } : {}),
              },
            };
          },
          parseMarkdown: (token, helpers) => helpers.createNode(
            'heading',
            { level: token.depth, tightAfter: Boolean(token.tightAfter) },
            helpers.parseInline(token.tokens || []),
          ),
          addCommands() {
            const canSetHeading = ($from, targetType, allowListLift) => {
              if ($from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), targetType)) return true;
              if (!allowListLift) return false;
              for (let depth = $from.depth; depth > 0; depth--) {
                const name = $from.node(depth).type.name;
                if (name === 'listItem' || name === 'taskItem') return true;
              }
              return false;
            };
            return {
              setHeading: attributes => ({ state, tr, dispatch }) => {
                if (!this.options.levels.includes(attributes.level)) return false;
                if (tr.selection.$from.parent.type.name === 'toggleSummary') {
                  if (!tr.selection.$from.sameParent(tr.selection.$to)) return false;
                  if (dispatch) tr.setNodeMarkup(tr.selection.$from.before(), undefined, { ...tr.selection.$from.parent.attrs, headingLevel: attributes.level });
                  return true;
                }
                if (!dispatch) return canSetHeading(tr.selection.$from, this.type, true);
                if (!ensureCanReplaceWithHeading(state, tr, this.type)) return false;
                tr.setBlockType(tr.selection.from, tr.selection.to, this.type, attributes);
                return true;
              },
              toggleHeading: attributes => ({ state, tr, dispatch }) => {
                if (!this.options.levels.includes(attributes.level)) return false;
                const { $from, $to } = tr.selection;
                if ($from.parent.type.name === 'toggleSummary') {
                  if (!$from.sameParent($to)) return false;
                  const current = Number($from.parent.attrs?.headingLevel) || 0;
                  if (dispatch) tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, headingLevel: current === attributes.level ? 0 : attributes.level });
                  return true;
                }
                const isSameHeading = $from.parent.type === this.type && $from.parent.attrs.level === attributes.level;
                if (!dispatch) {
                  return canSetHeading($from, isSameHeading ? state.schema.nodes.paragraph : this.type, !isSameHeading);
                }
                if (isSameHeading) {
                  tr.setBlockType(tr.selection.from, tr.selection.to, state.schema.nodes.paragraph);
                  return true;
                }
                if (!ensureCanReplaceWithHeading(state, tr, this.type)) return false;
                tr.setBlockType(tr.selection.from, tr.selection.to, this.type, attributes);
                return true;
              },
            };
          },
          addKeyboardShortcuts() {
            return {
              'Shift-Enter': ({ editor }) => {
                const { state, view } = editor;
                const { $from, $to } = state.selection;
                if ($from.parent.type !== this.type || !$from.sameParent($to)) return false;
                const headingPos = $from.before();
                const headingNode = $from.parent;
                const beforeContent = headingNode.content.cut(0, $from.parentOffset);
                const afterContent = headingNode.content.cut($to.parentOffset);
                const newHeading = headingNode.type.create({ ...headingNode.attrs, tightAfter: true }, beforeContent.size ? beforeContent : undefined);
                const newParagraph = state.schema.nodes.paragraph.create(null, afterContent.size ? afterContent : undefined);
                const tr = state.tr.replaceWith(headingPos, headingPos + headingNode.nodeSize, [newHeading, newParagraph]);
                tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(headingPos + newHeading.nodeSize + 1, tr.doc.content.size)), 1));
                view.dispatch(tr.scrollIntoView());
                return true;
              },
              Enter: ({ editor }) => {
                const { state, view } = editor;
                const { $from, empty } = state.selection;
                if (!empty || $from.parent.type !== this.type || !$from.parent.attrs.tightAfter) return false;
                if ($from.parentOffset === 0 && $from.parent.content.size > 0) return false;
                view.dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, tightAfter: false }));
                return false;
              },
            };
          },
          addInputRules() {
            return [
              new InputRule({
                find: /^(#{1,6})\s$/,
                handler: ({ state, range, match }) => {
                  const level = match[1].length;
                  if (!this.options.levels.includes(level)) return null;
                  const $start = state.tr.doc.resolve(range.from);
                  if ($start.parent.type.spec.code || $start.parent.type.name === 'toggleSummary') return null;
                  const canDirect = $start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), this.type);
                  let insideList = false;
                  for (let depth = $start.depth; depth > 0; depth--) {
                    const name = $start.node(depth).type.name;
                    if (name === 'listItem' || name === 'taskItem') { insideList = true; break; }
                  }
                  if (!canDirect && !insideList) return null;
                  state.tr.delete(range.from, range.to);
                  if (!ensureCanReplaceWithHeading(state, state.tr, this.type)) return null;
                  state.tr.setBlockType(state.tr.selection.from, state.tr.selection.to, this.type, { level });
                },
              }),
            ];
          },
        });
      }
      if (extension.name !== 'codeBlock') return extension;
      return extension.extend({
        addAttributes() {
          return {
            ...this.parent?.(),
            title: {
              default: null,
              parseHTML: element => element.getAttribute('data-code-title') || null,
              renderHTML: attributes => (attributes.title ? { 'data-code-title': attributes.title } : {}),
            },
            meta: {
              default: null,
              parseHTML: element => element.getAttribute('data-code-meta') || null,
              renderHTML: attributes => (attributes.meta ? { 'data-code-meta': attributes.meta } : {}),
            },
          };
        },
        addNodeView: () => props => (isMermaidBlock(props.node) ? mermaidNodeView(props) : createCodeBlockNodeView(props)),
        addProseMirrorPlugins() { return [...(this.parent?.() || []), mermaidPlugin()]; },
        renderHTML({ node, HTMLAttributes }) {
          const spec = this.parent?.({ node, HTMLAttributes });
          if (!Array.isArray(spec)) return spec;
          const inner = Array.isArray(spec[2])
            ? [spec[2][0], mergeAttributes(spec[2][1], { spellcheck: 'false' }), ...spec[2].slice(2)]
            : spec[2];
          return [spec[0], mergeAttributes(spec[1], { spellcheck: 'false' }), inner];
        },
        parseMarkdown: (token, helpers) => {
          if (!/^ {0,3}(?:`{3,}|~{3,})/.test(token.raw || '') && token.codeBlockStyle !== 'indented') return [];
          const info = parseCodeFenceInfo(token.lang);
          return helpers.createNode(
            'codeBlock',
            { language: info.language, title: info.title, meta: info.meta },
            token.text ? [helpers.createTextNode(token.text)] : [],
          );
        },
        renderMarkdown: (node, helpers) => {
          const info = serializeCodeFenceInfo(node.attrs || {});
          if (!node.content?.length) {
            const fence = codeFenceFor('', info);
            return `${fence}${info}\n\n${fence}`;
          }
          const body = helpers.renderChildren(node.content);
          const fence = codeFenceFor(body, info);
          return [`${fence}${info}`, body, fence].join('\n');
        },
        addInputRules() {
          return [
            textblockTypeInputRule({
              find: /^`{3,}([a-z]+)?[\s\n]$/,
              type: this.type,
              getAttributes: match => ({ language: match[1] }),
            }),
            textblockTypeInputRule({
              find: /^~{3,}([a-z]+)?[\s\n]$/,
              type: this.type,
              getAttributes: match => ({ language: match[1] }),
            }),
          ];
        },
      });
    });
  },
});

const UniversalBlockInputRules = Extension.create({
  name: 'universalBlockInputRules',
  priority: 1050,
  addInputRules() {
    const insideListItem = $pos => {
      for (let depth = $pos.depth; depth > 0; depth--) {
        const name = $pos.node(depth).type.name;
        if (name === 'listItem' || name === 'taskItem') return true;
      }
      return false;
    };
    const isEligibleTextblock = $pos => {
      const name = $pos.parent.type.name;
      return (name === 'paragraph' || name === 'heading') && !$pos.parent.type.spec.code;
    };
    const replaceBlockWith = (state, range, targetTypeName, buildNodes, caretOffset = 1) => {
      const $start = state.tr.doc.resolve(range.from);
      if (!isEligibleTextblock($start)) return null;
      const targetType = state.schema.nodes[targetTypeName];
      if (!targetType) return null;
      state.tr.delete(range.from, range.to);
      if (!liftToReplaceableParent(state, state.tr, targetType)) return null;
      const $pos = state.tr.selection.$from;
      const blockPos = $pos.before();
      const textblock = $pos.parent;
      const nodes = buildNodes(state.schema, textblock);
      state.tr.replaceWith(blockPos, blockPos + textblock.nodeSize, nodes);
      const pos = Math.min(blockPos + caretOffset, state.tr.doc.content.size);
      state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(pos), 1));
    };

    return [
      new InputRule({
        find: /^>\s$/,
        handler: ({ state, range }) => replaceBlockWith(
          state,
          range,
          'toggleBlock',
          (schema, block) => [schema.nodes.toggleBlock.create({ open: false }, [
            schema.nodes.toggleSummary.create(
              block.type.name === 'heading' ? { headingLevel: Number(block.attrs?.level) || 0 } : null,
              block.content.size ? block.content : undefined,
            ),
            schema.nodes.paragraph.create(),
          ])],
          2,
        ),
      }),
      new InputRule({
        find: /^"\s$/,
        handler: ({ state, range }) => replaceBlockWith(
          state,
          range,
          'blockquote',
          (schema, block) => [schema.nodes.blockquote.create(null, [
            schema.nodes.paragraph.create(null, block.content.size ? block.content : undefined),
          ])],
          2,
        ),
      }),
      new InputRule({
        find: /^\[([ xX]?)\]\s$/,
        handler: ({ state, range, match }) => {
          const $start = state.tr.doc.resolve(range.from);
          if (!isEligibleTextblock($start)) return null;
          if ($start.parent.type.name === 'paragraph' && insideListItem($start)) return null;
          const checked = match[1]?.toLowerCase() === 'x';
          const taskList = state.schema.nodes.taskList;
          const taskItem = state.schema.nodes.taskItem;
          const para = state.schema.nodes.paragraph;
          if (!taskList || !taskItem || !$start.node(-1).canReplaceWith($start.index(-1), $start.indexAfter(-1), taskList)) return null;
          state.tr.delete(range.from, range.to);
          const $pos = state.tr.selection.$from;
          const blockPos = $pos.before();
          const textblock = $pos.parent;
          const list = taskList.create(null, [taskItem.create({ checked }, [para.create(null, textblock.content.size ? textblock.content : undefined)])]);
          state.tr.replaceWith(blockPos, blockPos + textblock.nodeSize, list);
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(Math.min(blockPos + 3, state.tr.doc.content.size)), 1));
        },
      }),
      new InputRule({
        find: /^[-*+]\s$/,
        handler: ({ state, range }) => {
          const $start = state.tr.doc.resolve(range.from);
          if ($start.parent.type.name !== 'heading') return null;
          return replaceBlockWith(
            state,
            range,
            'bulletList',
            (schema, block) => [schema.nodes.bulletList.create(null, [
              schema.nodes.listItem.create(null, [schema.nodes.paragraph.create(null, block.content.size ? block.content : undefined)]),
            ])],
            3,
          );
        },
      }),
      new InputRule({
        find: /^(\d+)\.\s$/,
        handler: ({ state, range, match }) => {
          const $start = state.tr.doc.resolve(range.from);
          if ($start.parent.type.name !== 'heading') return null;
          return replaceBlockWith(
            state,
            range,
            'orderedList',
            (schema, block) => [schema.nodes.orderedList.create({ start: Number(match[1]) }, [
              schema.nodes.listItem.create(null, [schema.nodes.paragraph.create(null, block.content.size ? block.content : undefined)]),
            ])],
            3,
          );
        },
      }),
      new InputRule({
        find: /^(?:`{3,}|~{3,})([a-zA-Z0-9_-]+)?\s$/,
        handler: ({ state, range, match }) => {
          const $start = state.tr.doc.resolve(range.from);
          if (!isEligibleTextblock($start)) return null;
          if ($start.parent.type.name === 'paragraph' && !insideListItem($start)) return null;
          return replaceBlockWith(
            state,
            range,
            'codeBlock',
            (schema, block) => [schema.nodes.codeBlock.create(
              { language: match[1] || null },
              block.textContent ? schema.text(block.textContent) : undefined,
            )],
            1,
          );
        },
      }),
      new InputRule({
        find: /^(?:---|\*\*\*|___)\s$/,
        handler: ({ state, range }) => {
          const $start = state.tr.doc.resolve(range.from);
          if (!isEligibleTextblock($start)) return null;
          if ($start.parent.type.name === 'paragraph' && !insideListItem($start)) return null;
          state.tr.delete(range.from, range.to);
          const hrType = state.schema.nodes.horizontalRule;
          if (!hrType || !liftToReplaceableParent(state, state.tr, hrType)) return null;
          const $pos = state.tr.selection.$from;
          const blockPos = $pos.before();
          const textblock = $pos.parent;
          const trailingPara = state.schema.nodes.paragraph.create(null, textblock.content.size ? textblock.content : undefined);
          state.tr.replaceWith(blockPos, blockPos + textblock.nodeSize, [hrType.create(), trailingPara]);
          state.tr.setSelection(TextSelection.near(state.tr.doc.resolve(Math.min(blockPos + 2, state.tr.doc.content.size)), 1));
        },
      }),
    ];
  },
});

// Tiptap's table serializer wraps its output in newlines of its own. Blocks are already joined with a blank line,
// so they doubled the blank lines around every table (MD012).
const EditorTable = Table.extend({
  renderHTML: () => ['div', { class: 'table-block' }, ['div', { class: 'table-scroll' }, ['table', ['tbody', 0]]]],
  addNodeView: () => tableNodeView,
  renderMarkdown(node, helpers) { return this.parent(node, helpers).replace(/^\n+|\n+$/g, ''); },
  // The stock check splits the whole rest of the document into lines and reads the first two.
  markdownTokenizer: {
    ...Table.config.markdownTokenizer,
    start(source) {
      const secondLineEnd = source.indexOf('\n', source.indexOf('\n') + 1);
      return Table.config.markdownTokenizer.start(secondLineEnd < 0 ? source : source.slice(0, secondLineEnd));
    },
  },
});

// The stock tokenizer splits the whole rest of the document into lines at every block. A task list always ends before the first
// unindented line that isn't a task item, so only the text up to there is read.
const TASK_ITEM_NEXT = /^\s*[-+*]\s+\[[ xX]\]\s/;
const UNINDENTED_OTHER = /^(?![-+*]\s+\[[ xX]\]\s)\S/gm;
const BoundedTaskList = TaskList.extend({
  markdownTokenizer: {
    ...TaskList.config.markdownTokenizer,
    tokenize(source, tokens, lexer) {
      if (!TASK_ITEM_NEXT.test(source)) return;
      UNINDENTED_OTHER.lastIndex = 0;
      const end = UNINDENTED_OTHER.exec(source)?.index ?? source.length;
      return TaskList.config.markdownTokenizer.tokenize.call(this, source.slice(0, end), tokens, lexer);
    },
  },
});

const ReferenceImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      reference: { default: null, rendered: false },
      width: {
        default: null,
        parseHTML: element => parseImageWidth(element.getAttribute('width') || element.style?.width),
        renderHTML: attributes => {
          const width = parseImageWidth(attributes.width);
          return width ? { width: String(width), style: `width: ${width}px` } : {};
        },
      },
    };
  },
  parseMarkdown: (token, helpers) => {
    const reference = referenceOf(token);
    const width = parseImageWidth(token.width);
    return helpers.createNode('image', {
      src: token.href,
      title: token.title,
      alt: token.text,
      width,
      reference: reference && { ...reference, raw: token.raw, alt: token.text },
    });
  },
  renderMarkdown(node) {
    const { src, alt, title, width, reference } = node.attrs || {};
    if (parseImageWidth(width)) return formatResizedImageMarkdown({ src, alt, title, width });
    return reference && reference.href === src && reference.alt === alt ? reference.raw : this.parent?.(node);
  },
});

export const editorExtensions = [
  EditorStarterKit.configure({ trailingNode: false, link: { openOnClick: false, autolink: false } }),
  ReferenceImage.configure({ inline: true, allowBase64: false, HTMLAttributes: { referrerpolicy: 'no-referrer' } }), RawInlineHtml, HtmlComment, HtmlBlock, RawBlock, LinkReferences, MathInline, MathBlock, FootnoteReference, FootnoteDefinition, WikiLink, Highlight, InlineSpoiler, SpoilerBlock, CenterBlock, RightBlock, TextColor, FontFamily, Callout, ToggleSummary, ToggleBlock,
  BoundedTaskList, TaskItem.configure({ nested: true }), EditorTable, TableRow, TableCell, TableHeader, SearchHighlight, Ligatures, CodeHighlight, BlockHighlight, ActivePlaceholder, SmartUrlPaste, MarkdownPaste, EditingCraft, ListIndentShortcuts, VisualListItems, UniversalBlockInputRules,
];
// The upstream serializer does not know that literal pipes delimit our custom spoiler marks.
// Inline HTML tags become RawInlineHtml text instead of going through Tiptap's HTML parsing,
// which would drop or rewrite them.
// Marked's block `html` tokens become htmlComment/htmlBlock tokens (src/html-block.js), keeping
// their source without the line terminator and the spacing markTightHeadings recorded.
function htmlBlockToken(token) {
  if (token?.type === 'def' || token?.type === 'rawBlock') return { ...token, type: 'rawBlock', raw: token.raw.replace(/\n+$/, '') };
  if (token?.type !== 'html' || !token.block) return token;
  const raw = token.raw.replace(/\n+$/, '');
  const img = parseSimpleImgTag(raw);
  if (img) {
    return {
      type: 'paragraph',
      raw,
      tokens: [{ type: 'image', raw, href: img.src, title: img.title, text: img.alt, width: img.width }],
    };
  }
  return {
    type: isStandaloneHtmlComment(raw) ? 'htmlComment' : 'htmlBlock',
    raw,
    tightBefore: Boolean(token.tightBefore),
    tightAfter: Boolean(token.tightAfter),
  };
}

const keepsSpacing = type => isRawBlockType(type) || type === 'footnoteDefinition';

// Two blocks written with a single newline between them instead of a blank line.
function isTightBoundary(previous, next) {
  return endsWithTightHeading(previous)
    || (keepsSpacing(previous?.type) && Boolean(previous.attrs?.tightAfter))
    || (keepsSpacing(next?.type) && Boolean(next.attrs?.tightBefore));
}

const isMarkedImage = node => node?.type === 'image' && Boolean(node.marks?.length);

class EditorMarkdownManager extends MarkdownManager {
  // Literal equals signs are escaped only where they would read as a highlight, so `a == b` stays as typed.
  escapeMarkdownSyntax(text) { return escapeMathInText(super.escapeMarkdownSyntax(text)).replaceAll('|', '\\|').replace(new RegExp(HIGHLIGHT_SPAN.source, 'g'), '\\==$1=='); }
  // `finish` completes and checks the document. When it fails, each top-level block is tried alone, and one that fails becomes a
  // raw block, so that the others stay editable.
  parseValidated(markdown, finish) {
    if (!this.hasMarked()) throw new Error('No marked instance available for parsing');
    const previousParseLexer = this.activeParseLexer;
    const parseLexer = this.createLexer();
    this.activeParseLexer = parseLexer;
    try {
      const tokens = parseLexer.lex(markdown);
      const read = list => finish({ type: 'doc', content: this.parseTokens(list, true) });
      try {
        return read(tokens);
      } catch {
        return read(tokens.map(token => {
          if (token.type === 'space') return token;
          try { read([token]); return token; } catch { return { type: 'rawBlock', raw: token.raw }; }
        }));
      }
    } finally {
      this.activeParseLexer = previousParseLexer;
    }
  }
  parseTokens(tokens, parseImplicitEmptyParagraphs = false) {
    tokens = groupDefinitions(tokens);
    markTightHeadings(tokens);
    return super.parseTokens(tokens.map(htmlBlockToken), parseImplicitEmptyParagraphs);
  }
  encodeTextForMarkdown(text, node, parentNode) { return node.isRaw ? text : super.encodeTextForMarkdown(text, node, parentNode); }
  parseInlineTokens(tokens) {
    return super.parseInlineTokens(tokens.map(token => {
      if (token.type !== 'html' || token.block) return token;
      const img = parseSimpleImgTag(token.raw);
      if (img) {
        return { type: 'image', raw: token.raw, href: img.src, title: img.title, text: img.alt, width: img.width };
      }
      return { type: 'rawInlineHtml', raw: token.raw };
    }));
  }
  applyMarkToContent(markType, content, attrs) {
    const mapped = super.applyMarkToContent(markType, content, attrs);
    return mapped.map(node => {
      if (node.type !== 'image' && !isRawInline(node)) return node;
      const existingMarks = node.marks || [];
      const newMark = attrs ? { type: markType, attrs } : { type: markType };
      return { ...node, marks: [...existingMarks, newMark] };
    });
  }
  renderNodes(nodeOrNodes, parentNode, separator = '', index = 0, level = 0) {
    if (
      Array.isArray(nodeOrNodes)
      && separator === '\n\n'
      && nodeOrNodes.some(node => endsWithTightHeading(node) || keepsSpacing(node?.type))
    ) {
      let result = '';
      for (let i = 0; i < nodeOrNodes.length; i++) {
        const tight = i > 0 && isTightBoundary(nodeOrNodes[i - 1], nodeOrNodes[i]);
        if (i > 0) result += tight ? '\n' : separator;
        let rendered = this.renderNodeToMarkdown(nodeOrNodes[i], parentNode, i, level);
        if (tight && rendered.startsWith('\n')) rendered = rendered.replace(/^\n+/, '');
        result += rendered;
      }
      return result;
    }
    // An equation, a footnote reference or an image inside formatting or a link is written like text, or the marks around it would be lost
    // or would close and reopen around it. Code is left out for images: it would turn their Markdown into literal text.
    if (Array.isArray(nodeOrNodes)) nodeOrNodes = withReferenceLabels(nodeOrNodes, text => this.escapeMarkdownSyntax(text));
    if (Array.isArray(nodeOrNodes) && nodeOrNodes.some(node => isRawInline(node) || isMarkedImage(node))) {
      nodeOrNodes = nodeOrNodes.map((node, position) => {
        if (isRawInline(node)) return { type: 'text', text: node.attrs.raw, marks: node.marks, isRaw: true };
        if (isMarkedImage(node)) return { type: 'text', text: this.renderNodeToMarkdown(node, parentNode, position, level), marks: node.marks.filter(mark => mark.type !== 'code'), isRaw: true };
        return node;
      });
    }
    return super.renderNodes(nodeOrNodes, parentNode, separator, index, level);
  }
}
const markdownManager = new EditorMarkdownManager({ extensions: editorExtensions, marked: new Marked(), markedOptions: { gfm: true } });
const documentSchema = getSchema(editorExtensions);

// Validates node JSON against the editor schema and returns it with marks in schema order
// (e.g. bold outside color outside font), as the editor itself would store them.
export function normalizeNodeJson(json) {
  const node = documentSchema.nodeFromJSON(json);
  node.check();
  return node.toJSON();
}

export function parseMarkdown(source) {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  rememberFootnotes(normalized);
  const normalizeBlocks = node => {
    node.content?.forEach(normalizeBlocks);
    if (!['doc', 'blockquote', 'listItem', 'centerBlock', 'rightBlock', 'spoilerBlock', 'callout', 'toggleBlock', 'taskItem', 'tableCell', 'tableHeader', 'footnoteDefinition'].includes(node.type)) return;
    if (node.type === 'toggleBlock') {
      const first = node.content?.[0]?.type === 'toggleSummary' ? node.content[0] : { type: 'toggleSummary' };
      const rest = node.content?.[0]?.type === 'toggleSummary' ? (node.content || []).slice(1) : (node.content || []);
      const body = [];
      for (const child of rest) {
        if (documentSchema.nodes[child.type]?.isInline) {
          if (!body.at(-1)?.inlineGroup) body.push({ type: 'paragraph', content: [], inlineGroup: true });
          body.at(-1).content.push(child);
        } else body.push(child);
      }
      node.content = [first, ...(body.length ? body.map(({ inlineGroup, ...child }) => { void inlineGroup; return child; }) : [{ type: 'paragraph' }])];
      return;
    }
    const children = [];
    for (const child of node.content || []) {
      if (documentSchema.nodes[child.type]?.isInline) {
        if (!children.at(-1)?.inlineGroup) children.push({ type: 'paragraph', content: [], inlineGroup: true });
        children.at(-1).content.push(child);
      } else children.push(child);
    }
    node.content = children.length ? children.map(({ inlineGroup, ...child }) => { void inlineGroup; return child; }) : [{ type: 'paragraph' }];
  };
  return markdownManager.parseValidated(normalized, documentModel => {
    if (!documentModel.content?.length) documentModel.content = [{ type: 'paragraph' }];
    normalizeBlocks(documentModel);
    const checked = documentSchema.nodeFromJSON(documentModel);
    checked.check();
    return checked.toJSON();
  });
}

export function serializeMarkdown(documentModel) {
  return markdownManager.serialize(documentModel);
}

// The Markdown of a ProseMirror document, the same as serializeMarkdown(doc.toJSON()). A top-level block that didn't change
// since the last call reuses its Markdown: its text depends only on itself, the block before it, and whether the two are tight.
const serializedBlocks = new WeakMap();
export function serializeDocument(doc) {
  let markdown = '';
  let previous = null;
  doc.forEach(node => {
    const cached = serializedBlocks.get(node);
    let entry = cached?.previous === previous ? cached : null;
    if (!entry) {
      const json = node.toJSON();
      const previousJson = previous?.toJSON();
      const parent = { type: 'doc', content: previousJson ? [previousJson, json] : [json] };
      const tight = Boolean(previousJson) && isTightBoundary(previousJson, json);
      const rendered = markdownManager.renderNodeToMarkdown(json, parent, previousJson ? 1 : 0, 0);
      entry = { previous, tight, rendered: tight ? rendered.replace(/^\n+/, '') : rendered };
      serializedBlocks.set(node, entry);
    }
    if (previous) markdown += entry.tight ? '\n' : '\n\n';
    markdown += entry.rendered;
    previous = node;
  });
  return markdownManager.isEmptyOutput(markdown) ? '' : markdown;
}

// ==> Section 3 - Nexus BBCode Output <==
function safeUrl(value) {
  const url = String(value || '');
  if (!/^(https?:\/\/|mailto:)/i.test(url) || /[\r\n]/.test(url)) throw new Error('Links and images need a complete HTTP(S) URL (or mailto link).');
  return url.replace(/\[/g, '%5B').replace(/\]/g, '%5D');
}

function isListBlock(node) {
  return node?.type === 'bulletList' || node?.type === 'orderedList' || node?.type === 'taskList';
}

function isSingleNewlineBlock(node) {
  return node?.type === 'horizontalRule'
    || node?.type === 'blockquote'
    || node?.type === 'callout'
    || node?.type === 'codeBlock'
    || node?.type === 'table';
}

const YOUTUBE_ID_PATTERN = /^[0-9A-Za-z_-]{11}$/;

export function extractYouTubeId(value) {
  let parsed;
  try {
    parsed = new URL(String(value || '').trim());
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) return null;
  const host = parsed.hostname.toLowerCase().replace(/^(?:www\.|m\.)/, '');
  if (host === 'youtu.be') {
    const match = parsed.pathname.match(/^\/([0-9A-Za-z_-]{11})(?:\/|$)/);
    return match ? match[1] : null;
  }
  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (parsed.pathname === '/watch' || parsed.pathname === '/watch/') {
      const videoId = parsed.searchParams.get('v') || '';
      return YOUTUBE_ID_PATTERN.test(videoId) ? videoId : null;
    }
    const match = parsed.pathname.match(/^\/(?:embed|live|shorts)\/([0-9A-Za-z_-]{11})(?:\/|$)/);
    return match ? match[1] : null;
  }
  return null;
}

function urlsMatch(visible, href) {
  const normalize = value => String(value || '').trim().replace(/\/+$/, '');
  return normalize(visible) === normalize(href);
}

function nexusSoleYouTubeId(paragraphNode) {
  const children = (paragraphNode?.content || []).filter(child => {
    if (child.type === 'text' && !(child.marks || []).length && !String(child.text || '').trim()) return false;
    if (child.type === 'hardBreak') return false;
    return true;
  });
  if (!children.length) return null;

  if (children.length === 1 && children[0].type === 'image' && !(children[0].marks || []).some(mark => mark.type === 'link')) {
    return extractYouTubeId(children[0].attrs?.src || '');
  }

  if (children.every(child => child.type === 'text' && (child.marks || []).length === 1 && child.marks[0].type === 'link')) {
    const href = children[0].marks[0].attrs?.href || '';
    if (children.every(child => (child.marks[0].attrs?.href || '') === href)) {
      const visible = children.map(child => child.text || '').join('').trim();
      if (urlsMatch(visible, href)) return extractYouTubeId(href);
    }
  }

  if (children.every(child => child.type === 'text' && !(child.marks || []).length)) {
    const text = children.map(child => child.text || '').join('').trim();
    if (text && !/\s/.test(text)) return extractYouTubeId(text);
  }

  return null;
}

// A quote, callout, code block, table or divider inside an aligned block keeps its single-newline spacing:
// a blank line beside [center][quote] or [right][quote] opens a large gap on Nexus.
function centeredEdgeBlock(node, edge) {
  if (!ALIGNMENT_BLOCK_TYPES.has(node?.type)) return null;
  let current = node;
  while (current && ALIGNMENT_BLOCK_TYPES.has(current.type)) current = edge === 'first' ? current.content?.[0] : current.content?.at(-1);
  return ['horizontalRule', 'blockquote', 'callout', 'codeBlock', 'table'].includes(current?.type) ? current : null;
}

function nexusSeparatorNewlines(previousNode, nextNode) {
  if (isListBlock(nextNode)) return 0;
  if (isListBlock(previousNode) || isSingleNewlineBlock(previousNode) || isSingleNewlineBlock(nextNode)) return 1;
  if (centeredEdgeBlock(previousNode, 'last') || centeredEdgeBlock(nextNode, 'first')) return 1;
  // A heading is followed by no blank line on Nexus, whatever comes next, so a paragraph sits under it like a list does.
  // The blank lines Visual shows under a heading (empty paragraphs) are added on top, one each: see headingBlankRuns.
  if (endsWithHeadingNode(previousNode)) return 1;
  return 2;
}

function isEmptyParagraph(node) {
  return node?.type === 'paragraph' && !node.content?.length;
}

// The empty paragraphs right after a heading are the blank lines Visual shows under it, whether the source holds them as
// extra blank lines or `&nbsp;` paragraphs. Nexus gets exactly one blank line for each: `skipped` holds their indices,
// and `blankLines` maps the heading's index to how many follow it.
function headingBlankRuns(nodes) {
  const skipped = new Set();
  const blankLines = new Map();
  const list = nodes || [];
  for (let index = 0; index < list.length; index++) {
    if (!endsWithHeadingNode(list[index])) continue;
    let next = index + 1;
    while (isEmptyParagraph(list[next])) skipped.add(next++);
    blankLines.set(index, next - index - 1);
  }
  return { skipped, blankLines };
}

function formatNexusList(tag, items) {
  const rendered = (items || []).map(item => bbcodeNode(item, false)).join('\n');
  return rendered ? `[${tag}]${rendered}\n[/list]` : `[${tag}][/list]`;
}

function formatNexusTableCell(tag, node) {
  const body = joinNexusBlocks(node.content, false);
  if (!body) return `[${tag}][/${tag}]`;
  const align = node.attrs?.align;
  if (align === 'center') {
    const alreadyCentered = node.content?.length === 1 && node.content[0]?.type === 'centerBlock';
    return `[${tag}]${alreadyCentered ? body : `[center]${body}[/center]`}[/${tag}]`;
  }
  if (align === 'right') {
    const alreadyRight = node.content?.length === 1 && node.content[0]?.type === 'rightBlock';
    return `[${tag}]${alreadyRight ? body : `[right]${body}[/right]`}[/${tag}]`;
  }
  return `[${tag}]${body}[/${tag}]`;
}

function joinNexusBlocks(nodes, allowEmbed = true) {
  const list = nodes || [];
  const { skipped, blankLines } = headingBlankRuns(list);
  let result = '';
  let previous = -1;
  for (let index = 0; index < list.length; index++) {
    if (skipped.has(index)) continue;
    if (previous >= 0) result += '\n'.repeat(nexusSeparatorNewlines(list[previous], list[index]) + (blankLines.get(previous) || 0));
    result += bbcodeNode(list[index], allowEmbed);
    previous = index;
  }
  return result;
}

export function bbcodeNode(node, allowEmbed = true) {
  if (node.type === 'text') {
    let content = node.text;
    const rawMarks = withoutWikiLink(withoutRawInlineHtml(node)).marks || [];
    const marks = rawMarks.filter(mark => !(mark.type === 'link' && isInternalAnchorHref(mark.attrs?.href)));
    const hasCode = marks.some(mark => mark.type === 'code');
    for (const mark of [...marks].reverse()) {
      if (mark.type === 'highlight' || (hasCode && mark.type === 'fontFamily')) continue;
      const wrappers = { bold: ['[b]', '[/b]'], italic: ['[i]', '[/i]'], underline: ['[u]', '[/u]'], strike: ['[s]', '[/s]'], spoiler: ['[spoiler]', '[/spoiler]'], code: ['[font=Courier New]', '[/font]'] };
      const wrapper = mark.type === 'textColor' ? [`[color=${normalizeColor(mark.attrs.color)}]`, '[/color]']
        : mark.type === 'fontFamily' ? [`[font=${normalizeFontName(mark.attrs.font) || 'Georgia'}]`, '[/font]']
        : mark.type === 'link' ? [`[url=${safeUrl(mark.attrs.href)}]`, '[/url]'] : wrappers[mark.type];
      if (!wrapper) throw new Error(`Unsupported text formatting: ${mark.type}`);
      content = wrapper[0] + content + wrapper[1];
    }
    return content;
  }
  const inline = () => (node.content || []).map(child => bbcodeNode(child, false)).join('');
  const blocks = () => joinNexusBlocks(node.content, allowEmbed);
  switch (node.type) {
    case 'doc': return blocks();
    case 'paragraph': {
      if (allowEmbed) {
        const youtubeId = nexusSoleYouTubeId(node);
        if (youtubeId) return `[youtube]${youtubeId}[/youtube]`;
      }
      return inline();
    }
    case 'heading': return `[size=${7 - node.attrs.level}][b]${inline()}[/b][/size]`;
    case 'hardBreak': return '\n';
    case 'horizontalRule': return '[line]';
    case 'htmlComment': return '';
    case 'htmlBlock': return node.attrs?.raw || '';
    case 'rawBlock': return isHiddenBlock(node) ? '' : node.attrs?.raw || '';
    case 'footnoteDefinition': return joinNexusBlocks(footnoteBlocks(node), false);
    case 'image': {
      const imgTag = `[img]${safeUrl(node.attrs.src)}[/img]`;
      const linkMark = (node.marks || []).find(mark => mark.type === 'link' && !isInternalAnchorHref(mark.attrs?.href));
      return linkMark ? `[url=${safeUrl(linkMark.attrs.href)}]${imgTag}[/url]` : imgTag;
    }
    case 'blockquote': return `[quote]${blocks()}[/quote]`;
    case 'toggleBlock': {
      const children = node.content || [];
      const summaryNode = children[0]?.type === 'toggleSummary' ? children[0] : null;
      const bodyNodes = summaryNode ? children.slice(1) : children;
      const summary = summaryNode ? (summaryNode.content || []).map(child => bbcodeNode(child, false)).join('') : '';
      const headingLevel = Number(summaryNode?.attrs?.headingLevel) || 0;
      const formattedSummary = summary
        ? (headingLevel > 0 ? `[size=${7 - headingLevel}][b]${summary}[/b][/size]` : `[b]${summary}[/b]`)
        : '';
      const body = joinNexusBlocks(bodyNodes, allowEmbed);
      return `[spoiler]${formattedSummary ? `${formattedSummary}${body ? '\n' : ''}` : ''}${body}[/spoiler]`;
    }
    case 'centerBlock': return `[center]${blocks()}[/center]`;
    case 'rightBlock': return `[right]${blocks()}[/right]`;
    case 'spoilerBlock': return `[spoiler]${blocks()}[/spoiler]`;
    case 'codeBlock': {
      const text = (node.content || []).map(child => child.text || '').join('');
      if (/\[\/code\]/i.test(text)) throw new Error('Code contains a closing BBCode code tag and cannot be exported safely.');
      return `[code]${text}[/code]`;
    }
    case 'bulletList': return formatNexusList('list', node.content);
    case 'orderedList':
      if (node.attrs?.start && node.attrs.start !== 1) throw new Error('Nexus export supports numbered lists starting at 1.');
      return formatNexusList('list=1', node.content);
    case 'listItem': return `[*]${joinNexusBlocks(node.content, false)}`;
    case 'taskList': return formatNexusList('list', node.content);
    case 'taskItem': return `[*][${node.attrs.checked ? 'x' : ' '}] ${joinNexusBlocks(node.content, false)}`;
    case 'table': {
      const rows = (node.content || []).map(row => bbcodeNode(row, false)).join('\n');
      return rows ? `[table]\n${rows}\n[/table]` : '[table][/table]';
    }
    case 'tableRow': return `[tr]${(node.content || []).map(cell => bbcodeNode(cell, false)).join('')}[/tr]`;
    case 'tableHeader': return formatNexusTableCell('th', node);
    case 'tableCell': return formatNexusTableCell('td', node);
    case 'callout': {
      const children = node.content || [];
      const body = joinNexusBlocks(children, allowEmbed);
      const titleGap = children.length ? '\n'.repeat(nexusSeparatorNewlines({ type: 'heading' }, children[0])) : '';
      const content = `[b]${calloutTitle(node.attrs)}[/b]${body ? titleGap + body : ''}`;
      return `[quote]${node.attrs.fold ? '[spoiler]' + content + '[/spoiler]' : content}[/quote]`;
    }
    default: throw new Error(`Unsupported document element: ${node.type}`);
  }
}

export function markdownToBBCode(source, target = 'nexus') {
  return markdownToBBCodeWithWarnings(source, target).bbcode;
}


// ==> Section 4 - Source Blocks And Export Warnings <==
export function segmentMarkdown(source) {
  rememberFootnotes(source);
  const hasCr = source.includes('\r');
  let normalized = source;
  let crlfPositions = null;
  if (hasCr) {
    normalized = source.replace(/\r\n/g, '\n');
    crlfPositions = [];
    let searchAt = 0;
    while (true) {
      const idx = source.indexOf('\r\n', searchAt);
      if (idx < 0) break;
      crlfPositions.push(idx - crlfPositions.length);
      searchAt = idx + 2;
    }
  }
  const toSourceOffset = crlfPositions?.length
    ? normOffset => {
      let lo = 0;
      let hi = crlfPositions.length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (crlfPositions[mid] < normOffset) lo = mid + 1;
        else hi = mid;
      }
      return normOffset + lo;
    }
    : normOffset => normOffset;

  const tokens = markdownManager.instance.lexer(normalized);
  const blocks = [];
  let offset = 0;
  let leadingStart = 0;
  for (const token of tokens) {
    const start = toSourceOffset(offset);
    if (typeof token.raw !== 'string' || normalized.slice(offset, offset + token.raw.length) !== token.raw) return [{ start: 0, end: source.length, raw: source, type: 'raw' }];
    offset += token.raw.length;
    const end = toSourceOffset(offset);
    if (token.type === 'space') {
      if (blocks.length) {
        blocks.at(-1).end = end;
        blocks.at(-1).raw = source.slice(blocks.at(-1).start, end);
      }
      continue;
    }
    const continues = token.type === 'def' && blocks.at(-1)?.type === 'def' && !/\n\s*\n$/.test(blocks.at(-1).raw);
    if (continues || (token.type === 'taskList' && blocks.at(-1)?.type === 'taskList')) {
      blocks.at(-1).end = end;
      blocks.at(-1).raw = source.slice(blocks.at(-1).start, end);
      continue;
    }
    const blockStart = blocks.length ? start : leadingStart;
    blocks.push({ start: blockStart, end, raw: source.slice(blockStart, end), type: token.type });
    leadingStart = end;
  }
  if (!blocks.length && source.length) blocks.push({ start: 0, end: source.length, raw: source, type: 'space' });
  if (blocks.length && blocks.at(-1).end < source.length) {
    blocks.at(-1).end = source.length;
    blocks.at(-1).raw = source.slice(blocks.at(-1).start);
  }
  // Separators belong to their own blocks; internal container spacing stays intact.
  return blocks.flatMap(block => {
    const lines = block.raw.match(/[^\n]*\n|[^\n]+$/g) || [];
    let first = 0;
    let last = lines.length;
    while (first < last && !lines[first].trim()) first++;
    while (last > first && !lines[last - 1].trim()) last--;
    const result = [];
    let position = block.start;
    const append = (raw, type) => {
      result.push({ start: position, end: position + raw.length, raw, type });
      position += raw.length;
    };
    for (const line of lines.slice(0, first)) append(line, 'space');
    if (last > first) append(lines.slice(first, last).join(''), block.type);
    for (const line of lines.slice(last)) append(line, 'space');
    return result;
  });
}

function extractTopLevelExtraBlanks(source, content, separatorNewlines) {
  const gapCount = Math.max(0, content.length - 1);
  const defaultExtras = Array(gapCount).fill(0);
  if (!gapCount) return defaultExtras;

  const nonEmptyIndices = [];
  for (let index = 0; index < content.length; index++) {
    if (!isEmptyParagraph(content[index]) && !isExportedAsNothing(content[index])) nonEmptyIndices.push(index);
  }
  if (nonEmptyIndices.length < 2) return defaultExtras;

  const segments = segmentMarkdown(source);
  const spaceCounts = [];
  let seenContent = false;
  let prevEndedWithNewline = true;
  let spaces = 0;
  let spacesBeforeSkipped = 0;
  for (const segment of segments) {
    if (segment.type === 'space') {
      if (seenContent) spaces++;
      continue;
    }
    // A comment or link definitions are dropped from the export: the blank lines around them count once, not twice.
    if ((segment.type === 'html' && isStandaloneHtmlComment(segment.raw)) || (segment.type === 'def' && isLinkDefinitions(segment.raw))) {
      spacesBeforeSkipped = Math.max(spacesBeforeSkipped, spaces);
      spaces = 0;
      continue;
    }
    spaces = Math.max(spaces, spacesBeforeSkipped);
    spacesBeforeSkipped = 0;
    if (seenContent) spaceCounts.push(prevEndedWithNewline ? spaces : Math.max(0, spaces - 1));
    seenContent = true;
    prevEndedWithNewline = /\n$/.test(segment.raw);
    spaces = 0;
  }
  if (spaceCounts.length !== nonEmptyIndices.length - 1) return defaultExtras;

  const extras = Array(gapCount).fill(0);
  for (let index = 0; index < spaceCounts.length; index++) {
    const startIdx = nonEmptyIndices[index];
    const endIdx = nonEmptyIndices[index + 1];
    const baseBetweenNonEmpty = separatorNewlines(startIdx, endIdx);
    const extraIntentional = Math.max(0, spaceCounts[index] - 1);
    const wantedTotal = baseBetweenNonEmpty + extraIntentional;
    let actualBaseSum = 0;
    let previousRendered = startIdx;
    for (let next = startIdx + 1; next <= endIdx; next++) {
      if (isExportedAsNothing(content[next])) continue;
      actualBaseSum += separatorNewlines(previousRendered, next);
      previousRendered = next;
    }
    extras[startIdx] += Math.max(0, wantedTotal - actualBaseSum);
  }
  return extras;
}

// A top-level HTML comment or link definitions: an empty chunk with no separators around it, so it adds no lines.
function isExportedAsNothing(node) {
  return isHiddenBlock(node);
}

// `headingRuns` (Nexus only) replaces the source's blank lines after a heading with the ones Visual shows: see headingBlankRuns.
function assembleBBCodeOutput(source, content, chunks, warnings, separatorNewlines, headingRuns = null) {
  const extraBlanks = extractTopLevelExtraBlanks(source, content, separatorNewlines);
  if (headingRuns) for (const index of headingRuns.blankLines.keys()) extraBlanks[index] = 0;
  const blockOffsets = [];
  let currentLine = 0;
  let bbcode = '';
  let previousRendered = -1;
  let previousLineCount = 1;
  for (let index = 0; index < content.length; index++) {
    if (isExportedAsNothing(content[index]) || headingRuns?.skipped.has(index)) {
      const anchorLine = blockOffsets.findLast(offset => offset.endLine > offset.startLine)?.endLine ?? 0;
      blockOffsets.push({ startLine: anchorLine, endLine: anchorLine });
      continue;
    }
    const text = chunks[index];
    const lineCount = text ? text.split('\n').length : 1;
    if (previousRendered >= 0) {
      const sep = separatorNewlines(previousRendered, index) + extraBlanks[previousRendered];
      bbcode += '\n'.repeat(sep);
      currentLine += (previousLineCount - 1) + sep;
    }
    blockOffsets.push({ startLine: currentLine, endLine: currentLine + lineCount });
    bbcode += text;
    previousRendered = index;
    previousLineCount = lineCount;
  }
  const totalLines = bbcode ? bbcode.split('\n').length : 1;
  return { bbcode, warnings: [...warnings], blockOffsets, totalLines };
}

export function markdownToBBCodeWithWarnings(source, target = 'nexus') {
  if (!['nexus', 'steam'].includes(target)) {
    throw new Error(`Unsupported Target: ${target}. Supported targets are nexus and steam.`);
  }
  return convertMarkdownToBBCode(source, target);
}

function convertMarkdownToBBCode(source, target) {
  const parsed = parseMarkdown(source);
  const documentModel = withoutMath(parsed);
  const content = documentModel.content || [];
  if (target === 'steam') {
    const steam = steamDocumentToBBCodeParts(documentModel);
    return assembleBBCodeOutput(source, content, steam.chunks, steam.warnings, steam.separatorNewlines);
  }
  const warnings = new Set();
  const inspect = node => {
    if (node.type === 'taskList') warnings.add('Task checkboxes are exported as text, not interactive controls.');
    if (node.type === 'callout') warnings.add('Callouts are exported as titled quotes; collapsible callouts use spoilers.');
    if ((isRawInlineHtml(node) && !isInlineHtmlComment(node)) || node.type === 'htmlBlock') warnings.add(RAW_HTML_WARNING);
    if (node.type === 'rawBlock' && !isHiddenBlock(node)) warnings.add(RAW_BLOCK_WARNING);
    if (isWikiLink(node)) warnings.add(WIKI_LINK_WARNING);
    if (isMermaidBlock(node)) warnings.add(MERMAID_WARNING);
    if ((node.marks || []).some(mark => mark.type === 'highlight')) warnings.add(HIGHLIGHT_WARNING);
    if ((node.marks || []).some(mark => mark.type === 'link' && isInternalAnchorHref(mark.attrs?.href))) warnings.add(INTERNAL_LINK_WARNING);
    node.content?.forEach(inspect);
  };
  inspect(documentModel);
  if (containsFootnote(parsed)) warnings.add(FOOTNOTE_WARNING(target));
  if (containsMath(parsed)) warnings.add(MATH_WARNING(target));
  const chunks = content.map(node => bbcodeNode(withoutNestedHtmlComments(node)));
  const headingRuns = headingBlankRuns(content);
  const separatorNewlines = (prevIdx, nextIdx) => nexusSeparatorNewlines(content[prevIdx], content[nextIdx]) + (headingRuns.blankLines.get(prevIdx) || 0);
  return assembleBBCodeOutput(source, content, chunks, warnings, separatorNewlines, headingRuns);
}
