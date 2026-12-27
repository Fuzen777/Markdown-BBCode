// ==> Section 1 - Fast Workspace File Linking Index <==
import { clampInteger } from './lint/lint-config.js';
import {
  normalizeFolderPath,
  folderPathKey,
  parentDirectory,
  displayFileName,
  joinPath,
} from './folder-browser-model.js';

export const LINK_DEPTH_RANGE = Object.freeze({ min: 0, max: 12 });
export const LINK_UP_RANGE = Object.freeze({ min: 0, max: 6 });

const HANDLED_FILE_RE = /\.(md|markdown|mdbbcode|txt|bbcode)$/i;

export function normalizeLinkSearchSettings(value) {
  const source = value && typeof value === 'object' ? value : {};
  return {
    maxDepth: clampInteger(source.maxDepth, LINK_DEPTH_RANGE, 5),
    maxUp: clampInteger(source.maxUp, LINK_UP_RANGE, 1),
  };
}

export function linkTitleFromFile(entryOrName) {
  const isDir = Boolean(typeof entryOrName === 'object' && entryOrName?.isDir);
  const name = typeof entryOrName === 'string' ? entryOrName : (entryOrName?.name || entryOrName?.path?.split(/[\\/]/).at(-1) || '');
  return displayFileName(name, { isDir });
}

export function computeSearchRoots({ folderRoot = null, rootLocked = false, activePath = null, maxUp = 1 } = {}) {
  const settings = normalizeLinkSearchSettings({ maxUp });
  const baseRoot = folderRoot ? normalizeFolderPath(folderRoot) : parentDirectory(activePath);
  if (!baseRoot) return [];

  const roots = [];
  const seen = new Set();
  const pushRoot = candidate => {
    const clean = normalizeFolderPath(candidate);
    const key = folderPathKey(clean);
    if (!clean || !key || seen.has(key)) return;
    seen.add(key);
    roots.push(clean);
  };

  pushRoot(baseRoot);
  if (folderRoot && rootLocked) return roots;

  let cursor = baseRoot;
  for (let step = 0; step < settings.maxUp; step++) {
    const parent = parentDirectory(cursor);
    if (!parent || parentDirectory(parent) === null) break;
    pushRoot(parent);
    cursor = parent;
  }
  return roots;
}

function splitCleanPath(filePath) {
  const clean = normalizeFolderPath(filePath).replace(/\\/g, '/');
  if (!clean) return { root: '', parts: [] };
  const winMatch = clean.match(/^([A-Za-z]:)(?:\/(.*))?$/);
  if (winMatch) {
    return {
      root: winMatch[1].toLowerCase(),
      parts: (winMatch[2] || '').split('/').filter(Boolean),
    };
  }
  if (clean.startsWith('/')) {
    return { root: '/', parts: clean.slice(1).split('/').filter(Boolean) };
  }
  return { root: '', parts: clean.split('/').filter(Boolean) };
}

function encodeHrefPath(pathText) {
  return pathText.split('/').map(segment => encodeURIComponent(segment)).join('/').replaceAll('(', '%28').replaceAll(')', '%29');
}

export function relativeMarkdownHref(fromFilePath, targetFilePath, { isDir = false } = {}) {
  const targetClean = normalizeFolderPath(targetFilePath).replace(/\\/g, '/');
  if (!targetClean) return '';
  let result;
  if (!fromFilePath) {
    const base = targetClean.split('/').at(-1) || targetClean;
    result = encodeHrefPath(base);
  } else {
    const fromDir = parentDirectory(fromFilePath) || fromFilePath;
    const fromParsed = splitCleanPath(fromDir);
    const toParsed = splitCleanPath(targetClean);
    if (fromParsed.root !== toParsed.root) {
      result = encodeHrefPath(targetClean);
    } else {
      let common = 0;
      while (
        common < fromParsed.parts.length
        && common < toParsed.parts.length
        && fromParsed.parts[common].toLowerCase() === toParsed.parts[common].toLowerCase()
      ) {
        common++;
      }
      const up = Array(fromParsed.parts.length - common).fill('..');
      const down = toParsed.parts.slice(common);
      const segments = [...up, ...down];
      result = segments.length ? encodeHrefPath(segments.join('/')) : (isDir ? '.' : encodeHrefPath(toParsed.parts.at(-1) || targetClean));
    }
  }
  return isDir && result && !result.endsWith('/') ? `${result}/` : result;
}

