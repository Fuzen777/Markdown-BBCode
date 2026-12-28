// ==> Section 1 - Pure Online Image URL And Markdown Image Helpers <==
import { matchOpeningFence, isClosingFence } from './code-fence.js';
import { formatResizedImageMarkdown, parseImageWidth } from './image-resize-model.js';

export function isCdnImageUrl(urlObj) {
  if (!urlObj || typeof urlObj.hostname !== 'string') return false;
  const host = urlObj.hostname.toLowerCase();
  const path = urlObj.pathname || '';
  if ((host === 'images.steamusercontent.com' || host === 'steamuserimages-a.akamaihd.net' || host.endsWith('.steamusercontent.com')) && /^\/ugc\//i.test(path)) {
    return true;
  }
  if ((host === 'cdn.discordapp.com' || host === 'media.discordapp.net') && /^\/(?:attachments|emojis|avatars|icons|splashes|banners)\//i.test(path)) {
    return true;
  }
  if (host === 'i.imgur.com' && /^\/[A-Za-z0-9]{5,}(?:\.[a-z0-9]+)?$/i.test(path)) {
    return true;
  }
  if (host === 'staticdelivery.nexusmods.com' && /\/images\//i.test(path)) {
    return true;
  }
  if (host === 'user-images.githubusercontent.com' || host === 'avatars.githubusercontent.com' || host === 'camo.githubusercontent.com' || (host === 'github.com' && /^\/user-attachments\/assets\//i.test(path))) {
    return true;
  }
  if (/^lh\d+\.googleusercontent\.com$/i.test(host) && path.length > 1) {
    return true;
  }
  if (host === 'images.unsplash.com' && /^\/photo-/i.test(path)) {
    return true;
  }
  if ((host === 'pbs.twimg.com' && /^\/media\//i.test(path)) || (host === 'i.redd.it' && path.length > 1)) {
    return true;
  }
  return false;
}

function scanCodeExclusionMask(source) {
  const masked = new Uint8Array(source.length);
  const lines = source.split('\n');
  let offset = 0;
  let inFence = false;
  let fenceChar = '';
  let fenceLength = 0;
  for (const rawLine of lines) {
    const clean = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
    if (!inFence) {
      const opening = matchOpeningFence(clean);
      if (opening) {
        inFence = true;
        fenceChar = opening.char;
        fenceLength = opening.length;
        masked.fill(1, offset, offset + rawLine.length);
      }
    } else {
      masked.fill(1, offset, offset + rawLine.length);
      if (isClosingFence(clean, fenceChar, fenceLength)) {
        inFence = false;
        fenceChar = '';
        fenceLength = 0;
      }
    }
    offset += rawLine.length + 1;
  }
  for (const match of source.matchAll(/(`+)([^\n`]|`(?!\1))*\1/g)) {
    if (!masked[match.index]) masked.fill(1, match.index, match.index + match[0].length);
  }
  return masked;
}

function readBalancedBrackets(source, openIndex) {
  if (source[openIndex] !== '[') return -1;
  let depth = 0;
  for (let i = openIndex; i < source.length; i++) {
    const ch = source[i];
    if (ch === '\\') { i++; continue; }
    if (ch === '\n') return -1;
    if (ch === '[') depth++;
    else if (ch === ']') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function readLinkDestination(source, openParenIndex) {
  if (source[openParenIndex] !== '(') return null;
  let i = openParenIndex + 1;
  while (i < source.length && (source[i] === ' ' || source[i] === '\t')) i++;
  let src = '';
  if (source[i] === '<') {
    const closeAngle = source.indexOf('>', i + 1);
    if (closeAngle < 0 || source.slice(i, closeAngle).includes('\n')) return null;
    src = source.slice(i + 1, closeAngle).trim();
    i = closeAngle + 1;
  } else {
    let parenDepth = 0;
    const destStart = i;
    while (i < source.length) {
      const ch = source[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '(') parenDepth++;
      else if (ch === ')') {
        if (parenDepth === 0) break;
        parenDepth--;
      } else if (/\s/.test(ch)) {
        break;
      }
      i++;
    }
    src = source.slice(destStart, i).trim();
  }
  let closeParen = i;
  while (closeParen < source.length && source[closeParen] !== ')') {
    if (source[closeParen] === '\n') return null;
    if (source[closeParen] === '\\') closeParen++;
    closeParen++;
  }
  if (source[closeParen] !== ')') return null;
  return { src, end: closeParen + 1 };
}

export function findMarkdownImages(raw) {
  const source = String(raw || '');
  if (!source) return [];
  const masked = scanCodeExclusionMask(source);
  const hits = [];
  for (let i = 0; i < source.length; i++) {
    if (masked[i]) continue;
    if (source[i] === '\\') { i++; continue; }
    if (source[i] === '!' && source[i + 1] === '[') {
      const altEnd = readBalancedBrackets(source, i + 1);
      if (altEnd >= 0 && source[altEnd + 1] === '(') {
        const dest = readLinkDestination(source, altEnd + 1);
        if (dest) {
          hits.push({
            kind: 'markdown',
            from: i,
            to: dest.end,
            alt: source.slice(i + 2, altEnd),
            src: dest.src,
          });
          i = dest.end - 1;
          continue;
        }
      }
    }
    if (source.slice(i, i + 4) === '<!--') {
      const endComment = source.indexOf('-->', i + 4);
      i = endComment >= 0 ? endComment + 2 : source.length;
      continue;
    }
    if (source[i] === '<' && /^<img\b/i.test(source.slice(i))) {
      const closeTag = source.indexOf('>', i + 4);
      if (closeTag >= 0) {
        const rawTag = source.slice(i, closeTag + 1);
        const srcMatch = rawTag.match(/\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const altMatch = rawTag.match(/\balt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        const widthMatch = rawTag.match(/\bwidth\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
        hits.push({
          kind: 'html',
          from: i,
          to: closeTag + 1,
          alt: altMatch ? (altMatch[1] ?? altMatch[2] ?? altMatch[3] ?? '') : '',
          src: srcMatch ? (srcMatch[1] ?? srcMatch[2] ?? srcMatch[3] ?? '') : '',
          width: widthMatch ? parseImageWidth(widthMatch[1] ?? widthMatch[2] ?? widthMatch[3] ?? '') : null,
        });
        i = closeTag;
      }
    }
  }
  return hits;
}

export function replaceMarkdownImageAt(raw, ordinal, replacement) {
  const source = String(raw || '');
  const hits = findMarkdownImages(source);
  const target = hits[ordinal];
  if (!target) return null;
  if (replacement === null) {
    let next = source.slice(0, target.from) + source.slice(target.to);
    // Clean up an empty link wrapper `[](url)` left behind if deleting the sole image inside a linked image.
    const trailingMatch = source.slice(target.to).match(/^\]\((?:[^()\r\n]|\([^()\r\n]*\))*\)/);
    if (target.from > 0 && source[target.from - 1] === '[' && trailingMatch) {
      next = source.slice(0, target.from - 1) + source.slice(target.to + trailingMatch[0].length);
    }
    return next.replace(/^[ \t]+\n/gm, '').replace(/\n{3,}/g, '\n\n');
  }
  const formatted = formatResizedImageMarkdown({
    src: replacement.src,
    alt: replacement.alt,
    title: replacement.title ?? null,
    width: replacement.width !== undefined ? replacement.width : target.width ?? null,
  });
  return source.slice(0, target.from) + formatted + source.slice(target.to);
}

// ==> Section 2 - Browser Signed-URL-Safe Image Retry And Proxy Fallback <==
const blobUrlsByImage = new WeakMap();

function revokeTrackedBlob(img) {
  const existing = blobUrlsByImage.get(img);
  if (existing && typeof URL?.revokeObjectURL === 'function') {
    URL.revokeObjectURL(existing);
  }
  blobUrlsByImage.delete(img);
}

function base64PayloadToUrl(dataBase64, mime) {
  const safeMime = /^image\/[a-z0-9.+-]+$/i.test(String(mime || '')) ? mime : 'image/png';
  if (typeof URL?.createObjectURL === 'function' && typeof atob === 'function') {
    const binary = atob(dataBase64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return { url: URL.createObjectURL(new Blob([bytes], { type: safeMime })), isBlob: true };
  }
  return { url: `data:${safeMime};base64,${dataBase64}`, isBlob: false };
}

export async function loadImageViaProxy(img, rawUrl, fetchRemoteImage) {
  if (!img || !rawUrl || typeof fetchRemoteImage !== 'function') return false;
  if (!img.dataset.originalSrc) img.dataset.originalSrc = rawUrl;
  try {
    const payload = await fetchRemoteImage(rawUrl);
    if (!img.isConnected || !payload?.dataBase64) return false;
    revokeTrackedBlob(img);
    const { url, isBlob } = base64PayloadToUrl(payload.dataBase64, payload.mime);
    if (isBlob) blobUrlsByImage.set(img, url);
    delete img.dataset.broken;
    img.src = url;
    return true;
  } catch {
    return false;
  }
}

export async function reloadImageSafely(img, rawUrl, { fetchRemoteImage = null, onDone = null } = {}) {
  if (!img || !rawUrl) return false;
  if (!img.dataset.originalSrc) img.dataset.originalSrc = rawUrl;
  img.dataset.proxyAttempted = rawUrl;
  delete img.dataset.broken;
  revokeTrackedBlob(img);

  // First try direct cache-bypass CORS fetch using the exact unmodified URL (preserves HMAC signatures).
  try {
    const response = await fetch(rawUrl, { cache: 'reload', mode: 'cors', referrerPolicy: 'no-referrer' });
    if (response?.ok) {
      const contentType = String(response.headers?.get?.('content-type') || '').toLowerCase();
      if (!contentType || contentType.startsWith('image/') || contentType === 'application/octet-stream') {
        const blob = await response.blob();
        if (img.isConnected && typeof URL?.createObjectURL === 'function') {
          const objectUrl = URL.createObjectURL(blob);
          blobUrlsByImage.set(img, objectUrl);
          img.src = objectUrl;
          onDone?.(true);
          return true;
        }
      }
    }
  } catch { /* fall through to proxy / DOM reload */ }

  // Second, try backend proxy if available (handles hotlink/CORS restrictions without mutating query params).
  if (typeof fetchRemoteImage === 'function') {
    const proxied = await loadImageViaProxy(img, rawUrl, fetchRemoteImage);
    if (proxied) {
      onDone?.(true);
      return true;
    }
  }

  // Final fallback: reset and restore the exact signed URL without altering query parameters.
  img.src = '';
  requestAnimationFrame(() => {
    if (img.isConnected) img.src = rawUrl;
    onDone?.(false);
  });
  return false;
}
