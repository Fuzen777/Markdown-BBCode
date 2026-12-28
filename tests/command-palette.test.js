// ==> Section 1 - Quick Command Palette Model And Filter Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPaletteItems, filterPaletteItems, parsePaletteQuery } from '../src/command-palette-model.js';

const sampleState = {
  headings: [
    { level: 1, text: 'Mod Overview', pos: 0 },
    { level: 2, text: 'Installation Steps', pos: 24 },
    { level: 3, text: 'Load Order Notes', pos: 60 },
  ],
  tabs: [
    { id: 'doc-1', name: 'Readme.md', path: 'C:\\Mods\\Alpha\\Readme.md', dirty: false },
    { id: 'doc-2', name: 'Changelog.md', path: 'C:\\Mods\\Alpha\\Changelog.md', dirty: true },
    { id: 'doc-3', name: 'Untitled 1', path: null, dirty: false },
  ],
  activeTabId: 'doc-1',
  mode: 'visual',
  previewOpen: false,
  bbcodeTarget: 'nexus',
};

test('buildPaletteItems emits Commands, Open Tabs, and Headings with active badges and shortcuts', () => {
  const items = buildPaletteItems(sampleState);
  const groups = [...new Set(items.map(item => item.group))];
  assert.deepEqual(groups, ['Commands', 'Open Tabs', 'Headings']);

  const visualCmd = items.find(item => item.id === 'command:mode-visual');
  assert.equal(visualCmd.badge, 'Active');
  assert.equal(items.find(item => item.id === 'command:mode-hybrid').badge, '');
  assert.equal(items.find(item => item.id === 'command:toggle-preview').shortcut, 'Ctrl+Shift+P');
  assert.equal(items.find(item => item.id === 'command:toggle-line-numbers').detail, 'Off');
  assert.equal(buildPaletteItems({ ...sampleState, lineNumbers: true }).find(item => item.id === 'command:toggle-line-numbers').detail, 'On');
  assert.equal(items.find(item => item.id === 'command:copy-bbcode').detail, 'Nexus');

  const dirtyTab = items.find(item => item.id === 'tab:doc-2');
  assert.equal(dirtyTab.label, 'Changelog.md •');
  assert.equal(dirtyTab.detail, 'C:\\Mods\\Alpha');
  assert.equal(items.find(item => item.id === 'tab:doc-1').badge, 'Active');
  assert.equal(items.find(item => item.id === 'tab:doc-3').detail, 'Draft');

  const h2 = items.find(item => item.id === 'heading:1');
  assert.equal(h2.label, 'Installation Steps');
  assert.equal(h2.detail, 'H2');
  assert.equal(h2.icon, 'format_h2');
});

test('filterPaletteItems supports # heading scope, > command scope, ranking and empty results', () => {
  const items = buildPaletteItems(sampleState);

  assert.deepEqual(parsePaletteQuery('#install'), { scopeGroup: 'Headings', query: 'install' });
  assert.deepEqual(parsePaletteQuery('  >copy'), { scopeGroup: 'Commands', query: 'copy' });
  assert.deepEqual(parsePaletteQuery('tab'), { scopeGroup: null, query: 'tab' });

  const all = filterPaletteItems(items, '');
  assert.equal(all.length, items.length);

  const onlyHeadings = filterPaletteItems(items, '#');
  assert.equal(onlyHeadings.length, 3);
  assert.ok(onlyHeadings.every(item => item.group === 'Headings'));

  const headingMatch = filterPaletteItems(items, '#steps');
  assert.deepEqual(headingMatch.map(item => item.label), ['Installation Steps']);

  const onlyCommands = filterPaletteItems(items, '>');
  assert.equal(onlyCommands.length, 11);
  assert.ok(onlyCommands.every(item => item.group === 'Commands'));
  assert.ok(onlyCommands.some(item => item.id === 'command:shortcuts'));
  assert.ok(onlyCommands.some(item => item.id === 'command:toggle-line-numbers'));
  assert.ok(onlyCommands.some(item => item.id === 'command:toggle-split' && item.label === 'Split Editor Right'));

  const splitCommands = filterPaletteItems(buildPaletteItems({ ...sampleState, splitOpen: true, sameFileSplit: true, syncScroll: false }), '>');
  assert.ok(splitCommands.some(item => item.id === 'command:toggle-split' && item.label === 'Close Split Editor'));
  assert.ok(splitCommands.some(item => item.id === 'command:swap-panes'));
  assert.ok(splitCommands.some(item => item.id === 'command:focus-other-pane'));
  assert.ok(splitCommands.some(item => item.id === 'command:toggle-sync-scroll' && item.detail === 'Off'));

  const copyMatches = filterPaletteItems(items, 'Copy BBCode');
  assert.equal(copyMatches[0].id, 'command:copy-bbcode');

  const tabMatch = filterPaletteItems(items, 'Changelog');
  assert.equal(tabMatch[0].id, 'tab:doc-2');

  const subseqMatch = filterPaletteItems(items, 'lon');
  assert.ok(subseqMatch.some(item => item.label === 'Load Order Notes'));

  assert.deepEqual(filterPaletteItems(items, 'zzzz_nomatch_zzzz'), []);
});
