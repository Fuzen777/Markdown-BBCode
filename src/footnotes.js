// ==> Section 1 - Footnote Syntax <==
// `[^id]` references and `[^id]: …` definitions. As on GitHub, a reference counts only when a definition with its ID exists, so
// "[^abc]" in prose stays text. Blocks are also parsed on their own (Hybrid, conversions), so the IDs seen are remembered. Node-safe.
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import { TextSelection } from '@tiptap/pm/state';

export const FOOTNOTE_WARNING = target => `Footnotes have no ${target === 'steam' ? 'Steam' : 'Nexus'} tag; the marker was kept as text.`;

const DEFINITION = /^ {0,3}\[\^([^\][\s]+)\]:[ \t]*/;
const REFERENCE = /^\[\^([^\][\s]+)\](?!\()/;
// Lines that end a definition's paragraph instead of continuing it.
const NEW_BLOCK = /^ {0,3}(?:#{1,6}(?:\s|$)|>|`{3}|~{3}|[-*+]\s|\d{1,9}[.)]\s|<|\||\$\$|\[\^[^\][\s]+\]:|(?:[-*_][ \t]*){3,}$)/;
const known = new Set();

export function footnoteIds(source) {
  return source.includes('[^') ? [...source.matchAll(/^[ \t>]*\[\^([^\][\s]+)\]:/gm)].map(match => match[1]) : [];
}

export function rememberFootnotes(source) {
  if (known.size > 2000) known.clear();
  for (const id of footnoteIds(source)) known.add(id);
}

export function nextFootnoteId(ids) {
  const used = new Set(ids);
  let next = 1;
  while (used.has(String(next))) next++;
  return String(next);
}

function definitionToken(source, lexer) {
  const opening = DEFINITION.exec(source);
  if (!opening) return undefined;
  const lines = [];
  let end = 0;
  let blank = false;
  while (end < source.length) {
    const newline = source.indexOf('\n', end);
    const next = newline < 0 ? source.length : newline + 1;
    const line = source.slice(end, newline < 0 ? next : newline);
    if (!lines.length) lines.push(line.slice(opening[0].length));
    else if (!line.trim()) {
      // A blank line belongs to the definition only when indented text follows.
      if (!/^\n*(?: {4}|\t)[ \t]*\S/.test(source.slice(next, next + 400).replace(/^[ \t]+$/gm, ''))) break;
      lines.push('');
      blank = true;
      end = next;
      continue;
    } else if (/^(?: {4}|\t)/.test(line)) lines.push(line.replace(/^(?: {4}|\t)/, ''));
    else if (blank || NEW_BLOCK.test(line)) break;
    else lines.push(line.trimStart());
    blank = false;
    end = next;
  }
  return { type: 'footnoteDefinition', raw: source.slice(0, end), id: opening[1], tokens: lexer.blockTokens(lines.join('\n').trimEnd()) };
}

// A definition's blocks with its marker written before them, for exports.
export function footnoteBlocks({ attrs, content = [] }) {
  const marker = { type: 'text', text: `[^${attrs.id}]: ` };
  const [first, ...rest] = content;
  return first?.type === 'paragraph' ? [{ ...first, content: [marker, ...(first.content || [])] }, ...rest] : [{ type: 'paragraph', content: [marker] }, ...content];
}

export function containsFootnote(node) {
  return node?.type === 'footnoteReference' || node?.type === 'footnoteDefinition' || Boolean(node?.content?.some(containsFootnote));
}

// ==> Section 2 - Nodes <==
// Both keep their Markdown as the element's text, so that text offsets match the source; style.css shows the ID from `data-footnote`.
export const FootnoteReference = Node.create({
  name: 'footnoteReference',
  group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes: () => ({ raw: { default: '', parseHTML: element => `[^${element.getAttribute('data-footnote')}]`, renderHTML: () => ({}) } }),
  parseHTML: () => [{ tag: 'sup.footnote-reference[data-footnote]', priority: 100 }],
  renderHTML: ({ node, HTMLAttributes }) => ['sup', mergeAttributes(HTMLAttributes, { class: 'footnote-reference', 'data-footnote': node.attrs.raw.slice(2, -1), 'data-tooltip': 'Go To Footnote' }), node.attrs.raw],
  renderText: ({ node }) => node.attrs.raw,
  parseMarkdown: (token, helpers) => helpers.createNode('footnoteReference', { raw: token.raw }),
  renderMarkdown: node => node.attrs.raw,
  markdownTokenizer: {
    name: 'footnoteReference', level: 'inline', start: source => source.indexOf('[^'),
    tokenize(source) {
      const match = source.startsWith('[^') ? REFERENCE.exec(source) : null;
      return match && known.has(match[1]) ? { type: 'footnoteReference', raw: match[0] } : undefined;
    },
  },
  addInputRules() {
    return [new InputRule({
      find: /\[\^([^\][\s]+)\]$/,
      handler: ({ state, range, match }) => {
        const $from = state.doc.resolve(range.from);
        if (!known.has(match[1]) || $from.parent.type.spec.code || $from.marks().some(mark => mark.type.spec.code)) return null;
        state.tr.replaceWith(range.from, range.to, this.type.create({ raw: match[0] }));
      },
    })];
  },
});

export const FootnoteDefinition = Node.create({
  name: 'footnoteDefinition',
  group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({
    id: { default: '1', parseHTML: element => element.getAttribute('data-footnote'), renderHTML: () => ({}) },
    tightBefore: { default: false, rendered: false },
    tightAfter: { default: false, rendered: false },
  }),
  parseHTML: () => [{ tag: 'div.footnote-definition[data-footnote]', contentElement: '.footnote-body', priority: 100 }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { class: 'footnote-definition', 'data-footnote': node.attrs.id }),
    ['span', { class: 'footnote-label', role: 'button', contenteditable: 'false', 'data-footnote': node.attrs.id, 'data-tooltip': 'Back To Reference' }, `[^${node.attrs.id}]: `],
    ['div', { class: 'footnote-body' }, 0]],
  // The tooltip marks the label it names; without this, the editor would redraw the definition each time, under the pointer.
  addNodeView() {
    return ({ node }) => {
      const { dom, contentDOM } = DOMSerializer.renderSpec(document, node.type.spec.toDOM(node));
      return { dom, contentDOM, ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target) };
    };
  },
  parseMarkdown: (token, helpers) => helpers.createNode('footnoteDefinition', { id: token.id, tightBefore: Boolean(token.tightBefore), tightAfter: Boolean(token.tightAfter) }, helpers.parseChildren(token.tokens || [])),
  renderMarkdown: (node, helpers) => {
    const body = helpers.renderChildren(node.content || [], '\n\n').replace(/^&nbsp;$/, '').replace(/\n(?=[^\n])/g, '\n    ');
    return `[^${node.attrs.id}]: ${body}`.trimEnd();
  },
  markdownTokenizer: {
    name: 'footnoteDefinition', level: 'block',
    start(source) {
      // Only this paragraph's lines are searched: marked passes the whole rest of the document.
      for (let at = source.indexOf('\n'); at >= 0 && source[at + 1] !== '\n'; at = source.indexOf('\n', at + 1)) {
        if (/^ {0,3}\[\^[^\][\s]+\]:/.test(source.slice(at + 1, at + 120))) return at + 1;
      }
      return -1;
    },
    tokenize: (source, tokens, lexer) => definitionToken(source, lexer),
  },
  addInputRules() {
    return [new InputRule({
      find: /^\[\^([^\][\s]+)\]:\s$/,
      handler: ({ state, match }) => {
        const { $from } = state.selection;
        const index = $from.index(-1);
        if ($from.parent.type.name !== 'paragraph' || !$from.node(-1).canReplaceWith(index, index + 1, this.type)) return null;
        known.add(match[1]);
        const at = $from.before();
        const rest = $from.parent.content.cut($from.parentOffset);
        state.tr.replaceWith(at, $from.after(), this.type.create({ id: match[1] }, $from.parent.type.create(null, rest)));
        state.tr.setSelection(TextSelection.create(state.tr.doc, at + 2));
      },
    })];
  },
});

