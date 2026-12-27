// ==> Section 1 - Math Syntax <==
// `$…$` in a line and `$$…$$` blocks are atoms that keep their Markdown in `raw`. KaTeX and the editing popover load with
// src/math-view.js at the first equation. Node-safe to import.
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { NodeSelection } from '@tiptap/pm/state';
import { EDIT_EVENT, enterOpensEditor, insertEditableBlock } from './html-block.js';

export const MATH_WARNING = target => `Math has no ${target === 'steam' ? 'Steam' : 'Nexus'} tag; the expression was kept as text.`;

const CONTENT = '(?:\\\\[^\\n]|[^\\\\$`\\n])+';
const INLINE_MATH = new RegExp(`^(?:\\$(?![\\s$])(${CONTENT})(?<!\\s)\\$(?![\\d$])|\\$\\$(?!\\$)(${CONTENT})\\$\\$(?!\\$))`);
const MATH_IN_TEXT = new RegExp(`(?<![\\d$\\\\])\\$(?![\\s$])(${CONTENT})(?<!\\s)\\$(?![\\d$])`, 'g');
const MATH_BLOCK = /^ {0,3}\$\$(?!\$)((?:(?!\$\$|\n[ \t]*\n)[^])+)\$\$[ \t]*(?:\n|$)/;

// "$5 and 10$", "5$, 10$" or "$HOME/bin:$PATH" are not math.
const isProse = (content, next = '') => /^[,.;:)]/.test(content) || /^\d[\d.,]*[a-z%]?[,;:.)]?\s+\p{L}{2,}/iu.test(content) || (/\w/.test(next) && /^[A-Z_]{2,}/.test(content));

export function matchInlineMath(source) {
  const match = INLINE_MATH.exec(source);
  return match && !(match[1] && isProse(match[1], source[match[0].length])) && (match[1] || match[2]).trim() ? match[0] : null;
}

// Literal dollar signs that would read as math.
export function escapeMathInText(text) {
  if (!text.includes('$')) return text;
  return text.replace(MATH_IN_TEXT, (span, content, at) => (isProse(content, text[at + span.length]) ? span : `\\${span.slice(0, -1)}\\$`));
}

export const isMathNode = node => /^math(?:Inline|Block)$/.test(node?.type?.name || node?.type || '');

// Inline atoms that are written as their `raw` Markdown.
export const isRawInline = node => ['mathInline', 'footnoteReference'].includes(node?.type?.name || node?.type);

// The document with its math and footnote references as plain text, for exports.
export function withoutMath(node) {
  if (isRawInline(node)) return { type: 'text', text: node.attrs.raw, ...(node.marks ? { marks: node.marks } : {}) };
  if (node?.type === 'mathBlock') return { type: 'paragraph', content: [{ type: 'text', text: node.attrs.raw }] };
  return Array.isArray(node?.content) ? { ...node, content: node.content.map(withoutMath) } : node;
}

export function containsMath(node) {
  return isMathNode(node) || Boolean(node?.content?.some(containsMath));
}

// ==> Section 2 - Showing Equations <==
let view = null;
let loading = null;
const withView = action => {
  if (view) { action(view); return; }
  loading ??= import('./math-view.js').then(module => { view = module; }, error => { loading = null; throw error; });
  loading.then(() => action(view), () => {});
};

// The element keeps the Markdown as its text; the equation is drawn over it in a shadow root, out of reach of the editors' styles and text search.
function showMath(element, raw) {
  element.textContent = raw;
  withView(({ renderMath }) => { if (element.textContent === raw) renderMath(element, raw); });
}

export function showPreviewMath(preview) {
  for (const element of preview.querySelectorAll('[data-math]')) showMath(element, element.textContent);
}

function mathNodeView({ node, editor, getPos }) {
  let current = node;
  let session = null;
  const dom = document.createElement(node.type.name === 'mathBlock' ? 'div' : 'span');
  dom.className = node.type.name === 'mathBlock' ? 'math-block' : 'math-inline';
  dom.contentEditable = 'false';
  showMath(dom, node.attrs.raw);
  const edit = () => {
    if (!editor.isEditable || session) return;
    withView(({ openMathEditor }) => {
      if (session || !dom.isConnected) return;
      session = openMathEditor({ editor, getPos, dom, raw: current.attrs.raw, block: current.type.name === 'mathBlock', onClose: () => { session = null; } });
    });
  };
  dom.addEventListener('click', edit);
  dom.addEventListener(EDIT_EVENT, edit);
  return {
    dom,
    update(next) {
      if (next.type !== current.type) return false;
      if (next.attrs.raw !== current.attrs.raw) showMath(dom, next.attrs.raw);
      current = next;
      return true;
    },
    selectNode: () => dom.classList.add('ProseMirror-selectednode'),
    deselectNode: () => dom.classList.remove('ProseMirror-selectednode'),
    ignoreMutation: () => true,
    destroy: () => session?.destroy(),
  };
}

