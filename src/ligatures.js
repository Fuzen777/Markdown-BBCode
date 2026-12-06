// ==> Section 1 - Typographic Ligature Rules And Normalization <==
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { matchOpeningFence, isClosingFence } from './code-fence.js';

export const LIGATURES_MODES = ['off', 'replace', 'aesthetic'];

export function normalizeLigaturesMode(value) {
  return LIGATURES_MODES.includes(value) ? value : 'aesthetic';
}

export const DEFAULT_LIGATURE_RULES = [
  // Arrows
  { match: '->', out: '→' },
  { match: '-->', out: '→' },
  { match: '<-', out: '←' },
  { match: '<->', out: '↔' },
  { match: '=>', out: '⇒' },
  { match: '<=>', out: '⇔' },
  // Dashes and punctuation
  { match: '--', out: '–' },
  { match: '---', out: '—' },
  { match: '...', out: '…' },
  // Maths
  { match: '!=', out: '≠' },
  { match: '<=', out: '≤' },
  { match: '>=', out: '≥' },
  { match: '+-', out: '±' },
  { match: '~=', out: '≈' },
  { match: '|x', out: '×' },
  { match: '|/', out: '÷' },
  // Symbols
  { match: '(c)', out: '©' },
  { match: '(r)', out: '®' },
  { match: '(tm)', out: '™' },
];

function sortRulesLongestFirst(rules) {
  return [...rules].sort((a, b) => b.match.length - a.match.length);
}

function findRuleAtEnd(rules, text) {
  for (const rule of rules) {
    if (text.length >= rule.match.length && text.endsWith(rule.match)) {
      return rule;
    }
  }
  return null;
}

function simulateTyped(rules, text) {
  let shown = '';
  for (const ch of text) {
    shown += ch;
    const rule = findRuleAtEnd(rules, shown);
    if (rule) {
      shown = shown.slice(0, shown.length - rule.match.length) + rule.out;
    }
  }
  return shown;
}

/**
 * Expands base ligature definitions into sorted longest-first replacement rules,
 * including intermediate chained states (e.g. `←>` -> `↔` after `<-` -> `←`).
 */
export function buildLigatureRules(baseRules = DEFAULT_LIGATURE_RULES) {
  let rules = sortRulesLongestFirst(
    baseRules
      .filter(rule => rule?.match && rule?.out)
      .map(rule => ({ match: rule.match, out: rule.out, orig: rule.orig || rule.match })),
  );
  const shortestFirst = [...rules].reverse();
  for (const rule of shortestFirst) {
    if (rule.match.length < 2) continue;
    const shown = simulateTyped(rules, rule.match.slice(0, -1)) + rule.match.slice(-1);
    if (shown !== rule.match && !rules.some(existing => existing.match === shown)) {
      rules.push({ match: shown, out: rule.out, orig: rule.orig });
      rules = sortRulesLongestFirst(rules);
    }
  }
  return rules;
}

const COMPILED_TYPING_RULES = buildLigatureRules(DEFAULT_LIGATURE_RULES);
const SORTED_PLAIN_RULES = sortRulesLongestFirst(DEFAULT_LIGATURE_RULES);

/**
 * Matches the longest active or chained ligature ending right at `textBeforeCaret`.
 * Respects backslash escapes (`\->`) and preserves line-start `---` horizontal rules.
 */
export function matchLigatureAtEnd(textBeforeCaret) {
  if (!textBeforeCaret) return null;
  for (const rule of COMPILED_TYPING_RULES) {
    if (!textBeforeCaret.endsWith(rule.match)) continue;
    const start = textBeforeCaret.length - rule.match.length;
    if (start > 0 && textBeforeCaret[start - 1] === '\\') continue;
    const origIsDashes = /^-+$/.test(rule.orig);
    if (origIsDashes) {
      const before = textBeforeCaret.slice(0, start);
      if (/^[ \t]*(?:-|–)*$/.test(before)) continue;
    }
    return rule;
  }
  return null;
}

const BARE_URL_PATTERN = /(?:https?:\/\/|mailto:)[^\s<>)]+/gi;

/**
 * Finds non-overlapping base ligature matches in a plain text segment.
 */
export function findLigatureMatchesInPlainText(text, { excludeLineStartDivider = false } = {}) {
  if (!text) return [];
  if (excludeLineStartDivider && /^[ \t]*-{2,}[ \t]*$/.test(text)) return [];
  const excluded = [];
  for (const urlMatch of text.matchAll(BARE_URL_PATTERN)) {
    excluded.push([urlMatch.index, urlMatch.index + urlMatch[0].length]);
  }
  const isExcluded = (from, to) => excluded.some(([a, b]) => from < b && to > a);
  const matches = [];
  let cursor = 0;
  while (cursor < text.length) {
    if (text[cursor] === '\\' && cursor + 1 < text.length) {
      cursor += 2;
      continue;
    }
    let hit = null;
    for (const rule of SORTED_PLAIN_RULES) {
      if (text.startsWith(rule.match, cursor)) {
        const end = cursor + rule.match.length;
        if (!isExcluded(cursor, end)) hit = { from: cursor, to: end, match: rule.match, out: rule.out };
        break;
      }
    }
    if (hit) {
      matches.push(hit);
      cursor = hit.to;
    } else {
      cursor += 1;
    }
  }
  return matches;
}

