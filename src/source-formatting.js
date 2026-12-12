// ==> Section 1 - Markdown Selection Formatting <==
import { codeFenceFor, matchOpeningFence, isClosingFence, unwrapFencedCodeBlock } from './code-fence.js';
import { normalizeFontName, fontSpanOpening } from './fonts.js';

// Color and font spans written by the editor; group 2 is the wrapped text.
const COLOR_SPAN = /<span\s+style=(['"])\s*color:[^'"]+\1\s*>([\s\S]*?)<\/span>/gi;
const FONT_SPAN = /<span\s+style=(['"])\s*font-family:[^'"]+\1\s*>([\s\S]*?)<\/span>/gi;

const toggleWrappers = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  underline: ['<u>', '</u>'],
  strike: ['~~', '~~'],
  spoiler: ['||', '||'],
  inlineCode: ['`', '`'],
};

function isWrappedAtEdge(source, start, end, open, close = open) {
  if ((open === '*' || open === '`') && open === close) {
    const patternLeft = open === '*' ? /\*+$/ : /`+$/;
    const patternRight = open === '*' ? /^\*+/ : /^`+/;
    const leftMatch = source.slice(0, start).match(patternLeft);
    const rightMatch = source.slice(end).match(patternRight);
    const leftRun = leftMatch ? leftMatch[0].length : 0;
    const rightRun = rightMatch ? rightMatch[0].length : 0;
    return open === '*' ? (leftRun % 2 === 1 && rightRun % 2 === 1) : (leftRun === 1 && rightRun === 1);
  }
  return source.slice(start - open.length, start) === open && source.slice(end, end + close.length) === close;
}

function isSelectedWrapped(selected, open, close = open) {
  if (selected.length < open.length + close.length) return false;
  if (open === '*' && close === '*') {
    const leftMatch = selected.match(/^\*+/);
    const rightMatch = selected.match(/\*+$/);
    const leftRun = leftMatch ? leftMatch[0].length : 0;
    const rightRun = rightMatch ? rightMatch[0].length : 0;
    if (leftRun % 2 !== 1 || rightRun % 2 !== 1) return false;
    const inner = selected.slice(1, -1);
    return !/(?<!\*)\*(?!\*)/.test(inner);
  }
  if (!selected.startsWith(open) || !selected.endsWith(close)) return false;
  const inner = selected.slice(open.length, -close.length);
  return !inner.includes(open) && !inner.includes(close);
}

function clearInlineFormatting(text) {
  let cleaned = text;
  let previous;
  do {
    previous = cleaned;
    cleaned = cleaned
      .replace(COLOR_SPAN, '$2')
      .replace(FONT_SPAN, '$2')
      .replace(/<u>([\s\S]*?)<\/u>/gi, '$1')
      .replace(/\|\|([^|\n]+)\|\|/g, '$1')
      .replace(/(\*\*|__|~~)([\s\S]*?)\1/g, '$2')
      .replace(/(\*|_)([^\s*_](?:[\s\S]*?[^\s*_])?)\1/g, '$2')
      .replace(/(?<!`)(`+)(?!`)([^\n]+?)(?<!`)\1(?!`)/g, (_, _fence, inner) => (
        inner.length >= 2 && inner.startsWith(' ') && inner.endsWith(' ') && inner.trim().length > 0
          ? inner.slice(1, -1)
          : inner
      ))
      .replace(/(?<!!)\[([^\]]+)\]\([^)]+\)/g, '$1');
  } while (cleaned !== previous);
  return cleaned;
}

export function formatMarkdownSelection(source, start, end, command, value) {
  const selected = source.slice(start, end);
  if (toggleWrappers[command] && (!['spoiler', 'inlineCode', 'underline'].includes(command) || !selected.includes('\n'))) {
    const [open, close] = toggleWrappers[command];
    if (isSelectedWrapped(selected, open, close)) {
      const inner = selected.slice(open.length, -close.length);
      return { from: start, to: end, insert: inner, start, end: start + inner.length };
    }
    if (isWrappedAtEdge(source, start, end, open, close)) {
      const from = start - open.length;
      const to = end + close.length;
      return { from, to, insert: selected, start: from, end: from + selected.length };
    }
    if (open !== '`' && isWrappedAtEdge(source, start, end, '`')) {
      const outerFrom = start - 1;
      const outerTo = end + 1;
      const codeSpan = source.slice(outerFrom, outerTo);
      if (isWrappedAtEdge(source, outerFrom, outerTo, open, close)) {
        const unwrapFrom = outerFrom - open.length;
        const unwrapTo = outerTo + close.length;
        return { from: unwrapFrom, to: unwrapTo, insert: codeSpan, start: unwrapFrom + 1, end: unwrapFrom + 1 + selected.length };
      }
      const wrapped = open + codeSpan + close;
      const innerStart = outerFrom + open.length + 1;
      return { from: outerFrom, to: outerTo, insert: wrapped, start: innerStart, end: innerStart + selected.length };
    }
    const wrapped = open + selected + close;
    const innerStart = start + open.length;
    return { from: start, to: end, insert: wrapped, start: innerStart, end: innerStart + selected.length };
  }
  if (command === 'unlink') {
    if (/(?<!!)\[[^\]]+\]\([^)]+\)/.test(selected)) {
      const cleaned = selected.replace(/(?<!!)\[([^\]]+)\]\([^)]+\)/g, '$1');
      return { from: start, to: end, insert: cleaned, start, end: start + cleaned.length };
    }
    const lineStart = source.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const lineEndPos = source.indexOf('\n', start);
    const lineEnd = lineEndPos < 0 ? source.length : lineEndPos;
    const line = source.slice(lineStart, lineEnd);
    const relStart = start - lineStart;
    const relEnd = end - lineStart;
    for (const match of line.matchAll(/(?<!!)\[([^\]]+)\]\([^)]+\)/g)) {
      const matchStart = match.index;
      const matchEnd = matchStart + match[0].length;
      const hit = start === end ? (relStart >= matchStart && relStart <= matchEnd) : (relEnd >= matchStart && relStart <= matchEnd);
      if (hit) {
        const from = lineStart + matchStart;
        const to = lineStart + matchEnd;
        return { from, to, insert: match[1], start: from, end: from + match[1].length };
      }
    }
    return null;
  }
  if (command === 'clearColor' || command === 'clearFont') {
    const span = command === 'clearColor' ? COLOR_SPAN : FONT_SPAN;
    if (new RegExp(span.source, 'i').test(selected)) {
      const stripped = selected.replace(span, '$2');
      return { from: start, to: end, insert: stripped, start, end: start + stripped.length };
    }
    for (const match of source.matchAll(span)) {
      const matchStart = match.index;
      const matchEnd = matchStart + match[0].length;
      if (start >= matchStart && end <= matchEnd) {
        return { from: matchStart, to: matchEnd, insert: match[2], start: matchStart, end: matchStart + match[2].length };
      }
    }
    return null;
  }
  if (command === 'clear') {
    let from = start;
    let to = end;
    if (from === to) {
      from = source.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
      const newline = source.indexOf('\n', start);
      to = newline < 0 ? source.length : newline;
    }
    const cleaned = clearInlineFormatting(source.slice(from, to));
    return { from, to, insert: cleaned, start: from, end: from + cleaned.length };
  }
  const codeFence = codeFenceFor(selected);
  const wrappers = {
    spoiler: ['\n\n||\n\n', '\n\n||\n\n'],
    center: ['\n\n<div style="text-align: center">\n\n', '\n\n</div>\n\n'],
    right: ['\n\n<div style="text-align: right">\n\n', '\n\n</div>\n\n'],
    color: [`<span style="color: ${value}">`, '</span>'],
    font: [fontSpanOpening(normalizeFontName(value) || 'Georgia'), '</span>'],
    code: [`\n\n${codeFence}\n`, `\n${codeFence}\n\n`],
    link: ['[', `](${value})`],
    image: ['![', `](${value})`],
  };
  let replacement;
  if (command === 'image' && value && typeof value === 'object') {
    const altText = value.alt ?? selected;
    replacement = `![${altText}](${value.src})`;
  } else if (wrappers[command]) replacement = wrappers[command][0] + selected + wrappers[command][1];
  else if (command === 'divider') replacement = `${start > 0 && source[start - 1] !== '\n' ? '\n\n' : ''}---\n\n`;
  else if (command === 'toggle') replacement = `<details>\n<summary>Toggle</summary>\n\n${selected || 'Details'}\n\n</details>`;
  else if (command === 'heading') {
    start = source.lastIndexOf('\n', Math.max(0, start - 1)) + 1;
    const newline = source.indexOf('\n', end);
    end = newline < 0 ? source.length : newline;
    replacement = source.slice(start, end).split('\n').map(line => `${'#'.repeat(Number(value))}${Number(value) ? ' ' : ''}${line.replace(/^#{1,6}\s+/, '')}`).join('\n');
  } else if (['bullet', 'numbered', 'quote', 'task'].includes(command)) {
    replacement = selected.split('\n').map((line, index) => `${command === 'bullet' ? '- ' : command === 'quote' ? '> ' : command === 'task' ? '- [ ] ' : `${index + 1}. `}${line}`).join('\n');
  } else if (command === 'callout') {
    replacement = '> [!note]\n' + (selected || 'Callout text').split('\n').map(line => '> ' + line).join('\n');
  } else if (command === 'table') {
    const { rows = 3, cols = 2, withHeaderRow = true } = value && typeof value === 'object' ? value : {};
    const headerRow = `| ${Array.from({ length: cols }, (_, index) => withHeaderRow ? (index === 0 && selected ? selected : `Column ${index + 1}`) : ' ').join(' | ')} |`;
    const separatorRow = `| ${Array.from({ length: cols }, () => '---').join(' | ')} |`;
    const bodyRowCount = withHeaderRow ? Math.max(1, rows - 1) : rows;
    const bodyRows = Array.from({ length: bodyRowCount }, (_, rowIndex) =>
      `| ${Array.from({ length: cols }, (_, colIndex) => !withHeaderRow && rowIndex === 0 && colIndex === 0 && selected ? selected : 'Text').join(' | ')} |`
    );
    replacement = [headerRow, separatorRow, ...bodyRows].join('\n');
  } else return null;
  return { from: start, to: end, insert: replacement, start, end: start + replacement.length };
}

// ==> Section 2 - Active Formatting Inspection <==
function lineRanges(source) {
  const lines = [];
  let start = 0;
  for (let index = 0; index <= source.length; index++) {
    if (index === source.length || source[index] === '\n') {
      const raw = source.slice(start, index);
      lines.push({ start, end: index, text: raw.endsWith('\r') ? raw.slice(0, -1) : raw });
      start = index + 1;
    }
  }
  return lines;
}

function enclosingBlockState(lines, targetIndex) {
  let inCode = false;
  let fenceChar = '';
  let fenceLength = 0;
  let inSpoiler = false;
  const divStack = [];
  for (let index = 0; index <= targetIndex; index++) {
    const text = lines[index].text;
    const trimmed = text.trim();
    if (!inCode) {
      const openFence = matchOpeningFence(text);
      if (openFence) {
        inCode = true;
        fenceChar = openFence.char;
        fenceLength = openFence.length;
        if (index === targetIndex) return { inCode: true, inSpoiler, inCenter: divStack.includes('center'), inRight: divStack.includes('right') };
        continue;
      }
      if (/^\|\|[ \t]*$/.test(trimmed)) inSpoiler = !inSpoiler;
      else {
        const alignMatch = trimmed.match(/^<div\s+style=(['"])\s*text-align:\s*(center|right)\s*;?\s*\1\s*>$/i);
        if (alignMatch) divStack.push(alignMatch[2].toLowerCase());
        else if (/^<div\b[^>]*>$/i.test(trimmed)) divStack.push('other');
        else if (/^<\/div\s*>$/i.test(trimmed) && divStack.length) divStack.pop();
      }
    } else {
      if (isClosingFence(text, fenceChar, fenceLength)) {
        inCode = false;
        fenceChar = '';
        fenceLength = 0;
      }
      if (index === targetIndex) return { inCode: true, inSpoiler, inCenter: divStack.includes('center'), inRight: divStack.includes('right') };
    }
  }
  return { inCode, inSpoiler, inCenter: divStack.includes('center'), inRight: divStack.includes('right') };
}

function isInsideCallout(lines, index) {
  if (!/^ {0,3}>/.test(lines[index].text)) return false;
  let cursor = index;
  while (cursor > 0 && /^ {0,3}>/.test(lines[cursor - 1].text)) cursor--;
  for (let probe = cursor; probe <= index; probe++) {
    if (/^ {0,3}>[ \t]?\[![\w-]+\]/.test(lines[probe].text)) return true;
  }
  return false;
}

function normalizeColorHex(value) {
  const color = value.toLowerCase();
  return color.length === 4 ? '#' + [...color.slice(1)].map(character => character.repeat(2)).join('') : color;
}

function inlineSpanMatches(line, relStart, relEnd, pattern) {
  const matches = [];
  for (const match of line.matchAll(pattern)) {
    const matchStart = match.index;
    const matchEnd = matchStart + match[0].length;
    const covered = relStart === relEnd ? (relStart > matchStart && relStart < matchEnd) : (relStart >= matchStart && relEnd <= matchEnd);
    if (covered) matches.push(match);
  }
  return matches;
}

export function inspectMarkdownFormatting(source, start, end) {
  const clampedStart = Math.max(0, Math.min(start, source.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, source.length));
  const effectiveEnd = clampedEnd > clampedStart && source[clampedEnd - 1] === '\n' ? clampedEnd - 1 : clampedEnd;
  const lines = lineRanges(source);
  const firstIndex = Math.max(0, lines.findIndex(line => clampedStart <= line.end));
  const lastIndex = Math.max(firstIndex, lines.findIndex(line => effectiveEnd <= line.end));
  const styles = new Set();
  const state = {
    heading: '0',
    bold: false, italic: false, underline: false, strike: false,
    task: false, table: false, callout: false,
    bullet: false, numbered: false, quote: false,
    code: false, link: false, image: false,
    spoiler: false, center: false, right: false, color: null, font: null,
  };

  for (let index = firstIndex; index <= lastIndex; index++) {
    const text = lines[index].text;
    const blockState = enclosingBlockState(lines, index);
    if (blockState.inCenter) state.center = true;
    if (blockState.inRight) state.right = true;
    if (blockState.inSpoiler) state.spoiler = true;
    if (blockState.inCode) {
      state.code = true;
      styles.add('other');
      continue;
    }
    const headingMatch = text.match(/^ {0,3}(#{1,6})(?:[ \t]+|$)/);
    if (headingMatch) {
      styles.add(String(headingMatch[1].length));
      continue;
    }
    if (/^ {0,3}(?:[-*+]|[0-9]+\.)[ \t]+\[[ xX]\](?:[ \t]|$)/.test(text)) {
      state.task = true;
      styles.add('0');
      continue;
    }
    if (/^ {0,3}[-*+][ \t]+/.test(text)) {
      state.bullet = true;
      styles.add('0');
      continue;
    }
    if (/^ {0,3}[0-9]+\.[ \t]+/.test(text)) {
      state.numbered = true;
      styles.add('0');
      continue;
    }
    if (isInsideCallout(lines, index)) {
      state.callout = true;
      styles.add('0');
      continue;
    }
    if (/^ {0,3}>/.test(text)) {
      state.quote = true;
      styles.add('0');
      continue;
    }
    if (/^\|.*\|/.test(text.trim())) {
      state.table = true;
      styles.add('0');
      continue;
    }
    styles.add('0');
  }
  state.heading = styles.size === 1 ? [...styles][0] : 'mixed';

  if (firstIndex === lastIndex && !enclosingBlockState(lines, firstIndex).inCode) {
    const line = lines[firstIndex];
    const relStart = clampedStart - line.start;
    const relEnd = Math.min(clampedEnd - line.start, line.text.length);
    const text = line.text;
    if (inlineSpanMatches(text, relStart, relEnd, /\*\*[^*\n][\s\S]*?\*\*|__[^_\n][\s\S]*?__/g).length) state.bold = true;
    if (
      inlineSpanMatches(text, relStart, relEnd, /(?<!\*)\*(?!\*)([^*\n]+?)(?<!\*)\*(?!\*)/g).length ||
      inlineSpanMatches(text, relStart, relEnd, /\*\*\*([^*\n]+?)\*\*\*/g).length ||
      inlineSpanMatches(text, relStart, relEnd, /(?<![\w_])_(?!_)([^_\n]+?)(?<!_)_(?![\w_])/g).length
    ) state.italic = true;
    if (inlineSpanMatches(text, relStart, relEnd, /<u>([^\n]*?)<\/u>/gi).length) state.underline = true;
    if (inlineSpanMatches(text, relStart, relEnd, /~~([^~\n]+?)~~/g).length) state.strike = true;
    if (inlineSpanMatches(text, relStart, relEnd, /\|\|([^|\n]+?)\|\|/g).length) state.spoiler = true;
    if (inlineSpanMatches(text, relStart, relEnd, /(?<!`)(`+)(?!`)([^\n]+?)(?<!`)\1(?!`)/g).length) state.code = true;
    if (inlineSpanMatches(text, relStart, relEnd, /(?<!!)\[[^\]]+\]\([^)]+\)/g).length) state.link = true;
    if (inlineSpanMatches(text, relStart, relEnd, /!\[[^\]]*\]\([^)]+\)/g).length) state.image = true;
    const colorMatch = inlineSpanMatches(text, relStart, relEnd, /<span\s+style=(['"])\s*color:\s*(#[\da-f]{3}(?:[\da-f]{3})?)\s*;?\s*\1\s*>[\s\S]*?<\/span>/gi);
    if (colorMatch.length) state.color = normalizeColorHex(colorMatch.at(-1)[2]);
    const fontMatch = inlineSpanMatches(text, relStart, relEnd, /<span\s+style=(['"])\s*font-family:\s*([^'";<>]+?)\s*;?\s*\1\s*>[\s\S]*?<\/span>/gi)
      .filter(match => normalizeFontName(match[2]));
    if (fontMatch.length) state.font = normalizeFontName(fontMatch.at(-1)[2]);
  }
  return state;
}

// ==> Section 3 - Line Reordering <==
export function moveSourceLines(source, start, end, direction) {
  if (!source) return null;
  const clampedStart = Math.max(0, Math.min(start, source.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, source.length));
  const effectiveEnd = clampedEnd > clampedStart && source[clampedEnd - 1] === '\n' ? clampedEnd - 1 : clampedEnd;

  const lines = [];
  let cursor = 0;
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const raw = match[0];
    if (!raw) break;
    const eol = raw.endsWith('\r\n') ? '\r\n' : raw.endsWith('\n') ? '\n' : '';
    const text = eol ? raw.slice(0, -eol.length) : raw;
    lines.push({ start: cursor, end: cursor + raw.length, text, eol });
    cursor += raw.length;
  }
  if (lines.length < 2) return null;

  const findLineIndex = position => {
    for (let index = 0; index < lines.length; index++) {
      if (position < lines[index].end) return index;
    }
    return lines.length - 1;
  };
  const firstIndex = findLineIndex(clampedStart);
  const lastIndex = Math.max(firstIndex, findLineIndex(effectiveEnd));
  if (direction < 0 && firstIndex === 0) return null;
  if (direction > 0 && lastIndex >= lines.length - 1) return null;

  const count = lastIndex - firstIndex + 1;
  const reorderedTexts = lines.map(line => line.text);
  const moved = reorderedTexts.splice(firstIndex, count);
  const targetIndex = direction < 0 ? firstIndex - 1 : firstIndex + 1;
  reorderedTexts.splice(targetIndex, 0, ...moved);

  let nextValue = '';
  const newOffsets = [];
  for (let index = 0; index < lines.length; index++) {
    newOffsets.push(nextValue.length);
    nextValue += reorderedTexts[index] + lines[index].eol;
  }
  const delta = newOffsets[targetIndex] - lines[firstIndex].start;
  return {
    value: nextValue,
    start: Math.max(0, Math.min(clampedStart + delta, nextValue.length)),
    end: Math.max(0, Math.min(clampedEnd + delta, nextValue.length)),
  };
}

export function deleteSourceLines(source, start, end) {
  if (!source) return null;
  const clampedStart = Math.max(0, Math.min(start, source.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, source.length));
  const effectiveEnd = clampedEnd > clampedStart && source[clampedEnd - 1] === '\n' ? clampedEnd - 1 : clampedEnd;

  const lines = [];
  let cursor = 0;
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const raw = match[0];
    if (!raw) break;
    const eol = raw.endsWith('\r\n') ? '\r\n' : raw.endsWith('\n') ? '\n' : '';
    const text = eol ? raw.slice(0, -eol.length) : raw;
    lines.push({ start: cursor, end: cursor + raw.length, text, eol });
    cursor += raw.length;
  }
  if (!lines.length) return null;

  const findLineIndex = position => {
    for (let index = 0; index < lines.length; index++) {
      if (position < lines[index].end) return index;
    }
    return lines.length - 1;
  };
  const firstIndex = findLineIndex(clampedStart);
  const lastIndex = Math.max(firstIndex, findLineIndex(effectiveEnd));

  const remaining = [...lines.slice(0, firstIndex), ...lines.slice(lastIndex + 1)];
  if (!remaining.length) return { value: '', start: 0, end: 0 };

  const deletedLast = lastIndex === lines.length - 1;
  if (deletedLast && !lines[lastIndex].eol && remaining.length) {
    remaining[remaining.length - 1] = { ...remaining[remaining.length - 1], eol: '' };
  }
  const value = remaining.map(line => line.text + line.eol).join('');
  const caret = deletedLast ? remaining[remaining.length - 1].start : lines[firstIndex].start;
  return { value, start: caret, end: caret };
}

export function duplicateSourceLines(source, start, end) {
  if (typeof source !== 'string') return null;
  const clampedStart = Math.max(0, Math.min(start, source.length));
  const clampedEnd = Math.max(clampedStart, Math.min(end, source.length));
  const effectiveEnd = clampedEnd > clampedStart && source[clampedEnd - 1] === '\n' ? clampedEnd - 1 : clampedEnd;

  const lines = [];
  let cursor = 0;
  for (const match of source.matchAll(/[^\r\n]*(?:\r?\n|$)/g)) {
    const raw = match[0];
    if (!raw) break;
    const eol = raw.endsWith('\r\n') ? '\r\n' : raw.endsWith('\n') ? '\n' : '';
    const text = eol ? raw.slice(0, -eol.length) : raw;
    lines.push({ start: cursor, end: cursor + raw.length, text, eol });
    cursor += raw.length;
  }
  if (!lines.length) {
    const copy = source;
    return { value: copy + copy, start: copy.length, end: copy.length };
  }

  const findLineIndex = position => {
    for (let index = 0; index < lines.length; index++) {
      if (position < lines[index].end) return index;
    }
    return lines.length - 1;
  };
  const firstIndex = findLineIndex(clampedStart);
  const lastIndex = Math.max(firstIndex, findLineIndex(effectiveEnd));
  const defaultEol = lines.find(line => line.eol)?.eol || (source.includes('\r\n') ? '\r\n' : '\n');

  const slice = lines.slice(firstIndex, lastIndex + 1).map(line => ({ ...line }));
  const lastOriginalEol = lines[lastIndex].eol;
  if (!lastOriginalEol) {
    lines[lastIndex] = { ...lines[lastIndex], eol: defaultEol };
    for (let index = 0; index < slice.length - 1; index++) slice[index].eol ||= defaultEol;
    slice[slice.length - 1].eol = '';
  }

  const before = lines.slice(0, lastIndex + 1).map(line => line.text + line.eol).join('');
  const duplicated = slice.map(line => line.text + line.eol).join('');
  const after = lines.slice(lastIndex + 1).map(line => line.text + line.eol).join('');
  const value = before + duplicated + after;
  const dupContentLen = duplicated.replace(/\r?\n$/, '').length;
  return {
    value,
    start: before.length,
    end: clampedStart === clampedEnd ? before.length : before.length + dupContentLen,
  };
}

// ==> Section 3B - Hybrid Container Entry And Extraction <==
function containerBodySegments(lines, rawStartOffsets) {
  const segments = [];
  let segStart = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim()) {
      if (segStart < 0) segStart = i;
    } else if (segStart >= 0) {
      segments.push({ startLine: segStart, endLine: i - 1, text: lines.slice(segStart, i), startOffset: rawStartOffsets[segStart] });
      segStart = -1;
    }
  }
  if (segStart >= 0) {
    segments.push({ startLine: segStart, endLine: lines.length - 1, text: lines.slice(segStart), startOffset: rawStartOffsets[segStart] });
  }
  return segments;
}

function classifyContainerRaw(raw) {
  const eol = raw.match(/\r?\n$/)?.[0] || '';
  const body = eol ? raw.slice(0, -eol.length) : raw;
  const trimmed = body.trim();
  if (/^ {0,3}>[ \t]?\[![\w-]+\][+-]?(?:[ \t]+[^\n]*)?(?:\r?\n|$)/.test(trimmed)) return { kind: 'callout', eol, body };
  const rawLines = body.split(/\r?\n/);
  if (rawLines.length && rawLines.every(line => /^ {0,3}>/.test(line))) return { kind: 'blockquote', eol, body };
  if (/^ {0,3}<details(?:\s+[^>]*?)?>[\s\S]*?<\/details\s*>$/i.test(trimmed)) return { kind: 'toggleBlock', eol, body };
  if (/^\|\|[ \t]*\r?\n[\s\S]*\r?\n\|\|[ \t]*$/.test(trimmed)) return { kind: 'spoilerBlock', eol, body };
  return null;
}

export function isRealContainerBlock(raw) {
  return Boolean(raw && classifyContainerRaw(raw));
}

export function insertBlockIntoContainer(containerRaw, movedRaw, atStart, newline = '\n') {
  const info = classifyContainerRaw(containerRaw);
  if (!info) return null;
  const cleanMoved = movedRaw.replace(/(?:\r?\n)+$/, '');
  const movedLines = cleanMoved.split(/\r?\n/);

  if (info.kind === 'callout' || info.kind === 'blockquote') {
    const rawLines = info.body.split(/\r?\n/);
    const headerLines = info.kind === 'callout' ? [rawLines[0]] : [];
    const existingBodyLines = (info.kind === 'callout' ? rawLines.slice(1) : rawLines).map(line => line.replace(/^ {0,3}>[ \t]?/, ''));
    const hasMeaningfulBody = existingBodyLines.some(line => line.trim().length > 0);
    const trimmedBody = hasMeaningfulBody
      ? existingBodyLines.slice(existingBodyLines.findIndex(l => l.trim()), existingBodyLines.findLastIndex(l => l.trim()) + 1)
      : [];
    const mergedBody = !trimmedBody.length
      ? movedLines
      : atStart
        ? [...movedLines, '', ...trimmedBody]
        : [...trimmedBody, '', ...movedLines];
    const prefixed = mergedBody.map(line => (line ? `> ${line}` : '>'));
    const nextRaw = [...headerLines, ...prefixed].join(newline) + info.eol;
    const insertedLineIndex = headerLines.length + (atStart || !trimmedBody.length ? 0 : trimmedBody.length + 1);
    let cursorOffset = 0;
    const allLines = nextRaw.split(newline);
    for (let i = 0; i < insertedLineIndex; i++) cursorOffset += allLines[i].length + newline.length;
    return { containerRaw: nextRaw, cursorOffset: cursorOffset + 2 };
  }

  if (info.kind === 'toggleBlock') {
    const summaryEndMatch = info.body.match(/^([\s\S]*?<\/summary\s*>)/i);
    const detailsCloseIndex = info.body.search(/<\/details\s*>\s*$/i);
    if (!summaryEndMatch || detailsCloseIndex < 0) return null;
    const head = summaryEndMatch[1];
    const tail = info.body.slice(detailsCloseIndex);
    const inner = info.body.slice(head.length, detailsCloseIndex).replace(/^\r?\n+|\r?\n+$/g, '');
    let nextInner;
    let cursorOffset;
    if (!inner) {
      nextInner = cleanMoved;
      cursorOffset = head.length + newline.repeat(2).length;
    } else if (atStart) {
      nextInner = cleanMoved + newline.repeat(2) + inner;
      cursorOffset = head.length + newline.repeat(2).length;
    } else {
      nextInner = inner + newline.repeat(2) + cleanMoved;
      cursorOffset = head.length + newline.repeat(2).length + inner.length + newline.repeat(2).length;
    }
    return { containerRaw: `${head}${newline.repeat(2)}${nextInner}${newline.repeat(2)}${tail}${info.eol}`, cursorOffset };
  }

  if (info.kind === 'spoilerBlock') {
    const rawLines = info.body.split(/\r?\n/);
    const open = rawLines[0];
    const close = rawLines.at(-1);
    const middle = rawLines.slice(1, -1).join(newline).replace(/^\r?\n+|\r?\n+$/g, '');
    const nextInner = !middle ? cleanMoved : atStart ? `${cleanMoved}${newline.repeat(2)}${middle}` : `${middle}${newline.repeat(2)}${cleanMoved}`;
    const offsetInMiddle = !middle || atStart ? 0 : middle.length + newline.repeat(2).length;
    return {
      containerRaw: `${open}${newline.repeat(2)}${nextInner}${newline.repeat(2)}${close}${info.eol}`,
      cursorOffset: open.length + newline.repeat(2).length + offsetInMiddle,
    };
  }
  return null;
}

export function extractBlockFromContainer(containerRaw, cursorOffset, direction, newline = '\n') {
  const info = classifyContainerRaw(containerRaw);
  if (!info) return null;
  const lineStarts = [0];
  for (let i = 0; i < info.body.length; i++) {
    if (info.body[i] === '\n') lineStarts.push(i + 1);
  }
  const rawLines = info.body.split(/\r?\n/);
  const cursorLine = Math.max(0, lineStarts.findLastIndex(start => start <= cursorOffset));

  if (info.kind === 'callout' || info.kind === 'blockquote') {
    const startLineIdx = info.kind === 'callout' ? 1 : 0;
    if (info.kind === 'callout' && cursorLine === 0) return null;
    const bodyLines = rawLines.slice(startLineIdx).map(line => line.replace(/^ {0,3}>[ \t]?/, ''));
    const bodyStarts = lineStarts.slice(startLineIdx);
    const segments = containerBodySegments(bodyLines, bodyStarts);
    if (!segments.length) return null;
    const relLine = cursorLine - startLineIdx;
    const segIdx = segments.findIndex(seg => relLine >= seg.startLine && relLine <= seg.endLine);
    if (segIdx < 0) return null;
    const targetSegIdx = segIdx + direction;
    const prefixFor = segLines => segLines.map(line => (line ? `> ${line}` : '>'));
    if (targetSegIdx >= 0 && targetSegIdx < segments.length) {
      const nextSegments = segments.map(seg => seg.text);
      const [moved] = nextSegments.splice(segIdx, 1);
      nextSegments.splice(targetSegIdx, 0, moved);
      const rebuilt = [];
      if (info.kind === 'callout') rebuilt.push(rawLines[0]);
      nextSegments.forEach((seg, idx) => {
        if (idx > 0) rebuilt.push('>');
        rebuilt.push(...prefixFor(seg));
      });
      const nextRaw = rebuilt.join(newline) + info.eol;
      const linesBeforeTarget = (info.kind === 'callout' ? 1 : 0) + nextSegments.slice(0, targetSegIdx).reduce((sum, seg, idx) => sum + seg.length + (idx > 0 ? 1 : 0) + 1, 0);
      const allLines = nextRaw.split(newline);
      let nextCursor = 0;
      for (let i = 0; i < linesBeforeTarget; i++) nextCursor += allLines[i].length + newline.length;
      return { internal: true, containerRaw: nextRaw, cursorOffset: nextCursor + 2 };
    }
    const remainingSegs = segments.filter((_, idx) => idx !== segIdx).map(seg => seg.text);
    const movedRaw = segments[segIdx].text.join(newline);
    let containerRemainder = null;
    if (remainingSegs.length) {
      const rebuilt = [];
      if (info.kind === 'callout') rebuilt.push(rawLines[0]);
      remainingSegs.forEach((seg, idx) => {
        if (idx > 0) rebuilt.push('>');
        rebuilt.push(...prefixFor(seg));
      });
      containerRemainder = rebuilt.join(newline);
    } else if (info.kind === 'callout') {
      containerRemainder = `${rawLines[0]}${newline}>`;
    }
    return { internal: false, extractedRaw: movedRaw, containerRemainder, beforeContainer: direction < 0 };
  }

  if (info.kind === 'toggleBlock' || info.kind === 'spoilerBlock') {
    const startLineIdx = info.kind === 'toggleBlock'
      ? rawLines.findIndex(line => /<\/summary\s*>/i.test(line)) + 1
      : 1;
    const endLineIdx = info.kind === 'toggleBlock'
      ? rawLines.findLastIndex(line => /<\/details\s*>/i.test(line))
      : rawLines.length - 1;
    if (startLineIdx <= 0 || endLineIdx <= startLineIdx) return null;
    if (cursorLine < startLineIdx || cursorLine >= endLineIdx) return null;
    const bodyLines = rawLines.slice(startLineIdx, endLineIdx);
    const bodyStarts = lineStarts.slice(startLineIdx, endLineIdx);
    const segments = containerBodySegments(bodyLines, bodyStarts);
    if (!segments.length) return null;
    const relLine = cursorLine - startLineIdx;
    const segIdx = segments.findIndex(seg => relLine >= seg.startLine && relLine <= seg.endLine);
    if (segIdx < 0) return null;
    const header = rawLines.slice(0, startLineIdx).join(newline);
    const footer = rawLines.slice(endLineIdx).join(newline);
    const targetSegIdx = segIdx + direction;
    if (targetSegIdx >= 0 && targetSegIdx < segments.length) {
      const nextSegments = segments.map(seg => seg.text.join(newline));
      const [moved] = nextSegments.splice(segIdx, 1);
      nextSegments.splice(targetSegIdx, 0, moved);
      const inner = nextSegments.join(newline.repeat(2));
      const nextRaw = `${header}${newline.repeat(2)}${inner}${newline.repeat(2)}${footer}${info.eol}`;
      const beforeMoved = nextSegments.slice(0, targetSegIdx).join(newline.repeat(2));
      const cursorPos = header.length + newline.repeat(2).length + (beforeMoved ? beforeMoved.length + newline.repeat(2).length : 0);
      return { internal: true, containerRaw: nextRaw, cursorOffset: cursorPos };
    }
    const remainingSegs = segments.filter((_, idx) => idx !== segIdx).map(seg => seg.text.join(newline));
    const movedRaw = segments[segIdx].text.join(newline);
    let containerRemainder = null;
    if (remainingSegs.length) {
      containerRemainder = `${header}${newline.repeat(2)}${remainingSegs.join(newline.repeat(2))}${newline.repeat(2)}${footer}`;
    } else if (info.kind === 'toggleBlock') {
      containerRemainder = `${header}${newline}${footer}`;
    }
    return { internal: false, extractedRaw: movedRaw, containerRemainder, beforeContainer: direction < 0 };
  }
  return null;
}

// ==> Section 4 - Block Type Conversion <==
function unwrapBlockLines(body, newline) {
  const trimmed = body.trim();
  const codeLines = unwrapFencedCodeBlock(trimmed);
  if (codeLines) return codeLines;

  const spoilerMatch = trimmed.match(/^\|\|[ \t]*(?:\r?\n){1,2}([\s\S]*?)(?:\r?\n){1,2}[ \t]*\|\|$/);
  if (spoilerMatch) return spoilerMatch[1].split(/\r?\n/);

  const detailsMatch = trimmed.match(/^<details(?:\s+[^>]*?)?>\s*([\s\S]*?)\s*<\/details\s*>$/i);
  if (detailsMatch) {
    const inner = detailsMatch[1].replace(/^\s*<summary\s*>([\s\S]*?)<\/summary\s*>\s*/i, (_, title) => {
      const heading = title.trim().match(/^<h([1-6])(?:\s[^>]*)?>([\s\S]*?)<\/h\1\s*>$/i);
      const plainTitle = heading ? heading[2].trim() : title.trim();
      return plainTitle ? `${plainTitle}\n` : '';
    });
    const result = inner.split(/\r?\n/).filter((line, idx, arr) => line.trim() || (idx > 0 && idx < arr.length - 1));
    return result.length ? result : [''];
  }

  const alignMatch = trimmed.match(/^<div\s+style=(['"])\s*text-align:\s*(?:center|right)\s*;?\s*\1\s*>\s*([\s\S]*?)\s*<\/div\s*>$/i);
  if (alignMatch) return alignMatch[2].split(/\r?\n/);

  const rawLines = body.split(/\r?\n/);
  if (rawLines.every(line => /^ {0,3}>/.test(line) || !line.trim())) {
    const cleaned = [];
    rawLines.forEach((line, index) => {
      const calloutHeader = index === 0 && line.match(/^ {0,3}>[ \t]?\[![\w-]+\][+-]?(?:[ \t]+(.*))?$/);
      if (calloutHeader) {
        if (calloutHeader[1]?.trim()) cleaned.push(calloutHeader[1].trimEnd());
        return;
      }
      cleaned.push(line.replace(/^ {0,3}>[ \t]?/, ''));
    });
    if (cleaned.length) return cleaned;
  }

  return rawLines.map(line => line
    .replace(/^ {0,3}#{1,6}[ \t]+/, '')
    .replace(/^ {0,3}(?:[-*+]|\d+\.)[ \t]+\[[ xX]\][ \t]*/, '')
    .replace(/^ {0,3}(?:[-*+]|\d+\.)[ \t]+/, ''),
  ).join(newline).split(newline);
}

// Alignment is a block's layout, not a container: a quote, callout or spoiler built from an aligned block keeps the
// aligned block inside it, and aligning one of them aligns its content inside it. Nexus exports both as [quote][center] or [quote][right].
const ALIGN_BLOCK_PATTERN = /^<div\s+style=(['"])\s*text-align:\s*(?:center|right)\s*;?\s*\1\s*>[\s\S]*<\/div\s*>$/i;
const alignOpening = align => `<div style="text-align: ${align}">`;

function keepsCentering(targetType) {
  return targetType === 'blockquote' || targetType === 'spoilerBlock' || targetType === 'callout' || Boolean(targetType?.startsWith('callout:'));
}

function withoutBlankEdges(lines) {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start].trim()) start++;
  while (end > start && !lines[end - 1].trim()) end--;
  return lines.slice(start, end);
}

function alignInsideContainer(body, newline, align) {
  const trimmed = body.trim();
  const aligned = inner => [alignOpening(align), '', ...inner, '', '</div>'];
  const spoiler = trimmed.match(/^\|\|[ \t]*(?:\r?\n){1,2}([\s\S]*?)(?:\r?\n){1,2}[ \t]*\|\|$/);
  if (spoiler) {
    const inner = withoutBlankEdges(spoiler[1].split(/\r?\n/));
    if (!inner.length || ALIGN_BLOCK_PATTERN.test(inner.join('\n').trim())) return trimmed;
    return ['||', '', ...aligned(inner), '', '||'].join(newline);
  }
  const rawLines = trimmed.split(/\r?\n/);
  if (!rawLines.every(line => /^ {0,3}>/.test(line))) return null;
  const header = /^ {0,3}>[ \t]?\[![\w-]+\]/.test(rawLines[0]) ? [rawLines[0]] : [];
  const inner = withoutBlankEdges(rawLines.slice(header.length).map(line => line.replace(/^ {0,3}>[ \t]?/, '')));
  if (!inner.length) return null;
  if (ALIGN_BLOCK_PATTERN.test(inner.join('\n').trim())) return trimmed;
  return [...header, ...aligned(inner).map(line => (line ? `> ${line}` : '>'))].join(newline);
}

export function convertMarkdownBlock(raw, targetType) {
  const eol = raw.match(/\r?\n$/)?.[0] || '';
  const body = eol ? raw.slice(0, -eol.length) : raw;
  const newline = body.includes('\r\n') ? '\r\n' : '\n';
  if (targetType === 'centerBlock' || targetType === 'rightBlock') {
    const alignedInside = alignInsideContainer(body, newline, targetType === 'rightBlock' ? 'right' : 'center');
    if (alignedInside !== null) return alignedInside + eol;
  }
  if (targetType === 'codeBlock') {
    if (unwrapFencedCodeBlock(body.trim()) !== null) return raw;
    const rawBody = body.replace(/(?:\r?\n)+$/, '');
    const fence = codeFenceFor(rawBody);
    return [fence, rawBody, fence].join(newline) + eol;
  }
  const lines = keepsCentering(targetType) && ALIGN_BLOCK_PATTERN.test(body.trim())
    ? body.trim().split(/\r?\n/)
    : unwrapBlockLines(body, newline);
  const items = lines.filter(line => line.trim().length > 0);
  const contentLines = items.length ? items : [''];

  let converted = null;
  if (targetType === 'paragraph') converted = lines.join(newline);
  else if (targetType?.startsWith('heading')) {
    const level = Math.max(1, Math.min(6, Number(targetType.at(-1)) || 1));
    converted = contentLines.map(line => `${'#'.repeat(level)} ${line}`).join(newline);
  } else if (targetType === 'bulletList') converted = contentLines.map(line => `- ${line}`).join(newline);
  else if (targetType === 'orderedList') converted = contentLines.map((line, index) => `${index + 1}. ${line}`).join(newline);
  else if (targetType === 'taskList') converted = contentLines.map(line => `- [ ] ${line}`).join(newline);
  else if (targetType === 'blockquote') converted = lines.map(line => line ? `> ${line}` : '>').join(newline);
  else if (targetType === 'codeBlock') {
    const fence = codeFenceFor(lines.join(newline));
    converted = [fence, ...lines, fence].join(newline);
  }
  else if (targetType === 'callout' || targetType?.startsWith('callout:')) {
    const type = targetType.includes(':') ? targetType.split(':')[1] : 'note';
    const calloutMatch = body.match(/^ {0,3}>[ \t]?\[![\w-]+\]([+-]?(?:[ \t]+[^\r\n]*)?)((?:\r?\n[\s\S]*)?)$/);
    if (calloutMatch) {
      converted = `> [!${type}]${calloutMatch[1] || ''}${calloutMatch[2] || ''}`;
    } else {
      converted = [`> [!${type}]`, ...lines.map(line => (line ? `> ${line}` : '>'))].join(newline);
    }
  }
  else if (targetType === 'toggle' || targetType === 'toggleBlock') {
    const firstHeading = body.match(/^ {0,3}(#{1,6})[ \t]+/)?.[1]?.length || 0;
    const [summary = 'Toggle', ...rest] = contentLines;
    const summaryMarkup = firstHeading > 0 ? `<h${firstHeading}>${summary}</h${firstHeading}>` : summary;
    const bodyText = rest.length ? rest.join(newline) : 'Details';
    converted = `<details>${newline}<summary>${summaryMarkup}</summary>${newline.repeat(2)}${bodyText}${newline.repeat(2)}</details>`;
  }
  else if (targetType === 'spoilerBlock') converted = `||${newline.repeat(2)}${lines.join(newline)}${newline.repeat(2)}||`;
  else if (targetType === 'centerBlock') converted = `<div style="text-align: center">${newline.repeat(2)}${lines.join(newline)}${newline.repeat(2)}</div>`;
  else if (targetType === 'rightBlock') converted = `<div style="text-align: right">${newline.repeat(2)}${lines.join(newline)}${newline.repeat(2)}</div>`;

  return converted === null ? raw : converted + eol;
}

export function combineBlocksAsCodeBlock(rawBlocks, newline = '\n') {
  const joined = (rawBlocks || [])
    .map(raw => String(raw ?? '').replace(/(?:\r?\n)+$/, ''))
    .filter(block => block.length > 0)
    .join(`${newline}${newline}`);
  const fence = codeFenceFor(joined);
  return [fence, joined, fence].join(newline);
}
