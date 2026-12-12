// ==> Section 1 - Folder Browser Model And Text Format Detection <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeFolderPath,
  parentDirectory,
  folderLabel,
  pathBreadcrumbs,
  isPathInsideRoot,
  joinPath,
  fileTypeForEntry,
  fileIconName,
  displayFileName,
  validateFileName,
  detectTextFormat,
  addRecentFolder,
  togglePinnedFolder,
  reorderPinnedFolders,
  pruneExpandedSiblings,
  pruneDeletedNavigatorState,
  folderBrowserState,
} from '../src/folder-browser-model.js';
import { DocumentStore, outputPath, pathKey } from '../src/documents.js';
import { backendFixture } from './backend.js';

test('detectTextFormat distinguishes BBCode from Markdown and plain text safely', () => {
  assert.equal(detectTextFormat('[b]Hello[/b] [url=https://example.com]Link[/url]'), 'bbcode');
  assert.equal(detectTextFormat('[right]Aligned[/right]'), 'bbcode');
  assert.equal(detectTextFormat('[color=#ff0000]Red[/color]\n[list][*]One[/list]'), 'bbcode');
  assert.equal(detectTextFormat('[h1]Guide[/h1]\n[olist][*]First[/olist]\n[table][tr][th]Col[/th][/tr][/table]\n[strike]old[/strike]\n[hr][/hr]'), 'bbcode');
  assert.equal(detectTextFormat('# Title\n\n- [ ] Task\n- [x] Done\n\n> [!note] Note\n> Details'), 'markdown');
  assert.equal(detectTextFormat('See [Nexus](https://nexusmods.com) and `inline [b]tag[/b]`'), 'markdown');
  assert.equal(detectTextFormat('```bbcode\n[b]Literal inside code fence[/b]\n```'), 'markdown');
  assert.equal(detectTextFormat('Plain plain notes without formatting.'), 'plain');
  assert.equal(detectTextFormat('   \n  '), 'plain');

  const b3 = '\x60'.repeat(3);
  const b4 = '\x60'.repeat(4);
  const b5 = '\x60'.repeat(5);
  assert.equal(detectTextFormat(`${b4}\n${b3}\n[b]Literal BBCode inside 4-tick fence[/b]\n${b3}\n${b5}`), 'markdown');
});

test('path normalization, breadcrumbs and containment work across Windows and UNC paths', () => {
  assert.equal(normalizeFolderPath('\\\\?\\C:\\Mods\\Skyrim\\'), 'C:\\Mods\\Skyrim');
  assert.equal(normalizeFolderPath('\\\\?\\C:\\'), 'C:\\');
  assert.equal(normalizeFolderPath('\\\\?\\UNC\\server\\share\\mods\\'), '\\\\server\\share\\mods');
  assert.equal(parentDirectory('C:\\Mods\\Skyrim\\readme.md'), 'C:\\Mods\\Skyrim');
  assert.equal(parentDirectory('C:\\Mods'), 'C:\\');
  assert.equal(parentDirectory('C:\\'), null);
  assert.equal(folderLabel('C:\\Mods\\Skyrim'), 'Skyrim');
  assert.equal(folderLabel('C:\\'), 'C:\\');

  assert.deepEqual(pathBreadcrumbs('C:\\Mods\\Skyrim'), [
    { name: 'C:\\', path: 'C:\\' },
    { name: 'Mods', path: 'C:\\Mods' },
    { name: 'Skyrim', path: 'C:\\Mods\\Skyrim' },
  ]);

  assert.equal(isPathInsideRoot('c:/mods/skyrim/readme.md', 'C:\\Mods'), true);
  assert.equal(isPathInsideRoot('C:\\ModsExtra\\readme.md', 'C:\\Mods'), false);
  assert.equal(joinPath('C:\\Mods', 'notes.md'), 'C:\\Mods\\notes.md');
  assert.equal(joinPath('C:\\', 'notes.md'), 'C:\\notes.md');
});