export function resolveLocalLinkPath(fromFilePath, rawHref, indexedFiles = []) {
  const trimmed = String(rawHref || '').trim();
  if (!trimmed || trimmed.startsWith('#') || /^(?:https?:|mailto:|data:|javascript:|blob:)/i.test(trimmed)) return null;
  const withoutHash = trimmed.split('#')[0].split('?')[0];
  if (!withoutHash) return null;
  let decoded = withoutHash;
  try { decoded = decodeURIComponent(withoutHash); } catch { /* keep literal */ }
  const isTrailingSlash = /[\\/]$/.test(decoded);
  const cleaned = decoded.replace(/[\\/]+$/, '');
  const lookup = cleaned || decoded;

  let resolved = null;
  if (/^(?:[A-Za-z]:[\\/]|\\\\)/.test(decoded)) {
    resolved = normalizeFolderPath(lookup);
  } else if (fromFilePath) {
    const baseDir = parentDirectory(fromFilePath);
    if (!baseDir) return null;
    const baseParsed = splitCleanPath(baseDir);
    const parts = [...baseParsed.parts];
    for (const seg of lookup.replace(/\\/g, '/').split('/')) {
      if (!seg || seg === '.') continue;
      if (seg === '..') {
        if (parts.length) parts.pop();
        continue;
      }
      parts.push(seg);
    }
    const separator = baseDir.includes('\\') || /^[A-Za-z]:/.test(baseParsed.root) ? '\\' : '/';
    if (baseParsed.root === '/') resolved = '/' + parts.join('/');
    else resolved = (baseParsed.root ? baseParsed.root.toUpperCase() + separator : '') + parts.join(separator);
  }
  if (resolved) {
    const key = folderPathKey(resolved);
    const indexed = indexedFiles.find(entry => folderPathKey(entry.path) === key && (!isTrailingSlash || entry.isDir))
      || indexedFiles.find(entry => folderPathKey(entry.path) === key);
    if (indexed) return indexed.path;
    if (isTrailingSlash || HANDLED_FILE_RE.test(resolved)) return resolved;
    const withMd = indexedFiles.find(entry => !entry.isDir && folderPathKey(entry.path) === folderPathKey(`${resolved}.md`));
    if (withMd) return withMd.path;
  }
  const suffixKey = lookup.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase();
  const suffixHit = indexedFiles.find(entry => entry.path.replace(/\\/g, '/').toLowerCase().endsWith('/' + suffixKey));
  return suffixHit ? suffixHit.path : null;
}

