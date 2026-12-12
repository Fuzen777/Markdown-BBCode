// ==> Section 1 - Source Formatting And Inspection Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatMarkdownSelection,
  inspectMarkdownFormatting,
  moveSourceLines,
  deleteSourceLines,
  duplicateSourceLines,
  isRealContainerBlock,
  insertBlockIntoContainer,
  extractBlockFromContainer,
  convertMarkdownBlock,
  combineBlocksAsCodeBlock,
} from '../src/source-formatting.js';
import { findTextMatches, findDetailedMatches, compileSearchPattern, expandRegexReplacement } from '../src/find-replace.js';
import { shortcutKey, isMismatchedCtrlLetter, isTurnIntoShortcut, isSettingsShortcut, isAddPropertyShortcut, isPlainPasteShortcut } from '../src/shortcuts.js';

test('inline wrappers toggle on, off, and place empty-selection caret inside delimiters', () => {
  const wrapped = formatMarkdownSelection('Hello world', 6, 11, 'bold');
  assert.equal(wrapped.insert, '**world**');
  assert.equal(wrapped.start, 8);
  assert.equal(wrapped.end, 13);

  const sourceAfterWrap = 'Hello **world**';
  const unwrappedInner = formatMarkdownSelection(sourceAfterWrap, wrapped.start, wrapped.end, 'bold');
  assert.equal(unwrappedInner.from, 6);
  assert.equal(unwrappedInner.to, 15);
  assert.equal(unwrappedInner.insert, 'world');

  const unwrappedWhole = formatMarkdownSelection('Hello **world**', 6, 15, 'bold');
  assert.equal(unwrappedWhole.insert, 'world');

  const emptyCaret = formatMarkdownSelection('Hello ', 6, 6, 'spoiler');
  assert.equal(emptyCaret.insert, '||||');
  assert.equal(emptyCaret.start, 8);
  assert.equal(emptyCaret.end, 8);
});

test('italic toggle distinguishes single asterisks from bold markers', () => {
  const source = '**bold** and *italic* and ***both***';
  const onBold = formatMarkdownSelection(source, 2, 6, 'italic');
  assert.equal(onBold.insert, '*bold*');

  const offItalic = formatMarkdownSelection(source, 14, 20, 'italic');
  assert.equal(offItalic.from, 13);
  assert.equal(offItalic.to, 21);
  assert.equal(offItalic.insert, 'italic');

  const offBothItalic = formatMarkdownSelection(source, 29, 33, 'italic');
  assert.equal(offBothItalic.from, 28);
  assert.equal(offBothItalic.to, 34);
  assert.equal(offBothItalic.insert, 'both');
});

test('clear removes nested Markdown and HTML inline formatting while preserving images', () => {
  const line = '<span style="color: #ff0000">**Bold**</span> and [link](https://example.com) and `code` and ![img](https://example.com/a.png)';
  const cleared = formatMarkdownSelection(line, 0, line.length, 'clear');
  assert.equal(cleared.insert, 'Bold and link and code and ![img](https://example.com/a.png)');

  const cursorCleared = formatMarkdownSelection('First\n~~**Styled**~~ line\nLast', 10, 10, 'clear');
  assert.equal(cursorCleared.from, 6);
  assert.equal(cursorCleared.to, 25);
  assert.equal(cursorCleared.insert, 'Styled line');
});

test('inspectMarkdownFormatting detects block styles and inline marks', () => {
  const doc = '# Title\n\n- [x] **Done** item with <span style="color: #f00">*red*</span>\n\n> [!warning]\n> Caution';
  assert.equal(inspectMarkdownFormatting(doc, 3, 3).heading, '1');
  assert.equal(inspectMarkdownFormatting(doc, 0, doc.length).heading, 'mixed');

  const taskState = inspectMarkdownFormatting(doc, 18, 18);
  assert.equal(taskState.task, true);
  assert.equal(taskState.bold, true);

  const colorItalicOffset = doc.indexOf('red') + 1;
  const colorItalicState = inspectMarkdownFormatting(doc, colorItalicOffset, colorItalicOffset);
  assert.equal(colorItalicState.italic, true);
  assert.equal(colorItalicState.color, '#ff0000');

  const calloutState = inspectMarkdownFormatting(doc, doc.length - 2, doc.length - 2);
  assert.equal(calloutState.callout, true);
  assert.equal(calloutState.quote, false);
});

