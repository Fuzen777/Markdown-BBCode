// ==> Section 1 - Fast File Linking Index And Path Resolution <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectFileLinkTrigger,
  FileLinkIndex,
  normalizeLinkSearchSettings,
  computeSearchRoots,
  relativeMarkdownHref,
  resolveLocalLinkPath,
  resolveWikiLinkTarget,
  formatWikiTarget,
  localLinkKind,
  wikiLinkKind,
} from '../src/file-link-index.js';

test('normalizeLinkSearchSettings clamps depth and parent climb bounds cleanly', () => {
  assert.deepEqual(normalizeLinkSearchSettings(), { maxDepth: 5, maxUp: 1 });
  assert.deepEqual(normalizeLinkSearchSettings({ maxDepth: 99, maxUp: -3 }), { maxDepth: 12, maxUp: 0 });
  assert.deepEqual(normalizeLinkSearchSettings({ maxDepth: '3', maxUp: '2' }), { maxDepth: 3, maxUp: 2 });
});

test('computeSearchRoots respects locked roots and never climbs onto bare drive roots', () => {
  assert.deepEqual(
    computeSearchRoots({ folderRoot: 'C:\\Mods\\ModA', rootLocked: false, activePath: 'C:\\Mods\\ModA\\Guide.md', maxUp: 1 }),
    ['C:\\Mods\\ModA', 'C:\\Mods'],
  );
  assert.deepEqual(
    computeSearchRoots({ folderRoot: 'C:\\Mods\\ModA', rootLocked: true, activePath: 'C:\\Mods\\ModA\\Guide.md', maxUp: 3 }),
    ['C:\\Mods\\ModA'],
  );
  assert.deepEqual(
    computeSearchRoots({ folderRoot: null, rootLocked: false, activePath: 'C:\\Mods\\Guide.md', maxUp: 3 }),
    ['C:\\Mods'],
  );
});

test('relativeMarkdownHref, resolveLocalLinkPath and resolveWikiLinkTarget resolve cross-folder links', () => {
  const from = 'C:\\Mods\\ModA\\docs\\Install Guide.md';
  const target = 'C:\\Mods\\ModA\\Load Order.md';
  const href = relativeMarkdownHref(from, target);
  assert.equal(href, '../Load%20Order.md');
  assert.equal(resolveLocalLinkPath(from, href), target);
  assert.equal(resolveLocalLinkPath(from, `${href}#section?x=1`), target);
  assert.equal(resolveLocalLinkPath(from, 'https://example.com'), null);

  const indexed = [
    { name: 'Guide.md', path: 'C:\\Mods\\ModA\\Guide.md', relPath: 'ModA/Guide.md', kind: 'markdown' },
    { name: 'Guide.md', path: 'C:\\Mods\\ModB\\Guide.md', relPath: 'ModB/Guide.md', kind: 'markdown' },
    { name: 'Unique Note.md', path: 'C:\\Mods\\ModB\\Unique Note.md', relPath: 'ModB/Unique Note.md', kind: 'markdown' },
  ];
  assert.equal(resolveWikiLinkTarget('Guide', indexed, 'C:\\Mods\\ModA\\Other.md'), 'C:\\Mods\\ModA\\Guide.md');
  assert.equal(resolveWikiLinkTarget('ModB/Guide', indexed, 'C:\\Mods\\ModA\\Other.md'), 'C:\\Mods\\ModB\\Guide.md');
  assert.equal(formatWikiTarget(indexed[2], indexed), 'Unique Note');
  assert.equal(formatWikiTarget(indexed[1], indexed), 'ModB/Guide');
});

test('FileLinkIndex caches backend index results, merges open unsaved tabs and ranks matches', async () => {
  let indexCalls = 0;
  const backend = {
    async indexWorkspaceFiles(roots) {
      indexCalls++;
      assert.deepEqual(roots, ['C:\\Mods\\ModA', 'C:\\Mods']);
      return [
        { name: 'Notes.txt', path: 'C:\\Mods\\ModA\\Notes.txt', relPath: 'Notes.txt', kind: 'txt' },
        { name: 'Guide.md', path: 'C:\\Mods\\ModA\\sub\\Guide.md', relPath: 'sub/Guide.md', kind: 'markdown' },
      ];
    },
  };
  let scope = {
    folderRoot: 'C:\\Mods\\ModA',
    rootLocked: false,
    activePath: 'C:\\Mods\\ModA\\Index.md',
    linkSearch: { maxDepth: 5, maxUp: 1 },
    openDocs: [{ name: 'External.md', path: 'D:\\Scratch\\External.md' }],
  };
  const index = new FileLinkIndex(backend, () => scope);
  const firstHits = await index.search('guide');
  assert.equal(firstHits[0].path, 'C:\\Mods\\ModA\\sub\\Guide.md');
  const secondHits = await index.search('ext');
  assert.equal(secondHits[0].path, 'D:\\Scratch\\External.md');
  assert.equal(indexCalls, 1);

  scope = { ...scope, linkSearch: { maxDepth: 5, maxUp: 0 } };
  await index.search('');
  assert.equal(indexCalls, 2);
});

