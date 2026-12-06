// ==> Section 1 - Obsidian Callout Syntax <==
import { Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';

export const calloutExpandPluginKey = new PluginKey('calloutExpand');

export function calloutTitle(attributes) {
  return attributes.title || String(attributes.type || 'note').replaceAll('-', ' ').replace(/\b\w/g, character => character.toUpperCase());
}

export const STANDARD_CALLOUT_TYPES = [
  { value: 'note', label: 'Note', tone: 'info', aliases: ['callout'] },
  { value: 'info', label: 'Info', tone: 'info', aliases: ['information'] },
  { value: 'tip', label: 'Tip', tone: 'success', aliases: ['hint'] },
  { value: 'success', label: 'Success', tone: 'success', aliases: ['check', 'done'] },
  { value: 'warning', label: 'Warning', tone: 'warning', aliases: ['warn', 'attention'] },
  { value: 'caution', label: 'Caution', tone: 'warning', aliases: ['careful'] },
  { value: 'danger', label: 'Danger', tone: 'error', aliases: ['critical'] },
  { value: 'error', label: 'Error', tone: 'error', aliases: ['fail', 'failure', 'bug'] },
  { value: 'abstract', label: 'Abstract', tone: 'info', aliases: ['summary', 'tldr'] },
  { value: 'quote', label: 'Quote', tone: 'neutral', aliases: ['cite'] },
  { value: 'example', label: 'Example', tone: 'neutral', aliases: ['demo'] },
];

export const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes: () => ({ type: { default: 'note' }, title: { default: '' }, fold: { default: null } }),
  parseHTML: () => [{ tag: '[data-callout]', contentElement: '[data-callout-body]', getAttrs: element => ({ type: element.dataset.callout, title: element.dataset.calloutTitle || '', fold: element.dataset.calloutFold || null }) }],
  renderHTML({ node, HTMLAttributes }) {
    const attributes = mergeAttributes(HTMLAttributes, { 'data-callout': node.attrs.type, 'data-callout-title': node.attrs.title, 'data-callout-fold': node.attrs.fold || '', class: 'callout' });
    const body = ['div', { 'data-callout-body': '' }, 0];
    if (node.attrs.fold) return ['details', { ...attributes, ...(node.attrs.fold === '+' ? { open: '' } : {}) }, ['summary', { class: 'callout-title' }, calloutTitle(node.attrs)], body];
    return ['aside', attributes, ['div', { class: 'callout-title' }, calloutTitle(node.attrs)], body];
  },
  parseMarkdown: (token, helpers) => helpers.createNode('callout', { type: token.calloutType, title: token.title, fold: token.fold }, helpers.parseChildren(token.tokens)),
  renderMarkdown(node, helpers) {
    const attributes = node.attrs || {};
    const heading = `> [!${attributes.type || 'note'}]${attributes.fold || ''}${attributes.title ? ' ' + attributes.title : ''}`;
    const body = helpers.renderChildren(node, '\n\n');
    return heading + (body ? '\n' + body.split('\n').map(line => '> ' + line).join('\n') : '');
  },
  markdownTokenizer: {
    name: 'callout', level: 'block', start: source => source.search(/^ {0,3}>[ \t]?\[![\w-]+\]/m),
    tokenize(source, tokens, lexer) {
      const opening = source.match(/^ {0,3}>[ \t]?\[!([\w-]+)\]([+-])?(?:[ \t]+([^\n]*))?(?:\n|$)/);
      if (!opening) return;
      let raw = opening[0];
      const lines = [];
      let remaining = source.slice(raw.length);
      while (remaining) {
        const line = remaining.match(/^ {0,3}>[ \t]?([^\n]*)(?:\n|$)/);
        if (!line) break;
        raw += line[0];
        lines.push(line[1]);
        remaining = remaining.slice(line[0].length);
      }
      return { type: 'callout', raw, calloutType: opening[1], title: opening[3]?.trimEnd() || '', fold: opening[2] || null, tokens: lexer.blockTokens(lines.join('\n')) };
    },
  },

  // ==> Section 2 - Editable Callout Header <==
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: calloutExpandPluginKey,
        state: {
          init: () => null,
          apply: tr => tr.getMeta(calloutExpandPluginKey) ?? null,
        },
      }),
    ];
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      let currentNode = node;
      const shouldAutoExpand = targetNode => {
        const state = editor?.view ? editor.state : null;
        if (!state) return false;
        const expandedMeta = calloutExpandPluginKey.getState(state);
        if (typeof expandedMeta === 'number' && state.doc.nodeAt(expandedMeta) === targetNode) return true;
        const $from = state.selection.$from;
        for (let d = $from.depth; d >= 1; d--) {
          if ($from.node(d) === targetNode) return true;
        }
        return false;
      };
      let expanded = node.attrs.fold !== '-' || shouldAutoExpand(node);
      const container = document.createElement('aside');
      container.className = 'callout';
      const header = document.createElement('div');
      header.className = 'callout-title';
      header.contentEditable = 'false';
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.setAttribute('aria-label', 'Toggle Callout');
      const title = document.createElement('input');
      title.type = 'text';
      title.setAttribute('aria-label', 'Callout Title');
      const typeSelect = document.createElement('select');
      typeSelect.className = 'callout-type-select';
      typeSelect.setAttribute('aria-label', 'Callout Type');
      for (const { value, label } of STANDARD_CALLOUT_TYPES) typeSelect.add(new Option(label, value));
      const foldSelect = document.createElement('select');
      foldSelect.className = 'callout-fold-select';
      foldSelect.setAttribute('aria-label', 'Callout Folding');
      for (const [value, label] of [['', 'Fixed'], ['+', 'Open (+)'], ['-', 'Collapsed (-)']]) foldSelect.add(new Option(label, value));
      const body = document.createElement('div');
      body.dataset.calloutBody = '';
      const updateDisplay = () => {
        const calloutType = currentNode.attrs.type || 'note';
        container.dataset.callout = calloutType;
        if (title.value !== currentNode.attrs.title) title.value = currentNode.attrs.title;
        title.placeholder = calloutTitle({ ...currentNode.attrs, title: '' });
        title.readOnly = !editor.isEditable;
        for (const option of typeSelect.querySelectorAll('[data-custom]')) option.remove();
        if (!STANDARD_CALLOUT_TYPES.some(({ value }) => value === calloutType)) {
          const customOption = new Option(calloutTitle({ type: calloutType }), calloutType);
          customOption.dataset.custom = 'true';
          typeSelect.add(customOption);
        }
        typeSelect.value = calloutType;
        typeSelect.disabled = !editor.isEditable;
        foldSelect.value = currentNode.attrs.fold || '';
        foldSelect.disabled = !editor.isEditable;
        toggle.hidden = !currentNode.attrs.fold;
        body.hidden = !expanded;
        toggle.textContent = body.hidden ? '▸' : '▾';
        toggle.setAttribute('aria-expanded', String(!body.hidden));
      };
      toggle.onclick = () => {
        expanded = !expanded;
        body.hidden = !expanded;
        toggle.textContent = body.hidden ? '▸' : '▾';
        toggle.setAttribute('aria-expanded', String(!body.hidden));
      };
      title.oninput = () => {
        if (!editor.isEditable || typeof getPos !== 'function') return;
        const position = getPos();
        if (typeof position === 'number') editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, title: title.value.replace(/[\r\n]/g, ' ') }));
      };
      typeSelect.onchange = () => {
        if (!editor.isEditable || typeof getPos !== 'function') return;
        const position = getPos();
        if (typeof position === 'number') editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, type: typeSelect.value }));
      };
      foldSelect.onchange = () => {
        if (!editor.isEditable || typeof getPos !== 'function') return;
        const nextFold = foldSelect.value || null;
        expanded = nextFold !== '-';
        const position = getPos();
        if (typeof position === 'number') editor.view.dispatch(editor.state.tr.setNodeMarkup(position, undefined, { ...currentNode.attrs, fold: nextFold }));
      };
      header.append(toggle, title, typeSelect, foldSelect);
      container.append(header, body);
      updateDisplay();
      return {
        dom: container, contentDOM: body,
        stopEvent: event => header.contains(event.target),
        ignoreMutation: mutation => (mutation.type === 'attributes' && mutation.target === body && mutation.attributeName === 'hidden') || (!body.contains(mutation.target) && mutation.type !== 'selection'),
        update(updatedNode) {
          if (updatedNode.type !== node.type) return false;
          if (currentNode.attrs.fold !== updatedNode.attrs.fold) expanded = updatedNode.attrs.fold !== '-';
          currentNode = updatedNode;
          if (shouldAutoExpand(updatedNode)) expanded = true;
          if (typeof getPos === 'function') {
            const pos = getPos();
            if (typeof pos === 'number') {
              const sel = editor.state.selection;
              const expandedMeta = calloutExpandPluginKey.getState(editor.state);
              if (expandedMeta === pos || (sel.$from.pos > pos && sel.$from.pos < pos + updatedNode.nodeSize)) {
                expanded = true;
              }
            }
          }
          updateDisplay();
          return true;
        },
      };
    };
  },
});
