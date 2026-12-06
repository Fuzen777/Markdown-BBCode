// ==> Section 1 - Native HTML Toggle Block (<details><summary>) <==
import { InputRule, Node, mergeAttributes } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { matchOpeningFence, isClosingFence } from './code-fence.js';

export const toggleExpandPluginKey = new PluginKey('toggleExpand');

function isEmptyBodyContent(node) {
  return node.childCount === 2
    && node.child(1).type.name === 'paragraph'
    && node.child(1).content.size === 0;
}

function findMatchingDetailsClose(source, searchFrom) {
  let depth = 1;
  let pos = searchFrom;
  let lineStart = searchFrom === 0 || source[searchFrom - 1] === '\n';

  while (pos < source.length) {
    if (lineStart) {
      const lineEnd = source.indexOf('\n', pos);
      const line = source.slice(pos, lineEnd < 0 ? source.length : lineEnd);
      const fence = matchOpeningFence(line);
      if (fence) {
        let cursor = lineEnd < 0 ? source.length : lineEnd + 1;
        while (cursor < source.length) {
          const nextEnd = source.indexOf('\n', cursor);
          const nextLine = source.slice(cursor, nextEnd < 0 ? source.length : nextEnd);
          cursor = nextEnd < 0 ? source.length : nextEnd + 1;
          if (isClosingFence(nextLine, fence.char, fence.length)) break;
        }
        pos = cursor;
        lineStart = true;
        continue;
      }
    }

    const ch = source[pos];
    if (ch === '\\') {
      pos += 2;
      lineStart = false;
      continue;
    }
    if (ch === '`') {
      let runEnd = pos + 1;
      while (runEnd < source.length && source[runEnd] === '`') runEnd++;
      const runLen = runEnd - pos;
      let scan = runEnd;
      let foundClose = -1;
      while (scan < source.length) {
        if (source[scan] === '`') {
          let closeEnd = scan + 1;
          while (closeEnd < source.length && source[closeEnd] === '`') closeEnd++;
          if (closeEnd - scan === runLen) { foundClose = closeEnd; break; }
          scan = closeEnd;
        } else {
          scan++;
        }
      }
      pos = foundClose >= 0 ? foundClose : runEnd;
      lineStart = pos > 0 && source[pos - 1] === '\n';
      continue;
    }

    if (ch === '<') {
      const rest = source.slice(pos);
      const nestedOpen = rest.match(/^<details(?:\s+[^>]*?)?>/i);
      if (nestedOpen) {
        depth++;
        pos += nestedOpen[0].length;
        lineStart = pos > 0 && source[pos - 1] === '\n';
        continue;
      }
      const closeTag = rest.match(/^<\/details\s*>/i);
      if (closeTag && --depth === 0) {
        let rawEnd = pos + closeTag[0].length;
        while (rawEnd < source.length && (source[rawEnd] === ' ' || source[rawEnd] === '\t')) rawEnd++;
        if (source[rawEnd] === '\n') rawEnd++;
        return { closeStart: pos, rawEnd };
      }
    }

    lineStart = ch === '\n';
    pos++;
  }
  return null;
}

export const ToggleSummary = Node.create({
  name: 'toggleSummary',
  content: 'inline*',
  defining: true,
  isolating: true,
  addAttributes: () => ({
    headingLevel: { default: 0 },
  }),
  parseHTML: () => [{
    tag: 'summary',
    contentElement: element => element.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6') || element,
    getAttrs: element => {
      const attrLevel = Number(element.dataset?.headingLevel);
      if (attrLevel >= 1 && attrLevel <= 6) return { headingLevel: attrLevel };
      const heading = element.querySelector(':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6');
      if (heading) return { headingLevel: Number(heading.tagName.slice(1)) || 0 };
      return { headingLevel: 0 };
    },
  }],
  renderHTML: ({ node, HTMLAttributes }) => {
    const level = Number(node.attrs.headingLevel) || 0;
    const attrs = mergeAttributes(HTMLAttributes, {
      class: 'toggle-summary',
      ...(level > 0 ? { 'data-heading-level': String(level) } : {}),
    });
    if (level > 0) return ['summary', attrs, [`h${level}`, {}, 0]];
    return ['summary', attrs, 0];
  },
  renderMarkdown: (node, helpers) => {
    const text = helpers.renderChildren(node.content || []);
    const level = Number(node.attrs?.headingLevel) || 0;
    return level > 0 ? `<h${level}>${text}</h${level}>` : text;
  },
});

