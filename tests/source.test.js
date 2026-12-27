import test from 'node:test';
import assert from 'node:assert/strict';
import { markdownLanguage } from '@codemirror/lang-markdown';
import { keepLineEndings } from '../src/line-endings.js';
import { frontMatterSyntax, hangingIndentWidth } from '../src/source-syntax.js';

test('edited Source text gets its file\'s line endings back', () => {
  assert.equal(keepLineEndings('a\r\nb\r\nc', 'a\nB\nnew\nc'), 'a\r\nB\r\nnew\r\nc');
  assert.equal(keepLineEndings('a\nb', 'a\nc'), 'a\nc');
  assert.equal(keepLineEndings('a\r\n', ''), '');
  assert.equal(keepLineEndings('a\r\nb', 'a\nb\n'), 'a\r\nb\r\n');
  assert.equal(keepLineEndings('one line\r\n', 'one line\nmore'), 'one line\r\nmore');
  // Mixed endings: untouched lines keep theirs, changed ones take the usual one.
  assert.equal(keepLineEndings('a\nb\r\nc\r\nd\r\n', 'a\nb\nX\nd\n'), 'a\nb\r\nX\r\nd\r\n');
  assert.equal(keepLineEndings('a\nb\r\nc\n', 'a\nb\nc\n'), 'a\nb\r\nc\n');
  assert.equal(keepLineEndings('a\rb\n', 'a\nb\nz'), 'a\rb\nz');
});

test('front matter is one block, and wrapped rows line up after their marker', () => {
  const { parser } = markdownLanguage;
  const nodes = text => {
    const names = [];
    parser.configure(frontMatterSyntax).parse(text).iterate({ enter: node => { names.push(`${node.name}:${node.from}-${node.to}`); } });
    return names;
  };
  assert.deepEqual(nodes('---\na: 1\n# c\n---\n# T').slice(1, 7), ['FrontMatter:0-16', 'FrontMatterMark:0-3', 'FrontMatterKey:4-5', 'FrontMatterComment:9-12', 'FrontMatterMark:13-16', 'ATXHeading1:17-20']);
  assert.ok(nodes('---\na: 1').includes('FrontMatter:0-8'));
  assert.ok(nodes('# T\n\n---\n').some(name => name.startsWith('HorizontalRule')));
  assert.deepEqual(['plain', '- item', '  - [ ] task', '10. ten', '> quote', '> - nested', '| a | b |', '\t- tab', '- '].map(text => hangingIndentWidth(text)), [0, 2, 8, 4, 2, 4, 2, 4, 0]);
});
