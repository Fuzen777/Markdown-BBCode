// ==> Section 1 - Split Editor Panes Model Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_SPLIT_RATIO,
  MAX_SPLIT_RATIO,
  DEFAULT_SPLIT_RATIO,
  clampSplitRatio,
  otherPaneSide,
  complementarySplitMode,
  defaultSplitState,
  normalizeSplitState,
  paneMode,
  setPaneMode,
  isSameDocumentInBothPanes,
  paneForDocument,
  addDocToPane,
  splitPaneWithDoc,
  moveTabBetweenPanes,
  reorderTabInPane,
  closeTabInPane,
  swapSplitPanes,
  closeSplit,
} from '../src/split-panes-model.js';
import { isSplitEditorShortcut, isFocusOtherPaneShortcut } from '../src/shortcuts.js';

const doc = (id, { open = true, mode = 'visual', pinned = false } = {}) => ({ id, open, mode, pinned });

test('clampSplitRatio clamps to [0.3, 0.7] and falls back to 0.5', () => {
  assert.equal(clampSplitRatio(0.1), MIN_SPLIT_RATIO);
  assert.equal(clampSplitRatio(0.95), MAX_SPLIT_RATIO);
  assert.equal(clampSplitRatio(0.42), 0.42);
  assert.equal(clampSplitRatio(NaN), DEFAULT_SPLIT_RATIO);
  assert.equal(clampSplitRatio(undefined), DEFAULT_SPLIT_RATIO);
  assert.equal(otherPaneSide('left'), 'right');
  assert.equal(otherPaneSide('right'), 'left');
  assert.equal(complementarySplitMode('visual'), 'source');
  assert.equal(complementarySplitMode('hybrid'), 'source');
  assert.equal(complementarySplitMode('source'), 'visual');
});

test('normalizeSplitState migrates legacy sessions, deduplicates IDs, and collapses empty panes', () => {
  const docs = [doc('a'), doc('b'), doc('c', { open: false })];
  const migrated = normalizeSplitState(null, docs);
  assert.equal(migrated.enabled, false);
  assert.deepEqual(migrated.panes.left.tabIds, ['a', 'b']);
  assert.equal(migrated.panes.left.activeId, 'a');
  assert.deepEqual(migrated.panes.right.tabIds, []);

  const deduped = normalizeSplitState({
    enabled: true,
    ratio: 0.9,
    activePane: 'right',
    panes: {
      left: { tabIds: ['a', 'a', 'c'], activeId: 'c', modes: { a: 'hybrid', c: 'source' } },
      right: { tabIds: ['b', 'b'], activeId: 'missing', modes: { b: 'invalid' } },
    },
  }, docs);
  assert.equal(deduped.enabled, true);
  assert.equal(deduped.ratio, 0.7);
  assert.equal(deduped.activePane, 'right');
  assert.deepEqual(deduped.panes.left.tabIds, ['a']);
  assert.equal(deduped.panes.left.activeId, 'a');
  assert.deepEqual(deduped.panes.left.modes, { a: 'hybrid' });
  assert.deepEqual(deduped.panes.right.tabIds, ['b']);
  assert.equal(deduped.panes.right.activeId, 'b');
  assert.deepEqual(deduped.panes.right.modes, {});

  const collapsed = normalizeSplitState({
    enabled: true,
    activePane: 'right',
    panes: {
      left: { tabIds: [], activeId: null, modes: {} },
      right: { tabIds: ['b', 'a'], activeId: 'b', modes: { b: 'source' } },
    },
  }, docs);
  assert.equal(collapsed.enabled, false);
  assert.equal(collapsed.activePane, 'left');
  assert.deepEqual(collapsed.panes.left.tabIds, ['b', 'a']);
  assert.equal(collapsed.panes.left.activeId, 'b');
  assert.equal(collapsed.panes.left.modes.b, 'source');
});

test('splitPaneWithDoc supports same-file complementary mode and move-to-right', () => {
  let state = normalizeSplitState(defaultSplitState(), [doc('a'), doc('b')]);
  const sameFile = splitPaneWithDoc(state, 'a', { move: false, sourcePane: 'left', defaultMode: 'source' });
  assert.equal(sameFile.enabled, true);
  assert.equal(sameFile.activePane, 'right');
  assert.deepEqual(sameFile.panes.left.tabIds, ['a', 'b']);
  assert.deepEqual(sameFile.panes.right.tabIds, ['a']);
  assert.equal(paneMode(sameFile, 'right', doc('a', { mode: 'visual' })), 'source');
  assert.equal(isSameDocumentInBothPanes(sameFile), true);
  assert.equal(paneForDocument(sameFile, 'a', 'right'), 'right');
  assert.equal(paneForDocument(sameFile, 'b', 'right'), 'left');

  const moved = splitPaneWithDoc(state, 'b', { move: true, sourcePane: 'left', fallbackOrder: ['a'] });
  assert.equal(moved.enabled, true);
  assert.deepEqual(moved.panes.left.tabIds, ['a']);
  assert.deepEqual(moved.panes.right.tabIds, ['b']);
  assert.equal(isSameDocumentInBothPanes(moved), false);

  state = setPaneMode(moved, 'left', 'a', 'hybrid');
  assert.equal(paneMode(state, 'left', doc('a')), 'hybrid');
});

