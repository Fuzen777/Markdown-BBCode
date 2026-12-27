// ==> Section 1 - Footnotes <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, segmentMarkdown, serializeMarkdown, stripMarkdownFormatting } from '../src/markdown.js';
import { documentToBBCodeWithWarnings } from '../src/document-format.js';
import { insertMarkdownFootnote, nextFootnoteId } from '../src/footnotes.js';

const types = source => parseMarkdown(source).content.map(node => node.type);
const references = source => {
  const found = [];
  const walk = node => { if (node.type === 'footnoteReference') found.push(node.attrs.raw); node.content?.forEach(walk); };
  walk(parseMarkdown(source));
  return found;
};

test('references and definitions round-trip exactly, with their IDs', () => {
  for (const source of [
    'One[^1] two[^note].\n\n[^1]: First *note*.\n[^note]: Second.',
    'One[^1].\n\n[^1]: Word',
    'One[^1].\n\n[^1]: First\n\n    Second paragraph\n\n    - item\n\nAfter',
    '**bold[^1] text**\n\n[^1]: [Site](https://example.com)',
    'Text[^1]\n[^1]: Tight',
    'A[^1]\n\n[^1]: ```js\n    x\n    ```',
  ]) {
    assert.equal(serializeMarkdown(parseMarkdown(source)).trim(), source);
    assert.equal(segmentMarkdown(source).map(block => block.raw).join(''), source);
  }
  assert.deepEqual(types('A[^1]\n\n[^1]: a\ncontinued\n# Title\n'), ['paragraph', 'footnoteDefinition', 'heading']);
  assert.deepEqual(references('A[^1] and `[^1]` and [^1](x)\n\n[^1]: a'), ['[^1]']);
});

test('a marker without a definition stays text', () => {
  assert.deepEqual(references('Match [^a-z] here[^missing]'), []);
});

test('exports keep the markers as text with a warning', () => {
  const source = 'One[^1].\n\n[^1]: First **note**.\n';
  const nexus = documentToBBCodeWithWarnings(source, false, 'nexus');
  assert.equal(nexus.bbcode.trim(), 'One[^1].\n\n[^1]: First [b]note[/b].');
  assert.deepEqual([...nexus.warnings], ['Footnotes have no Nexus tag; the marker was kept as text.']);
  const steam = documentToBBCodeWithWarnings(source, false, 'steam');
  assert.equal(steam.bbcode.trim(), 'One[noparse][[/noparse]^1].\n\n[noparse][[/noparse]^1]: First [b]note[/b].');
  assert.deepEqual([...steam.warnings], ['Footnotes have no Steam tag; the marker was kept as text.']);
  assert.equal(stripMarkdownFormatting(source).trim(), 'One[^1].\n[^1]: First note.');
});

test('a new footnote takes the next free number', () => {
  assert.equal(nextFootnoteId(['1', 'note', '3']), '2');
  assert.deepEqual(insertMarkdownFootnote('One two\n', 3), { body: 'One[^1] two\n\n[^1]: \n', caret: 19 });
  assert.equal(insertMarkdownFootnote('One[^1] two\n\n[^1]: a\n', 11).body, 'One[^1] two[^2]\n\n[^1]: a\n[^2]: \n');
});