test('findTextMatches supports case-insensitive and case-sensitive matching', () => {
  const text = 'Alpha alpha ALPHA';
  assert.deepEqual(findTextMatches(text, 'alpha', false), [
    { from: 0, to: 5 },
    { from: 6, to: 11 },
    { from: 12, to: 17 },
  ]);
  assert.deepEqual(findTextMatches(text, 'alpha', true), [{ from: 6, to: 11 }]);
});

test('table formatting builds sized GFM tables with optional headers', () => {
  const withHeader = formatMarkdownSelection('', 0, 0, 'table', { rows: 4, cols: 3, withHeaderRow: true });
  assert.equal(withHeader.insert.split('\n').length, 5);
  assert.match(withHeader.insert, /^\| Column 1 \| Column 2 \| Column 3 \|/);

  const noHeader = formatMarkdownSelection('', 0, 0, 'table', { rows: 2, cols: 2, withHeaderRow: false });
  assert.equal(noHeader.insert.split('\n').length, 4);
  assert.match(noHeader.insert, /^\| {3}\| {3}\|/);
});

test('inlineCode toggles cleanly without colliding with fenced code, and unlink strips links', () => {
  const codeWrapped = formatMarkdownSelection('Use mod_id here', 4, 10, 'inlineCode');
  assert.equal(codeWrapped.insert, '`mod_id`');
  const struckCode = formatMarkdownSelection('Use `mod_id` here', codeWrapped.start, codeWrapped.end, 'strike');
  assert.equal(struckCode.from, 4);
  assert.equal(struckCode.to, 12);
  assert.equal(struckCode.insert, '~~`mod_id`~~');
  const codeUnwrapped = formatMarkdownSelection('Use `mod_id` here', codeWrapped.start, codeWrapped.end, 'inlineCode');
  assert.equal(codeUnwrapped.insert, 'mod_id');

  const unlinkedSelected = formatMarkdownSelection('See [Nexus](https://nexusmods.com) now', 4, 33, 'unlink');
  assert.equal(unlinkedSelected.insert, 'Nexus');
  const unlinkedCaret = formatMarkdownSelection('See [Nexus](https://nexusmods.com) now', 7, 7, 'unlink');
  assert.equal(unlinkedCaret.insert, 'Nexus');
});

test('moveSourceLines reorders lines cleanly with CRLF and preserves boundaries', () => {
  const movedDown = moveSourceLines('First\r\nSecond\r\nThird', 2, 2, 1);
  assert.equal(movedDown.value, 'Second\r\nFirst\r\nThird');
  assert.equal(movedDown.start, 10);

  const movedMulti = moveSourceLines('One\nTwo\nThree', 4, 13, -1);
  assert.equal(movedMulti.value, 'Two\nThree\nOne');

  assert.equal(moveSourceLines('Only\nLine', 1, 1, -1), null);
  assert.equal(moveSourceLines('Only\nLine', 6, 6, 1), null);
});

test('deleteSourceLines removes current or selected lines while preserving CRLF and trailing newlines', () => {
  assert.deepEqual(deleteSourceLines('First\nSecond\nThird', 1, 1), { value: 'Second\nThird', start: 0, end: 0 });
  assert.deepEqual(deleteSourceLines('First\nSecond\nThird', 8, 8), { value: 'First\nThird', start: 6, end: 6 });
  assert.deepEqual(deleteSourceLines('First\nSecond\nThird', 14, 14), { value: 'First\nSecond', start: 6, end: 6 });
  assert.deepEqual(deleteSourceLines('First\nSecond\n', 8, 8), { value: 'First\n', start: 0, end: 0 });
  assert.deepEqual(deleteSourceLines('One\r\nTwo\r\nThree\r\n', 0, 8), { value: 'Three\r\n', start: 0, end: 0 });
  assert.deepEqual(deleteSourceLines('Only', 2, 2), { value: '', start: 0, end: 0 });
  assert.equal(deleteSourceLines('', 0, 0), null);
});

