// ==> Section 1 - Heading Anchor Extraction, Triggers, Disambiguation And BBCode Export <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INTERNAL_LINK_WARNING,
  slugifyHeading,
  isInternalAnchorHref,
  parseLinkAnchor,
  extractMarkdownHeadings,
  matchHeadingTargets,
  filterHeadingSuggestions,
  sourceLinkAtOffset,
} from '../src/heading-links.js';
import { detectFileLinkTrigger, wikiLinkKind } from '../src/file-link-index.js';
import { markdownToBBCodeWithWarnings } from '../src/markdown.js';

test('slugifyHeading builds clean slugs without numeric suffixes', () => {
  assert.equal(slugifyHeading('Install & Setup **Now**'), 'install-setup-now');
  assert.equal(slugifyHeading('<span style="color: #ff0000">Fixes</span>'), 'fixes');
  assert.equal(slugifyHeading('[Guide](https://a.b) `v2`'), 'guide-v2');
  assert.equal(slugifyHeading('Setup'), 'setup');
});

test('extractMarkdownHeadings skips frontmatter and code fences while building parentPath', () => {
  const source = [
    '---',
    'title: # Not A Heading',
    '---',
    '# Guide',
    '',
    '```md',
    '# Code Heading Ignored',
    '```',
    '',
    '## Setup',
    '',
    '### Overview',
    '',
    '<details>',
    '<summary><h2>Toggle Section</h2></summary>',
    '',
    'Body',
    '',
    '</details>',
    '',
    '## Fixes',
    '',
    '### Overview',
  ].join('\n');

  const headings = extractMarkdownHeadings(source);
  assert.deepEqual(
    headings.map(h => ({ level: h.level, text: h.text, slug: h.slug, parentPath: h.parentPath })),
    [
      { level: 1, text: 'Guide', slug: 'guide', parentPath: '' },
      { level: 2, text: 'Setup', slug: 'setup', parentPath: 'Guide' },
      { level: 3, text: 'Overview', slug: 'overview', parentPath: 'Guide › Setup' },
      { level: 2, text: 'Toggle Section', slug: 'toggle-section', parentPath: 'Guide' },
      { level: 2, text: 'Fixes', slug: 'fixes', parentPath: 'Guide' },
      { level: 3, text: 'Overview', slug: 'overview', parentPath: 'Guide › Fixes' },
    ],
  );

  const dupMatches = matchHeadingTargets(headings, '#overview');
  assert.equal(dupMatches.length, 2);
  assert.equal(dupMatches[0].parentPath, 'Guide › Setup');
  assert.equal(dupMatches[1].parentPath, 'Guide › Fixes');

  const suggestions = filterHeadingSuggestions(headings, 'over');
  assert.equal(suggestions.length, 2);
  assert.equal(suggestions[0].parentPath, 'Guide › Setup');
});

test('parseLinkAnchor and sourceLinkAtOffset parse internal, cross-file, and wiki targets safely', () => {
  assert.deepEqual(parseLinkAnchor('#overview'), { filePart: '', fragment: 'overview' });
  assert.deepEqual(parseLinkAnchor('#Overview', { isWiki: true }), { filePart: '', fragment: 'Overview' });
  assert.deepEqual(parseLinkAnchor('Other.md#Setup'), { filePart: 'Other.md', fragment: 'Setup' });
  assert.deepEqual(parseLinkAnchor('Page#Tips', { isWiki: true }), { filePart: 'Page', fragment: 'Tips' });
  assert.deepEqual(parseLinkAnchor('https://example.com#top'), { filePart: 'https://example.com#top', fragment: '' });
  assert.equal(isInternalAnchorHref('#overview'), true);
  assert.equal(isInternalAnchorHref('https://example.com#top'), false);
  assert.equal(wikiLinkKind('#Setup'), 'heading');

  const line = 'Jump to [Setup](#setup) or [[Page#Tips]] today.';
  assert.deepEqual(sourceLinkAtOffset(line, line.indexOf('Setup') + 1), { isWiki: false, href: '#setup' });
  assert.deepEqual(sourceLinkAtOffset(line, line.indexOf('Tips') + 1), { isWiki: true, href: 'Page#Tips' });
  assert.equal(sourceLinkAtOffset(line, 2), null);
});

test('detectFileLinkTrigger detects mid-line #, @#, [[#, and [[File# without colliding with headings or URLs', () => {
  assert.equal(detectFileLinkTrigger('#set'), null, 'line-start # does not trigger heading link picker');
  assert.equal(detectFileLinkTrigger('  #set'), null, 'indented line-start # does not trigger heading link picker');
  assert.equal(detectFileLinkTrigger('> #set'), null, 'blockquote heading # does not trigger picker');
  assert.equal(detectFileLinkTrigger('- #set'), null, 'list item heading # does not trigger picker');
  assert.equal(detectFileLinkTrigger('See ##set'), null, 'double hash does not trigger picker');
  assert.equal(detectFileLinkTrigger('Visit https://x.dev#set'), null, 'URL fragment does not trigger picker');
  assert.equal(detectFileLinkTrigger('Jump to [x](#set'), null, 'already inside markdown href does not nest');

  assert.deepEqual(detectFileLinkTrigger('See #'), {
    kind: 'hash-heading',
    fileQuery: '',
    query: '',
    hasQuerySpace: false,
    triggerLength: 1,
    consumeAfter: 0,
  });
  assert.deepEqual(detectFileLinkTrigger('See (#set'), {
    kind: 'hash-heading',
    fileQuery: '',
    query: 'set',
    hasQuerySpace: false,
    triggerLength: 4,
    consumeAfter: 0,
  });
  assert.deepEqual(detectFileLinkTrigger('See @#set'), {
    kind: 'at-heading',
    fileQuery: '',
    query: 'set',
    hasQuerySpace: false,
    triggerLength: 5,
    consumeAfter: 0,
  });
  assert.deepEqual(detectFileLinkTrigger('See [[#set', ']]'), {
    kind: 'wiki-heading',
    fileQuery: '',
    query: 'set',
    hasQuerySpace: false,
    triggerLength: 6,
    consumeAfter: 2,
  });
  assert.deepEqual(detectFileLinkTrigger('See [[Guide#set', ']]'), {
    kind: 'wiki-heading',
    fileQuery: 'Guide',
    query: 'set',
    hasQuerySpace: false,
    triggerLength: 11,
    consumeAfter: 2,
  });
});

test('Nexus and Steam exports turn internal #heading links into plain text with a warning', () => {
  const md = '# Intro\n\nSee [the **intro**](#intro) and [[#Intro]].';

  const nexus = markdownToBBCodeWithWarnings(md, 'nexus');
  assert.ok(!nexus.bbcode.includes('[url='));
  assert.ok(nexus.bbcode.includes('See the [b]intro[/b]'));
  assert.ok(nexus.warnings.includes(INTERNAL_LINK_WARNING));

  const steam = markdownToBBCodeWithWarnings(md, 'steam');
  assert.ok(!steam.bbcode.includes('[url='));
  assert.ok(steam.bbcode.includes('See the [b]intro[/b]'));
  assert.ok(steam.warnings.includes(INTERNAL_LINK_WARNING));
});