// ==> Section 2 - Markdown Exclusion Spans <==
const FRONTMATTER_PATTERN = /^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/;
const HR_LINE_PATTERN = /^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$/;
const TABLE_DELIM_PATTERN = /^[ \t]*\|?[ \t]*:?-{2,}:?[ \t]*(?:\|[ \t]*:?-{2,}:?[ \t]*)*\|?[ \t]*$/;
const INLINE_EXCLUDE_PATTERN = /(`+)([^`]|[^`][\s\S]*?[^`])\1|<!--[\s\S]*?-->|<\/?[a-zA-Z][a-zA-Z0-9-]*(?:\s+[^>\r\n]*)?>|\[\[[^[\]\r\n]+\]\]|<https?:\/\/[^>\s]+>|\]\((?:[^()\r\n]|\([^()\r\n]*\))*\)|https?:\/\/[^\s<>)]+/g;

/**
 * Computes `[from, to]` ranges in raw Markdown source where ligature conversion or
 * visual substitution must never apply (frontmatter, code blocks, inline code,
 * HTML comments/tags, URLs, wikilinks, horizontal rules, and table structural pipes).
 */
export function markdownLigatureExcludedSpans(text) {
  if (!text) return [];
  const spans = [];
  const fmMatch = text.match(FRONTMATTER_PATTERN);
  const startOffset = fmMatch ? fmMatch[0].length : 0;
  if (fmMatch) spans.push([0, startOffset]);

  const lines = [];
  let pos = startOffset;
  const lineMatcher = /[^\n]*\n?/g;
  lineMatcher.lastIndex = startOffset;
  let match;
  while ((match = lineMatcher.exec(text)) && match[0]) {
    const raw = match[0];
    const clean = raw.replace(/\r?\n$/, '');
    lines.push({ start: pos, end: pos + clean.length, clean });
    pos += raw.length;
    if (pos >= text.length) break;
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!inFence) {
      const opening = matchOpeningFence(line.clean);
      if (opening) {
        inFence = true;
        fenceChar = opening.char;
        fenceLen = opening.length;
        spans.push([line.start, line.end]);
        continue;
      }
      if (HR_LINE_PATTERN.test(line.clean)) {
        spans.push([line.start, line.end]);
        continue;
      }
      if (TABLE_DELIM_PATTERN.test(line.clean) && line.clean.includes('-')) {
        spans.push([line.start, line.end]);
        line.isTableDelim = true;
      }
    } else {
      spans.push([line.start, line.end]);
      if (isClosingFence(line.clean, fenceChar, fenceLen)) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
    }
  }

  for (let i = 0; i < lines.length; i++) {
    if (!lines[i].isTableDelim) continue;
    const prev = i > 0 ? lines[i - 1] : null;
    if (prev && prev.clean.includes('|')) prev.isTableRow = true;
    for (let j = i + 1; j < lines.length && lines[j].clean.trim() && lines[j].clean.includes('|'); j++) {
      lines[j].isTableRow = true;
    }
  }
  for (const line of lines) {
    if (!line.isTableRow) continue;
    for (let idx = 0; idx < line.clean.length; idx++) {
      if (line.clean[idx] === '|' && (idx === 0 || line.clean[idx - 1] !== '\\')) {
        spans.push([line.start + idx, line.start + idx + 1]);
      }
    }
  }

  INLINE_EXCLUDE_PATTERN.lastIndex = startOffset;
  let inlineMatch;
  while ((inlineMatch = INLINE_EXCLUDE_PATTERN.exec(text))) {
    spans.push([inlineMatch.index, inlineMatch.index + inlineMatch[0].length]);
  }
  return spans;
}

export function isMarkdownLigatureExcludedAt(text, pos, cachedSpans = null) {
  const spans = cachedSpans || markdownLigatureExcludedSpans(text);
  return spans.some(([from, to]) => pos >= from && pos < to);
}

/**
 * Finds all ligature matches inside raw Markdown text while skipping excluded regions.
 */
export function findLigatureMatchesInMarkdown(text) {
  if (!text) return [];
  const excluded = markdownLigatureExcludedSpans(text);
  const overlapsExcluded = (from, to) => excluded.some(([a, b]) => from < b && to > a);
  const matches = [];
  let cursor = 0;
  while (cursor < text.length) {
    if (text[cursor] === '\\' && cursor + 1 < text.length) {
      cursor += 2;
      continue;
    }
    let hit = null;
    for (const rule of SORTED_PLAIN_RULES) {
      if (text.startsWith(rule.match, cursor)) {
        const end = cursor + rule.match.length;
        if (!overlapsExcluded(cursor, end)) hit = { from: cursor, to: end, match: rule.match, out: rule.out };
        break;
      }
    }
    if (hit) {
      matches.push(hit);
      cursor = hit.to;
    } else {
      cursor += 1;
    }
  }
  return matches;
}