export function resolveWikiLinkTarget(rawTarget, indexedFiles = [], activePath = null) {
  const clean = String(rawTarget || '').split('#')[0].trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!clean) return null;
  const isDirTarget = /\/$/.test(clean);
  const targetClean = isDirTarget ? clean.replace(/\/+$/, '') : clean;
  if (!targetClean) return null;
  const targetLower = targetClean.toLowerCase();
  const activeDirKey = folderPathKey(parentDirectory(activePath));

  const sameDir = entry => activeDirKey && folderPathKey(parentDirectory(entry.path)) === activeDirKey;
  const sortWithActiveDir = list => [...list].sort((a, b) => Number(sameDir(b)) - Number(sameDir(a)) || a.path.length - b.path.length);
  const candidates = isDirTarget ? indexedFiles.filter(entry => entry.isDir) : indexedFiles;

  if (targetClean.includes('/')) {
    const exactSuffixes = candidates.filter(entry => {
      const normalized = entry.path.replace(/\\/g, '/').toLowerCase();
      const noExt = entry.isDir ? normalized : normalized.replace(HANDLED_FILE_RE, '');
      const rel = entry.relPath?.toLowerCase() || '';
      const relNoExt = entry.isDir ? rel : rel.replace(HANDLED_FILE_RE, '');
      return normalized.endsWith('/' + targetLower) || noExt.endsWith('/' + targetLower)
        || rel === targetLower || relNoExt === targetLower;
    });
    if (exactSuffixes.length) return sortWithActiveDir(exactSuffixes)[0].path;
  }

  const exactFile = candidates.filter(entry => entry.name.toLowerCase() === targetLower);
  if (exactFile.length) return sortWithActiveDir(exactFile)[0].path;

  if (!isDirTarget) {
    const exactStem = candidates.filter(entry => !entry.isDir && linkTitleFromFile(entry).toLowerCase() === targetLower);
    if (exactStem.length) return sortWithActiveDir(exactStem)[0].path;
  }

  if (activePath) {
    const siblingDir = parentDirectory(activePath);
    if (siblingDir) {
      return joinPath(siblingDir, isDirTarget || HANDLED_FILE_RE.test(targetClean) ? targetClean : `${targetClean}.md`);
    }
  }
  return null;
}

export function formatWikiTarget(entry, allEntries = [], activePath = null, folderRoot = null) {
  const isDir = Boolean(entry?.isDir);
  const stem = linkTitleFromFile(entry);
  const duplicates = allEntries.filter(other => Boolean(other?.isDir) === isDir && linkTitleFromFile(other).toLowerCase() === stem.toLowerCase());
  let target;
  if (duplicates.length <= 1) {
    target = stem;
  } else if (entry.relPath) {
    const relClean = entry.relPath.replace(/\\/g, '/').replace(/\/+$/, '');
    target = isDir ? relClean : relClean.replace(HANDLED_FILE_RE, '');
  } else {
    const rel = activePath
      ? decodeURIComponent(relativeMarkdownHref(activePath, entry.path))
      : (folderRoot ? entry.path.replace(folderRoot, '').replace(/^[\\/]+/, '') : stem);
    const stripped = rel.replace(/\\/g, '/').replace(/^(?:\.\.\/)+/, '').replace(/\/+$/, '');
    target = (isDir ? stripped : stripped.replace(HANDLED_FILE_RE, '')) || stem;
  }
  return isDir && target && !target.endsWith('/') ? `${target}/` : target;
}

function relativeDisplayPath(entry, baseRoot) {
  if (entry.relPath) return entry.relPath.replace(/\\/g, '/');
  const full = normalizeFolderPath(entry.path).replace(/\\/g, '/');
  const rootClean = baseRoot ? normalizeFolderPath(baseRoot).replace(/\\/g, '/').replace(/\/$/, '') : '';
  if (rootClean && full.toLowerCase().startsWith(rootClean.toLowerCase() + '/')) {
    return full.slice(rootClean.length + 1);
  }
  return entry.name || full.split('/').at(-1) || full;
}

function scoreEntry(entry, needle, hasSpace, activeDirKey, activeKey) {
  const title = linkTitleFromFile(entry).toLowerCase();
  const name = entry.name.toLowerCase();
  const rel = entry.relPath.toLowerCase();
  let score = 0;

  if (!needle) {
    score = 100;
  } else if (hasSpace) {
    if (title === needle || name === needle) score = 1000;
    else if (title.startsWith(needle) || name.startsWith(needle)) score = 650;
    else if (title.includes(needle)) score = 420;
    else if (rel.includes(needle)) score = 240;
    else return -1;
  } else {
    const titleCompact = title.replace(/\s+/g, '');
    const nameCompact = name.replace(/\s+/g, '');
    const relCompact = rel.replace(/\s+/g, '');
    if (title === needle || name === needle) score = 1000;
    else if (titleCompact === needle || nameCompact === needle) score = 900;
    else if (title.startsWith(needle) || name.startsWith(needle)) score = 650;
    else if (titleCompact.startsWith(needle) || nameCompact.startsWith(needle)) score = 580;
    else if (title.includes(needle)) score = 420;
    else if (titleCompact.includes(needle)) score = 360;
    else if (rel.includes(needle)) score = 240;
    else if (relCompact.includes(needle)) score = 200;
    else return -1;
  }

  if (activeDirKey && folderPathKey(parentDirectory(entry.path)) === activeDirKey) score += 25;
  if (activeKey && folderPathKey(entry.path) === activeKey) score -= 40;
  return score;
}

