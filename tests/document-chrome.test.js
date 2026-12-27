// ==> Section 1 - Document Path And Selection Counts <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { documentCrumbs, documentStatsText } from '../src/document-chrome.js';

const names = crumbs => [crumbs.first?.name ?? null, crumbs.hidden.map(crumb => crumb.name), crumbs.parent?.name ?? null, crumbs.name];

test('breadcrumbs start at the Folder Browser root and collapse the folders in between', () => {
  assert.deepEqual(names(documentCrumbs('C:\\Mods\\Page.md', 'C:\\Mods')), [null, [], 'Mods', 'Page.md']);
  assert.deepEqual(names(documentCrumbs('C:\\Mods\\docs\\Page.md', 'c:\\mods')), ['Mods', [], 'docs', 'Page.md']);
  const deep = documentCrumbs('C:\\Mods\\a\\b\\docs\\Page.md', 'C:\\Mods');
  assert.deepEqual(names(deep), ['Mods', ['a', 'b'], 'docs', 'Page.md']);
  assert.equal(deep.hidden[1].path, 'C:\\Mods\\a\\b');
});

test('without a root that holds the file, only the nearest folder shows', () => {
  assert.deepEqual(names(documentCrumbs('C:\\Mods\\docs\\Page.md', 'D:\\Other')), [null, ['C:\\', 'Mods'], 'docs', 'Page.md']);
  assert.deepEqual(names(documentCrumbs('\\\\?\\C:\\Page.md')), [null, [], 'C:\\', 'Page.md']);
});

test('counts name the selection beside the document totals', () => {
  assert.equal(documentStatsText({ words: 1, characters: 4 }), '1 Word · 4 Characters');
  assert.equal(documentStatsText({ words: 1200, characters: 7000 }, { words: 3, characters: 17 }), `3 of ${(1200).toLocaleString()} Words · 17 of ${(7000).toLocaleString()} Characters`);
});