test('validateFileName defaults to .md and rejects unsafe or disallowed names', () => {
  assert.equal(validateFileName('changelog'), 'changelog.md');
  assert.equal(validateFileName('readme.txt'), 'readme.txt');
  assert.equal(validateFileName('page.mdbbcode'), 'page.mdbbcode');
  assert.throws(() => validateFileName(''), /valid filename/);
  assert.throws(() => validateFileName('bad/name.md'), /valid filename/);
  assert.throws(() => validateFileName('trailing.'), /valid filename/);
  assert.throws(() => validateFileName('notes.exe'), /extension/);
});

test('recent folders, pinned folders and DocumentStore folderBrowser state persist and rename cleanly', async () => {
  let recents = addRecentFolder([], 'C:\\Mods\\A\\');
  recents = addRecentFolder(recents, 'c:\\mods\\b');
  recents = addRecentFolder(recents, 'C:\\Mods\\A');
  assert.deepEqual(recents, ['C:\\Mods\\A', 'c:\\mods\\b']);

  let pinned = togglePinnedFolder([], 'C:\\Mods\\Monorepo\\');
  assert.deepEqual(pinned, ['C:\\Mods\\Monorepo']);
  pinned = togglePinnedFolder(pinned, 'c:\\mods\\monorepo');
  assert.deepEqual(pinned, []);

  assert.equal(outputPath('C:\\Mods\\notes.txt'), 'C:\\Mods\\notes.bbcode');
  const clamped = folderBrowserState({ open: false, width: 999, rootPath: 'C:\\Mods\\', rootLocked: true });
  assert.deepEqual(clamped, {
    open: false,
    width: 420,
    pinnedFolders: [],
    manualOrder: {},
    recentFolders: [],
    rootPath: 'C:\\Mods',
    rootLocked: true,
    showAllFolders: false,
    collapseSiblings: false,
  });

  const backend = backendFixture();
  await backend.saveFile('C:\\Mods\\plain.txt', '# Markdown in txt', null);
  const store = new DocumentStore(backend);
  const doc = await store.open('C:\\Mods\\plain.txt');
  assert.equal(doc.content, '# Markdown in txt');
  store.folderBrowser.pinnedFolders = ['C:\\Mods'];
  store.folderBrowser.open = false;
  store.folderBrowser.width = 280;
  await store.persist();

  const restored = new DocumentStore(backend);
  await restored.restore();
  assert.equal(restored.folderBrowser.open, false);
  assert.equal(restored.folderBrowser.width, 280);
  assert.deepEqual(restored.folderBrowser.pinnedFolders, ['C:\\Mods']);
  assert.equal(restored.renameDocumentPath('C:\\Mods\\plain.txt', 'C:\\Mods\\renamed.txt'), true);
  assert.equal(restored.active.path, 'C:\\Mods\\renamed.txt');
});

test('DocumentStore.open accepts extensionless symlink paths when knownKind is markdown or txt', async () => {
  const backend = backendFixture();
  await backend.saveFile('C:\\Mods\\README', '# Linked Readme', null);
  await backend.saveFile('C:\\Mods\\CHANGELOG', 'Plain text notes', null);
  await backend.saveFile('C:\\Mods\\archive.zip', 'binary', null);

  const store = new DocumentStore(backend);
  const mdDoc = await store.open('C:\\Mods\\README', { knownKind: 'markdown' });
  assert.equal(mdDoc.content, '# Linked Readme');
  const txtDoc = await store.open('C:\\Mods\\CHANGELOG', { knownKind: 'txt' });
  assert.equal(txtDoc.content, 'Plain text notes');
  await assert.rejects(() => store.open('C:\\Mods\\README'), /Markdown or text document/);
  await assert.rejects(() => store.open('C:\\Mods\\archive.zip', { knownKind: 'bbcode' }), /Markdown or text document/);
});

