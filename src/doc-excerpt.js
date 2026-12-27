// ==> Section 1 - Pure Local Markdown Excerpt Helpers (Node-safe) <==
import { extractMarkdownHeadings, matchHeadingTargets, cleanHeadingLabel } from './heading-links.js';
import { matchOpeningFence, isClosingFence } from './code-fence.js';

export function normalizeLinkHoverPreviews(value) {
  return value !== false;
}

const EXTERNAL_SCHEME_PATTERN = /^(?:https?:|mailto:|data:|javascript:|blob:|ftp:)/i;
const MARKDOWN_EXT_PATTERN = /\.(?:md|markdown|mdbbcode)$/i;

/**
 * Returns true only for local Markdown targets eligible for hover excerpt previews.
 * Rejects external URLs, pure #heading anchors, trailing-slash folders, and non-Markdown files.
 */
export function isMarkdownPreviewTarget(target, { isWiki = false } = {}) {
  const raw = String(target || '').trim();
  if (!raw || raw.startsWith('#') || EXTERNAL_SCHEME_PATTERN.test(raw)) return false;
  const clean = raw.split(/[?#]/)[0].trim();
  if (!clean || /[\\/]$/.test(clean)) return false;
  if (MARKDOWN_EXT_PATTERN.test(clean)) return true;
  if (isWiki) {
    const fileName = clean.split(/[\\/]/).at(-1) || '';
    return !fileName.includes('.');
  }
  return false;
}

function stripFrontMatter(raw) {
  const text = String(raw ?? '').replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  if (!/^---\s*$/.test(lines[0] || '')) {
    return { body: text, bodyLines: lines, frontMatterTitle: '', bodyStartLine: 0 };
  }
  const closingIndex = lines.slice(1).findIndex(line => /^(?:---|\.\.\.)\s*$/.test(line));
  if (closingIndex < 0) {
    return { body: text, bodyLines: lines, frontMatterTitle: '', bodyStartLine: 0 };
  }
  let frontMatterTitle = '';
  for (let i = 1; i <= closingIndex; i++) {
    const match = lines[i].match(/^title\s*:\s*(.+?)\s*$/i);
    if (match) {
      frontMatterTitle = match[1].replace(/^(['"])(.*)\1$/, '$2').trim();
      break;
    }
  }
  const bodyStartLine = closingIndex + 2;
  const bodyLines = lines.slice(bodyStartLine);
  return {
    body: bodyLines.join('\n'),
    bodyLines,
    frontMatterTitle,
    bodyStartLine,
  };
}

function fileStem(filePath) {
  const name = String(filePath || '').split(/[\\/]/).at(-1) || '';
  return name.replace(/\.[^.]+$/, '') || name || 'Document';
}

function toPlainExcerptLine(line) {
  const trimmed = String(line || '').trim();
  if (!trimmed) return '';
  if (/^<!--[\s\S]*-->$/.test(trimmed)) return '';
  if (/^<!--/.test(trimmed) || /-->$/.test(trimmed)) return '';
  if (/^(?:---+|\*\*\*+|___+)\s*$/.test(trimmed)) return '';
  if (/^!\[[^\]]*\]\([^)]+\)\s*$/.test(trimmed)) return '';
  if (/^\|?(?:\s*:?-+:?\s*\|)+\s*$/.test(trimmed)) return '';
  if (/^<\/?(?:div|details|summary|section|article|br|hr)\b[^>]*>$/i.test(trimmed)) return '';

  let cleaned = trimmed
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s?(?:\[![^\]]+\][+-]?\s*)?/, '')
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+[.)]\s+/, '')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[\[([^[\]|]+)\|([^[\]]+)\]\]/g, '$2')
    .replace(/\[\[([^[\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/\|\|/g, '')
    .replace(/==([^=]+)==/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (cleaned.startsWith('|') && cleaned.endsWith('|')) {
    cleaned = cleaned.slice(1, -1).split('|').map(cell => cell.trim()).filter(Boolean).join(' · ');
  }
  return cleaned;
}

function collectExcerptLines(lines, startLine, maxLines, maxChars, stopAtHeadingLevel = 0) {
  const collected = [];
  let totalChars = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLength = 0;
  let inComment = false;

  for (let i = startLine; i < lines.length; i++) {
    const rawLine = lines[i];
    if (inComment) {
      if (rawLine.includes('-->')) inComment = false;
      continue;
    }
    const strippedQuote = rawLine.replace(/^(?: {0,3}>[ \t]?)+/, '');
    if (!inFence) {
      const openFence = matchOpeningFence(strippedQuote);
      if (openFence) {
        inFence = true;
        fenceChar = openFence.char;
        fenceLength = openFence.length;
        continue;
      }
      if (/^\s*<!--/.test(rawLine)) {
        if (!rawLine.includes('-->')) inComment = true;
        continue;
      }
      const heading = strippedQuote.match(/^(#{1,6})(?:[ \t]+|$)/);
      if (heading) {
        const level = heading[1].length;
        if (stopAtHeadingLevel > 0 && level <= stopAtHeadingLevel) break;
        if (stopAtHeadingLevel === 0) continue;
      }
      const plain = toPlainExcerptLine(rawLine);
      if (!plain) continue;
      const remaining = maxChars - totalChars;
      if (remaining <= 0) break;
      if (plain.length > remaining) {
        const sliced = plain.slice(0, Math.max(0, remaining - 1)).replace(/\s+\S*$/, '') || plain.slice(0, Math.max(0, remaining - 1));
        collected.push(`${sliced.trimEnd()}…`);
        totalChars = maxChars;
        break;
      }
      collected.push(plain);
      totalChars += plain.length + 1;
      if (collected.length >= maxLines) break;
    } else if (isClosingFence(strippedQuote, fenceChar, fenceLength)) {
      inFence = false;
      fenceChar = '';
      fenceLength = 0;
    }
  }
  return collected.join(' ');
}

/**
 * Generates a lightweight plain-text hover preview object for a local Markdown document.
 * Starts under `fragment` when matching heading exists; falls back to the top of the file.
 */
export function extractDocExcerpt(
  markdownSource,
  { filePath = '', folderLabel = '', fragment = '', maxLines = 3, maxChars = 240 } = {},
) {
  const { bodyLines, frontMatterTitle, bodyStartLine } = stripFrontMatter(markdownSource);
  const headings = extractMarkdownHeadings(markdownSource);
  const firstH1 = headings.find(heading => heading.level === 1);
  const title = cleanHeadingLabel(firstH1?.text || frontMatterTitle || '') || fileStem(filePath);

  let sectionTitle = '';
  let excerpt = '';

  if (fragment) {
    const match = matchHeadingTargets(headings, fragment)[0];
    if (match) {
      sectionTitle = match.text;
      const relativeStart = Math.max(0, match.lineIndex - bodyStartLine + 1);
      excerpt = collectExcerptLines(bodyLines, relativeStart, maxLines, maxChars, match.level);
    }
  }

  if (!excerpt) {
    excerpt = collectExcerptLines(bodyLines, 0, maxLines, maxChars, 0);
  }

  return {
    title,
    sectionTitle,
    folderPath: folderLabel || '',
    excerpt,
    empty: !excerpt,
  };
}