export class FileLinkIndex {
  constructor(backend, getScope = () => ({})) {
    this.backend = backend;
    this.getScope = getScope;
    this.cache = { key: null, entries: [], roots: [], pending: null };
  }

  invalidate() {
    this.cache.key = null;
  }

  mergeOpenDocuments(diskEntries) {
    const scope = this.getScope();
    const openDocs = Array.isArray(scope.openDocs) ? scope.openDocs : [];
    const displayBase = scope.folderRoot || parentDirectory(scope.activePath);
    const merged = [];
    const seen = new Set();

    const add = (item, fromOpen = false) => {
      if (!item?.path) return;
      const key = folderPathKey(item.path);
      if (!key || seen.has(key)) return;
      seen.add(key);
      const isDir = Boolean(item.isDir);
      const name = item.name || item.path.split(/[\\/]/).at(-1) || '';
      merged.push({
        name,
        path: item.path,
        relPath: item.relPath || relativeDisplayPath({ path: item.path, name }, displayBase),
        kind: item.kind || (isDir ? 'folder' : name.toLowerCase().endsWith('.txt') ? 'txt' : name.toLowerCase().endsWith('.bbcode') ? 'bbcode' : 'markdown'),
        isDir,
        isOpen: fromOpen,
      });
    };

    for (const entry of diskEntries) add(entry, false);
    for (const doc of openDocs) {
      if (doc?.path) add(doc, true);
    }
    return merged;
  }

  async fallbackWalk(roots, maxDepth) {
    const visitedDirs = new Set();
    const seenFiles = new Set();
    const collected = [];
    for (const root of roots) {
      const queue = [{ dir: root, depth: 0 }];
      while (queue.length && collected.length < 5000) {
        const { dir, depth } = queue.shift();
        const dirKey = folderPathKey(dir);
        if (!dirKey || visitedDirs.has(dirKey)) continue;
        visitedDirs.add(dirKey);
        let listing;
        try { listing = await this.backend.listDirectory(dir, false); } catch { continue; }
        for (const entry of listing?.entries || []) {
          if (entry.isDir) {
            const dirItemKey = folderPathKey(entry.path);
            if (dirItemKey && !seenFiles.has(dirItemKey)) {
              seenFiles.add(dirItemKey);
              collected.push({
                name: entry.name,
                path: entry.path,
                relPath: relativeDisplayPath(entry, root),
                kind: 'folder',
                isDir: true,
              });
            }
            if (depth < maxDepth) queue.push({ dir: entry.path, depth: depth + 1 });
          } else {
            const fileKey = folderPathKey(entry.path);
            if (!fileKey || seenFiles.has(fileKey)) continue;
            seenFiles.add(fileKey);
            collected.push({
              name: entry.name,
              path: entry.path,
              relPath: relativeDisplayPath(entry, root),
              kind: entry.kind || 'markdown',
              isDir: false,
            });
          }
        }
      }
    }
    return collected;
  }