test('fileTypeForEntry, fileIconName and displayFileName distinguish handled types and hide extensions', () => {
  assert.equal(fileTypeForEntry({ isDir: true, name: 'ModA' }), 'folder');
  assert.equal(fileTypeForEntry({ isDir: false, name: 'Guide.md', kind: 'markdown' }), 'markdown');
  assert.equal(fileTypeForEntry({ isDir: false, name: 'Guide.markdown', kind: 'markdown' }), 'markdown');
  assert.equal(fileTypeForEntry({ isDir: false, name: 'Mod Page.mdbbcode', kind: 'markdown' }), 'mdbbcode');
  assert.equal(fileTypeForEntry({ isDir: false, name: 'Readme.txt', kind: 'txt' }), 'txt');
  assert.equal(fileTypeForEntry({ isDir: false, name: 'Export.bbcode', kind: 'bbcode' }), 'bbcode');

  assert.equal(fileIconName({ isDir: true, name: 'ModA' }, { expanded: false }), 'folder');
  assert.equal(fileIconName({ isDir: true, name: 'ModA' }, { expanded: true }), 'folder_open');
  assert.equal(fileIconName({ isDir: false, name: 'Guide.md', kind: 'markdown' }), 'file_markdown');
  assert.equal(fileIconName({ isDir: false, name: 'Page.mdbbcode', kind: 'markdown' }), 'file_mdbbcode');
  assert.equal(fileIconName({ isDir: false, name: 'Notes.txt', kind: 'txt' }), 'file_text');
  assert.equal(fileIconName({ isDir: false, name: 'Old.bbcode', kind: 'bbcode' }), 'file_bbcode');

  assert.equal(displayFileName('Guide.md'), 'Guide');
  assert.equal(displayFileName('Guide.markdown'), 'Guide');
  assert.equal(displayFileName('Auto Doors.mdbbcode'), 'Auto Doors');
  assert.equal(displayFileName('README.TXT'), 'README');
  assert.equal(displayFileName('legacy.bbcode'), 'legacy');
  assert.equal(displayFileName('Folder.md', { isDir: true }), 'Folder.md');
  assert.equal(displayFileName('.md'), '.md');
});

test('pathKey and DocumentStore.open deduplicate slash, UNC and canonical symlink paths', async () => {
  assert.equal(pathKey('\\\\?\\C:/Mods/Guide.md/'), 'c:\\mods\\guide.md');
  assert.equal(pathKey('\\\\?\\UNC\\Server\\Share\\Guide.md'), '\\\\server\\share\\guide.md');
  const canonicalFiles = {
    'c:\\mods\\target.md': { path: 'C:\\Mods\\target.md', canonicalPath: 'C:\\Mods\\target.md', content: '# Target', revision: '1' },
    'c:\\mods\\alias.md': { path: 'C:\\Mods\\alias.md', canonicalPath: 'C:\\Mods\\target.md', content: '# Target', revision: '1' },
  };
  const canonicalBackend = {
    async readFile(target) {
      const hit = canonicalFiles[pathKey(target)];
      if (!hit) throw new Error('missing');
      return { ...hit };
    },
    async saveSession() {},
  };
  const store = new DocumentStore(canonicalBackend);
  const first = await store.open('C:\\Mods\\target.md');
  const second = await store.open('C:\\Mods\\alias.md');
  assert.equal(first.id, second.id);
  assert.equal(store.documents.length, 1);
});

test('MDBB-003: reorderPinnedFolders reorders without duplicates and preserves missing-target calls', () => {
  const pins = ['C:\\Mods\\Alpha', 'C:\\Mods\\Beta', 'C:\\Mods\\Gamma'];
  assert.deepEqual(reorderPinnedFolders(pins, 'C:\\Mods\\Gamma', 'C:\\Mods\\Alpha', 'before'), ['C:\\Mods\\Gamma', 'C:\\Mods\\Alpha', 'C:\\Mods\\Beta']);
  assert.deepEqual(reorderPinnedFolders(pins, 'C:\\Mods\\Alpha', 'C:\\Mods\\Beta', 'after'), ['C:\\Mods\\Beta', 'C:\\Mods\\Alpha', 'C:\\Mods\\Gamma']);
  assert.deepEqual(reorderPinnedFolders(pins, 'C:\\Mods\\Beta', 'C:\\Mods\\Missing', 'before'), pins);
  assert.deepEqual(reorderPinnedFolders(pins, 'C:\\Mods\\Alpha', 'C:\\Mods\\Alpha', 'after'), pins);
});

