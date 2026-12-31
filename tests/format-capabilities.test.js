import test from 'node:test';
import assert from 'node:assert/strict';
import {
  HIDDEN_FEATURES_BY_FORMAT,
  isFormatFeatureVisible,
  normalizeFeatureKey,
  readExplicitBBCodeFormat,
  syncToolbarDividers,
} from '../src/format-capabilities.js';

test('Markdown filters share common tools and reserve richer controls for Extended', () => {
  for (const format of ['classic', 'extended']) {
    for (const key of ['table', 'taskList', 'strike', 'footnote']) assert.ok(isFormatFeatureVisible(format, key));
    for (const key of ['color', 'font', 'centerBlock', 'rightBlock', 'spoiler', 'spoilerBlock']) {
      assert.equal(isFormatFeatureVisible(format, key), false);
      assert.ok(isFormatFeatureVisible(format, key, { showAll: true }));
    }
    for (const key of ['callout:tip', 'mermaid', 'mathBlock', 'highlight', 'wikiLink', 'underline', 'toggleBlock']) {
      assert.equal(isFormatFeatureVisible(format, key), format === 'extended');
    }
  }
});

test('readExplicitBBCodeFormat reads only explicit bbcodeFormat or legacy target', () => {
  assert.equal(readExplicitBBCodeFormat('# Plain\n', 'Guide.md'), null);
  assert.equal(readExplicitBBCodeFormat('# Headerless mdbbcode\n', 'Guide.mdbbcode'), null);
  assert.equal(readExplicitBBCodeFormat('---\ntitle: Guide\n---\n\n# Body', 'Guide.mdbbcode'), null);
  assert.equal(readExplicitBBCodeFormat('---\nbbcodeFormat: steam\n---\n\n# Body', 'Guide.md'), 'steam');
  assert.equal(readExplicitBBCodeFormat('---\nbbcodeFormat: nexus\n---\n\n# Body', 'Guide.md'), 'nexus');
  assert.equal(readExplicitBBCodeFormat('---\nformat: mdbbcode\nversion: 1\ntarget: steam\n---\n\n# Body', 'Guide.mdbbcode'), 'steam');
  assert.equal(readExplicitBBCodeFormat('---\nbbcodeFormat: invalid\n---\n\n# Body', 'Guide.md'), null);
  assert.equal(readExplicitBBCodeFormat('---\nbbcodeFormat: [\n---\n\n# Body', 'Guide.md'), null);
});

test('isFormatFeatureVisible enforces Steam, Nexus, Off, and showAll matrix', () => {
  const steamHidden = ['heading4', 'heading5', 'heading6', '4', '5', '6', 'color', 'setColor', 'chooseColor', 'clearColor', 'font', 'clearFont', 'center', 'centerBlock', 'right', 'rightBlock', 'task', 'taskList', 'callout', 'callout:warning', 'inlineCode'];
  for (const key of steamHidden) {
    assert.equal(isFormatFeatureVisible('steam', key), false, `expected steam to hide ${key}`);
    assert.equal(isFormatFeatureVisible('steam', key, { showAll: true }), true, `expected showAll to reveal ${key}`);
    assert.equal(isFormatFeatureVisible(null, key), true, `expected null format to show ${key}`);
  }

  for (const steamKept of ['heading1', 'heading2', 'heading3', 'bold', 'italic', 'underline', 'strike', 'bullet', 'numbered', 'table', 'quote', 'code', 'codeBlock', 'link', 'image', 'spoiler', 'spoilerBlock', 'toggle', 'toggleBlock', 'divider', 'properties']) {
    assert.equal(isFormatFeatureVisible('steam', steamKept), true, `expected steam to keep ${steamKept}`);
  }

  for (const nexusHidden of ['task', 'taskList', 'callout', 'callout:tip']) {
    assert.equal(isFormatFeatureVisible('nexus', nexusHidden), false, `expected nexus to hide ${nexusHidden}`);
  }
  for (const nexusKept of ['heading4', 'heading5', 'heading6', 'color', 'font', 'center', 'centerBlock', 'right', 'rightBlock', 'image', 'toggle', 'table', 'spoiler', 'quote', 'code', 'inlineCode']) {
    assert.equal(isFormatFeatureVisible('nexus', nexusKept), true, `expected nexus to keep ${nexusKept}`);
  }
  assert.equal(normalizeFeatureKey('callout:danger'), 'callout');
  assert.ok(HIDDEN_FEATURES_BY_FORMAT.steam.has('heading4'));
});

test('syncToolbarDividers hides leading, trailing, and consecutive dividers while excluding #format-show-all', () => {
  const makeNode = (classes = [], hidden = false, id = '') => ({
    id,
    hidden,
    classList: { contains: name => classes.includes(name) },
    matches: selector => selector === '#format-show-all' && id === 'format-show-all',
  });

  const d0 = makeNode(['toolbar-divider']);
  const b1 = makeNode([], true);
  const d1 = makeNode(['toolbar-divider']);
  const b2 = makeNode([], false);
  const d2 = makeNode(['toolbar-divider']);
  const b3 = makeNode([], true);
  const d3 = makeNode(['toolbar-divider']);
  const b4 = makeNode([], false);
  const d4 = makeNode(['toolbar-divider']);
  const showAll = makeNode(['format-show-all'], false, 'format-show-all');

  const toolbar = { children: [d0, b1, d1, b2, d2, b3, d3, b4, d4, showAll] };
  syncToolbarDividers(toolbar);
  assert.equal(d0.hidden, true);
  assert.equal(d1.hidden, true);
  assert.equal(d2.hidden, false);
  assert.equal(d3.hidden, true);
  assert.equal(d4.hidden, true);
  assert.equal(showAll.hidden, false);
});
