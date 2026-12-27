// ==> Section 1 - Path Normalization And Breadcrumbs <==
import { stripFencedCodeBlocks, matchOpeningFence } from './code-fence.js';

export function normalizeFolderPath(rawPath) {
  if (typeof rawPath !== 'string') return '';
  let clean = rawPath.trim();
  if (!clean) return '';
  if (/^\\\\\?\\UNC\\/i.test(clean)) clean = '\\\\' + clean.slice(8);
  else if (clean.startsWith('\\\\?\\')) clean = clean.slice(4);
  if (/^[A-Za-z]:[\\/]?$/.test(clean)) return clean[0] + ':\\';
  if (clean === '/' || clean === '\\') return '/';
  if (/^\\\\[^\\/]+[\\/][^\\/]+[\\/]?$/.test(clean)) return clean.replaceAll('/', '\\').replace(/\\+$/, '');
  return clean.replace(/[\\/]+$/, '');
}

export function folderPathKey(rawPath) {
  return normalizeFolderPath(rawPath).replaceAll('/', '\\').toLowerCase();
}

export function relocatedPath(path, previous, next, directory) {
  if (!path) return path;
  if (folderPathKey(path) === folderPathKey(previous)) return next;
  if (directory && isPathInsideRoot(path, previous)) return next + normalizeFolderPath(path).slice(normalizeFolderPath(previous).length);
  return path;
}

export function parentDirectory(filePath) {
  const clean = normalizeFolderPath(filePath);
  if (!clean || /^[A-Za-z]:\\$/.test(clean) || clean === '/' || /^\\\\[^\\]+\\[^\\]+$/.test(clean)) return null;
  const separator = clean.includes('\\') || /^[A-Za-z]:/.test(clean) ? '\\' : '/';
  const normalized = clean.replace(/[\\/]/g, separator);
  const lastIndex = normalized.lastIndexOf(separator);
  if (lastIndex < 0) return null;
  if (separator === '\\' && lastIndex === 2 && /^[A-Za-z]:/.test(normalized)) return normalized.slice(0, 3);
  if (lastIndex === 0 && separator === '/') return '/';
  const parent = normalized.slice(0, lastIndex);
  if (/^\\\\[^\\]+$/.test(parent)) return null;
  return parent;
}

export function folderLabel(dirPath) {
  const clean = normalizeFolderPath(dirPath);
  if (!clean) return '';
  if (/^[A-Za-z]:\\$/.test(clean) || clean === '/') return clean;
  const parts = clean.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) || clean;
}

export function pathBreadcrumbs(dirPath) {
  const clean = normalizeFolderPath(dirPath);
  if (!clean) return [];
  if (clean.startsWith('\\\\')) {
    const parts = clean.slice(2).split(/[\\/]/).filter(Boolean);
    if (parts.length < 2) return [{ name: clean, path: clean }];
    const shareRoot = `\\\\${parts[0]}\\${parts[1]}`;
    const crumbs = [{ name: shareRoot, path: shareRoot }];
    let current = shareRoot;
    for (const part of parts.slice(2)) {
      current = `${current}\\${part}`;
      crumbs.push({ name: part, path: current });
    }
    return crumbs;
  }
  const driveMatch = clean.match(/^([A-Za-z]:)(?:\\(.*))?$/);
  if (driveMatch) {
    const drive = driveMatch[1] + '\\';
    const crumbs = [{ name: drive, path: drive }];
    const rest = (driveMatch[2] || '').split(/[\\/]/).filter(Boolean);
    let current = driveMatch[1];
    for (const part of rest) {
      current = `${current}\\${part}`;
      crumbs.push({ name: part, path: current });
    }
    return crumbs;
  }
  const parts = clean.split('/').filter(Boolean);
  const crumbs = [{ name: '/', path: '/' }];
  let current = '';
  for (const part of parts) {
    current += `/${part}`;
    crumbs.push({ name: part, path: current });
  }
  return crumbs;
}

export function isPathInsideRoot(filePath, rootPath) {
  const fileKey = folderPathKey(filePath);
  const rootKey = folderPathKey(rootPath);
  if (!fileKey || !rootKey) return false;
  if (fileKey === rootKey) return true;
  const prefix = rootKey.endsWith('\\') ? rootKey : `${rootKey}\\`;
  return fileKey.startsWith(prefix);
}

export function joinPath(dirPath, name) {
  const clean = normalizeFolderPath(dirPath);
  const separator = clean.includes('\\') || /^[A-Za-z]:/.test(clean) ? '\\' : '/';
  if (!clean) return name;
  return clean.endsWith('\\') || clean.endsWith('/') ? `${clean}${name}` : `${clean}${separator}${name}`;
}