test('shortcutKey prioritizes VK_A-VK_Z and flags mismatched Ctrl letter events', () => {
  assert.equal(shortcutKey({ key: 'd', keyCode: 73 }), 'i');
  assert.equal(shortcutKey({ key: 'i', keyCode: 68 }), 'd');
  assert.equal(shortcutKey({ key: 'Dead', keyCode: 89 }), 'y');
  assert.equal(shortcutKey({ key: 'é', keyCode: 90 }), 'z');
  assert.equal(shortcutKey({ key: 'K', keyCode: 66 }), 'b');
  assert.equal(shortcutKey({ key: 'P', keyCode: 0 }), 'p');
  assert.equal(shortcutKey({ key: 'h', keyCode: 191 }), '');
  assert.equal(shortcutKey({ key: 'f', keyCode: 223 }), '');
  assert.equal(shortcutKey({ key: 'z', keyCode: 221 }), '');
  assert.equal(shortcutKey({ key: 'W', keyCode: 186 }), '');
  assert.equal(shortcutKey({ key: '?', keyCode: 191 }), '');

  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, key: 'y', keyCode: 67 }), true);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: false, metaKey: true, altKey: false, key: 'b', keyCode: 65 }), true);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, key: 'z', keyCode: 221 }), true);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, key: 'h', keyCode: 191 }), true);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, key: 'f', keyCode: 223 }), true);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, key: 'C', keyCode: 67 }), false);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: false, metaKey: false, altKey: false, key: 'd', keyCode: 73 }), false);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: true, key: 'é', keyCode: 50 }), false);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, key: '!', keyCode: 223 }), false);
  assert.equal(isMismatchedCtrlLetter({ ctrlKey: true, metaKey: false, altKey: false, getModifierState: name => name === 'AltGraph', key: 'z', keyCode: 221 }), false);
});

test('variable-length fences wrap inner backticks safely and inspect code state accurately', () => {
  const b3 = '\x60'.repeat(3);
  const b4 = '\x60'.repeat(4);
  const b5 = '\x60'.repeat(5);

  const innerTriple = `Code\n${b3}Code inside code${b3}\nMore Code`;
  const wrapped4 = formatMarkdownSelection(innerTriple, 0, innerTriple.length, 'code');
  assert.equal(wrapped4.insert, `\n\n${b4}\n${innerTriple}\n${b4}\n\n`);

  const innerQuad = `Line\n${b4}\n${b3}\n${b4}`;
  const wrapped5 = formatMarkdownSelection(innerQuad, 0, innerQuad.length, 'code');
  assert.equal(wrapped5.insert, `\n\n${b5}\n${innerQuad}\n${b5}\n\n`);

  const doc = [
    b4,
    `Code`,
    `${b3}Code inside code${b3}`,
    `${b3}`,
    `**Not Bold**`,
    b4,
    ``,
    `# Real Heading`,
  ].join('\n');

  const tripleLineState = inspectMarkdownFormatting(doc, doc.indexOf('Code inside code'), doc.indexOf('Code inside code'));
  assert.equal(tripleLineState.code, true);
  assert.equal(tripleLineState.heading, 'other');

  const boldInsideCodeState = inspectMarkdownFormatting(doc, doc.indexOf('Not Bold'), doc.indexOf('Not Bold'));
  assert.equal(boldInsideCodeState.code, true);
  assert.equal(boldInsideCodeState.bold, false);

  const afterFenceState = inspectMarkdownFormatting(doc, doc.indexOf('Real Heading'), doc.indexOf('Real Heading'));
  assert.equal(afterFenceState.code, false);
  assert.equal(afterFenceState.heading, '1');
});