  async ensureIndexed() {
    const scope = this.getScope();
    const { maxDepth, maxUp } = normalizeLinkSearchSettings(scope.linkSearch);
    const roots = computeSearchRoots({
      folderRoot: scope.folderRoot,
      rootLocked: scope.rootLocked,
      activePath: scope.activePath,
      maxUp,
    });
    const key = JSON.stringify({ roots, maxDepth });
    if (this.cache.key === key) {
      return this.mergeOpenDocuments(this.cache.entries);
    }
    if (this.cache.pending && this.cache.pendingKey === key) {
      await this.cache.pending;
      return this.mergeOpenDocuments(this.cache.entries);
    }
    const loader = (async () => {
      let entries = [];
      if (roots.length) {
        if (typeof this.backend?.indexWorkspaceFiles === 'function') {
          try {
            entries = await this.backend.indexWorkspaceFiles(roots, maxDepth, 5000) || [];
          } catch {
            entries = await this.fallbackWalk(roots, maxDepth);
          }
        } else if (typeof this.backend?.listDirectory === 'function') {
          entries = await this.fallbackWalk(roots, maxDepth);
        }
      }
      this.cache = { key, entries, roots, pending: null, pendingKey: null };
    })();
    this.cache.pending = loader;
    this.cache.pendingKey = key;
    await loader;
    return this.mergeOpenDocuments(this.cache.entries);
  }

  async search(query, optionsOrLimit = 15) {
    const limit = typeof optionsOrLimit === 'number' ? optionsOrLimit : (optionsOrLimit?.limit ?? 15);
    const filterKind = typeof optionsOrLimit === 'object' ? (optionsOrLimit?.filterKind || 'all') : 'all';
    const scope = this.getScope();
    const entries = await this.ensureIndexed();
    const raw = String(query || '').toLowerCase();
    const hasSpace = raw.includes(' ');
    const needle = hasSpace ? raw : raw.trim();
    const activeDirKey = folderPathKey(parentDirectory(scope.activePath));
    const activeKey = folderPathKey(scope.activePath);

    return entries
      .filter(entry => (filterKind === 'dir' ? Boolean(entry.isDir) : filterKind === 'file' ? !entry.isDir : true))
      .map(entry => ({ entry, score: scoreEntry(entry, needle, hasSpace, activeDirKey, activeKey) }))
      .filter(hit => hit.score >= 0)
      .sort((a, b) => b.score - a.score
        || a.entry.relPath.length - b.entry.relPath.length
        || a.entry.name.toLowerCase().localeCompare(b.entry.name.toLowerCase()))
      .slice(0, limit)
      .map(hit => hit.entry);
  }
}

export function localLinkKind(href) {
  const trimmed = String(href || '').trim();
  if (!trimmed || trimmed.startsWith('#') || /^(?:https?:|mailto:|tel:|data:|javascript:|blob:|ftp:)/i.test(trimmed)) return null;
  const clean = trimmed.split('#')[0].split('?')[0];
  if (!clean) return null;
  return /[\\/]$/.test(clean) ? 'folder' : 'file';
}

export function wikiLinkKind(target) {
  const trimmed = String(target || '').trim();
  if (trimmed.startsWith('#')) return 'heading';
  const clean = trimmed.split('#')[0].trim();
  return /[\\/]$/.test(clean) ? 'folder' : 'file';
}

const MAX_LINK_QUERY_LENGTH = 60;
const BLOCK_PREFIX_ONLY_RE = /^[ \t]*(?:>+|\d+[.)]|[-*+])(?:[ \t]+(?:>+|\d+[.)]|[-*+]))*[ \t]*$/;

