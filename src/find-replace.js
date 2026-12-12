// ==> Section 1 - Search Matching And ProseMirror Highlights <==
import { Extension } from '@tiptap/core';
import { Fragment } from '@tiptap/pm/model';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { shortcutKey } from './shortcuts.js';

export const searchHighlightPluginKey = new PluginKey('searchHighlight');

export const REGEX_CHEATSHEET = [
  {
    group: 'Characters',
    items: [
      { token: '.', label: 'Any char', target: 'find' },
      { token: '\\d', label: 'Digit', target: 'find' },
      { token: '\\w', label: 'Word char', target: 'find' },
      { token: '\\s', label: 'Whitespace', target: 'find' },
      { token: '\\b', label: 'Word edge', target: 'find' },
      { token: '[a-z]', label: 'Set', wrap: ['[', ']'], cursorOffset: 1, target: 'find' },
    ],
  },
  {
    group: 'Quantifiers & Anchors',
    items: [
      { token: '+', label: '1 or more', target: 'find' },
      { token: '*', label: '0 or more', target: 'find' },
      { token: '?', label: 'Optional', target: 'find' },
      { token: '+?', label: 'Lazy 1+', target: 'find' },
      { token: '^', label: 'Line start', target: 'find' },
      { token: '$', label: 'Line end', target: 'find' },
    ],
  },
  {
    group: 'Groups & Replace',
    items: [
      { token: '()', label: 'Capture', wrap: ['(', ')'], cursorOffset: 1, target: 'find' },
      { token: '(?:)', label: 'Group', wrap: ['(?:', ')'], cursorOffset: 3, target: 'find' },
      { token: '|', label: 'Or', target: 'find' },
      { token: '\\', label: 'Escape', target: 'find' },
      { token: '$1', label: 'Group 1', target: 'replace', groupSlot: 1 },
      { token: '$2', label: 'Group 2', target: 'replace', groupSlot: 2 },
      { token: '$&', label: 'Whole match', target: 'replace' },
      { token: '\\n', label: 'Newline', target: 'replace' },
      { token: '\\t', label: 'Tab', target: 'replace' },
    ],
  },
];

