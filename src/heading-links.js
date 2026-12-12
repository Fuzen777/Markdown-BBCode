// ==> Section 1 - Pure Heading Anchor & Disambiguation Helpers (Node-safe) <==
import { matchOpeningFence, isClosingFence } from './code-fence.js';

export const INTERNAL_LINK_WARNING = 'Internal heading links are exported as plain text.';

/**
 * Strips inline formatting from heading text so outline labels and slugs stay legible.
 */
export function cleanHeadingLabel(raw) {
  return String(raw ?? '')
    .replace(/<span\s+style=(['"])\s*(?:color|font-family):[^'"]+\1\s*>([\s\S]*?)<\/span>/gi, '$2')
    .replace(/<\/?(?:u|b|strong|i|em|s|del|code|kbd|mark|sup|sub)\b[^>]*>/gi, '')
    .replace(/\[\[([^[\]|]+)\|([^[\]]+)\]\]/g, '$2')
    .replace(/\[\[([^[\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\|\|/g, '')
    .replace(/[`*_~]/g, '')
    .trim();
}

/**
 * Computes a clean anchor slug from heading text without numeric disambiguation suffixes.
 */
export function slugifyHeading(text) {
  return cleanHeadingLabel(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
}

export function isInternalAnchorHref(href) {
  return typeof href === 'string' && /^#[^\s]/.test(href.trim());
}

/**
 * Splits a Markdown link href or wiki target into `{ filePart, fragment }`.
 * External HTTP(S) and mailto URLs never yield an internal heading fragment.
 */
export function parseLinkAnchor(rawTarget, { isWiki = false } = {}) {
  const trimmed = String(rawTarget || '').trim();
  if (!trimmed) return { filePart: '', fragment: '' };
  if (/^(?:https?:\/\/|mailto:|data:|javascript:|blob:|ftp:)/i.test(trimmed)) {
    return { filePart: trimmed, fragment: '' };
  }
  const hashIndex = trimmed.indexOf('#');
  if (hashIndex < 0) {
    return { filePart: trimmed, fragment: '' };
  }
  const filePart = trimmed.slice(0, hashIndex).trim();
  const fragment = trimmed.slice(hashIndex + 1).trim();
  if (!filePart && !fragment) return { filePart: '', fragment: '' };
  if (isWiki && !filePart) return { filePart: '', fragment };
  return { filePart, fragment };
}

/**
 * Computes hierarchical parent section paths (e.g. "Setup › Config") for headings in order.
 */
export function enrichOutlineHeadings(outlineHeadings) {
  const stack = [];
  return (outlineHeadings || []).map(heading => {
    const level = Math.max(1, Math.min(6, Number(heading.level) || 1));
    while (stack.length && stack.at(-1).level >= level) stack.pop();
    const parentPath = stack.map(entry => entry.text).join(' › ');
    const text = heading.text || `Heading ${level}`;
    const slug = heading.slug || slugifyHeading(text);
    const enriched = { ...heading, level, text, slug, parentPath };
    stack.push(enriched);
    return enriched;
  });
}

/**
 * Extracts ATX and HTML toggle summary headings from raw Markdown while skipping YAML frontmatter and fenced code.
 */
export function extractMarkdownHeadings(source) {
  const normalized = String(source ?? '').replace(/^\uFEFF/, '');
  const lines = normalized.split('\n');
  const rawHeadings = [];
  let offset = 0;
  let lineStart = 0;

  if (/^---\r?$/.test(lines[0] || '')) {
    const closing = lines.slice(1).findIndex(line => /^(?:---|\.\.\.)\r?$/.test(line));
    if (closing >= 0) {
      const skipCount = closing + 2;
      for (let i = 0; i < skipCount; i++) offset += lines[i].length + 1;
      lineStart = skipCount;
    }
  }

  let inFence = false;
  let fenceChar = '';
  let fenceLength = 0;
  for (let i = lineStart; i < lines.length; i++) {
    const line = lines[i];
    const textLine = line.endsWith('\r') ? line.slice(0, -1) : line;
    const strippedQuote = textLine.replace(/^(?: {0,3}>[ \t]?)+/, '');
    if (!inFence) {
      const openFence = matchOpeningFence(strippedQuote);
      if (openFence) {
        inFence = true;
        fenceChar = openFence.char;
        fenceLength = openFence.length;
      } else {
        const atx = strippedQuote.match(/^(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*$/);
        const toggleHeading = !atx ? strippedQuote.match(/^<summary>\s*<h([1-6])>([\s\S]*?)<\/h\1>\s*<\/summary>$/i) : null;
        if (atx) {
          const level = atx[1].length;
          const text = cleanHeadingLabel(atx[2] || '') || `Heading ${level}`;
          rawHeadings.push({
            level,
            text,
            lineIndex: i,
            totalLines: lines.length,
            charStart: offset,
            charEnd: offset + textLine.length,
          });
        } else if (toggleHeading) {
          const level = Number(toggleHeading[1]);
          const text = cleanHeadingLabel(toggleHeading[2] || '') || `Heading ${level}`;
          rawHeadings.push({
            level,
            text,
            lineIndex: i,
            totalLines: lines.length,
            charStart: offset,
            charEnd: offset + textLine.length,
          });
        }
      }
    } else if (isClosingFence(strippedQuote, fenceChar, fenceLength)) {
      inFence = false;
      fenceChar = '';
      fenceLength = 0;
    }
    offset += line.length + 1;
  }

  return enrichOutlineHeadings(rawHeadings);
}

/**
 * Returns every heading matching a raw `#fragment` by case-insensitive title or normalized slug.
 */
export function matchHeadingTargets(headings, rawFragment) {
  let fragment = String(rawFragment || '').replace(/^#+/, '').trim();
  if (!fragment) return [];
  try { fragment = decodeURIComponent(fragment); } catch { /* keep literal */ }
  const lower = fragment.toLowerCase();
  const fragmentSlug = slugifyHeading(fragment);
  return (headings || []).filter(heading => {
    const titleLower = String(heading.text || '').trim().toLowerCase();
    const headingSlug = heading.slug || slugifyHeading(heading.text);
    return titleLower === lower || (fragmentSlug && headingSlug === fragmentSlug);
  });
}

/**
 * Filters and scores heading autocomplete suggestions while keeping document order on ties.
 */
export function filterHeadingSuggestions(headings, query, limit = 16) {
  const needle = String(query || '').trim().toLowerCase();
  const needleSlug = slugifyHeading(needle);
  const indexed = (headings || []).map((heading, order) => ({ heading, order }));
  if (!needle) return indexed.slice(0, limit).map(item => item.heading);

  return indexed
    .map(({ heading, order }) => {
      const lower = String(heading.text || '').toLowerCase();
      const slug = heading.slug || slugifyHeading(heading.text);
      let score = -1;
      if (lower === needle || slug === needleSlug) score = 1000;
      else if (lower.startsWith(needle) || (needleSlug && slug.startsWith(needleSlug))) score = 700;
      else if (lower.includes(needle) || (needleSlug && slug.includes(needleSlug))) score = 400;
      return { heading, order, score };
    })
    .filter(hit => hit.score >= 0)
    .sort((a, b) => b.score - a.score || a.order - b.order)
    .slice(0, limit)
    .map(hit => hit.heading);
}

/**
 * Extracts a Markdown `[label](href)` or `[[target]]` link target enclosing a character offset in source text.
 */
export function sourceLinkAtOffset(source, offset) {
  const text = String(source || '');
  const pos = Math.max(0, Math.min(Number(offset) || 0, text.length));
  const lineStart = text.lastIndexOf('\n', Math.max(0, pos - 1)) + 1;
  const lineEndRaw = text.indexOf('\n', pos);
  const lineEnd = lineEndRaw < 0 ? text.length : lineEndRaw;
  const line = text.slice(lineStart, lineEnd);
  const col = pos - lineStart;

  for (const match of line.matchAll(/\[\[([^[\]\r\n|]+?)(?:\|([^[\]\r\n]+?))?\]\]/g)) {
    const start = match.index;
    const end = start + match[0].length;
    if (col >= start && col <= end) {
      return { isWiki: true, href: match[1].trim() };
    }
  }
  for (const match of line.matchAll(/(?<!!)\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    const start = match.index;
    const end = start + match[0].length;
    if (col >= start && col <= end) {
      return { isWiki: false, href: match[2].trim() };
    }
  }
  return null;
}