test('layout-safe punctuation helpers handle QWERTY, AZERTY, and BEPO azerty-ctrl without collisions', () => {
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: '/', code: 'Slash', keyCode: 191 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: '?', code: 'Slash', keyCode: 191 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: false, metaKey: true, altKey: false, shiftKey: false, key: '/', code: 'NumpadDivide', keyCode: 111 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ':', code: 'Period', keyCode: 191 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: '/', code: 'Period', keyCode: 191 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'h', code: 'Period', keyCode: 191 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'H', code: 'Period', keyCode: 191 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: '/', code: 'Digit7', keyCode: 55 }), true);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: '!', code: 'Slash', keyCode: 223 }), false);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'f', code: 'Slash', keyCode: 223 }), false);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: '/', code: 'Digit9', keyCode: 57 }), false);
  assert.equal(isTurnIntoShortcut({ ctrlKey: true, metaKey: false, altKey: true, shiftKey: false, key: '/', code: 'Slash', keyCode: 191 }), false);

  assert.equal(isSettingsShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ',', code: 'Comma', keyCode: 188 }), true);
  assert.equal(isSettingsShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ',', code: 'KeyM', keyCode: 188 }), true);
  assert.equal(isSettingsShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'q', code: 'KeyM', keyCode: 188 }), true);
  assert.equal(isSettingsShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ',', code: 'KeyG', keyCode: 71 }), false);
  assert.equal(isSettingsShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'Q', code: 'KeyM', keyCode: 188 }), false);

  assert.equal(isAddPropertyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ';', code: 'Semicolon', keyCode: 186 }), true);
  assert.equal(isAddPropertyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: ';', code: 'Comma', keyCode: 190 }), true);
  assert.equal(isAddPropertyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'g', code: 'Comma', keyCode: 190 }), true);
  assert.equal(isAddPropertyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: '.', code: 'Period', keyCode: 190 }), false);
  assert.equal(isAddPropertyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: '$', code: 'BracketRight', keyCode: 186 }), false);
  assert.equal(isAddPropertyShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'w', code: 'BracketRight', keyCode: 186 }), false);
});

test('isPlainPasteShortcut matches Ctrl+Shift+V (layout-safe) and Ctrl+Shift+Insert only', () => {
  assert.equal(isPlainPasteShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'V', keyCode: 86 }), true);
  assert.equal(isPlainPasteShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: '!', keyCode: 86 }), true);
  assert.equal(isPlainPasteShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: true, key: 'Insert', keyCode: 45 }), true);
  assert.equal(isPlainPasteShortcut({ ctrlKey: true, metaKey: false, altKey: false, shiftKey: false, key: 'v', keyCode: 86 }), false);
  assert.equal(isPlainPasteShortcut({ ctrlKey: false, metaKey: false, altKey: false, shiftKey: true, key: 'Insert', keyCode: 45 }), false);
  assert.equal(isPlainPasteShortcut({ ctrlKey: true, metaKey: false, altKey: true, shiftKey: true, key: 'V', keyCode: 86 }), false);
});

test('regex search and replacement expand captures, anchors, multiline, escapes, and reject invalid patterns', () => {
  const compiled = compileSearchPattern('([', { regex: true });
  assert.equal(compiled.pattern, null);
  assert.ok(compiled.error);
  assert.deepEqual(findTextMatches('abc', '([', false, { regex: true }), []);

  const text = 'item-10\nitem-205\nother';
  const { matches } = findDetailedMatches(text, '^(item)-(\\d+)$', { regex: true });
  assert.equal(matches.length, 2);
  assert.equal(matches[0].matchText, 'item-10');
  assert.deepEqual(matches[0].groups, ['item', '10']);
  assert.equal(expandRegexReplacement('[$2:$1] $& $$ \\t\\n', matches[0], '\n'), '[10:item] item-10 $ \t\n');

  // Zero-length patterns must not hang or emit empty matches.
  assert.deepEqual(findTextMatches('ab', '.*', false, { regex: true }), [{ from: 0, to: 2 }]);
  assert.deepEqual(findTextMatches('ab', '^', false, { regex: true }), []);

  const named = findDetailedMatches('foo=42', '(?<k>\\w+)=(?<v>\\d+)', { regex: true }).matches[0];
  assert.equal(expandRegexReplacement('$<v> -> $<k>', named), '42 -> foo');
});

test('formatMarkdownSelection, clear, and inspectMarkdownFormatting support <u>underline</u>', () => {
  const wrapped = formatMarkdownSelection('Hello world', 6, 11, 'underline');
  assert.equal(wrapped.insert, '<u>world</u>');
  const full = 'Hello <u>world</u>';
  assert.equal(inspectMarkdownFormatting(full, 9, 14).underline, true);
  assert.equal(formatMarkdownSelection(full, 6, 18, 'underline').insert, 'world');
  assert.equal(formatMarkdownSelection(full, 9, 14, 'underline').insert, 'world');
  assert.equal(formatMarkdownSelection(full, 0, full.length, 'clear').insert, 'Hello world');
});

