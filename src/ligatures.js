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
  if (cachedSpans) return cachedSpans.some(([from, to]) => pos >= from && pos < to);
  if (!text || pos < 0 || pos >= text.length) return false;

  if (text.startsWith('---')) {
    const fm = text.match(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/);
    if (fm && pos < fm[0].length) return true;
  }

  const lineStart = pos === 0 ? 0 : text.lastIndexOf('\n', text[pos] === '\n' ? pos - 1 : pos) + 1;
  const rawLineEnd = text.indexOf('\n', lineStart);
  const lineEnd = rawLineEnd < 0 ? text.length : rawLineEnd;
  const rawCleanEnd = lineEnd > lineStart && text[lineEnd - 1] === '\r' ? lineEnd - 1 : lineEnd;
  if (pos >= rawCleanEnd) return false;

  // Walk only line starts up to `lineStart` to determine fence state cleanly without scanning prior lines with inline regexes.
  let inFence = false;
  let fenceChar = '';
  let fenceLen = 0;
  let cursor = 0;
  while (cursor <= lineStart) {
    const nextNl = text.indexOf('\n', cursor);
    const curEnd = nextNl < 0 ? text.length : nextNl;
    const clean = text.slice(cursor, curEnd > cursor && text[curEnd - 1] === '\r' ? curEnd - 1 : curEnd);
    if (!inFence) {
      const opening = matchOpeningFence(clean);
      if (opening) {
        inFence = true;
        fenceChar = opening.char;
        fenceLen = opening.length;
        if (cursor === lineStart) return true;
      }
    } else {
      if (cursor === lineStart) return true;
      if (isClosingFence(clean, fenceChar, fenceLen)) {
        inFence = false;
        fenceChar = '';
        fenceLen = 0;
      }
    }
    if (nextNl < 0 || curEnd >= lineStart) break;
    cursor = curEnd + 1;
  }

  const lineClean = text.slice(lineStart, rawCleanEnd);
  if (HR_LINE_PATTERN.test(lineClean)) return true;
  if (TABLE_DELIM_PATTERN.test(lineClean) && lineClean.includes('-')) return true;

  if (lineClean[pos - lineStart] === '|') {
    const prevPipeLine = cursorPrev => {
      if (cursorPrev <= 0) return false;
      const pEnd = cursorPrev - 1;
      const pStart = pEnd === 0 ? 0 : text.lastIndexOf('\n', pEnd - 1) + 1;
      const pClean = text.slice(pStart, pEnd > pStart && text[pEnd - 1] === '\r' ? pEnd - 1 : pEnd);
      return TABLE_DELIM_PATTERN.test(pClean) && pClean.includes('-');
    };
    const nextNlPos = rawLineEnd;
    let nextIsTable = false;
    if (nextNlPos >= 0) {
      const nStart = nextNlPos + 1;
      const nEndRaw = text.indexOf('\n', nStart);
      const nEnd = nEndRaw < 0 ? text.length : nEndRaw;
      const nClean = text.slice(nStart, nEnd > nStart && text[nEnd - 1] === '\r' ? nEnd - 1 : nEnd);
      nextIsTable = TABLE_DELIM_PATTERN.test(nClean) && nClean.includes('-');
    }
    if (nextIsTable || prevPipeLine(lineStart)) return true;
  }

  INLINE_EXCLUDE_PATTERN.lastIndex = 0;
  let inlineMatch;
  const relPos = pos - lineStart;
  while ((inlineMatch = INLINE_EXCLUDE_PATTERN.exec(lineClean))) {
    if (relPos >= inlineMatch.index && relPos < inlineMatch.index + inlineMatch[0].length) return true;
  }
  return false;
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
export const LIGATURE_LARGE_DOC_CEILING = 500_000;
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

function buildAestheticDecorationsInRange(doc, from, to, decorations = []) {
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.spec.code) return false;
    if (!node.isText) return true;
    if (node.marks?.some(mark => ['code', 'link', 'rawInlineHtml'].includes(mark.type.name))) return false;
    const matches = findLigatureMatchesInPlainText(node.text, { excludeLineStartDivider: true });
    for (const match of matches) {
      const absFrom = pos + match.from;
      const absTo = pos + match.to;
      if (absTo <= from || absFrom >= to) continue;
      const spec = { side: 1, ignoreSelection: true, ligFrom: absFrom, ligTo: absTo };
      decorations.push(
        Decoration.widget(absFrom, () => {
          const span = document.createElement('span');
          span.className = 'ligature-glyph';
          span.dataset.ligature = match.out;
          span.setAttribute('aria-hidden', 'true');
          return span;
        }, spec),
      );
      decorations.push(Decoration.inline(absFrom, absTo, { class: 'ligature-hidden' }, { ligFrom: absFrom, ligTo: absTo }));
    }
    return false;
  });
  return decorations;
}

