import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePreviewTabs,
  computeTabFolderHints,
  resolvePreviewOpenPlan,
  wheelScrollDelta,
} from '../src/tab-strip-model.js';

test('normalizePreviewTabs defaults to true and respects explicit false', () => {
  assert.equal(normalizePreviewTabs(undefined), true);
  assert.equal(normalizePreviewTabs(null), true);
  assert.equal(normalizePreviewTabs(true), true);
  assert.equal(normalizePreviewTabs(false), false);
});

test('computeTabFolderHints disambiguates only colliding filenames with shortest parent path', () => {
  const hints = computeTabFolderHints([
    { id: '1', path: 'C:\\Project\\docs\\README.md' },
    { id: '2', path: 'C:\\Project\\api\\README.md' },
    { id: '3', path: 'C:\\Project\\notes.md' },
    { id: '4', path: 'C:\\A\\shared\\index.md' },
    { id: '5', path: 'C:\\B\\shared\\index.md' },
    { id: '6', path: null, name: 'README.md' },
  ]);
  assert.equal(hints.get('1'), 'docs');
  assert.equal(hints.get('2'), 'api');
  assert.equal(hints.get('3'), '');
  assert.equal(hints.get('4'), 'A/shared');
  assert.equal(hints.get('5'), 'B/shared');
  assert.equal(hints.get('6'), '');
});

test('resolvePreviewOpenPlan handles initial draft, preview reuse, promotion, and off mode', () => {
  const draft = { id: 'd', path: null, content: '', savedContent: '', pinned: false, open: true, preview: false };
  const initialPlan = resolvePreviewOpenPlan({
    openTabs: [draft],
    activeDoc: draft,
    existingDoc: null,
    hasContentFn: c => Boolean(c.trim()),
    previewTabsEnabled: true,
    requestedPreview: true,
    replaceCurrent: true,
  });
  assert.deepEqual(initialPlan, { action: 'open', asPreview: true, replaceId: 'd' });

  const permanent = { id: 'p', path: 'C:\\a.md', content: 'A', savedContent: 'A', pinned: false, open: true, preview: false };
  const preview = { id: 'pv', path: 'C:\\b.md', content: 'B', savedContent: 'B', pinned: false, open: true, preview: true };
  assert.deepEqual(resolvePreviewOpenPlan({
    openTabs: [permanent],
    activeDoc: permanent,
    existingDoc: null,
    previewTabsEnabled: true,
    requestedPreview: true,
  }), { action: 'open', asPreview: true, replaceId: null });

  assert.deepEqual(resolvePreviewOpenPlan({
    openTabs: [permanent, preview],
    activeDoc: permanent,
    existingDoc: null,
    previewTabsEnabled: true,
    requestedPreview: true,
  }), { action: 'open', asPreview: true, replaceId: 'pv' });

  assert.deepEqual(resolvePreviewOpenPlan({
    openTabs: [permanent, preview],
    activeDoc: preview,
    existingDoc: preview,
    previewTabsEnabled: true,
    requestedPreview: false,
  }), { action: 'activate', targetId: 'pv', promote: true });

  assert.deepEqual(resolvePreviewOpenPlan({
    openTabs: [permanent],
    activeDoc: permanent,
    existingDoc: null,
    previewTabsEnabled: false,
    requestedPreview: true,
    replaceCurrent: true,
  }), { action: 'open', asPreview: false, replaceId: 'p' });
});

test('wheelScrollDelta converts vertical deltas, scales modes, and ignores Ctrl/Meta zoom', () => {
  assert.equal(wheelScrollDelta({ deltaY: 120, deltaX: 0, deltaMode: 0 }), 120);
  assert.equal(wheelScrollDelta({ deltaY: 3, deltaX: 0, deltaMode: 1 }), 96);
  assert.equal(wheelScrollDelta({ deltaY: 1, deltaX: 0, deltaMode: 2 }), 240);
  assert.equal(wheelScrollDelta({ deltaY: 20, deltaX: -80, deltaMode: 0 }), -80);
  assert.equal(wheelScrollDelta({ deltaY: 100, deltaX: 0, deltaMode: 0, ctrlKey: true }), 0);
  assert.equal(wheelScrollDelta({ deltaY: 100, deltaX: 0, deltaMode: 0, metaKey: true }), 0);
});
