// ==> Section 1 - Mermaid Blocks <==
// A ```mermaid code block shows as its diagram; its code appears while the caret is in it, or when it can't be drawn. Mermaid itself
// loads with src/mermaid-diagram.js at the first diagram. Node-safe to import.
import { Plugin, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

export const MERMAID_WARNING = 'Mermaid diagrams have no BBCode tag; their code was exported as a code block.';
export const NEW_DIAGRAM_SOURCE = 'flowchart LR\n  A[Start] --> B{Choice}\n  B -->|Yes| C[Done]\n  B -->|No| A';

export function isMermaidBlock(node) {
  return (node?.type?.name || node?.type) === 'codeBlock' && /^mermaid\b/i.test(node.attrs?.language || '');
}

let drawing = null;
let loading = null;

function showDiagram(diagram, source) {
  diagram.diagramSource = source;
  if (drawing) { drawing.draw(diagram); return; }
  loading ??= import('./mermaid-diagram.js').then(module => { drawing = module; }, error => { loading = null; throw error; });
  loading.then(() => drawing.draw(diagram), () => {});
}

function createDiagram() {
  const diagram = document.createElement('div');
  diagram.className = 'mermaid-diagram';
  diagram.contentEditable = 'false';
  return diagram;
}

// ==> Section 2 - Visual <==
export function mermaidNodeView({ node, editor, getPos }) {
  // Other code blocks keep their ordinary rendering.
  if (!isMermaidBlock(node)) return undefined;
  const dom = document.createElement('div');
  dom.className = 'mermaid-block';
  const diagram = createDiagram();
  const pre = document.createElement('pre');
  const contentDOM = document.createElement('code');
  for (const element of [pre, contentDOM]) element.spellcheck = false;
  pre.append(contentDOM);
  dom.append(diagram, pre);
  let current = node;
  let timer = null;
  showDiagram(diagram, node.textContent);
  diagram.addEventListener('mousedown', event => {
    if (event.button !== 0 || event.target.closest('button')) return;
    event.preventDefault();
    if (!editor.isEditable) return;
    const { state } = editor.view;
    editor.view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, getPos() + 1)));
    editor.view.focus();
  });
  return {
    dom,
    contentDOM,
    update(next) {
      if (next.type !== current.type || next.attrs.language !== current.attrs.language) return false;
      if (next.textContent !== current.textContent) {
        clearTimeout(timer);
        timer = setTimeout(() => showDiagram(diagram, current.textContent), 200);
      }
      current = next;
      return true;
    },
    stopEvent: event => diagram.contains(event.target),
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy: () => clearTimeout(timer),
  };
}

export function mermaidPlugin() {
  return new Plugin({
    props: {
      decorations({ doc, selection }) {
        const { $from, $to } = selection;
        if (!$from.sameParent($to) || !isMermaidBlock($from.parent)) return null;
        return DecorationSet.create(doc, [Decoration.node($from.before(), $from.after(), { class: 'is-editing' })]);
      },
      // Hidden code can't take the caret, so the arrow keys step into it here.
      handleKeyDown(view, event) {
        const direction = { ArrowUp: -1, ArrowLeft: -1, ArrowDown: 1, ArrowRight: 1 }[event.key];
        const { state } = view;
        const { $head, empty } = state.selection;
        if (!direction || !empty || !$head.depth || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return false;
        if (!view.endOfTextblock(event.key.slice(5).toLowerCase())) return false;
        const edge = direction > 0 ? $head.after() : $head.before();
        const $edge = state.doc.resolve(edge);
        if (!isMermaidBlock(direction > 0 ? $edge.nodeAfter : $edge.nodeBefore)) return false;
        view.dispatch(state.tr.setSelection(TextSelection.create(state.doc, edge + direction)).scrollIntoView());
        return true;
      },
    },
  });
}

// ==> Section 3 - Hybrid Previews <==
export function showPreviewDiagrams(preview) {
  for (const code of preview.querySelectorAll('pre > code[class*="language-mermaid" i]')) {
    const block = document.createElement('div');
    block.className = 'mermaid-block';
    const diagram = createDiagram();
    const pre = code.parentElement;
    pre.replaceWith(block);
    block.append(diagram, pre);
    showDiagram(diagram, code.textContent);
  }
}
