// ==> Section 1 - Raw Blocks And Reference Links <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { Node } from '@tiptap/pm/model';
import { parseMarkdown, segmentMarkdown, serializeMarkdown } from '../src/markdown.js';
import { documentToBBCodeWithWarnings } from '../src/document-format.js';

test('link definitions stay raw blocks, and links keep how they refer to them', () => {
  for (const source of [
    'See [a][r], [r], [r][] and [**b** c][R]. ![pic][r]\n\n[r]: https://x.y "T"\n[q]: ./f.md\n\n[z]: <a b>\n\nEnd',
    '# H\n[r]: https://x.y\ntext',
    '[r]: https://x.y\n\n\n\ntext',
    '> [r]\n>\n> [r]: https://x.y',
  ]) {
    assert.equal(serializeMarkdown(parseMarkdown(source)), source);
    assert.equal(segmentMarkdown(source).map(block => block.raw).join(''), source);
  }
  const { content } = parseMarkdown('[a][r]\n\n[r]: https://x.y\n[q]: z\n');
  assert.deepEqual(content.map(node => node.type), ['paragraph', 'rawBlock']);
  assert.equal(content[0].content[0].marks[0].attrs.href, 'https://x.y');
});

test('a reference that its text can no longer express names its label', () => {
  const read = source => serializeMarkdown(parseMarkdown(`${source}\n\n[r]: u\n[a_b]: v`)).split('\n')[0];
  assert.equal(read('*[r]*'), '[*r*][r]');
  assert.equal(read('[a_b]'), '[a\\_b][a_b]');
  const model = parseMarkdown('[r] ![p][r]\n\n[r]: u');
  model.content[0].content[0].text = 'changed';
  assert.match(serializeMarkdown(model), /^\[changed\]\[r\] !\[p\]\[r\]/);
  model.content[0].content[0].marks[0].attrs.href = 'new';
  model.content[0].content[2].attrs.src = 'other.png';
  assert.match(serializeMarkdown(model), /^\[changed\]\(new\) !\[p\]\(other\.png\)/);
});

test('a block the schema rejects becomes a raw block, and the others stay as they are', t => {
  const { check } = Node.prototype;
  t.mock.method(Node.prototype, 'check', function () {
    if (this.textContent.includes('REJECTED')) throw new RangeError('Invalid content');
    return check.call(this);
  });
  const source = '# Title\n\n- one **REJECTED**\n  - two\n\n\n\nAfter [a][r]\n\n[r]: u';
  const model = parseMarkdown(source);
  assert.deepEqual(model.content.filter(node => node.content || node.attrs?.raw).map(node => node.type), ['heading', 'rawBlock', 'paragraph', 'rawBlock']);
  assert.equal(model.content[1].attrs.raw, '- one **REJECTED**\n  - two');
  assert.equal(serializeMarkdown(model), source);
  const exported = documentToBBCodeWithWarnings('A\n\nREJECTED **x**\n', false, 'nexus');
  assert.equal(exported.bbcode.trim(), 'A\n\nREJECTED **x**');
  assert.deepEqual([...exported.warnings], ['Markdown that could not be read is exported as plain text.']);
});

test('exports use the addresses and leave the definitions out', () => {
  for (const target of ['nexus', 'steam']) {
    const { bbcode, warnings } = documentToBBCodeWithWarnings('See [a][r].\n\n[r]: https://x.y\n\nEnd\n', false, target);
    assert.equal(bbcode.trim(), 'See [url=https://x.y]a[/url].\n\nEnd');
    assert.deepEqual([...warnings], []);
  }
});
