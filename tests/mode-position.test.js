// ==> Section 1 - Positions Across Modes <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import { editorExtensions, parseMarkdown } from '../src/markdown.js';
import { alignVisibleText, resolveBlock, sourceToVisual, visualToSource } from '../src/mode-position.js';

const schema = getSchema(editorExtensions);
const documentOf = body => schema.nodeFromJSON(parseMarkdown(body));
const body = [
  '# Big **Guide**', '', 'Some *soft* and [linked words](https://example.com/soft) here.', '', '- Alpha', '  - Nested one', '- Beta', '',
  '> [!warning] Careful', '> Mind the **gap** please.', '', '| Mod | Note |', '| --- | --- |', '| SkyUI | needs `skse` |', '',
  '```js', 'const answer = 42;', '```', '', '1. First', '2. Second', '', 'Some repeated line.', '', 'Some repeated line.', '', 'See [[Page|the alias]] end.',
].join('\n');

test('every visible word goes to the same word in the Markdown and back', () => {
  const doc = documentOf(body);
  for (const word of ['Guide', 'soft', 'linked', 'here', 'Alpha', 'Nested', 'Beta', 'gap', 'please', 'Mod', 'SkyUI', 'skse', 'answer', '42', 'First', 'Second', 'alias', 'end']) {
    let position = -1;
    doc.descendants((node, at) => { if (position < 0 && node.isText && node.text.includes(word)) position = at + node.text.indexOf(word); });
    const offset = visualToSource(doc, position + 1, body);
    assert.equal(body.slice(offset - 1, offset - 1 + word.length), word, `to source: ${word}`);
    assert.equal(sourceToVisual(doc, offset, body), position + 1, `to Visual: ${word}`);
  }
});

test('repeated blocks keep their own place, and a caret in link markup lands on the link text', () => {
  const doc = documentOf(body);
  const second = body.lastIndexOf('Some repeated') + 5;
  const position = sourceToVisual(doc, second, body);
  assert.equal(visualToSource(doc, position, body), second);
  assert.equal(doc.resolve(sourceToVisual(doc, body.indexOf('example.com'), body)).parent.textContent, 'Some soft and linked words here.');
});

test('carets beside images and line breaks keep their place', () => {
  const images = '![a](https://example.com/a.png)  \n![b](https://example.com/b.png)  \nlast';
  const doc = documentOf(images);
  // Paragraph start, first image, line break, second image, line break, "last".
  for (const [offset, position] of [[0, 1], [images.indexOf('![b]'), 3], [images.indexOf('last'), 5], [images.length, 9]]) {
    assert.equal(sourceToVisual(doc, offset, images), position);
    assert.equal(visualToSource(doc, position, images), offset);
  }
});

test('offsets hold in documents with Windows line endings', () => {
  const windows = body.replaceAll('\n', '\r\n');
  const doc = documentOf(windows);
  const offset = windows.indexOf('Second') + 3;
  assert.equal(visualToSource(doc, sourceToVisual(doc, offset, windows), windows), offset);
});

test('blocks are paired by text, then kind, then place, then the end', () => {
  const candidates = [{ kind: 'heading', text: 'a' }, { kind: 'paragraph', text: 'b' }, { kind: 'paragraph', text: 'c' }];
  const pair = (target, text) => resolveBlock(target, candidates, candidate => candidate.text === text);
  assert.deepEqual(pair({ ordinal: 0, kind: 'paragraph', kindOrdinal: 0 }, 'c'), { index: 2, via: 'exact' });
  assert.deepEqual(pair({ ordinal: 0, kind: 'paragraph', kindOrdinal: 1 }, 'x'), { index: 2, via: 'same-type-ordinal' });
  assert.deepEqual(pair({ ordinal: 1, kind: 'table', kindOrdinal: 0 }, 'x'), { index: 1, via: 'ordinal' });
  assert.deepEqual(pair({ ordinal: 9, kind: 'table', kindOrdinal: 0 }, 'x'), { index: 2, via: 'clamped' });
  assert.equal(alignVisibleText('other', 'text').matched, false);
});
