// ==> Section 1 - Pure Image Resize, Safe <img> Tag & Lightbox Zoom Helpers (Node-safe) <==

export const MIN_IMAGE_WIDTH = 80;
export const SNAP_FRACTIONS = Object.freeze([0.25, 0.5, 0.75, 1]);
export const SNAP_TOLERANCE_PX = 14;
export const LIGHTBOX_MIN_ZOOM = 0.25;
export const LIGHTBOX_MAX_ZOOM = 5;

export function parseImageWidth(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const cleaned = String(raw).trim().replace(/px$/i, '');
  if (!/^\d+(?:\.\d+)?$/.test(cleaned)) return null;
  const value = Math.round(Number(cleaned));
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function computeSnappedWidth(rawPx, columnWidth, { shiftKey = false } = {}) {
  const maxWidth = Math.max(MIN_IMAGE_WIDTH, Math.round(Number(columnWidth) || MIN_IMAGE_WIDTH));
  let width = Math.max(MIN_IMAGE_WIDTH, Math.min(maxWidth, Math.round(Number(rawPx) || MIN_IMAGE_WIDTH)));
  let snappedPercent = null;
  if (!shiftKey && maxWidth > MIN_IMAGE_WIDTH) {
    let bestDiff = SNAP_TOLERANCE_PX + 1;
    for (const fraction of SNAP_FRACTIONS) {
      const target = Math.max(MIN_IMAGE_WIDTH, Math.round(maxWidth * fraction));
      const diff = Math.abs(width - target);
      if (diff <= SNAP_TOLERANCE_PX && diff < bestDiff) {
        bestDiff = diff;
        width = target;
        snappedPercent = Math.round(fraction * 100);
      }
    }
  }
  return { width, snappedPercent };
}

const SAFE_IMG_ATTRS = new Set(['src', 'alt', 'title', 'width', 'height', 'referrerpolicy']);
const SAFE_SRC_SCHEME = /^(?:https?:\/\/|\/|\.{1,2}\/|[^:\s]+\/)/i;

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function unescapeAttr(value) {
  return String(value ?? '')
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

/**
 * Safely parses a single standalone `<img ...>` HTML tag containing only safe attributes.
 * Returns null if the tag contains event handlers, styles, unsafe schemes, or extra markup.
 */
export function parseSimpleImgTag(raw) {
  const trimmed = String(raw ?? '').trim();
  const match = trimmed.match(/^<img\b([\s\S]*?)\/?>$/i);
  if (!match) return null;
  const attrSource = match[1];
  const attrs = {};
  let cursor = 0;
  while (cursor < attrSource.length) {
    while (cursor < attrSource.length && /\s/.test(attrSource[cursor])) cursor++;
    if (cursor >= attrSource.length) break;
    const nameMatch = attrSource.slice(cursor).match(/^([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*/);
    if (!nameMatch) return null;
    const name = nameMatch[1].toLowerCase();
    if (!SAFE_IMG_ATTRS.has(name) || name.startsWith('on')) return null;
    cursor += nameMatch[0].length;
    if (attrSource[cursor] !== '=') return null;
    cursor++;
    while (cursor < attrSource.length && /\s/.test(attrSource[cursor])) cursor++;
    let value = '';
    const quote = attrSource[cursor];
    if (quote === '"' || quote === '\'') {
      cursor++;
      const end = attrSource.indexOf(quote, cursor);
      if (end < 0) return null;
      value = attrSource.slice(cursor, end);
      cursor = end + 1;
    } else {
      const endMatch = attrSource.slice(cursor).match(/^([^\s>]+)/);
      if (!endMatch) return null;
      value = endMatch[1];
      cursor += endMatch[0].length;
    }
    attrs[name] = unescapeAttr(value);
  }
  const src = String(attrs.src || '').trim();
  if (!src || /^(?:javascript|data|vbscript|file):/i.test(src)) return null;
  if (/^[a-z][a-z0-9+.-]*:/i.test(src) && !SAFE_SRC_SCHEME.test(src)) return null;
  return {
    src,
    alt: attrs.alt ?? '',
    title: attrs.title ?? null,
    width: parseImageWidth(attrs.width),
  };
}

/**
 * Formats an image back to Markdown/HTML:
 * - Untouched images without width stay plain `![alt](url)`.
 * - Resized images serialize as `<img src="..." alt="..." width="N">`.
 */
export function formatResizedImageMarkdown({ src, alt = '', title = null, width = null } = {}) {
  const cleanSrc = String(src ?? '').trim();
  const parsedWidth = parseImageWidth(width);
  if (parsedWidth) {
    const parts = [`src="${escapeAttr(cleanSrc)}"`, `alt="${escapeAttr(alt)}"`];
    if (title) parts.push(`title="${escapeAttr(title)}"`);
    parts.push(`width="${parsedWidth}"`);
    return `<img ${parts.join(' ')}>`;
  }
  const cleanAlt = String(alt ?? '').replace(/[\r\n]+/g, ' ').replace(/]/g, '\\]');
  const formattedDest = /[\s()<>]/.test(cleanSrc) ? `<${cleanSrc}>` : cleanSrc;
  const titlePart = title ? ` "${String(title).replace(/"/g, '\\"')}"` : '';
  return `![${cleanAlt}](${formattedDest}${titlePart})`;
}

export function clampZoom(scale, min = LIGHTBOX_MIN_ZOOM, max = LIGHTBOX_MAX_ZOOM) {
  const num = Number(scale);
  if (!Number.isFinite(num)) return 1;
  return Math.max(min, Math.min(max, Number(num.toFixed(3))));
}

export function stepLightboxZoom(scale, direction) {
  const factor = direction > 0 ? 1.25 : 0.8;
  return clampZoom((Number(scale) || 1) * factor);
}