function buildAestheticDecorationSet(doc) {
  if (doc.content.size > LIGATURE_LARGE_DOC_CEILING) return DecorationSet.empty;
  const decorations = buildAestheticDecorationsInRange(doc, 0, doc.content.size);
  return decorations.length ? DecorationSet.create(doc, decorations) : DecorationSet.empty;
}

function updateAestheticDecorationSet(transaction, previousSet, newDoc) {
  if (newDoc.content.size > LIGATURE_LARGE_DOC_CEILING) return DecorationSet.empty;
  if (!previousSet) return buildAestheticDecorationSet(newDoc);
  let set = previousSet.map(transaction.mapping, newDoc);
  const touchedRanges = [];
  for (let stepIdx = 0; stepIdx < transaction.mapping.maps.length; stepIdx++) {
    const map = transaction.mapping.maps[stepIdx];
    const remainingMapping = transaction.mapping.slice(stepIdx + 1);
    map.forEach((_oldFrom, _oldTo, newFrom, newTo) => {
      const from = Math.max(0, Math.min(remainingMapping.map(newFrom, -1), newDoc.content.size));
      const to = Math.max(from, Math.min(remainingMapping.map(newTo, 1), newDoc.content.size));
      const $from = newDoc.resolve(from);
      const $to = newDoc.resolve(to);
      const blockFrom = $from.depth >= 1 ? $from.before(1) : 0;
      const blockTo = $to.depth >= 1 ? $to.after(1) : newDoc.content.size;
      const prev = touchedRanges.at(-1);
      if (prev && blockFrom <= prev[1]) prev[1] = Math.max(prev[1], blockTo);
      else touchedRanges.push([blockFrom, blockTo]);
    });
  }
  for (const [blockFrom, blockTo] of touchedRanges) {
    const stale = set.find(blockFrom, blockTo);
    if (stale.length) set = set.remove(stale);
    const rebuilt = buildAestheticDecorationsInRange(newDoc, blockFrom, blockTo);
    if (rebuilt.length) set = set.add(newDoc, rebuilt);
  }
  return set;
}

export const Ligatures = Extension.create({
  name: 'ligatures',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: ligaturesPluginKey,
        state: {
          init: (_config, state) => ({
            mode: 'aesthetic',
            lastReplacement: null,
            baseSet: buildAestheticDecorationSet(state.doc),
          }),
          apply(transaction, previous, _oldState, newState) {
            const meta = transaction.getMeta(ligaturesPluginKey);
            let mode = previous.mode;
            let lastReplacement = previous.lastReplacement;
            let baseSet = previous.baseSet;
            if (meta && Object.hasOwn(meta, 'mode')) {
              mode = normalizeLigaturesMode(meta.mode);
              lastReplacement = null;
              baseSet = mode === 'aesthetic' ? buildAestheticDecorationSet(newState.doc) : DecorationSet.empty;
            }
            if (meta && Object.hasOwn(meta, 'lastReplacement')) {
              return { mode, lastReplacement: meta.lastReplacement, baseSet };
            }
            if (transaction.docChanged) {
              lastReplacement = null;
              baseSet = mode === 'aesthetic' ? updateAestheticDecorationSet(transaction, baseSet, newState.doc) : DecorationSet.empty;
              return { mode, lastReplacement, baseSet };
            }
            if (transaction.selectionSet) {
              return { mode, lastReplacement: null, baseSet };
            }
            return { mode, lastReplacement, baseSet };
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
            let set = pluginState.baseSet;
            if (!set || set === DecorationSet.empty) return DecorationSet.empty;
            const searchState = state.plugins.find(plugin => plugin.key?.startsWith('searchHighlight'))?.getState(state);
            const searchMatches = searchState?.matches || [];
            const sel = state.selection;
            const docSize = state.doc.content.size;
            const toRemove = [];
            const selHits = set.find(Math.max(0, sel.from - 8), Math.min(docSize, sel.to + 8));
            for (const deco of selHits) {
              const ligFrom = deco.spec?.ligFrom ?? deco.from;
              const ligTo = deco.spec?.ligTo ?? deco.to;
              if (sel.from <= ligTo && sel.to >= ligFrom) toRemove.push(deco);
            }
            if (searchMatches.length <= 200) {
              for (const sm of searchMatches) {
                const hits = set.find(Math.max(0, sm.from - 8), Math.min(docSize, sm.to + 8));
                for (const deco of hits) {
                  const ligFrom = deco.spec?.ligFrom ?? deco.from;
                  const ligTo = deco.spec?.ligTo ?? deco.to;
                  if (ligFrom < sm.to && ligTo > sm.from) toRemove.push(deco);
                }
              }
            } else {
              set.find(0, docSize).forEach(deco => {
                const ligFrom = deco.spec?.ligFrom ?? deco.from;
                const ligTo = deco.spec?.ligTo ?? deco.to;
                if (searchMatches.some(sm => ligFrom < sm.to && ligTo > sm.from)) toRemove.push(deco);
              });
            }
            return toRemove.length ? set.remove(toRemove) : set;
          },
        },
      }),
    ];
  },
});