test('duplicateSourceLines duplicates single or multi-line selections while preserving CRLF and trailing newlines', () => {
  const single = duplicateSourceLines('Alpha\nBeta\nGamma', 7, 7);
  assert.equal(single.value, 'Alpha\nBeta\nBeta\nGamma');
  assert.equal(single.start, 11);

  const eofNoNl = duplicateSourceLines('First\r\nLast', 8, 11);
  assert.equal(eofNoNl.value, 'First\r\nLast\r\nLast');

  const multi = duplicateSourceLines('A\nB\nC\n', 0, 3);
  assert.equal(multi.value, 'A\nB\nA\nB\nC\n');
});

test('real container enter/extract helpers and typed callout conversions work across callout, quote, toggle, and spoiler', () => {
  assert.equal(isRealContainerBlock('> [!note]\n> Inside\n'), true);
  assert.equal(isRealContainerBlock('> Quoted\n'), true);
  assert.equal(isRealContainerBlock('<details>\n<summary>T</summary>\n\nBody\n\n</details>\n'), true);
  assert.equal(isRealContainerBlock('||\n\nHidden\n\n||\n'), true);
  assert.equal(isRealContainerBlock('<div style="text-align: center">\n\nCenter\n\n</div>'), false);

  const inToggle = insertBlockIntoContainer('<details>\n<summary>T</summary>\n\nExisting\n\n</details>', 'New block', true);
  assert.equal(inToggle.containerRaw, '<details>\n<summary>T</summary>\n\nNew block\n\nExisting\n\n</details>');

  const extracted = extractBlockFromContainer('> [!warning] Alert\n> First\n>\n> Second\n', '> [!warning] Alert\n'.length + 1, -1);
  assert.equal(extracted.internal, false);
  assert.equal(extracted.beforeContainer, true);
  assert.equal(extracted.extractedRaw, 'First');
  assert.equal(extracted.containerRemainder, '> [!warning] Alert\n> Second');

  assert.equal(convertMarkdownBlock('Plain text\n', 'callout:warning'), '> [!warning]\n> Plain text\n');
  assert.equal(convertMarkdownBlock('> [!note]- Folded\n> Body\n', 'callout:tip'), '> [!tip]- Folded\n> Body\n');
});

test('source formatting supports right alignment wrappers, nested div inspection, and rightBlock conversion', () => {
  const wrapped = formatMarkdownSelection('Right text', 0, 10, 'right');
  assert.equal(wrapped.insert, '\n\n<div style="text-align: right">\n\nRight text\n\n</div>\n\n');

  const doc = '<div style="text-align: right">\n\n<div class="box">\n\nInner\n\n</div>\n\nAfter\n\n</div>';
  const afterOffset = doc.indexOf('After');
  const state = inspectMarkdownFormatting(doc, afterOffset, afterOffset);
  assert.equal(state.right, true);
  assert.equal(state.center, false);

  assert.equal(
    convertMarkdownBlock('Aligned line\n', 'rightBlock'),
    '<div style="text-align: right">\n\nAligned line\n\n</div>\n',
  );
  assert.equal(
    convertMarkdownBlock('> Quoted\n', 'rightBlock'),
    '> <div style="text-align: right">\n>\n> Quoted\n>\n> </div>\n',
  );
  assert.equal(
    convertMarkdownBlock('<div style="text-align: right">\n\nKeep\n\n</div>\n', 'blockquote'),
    '> <div style="text-align: right">\n>\n> Keep\n>\n> </div>\n',
  );
});

test('convertMarkdownBlock and combineBlocksAsCodeBlock preserve raw Markdown and HTML syntax', () => {
  assert.equal(
    convertMarkdownBlock('## Heading **Bold**\n', 'codeBlock'),
    '```\n## Heading **Bold**\n```\n',
  );
  assert.equal(
    convertMarkdownBlock('> [!tip] Note\n> - Item 1\n', 'codeBlock'),
    '```\n> [!tip] Note\n> - Item 1\n```\n',
  );
  assert.equal(
    convertMarkdownBlock('<div class="box">Raw HTML</div>\n', 'codeBlock'),
    '```\n<div class="box">Raw HTML</div>\n```\n',
  );
  assert.equal(
    convertMarkdownBlock('```js\nconst x = 1;\n```\n', 'codeBlock'),
    '```js\nconst x = 1;\n```\n',
  );
  assert.equal(
    combineBlocksAsCodeBlock(['## Title\n', '- One\n- Two\n', '```js\ncall()\n```\n']),
    '````\n## Title\n\n- One\n- Two\n\n```js\ncall()\n```\n````',
  );
});