test('moveTabBetweenPanes handles cross-pane move, dedup, and auto-collapse when pane empties', () => {
  let state = normalizeSplitState({
    enabled: true,
    activePane: 'right',
    panes: {
      left: { tabIds: ['a', 'b'], activeId: 'a', modes: {} },
      right: { tabIds: ['c'], activeId: 'c', modes: { c: 'source' } },
    },
  }, [doc('a'), doc('b'), doc('c')]);

  const movedToLeft = moveTabBetweenPanes(state, 'c', 'right', 'left', { targetDocId: 'a', after: true });
  assert.equal(movedToLeft.enabled, false);
  assert.equal(movedToLeft.activePane, 'left');
  assert.deepEqual(movedToLeft.panes.left.tabIds, ['a', 'c', 'b']);
  assert.equal(movedToLeft.panes.left.activeId, 'c');
  assert.equal(movedToLeft.panes.left.modes.c, 'source');

  const withExtra = addDocToPane(state, 'right', 'd', { activate: true });
  const shifted = moveTabBetweenPanes(withExtra, 'd', 'right', 'left', { targetDocId: 'b', after: false });
  assert.equal(shifted.enabled, true);
  assert.deepEqual(shifted.panes.left.tabIds, ['a', 'd', 'b']);
  assert.deepEqual(shifted.panes.right.tabIds, ['c']);
  assert.equal(shifted.activePane, 'left');
});

test('closeTabInPane keeps document open if shown in sibling pane and collapses when last tab closes', () => {
  const shared = normalizeSplitState({
    enabled: true,
    activePane: 'right',
    panes: {
      left: { tabIds: ['a', 'b'], activeId: 'a', modes: {} },
      right: { tabIds: ['a'], activeId: 'a', modes: { a: 'source' } },
    },
  }, [doc('a'), doc('b')]);

  const closedRight = closeTabInPane(shared, 'right', 'a');
  assert.equal(closedRight.closeDocument, false);
  assert.equal(closedRight.state.enabled, false);
  assert.deepEqual(closedRight.state.panes.left.tabIds, ['a', 'b']);

  const closedOnly = closeTabInPane(closedRight.state, 'left', 'b', ['a']);
  assert.equal(closedOnly.closeDocument, true);
  assert.deepEqual(closedOnly.state.panes.left.tabIds, ['a']);
  assert.equal(closedOnly.state.panes.left.activeId, 'a');
});

test('swapSplitPanes, closeSplit, and reorderTabInPane respect pinned boundaries', () => {
  const docs = [doc('p1', { pinned: true }), doc('a'), doc('b'), doc('c')];
  const isPinned = id => Boolean(docs.find(d => d.id === id)?.pinned);
  const split = normalizeSplitState({
    enabled: true,
    ratio: 0.4,
    activePane: 'left',
    panes: {
      left: { tabIds: ['p1', 'a'], activeId: 'a', modes: {} },
      right: { tabIds: ['b', 'c'], activeId: 'b', modes: { b: 'source' } },
    },
  }, docs);

  const swapped = swapSplitPanes(split);
  assert.equal(swapped.activePane, 'right');
  assert.equal(swapped.ratio, 0.4);
  assert.deepEqual(swapped.panes.left.tabIds, ['b', 'c']);
  assert.deepEqual(swapped.panes.right.tabIds, ['p1', 'a']);

  const blocked = reorderTabInPane(split, 'left', 'p1', 'a', true, isPinned);
  assert.deepEqual(blocked.panes.left.tabIds, ['p1', 'a']);

  const reordered = reorderTabInPane(split, 'right', 'b', 'c', true, isPinned);
  assert.deepEqual(reordered.panes.right.tabIds, ['c', 'b']);

  const merged = closeSplit(split, { keepPane: 'right' });
  assert.equal(merged.enabled, false);
  assert.deepEqual(merged.panes.left.tabIds, ['p1', 'a', 'b', 'c']);
  assert.equal(merged.panes.left.activeId, 'b');
  assert.equal(merged.panes.left.modes.b, 'source');
});

test('split keyboard shortcuts handle Backslash virtual key and Shift focus toggle', () => {
  const makeEvent = (overrides = {}) => ({
    ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, keyCode: 220, code: 'Backslash', key: '\\', ...overrides,
  });
  assert.equal(isSplitEditorShortcut(makeEvent()), true);
  assert.equal(isSplitEditorShortcut(makeEvent({ shiftKey: true })), false);
  assert.equal(isSplitEditorShortcut(makeEvent({ altKey: true })), false);
  assert.equal(isSplitEditorShortcut(makeEvent({ keyCode: 0, code: '', key: '\\' })), true);

  assert.equal(isFocusOtherPaneShortcut(makeEvent({ shiftKey: true })), true);
  assert.equal(isFocusOtherPaneShortcut(makeEvent({ shiftKey: false })), false);
  assert.equal(isFocusOtherPaneShortcut(makeEvent({ shiftKey: true, altKey: true })), false);
});
