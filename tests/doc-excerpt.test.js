import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeLinkHoverPreviews,
  isMarkdownPreviewTarget,
  extractDocExcerpt,
} from '../src/doc-excerpt.js';

test('normalizeLinkHoverPreviews defaults to true and respects explicit false', () => {
  assert.equal(normalizeLinkHoverPreviews(undefined), true);
  assert.equal(normalizeLinkHoverPreviews(null), true);
  assert.equal(normalizeLinkHoverPreviews(true), true);
  assert.equal(normalizeLinkHoverPreviews(false), false);
});

test('isMarkdownPreviewTarget accepts local Markdown and wiki targets and rejects external, folders, anchors, and non-Markdown', () => {
  assert.equal(isMarkdownPreviewTarget('docs/guide.md'), true);
  assert.equal(isMarkdownPreviewTarget('docs/guide.markdown#install'), true);
  assert.equal(isMarkdownPreviewTarget('notes.mdbbcode'), true);
  assert.equal(isMarkdownPreviewTarget('Install Guide', { isWiki: true }), true);
  assert.equal(isMarkdownPreviewTarget('Install Guide#Load Order', { isWiki: true }), true);

  assert.equal(isMarkdownPreviewTarget('https://example.com/guide.md'), false);
  assert.equal(isMarkdownPreviewTarget('mailto:test@example.com'), false);
  assert.equal(isMarkdownPreviewTarget('#local-heading'), false);
  assert.equal(isMarkdownPreviewTarget('Assets/'), false);
  assert.equal(isMarkdownPreviewTarget('notes.txt'), false);
  assert.equal(isMarkdownPreviewTarget('image.png', { isWiki: true }), false);
  assert.equal(isMarkdownPreviewTarget(''), false);
});

test('extractDocExcerpt strips YAML front matter, extracts title, handles heading anchors, and clamps text', () => {
  const doc = [
    '---',
    'title: Front Matter Title',
    'tags: [skyrim, guide]',
    '---',
    '',
    '# Install Guide',
    '',
    'First intro paragraph with **bold** text and [a link](https://example.com).',
    'Second line with [[Mod Page|Display Alias]].',
    '',
    '## Load Order',
    '',
    'Place this plugin near the bottom after lighting overhauls.',
    'Run LOOT once after installing.',
    '',
    '## Troubleshooting',
    '',
    'Check your plugin list if textures look purple.',
  ].join('\n');

  const top = extractDocExcerpt(doc, { filePath: 'C:\\Docs\\install.md', folderLabel: 'Docs/install.md' });
  assert.equal(top.title, 'Install Guide');
  assert.equal(top.sectionTitle, '');
  assert.equal(top.folderPath, 'Docs/install.md');
  assert.match(top.excerpt, /First intro paragraph with bold text and a link\./);
  assert.match(top.excerpt, /Display Alias/);
  assert.doesNotMatch(top.excerpt, /tags:/);

  const section = extractDocExcerpt(doc, {
    filePath: 'C:\\Docs\\install.md',
    folderLabel: 'Docs/install.md',
    fragment: 'load-order',
  });
  assert.equal(section.title, 'Install Guide');
  assert.equal(section.sectionTitle, 'Load Order');
  assert.match(section.excerpt, /Place this plugin near the bottom/);
  assert.doesNotMatch(section.excerpt, /Check your plugin list/);

  const missingAnchor = extractDocExcerpt(doc, {
    filePath: 'C:\\Docs\\install.md',
    fragment: 'does-not-exist',
  });
  assert.equal(missingAnchor.sectionTitle, '');
  assert.match(missingAnchor.excerpt, /First intro paragraph/);

  const fmOnly = '---\ntitle: Metadata Only\n---\n\nBody text here.';
  const fmExcerpt = extractDocExcerpt(fmOnly, { filePath: 'C:\\Docs\\meta.md' });
  assert.equal(fmExcerpt.title, 'Metadata Only');
  assert.equal(fmExcerpt.excerpt, 'Body text here.');

  const long = '# Long\n\n' + 'word '.repeat(80);
  const clamped = extractDocExcerpt(long, { maxChars: 60 });
  assert.ok(clamped.excerpt.length <= 60);
  assert.ok(clamped.excerpt.endsWith('…'));
});
