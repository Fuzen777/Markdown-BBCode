// ==> Section 1 - Highlights <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, serializeMarkdown, stripMarkdownFormatting } from '../src/markdown.js';
import { documentToBBCodeWithWarnings } from '../src/document-format.js';
import { formatMarkdownSelection, inspectMarkdownFormatting } from '../src/source-formatting.js';
import { HIGHLIGHT_WARNING } from '../src/highlight-syntax.js';
import { detectEmojiTrigger } from '../src/file-link-index.js';
import { searchEmoji } from '../src/emoji-data.js';

const marks = source => (parseMarkdown(source).content[0].content || []).filter(node => node.marks?.some(mark => mark.type === 'highlight')).map(node => node.text);

test('==text== is a highlight and round-trips with nested formatting', () => {
  assert.deepEqual(marks('Set ==load order== first'), ['load order']);
  for (const source of ['Set ==load order== first', '==a **b** c==', '==**x**==', '==a=b==', '==`a==b` c==']) {
    assert.equal(serializeMarkdown(parseMarkdown(source)).trim(), source);
  }
});

test('comparisons, longer runs, code and escapes stay text', () => {
  for (const source of ['if a == b and c == d', '=== title ===', '`==x==`', 'a == b', '\\==x==', '==open']) {
    assert.deepEqual(marks(source), [], source);
    assert.equal(serializeMarkdown(parseMarkdown(source)).trim(), source);
  }
  assert.equal(stripMarkdownFormatting('Set ==this== now'), 'Set this now');
});

test('BBCode export drops the highlight with a warning', () => {
  for (const target of ['nexus', 'steam']) {
    const result = documentToBBCodeWithWarnings('Set ==**this**== now', false, target);
    assert.equal(result.bbcode.trim(), 'Set [b]this[/b] now');
    assert.deepEqual([...result.warnings], [HIGHLIGHT_WARNING]);
  }
});

test('Source toggles, reports and clears highlights', () => {
  const on = formatMarkdownSelection('one two', 4, 7, 'highlight');
  assert.equal(on.insert, '==two==');
  assert.equal(formatMarkdownSelection('one ==two==', 6, 9, 'highlight').insert, 'two');
  assert.equal(inspectMarkdownFormatting('one ==two==', 6, 9).highlight, true);
  assert.equal(formatMarkdownSelection('one ==two==', 0, 11, 'clear').insert, 'one two');
});

// ==> Section 2 - Emoji <==
test('emoji search starts at two letters after a space and never in code or times', () => {
  assert.equal(detectEmojiTrigger('Hi :fi').query, 'fi');
  assert.equal(detectEmojiTrigger(':+1').query, '+1');
  for (const text of ['Hi :D', 'at 10:30', 'note:fire', '`a :fire', 'a :', 'http://x']) assert.equal(detectEmojiTrigger(text), null, text);
  assert.equal(detectEmojiTrigger('a :', { browse: true }).triggerLength, 1);
});

test('emoji are found by common words and Unicode names', () => {
  assert.equal(searchEmoji('tada')[0].emoji, '🎉');
  assert.equal(searchEmoji('fire')[0].emoji, '🔥');
  assert.equal(searchEmoji('+1')[0].emoji, '👍');
  assert.ok(searchEmoji('penguin').some(entry => entry.emoji === '🐧'));
  assert.ok(searchEmoji('').length > 20);
  assert.deepEqual(searchEmoji('zzzz'), []);
});