// ==> Section 2 - File Format Detection, Validation And State <==
const HANDLED_EXTENSION_PATTERN = /\.(md|markdown|mdbbcode|txt|bbcode)$/i;

export function fileTypeForEntry(entry) {
  if (entry?.isDir) return 'folder';
  const name = String(entry?.name || entry?.path || '').toLowerCase();
  if (name.endsWith('.mdbbcode')) return 'mdbbcode';
  if (name.endsWith('.bbcode') || entry?.kind === 'bbcode') return 'bbcode';
  if (name.endsWith('.txt') || entry?.kind === 'txt') return 'txt';
  if (/\.(md|markdown)$/.test(name) || entry?.kind === 'markdown') return 'markdown';
  return 'txt';
}

export function fileIconName(entry, { expanded = false } = {}) {
  const type = fileTypeForEntry(entry);
  if (type === 'folder') return expanded ? 'folder_open' : 'folder';
  if (type === 'mdbbcode') return 'file_mdbbcode';
  if (type === 'bbcode') return 'file_bbcode';
  if (type === 'txt') return 'file_text';
  return 'file_markdown';
}

export function displayFileName(name, { isDir = false } = {}) {
  const clean = String(name ?? '');
  if (!clean || isDir) return clean;
  const stripped = clean.replace(HANDLED_EXTENSION_PATTERN, '');
  return stripped || clean;
}

