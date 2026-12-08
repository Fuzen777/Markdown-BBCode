// ==> Section 1 - Hybrid Live Preview And Block Helper Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mapRenderedOffsetToRaw,
  toggleMarkdownTaskCheckbox,
  continueMarkdownListOrQuote,
  indentMarkdownListLines,
  isListBlockMarkdown,
  parseMarkdownListItems,
} from '../src/hybrid-live-preview.js';
import { convertMarkdownBlock, formatMarkdownSelection } from '../src/source-formatting.js';

test('mapRenderedOffsetToRaw maps clicked preview offsets onto raw Markdown offsets', () => {
  assert.equal(mapRenderedOffsetToRaw('## Heading', 3), 6);
  assert.equal(mapRenderedOffsetToRaw('**Bold** text', 4), 6);
  assert.equal(mapRenderedOffsetToRaw('**Bold** text', 5), 9);
  assert.equal(mapRenderedOffsetToRaw('See [Nexus](https://nexusmods.com) now', 6), 7);
  assert.equal(mapRenderedOffsetToRaw('- [x] Finish item', 6), 12);
  assert.equal(mapRenderedOffsetToRaw('<span style="color: #ff0000">Red</span> word', 5), 41);
});

test('toggleMarkdownTaskCheckbox toggles the targeted task checkbox index cleanly', () => {
  const source = '- [ ] First\n  - [x] Nested\n- [ ] Last\n';
  const toggledSecond = toggleMarkdownTaskCheckbox(source, 1);
  assert.equal(toggledSecond, '- [ ] First\n  - [ ] Nested\n- [ ] Last\n');
  const toggledThird = toggleMarkdownTaskCheckbox(toggledSecond, 2);
  assert.equal(toggledThird, '- [ ] First\n  - [ ] Nested\n- [x] Last\n');
  assert.equal(toggleMarkdownTaskCheckbox(source, 9), null);
});

test('continueMarkdownListOrQuote continues lists, increments numbers, enters callout bodies and clears empty markers', () => {
  const bullet = continueMarkdownListOrQuote('- First', 7);
  assert.equal(bullet.insert, '\n- ');

  const numbered = continueMarkdownListOrQuote('2. Second', 9);
  assert.equal(numbered.insert, '\n3. ');

  const task = continueMarkdownListOrQuote('  - [x] Done', 12);
  assert.equal(task.insert, '\n  - [ ] ');

  const calloutHeader = continueMarkdownListOrQuote('> [!note] Title', 15);
  assert.equal(calloutHeader.insert, '\n> ');

  const emptyBullet = continueMarkdownListOrQuote('- ', 2);
  assert.deepEqual(emptyBullet, { from: 0, to: 2, insert: '', cursor: 0 });
});

test('indentMarkdownListLines indents and outdents list lines and ignores plain text', () => {
  const indented = indentMarkdownListLines('- One\n- Two', 1, 9, false);
  assert.equal(indented.insert, '  - One\n  - Two');
  const outdented = indentMarkdownListLines(indented.insert, indented.selectionStart, indented.selectionEnd, true);
  assert.equal(outdented.insert, '- One\n- Two');
  assert.equal(indentMarkdownListLines('Plain line', 0, 5, false), null);
});

test('convertMarkdownBlock converts between block types and clearColor strips color spans', () => {
  const heading = convertMarkdownBlock('Plain line\n', 'heading2');
  assert.equal(heading, '## Plain line\n');
  assert.equal(convertMarkdownBlock(heading, 'bulletList'), '- Plain line\n');
  assert.equal(convertMarkdownBlock('- One\n', 'callout'), '> [!note]\n> One\n');
  assert.equal(convertMarkdownBlock('> [!warning] Alert\n> Body\n', 'paragraph'), 'Alert\nBody\n');
  assert.equal(convertMarkdownBlock('Code text', 'codeBlock'), '```\nCode text\n```');

  const clearedSelected = formatMarkdownSelection('<span style="color: #112233">Color</span>', 0, 39, 'clearColor');
  assert.equal(clearedSelected.insert, 'Color');
  const clearedInner = formatMarkdownSelection('Start <span style="color: #112233">Color</span> end', 37, 37, 'clearColor');
  assert.equal(clearedInner.insert, 'Color');
  assert.equal(clearedInner.from, 6);
  assert.equal(clearedInner.to, 47);
});

