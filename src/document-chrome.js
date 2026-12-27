// ==> Section 1 - Document Path Breadcrumbs And Selection Counts (Node-safe) <==
import { pathBreadcrumbs, parentDirectory, isPathInsideRoot, folderLabel } from './folder-browser-model.js';

// The folders to show before the document's name. Inside the Folder Browser's root they start there; otherwise they start at the drive.
// More than two are collapsed: `hidden` goes behind a "…" button after `first` (inside the root) or in its place.
export function documentCrumbs(documentPath, folderRoot = null) {
  const path = String(documentPath || '').replace(/^\\\\\?\\/, '');
  const folder = parentDirectory(path);
  if (!folder) return { name: path, first: null, hidden: [], parent: null };
  const inRoot = Boolean(folderRoot) && isPathInsideRoot(folder, folderRoot);
  const folders = pathBreadcrumbs(folder).filter(crumb => !inRoot || isPathInsideRoot(crumb.path, folderRoot));
  if (inRoot && folders.length) folders[0] = { ...folders[0], name: folderLabel(folders[0].path) };
  const parent = folders.pop() || null;
  const first = folders.length && (inRoot || folders.length === 1) ? folders.shift() : null;
  return { name: path.split(/[\\/]/).pop(), first, hidden: folders, parent };
}

const amount = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`;

// "120 Words · 700 Characters", or "3 of 120 Words · 17 of 700 Characters" while text is selected.
export function documentStatsText(total, selected = null) {
  if (!selected?.characters) return `${amount(total.words, 'Word', 'Words')} · ${total.characters.toLocaleString()} Characters`;
  return `${selected.words.toLocaleString()} of ${amount(total.words, 'Word', 'Words')} · ${selected.characters.toLocaleString()} of ${total.characters.toLocaleString()} Characters`;
}