test('MDBB-002: pruneExpandedSiblings collapses sibling folders and descendants at any nesting level while persisting collapseSiblings', () => {
  const expanded = new Set([
    'c:\\repo',
    'c:\\repo\\alpha',
    'c:\\repo\\alpha\\sub1',
    'c:\\repo\\alpha\\sub1\\leaf',
    'c:\\repo\\beta',
    'c:\\repo\\gamma',
    'c:\\repo\\gamma\\inner-a',
    'c:\\repo\\gamma\\inner-a\\deep',
    'c:\\repo\\gamma\\inner-b',
  ]);
  const afterRootSibling = pruneExpandedSiblings(expanded, 'C:\\Repo\\Beta');
  assert.equal(afterRootSibling.has('c:\\repo'), true);
  assert.equal(afterRootSibling.has('c:\\repo\\beta'), true);
  assert.equal(afterRootSibling.has('c:\\repo\\alpha'), false);
  assert.equal(afterRootSibling.has('c:\\repo\\alpha\\sub1'), false);
  assert.equal(afterRootSibling.has('c:\\repo\\alpha\\sub1\\leaf'), false);
  assert.equal(afterRootSibling.has('c:\\repo\\gamma'), false);
  assert.equal(afterRootSibling.has('c:\\repo\\gamma\\inner-a\\deep'), false);

  const afterNestedSibling = pruneExpandedSiblings(expanded, 'C:\\Repo\\Gamma\\inner-b');
  assert.equal(afterNestedSibling.has('c:\\repo\\gamma'), true);
  assert.equal(afterNestedSibling.has('c:\\repo\\gamma\\inner-b'), true);
  assert.equal(afterNestedSibling.has('c:\\repo\\gamma\\inner-a'), false);
  assert.equal(afterNestedSibling.has('c:\\repo\\gamma\\inner-a\\deep'), false);
  // Unrelated branch stays untouched when expanding a nested folder inside Gamma.
  assert.equal(afterNestedSibling.has('c:\\repo\\alpha'), true);
  assert.equal(afterNestedSibling.has('c:\\repo\\alpha\\sub1\\leaf'), true);

  assert.equal(folderBrowserState().collapseSiblings, false);
  assert.equal(folderBrowserState({ collapseSiblings: true, width: 170 }).collapseSiblings, true);
  assert.equal(folderBrowserState({ collapseSiblings: true, width: 170 }).width, 210);
});

test('MDBB-033: pruneDeletedNavigatorState removes deleted files, folders, and descendants from pins, recent, and manualOrder', () => {
  const state = folderBrowserState({
    pinnedFolders: ['C:\\Repo\\Docs', 'C:\\Repo\\Docs\\Nested', 'C:\\Repo\\Other'],
    recentFolders: ['C:\\Repo\\Docs\\Nested', 'C:\\Repo\\Other'],
    manualOrder: {
      'c:\\repo': ['docs', 'other', 'notes.md'],
      'c:\\repo\\docs': ['a.md', 'nested'],
      'c:\\repo\\docs\\nested': ['b.md'],
      'c:\\repo\\other': ['keep.md'],
    },
  });
  pruneDeletedNavigatorState(state, 'C:\\Repo\\Docs', true);
  assert.deepEqual(state.pinnedFolders, ['C:\\Repo\\Other']);
  assert.deepEqual(state.recentFolders, ['C:\\Repo\\Other']);
  assert.deepEqual(state.manualOrder, {
    'c:\\repo': ['other', 'notes.md'],
    'c:\\repo\\other': ['keep.md'],
  });
});