// ==> Section 3 - Visual Mode Tiptap Extension <==
export const ligaturesPluginKey = new PluginKey('ligatures');

function hasExcludedMark($pos, marks = []) {
  const check = mark => ['code', 'link', 'rawInlineHtml'].includes(mark?.type?.name);
  return $pos.marks().some(check) || marks.some(check);
}

function insideCodeBlock($pos) {
  for (let d = $pos.depth; d >= 0; d--) {
    if ($pos.node(d).type.spec.code) return true;
  }
  return false;
}

export const Ligatures = Extension.create({
  name: 'ligatures',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: ligaturesPluginKey,
        state: {
          init: () => ({ mode: 'aesthetic', lastReplacement: null }),
          apply(transaction, previous) {
            const meta = transaction.getMeta(ligaturesPluginKey);
            let next = previous;
            if (meta && Object.hasOwn(meta, 'mode')) {
              next = { mode: normalizeLigaturesMode(meta.mode), lastReplacement: null };
            }
            if (meta && Object.hasOwn(meta, 'lastReplacement')) {
              return { ...next, lastReplacement: meta.lastReplacement };
            }
            if (transaction.docChanged || transaction.selectionSet) {
              return { ...next, lastReplacement: null };
            }
            return next;
          },
        },
        props: {
          handleTextInput(view, from, to, text) {
            const pluginState = ligaturesPluginKey.getState(view.state);
            if (!pluginState || pluginState.mode !== 'replace' || text.length !== 1) return false;
            const $from = view.state.doc.resolve(from);
            if (insideCodeBlock($from) || hasExcludedMark($from)) return false;
            const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\n', '\uFFFC');
            if (/(?:https?:\/\/|mailto:)[^\s]*$/i.test(textBefore)) return false;
            const rule = matchLigatureAtEnd(textBefore + text);
            if (!rule) return false;
            const replaceLenBeforeCaret = rule.match.length - text.length;
            const replaceFrom = from - replaceLenBeforeCaret;
            if (replaceFrom < $from.start()) return false;
            const tr = view.state.tr
              .insertText(rule.out, replaceFrom, to)
              .setMeta(ligaturesPluginKey, { lastReplacement: { from: replaceFrom, out: rule.out, orig: rule.orig } });
            view.dispatch(tr);
            return true;
          },
          handleKeyDown(view, event) {
            if (event.key !== 'Backspace' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
            const pluginState = ligaturesPluginKey.getState(view.state);
            if (!pluginState || pluginState.mode !== 'replace' || !pluginState.lastReplacement) return false;
            const { from, out, orig } = pluginState.lastReplacement;
            const sel = view.state.selection;
            if (!sel.empty || sel.from !== from + out.length) return false;
            if (from < 0 || sel.from > view.state.doc.content.size) return false;
            if (view.state.doc.textBetween(from, sel.from) !== out) return false;
            const tr = view.state.tr
              .insertText(orig, from, sel.from)
              .setMeta(ligaturesPluginKey, { lastReplacement: null });
            view.dispatch(tr);
            return true;
          },
          decorations(state) {
            const pluginState = ligaturesPluginKey.getState(state);
            if (!pluginState || pluginState.mode !== 'aesthetic') return DecorationSet.empty;
            const searchState = state.plugins.find(plugin => plugin.key?.startsWith('searchHighlight'))?.getState(state);
            const searchMatches = searchState?.matches || [];
            const sel = state.selection;
            const decorations = [];
            state.doc.descendants((node, pos) => {
              if (node.type.spec.code) return false;
              if (!node.isText) return true;
              if (node.marks?.some(mark => ['code', 'link', 'rawInlineHtml'].includes(mark.type.name))) return false;
              const matches = findLigatureMatchesInPlainText(node.text, { excludeLineStartDivider: true });
              for (const match of matches) {
                const absFrom = pos + match.from;
                const absTo = pos + match.to;
                if (sel.from <= absTo && sel.to >= absFrom) {
                  continue;
                }
                if (searchMatches.some(sm => absFrom < sm.to && absTo > sm.from)) continue;
                decorations.push(
                  Decoration.widget(absFrom, () => {
                    const span = document.createElement('span');
                    span.className = 'ligature-glyph';
                    span.dataset.ligature = match.out;
                    span.setAttribute('aria-hidden', 'true');
                    return span;
                  }, { side: 1, ignoreSelection: true }),
                );
                decorations.push(Decoration.inline(absFrom, absTo, { class: 'ligature-hidden' }));
              }
              return false;
            });
            return decorations.length ? DecorationSet.create(state.doc, decorations) : DecorationSet.empty;
          },
        },
      }),
    ];
  },
});