// ==> Section 3 - Nodes <==
const rawAttribute = { default: '', parseHTML: element => element.textContent, renderHTML: () => ({}) };

export const MathInline = Node.create({
  name: 'mathInline',
  group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes: () => ({ raw: rawAttribute }),
  parseHTML: () => [{ tag: 'span[data-math]' }],
  renderHTML: ({ node, HTMLAttributes }) => ['span', mergeAttributes(HTMLAttributes, { class: 'math-inline', 'data-math': '' }), node.attrs.raw],
  renderText: ({ node }) => node.attrs.raw,
  parseMarkdown: (token, helpers) => helpers.createNode('mathInline', { raw: token.raw }),
  renderMarkdown: node => node.attrs.raw,
  markdownTokenizer: {
    name: 'mathInline', level: 'inline', start: source => source.search(/(?<![\d$\\])\$/),
    tokenize(source) {
      const raw = source[0] === '$' ? matchInlineMath(source) : null;
      return raw ? { type: 'mathInline', raw } : undefined;
    },
  },
  addNodeView: () => mathNodeView,
  addKeyboardShortcuts() { return { Enter: enterOpensEditor(this.name) }; },
  addInputRules() {
    return [new InputRule({
      find: text => {
        const match = new RegExp(`(?<![\\d$\\\\])\\$(?![\\s$])${CONTENT}(?<!\\s)\\$$`).exec(text);
        return match && matchInlineMath(match[0]) ? { index: match.index, text: match[0] } : null;
      },
      handler: ({ state, range, match }) => {
        // An atom before the caret counts as its whole Markdown, which puts the range off: its own dollar sign isn't an opening one.
        if (state.doc.textBetween(range.from, range.to) !== match[0].slice(0, range.to - range.from)) return null;
        const $from = state.doc.resolve(range.from);
        const { code } = state.schema.marks;
        if ($from.parent.type.spec.code || $from.marks().some(mark => mark.type === code)) return null;
        state.tr.replaceWith(range.from, range.to, this.type.create({ raw: match[0] }, null, $from.marks()));
      },
    })];
  },
});

export const MathBlock = Node.create({
  name: 'mathBlock',
  group: 'block', atom: true, selectable: true,
  addAttributes: () => ({ raw: rawAttribute, tightBefore: { default: false, rendered: false }, tightAfter: { default: false, rendered: false } }),
  parseHTML: () => [{ tag: 'div[data-math]', priority: 100 }],
  renderHTML: ({ node, HTMLAttributes }) => ['div', mergeAttributes(HTMLAttributes, { class: 'math-block', 'data-math': '' }), node.attrs.raw],
  renderText: ({ node }) => node.attrs.raw,
  parseMarkdown: (token, helpers) => helpers.createNode('mathBlock', { raw: token.raw.trimEnd(), tightBefore: Boolean(token.tightBefore), tightAfter: Boolean(token.tightAfter) }),
  renderMarkdown: node => node.attrs.raw,
  markdownTokenizer: {
    name: 'mathBlock', level: 'block',
    // Marked asks with the whole rest of the document; only the paragraph at hand matters.
    start(source) {
      const end = source.indexOf('\n\n');
      const at = (end < 0 ? source : source.slice(0, end)).search(/\n {0,3}\$\$(?!\$)/);
      return at < 0 ? -1 : at + 1;
    },
    tokenize(source) {
      const match = MATH_BLOCK.exec(source);
      return match && match[1].trim() ? { type: 'mathBlock', raw: match[0] } : undefined;
    },
  },
  addNodeView: () => mathNodeView,
  addKeyboardShortcuts() { return { Enter: enterOpensEditor(this.name) }; },
  addInputRules() {
    return [new InputRule({
      find: /^\$\$\s$/,
      handler: ({ state, range }) => {
        const $start = state.doc.resolve(range.from);
        const index = $start.index(-1);
        if ($start.parent.type.name !== 'paragraph' || !$start.node(-1).canReplaceWith(index, index + 1, this.type)) return null;
        const at = $start.before();
        state.tr.replaceWith(at, $start.after(), this.type.create({ raw: '$$\n\n$$' }));
        state.tr.setSelection(NodeSelection.create(state.tr.doc, at));
        requestAnimationFrame(() => this.editor.view.nodeDOM(at)?.dispatchEvent(new CustomEvent(EDIT_EVENT)));
      },
    })];
  },
});

export function insertMathBlock(editor, options) {
  return insertEditableBlock(editor, editor.schema.nodes.mathBlock.create({ raw: '$$\n\n$$' }), options);
}
