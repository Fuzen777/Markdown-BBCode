// ==> Section 1 - Drawing <==
// Lazy chunk for src/math.js: KaTeX, its fonts and stylesheet, and the popover that edits an equation.
import katex from 'katex';
import 'katex/dist/katex.min.css';
import katexStyles from 'katex/dist/katex.min.css?inline';
import { NodeSelection, TextSelection } from '@tiptap/pm/state';

const sheet = new CSSStyleSheet();
sheet.replaceSync(`${katexStyles}
.katex-display { margin: 0; }
.math-problem { font: 13px/1.5 var(--font-mono); color: var(--error-text); white-space: pre-wrap; }
.math-empty { color: var(--muted); }`);

function splitMath(raw, block) {
  const [, opening, tex, closing] = (block ? /^( {0,3}\$\$[ \t]*\n?)([^]*?)(\n?[ \t]*\$\$)$/ : /^(\$\$?)([^]*?)(\1)$/).exec(raw) || ['', '', raw, ''];
  return { opening, tex, closing };
}

export function renderMath(element, raw) {
  const block = element.matches('.math-block');
  const { opening, tex } = splitMath(raw, block);
  const root = element.shadowRoot || element.attachShadow({ mode: 'open' });
  root.adoptedStyleSheets = [sheet];
  const drawing = document.createElement('span');
  delete element.dataset.tooltip;
  if (!tex.trim()) {
    drawing.className = 'math-empty';
    drawing.textContent = 'Empty Equation';
  } else {
    try {
      katex.render(tex, drawing, { displayMode: opening.includes('$$'), throwOnError: true, trust: false, strict: 'ignore' });
    } catch (error) {
      drawing.className = 'math-problem';
      drawing.textContent = raw;
      element.dataset.tooltip = String(error?.message || error).replace(/^KaTeX parse error: /, '');
    }
  }
  root.replaceChildren(drawing);
}

// ==> Section 2 - Editing <==
// Each change goes into the document at once, so the equation itself is the preview and autosave never misses one.
export function openMathEditor({ editor, getPos, dom, raw, block, onClose }) {
  let { opening, closing } = splitMath(raw, block);
  let closed = false;
  const box = document.createElement('div');
  box.className = 'math-editor';
  const input = document.createElement('textarea');
  input.value = splitMath(raw, block).tex;
  input.spellcheck = false;
  input.rows = 1;
  input.setAttribute('aria-label', 'LaTeX');
  input.placeholder = block ? 'E = mc^2' : 'x^2';
  box.append(input);
  document.body.append(box);

  const place = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(240, input.scrollHeight + 2)}px`;
    const target = dom.getBoundingClientRect();
    const { offsetWidth: width, offsetHeight: height } = box;
    const below = target.bottom + 6;
    box.style.left = `${Math.max(8, Math.min(block ? target.left + (target.width - width) / 2 : target.left, innerWidth - width - 8))}px`;
    box.style.top = `${below + height > innerHeight - 8 ? Math.max(8, target.top - height - 6) : below}px`;
  };

  // What Markdown can hold between the dollar signs.
  const cleaned = () => {
    const text = input.value.replace(/\r/g, '').replace(/`/g, "'");
    if (block) return text.replaceAll('$$', '').replace(/\n[ \t]*(?=\n)/g, '').replace(/^\n+|\n+$/g, '');
    return text.replace(/\s*\n\s*/g, ' ').trim().replace(/(?<!\\)\$/g, '\\$');
  };
  const store = () => {
    const position = getPos();
    const node = typeof position === 'number' ? editor.state.doc.nodeAt(position) : null;
    if (!node) return;
    const tex = cleaned();
    if (block && tex.includes('\n') && !opening.includes('\n')) { opening = '$$\n'; closing = '\n$$'; }
    const next = `${opening}${tex}${closing}`;
    if (next !== node.attrs.raw) editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...node.attrs, raw: next }));
    place();
  };
  const destroy = () => {
    if (closed) return;
    closed = true;
    box.remove();
    window.removeEventListener('resize', place);
    document.removeEventListener('scroll', place, true);
    onClose();
  };
  const close = refocus => {
    if (closed) return;
    destroy();
    const position = getPos();
    const node = typeof position === 'number' && !editor.isDestroyed ? editor.state.doc.nodeAt(position) : null;
    if (!node) return;
    const { tr } = editor.state;
    if (!splitMath(node.attrs.raw, block).tex.trim()) {
      if (block) tr.replaceWith(position, position + node.nodeSize, editor.schema.nodes.paragraph.create());
      else tr.delete(position, position + node.nodeSize);
      if (refocus) tr.setSelection(TextSelection.near(tr.doc.resolve(position + (block ? 1 : 0))));
    } else if (refocus) tr.setSelection(block ? NodeSelection.create(tr.doc, position) : TextSelection.create(tr.doc, position + node.nodeSize));
    if (tr.docChanged || tr.selectionSet) editor.view.dispatch(tr);
    if (refocus) editor.view.focus();
  };

  input.addEventListener('input', store);
  input.addEventListener('blur', () => close(false));
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape' && !(event.key === 'Enter' && (!block || event.ctrlKey))) return;
    event.preventDefault();
    event.stopPropagation();
    close(true);
  });
  window.addEventListener('resize', place);
  document.addEventListener('scroll', place, true);
  place();
  input.focus();
  input.select();
  return { destroy };
}
