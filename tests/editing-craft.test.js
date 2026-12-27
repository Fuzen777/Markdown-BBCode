// ==> Section 1 - Visual Editing Fixes <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import { EditorState, TextSelection } from '@tiptap/pm/state';
import { editorExtensions, parseMarkdown, serializeMarkdown } from '../src/markdown.js';
import { exitedCodeEdge, hardBreakSegments, trailingBareUrl, trailingMarkdownLink } from '../src/editing-craft.js';

const schema = getSchema(editorExtensions);
const documentFor = source => schema.nodeFromJSON(parseMarkdown(source));

test('finds the bare web address typed before the caret', () => {
  assert.deepEqual(trailingBareUrl('see https://example.com/a'), { from: 4, to: 25, href: 'https://example.com/a' });
  assert.deepEqual(trailingBareUrl('www.example.com'), { from: 0, to: 15, href: 'http://www.example.com' });
  assert.equal(trailingBareUrl('(https://example.com/a).').href, 'https://example.com/a');
  assert.equal(trailingBareUrl('https://en.example.org/Foo_(bar)').href, 'https://en.example.org/Foo_(bar)');
  assert.equal(trailingBareUrl('https://example.com '), null);
});

test('reads a typed Markdown link and leaves images, escapes and scripts alone', () => {
  assert.deepEqual(trailingMarkdownLink('a [b c](page.md)'), { from: 2, to: 16, labelFrom: 3, labelTo: 6, href: 'page.md' });
  assert.equal(trailingMarkdownLink('[x](https://e.org/Foo_(bar))').href, 'https://e.org/Foo_(bar)');
  assert.equal(trailingMarkdownLink('[x](https://e.org/Foo_(bar)'), null);
  assert.equal(trailingMarkdownLink('![x](a.png)'), null);
  assert.equal(trailingMarkdownLink('\\[x](a.md)'), null);
  assert.equal(trailingMarkdownLink('[x](javascript:alert)'), null);
});

test('a bare address linked while typing still saves as Markdown that reads back the same', () => {
  const linked = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'https://example.com', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] }] }] });
  const saved = serializeMarkdown(linked.toJSON());
  assert.equal(documentFor(saved).textContent, 'https://example.com');
});

test('the caret leaves inline code only at its edges', () => {
  const doc = documentFor('a `code` b');
  const at = (position, stored) => {
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, position) });
    return exitedCodeEdge(stored ? state.apply(state.tr.setStoredMarks([])) : state);
  };
  assert.equal(at(7, true), 'end');
  assert.equal(at(7, false), null);
  assert.equal(at(5, true), null);
});

test('splits a paragraph into its line-break stretches and marks those with images', () => {
  const doc = documentFor('one  \n![](https://example.com/a.png)two  \nthree');
  assert.deepEqual(hardBreakSegments(doc.firstChild), [
    { from: 0, to: 3, hasAtom: false },
    { from: 4, to: 8, hasAtom: true },
    { from: 9, to: 14, hasAtom: false },
  ]);
});