test('detectFileLinkTrigger handles spaces with hasQuerySpace, breaks on punctuation and double space, and parses f/d filters', () => {
  assert.equal(detectFileLinkTrigger('@readme')?.filterKind, 'all');
  assert.equal(detectFileLinkTrigger('@readme')?.query, 'readme');
  assert.equal(detectFileLinkTrigger('@readme')?.hasQuerySpace, false);
  assert.deepEqual(detectFileLinkTrigger('@readme two'), {
    kind: 'at', filterKind: 'all', query: 'readme two', hasQuerySpace: true, triggerLength: 11, consumeAfter: 0,
  });
  assert.equal(detectFileLinkTrigger('@readme  two'), null);
  assert.equal(detectFileLinkTrigger('@ '), null);
  assert.equal(detectFileLinkTrigger('@readme,'), null);
  assert.deepEqual(detectFileLinkTrigger('[[note world'), {
    kind: 'wiki', filterKind: 'all', query: 'note world', hasQuerySpace: true, triggerLength: 12, consumeAfter: 0,
  });
  assert.equal(detectFileLinkTrigger('[[note!'), null);

  assert.deepEqual(detectFileLinkTrigger('@f guide_v1'), { kind: 'at', filterKind: 'file', query: 'guide_v1', hasQuerySpace: false, triggerLength: 11, consumeAfter: 0 });
  assert.deepEqual(detectFileLinkTrigger('@d docs/sub'), { kind: 'at', filterKind: 'dir', query: 'docs/sub', hasQuerySpace: false, triggerLength: 11, consumeAfter: 0 });
  assert.deepEqual(detectFileLinkTrigger('[[f notes', ']]'), { kind: 'wiki', filterKind: 'file', query: 'notes', hasQuerySpace: false, triggerLength: 9, consumeAfter: 2 });
  assert.deepEqual(detectFileLinkTrigger('[[d assets'), { kind: 'wiki', filterKind: 'dir', query: 'assets', hasQuerySpace: false, triggerLength: 10, consumeAfter: 0 });
  assert.deepEqual(detectFileLinkTrigger('[[d folder two'), { kind: 'wiki', filterKind: 'dir', query: 'folder two', hasQuerySpace: true, triggerLength: 14, consumeAfter: 0 });
});

test('FileLinkIndex matches space-insensitively without spaces and requires literal match when space is typed', async () => {
  const entries = [
    { name: 'Folder Name', path: 'C:\\Mods\\Folder Name', relPath: 'Folder Name', kind: 'folder', isDir: true },
    { name: 'Install Guide.md', path: 'C:\\Mods\\Folder Name\\Install Guide.md', relPath: 'Folder Name/Install Guide.md', kind: 'markdown', isDir: false },
    { name: 'Notes.md', path: 'C:\\Mods\\Notes.md', relPath: 'Notes.md', kind: 'markdown', isDir: false },
  ];
  const backend = { async indexWorkspaceFiles() { return entries; } };
  const index = new FileLinkIndex(backend, () => ({ folderRoot: 'C:\\Mods', rootLocked: true, activePath: 'C:\\Mods\\Notes.md' }));

  assert.deepEqual((await index.search('FolderName')).map(e => e.name), ['Folder Name', 'Install Guide.md']);
  assert.deepEqual((await index.search('InstallGuide')).map(e => e.name), ['Install Guide.md']);
  assert.deepEqual((await index.search('Install G')).map(e => e.name), ['Install Guide.md']);
  assert.deepEqual((await index.search('Folder ')).map(e => e.name), ['Folder Name', 'Install Guide.md']);
  assert.deepEqual(await index.search('Notes '), []);
});

test('localLinkKind and wikiLinkKind classify local files, folders, and external links', () => {
  assert.equal(localLinkKind('Guide.md'), 'file');
  assert.equal(localLinkKind('Sub/Install%20Guide.md#sec'), 'file');
  assert.equal(localLinkKind('Sub/'), 'folder');
  assert.equal(localLinkKind('./Assets/'), 'folder');
  assert.equal(localLinkKind('https://example.com/foo/'), null);
  assert.equal(localLinkKind('mailto:test@example.com'), null);
  assert.equal(localLinkKind('#heading'), null);
  assert.equal(wikiLinkKind('Shared Tips'), 'file');
  assert.equal(wikiLinkKind('Sub Folder/'), 'folder');
});

test('folder links resolve with trailing slashes and FileLinkIndex filters files vs directories', async () => {
  const entries = [
    { name: 'Assets', path: 'C:\\Mods\\ModA\\Assets', relPath: 'Assets', kind: 'folder', isDir: true },
    { name: 'Notes.md', path: 'C:\\Mods\\ModA\\Notes.md', relPath: 'Notes.md', kind: 'markdown', isDir: false },
  ];
  const from = 'C:\\Mods\\ModA\\Guide.md';
  assert.equal(relativeMarkdownHref(from, entries[0].path, { isDir: true }), 'Assets/');
  assert.equal(formatWikiTarget(entries[0], entries, from), 'Assets/');
  assert.equal(resolveLocalLinkPath(from, 'Assets/', entries), 'C:\\Mods\\ModA\\Assets');
  assert.equal(resolveWikiLinkTarget('Assets/', entries, from), 'C:\\Mods\\ModA\\Assets');

  const backend = { async indexWorkspaceFiles() { return entries; } };
  const index = new FileLinkIndex(backend, () => ({ folderRoot: 'C:\\Mods\\ModA', rootLocked: true, activePath: from }));
  assert.deepEqual((await index.search('', { filterKind: 'dir' })).map(e => e.name), ['Assets']);
  assert.deepEqual((await index.search('', { filterKind: 'file' })).map(e => e.name), ['Notes.md']);
});
