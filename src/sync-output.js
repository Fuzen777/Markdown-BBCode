// ==> Section 1 - Sync Output Configuration & Schema <==
import { documentToBBCodeWithWarnings, isMdbbcode, readDocumentSource } from './document-format.js';
import { stripMarkdownFormatting } from './markdown.js';
import { normalizeFolderPath, folderPathKey, parentDirectory, joinPath } from './folder-browser-model.js';

export const SYNC_TO_KEY = 'syncTo';
export const SYNC_OUTPUT_FORMATS = Object.freeze(['bbcode', 'plain', 'markdown']);
export const SYNC_FORMAT_LABELS = Object.freeze({
  bbcode: 'BBCode',
  plain: 'Plain Text',
  markdown: 'Markdown',
});

const SIBLING_EXTENSION_PATTERN = /^\.[A-Za-z0-9][A-Za-z0-9._-]*$/;
const INVALID_SEGMENT_CHAR_PATTERN = /[*?"<>|:]/;

function hasControlChar(text) {
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function normalizeSyncFormat(value) {
  if (typeof value !== 'string') return 'bbcode';
  const normalized = value.trim().toLowerCase();
  return SYNC_OUTPUT_FORMATS.includes(normalized) ? normalized : 'bbcode';
}

function parseSyncEntry(rawEntry) {
  if (typeof rawEntry === 'string') {
    const trimmed = rawEntry.trim();
    if (!trimmed) return null;
    return { path: trimmed, format: 'bbcode', invalidFormat: null };
  }
  if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) return null;
  const rawPath = typeof rawEntry.path === 'string' ? rawEntry.path.trim() : '';
  if (!rawPath) return null;
  if (rawEntry.format === undefined || rawEntry.format === null || rawEntry.format === '') {
    return { path: rawPath, format: 'bbcode', invalidFormat: null };
  }
  if (typeof rawEntry.format === 'string') {
    const trimmedFormat = rawEntry.format.trim().toLowerCase();
    if (!trimmedFormat) return { path: rawPath, format: 'bbcode', invalidFormat: null };
    if (SYNC_OUTPUT_FORMATS.includes(trimmedFormat)) {
      return { path: rawPath, format: trimmedFormat, invalidFormat: null };
    }
    return { path: rawPath, format: 'bbcode', invalidFormat: rawEntry.format.trim() };
  }
  return { path: rawPath, format: 'bbcode', invalidFormat: String(rawEntry.format) };
}

export function normalizeSyncTargets(raw) {
  const source = typeof raw?.toJSON === 'function' ? raw.toJSON() : raw;
  if (source === undefined || source === null || source === '') return [];
  const rawList = Array.isArray(source) ? source : [source];
  const targets = [];
  for (const item of rawList) {
    const entry = parseSyncEntry(item);
    if (entry) targets.push(entry);
  }
  return targets;
}

export function serializeSyncTargets(targets) {
  const items = normalizeSyncTargets(targets);
  if (!items.length) return null;
  const allDefault = items.every(item => item.format === 'bbcode' && !item.invalidFormat);
  if (allDefault) {
    if (items.length === 1) return items[0].path;
    return items.map(item => item.path);
  }
  return items.map(item => ({
    path: item.path,
    format: item.invalidFormat || item.format,
  }));
}

export function readSyncToProperty(source) {
  if (!source || !/^\uFEFF?---/.test(source) || !source.includes(SYNC_TO_KEY)) return [];
  try {
    return normalizeSyncTargets(readDocumentSource(source).yaml?.get(SYNC_TO_KEY));
  } catch {
    return [];
  }
}

// ==> Section 2 - Path Resolution & Deduplication <==
function splitRootAndRemainder(rawPath) {
  const normalized = rawPath.replace(/^\\\\\?\\UNC\\/i, '\\\\').replace(/^\\\\\?\\/, '');
  const uncMatch = normalized.match(/^\\\\([^\\/]+)[\\/]([^\\/]+)(?:[\\/](.*))?$/);
  if (uncMatch) {
    return {
      kind: 'unc',
      root: `\\\\${uncMatch[1]}\\${uncMatch[2]}`,
      separator: '\\',
      remainder: uncMatch[3] || '',
    };
  }
  const driveMatch = normalized.match(/^([A-Za-z]:)[\\/](.*)$/);
  if (driveMatch) {
    return {
      kind: 'drive',
      root: `${driveMatch[1]}\\`,
      separator: '\\',
      remainder: driveMatch[2] || '',
    };
  }
  if (normalized.startsWith('/')) {
    return {
      kind: 'posix',
      root: '/',
      separator: '/',
      remainder: normalized.slice(1),
    };
  }
  return null;
}

function validateSegments(segments) {
  for (const segment of segments) {
    if (INVALID_SEGMENT_CHAR_PATTERN.test(segment)) {
      return `Invalid sync target path segment: ${segment}`;
    }
  }
  return null;
}

function resolveAbsoluteWithSegments(rootInfo, rawSegments) {
  const stack = [];
  for (const segment of rawSegments) {
    if (!segment || segment === '.') continue;
    if (segment === '..') {
      if (stack.length) stack.pop();
      continue;
    }
    stack.push(segment);
  }
  if (!stack.length) {
    return { path: null, error: 'Sync target must include a filename.' };
  }
  const segmentError = validateSegments(stack);
  if (segmentError) return { path: null, error: segmentError };
  const joined = stack.join(rootInfo.separator);
  const full = rootInfo.root.endsWith(rootInfo.separator)
    ? `${rootInfo.root}${joined}`
    : `${rootInfo.root}${rootInfo.separator}${joined}`;
  return { path: normalizeFolderPath(full), error: null };
}

function sourceBaseName(sourcePath) {
  const clean = normalizeFolderPath(sourcePath);
  const name = clean.split(/[\\/]/).at(-1) || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

export function resolveSyncTargetPath(sourcePath, rawTarget) {
  const trimmed = typeof rawTarget === 'string' ? rawTarget.trim() : '';
  if (!trimmed) return { path: null, error: 'Sync target path cannot be empty.' };
  if (hasControlChar(trimmed)) {
    return { path: null, error: 'Sync target path contains invalid control characters.' };
  }
  if (/[\\/]$/.test(trimmed)) {
    return { path: null, error: 'Sync target must be a file path, not a folder.' };
  }

  // Sibling extension shorthand (e.g. ".txt", ".bbcode", ".steam.txt").
  if (SIBLING_EXTENSION_PATTERN.test(trimmed)) {
    if (!sourcePath) {
      return { path: null, error: 'Save this document before syncing relative or sibling targets.' };
    }
    const dir = parentDirectory(sourcePath);
    if (!dir) {
      return { path: null, error: 'Could not determine the folder for this document.' };
    }
    const baseName = sourceBaseName(sourcePath);
    if (!baseName) {
      return { path: null, error: 'Could not determine the base filename for this document.' };
    }
    const fileName = `${baseName}${trimmed}`;
    const segmentError = validateSegments([fileName]);
    if (segmentError) return { path: null, error: segmentError };
    return { path: normalizeFolderPath(joinPath(dir, fileName)), error: null };
  }

  if (trimmed === '.' || trimmed === '..') {
    return { path: null, error: 'Sync target must be a file path, not a folder.' };
  }

  // Absolute Windows drive, UNC, or POSIX path.
  const absoluteRoot = splitRootAndRemainder(trimmed);
  if (absoluteRoot) {
    const rawSegments = absoluteRoot.remainder.split(/[\\/]+/).filter(Boolean);
    return resolveAbsoluteWithSegments(absoluteRoot, rawSegments);
  }

  // Relative path resolved against the source document's folder.
  if (!sourcePath) {
    return { path: null, error: 'Save this document before syncing relative or sibling targets.' };
  }
  const baseDir = parentDirectory(sourcePath);
  if (!baseDir) {
    return { path: null, error: 'Could not determine the folder for this document.' };
  }
  const baseRoot = splitRootAndRemainder(baseDir);
  const relSegments = trimmed.split(/[\\/]+/).filter(Boolean);
  if (!baseRoot) {
    const stack = baseDir.split(/[\\/]+/).filter(Boolean);
    for (const segment of relSegments) {
      if (!segment || segment === '.') continue;
      if (segment === '..') {
        if (stack.length) stack.pop();
        continue;
      }
      stack.push(segment);
    }
    if (!stack.length) return { path: null, error: 'Sync target must include a filename.' };
    const segmentError = validateSegments(stack);
    if (segmentError) return { path: null, error: segmentError };
    const separator = baseDir.includes('\\') ? '\\' : '/';
    return { path: normalizeFolderPath(stack.join(separator)), error: null };
  }
  const baseSegments = baseRoot.remainder.split(/[\\/]+/).filter(Boolean);
  return resolveAbsoluteWithSegments(baseRoot, [...baseSegments, ...relSegments]);
}

export function resolveSyncTargets({ sourcePath = null, source = '', autoSyncMdbbcodeTxt = false } = {}) {
  const rawEntries = readSyncToProperty(source).map(entry => ({
    ...entry,
    origin: 'frontmatter',
  }));
  if (autoSyncMdbbcodeTxt && isMdbbcode(sourcePath)) {
    rawEntries.push({
      path: '.txt',
      format: 'bbcode',
      invalidFormat: null,
      origin: 'global',
    });
  }
  const resolved = [];
  const seenKeys = new Set();
  for (const entry of rawEntries) {
    const outcome = resolveSyncTargetPath(sourcePath, entry.path);
    if (outcome.path) {
      const key = folderPathKey(outcome.path);
      if (key && seenKeys.has(key)) continue;
      if (key) seenKeys.add(key);
    }
    resolved.push({
      rawPath: entry.path,
      resolvedPath: outcome.path,
      format: entry.format,
      invalidFormat: entry.invalidFormat,
      origin: entry.origin,
      error: outcome.error,
    });
  }
  return resolved;
}

// ==> Section 3 - Content Conversion & One-Way Sync Execution <==
export function renderSyncContent(source, sourcePath, format, defaultBBCodeTarget = 'nexus') {
  const resolvedFormat = normalizeSyncFormat(format);
  if (resolvedFormat === 'bbcode') {
    const result = documentToBBCodeWithWarnings(source, sourcePath, defaultBBCodeTarget);
    return { content: result.bbcode, warnings: result.warnings || [] };
  }
  const parsed = readDocumentSource(source, isMdbbcode(sourcePath));
  if (resolvedFormat === 'plain') {
    return { content: stripMarkdownFormatting(parsed.body), warnings: [] };
  }
  return { content: parsed.body, warnings: [] };
}

export async function syncDocumentOutputs({
  backend,
  documentRecord,
  documents = [],
  defaultBBCodeTarget = 'nexus',
  autoSyncMdbbcodeTxt = false,
}) {
  const sourcePath = documentRecord?.path || null;
  const source = documentRecord?.content ?? '';
  const targets = resolveSyncTargets({ sourcePath, source, autoSyncMdbbcodeTxt });
  if (!targets.length) {
    return { targets: [], synced: [], unchanged: [], errors: [], warnings: [] };
  }

  const sourceKeys = new Set(
    [documentRecord?.path, documentRecord?.canonicalPath].map(folderPathKey).filter(Boolean),
  );
  const importedKeys = new Set();
  const openTabKeys = new Set();
  if (documentRecord?.importedFrom) {
    const key = folderPathKey(documentRecord.importedFrom);
    if (key) importedKeys.add(key);
  }
  for (const other of documents) {
    if (other?.importedFrom) {
      const importedKey = folderPathKey(other.importedFrom);
      if (importedKey) importedKeys.add(importedKey);
    }
    if (other && other.id !== documentRecord?.id) {
      for (const candidate of [other.path, other.canonicalPath]) {
        const key = folderPathKey(candidate);
        if (key) openTabKeys.add(key);
      }
    }
  }

  const protectedReason = (candidatePath, rawPath) => {
    const key = folderPathKey(candidatePath);
    if (!key) return null;
    if (sourceKeys.has(key)) return `Cannot sync ${rawPath} onto the source file itself.`;
    if (importedKeys.has(key)) return `Cannot sync ${rawPath} onto the original imported file.`;
    if (openTabKeys.has(key)) return `Cannot sync ${rawPath} while it is open in another tab.`;
    return null;
  };

  const renderedByFormat = new Map();
  const warningSet = new Set();
  const synced = [];
  const unchanged = [];
  const errors = [];

  const getRendered = format => {
    if (renderedByFormat.has(format)) return renderedByFormat.get(format);
    let outcome;
    try {
      outcome = { ok: true, ...renderSyncContent(source, sourcePath, format, defaultBBCodeTarget) };
    } catch (error) {
      outcome = { ok: false, message: error?.message || String(error) };
    }
    renderedByFormat.set(format, outcome);
    return outcome;
  };

  for (const target of targets) {
    if (target.error) {
      errors.push({ target, message: target.error });
      continue;
    }
    if (target.invalidFormat) {
      errors.push({
        target,
        message: `Unsupported sync format "${target.invalidFormat}" for ${target.rawPath}. Use bbcode, plain, or markdown.`,
      });
      continue;
    }

    const blocked = protectedReason(target.resolvedPath, target.rawPath);
    if (blocked) {
      errors.push({ target, message: blocked });
      continue;
    }

    try {
      if (typeof backend?.pathInfo === 'function') {
        const info = await backend.pathInfo(target.resolvedPath).catch(() => null);
        if (info?.exists && info.isDir) {
          errors.push({ target, message: `Cannot sync ${target.rawPath}: target is a folder.` });
          continue;
        }
        if (info?.canonicalPath) {
          const canonicalBlocked = protectedReason(info.canonicalPath, target.rawPath);
          if (canonicalBlocked) {
            errors.push({ target, message: canonicalBlocked });
            continue;
          }
        }
      }

      const rendered = getRendered(target.format);
      if (!rendered.ok) {
        errors.push({ target, message: `Sync to ${target.rawPath} failed: ${rendered.message}` });
        continue;
      }
      for (const warning of rendered.warnings) {
        if (warning) warningSet.add(warning);
      }

      let finished = false;
      for (let attempt = 0; attempt < 2 && !finished; attempt++) {
        let existing = null;
        try {
          existing = await backend.readFile(target.resolvedPath);
        } catch (readError) {
          if (readError?.kind !== 'missing') throw readError;
        }
        if (existing?.canonicalPath) {
          const existingBlocked = protectedReason(existing.canonicalPath, target.rawPath);
          if (existingBlocked) {
            errors.push({ target, message: existingBlocked });
            finished = true;
            break;
          }
        }
        if (existing && existing.content === rendered.content) {
          unchanged.push({ target, path: existing.path || target.resolvedPath, status: 'unchanged' });
          finished = true;
          break;
        }
        try {
          const saved = await backend.saveFile(
            target.resolvedPath,
            rendered.content,
            existing ? existing.revision : null,
          );
          synced.push({
            target,
            path: saved?.path || target.resolvedPath,
            status: existing ? 'updated' : 'created',
          });
          finished = true;
        } catch (saveError) {
          if (saveError?.kind === 'conflict' && attempt === 0) continue;
          throw saveError;
        }
      }
    } catch (error) {
      errors.push({ target, message: `Sync to ${target.rawPath} failed: ${error?.message || String(error)}` });
    }
  }

  return {
    targets,
    synced,
    unchanged,
    errors,
    warnings: [...warningSet],
  };
}