export const SearchHighlight = Extension.create({
  name: 'searchHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: searchHighlightPluginKey,
        state: {
          init: () => ({ matches: [], activeIndex: -1 }),
          apply(transaction, previous, oldState, newState) {
            const meta = transaction.getMeta(searchHighlightPluginKey);
            if (meta) return meta;
            if (!transaction.docChanged || !previous.matches.length) return previous;
            return {
              matches: previous.matches
                .map(match => ({
                  ...match,
                  from: transaction.mapping.map(match.from),
                  to: transaction.mapping.map(match.to),
                  groupRanges: (match.groupRanges || [])
                    .map(gr => ({ ...gr, from: transaction.mapping.map(gr.from), to: transaction.mapping.map(gr.to) }))
                    .filter(gr => gr.from < gr.to && gr.to <= newState.doc.content.size),
                }))
                .filter(match => match.from < match.to && match.to <= newState.doc.content.size),
              activeIndex: previous.activeIndex,
            };
          },
        },
        props: {
          decorations(state) {
            const pluginState = searchHighlightPluginKey.getState(state);
            if (!pluginState?.matches.length) return DecorationSet.empty;
            const decorations = [];
            pluginState.matches.forEach((match, index) => {
              const isActive = index === pluginState.activeIndex;
              const hasGroups = Boolean(match.groupRanges?.length);
              const slices = splitMatchRanges(match.from, match.to, match.groupRanges);
              const sliced = slices.length > 1;
              for (const slice of slices) {
                decorations.push(Decoration.inline(slice.from, slice.to, {
                  class: searchSliceClasses(slice, { active: isActive, hasGroups, sliced }),
                }));
              }
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});

export function compileSearchPattern(query, { caseSensitive = false, regex = false } = {}) {
  if (!query) return { pattern: null, error: null };
  if (!regex) {
    const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return { pattern: new RegExp(escaped, caseSensitive ? 'g' : 'gi'), error: null };
  }
  try {
    return { pattern: new RegExp(query, caseSensitive ? 'gmd' : 'gimd'), error: null };
  } catch (error) {
    return { pattern: null, error: error?.message || 'Invalid regular expression.' };
  }
}

export function expandRegexReplacement(template, match, newline = '\n') {
  const source = String(template ?? '');
  const matchText = match?.matchText ?? match?.text ?? '';
  const groups = match?.groups || [];
  const namedGroups = match?.namedGroups || null;
  return source.replace(/\\([ntr\\])|\$(\$|&|<([^>]+)>|\d{1,2})/g, (token, escapeChar, dollarToken, groupName) => {
    if (escapeChar) {
      if (escapeChar === 'n') return newline;
      if (escapeChar === 't') return '\t';
      if (escapeChar === 'r') return '\r';
      return '\\';
    }
    if (dollarToken === '$') return '$';
    if (dollarToken === '&') return matchText;
    if (groupName !== undefined) return namedGroups?.[groupName] ?? '';
    const index = Number(dollarToken);
    if (index === 0) return token;
    if (index <= groups.length) return groups[index - 1] ?? '';
    if (dollarToken.length === 2) {
      const first = Number(dollarToken[0]);
      if (first >= 1 && first <= groups.length) return (groups[first - 1] ?? '') + dollarToken[1];
    }
    return '';
  });
}

export function findDetailedMatches(text, query, { caseSensitive = false, regex = false } = {}) {
  const { pattern, error } = compileSearchPattern(query, { caseSensitive, regex });
  if (!pattern || error) return { matches: [], error };
  const matches = [];
  for (const match of text.matchAll(pattern)) {
    if (!match[0].length) continue;
    const groupRanges = [];
    if (regex && match.indices) {
      for (let groupIndex = 1; groupIndex < match.indices.length; groupIndex++) {
        const span = match.indices[groupIndex];
        if (span && span[0] < span[1]) {
          groupRanges.push({ group: groupIndex, from: span[0], to: span[1] });
        }
      }
    }
    matches.push({
      from: match.index,
      to: match.index + match[0].length,
      matchText: match[0],
      groups: match.slice(1),
      namedGroups: match.groups || null,
      groupRanges,
    });
  }
  return { matches, error: null };
}

export function splitMatchRanges(from, to, groupRanges = []) {
  if (to <= from) return [];
  const groups = (groupRanges || [])
    .map(gr => ({ group: gr.group, from: Math.max(from, gr.from), to: Math.min(to, gr.to) }))
    .filter(gr => gr.to > gr.from);
  if (!groups.length) {
    return [{ from, to, group: 0, groupNumber: 0, isStart: true, isEnd: true }];
  }
  const cuts = new Set([from, to]);
  for (const gr of groups) { cuts.add(gr.from); cuts.add(gr.to); }
  const boundaries = [...cuts].sort((a, b) => a - b);
  const rawSlices = [];
  for (let index = 0; index < boundaries.length - 1; index++) {
    const sFrom = boundaries[index];
    const sTo = boundaries[index + 1];
    if (sTo <= sFrom) continue;
    let best = null;
    for (const gr of groups) {
      if (gr.from <= sFrom && gr.to >= sTo && (!best || (gr.to - gr.from) <= (best.to - best.from))) {
        best = gr;
      }
    }
    rawSlices.push({
      from: sFrom,
      to: sTo,
      group: best ? ((best.group - 1) % 4) + 1 : 0,
      groupNumber: best?.group || 0,
    });
  }
  return rawSlices.map((slice, index) => ({
    ...slice,
    isStart: index === 0,
    isEnd: index === rawSlices.length - 1,
  }));
}

export function searchSliceClasses(slice, { active = false, hasGroups = false, sliced = false } = {}) {
  return [
    'search-match',
    slice.isStart ? 'search-match-start' : '',
    slice.isEnd ? 'search-match-end' : '',
    sliced ? 'search-match-slice' : '',
    hasGroups ? 'search-match-has-groups' : '',
    active ? 'search-match-active' : '',
    slice.group > 0 ? `search-group search-group-${slice.group}${active ? ' search-group-active' : ''}` : '',
  ].filter(Boolean).join(' ');
}

export function buildSearchHighlightSegments(text, matches = [], activeIndex = -1) {
  if (!text) return [];
  if (!matches?.length) return [{ type: 'plain', text }];
  const indexed = [...matches.entries()]
    .filter(([, match]) => match && match.to > match.from)
    .sort((left, right) => left[1].from - right[1].from);
  if (!indexed.length) return [{ type: 'plain', text }];
  const segments = [];
  let cursor = 0;
  for (const [rawIndex, match] of indexed) {
    const start = Math.max(cursor, match.from);
    const end = Math.max(start, Math.min(match.to, text.length));
    if (start > cursor) segments.push({ type: 'plain', text: text.slice(cursor, start) });
    if (end <= start) continue;
    const active = rawIndex === activeIndex;
    const slices = splitMatchRanges(start, end, match.groupRanges);
    const hasGroups = slices.some(slice => slice.group > 0);
    segments.push({
      type: 'match',
      active,
      hasGroups,
      parts: slices.map(slice => ({ text: text.slice(slice.from, slice.to), group: slice.group, groupNumber: slice.groupNumber })),
    });
    cursor = end;
  }
  if (cursor < text.length) segments.push({ type: 'plain', text: text.slice(cursor) });
  return segments;
}

export function findTextMatches(text, query, caseSensitive = false, { regex = false } = {}) {
  return findDetailedMatches(text, query, { caseSensitive, regex }).matches.map(({ from, to }) => ({ from, to }));
}

export function findProseMirrorMatches(doc, query, caseSensitive = false, { regex = false } = {}) {
  const { pattern, error } = compileSearchPattern(query, { caseSensitive, regex });
  if (!pattern || error) return [];
  const matches = [];
  doc.descendants((node, position) => {
    if (!node.isTextblock) return true;
    let text = '';
    const charPositions = [];
    node.descendants((child, childOffset) => {
      if (child.isText) {
        const start = position + 1 + childOffset;
        for (let index = 0; index < child.text.length; index++) {
          text += child.text[index];
          charPositions.push(start + index);
        }
      } else if (child.isLeaf) {
        text += child.type.name === 'hardBreak' ? '\n' : ' ';
        charPositions.push(position + 1 + childOffset);
      }
      return true;
    });
    for (const match of findDetailedMatches(text, query, { caseSensitive, regex }).matches) {
      const from = charPositions[match.from];
      const to = charPositions[match.to - 1] + 1;
      if (typeof from === 'number' && typeof to === 'number' && from < to) {
        const groupRanges = [];
        for (const gr of match.groupRanges || []) {
          const gFrom = charPositions[gr.from];
          const gTo = typeof charPositions[gr.to - 1] === 'number' ? charPositions[gr.to - 1] + 1 : undefined;
          if (typeof gFrom === 'number' && typeof gTo === 'number' && gFrom < gTo) {
            groupRanges.push({ group: gr.group, from: gFrom, to: gTo });
          }
        }
        matches.push({
          from,
          to,
          matchText: match.matchText,
          groups: match.groups,
          namedGroups: match.namedGroups,
          groupRanges,
          inCodeBlock: node.type.name === 'codeBlock',
        });
      }
    }
    return false;
  });
  return matches;
}

function visualReplaceFragment(schema, text, inCodeBlock) {
  if (inCodeBlock || !text.includes('\n') || !schema.nodes.hardBreak) {
    return text ? Fragment.from(schema.text(text)) : Fragment.empty;
  }
  const nodes = [];
  const parts = text.split('\n');
  parts.forEach((part, index) => {
    if (part) nodes.push(schema.text(part));
    if (index < parts.length - 1) nodes.push(schema.nodes.hardBreak.create());
  });
  return Fragment.from(nodes);
}

// ==> Section 2 - Cross-Mode Find And Replace Controller <==
export class FindReplaceController {
  constructor(elements, getEditor, onDocumentChanged, { initialCheatSheetSaved = false, onCheatSheetSavedChange = () => {} } = {}) {
    this.elements = elements;
    this.getEditor = getEditor;
    this.onDocumentChanged = onDocumentChanged;
    this.onCheatSheetSavedChange = onCheatSheetSavedChange;
    this.matches = [];
    this.activeIndex = -1;
    this.caseSensitive = false;
    this.regexMode = false;
    this.regexError = null;
    this.savedCheatSheetOpen = Boolean(initialCheatSheetSaved);
    this.cheatSheetOpen = false;
    this.lastFocusedField = elements['find-input'];
    this.isMutating = false;
    this.inputTimer = null;

    const bar = elements['find-bar'];
    const findField = elements['find-input'];
    const replaceField = elements['find-replace-input'];
    findField.onfocus = () => { this.lastFocusedField = findField; };
    replaceField.onfocus = () => { this.lastFocusedField = replaceField; };
    findField.oninput = () => {
      clearTimeout(this.inputTimer);
      const editor = this.getEditor();
      const approxLength = editor?.sourceMode()
        ? editor.sourceElement.value.length
        : editor?.mode === 'hybrid'
          ? (editor.hybridView?.body?.length ?? 0)
          : (editor?.editor?.state?.doc?.content?.size ?? 0);
      if (approxLength > 50_000) {
        this.inputTimer = setTimeout(() => this.refresh(), 80);
      } else {
        this.refresh();
      }
    };

    bar.onkeydown = event => {
      if (event.isComposing) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        this.close();
        return;
      }
      if (event.target !== findField && event.target !== replaceField) return;
      if (event.metaKey) return;
      if (event.altKey) {
        if (event.ctrlKey || event.shiftKey) return;
        const key = shortcutKey(event);
        if (key === 'c') elements['find-case'].click();
        else if (key === 'r') elements['find-regex'].click();
        else return;
      } else if (event.key === 'Enter' && event.ctrlKey && !event.shiftKey) {
        if (!elements['find-replace-row'].hidden) this.replaceAll();
      } else if (event.ctrlKey) {
        return;
      } else if (event.key === 'Tab') {
        this.setReplaceVisible(true);
        (event.target === findField ? replaceField : findField).focus();
      } else if (event.key === 'Enter' && !event.shiftKey && event.target === replaceField) {
        this.replaceCurrent();
      } else if (event.key === 'Enter' && event.target === findField) {
        this.step(event.shiftKey ? -1 : 1);
      } else if ((event.key === 'Enter' && event.shiftKey) || (event.key === 'ArrowUp' && !event.shiftKey)) {
        this.step(-1);
      } else if (event.key === 'ArrowDown' && !event.shiftKey) {
        this.step(1);
      } else {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
    };
    elements['find-case'].onclick = () => {
      this.caseSensitive = !this.caseSensitive;
      elements['find-case'].setAttribute('aria-pressed', String(this.caseSensitive));
      this.refresh();
    };
    elements['find-regex'].onclick = () => {
      this.setRegexMode(!this.regexMode);
    };
    elements['find-regex-help'].onclick = () => {
      this.setCheatSheetOpen(!this.cheatSheetOpen);
    };
    elements['find-prev'].onclick = () => this.step(-1);
    elements['find-next'].onclick = () => this.step(1);
    elements['find-replace-toggle'].onclick = () => this.setReplaceVisible(elements['find-replace-row'].hidden);
    elements['find-close'].onclick = () => this.close();
    elements['find-replace-one'].onclick = () => this.replaceCurrent();
    elements['find-replace-all'].onclick = () => this.replaceAll();

    this.buildCheatSheet();
  }

  buildCheatSheet() {
    const sheet = this.elements['find-regex-sheet'];
    if (!sheet) return;
    sheet.replaceChildren();
    for (const section of REGEX_CHEATSHEET) {
      const group = document.createElement('div');
      group.className = 'find-regex-group';
      const title = document.createElement('span');
      title.className = 'find-regex-group-title';
      title.textContent = section.group;
      group.append(title);
      const list = document.createElement('div');
      list.className = 'find-regex-items';
      for (const item of section.items) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'find-regex-chip';
        if (item.groupSlot) button.classList.add(`search-group-chip-${item.groupSlot}`);
        button.title = `${item.label} (${item.token})`;
        const code = document.createElement('code');
        code.textContent = item.token;
        const label = document.createElement('span');
        label.textContent = item.label;
        button.append(code, label);
        button.onmousedown = event => event.preventDefault();
        button.onclick = () => this.insertCheatToken(item);
        list.append(button);
      }
      group.append(list);
      sheet.append(group);
    }
  }

  setSavedCheatSheetOpen(saved) {
    this.savedCheatSheetOpen = Boolean(saved);
  }

  setRegexMode(enabled) {
    this.regexMode = Boolean(enabled);
    this.elements['find-regex'].setAttribute('aria-pressed', String(this.regexMode));
    this.setCheatSheetOpen(this.regexMode ? this.savedCheatSheetOpen : false, { persist: false });
    this.refresh();
  }

  setCheatSheetOpen(open, { persist = true } = {}) {
    this.cheatSheetOpen = Boolean(open);
    this.elements['find-regex-sheet'].hidden = !this.cheatSheetOpen;
    this.elements['find-regex-help'].setAttribute('aria-expanded', String(this.cheatSheetOpen));
    this.elements['find-regex-help'].setAttribute('aria-pressed', String(this.cheatSheetOpen));
    if (persist && this.regexMode) {
      this.savedCheatSheetOpen = this.cheatSheetOpen;
      this.onCheatSheetSavedChange(this.savedCheatSheetOpen);
    }
  }

  insertCheatToken(item) {
    if (!this.regexMode) {
      this.regexMode = true;
      this.elements['find-regex'].setAttribute('aria-pressed', 'true');
      this.setCheatSheetOpen(true, { persist: true });
    }
    const isReplace = item.target === 'replace';
    if (isReplace) this.setReplaceVisible(true);
    const input = isReplace ? this.elements['find-replace-input'] : this.elements['find-input'];
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? start;
    const selected = input.value.slice(start, end);
    let insert = item.token;
    let caretOffset = item.cursorOffset ?? item.token.length;
    if (item.wrap && selected) {
      insert = `${item.wrap[0]}${selected}${item.wrap[1]}`;
      caretOffset = insert.length;
    }
    input.setRangeText(insert, start, end, 'end');
    input.focus();
    input.setSelectionRange(start + caretOffset, start + caretOffset);
    this.lastFocusedField = input;
    this.refresh();
  }

  isOpen() { return !this.elements['find-bar'].hidden; }

  setReplaceVisible(visible) {
    this.elements['find-replace-row'].hidden = !visible;
    this.elements['find-replace-toggle'].setAttribute('aria-expanded', String(visible));
    this.elements['find-replace-toggle'].setAttribute('aria-pressed', String(visible));
  }

  open(showReplace = false, initialQuery) {
    this.elements['find-bar'].hidden = false;
    this.elements['find-toggle']?.setAttribute('aria-pressed', 'true');
    this.setCheatSheetOpen(this.regexMode ? this.savedCheatSheetOpen : false, { persist: false });
    if (showReplace) this.setReplaceVisible(true);
    if (typeof initialQuery === 'string' && initialQuery && !initialQuery.includes('\n')) {
      this.elements['find-input'].value = initialQuery;
    }
    this.refresh();
    this.elements['find-input'].focus();
    this.elements['find-input'].select();
  }

  clearAllHighlights() {
    const editor = this.getEditor();
    if (editor?.mode === 'visual' && editor.editor) {
      editor.editor.view.dispatch(editor.editor.state.tr.setMeta(searchHighlightPluginKey, { matches: [], activeIndex: -1 }));
    }
    editor?.hybridView?.clearSearchHighlights?.();
    editor?.clearSourceSearchHighlights?.();
  }

  close() {
    clearTimeout(this.inputTimer);
    this.setCheatSheetOpen(false, { persist: false });
    this.elements['find-bar'].hidden = true;
    this.elements['find-toggle']?.setAttribute('aria-pressed', 'false');
    if (this.elements['find-groups']) {
      this.elements['find-groups'].replaceChildren();
      this.elements['find-groups'].hidden = true;
    }
    this.matches = [];
    this.activeIndex = -1;
    this.regexError = null;
    this.clearAllHighlights();
    this.getEditor()?.focus();
  }

  clearVisualHighlights() {
    this.clearAllHighlights();
  }

  computeMatches() {
    const editor = this.getEditor();
    const query = this.elements['find-input'].value;
    this.regexError = null;
    if (!editor || !query) return [];
    const options = { caseSensitive: this.caseSensitive, regex: this.regexMode };
    const { error } = compileSearchPattern(query, options);
    if (error) {
      this.regexError = error;
      return [];
    }
    if (editor.mode === 'visual' && editor.editor) return findProseMirrorMatches(editor.editor.state.doc, query, this.caseSensitive, { regex: this.regexMode });
    if (editor.mode === 'hybrid' && editor.hybridView) return findDetailedMatches(editor.hybridView.body, query, options).matches;
    if (editor.sourceMode()) return findDetailedMatches(editor.sourceElement.value, query, options).matches;
    return [];
  }

  updateStatus(navigate = false) {
    const query = this.elements['find-input'].value;
    const total = this.matches.length;
    const count = this.elements['find-count'];
    const input = this.elements['find-input'];
    const invalid = Boolean(this.regexError);
    input.classList.toggle('find-input-error', invalid);
    input.setAttribute('aria-invalid', String(invalid));
    count.classList.toggle('error', invalid);
    if (invalid) {
      count.textContent = 'Invalid Regex';
      count.title = this.regexError;
    } else {
      count.title = '';
      count.textContent = !query ? '' : total ? `${this.activeIndex + 1} / ${total}` : 'No Matches';
    }
    const editor = this.getEditor();
    const groupLegend = this.elements['find-groups'];
    if (groupLegend) {
      const maxGroup = this.regexMode
        ? Math.max(0, ...this.matches.flatMap(match => (match.groupRanges || []).map(gr => gr.group)))
        : 0;
      if (maxGroup > 0) {
        const pills = [];
        for (let g = 1; g <= Math.min(maxGroup, 4); g++) {
          const badge = document.createElement('span');
          badge.className = `find-group-pill search-group-${g}`;
          badge.textContent = `$${g}`;
          badge.title = `Capture group ${g}`;
          pills.push(badge);
        }
        groupLegend.replaceChildren(...pills);
        groupLegend.hidden = false;
      } else {
        groupLegend.replaceChildren();
        groupLegend.hidden = true;
      }
    }
    if (editor?.mode !== 'visual' && editor?.editor) {
      editor.editor.view.dispatch(editor.editor.state.tr.setMeta(searchHighlightPluginKey, { matches: [], activeIndex: -1 }));
    }
    if (editor?.mode !== 'hybrid') editor?.hybridView?.clearSearchHighlights?.();
    if (!editor?.sourceMode?.()) editor?.clearSourceSearchHighlights?.();

    if (editor?.mode === 'visual' && editor.editor) {
      editor.editor.view.dispatch(editor.editor.state.tr.setMeta(searchHighlightPluginKey, { matches: this.matches, activeIndex: this.activeIndex }));
      if (navigate && this.activeIndex >= 0) {
        requestAnimationFrame(() => {
          const active = editor.visualElement.querySelector('.search-match-active');
          if (!active) return;
          const closedToggle = active.closest('.toggle-block[data-open="false"]');
          closedToggle?.querySelector(':scope > .toggle-chevron')?.click();
          const collapsedCallout = active.closest('[data-callout-body][hidden]')?.closest('.callout');
          collapsedCallout?.querySelector(':scope > .callout-title > button[aria-label="Toggle Callout"]:not([hidden])')?.click();
          active.scrollIntoView({ block: 'center', inline: 'nearest' });
        });
      }
      return;
    }
    if (editor?.mode === 'hybrid' && editor.hybridView) {
      editor.hybridView.setSearchHighlights(this.matches, this.activeIndex, {
        navigate: Boolean(navigate && this.activeIndex >= 0),
        query,
        caseSensitive: this.caseSensitive,
        regex: this.regexMode,
      });
      return;
    }
    if (editor?.sourceMode?.()) {
      editor.setSourceSearchHighlights?.(this.matches, this.activeIndex, {
        navigate: Boolean(navigate && this.activeIndex >= 0),
      });
    }
  }

  refresh(keepIndex = false, navigate = true) {
    if (!this.isOpen()) return;
    this.matches = this.computeMatches();
    if (!this.matches.length) this.activeIndex = -1;
    else if (!keepIndex || this.activeIndex < 0 || this.activeIndex >= this.matches.length) this.activeIndex = 0;
    this.updateStatus(navigate);
  }

  syncOnEdit() {
    if (!this.isOpen() || this.isMutating) return;
    this.refresh(true, false);
  }

  step(delta) {
    if (!this.matches.length) return;
    this.activeIndex = (this.activeIndex + delta + this.matches.length) % this.matches.length;
    this.updateStatus(true);
  }

  replacementText(template, match, newline = '\n') {
    return this.regexMode ? expandRegexReplacement(template, match, newline) : template;
  }

  replaceCurrent() {
    const editor = this.getEditor();
    if (!editor || editor.readonly || this.regexError) return;
    if (!this.matches.length) { this.refresh(); return; }
    if (this.activeIndex < 0) this.activeIndex = 0;
    const match = this.matches[this.activeIndex];
    const template = this.elements['find-replace-input'].value;
    let nextSearchOffset = match.from;

    this.isMutating = true;
    try {
      if (editor.mode === 'visual' && editor.editor) {
        const replacement = this.replacementText(template, match, '\n');
        const tr = editor.editor.state.tr;
        if (!match.inCodeBlock && replacement.includes('\n')) {
          tr.replaceWith(match.from, match.to, visualReplaceFragment(editor.editor.state.schema, replacement, false));
        } else {
          tr.insertText(replacement, match.from, match.to);
        }
        nextSearchOffset = tr.mapping.map(match.to);
        editor.editor.view.dispatch(tr.scrollIntoView());
      } else if (editor.mode === 'hybrid' && editor.hybridView) {
        const replacement = this.replacementText(template, match, editor.hybridView.newline);
        nextSearchOffset = match.from + replacement.length;
        editor.hybridView.replaceBodyRange(match.from, match.to, replacement);
      } else if (editor.sourceMode()) {
        const newline = editor.sourceElement.value.includes('\r\n') ? '\r\n' : '\n';
        const replacement = this.replacementText(template, match, newline);
        nextSearchOffset = match.from + replacement.length;
        editor.sourceElement.setRangeText(replacement, match.from, match.to);
        editor.sourceElement.setSelectionRange(match.from, nextSearchOffset);
        editor.recordHistoryChange?.({ force: true });
      }
      this.onDocumentChanged();
    } finally {
      this.isMutating = false;
    }

    this.matches = this.computeMatches();
    if (!this.matches.length) this.activeIndex = -1;
    else {
      const nextIndex = this.matches.findIndex(candidate => candidate.from >= nextSearchOffset);
      this.activeIndex = nextIndex >= 0 ? nextIndex : 0;
    }
    this.updateStatus(true);
  }

  replaceAll() {
    const editor = this.getEditor();
    if (!editor || editor.readonly || this.regexError || !this.matches.length) return;
    const template = this.elements['find-replace-input'].value;
    this.isMutating = true;
    try {
      if (editor.mode === 'visual' && editor.editor) {
        const transaction = editor.editor.state.tr;
        for (const match of [...this.matches].reverse()) {
          const replacement = this.replacementText(template, match, '\n');
          if (!match.inCodeBlock && replacement.includes('\n')) {
            transaction.replaceWith(match.from, match.to, visualReplaceFragment(editor.editor.state.schema, replacement, false));
          } else {
            transaction.insertText(replacement, match.from, match.to);
          }
        }
        editor.editor.view.dispatch(transaction.scrollIntoView());
      } else if (editor.mode === 'hybrid' && editor.hybridView) {
        editor.hybridView.replaceAllInBody(this.matches, match => this.replacementText(template, match, editor.hybridView.newline));
      } else if (editor.sourceMode()) {
        let nextValue = editor.sourceElement.value;
        const newline = nextValue.includes('\r\n') ? '\r\n' : '\n';
        for (const match of [...this.matches].reverse()) {
          const replacement = this.replacementText(template, match, newline);
          nextValue = nextValue.slice(0, match.from) + replacement + nextValue.slice(match.to);
        }
        editor.sourceElement.setRangeText(nextValue, 0, editor.sourceElement.value.length);
        editor.recordHistoryChange?.({ force: true });
      }
      this.onDocumentChanged();
    } finally {
      this.isMutating = false;
    }
    this.refresh(false, false);
  }
}