export function validateFolderName(rawName) {
  const trimmed = String(rawName ?? '').trim();
  const hasControlChar = [...trimmed].some(character => character.charCodeAt(0) < 32);
  if (!trimmed || trimmed === '.' || trimmed === '..' || hasControlChar || /[<>:"/\\|?*]/.test(trimmed) || /[ .]$/.test(trimmed)) {
    throw new Error('Enter a valid name without invalid characters.');
  }
  return trimmed;
}

export function validateFileName(rawName, defaultExtension = '.md') {
  let trimmed;
  try { trimmed = validateFolderName(rawName); }
  catch { throw new Error('Enter a valid filename without invalid characters.'); }
  const withExtension = /\.[a-z0-9]+$/i.test(trimmed) ? trimmed : `${trimmed}${defaultExtension}`;
  if (!/\.(md|markdown|mdbbcode|txt)$/i.test(withExtension)) {
    throw new Error('Use a .md, .markdown, .mdbbcode, or .txt extension.');
  }
  return withExtension;
}

export function detectTextFormat(content) {
  if (typeof content !== 'string' || !content.trim()) return 'plain';
  const normalized = content.replace(/\r\n/g, '\n');
  const stripped = stripFencedCodeBlocks(normalized)
    .replace(/(?<!`)(`+)(?!`)([^\n]+?)(?<!`)\1(?!`)/g, '')
    .replace(/^[ \t]*>[ \t]*\[![\w-]+\][+-]?/gm, '')
    .replace(/^[ \t]*(?:[-*+]|\d+\.)[ \t]+\[[ xX]\]/gm, '')
    .replace(/!?\[[^\]]*\]\([^)]*\)/g, '');

  const bbcodePattern = /(?<!\\)\[(?:\/(?:b|i|u|s|strike|url|img|size|color|font|center|right|spoiler|quote|code|list|olist|h1|h2|h3|table|tr|th|td|hr|noparse|heading|youtube)|(?:b|i|u|s|strike|url|img|center|right|spoiler|quote|code|list|olist|h1|h2|h3|table|tr|th|td|hr|noparse|heading|youtube)|(?:url|size|color|font|img|quote|list)=[^\]\r\n]+)\]/i;
  if (bbcodePattern.test(stripped)) return 'bbcode';

  const hasFencedCode = normalized.split('\n').some(line => Boolean(matchOpeningFence(line)));
  const markdownPattern = /(?:^[ \t]*#{1,6}[ \t]+\S|^[ \t]*>[ \t]+\S|^[ \t]*(?:[-*+]|\d+\.)[ \t]+\S|^[ \t]*(?:-{3,}|\*{3,}|_{3,})[ \t]*$|\*\*[^*\n]+\*\*|~~[^~\n]+~~|==[^\s=][^=\n]*==|\|\|[^|\n]+\|\||!?\[[^\]]+\]\([^)]+\))/m;
  if (hasFencedCode || markdownPattern.test(normalized)) return 'markdown';

  return 'plain';
}

export function addRecentFolder(list, dirPath, limit = 10) {
  const clean = normalizeFolderPath(dirPath);
  if (!clean) return Array.isArray(list) ? [...list] : [];
  const targetKey = folderPathKey(clean);
  const filtered = (Array.isArray(list) ? list : []).filter(item => folderPathKey(item) !== targetKey);
  return [clean, ...filtered].slice(0, limit);
}

export function togglePinnedFolder(list, dirPath) {
  const clean = normalizeFolderPath(dirPath);
  if (!clean) return Array.isArray(list) ? [...list] : [];
  const targetKey = folderPathKey(clean);
  const existing = (Array.isArray(list) ? list : []).some(item => folderPathKey(item) === targetKey);
  if (existing) return list.filter(item => folderPathKey(item) !== targetKey);
  return [...(Array.isArray(list) ? list : []), clean];
}

export function pruneExpandedSiblings(expandedPaths, targetDirPath) {
  const result = new Set(expandedPaths);
  const targetKey = folderPathKey(targetDirPath);
  const parent = parentDirectory(targetDirPath);
  if (!targetKey || !parent) return result;
  const parentKey = folderPathKey(parent);
  for (const key of result) {
    if (key === targetKey || key === parentKey) continue;
    if (isPathInsideRoot(key, parentKey) && !isPathInsideRoot(key, targetKey)) {
      result.delete(key);
    }
  }
  return result;
}

export function pruneDeletedNavigatorState(state, targetPath, isDir = false) {
  if (!state || !targetPath) return;
  const cleanTarget = normalizeFolderPath(targetPath);
  const targetKey = folderPathKey(cleanTarget);
  if (!targetKey) return;
  const matchesDeleted = candidate => {
    const candidateKey = folderPathKey(candidate);
    if (!candidateKey) return false;
    return candidateKey === targetKey || (isDir && isPathInsideRoot(candidateKey, targetKey));
  };
  if (Array.isArray(state.pinnedFolders)) {
    state.pinnedFolders = state.pinnedFolders.filter(item => !matchesDeleted(item));
  }
  if (Array.isArray(state.recentFolders)) {
    state.recentFolders = state.recentFolders.filter(item => !matchesDeleted(item));
  }
  if (state.manualOrder && typeof state.manualOrder === 'object') {
    for (const key of Object.keys(state.manualOrder)) {
      if (matchesDeleted(key)) delete state.manualOrder[key];
    }
    const parent = parentDirectory(cleanTarget);
    const parentKey = parent ? folderPathKey(parent) : '';
    if (parentKey && Array.isArray(state.manualOrder[parentKey])) {
      const deletedName = folderLabel(cleanTarget).toLowerCase();
      state.manualOrder[parentKey] = state.manualOrder[parentKey].filter(name => name !== deletedName);
    }
  }
}

export function reorderPinnedFolders(list, sourcePath, targetPath, position = 'before') {
  const sourceKey = folderPathKey(sourcePath);
  const targetKey = folderPathKey(targetPath);
  const entries = Array.isArray(list) ? [...list] : [];
  if (!sourceKey || !targetKey || sourceKey === targetKey) return entries;
  const sourceIndex = entries.findIndex(item => folderPathKey(item) === sourceKey);
  if (sourceIndex < 0) return entries;
  const [moved] = entries.splice(sourceIndex, 1);
  const targetIndex = entries.findIndex(item => folderPathKey(item) === targetKey);
  if (targetIndex < 0) return Array.isArray(list) ? [...list] : [];
  const after = position === 'after' || position === 'right';
  entries.splice(targetIndex + (after ? 1 : 0), 0, moved);
  return entries;
}

export function folderBrowserState(saved = {}) {
  const width = Number(saved?.width);
  const dedupe = value => {
    const seen = new Set();
    const result = [];
    for (const item of Array.isArray(value) ? value : []) {
      const clean = normalizeFolderPath(item);
      const key = folderPathKey(clean);
      if (clean && !seen.has(key)) {
        seen.add(key);
        result.push(clean);
      }
    }
    return result;
  };
  const rootPath = saved?.rootPath ? normalizeFolderPath(saved.rootPath) : null;
  return {
    open: typeof saved?.open === 'boolean' ? saved.open : true,
    width: Number.isFinite(width) ? Math.max(210, Math.min(420, Math.round(width))) : 236,
    pinnedFolders: dedupe(saved?.pinnedFolders),
    manualOrder: Object.fromEntries(Object.entries(saved?.manualOrder || {}).filter(([, names]) => Array.isArray(names))
      .map(([path, names]) => [folderPathKey(path), [...new Set(names.filter(name => typeof name === 'string').map(name => name.toLowerCase()))]])),
    recentFolders: dedupe(saved?.recentFolders).slice(0, 10),
    rootPath,
    rootLocked: Boolean(saved?.rootLocked && rootPath),
    showAllFolders: Boolean(saved?.showAllFolders),
    collapseSiblings: Boolean(saved?.collapseSiblings),
  };
}