test('convertMarkdownBlock keeps centering inside quotes, callouts and spoilers', () => {
  const centered = '<div style="text-align: center">\n\n*Hi* [**x**](https://a.b)\n\n</div>\n';
  assert.equal(convertMarkdownBlock(centered, 'blockquote'), '> <div style="text-align: center">\n>\n> *Hi* [**x**](https://a.b)\n>\n> </div>\n');
  assert.equal(convertMarkdownBlock(centered, 'callout:tip'), '> [!tip]\n> <div style="text-align: center">\n>\n> *Hi* [**x**](https://a.b)\n>\n> </div>\n');
  assert.equal(convertMarkdownBlock(centered, 'spoilerBlock'), '||\n\n<div style="text-align: center">\n\n*Hi* [**x**](https://a.b)\n\n</div>\n\n||\n');
  assert.equal(convertMarkdownBlock(centered, 'paragraph'), '*Hi* [**x**](https://a.b)\n');
  assert.equal(convertMarkdownBlock('> Quoted\n> more\n', 'centerBlock'), '> <div style="text-align: center">\n>\n> Quoted\n> more\n>\n> </div>\n');
  assert.equal(convertMarkdownBlock('> [!tip] Title\n> Body\n', 'centerBlock'), '> [!tip] Title\n> <div style="text-align: center">\n>\n> Body\n>\n> </div>\n');
  assert.equal(convertMarkdownBlock('||\n\nSpoiled\n\n||\n', 'centerBlock'), '||\n\n<div style="text-align: center">\n\nSpoiled\n\n</div>\n\n||\n');
  assert.equal(convertMarkdownBlock('Plain\n', 'centerBlock'), '<div style="text-align: center">\n\nPlain\n\n</div>\n');
});

test('mapRenderedOffsetToRaw and convertMarkdownBlock handle 4+ backtick fences with inner backticks', () => {
  const b3 = '\x60'.repeat(3);
  const b4 = '\x60'.repeat(4);
  const b5 = '\x60'.repeat(5);

  const block = `${b4}\nCode\n${b3}Code inside code${b3}\nMore Code\n${b4}`;
  const targetIdx = block.indexOf('More Code');
  const plainTarget = `Code\n${b3}Code inside code${b3}\n`.length;
  assert.equal(mapRenderedOffsetToRaw(block, plainTarget), targetIdx);

  const unwrappedEqual = convertMarkdownBlock(block, 'paragraph');
  assert.equal(unwrappedEqual, `Code\n${b3}Code inside code${b3}\nMore Code`);

  const longerClose = `${b4}md\nInner\n${b3}\n${b5}`;
  assert.equal(convertMarkdownBlock(longerClose, 'paragraph'), `Inner\n${b3}`);

  const rewrapped = convertMarkdownBlock(`Code\n${b3}Code inside code${b3}\nMore Code`, 'codeBlock');
  assert.equal(rewrapped, block);
});

test('parseMarkdownListItems splits depth-first items cleanly and mapRenderedOffsetToRaw handles wiki backlinks', () => {
  assert.equal(isListBlockMarkdown('- [ ] One\n- [x] Two'), true);
  assert.equal(isListBlockMarkdown('1. First\n2. Second'), true);
  assert.equal(isListBlockMarkdown('# Heading'), false);

  const nested = '- Parent\n  - Child 1\n  - Child 2\n- Sibling\n';
  const items = parseMarkdownListItems(nested);
  assert.equal(items.length, 4);
  assert.equal(nested.slice(items[0].startOffset, items[0].ownEndOffset), '- Parent\n');
  assert.equal(nested.slice(items[0].startOffset, items[0].endOffset), '- Parent\n  - Child 1\n  - Child 2\n');
  assert.equal(nested.slice(items[3].startOffset, items[3].endOffset), '- Sibling\n');

  const withCode = '- Item A\n  ```md\n  - Not An Item\n  ```\n- Item B';
  assert.equal(parseMarkdownListItems(withCode).length, 2);

  assert.equal(convertMarkdownBlock('Plain text\n', 'toggle'), '<details>\n<summary>Plain text</summary>\n\nDetails\n\n</details>\n');
  assert.equal(convertMarkdownBlock('## Heading\n', 'toggle'), '<details>\n<summary><h2>Heading</h2></summary>\n\nDetails\n\n</details>\n');
  assert.equal(mapRenderedOffsetToRaw('See [[Folder/Page|Alias]] now', 6), 20);
  assert.equal(mapRenderedOffsetToRaw('See [[Page]] now', 6), 8);
  assert.equal(mapRenderedOffsetToRaw('See <u>under</u> now', 6), 9);
});
