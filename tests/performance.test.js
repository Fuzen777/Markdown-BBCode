import test from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { getSchema } from '@tiptap/core';
import { editorExtensions, parseMarkdown, segmentMarkdown, serializeDocument, serializeMarkdown } from '../src/markdown.js';
import { inspectMarkdownFormatting } from '../src/source-formatting.js';
import { isMarkdownLigatureExcludedAt, LIGATURE_LARGE_DOC_CEILING } from '../src/ligatures.js';

function buildLargeMarkdownDocument(targetChars = 270_000) {
  const chunk = [
    '## Section Heading -> Summary',
    '',
    'This paragraph mixes **bold**, *italic*, <u>underline</u>, `inline code`, and [Link](https://example.com/a--b) with typographic arrows -> and != comparisons.',
    '',
    '- First nested item -- detail',
    '  - Second nested item <= check',
    '- [x] Completed checklist item',
    '',
    '> [!note] Callout Block',
    '> Quoted note inside container.',
    '',
    '```javascript',
    'const value = 42; // a -> b inside code stays raw',
    '```',
    '',
    '| Col A | Col B |',
    '| --- | --- |',
    '| Cell 1 | Cell 2 |',
    '',
  ].join('\n');
  const copies = Math.ceil(targetChars / chunk.length);
  return `# Huge Benchmarks\n\n${Array.from({ length: copies }, () => chunk).join('\n')}`;
}

test('MDBB-001: 270 KB Markdown document parses, segments, inspects formatting, and checks ligatures within tight bounds', () => {
  const largeLf = buildLargeMarkdownDocument(270_000);
  const largeCrlf = largeLf.replace(/\n/g, '\r\n');
  assert.ok(largeLf.length >= 270_000);
  assert.equal(LIGATURE_LARGE_DOC_CEILING, 500_000);

  const parseStart = performance.now();
  const docJson = parseMarkdown(largeLf);
  const parseElapsed = performance.now() - parseStart;
  assert.ok(docJson.content.length > 500);
  assert.ok(parseElapsed < 3500, `Expected parseMarkdown(270 KB) under 3500ms, took ${parseElapsed.toFixed(1)}ms`);

  const segStart = performance.now();
  const segLf = segmentMarkdown(largeLf);
  const segCrlf = segmentMarkdown(largeCrlf);
  const segElapsed = performance.now() - segStart;
  assert.equal(segLf.length, segCrlf.length);
  assert.equal(segLf.map(s => s.raw).join(''), largeLf);
  assert.equal(segCrlf.map(s => s.raw).join(''), largeCrlf);
  assert.ok(segElapsed < 2500, `Expected LF+CRLF segmentMarkdown(270 KB) under 2500ms, took ${segElapsed.toFixed(1)}ms`);

  // Multi-line inspectMarkdownFormatting across the full 270 KB document is O(N) and matches expectations.
  const inspectStart = performance.now();
  const fullState = inspectMarkdownFormatting(largeLf, 0, largeLf.length);
  const inspectElapsed = performance.now() - inspectStart;
  assert.equal(fullState.heading, 'mixed');
  assert.equal(fullState.bullet, true);
  assert.equal(fullState.task, true);
  assert.equal(fullState.code, true);
  assert.equal(fullState.table, true);
  assert.equal(fullState.callout, true);
  assert.ok(inspectElapsed < 500, `Expected full-doc inspectMarkdownFormatting under 500ms, took ${inspectElapsed.toFixed(1)}ms`);

  // Localized ligature exclusion check near the end of a 270 KB doc.
  const codePos = largeLf.lastIndexOf('a -> b inside code') + 2;
  const plainPos = largeLf.lastIndexOf('typographic arrows ->') + 19;
  const ligStart = performance.now();
  for (let i = 0; i < 50; i++) {
    assert.equal(isMarkdownLigatureExcludedAt(largeLf, codePos), true);
    assert.equal(isMarkdownLigatureExcludedAt(largeLf, plainPos), false);
  }
  const ligElapsed = performance.now() - ligStart;
  assert.ok(ligElapsed < 1000, `Expected 100 tail exclusion checks on 270 KB doc under 1000ms, took ${ligElapsed.toFixed(1)}ms`);
});

test('MDBB-061: unchanged blocks reuse their Markdown, and the result matches a full serialization', () => {
  const schema = getSchema(editorExtensions);
  const doc = schema.nodeFromJSON(parseMarkdown(buildLargeMarkdownDocument(500_000)));
  const same = document => assert.equal(serializeDocument(document), serializeMarkdown(document.toJSON()));
  same(doc);
  const middle = Math.floor(doc.childCount / 2);
  const blocks = [];
  doc.forEach(node => blocks.push(node));
  const withBlocks = list => doc.copy(doc.content.constructor.from(list));
  const paragraph = text => schema.nodes.paragraph.create(null, text ? schema.text(text) : null);
  const edited = withBlocks(blocks.toSpliced(middle, 1, paragraph('Edited')));
  const started = performance.now();
  const markdown = serializeDocument(edited);
  const elapsed = performance.now() - started;
  assert.equal(markdown, serializeMarkdown(edited.toJSON()));
  assert.ok(elapsed < 40, `Expected one edited block in 500 KB to serialize under 40ms, took ${elapsed.toFixed(1)}ms`);
  // A block's Markdown can depend on the one before it: tight headings, and empty paragraphs that stand for blank lines.
  same(withBlocks(blocks.toSpliced(middle, 1)));
  same(withBlocks(blocks.toSpliced(middle, 0, paragraph(''), paragraph(''), paragraph('x'))));
  same(schema.nodeFromJSON(parseMarkdown('# A\ntight\n\n## B\n- x\n\n<!-- c -->\ntext')));
});