// ==> Section 3 - Adding And Finding Footnotes <==
// Adds a reference after the selection and its definition at the end of the document, with the caret in it.
export function insertVisualFootnote(view) {
  const { state } = view;
  const { schema, doc, selection } = state;
  const { $to } = selection;
  const ids = [];
  doc.descendants(node => {
    if (node.type.name === 'footnoteDefinition') ids.push(node.attrs.id);
    if (node.type.name === 'footnoteReference') ids.push(node.attrs.raw.slice(2, -1));
  });
  const id = nextFootnoteId(ids);
  const reference = schema.nodes.footnoteReference.create({ raw: `[^${id}]` });
  if ($to.parent.type.spec.code || !$to.parent.canReplaceWith($to.index(), $to.index(), reference.type)) return null;
  known.add(id);
  const tr = state.tr.insert($to.pos, reference);
  const last = tr.doc.lastChild;
  const definition = schema.nodes.footnoteDefinition.create({ id, tightBefore: last.type.name === 'footnoteDefinition' }, schema.nodes.paragraph.create());
  const replacesLast = last.type.name === 'paragraph' && !last.content.size && tr.doc.childCount > 1;
  const at = tr.doc.content.size - (replacesLast ? last.nodeSize : 0);
  tr.replaceWith(at, tr.doc.content.size, definition);
  tr.setSelection(TextSelection.create(tr.doc, at + 2));
  view.dispatch(tr);
  return id;
}

// The same for Markdown text: the new text and where the definition's text starts.
export function insertMarkdownFootnote(body, offset, newline = '\n') {
  const id = nextFootnoteId([...footnoteIds(body), ...[...body.matchAll(/\[\^([^\][\s]+)\]/g)].map(match => match[1])]);
  known.add(id);
  const before = `${body.slice(0, offset)}[^${id}]${body.slice(offset)}`.trimEnd();
  const lastBlock = before.slice(Math.max(before.lastIndexOf('\n\n'), before.lastIndexOf('\n\r\n')) + 1).trimStart();
  const text = `${before}${DEFINITION.test(lastBlock) ? newline : newline + newline}[^${id}]: `;
  return { body: text + newline, caret: text.length };
}

// Where a definition starts, or each of its references.
export function findFootnote(body, id, definition) {
  const escaped = id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = definition ? new RegExp(`^[ \\t>]*\\[\\^${escaped}\\]:`, 'gm') : new RegExp(`\\[\\^${escaped}\\](?!:)`, 'g');
  return [...body.matchAll(pattern)].map(match => match.index);
}