// `:query` after a space or an opening bracket, from two letters on so `:D` and `10:30` stay text. `browse` (set by /emoji)
// also accepts a bare colon.
export function detectEmojiTrigger(textBeforeCaret, { browse = false } = {}) {
  const before = String(textBeforeCaret || '');
  if ((before.match(/`/g) || []).length % 2) return null;
  const match = before.match(/(?:^|[\s([{"'*_])(:([a-z][\w+-]*|[+-]1?)?)$/i);
  const query = match?.[2] || '';
  if (!match || query.length > 32 || (!browse && query.length < 2)) return null;
  return { kind: 'emoji', query, hasQuerySpace: false, triggerLength: match[1].length, consumeAfter: 0 };
}

export function detectFileLinkTrigger(textBeforeCaret, textAfterCaret = '') {
  const before = String(textBeforeCaret || '');
  const wikiHeading = before.match(/\[\[([^[\]\r\n#|]*)#([\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)* ?)?$/u);
  if (wikiHeading && !(wikiHeading.index > 0 && before[wikiHeading.index - 1] === '\\')) {
    const fileQuery = wikiHeading[1].trim();
    const query = wikiHeading[2] || '';
    if (query.length > MAX_LINK_QUERY_LENGTH) return null;
    return {
      kind: 'wiki-heading',
      fileQuery,
      query,
      hasQuerySpace: query.includes(' '),
      triggerLength: wikiHeading[0].length,
      consumeAfter: String(textAfterCaret || '').startsWith(']]') ? 2 : 0,
    };
  }
  const wiki = before.match(/\[\[((?:([fdFD]) )?(?:[\p{L}\p{N}./_-]+(?: [\p{L}\p{N}./_-]+)* ?)?)?$/u);
  if (wiki && !(wiki.index > 0 && before[wiki.index - 1] === '\\')) {
    const filterCode = wiki[2]?.toLowerCase();
    const raw = wiki[1] || '';
    const query = filterCode ? raw.slice(2) : raw;
    if (query.length > MAX_LINK_QUERY_LENGTH) return null;
    return {
      kind: 'wiki',
      filterKind: filterCode === 'd' ? 'dir' : filterCode === 'f' ? 'file' : 'all',
      query,
      hasQuerySpace: query.includes(' '),
      triggerLength: wiki[0].length,
      consumeAfter: String(textAfterCaret || '').startsWith(']]') ? 2 : 0,
    };
  }
  const atHeading = before.match(/(?:^|[\s([{"'])@#([\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)* ?)?$/u);
  if (atHeading) {
    const query = atHeading[1] || '';
    if (query.length > MAX_LINK_QUERY_LENGTH) return null;
    return {
      kind: 'at-heading',
      fileQuery: '',
      query,
      hasQuerySpace: query.includes(' '),
      triggerLength: 2 + query.length,
      consumeAfter: 0,
    };
  }
  const at = before.match(/(?:^|[\s([{"'])@((?:([fdFD]) )?(?:[\p{L}\p{N}./_-]+(?: [\p{L}\p{N}./_-]+)* ?)?)?$/u);
  if (at) {
    const filterCode = at[2]?.toLowerCase();
    const raw = at[1] || '';
    const query = filterCode ? raw.slice(2) : raw;
    if (query.length > MAX_LINK_QUERY_LENGTH) return null;
    return {
      kind: 'at',
      filterKind: filterCode === 'd' ? 'dir' : filterCode === 'f' ? 'file' : 'all',
      query,
      hasQuerySpace: query.includes(' '),
      triggerLength: 1 + raw.length,
      consumeAfter: 0,
    };
  }
  const hashHeading = before.match(/(^|[\s([{"'])#([\p{L}\p{N}_-]+(?: [\p{L}\p{N}_-]+)* ?)?$/u);
  if (hashHeading) {
    const hashPos = hashHeading.index + hashHeading[1].length;
    const prefixBeforeHash = before.slice(0, hashPos);
    const insideExplicitLinkHref = hashPos >= 2 && before.slice(hashPos - 2, hashPos) === '](';
    if (prefixBeforeHash && !/^[ \t]+$/.test(prefixBeforeHash) && !BLOCK_PREFIX_ONLY_RE.test(prefixBeforeHash) && !insideExplicitLinkHref) {
      const query = hashHeading[2] || '';
      if (query.length > MAX_LINK_QUERY_LENGTH) return null;
      return {
        kind: 'hash-heading',
        fileQuery: '',
        query,
        hasQuerySpace: query.includes(' '),
        triggerLength: 1 + query.length,
        consumeAfter: 0,
      };
    }
  }
  return null;
}