export const ToggleBlock = Node.create({
  name: 'toggleBlock',
  group: 'block',
  content: 'toggleSummary block+',
  defining: true,

  addAttributes: () => ({
    open: { default: false },
  }),

  parseHTML: () => [{
    tag: 'details:not([data-callout])',
    getAttrs: element => ({ open: element.hasAttribute('open') }),
  }],

  renderHTML({ node, HTMLAttributes }) {
    return [
      'details',
      mergeAttributes(HTMLAttributes, {
        'data-toggle-block': '',
        class: 'toggle-block',
        ...(node.attrs.open ? { open: '' } : {}),
      }),
      0,
    ];
  },

  parseMarkdown(token, helpers) {
    const summaryContent = token.summaryTokens?.length ? helpers.parseInline(token.summaryTokens) : [];
    const headingLevel = Number(token.headingLevel) || 0;
    const summary = {
      type: 'toggleSummary',
      ...(headingLevel > 0 ? { attrs: { headingLevel } } : {}),
      ...(summaryContent.length ? { content: summaryContent } : {}),
    };
    const parsedBody = token.tokens?.length ? helpers.parseChildren(token.tokens) : [];
    const body = parsedBody.length ? parsedBody : [{ type: 'paragraph' }];
    return helpers.createNode('toggleBlock', { open: Boolean(token.open) }, [summary, ...body]);
  },

  renderMarkdown(node, helpers) {
    const children = node.content || [];
    const summaryNode = children[0]?.type === 'toggleSummary' ? children[0] : null;
    const bodyNodes = summaryNode ? children.slice(1) : children;
    const summaryText = summaryNode ? helpers.renderChildren(summaryNode.content || []) : '';
    const headingLevel = Number(summaryNode?.attrs?.headingLevel) || 0;
    const summaryMd = headingLevel > 0 ? `<h${headingLevel}>${summaryText}</h${headingLevel}>` : summaryText;
    const hasOnlyEmptyParagraph = bodyNodes.length === 1
      && bodyNodes[0]?.type === 'paragraph'
      && (!bodyNodes[0]?.content || bodyNodes[0].content.length === 0);
    const bodyMd = !hasOnlyEmptyParagraph && bodyNodes.length ? helpers.renderChildren(bodyNodes, '\n\n') : '';
    const openAttr = node.attrs?.open ? ' open' : '';
    const bodyPart = bodyMd ? `\n\n${bodyMd}\n\n` : '\n';
    return `<details${openAttr}>\n<summary>${summaryMd}</summary>${bodyPart}</details>`;
  },

  markdownTokenizer: {
    name: 'toggleBlock',
    level: 'block',
    start: source => source.search(/^ {0,3}<details(?:\s+[^>]*?)?>/im),
    tokenize(source, tokens, lexer) {
      const opening = source.match(/^ {0,3}<details(?:\s+(open)(?:=(?:"[^"]*"|'[^']*'|[^\s>]*))?)?\s*>/i);
      if (!opening) return;
      const closing = findMatchingDetailsClose(source, opening[0].length);
      if (!closing) return;

      const inner = source.slice(opening[0].length, closing.closeStart);
      const summaryMatch = inner.match(/^\s*<summary\s*>([\s\S]*?)<\/summary\s*>(?:[ \t]*(?:\n|$))?/i);
      const summaryRaw = summaryMatch ? summaryMatch[1].trim() : '';
      const headingMatch = summaryRaw.match(/^<h([1-6])(?:\s[^>]*)?>([\s\S]*?)<\/h\1\s*>$/i);
      const headingLevel = headingMatch ? Number(headingMatch[1]) : 0;
      const summaryText = headingMatch ? headingMatch[2].trim() : summaryRaw;
      const bodyRaw = (summaryMatch ? inner.slice(summaryMatch[0].length) : inner)
        .replace(/^\r?\n+/, '')
        .replace(/\r?\n+$/, '');

      return {
        type: 'toggleBlock',
        raw: source.slice(0, closing.rawEnd),
        open: Boolean(opening[1]),
        headingLevel,
        summaryTokens: summaryText ? lexer.inlineTokens(summaryText) : [],
        tokens: bodyRaw ? lexer.blockTokens(bodyRaw) : [],
      };
    },
  },

  addCommands() {
    return {
      setToggleBlock: () => ({ state, tr, dispatch }) => {
        const { $from } = tr.selection;
        const schema = state.schema;
        const toggleType = schema.nodes.toggleBlock;
        const summaryType = schema.nodes.toggleSummary;
        const paraType = schema.nodes.paragraph;
        if (!toggleType || !summaryType || !paraType) return false;
        if ($from.parent.type === summaryType) return false;
        const blockPos = $from.before();
        const blockNode = $from.parent;
        if (!$from.node(-1).canReplaceWith($from.index(-1), $from.indexAfter(-1), toggleType)) return false;
        if (!dispatch) return true;
        const headingLevel = blockNode.type.name === 'heading' ? (Number(blockNode.attrs?.level) || 0) : 0;
        const summary = summaryType.create(
          headingLevel > 0 ? { headingLevel } : null,
          blockNode.isTextblock && blockNode.content.size ? blockNode.content : undefined,
        );
        const toggle = toggleType.create({ open: false }, [summary, paraType.create()]);
        tr.replaceWith(blockPos, blockPos + blockNode.nodeSize, toggle);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(blockPos + 2, tr.doc.content.size)), 1));
        return true;
      },
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: /^(#{1,6})\s$/,
        handler: ({ state, range, match }) => {
          const $start = state.tr.doc.resolve(range.from);
          if ($start.parent.type.name !== 'toggleSummary') return null;
          const level = match[1].length;
          state.tr.delete(range.from, range.to);
          const $pos = state.tr.selection.$from;
          state.tr.setNodeMarkup($pos.before(), undefined, { ...$pos.parent.attrs, headingLevel: level });
        },
      }),
    ];
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: toggleExpandPluginKey,
        state: {
          init: () => null,
          apply: tr => tr.getMeta(toggleExpandPluginKey) ?? null,
        },
      }),
    ];
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state, view } = editor;
        const { $from, $to } = state.selection;
        if ($from.parent.type.name === 'toggleSummary' && $from.sameParent($to)) {
          const toggleDepth = $from.depth - 1;
          const togglePos = $from.before(toggleDepth);
          const toggleNode = $from.node(toggleDepth);
          const summaryPos = $from.before();
          const tr = state.tr;
          let firstBodyPos = summaryPos + $from.parent.nodeSize;
          if ($from.parentOffset > 0 || $from.parent.content.size === 0) {
            const schema = state.schema;
            const summaryBefore = $from.parent.content.cut(0, $from.parentOffset);
            const summaryAfter = $to.parent.content.cut($to.parentOffset);
            const newSummary = schema.nodes.toggleSummary.create($from.parent.attrs, summaryBefore.size ? summaryBefore : undefined);
            tr.replaceWith(summaryPos, summaryPos + $from.parent.nodeSize, newSummary);
            firstBodyPos = summaryPos + newSummary.nodeSize;
            const firstBody = toggleNode.child(1);
            const replaceEmptyFirst = toggleNode.childCount === 2 && firstBody.type.name === 'paragraph' && firstBody.content.size === 0;
            if (replaceEmptyFirst) {
              tr.replaceWith(firstBodyPos, firstBodyPos + firstBody.nodeSize, schema.nodes.paragraph.create(null, summaryAfter.size ? summaryAfter : undefined));
            } else if (summaryAfter.size) {
              tr.insert(firstBodyPos, schema.nodes.paragraph.create(null, summaryAfter));
            }
          }
          tr.setMeta(toggleExpandPluginKey, togglePos);
          tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(firstBodyPos + 1, tr.doc.content.size)), 1));
          view.dispatch(tr.scrollIntoView());
          return true;
        }
        if ($from.sameParent($to) && $from.parentOffset === $to.parentOffset && $from.depth >= 2) {
          const toggleDepth = $from.depth - 1;
          const toggleNode = $from.node(toggleDepth);
          if (
            toggleNode.type.name === 'toggleBlock'
            && $from.parent.type.name === 'paragraph'
            && $from.parent.content.size === 0
            && $from.index(toggleDepth) === toggleNode.childCount - 1
          ) {
            const togglePos = $from.before(toggleDepth);
            const afterTogglePos = togglePos + toggleNode.nodeSize;
            const tr = state.tr;
            if (toggleNode.childCount > 2) {
              const emptyParaPos = $from.before();
              tr.delete(emptyParaPos, emptyParaPos + $from.parent.nodeSize);
              const mappedAfter = tr.mapping.map(afterTogglePos);
              tr.insert(mappedAfter, state.schema.nodes.paragraph.create());
              tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(mappedAfter + 1, tr.doc.content.size)), 1));
            } else {
              tr.insert(afterTogglePos, state.schema.nodes.paragraph.create());
              tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(afterTogglePos + 1, tr.doc.content.size)), 1));
            }
            view.dispatch(tr.scrollIntoView());
            return true;
          }
        }
        return false;
      },
      Backspace: ({ editor }) => {
        const { state, view } = editor;
        const { $from, empty } = state.selection;
        if (!empty || $from.parent.type.name !== 'toggleSummary' || $from.parentOffset !== 0) return false;
        if (Number($from.parent.attrs?.headingLevel) > 0) {
          view.dispatch(state.tr.setNodeMarkup($from.before(), undefined, { ...$from.parent.attrs, headingLevel: 0 }).scrollIntoView());
          return true;
        }
        const toggleDepth = $from.depth - 1;
        const togglePos = $from.before(toggleDepth);
        const toggleNode = $from.node(toggleDepth);
        const schema = state.schema;
        const nodes = [];
        nodes.push(schema.nodes.paragraph.create(null, $from.parent.content.size ? $from.parent.content : undefined));
        if (!isEmptyBodyContent(toggleNode)) {
          for (let i = 1; i < toggleNode.childCount; i++) nodes.push(toggleNode.child(i));
        }
        const tr = state.tr.replaceWith(togglePos, togglePos + toggleNode.nodeSize, nodes);
        tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(togglePos + 1, tr.doc.content.size)), 1));
        view.dispatch(tr.scrollIntoView());
        return true;
      },
    };
  },

  addNodeView() {
    return ({ node, getPos, editor }) => {
      let currentNode = node;
      const shouldAutoExpand = targetNode => {
        const state = editor?.view ? editor.state : null;
        if (!state) return false;
        const expandedMeta = toggleExpandPluginKey.getState(state);
        if (typeof expandedMeta === 'number' && state.doc.nodeAt(expandedMeta) === targetNode) return true;
        const $from = state.selection.$from;
        for (let d = $from.depth; d >= 1; d--) {
          if ($from.node(d) === targetNode) {
            const firstBodyStart = $from.before(d) + 1 + targetNode.firstChild.nodeSize;
            if ($from.pos >= firstBodyStart) return true;
          }
        }
        return false;
      };
      let expanded = Boolean(node.attrs.open) || isEmptyBodyContent(node) || shouldAutoExpand(node);

      const container = document.createElement('div');
      container.className = 'toggle-block';
      container.dataset.toggleBlock = '';

      const chevron = document.createElement('button');
      chevron.type = 'button';
      chevron.className = 'toggle-chevron';
      chevron.contentEditable = 'false';
      chevron.setAttribute('aria-label', 'Toggle Section');
      const chevronIcon = document.createElement('span');
      chevronIcon.className = 'material-icon';
      chevronIcon.setAttribute('aria-hidden', 'true');
      chevronIcon.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg" height="24" viewBox="0 -960 960 960" width="24"><path d="M504-480 348-636q-11-11-11-28t11-28q11-11 28-11t28 11l184 184q6 6 8.5 13t2.5 15q0 8-2.5 15t-8.5 13L404-268q-11 11-28 11t-28-11q-11-11-11-28t11-28l156-156Z"/></svg>';
      chevron.append(chevronIcon);

      const bodyWrap = document.createElement('div');
      bodyWrap.className = 'toggle-content';

      const syncDisplay = () => {
        const headingLevel = Number(currentNode.firstChild?.attrs?.headingLevel) || 0;
        container.dataset.headingLevel = String(headingLevel);
        container.dataset.open = String(expanded);
        chevron.setAttribute('aria-expanded', String(expanded));
      };

      chevron.onmousedown = event => event.preventDefault();
      chevron.onclick = () => {
        expanded = !expanded;
        syncDisplay();
      };

      container.append(chevron, bodyWrap);
      syncDisplay();

      return {
        dom: container,
        contentDOM: bodyWrap,
        stopEvent: event => chevron.contains(event.target),
        ignoreMutation: mutation => chevron.contains(mutation.target) || (mutation.type === 'attributes' && mutation.target === container && ['data-open', 'data-heading-level'].includes(mutation.attributeName)),
        update(updatedNode) {
          if (updatedNode.type !== node.type) return false;
          const prevOpen = currentNode.attrs.open;
          currentNode = updatedNode;
          if (prevOpen !== updatedNode.attrs.open) expanded = Boolean(updatedNode.attrs.open);
          if (shouldAutoExpand(updatedNode)) expanded = true;
          if (typeof getPos === 'function') {
            const pos = getPos();
            if (typeof pos === 'number') {
              const sel = editor.state.selection;
              const expandedMeta = toggleExpandPluginKey.getState(editor.state);
              const firstBodyStart = pos + 1 + updatedNode.firstChild.nodeSize;
              const nodeEnd = pos + updatedNode.nodeSize;
              if (expandedMeta === pos || (sel.$from.pos >= firstBodyStart && sel.$from.pos < nodeEnd)) {
                expanded = true;
              }
            }
          }
          syncDisplay();
          return true;
        },
      };
    };
  },
});
