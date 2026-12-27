// ==> Section 1 - Markdown Conversion Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchema } from '@tiptap/core';
import { parseMarkdown, serializeMarkdown, parsePastedMarkdown, stripMarkdownFormatting, markdownToBBCode, markdownToBBCodeWithWarnings, bbcodeNode, segmentMarkdown, isHttpUrl, isImageUrl, editorExtensions } from '../src/markdown.js';
import { bbcodeProblems } from '../src/lint/bbcode-lint.js';
import { INLINE_CODE_WARNING, WIKI_LINK_WARNING } from '../src/steam-bbcode.js';
import { importBBCode } from '../src/bbcode-import.js';
import { documentToBBCode } from '../src/document-format.js';

const fixtures = [
  '# Heading\n\n**Bold** and *italic* and ~~struck~~.',
  'Before ||**hidden**|| after.',
  '||\n\nFirst paragraph\n\nSecond paragraph\n\n||',
  '<div style="text-align: center">\n\n# Title\n\n- One\n- Two\n\n</div>',
  '<span style="color: #e6a050">Coloured **text**</span>',
  '<div style="text-align: center">\n\n||\n\n<span style="color: #abc">Hidden</span>\n\nMore text\n\n||\n\n</div>',
  '- Parent\n  - Child\n- Second\n\n1. First\n2. Second',
  '> Quote\n>\n> Another paragraph',
  '[Link](https://example.com) ![Image](https://example.com/image.png)',
  '```js\nconst text = "|| <div> [b] ";\n```',
  'Literal \\|\\|pipes\\|\\| and `||code||` and é 🐈',
];
for (const fixture of fixtures) {
  test(`round trip: ${fixture.slice(0, 60)}`, () => {
    const expected = markdownToBBCode(fixture);
    assert.equal(markdownToBBCode(serializeMarkdown(parseMarkdown(fixture))), expected);
  });
}
test('multi-paragraph spoilers keep paragraph boundaries', () => {
  assert.equal(markdownToBBCode(fixtures[2]), '[spoiler]First paragraph\n\nSecond paragraph[/spoiler]');
});
test('block HTML and comments open as raw nodes that keep their source and spacing', () => {
  const script = parseMarkdown('<script>alert(1)</script>');
  assert.deepEqual(script.content.map(node => [node.type, node.attrs.raw]), [['htmlBlock', '<script>alert(1)</script>']]);
  assert.equal(parseMarkdown('<div style="text-align: justify">text</div>').content[0].type, 'htmlBlock');
  assert.throws(() => markdownToBBCode('[bad](javascript:alert)'), /HTTP/);
  const koma = 'Intro\n\n<!-- koma:start -->\n## Issue Tracking\n\n- Run it.\n- Log it.\n<!-- koma:end -->\n';
  const documentModel = parseMarkdown(koma);
  assert.deepEqual(documentModel.content.map(node => node.type), ['paragraph', 'htmlComment', 'heading', 'bulletList', 'htmlComment']);
  assert.deepEqual({ ...documentModel.content[1].attrs }, { raw: '<!-- koma:start -->', tightBefore: false, tightAfter: true });
  assert.deepEqual({ ...documentModel.content[4].attrs }, { raw: '<!-- koma:end -->', tightBefore: true, tightAfter: false });
  for (const source of [koma, 'a\n<!-- c -->\nb\n', '<!--\nmulti\nline\n-->\n\n# H\n', '<div>\n**x**\n</div>\n\ntext\n', '> quote\n>\n> <!-- c -->\n', '<table>\n<tr><td>A</td></tr>\n</table>\n']) {
    assert.equal(serializeMarkdown(parseMarkdown(source)), source.replace(/\n$/, ''));
  }
  // Two comments on one line, or a comment with text after it, are general HTML blocks.
  assert.equal(parseMarkdown('<!-- a --> <!-- b -->').content[0].type, 'htmlBlock');
  assert.equal(parseMarkdown('<!-- a --> tail').content[0].type, 'htmlBlock');
});

test('HTML comments are dropped from exports and HTML blocks export as text with a warning', () => {
  const source = 'Intro\n\n<!-- koma:start -->\n## Issue\n\nText <!-- inline --> here\n\n> Quote\n>\n> <!-- nested -->\n<!-- koma:end -->\n\nOutro\n';
  for (const target of ['nexus', 'steam']) {
    const exported = markdownToBBCodeWithWarnings(source, target);
    assert.doesNotMatch(exported.bbcode, /<!--|koma|inline|nested/);
    assert.deepEqual([...exported.warnings], []);
    assert.match(exported.bbcode, target === 'steam' ? /^Intro\n\[h2\]Issue\[\/h2\]/ : /^Intro\n\n/);
    assert.match(exported.bbcode, /\nOutro$/);
    assert.equal(exported.blockOffsets.length, parseMarkdown(source).content.length);
    const html = markdownToBBCodeWithWarnings('<div>\nRaw\n</div>\n\nText', target);
    assert.equal(html.bbcode, '<div>\nRaw\n</div>\n\nText');
    assert.deepEqual([...html.warnings], ['Raw HTML is exported as plain text.']);
  }
  // Blank lines on both sides of a dropped comment count once.
  assert.equal(markdownToBBCode('a\n\n<!-- c -->\n\nb'), 'a\n\nb');
  assert.equal(markdownToBBCode('a\n\n\n<!-- c -->\n\nb'), markdownToBBCode('a\n\n\nb'));
});
test('inline HTML tags stay literal text and round-trip unchanged', () => {
  for (const source of ['A toast says "Started <name>"; done.', 'Press <kbd>Ctrl</kbd>+**<b>X**', 'Line<br>two <!-- note -->', '*a <x> b* and [go <y>](https://e.com)']) {
    assert.equal(serializeMarkdown(parseMarkdown(source)), source);
  }
  const paragraph = parseMarkdown('Started <name> now').content[0];
  const tag = paragraph.content.find(node => node.text === '<name>');
  assert.deepEqual(tag.marks.map(mark => mark.type), ['rawInlineHtml']);
  for (const target of ['nexus', 'steam']) {
    const exported = markdownToBBCodeWithWarnings('Started <name> now', target);
    assert.equal(exported.bbcode, 'Started <name> now');
    assert.ok(exported.warnings.includes('Raw HTML is exported as plain text.'));
  }
});
test('import converts supported formats and reports losses', () => {
  const imported = importBBCode('[center][b]Title[/b][/center]\n[spoiler]Secret[/spoiler]\n[color=#f00]Red[/color]\n[size=4]Sized[/size][u]Underlined[/u]');
  assert.match(imported.markdown, /text-align: center/);
  assert.match(imported.markdown, /\|\|Secret\|\|/);
  assert.match(imported.markdown, /color: #ff0000/);
  assert.match(imported.markdown, /<u>Underlined<\/u>/);
  assert.match(imported.warnings.join(' '), /size/);
  assert.doesNotMatch(imported.warnings.join(' '), /\[u\]/);
  assert.match(markdownToBBCode(imported.markdown), /Sized\[u\]Underlined\[\/u\]/);
});
test('import preserves literal Markdown, code, nested lists, and standalone images', () => {
  const imported = importBBCode('Literal *stars* and ||pipes||\n[list][*]One[list][*]Nested[/list][*]Two[/list]\n[code][unknown]literal[/unknown][/code]\n[img=https://example.com/image.png]');
  const bbcode = markdownToBBCode(imported.markdown);
  assert.match(bbcode, /Literal \*stars\* and \|\|pipes\|\|/);
  assert.match(bbcode, /\[code\]\[unknown\]literal\[\/unknown\]\[\/code\]/);
  assert.match(bbcode, /\[img\]https:\/\/example.com\/image.png\[\/img\]/);
  assert.match(bbcode, /Nested/);
});
test('import reads Nexus-normalized [line] rules and [/*] item closers', () => {
  const imported = importBBCode('Intro\n[line]\n[list]\n[*]One[/*]\n[*]Two\n[list]\n[*]Nested[/*]\n[/list]\n[/*]\n[/list]\nAfter');
  assert.deepEqual(imported.warnings, []);
  assert.match(imported.markdown, /Intro\n\n---\n\n/);
  assert.match(imported.markdown, /\nAfter$/);
  const bbcode = markdownToBBCode(imported.markdown);
  assert.match(bbcode, /Intro\n\[line\]\[list\]\[\*\]One/);
  assert.match(bbcode, /Nested/);
  assert.match(bbcode, /\nAfter$/);
});
test('a heading inside a quote exports as a framed Nexus title, and headings are otherwise never quoted', () => {
  const body = '## Plain\n\nIntro\n\n> ## Features\n\nText';
  assert.equal(markdownToBBCode(body), '[size=5][b]Plain[/b][/size]\nIntro\n[quote][size=5][b]Features[/b][/size][/quote]\nText');
  assert.equal(documentToBBCode(`---\nnexusQuoteHeadings: all\n---\n${body}`, 'x.md'), markdownToBBCode(body));
});
test('import turns Nexus quoted titles into headings inside quotes that export back unchanged', () => {
  const source = 'Intro\n[quote][size=5][b]Features[/b][/size][/quote]\n[quote][size=4][b]Sub[/b][/size][/quote]\n[list]\n[*]A[/*]\n[/list]\n[quote]Just a quote[/quote]';
  const imported = importBBCode(source);
  assert.deepEqual(imported.warnings, []);
  assert.doesNotMatch(imported.markdown, /^---/);
  assert.match(imported.markdown, /\n> ## Features\n/);
  assert.match(imported.markdown, /\n> ### Sub\n/);
  assert.match(imported.markdown, /> Just a quote/);
  assert.match(documentToBBCode(imported.markdown, 'x.md'), /\[quote\]\[size=5\]\[b\]Features\[\/b\]\[\/size\]\[\/quote\]\n\[quote\]\[size=4\]\[b\]Sub\[\/b\]\[\/size\]\[\/quote\]\[list\]\[\*\]A/);
});
test('import distributes colours over paragraphs without losing them', () => {
  const imported = importBBCode('[color=#abcdef]One\n\nTwo[/color]');
  assert.deepEqual(imported.warnings, []);
  assert.equal(markdownToBBCode(imported.markdown), '[color=#abcdef]One[/color]\n\n[color=#abcdef]Two[/color]');
});

test('inline spoiler endings do not prematurely close a multiline spoiler', () => {
  const source = '||\n\nBefore ||inner||\n\nAfter\n\n||';
  const converted = markdownToBBCode(source);
  assert.match(converted, /After\s*\[\/spoiler\]$/);
  assert.deepEqual(parseMarkdown(serializeMarkdown(parseMarkdown(source))), parseMarkdown(source));
});

// ==> Section 2 - Markdown-First Blocks <==
test('nested callouts preserve type, title and collapse defaults', () => {
  const source = '> [!warning]- Before installing\n> **Back up** first.\n>\n> > [!custom-type]+ More\n> > Nested details\n\nOutside';
  const documentModel = parseMarkdown(source);
  assert.equal(documentModel.content[0].type, 'callout');
  assert.deepEqual({ ...documentModel.content[0].attrs }, { type: 'warning', title: 'Before installing', fold: '-' });
  assert.equal(documentModel.content[0].content[1].attrs.type, 'custom-type');
  assert.deepEqual(parseMarkdown(serializeMarkdown(documentModel)), documentModel);
  const exported = markdownToBBCodeWithWarnings(source);
  assert.equal(exported.warnings.length, 1);
  assert.match(exported.bbcode, /\[quote\]\[spoiler\]\[b\]Before installing/);
  assert.match(exported.bbcode, /Outside$/);
});

test('title-only and plain callouts do not invent content or collapse markers', () => {
  for (const source of ['> [!note]', '> [!tip] Custom title', '> [!abstract]\n> Body']) {
    const documentModel = parseMarkdown(source);
    assert.equal(documentModel.content[0].attrs.fold, null);
    assert.deepEqual(parseMarkdown(serializeMarkdown(documentModel)), documentModel);
  }
});

test('task lists preserve checkbox state, nested bullets and multiple paragraphs', () => {
  const source = '- [x] Done\n- [ ] Pending\n  - [ ] Child\n  - Plain child\n\n  Second paragraph\n\n- [x] Last';
  const documentModel = parseMarkdown(source);
  assert.equal(documentModel.content[0].type, 'taskList');
  assert.deepEqual(parseMarkdown(serializeMarkdown(documentModel)), documentModel);
  const exported = markdownToBBCodeWithWarnings(source);
  assert.match(exported.bbcode, /\[x\] Done/);
  assert.match(exported.bbcode, /\[ \] Pending/);
  assert.match(exported.bbcode, /Second paragraph/);
  assert.equal(exported.warnings.length, 1);
});

test('GFM tables export natively to Nexus BBCode with aligned columns and zero warnings', () => {
  const source = '| Name | Value |\n| :--- | ---: |\n| **One** | `a\\|b` |\n| Two | [Link](https://example.com) |';
  const documentModel = parseMarkdown(source);
  assert.equal(documentModel.content[0].type, 'table');
  assert.equal(documentModel.content[0].content[0].content[1].attrs.align, 'right');
  assert.deepEqual(parseMarkdown(serializeMarkdown(documentModel)), documentModel);
  const exported = markdownToBBCodeWithWarnings(source);
  assert.equal(exported.bbcode, [
    '[table]',
    '[tr][th]Name[/th][th][right]Value[/right][/th][/tr]',
    '[tr][td][b]One[/b][/td][td][right][font=Courier New]a|b[/font][/right][/td][/tr]',
    '[tr][td]Two[/td][td][right][url=https://example.com]Link[/url][/right][/td][/tr]',
    '[/table]',
  ].join('\n'));
  assert.deepEqual(exported.warnings, []);
  assert.deepEqual(exported.blockOffsets, [{ startLine: 0, endLine: 5 }]);
  assert.equal(exported.totalLines, 5);
});

test('unsupported markup inside task items and table cells is never silently dropped', () => {
  // Inline tags are kept as literal raw-HTML text, never dropped or executed.
  assert.equal(serializeMarkdown(parseMarkdown('- [ ] <script>Bad</script>')), '- [ ] <script>Bad</script>');
  assert.match(serializeMarkdown(parseMarkdown('| A |\n| --- |\n| <script>Bad</script> |')), /\| <script>Bad<\/script> \|/);
  // Block HTML inside an item is kept as a raw block; like any non-paragraph child it is written on the next line.
  const itemHtml = serializeMarkdown(parseMarkdown('- [ ] Item\n\n  <script>Bad</script>'));
  assert.equal(itemHtml, '- [ ] Item\n  <script>Bad</script>');
  assert.equal(serializeMarkdown(parseMarkdown(itemHtml)), itemHtml);
  assert.equal(serializeMarkdown(parseMarkdown('[reference]: https://example.com')), '[reference]: https://example.com');
});

test('source blocks retain every byte, CRLF separators and whole enclosing containers', () => {
  const source = '\r\n# Heading\r\n\r\n- Parent\r\n  - Child\r\n- Other\r\n\r\n> [!note]- Title\r\n> Paragraph\r\n>\r\n> > [!tip]\r\n> > Nested\r\n\r\n```md\r\n## Literal\r\n```\r\n';
  const blocks = segmentMarkdown(source);
  assert.equal(blocks.length, 8);
  assert.equal(blocks.map(block => block.raw).join(''), source);
  assert.deepEqual(blocks.map(block => block.type), ['space', 'heading', 'space', 'list', 'space', 'callout', 'space', 'code']);
  for (const block of blocks) assert.equal(source.slice(block.start, block.end), block.raw);
  assert.equal(segmentMarkdown('- [ ] First\n\n  Details\n\n- [x] Second').length, 1);
});


test('each top-level blank line has an exact independent source span', () => {
  for (const source of ['First\n\nSecond', '\n\n# Heading\n\n\nTail\n', '  \r\nText\r\n \r\n\t\r\nEnd', '# One\n## Two\n', '\n\n']) {
    const blocks = segmentMarkdown(source);
    assert.equal(blocks.map(block => block.raw).join(''), source);
    for (const block of blocks) {
      assert.equal(source.slice(block.start, block.end), block.raw);
      if (block.type === 'space') assert.match(block.raw, /^[ \t]*(?:\r?\n)?$/);
      else assert.doesNotMatch(block.raw, /\n[ \t]*\r?\n$/);
    }
  }
  assert.deepEqual(segmentMarkdown('A\n\nB').map(block => block.raw), ['A\n', '\n', 'B']);
  assert.equal(segmentMarkdown('\x60\x60\x60\nA\n\nB\n\x60\x60\x60').length, 1);
});

test('isHttpUrl validates safe external URLs and divider, image alt, code language round-trip', () => {
  assert.equal(isHttpUrl('https://nexusmods.com/mods/1'), true);
  assert.equal(isHttpUrl('http://example.com'), true);
  assert.equal(isHttpUrl('javascript:alert(1)'), false);
  assert.equal(isHttpUrl('https://bad url.com'), false);

  const source = '```lua\nprint("hi")\n```\n\n---\n\n![Banner Alt](https://example.com/banner.png)';
  const roundTripped = serializeMarkdown(parseMarkdown(source));
  assert.match(roundTripped, /^```lua/m);
  assert.match(roundTripped, /^---$/m);
  assert.match(roundTripped, /!\[Banner Alt\]\(https:\/\/example\.com\/banner\.png\)/);
});

test('Nexus BBCode glues list openings, keeps single newlines around [line], and preserves extra blank lines', () => {
  const standard = markdownToBBCodeWithWarnings('# Heading\n\nPara 1\n\nPara 2\n\n## Section\n\n- Item A\n- Item B\n\nAfter list\n\n1. First\n\n- [ ] Task\n\nClosing');
  assert.equal(
    standard.bbcode,
    [
      '[size=6][b]Heading[/b][/size]',
      'Para 1',
      '',
      'Para 2',
      '',
      '[size=5][b]Section[/b][/size][list][*]Item A',
      '[*]Item B',
      '[/list]',
      'After list[list=1][*]First',
      '[/list][list][*][ ] Task',
      '[/list]',
      'Closing',
    ].join('\n'),
  );
  assert.deepEqual(standard.blockOffsets, [
    { startLine: 0, endLine: 1 },
    { startLine: 1, endLine: 2 },
    { startLine: 3, endLine: 4 },
    { startLine: 5, endLine: 6 },
    { startLine: 5, endLine: 8 },
    { startLine: 8, endLine: 9 },
    { startLine: 8, endLine: 10 },
    { startLine: 9, endLine: 11 },
    { startLine: 11, endLine: 12 },
  ]);
  assert.equal(standard.totalLines, 12);

  const spaced = markdownToBBCodeWithWarnings('# Heading\n\n\nPara 1\n\n\n\nPara 2\n\n\n- List Item');
  assert.equal(
    spaced.bbcode,
    '[size=6][b]Heading[/b][/size]\nPara 1\n\n\n\nPara 2\n[list][*]List Item\n[/list]',
  );
  assert.deepEqual(spaced.blockOffsets[0], { startLine: 0, endLine: 1 });
  assert.deepEqual(spaced.blockOffsets[1], { startLine: 1, endLine: 2 });
  assert.deepEqual(spaced.blockOffsets[2], { startLine: 3, endLine: 4 });
  assert.deepEqual(spaced.blockOffsets[3], { startLine: 5, endLine: 6 });
  assert.deepEqual(spaced.blockOffsets.at(-1), { startLine: 6, endLine: 8 });
  assert.equal(spaced.totalLines, 8);

  assert.equal(
    markdownToBBCode('> [!note] Info\n> Line one\n>\n> Line two'),
    '[quote][b]Info[/b]\nLine one\n\nLine two[/quote]',
  );
  assert.equal(
    markdownToBBCode('> [!note] Items\n> - First\n> - Second'),
    '[quote][b]Items[/b][list][*]First\n[*]Second\n[/list][/quote]',
  );
});

test('Nexus BBCode matches glued list findings including nested lists and import round-trip', () => {
  const doorModesSource = [
    '### Door Modes',
    '',
    '- **Everyone** (Default) : Players, Build Camera, Survivors (and Animals if turned on)',
    '- **Players** : Players, Build Camera',
    '- Players & Survivors : same as Everyone, Animals excluded.',
    '- Manual : same as if the mod were off.',
  ].join('\n');
  const expectedDoorModes = [
    '[size=4][b]Door Modes[/b][/size][list][*][b]Everyone[/b] (Default) : Players, Build Camera, Survivors (and Animals if turned on)',
    '[*][b]Players[/b] : Players, Build Camera',
    '[*]Players & Survivors : same as Everyone, Animals excluded.',
    '[*]Manual : same as if the mod were off.',
    '[/list]',
  ].join('\n');
  assert.equal(markdownToBBCode(doorModesSource), expectedDoorModes);

  const nestedBullets = markdownToBBCode('- Parent\n  - Child\n- Second');
  assert.equal(nestedBullets, '[list][*]Parent[list][*]Child\n[/list]\n[*]Second\n[/list]');

  const nestedOrdered = markdownToBBCode('1. Parent\n   1. Child\n2. Second');
  assert.equal(nestedOrdered, '[list=1][*]Parent[list=1][*]Child\n[/list]\n[*]Second\n[/list]');

  const imported = importBBCode(expectedDoorModes);
  assert.match(imported.markdown, /\*\*Door Modes\*\*/);
  assert.match(imported.markdown, /- \*\*Everyone\*\* \(Default\)/);
  assert.match(imported.markdown, /- Manual : same as if the mod were off\./);
});

test('Nexus BBCode keeps single newlines around [line] across top-level, lists, containers and extra blank lines', () => {
  const controlsSource = 'There is no on-screen prompt for any of this, so here is everything you can do.\n\n---\n\n## Controls';
  const controlsExpected = 'There is no on-screen prompt for any of this, so here is everything you can do.\n[line]\n[size=5][b]Controls[/b][/size]';
  const controlsResult = markdownToBBCodeWithWarnings(controlsSource);
  assert.equal(controlsResult.bbcode, controlsExpected);
  assert.deepEqual(controlsResult.blockOffsets, [
    { startLine: 0, endLine: 1 },
    { startLine: 1, endLine: 2 },
    { startLine: 2, endLine: 3 },
  ]);
  assert.equal(controlsResult.totalLines, 3);

  assert.equal(markdownToBBCode('Para\n\n---\n\n- Item'), 'Para\n[line][list][*]Item\n[/list]');
  assert.equal(markdownToBBCode('- Item\n\n---\n\nPara'), '[list][*]Item\n[/list]\n[line]\nPara');
  assert.equal(markdownToBBCode('> Before\n>\n> ---\n>\n> After'), '[quote]Before\n[line]\nAfter[/quote]');
  assert.equal(markdownToBBCode('> [!note] Info\n> Before\n>\n> ---\n>\n> After'), '[quote][b]Info[/b]\nBefore\n[line]\nAfter[/quote]');

  const spacedHr = markdownToBBCodeWithWarnings('Para\n\n\n---\n\n\n## Controls');
  assert.equal(spacedHr.bbcode, 'Para\n\n[line]\n\n[size=5][b]Controls[/b][/size]');
  assert.deepEqual(spacedHr.blockOffsets, [
    { startLine: 0, endLine: 1 },
    { startLine: 2, endLine: 3 },
    { startLine: 4, endLine: 5 },
  ]);
  assert.equal(spacedHr.totalLines, 5);

  const imported = importBBCode(controlsExpected);
  assert.deepEqual(imported.warnings, ['Unsupported [size] formatting was removed; its text was retained.']);
  assert.match(imported.markdown, /^There is no on-screen prompt/m);
  assert.match(imported.markdown, /^---$/m);
  assert.match(imported.markdown, /\*\*Controls\*\*/);
});

test('Nexus BBCode keeps single newlines around [quote], callouts and [code] blocks across top-level and list internals', () => {
  const listPatternSource = [
    'Paragraph',
    '',
    '1. S02W — Ordered list with nested bullet',
    '   - Nested bullet inside ordered item',
    '   - Second nested bullet inside ordered item',
    '2. S02X — Second top-level ordered item',
    '',
    '- S02Y — Multi-paragraph loose list item (paragraph 1)',
    '',
    '  S02Y — Second paragraph inside the same bullet item.',
    '  > S02Z — Nested Blockquote inside bullet list item.',
    '  ```',
    '  S02AA — Nested Code block inside bullet list item',
    '  ```',
    '- S02AB — Inline marks in list item: **bold**, *italic*, `inline code`, ||inline spoiler||, <span style="color: #e6a050">warm amber</span>, [Nexus Mods](https://www.nexusmods.com/)',
  ].join('\n');
  const listPatternExpected = [
    'Paragraph[list=1][*]S02W — Ordered list with nested bullet[list][*]Nested bullet inside ordered item',
    '[*]Second nested bullet inside ordered item',
    '[/list]',
    '[*]S02X — Second top-level ordered item',
    '[/list][list][*]S02Y — Multi-paragraph loose list item (paragraph 1)',
    '',
    'S02Y — Second paragraph inside the same bullet item.',
    '[quote]S02Z — Nested Blockquote inside bullet list item.[/quote]',
    '[code]S02AA — Nested Code block inside bullet list item[/code]',
    '[*]S02AB — Inline marks in list item: [b]bold[/b], [i]italic[/i], [font=Courier New]inline code[/font], [spoiler]inline spoiler[/spoiler], [color=#e6a050]warm amber[/color], [url=https://www.nexusmods.com/]Nexus Mods[/url]',
    '[/list]',
  ].join('\n');
  assert.equal(markdownToBBCode(listPatternSource), listPatternExpected);

  const topLevel = markdownToBBCodeWithWarnings('Para\n\n> Quote\n\n```\ncode\n```\n\n> [!note] Tip\n> Body\n\nAfter');
  assert.equal(
    topLevel.bbcode,
    'Para\n[quote]Quote[/quote]\n[code]code[/code]\n[quote][b]Tip[/b]\nBody[/quote]\nAfter',
  );
  assert.deepEqual(topLevel.blockOffsets, [
    { startLine: 0, endLine: 1 },
    { startLine: 1, endLine: 2 },
    { startLine: 2, endLine: 3 },
    { startLine: 3, endLine: 5 },
    { startLine: 5, endLine: 6 },
  ]);
  assert.equal(topLevel.totalLines, 6);

  assert.equal(markdownToBBCode('> [!note] Code\n> ```\n> x\n> ```'), '[quote][b]Code[/b]\n[code]x[/code][/quote]');
  assert.equal(markdownToBBCode('> [!note] Quoted\n> > Inner'), '[quote][b]Quoted[/b]\n[quote]Inner[/quote][/quote]');
  assert.equal(markdownToBBCode('> Quote\n\n- Item'), '[quote]Quote[/quote][list][*]Item\n[/list]');
  assert.equal(markdownToBBCode('```\nx\n```\n\n- Item'), '[code]x[/code][list][*]Item\n[/list]');

  assert.equal(markdownToBBCode('Para\n\n\n> Quote\n\n\nAfter'), 'Para\n\n[quote]Quote[/quote]\n\nAfter');
  assert.equal(markdownToBBCode('Para\n\n\n```\ncode\n```\n\n\nAfter'), 'Para\n\n[code]code[/code]\n\nAfter');

  const imported = importBBCode('Para\n[quote]Quoted[/quote]\n[code]snippet[/code]\nAfter');
  assert.deepEqual(imported.warnings, []);
  assert.match(imported.markdown, /^Para\n\n> Quoted\n\n```\nsnippet\n```\n\nAfter$/);
});

test('Nexus BBCode separates every heading from the next block with a single newline while preserving extra blanks', () => {
  const source = [
    '# S01A — Consecutive H1 before H2',
    '',
    '## S01B — Consecutive H2 before H3',
    '',
    '### S01C — Consecutive H3 before H4',
    '',
    '#### S01D — Consecutive H4 before H5',
    '',
    '##### S01E — Consecutive H5 before H6',
    '',
    '###### S01F — Consecutive H6 before Paragraph',
    '',
    'S01G — First standalone Paragraph before second Paragraph.',
  ].join('\n');
  const result = markdownToBBCodeWithWarnings(source);
  assert.equal(
    result.bbcode,
    [
      '[size=6][b]S01A — Consecutive H1 before H2[/b][/size]',
      '[size=5][b]S01B — Consecutive H2 before H3[/b][/size]',
      '[size=4][b]S01C — Consecutive H3 before H4[/b][/size]',
      '[size=3][b]S01D — Consecutive H4 before H5[/b][/size]',
      '[size=2][b]S01E — Consecutive H5 before H6[/b][/size]',
      '[size=1][b]S01F — Consecutive H6 before Paragraph[/b][/size]',
      'S01G — First standalone Paragraph before second Paragraph.',
    ].join('\n'),
  );
  assert.deepEqual(result.blockOffsets, [
    { startLine: 0, endLine: 1 },
    { startLine: 1, endLine: 2 },
    { startLine: 2, endLine: 3 },
    { startLine: 3, endLine: 4 },
    { startLine: 4, endLine: 5 },
    { startLine: 5, endLine: 6 },
    { startLine: 6, endLine: 7 },
  ]);
  assert.equal(result.totalLines, 7);

  assert.equal(
    markdownToBBCode('# A\n\n\n## B\n\nPara'),
    '[size=6][b]A[/b][/size]\n[size=5][b]B[/b][/size]\nPara',
  );
  assert.equal(
    markdownToBBCode('> # H1\n>\n> ## H2\n>\n> Body'),
    '[quote][size=6][b]H1[/b][/size]\n[size=5][b]H2[/b][/size]\nBody[/quote]',
  );
  assert.equal(
    markdownToBBCode('> [!note] Info\n> # Sub'),
    '[quote][b]Info[/b]\n[size=6][b]Sub[/b][/size][/quote]',
  );
});

// ==> Section 3 - Steam BBCode Conversion And Import <==
test('Steam BBCode maps headings, inline styles, code glue, embeds, flattened lists, quotes, tables and hr', () => {
  const headings = markdownToBBCodeWithWarnings('# One\n\n## Two\n\n### Three\n\n#### Four', 'steam');
  assert.equal(headings.bbcode, '[h1]One[/h1]\n[h2]Two[/h2]\n[h3]Three[/h3]\n[h3]Four[/h3]');
  assert.ok(headings.warnings.includes('Headings below level 3 were written as [h3].'));

  const inline = markdownToBBCode('**bold** *italic* ~~gone~~ ||hidden **name**|| [Steam](https://store.steampowered.com/app/323190/)', 'steam');
  assert.equal(inline, '[b]bold[/b] [i]italic[/i] [strike]gone[/strike] [spoiler]hidden [b]name[/b][/spoiler] [url=https://store.steampowered.com/app/323190/]Steam[/url]');

  const codeResult = markdownToBBCodeWithWarnings('Use `hp` here.\n\n```\n||not a spoiler||\n```\n\nNext line.', 'steam');
  assert.equal(codeResult.bbcode, 'Use hp here.\n[code]||not a spoiler||[/code]\nNext line.');
  assert.deepEqual(codeResult.warnings, [INLINE_CODE_WARNING]);
  assert.deepEqual(codeResult.blockOffsets, [
    { startLine: 0, endLine: 1 },
    { startLine: 1, endLine: 2 },
    { startLine: 2, endLine: 3 },
  ]);
  assert.equal(codeResult.totalLines, 3);

  const inlineOnly = markdownToBBCodeWithWarnings('`path`\n\nNext', 'steam');
  assert.equal(inlineOnly.bbcode, 'path\n\nNext');
  assert.deepEqual(inlineOnly.warnings, [INLINE_CODE_WARNING]);

  assert.equal(markdownToBBCode('https://www.youtube.com/watch?v=tax4e4hBBZc', 'steam'), 'https://www.youtube.com/watch?v=tax4e4hBBZc');
  assert.equal(markdownToBBCode('https://store.steampowered.com/app/323190/', 'steam'), 'https://store.steampowered.com/app/323190/');
  assert.equal(markdownToBBCode('https://steamcommunity.com/sharedfiles/filedetails/?id=157328145', 'steam'), 'https://steamcommunity.com/sharedfiles/filedetails/?id=157328145');
  assert.equal(markdownToBBCode('![Trailer](https://youtu.be/tax4e4hBBZc)', 'steam'), 'https://youtu.be/tax4e4hBBZc');
  assert.equal(markdownToBBCode('![Map](https://example.com/map.png)', 'steam'), '[url=https://example.com/map.png]Map[/url]');

  const structure = markdownToBBCode('# Title\n\nIntro\n\n- One\n  - Nested\n    - Deeper\n\nAfter', 'steam');
  assert.equal(structure, '[h1]Title[/h1]\nIntro\n[list][*]One[*]› Nested[*]› › Deeper[/list]\nAfter');

  const ordered = markdownToBBCode('Before\n\n1. First\n   1. Inner\n\nAfter', 'steam');
  assert.equal(ordered, 'Before\n[olist][*]First[*]› Inner[/olist]\nAfter');

  const blocks = markdownToBBCodeWithWarnings('> Quoted line\n\n| Name | Age |\n| --- | --- |\n| John | 65 |\n\n---', 'steam');
  assert.equal(blocks.bbcode, '[quote]Quoted line[/quote]\n[table][tr][th]Name[/th][th]Age[/th][/tr][tr][td]John[/td][td]65[/td][/tr][/table]\n[hr][/hr]');
  assert.deepEqual(blocks.warnings, []);
});

test('Steam BBCode handles escaping, warnings, callouts, tasks, spoilers and intentional blank lines', () => {
  const escaped = markdownToBBCodeWithWarnings('Use [b]literally[/b], note [^1], and damage $2x+1$.', 'steam');
  assert.equal(escaped.bbcode, 'Use [noparse][[/noparse]b]literally[noparse][[/noparse]/b], note [noparse][[/noparse]^1], and damage $2x+1$.');
  assert.ok(escaped.warnings.includes('Footnotes have no Steam tag; the marker was kept as text.'));
  assert.ok(escaped.warnings.includes('Math has no Steam tag; the expression was kept as text.'));

  const extended = markdownToBBCodeWithWarnings(
    '<div style="text-align: center">\n\n<span style="color: #e6a050">Colored</span>\n\n</div>\n\n- [x] Done\n\n> [!warning]- Caution\n> Backup first\n\n||\n\nSpoiler A\n\nSpoiler B\n\n||',
    'steam',
  );
  assert.equal(
    extended.bbcode,
    'Colored\n[list][*][x] Done[/list]\n[quote][spoiler][b]Caution[/b]\nBackup first[/spoiler][/quote]\n[spoiler]Spoiler A\n\nSpoiler B[/spoiler]',
  );
  assert.ok(extended.warnings.includes('Centered alignment has no Steam BBCode tag; alignment was removed.'));
  assert.ok(extended.warnings.includes('Text color has no Steam BBCode tag; color formatting was removed.'));
  assert.ok(extended.warnings.includes('Task checkboxes are exported as text, not interactive controls.'));
  assert.ok(extended.warnings.includes('Callouts are exported as titled quotes; collapsible callouts use spoilers.'));

  const extra = markdownToBBCodeWithWarnings('# Title\n\n\nIntro\n\n\n- Item', 'steam');
  assert.equal(extra.bbcode, '[h1]Title[/h1]\n\nIntro\n\n[list][*]Item[/list]');
  assert.equal(extra.totalLines, 5);
});

test('Steam BBCode uses uniform single newlines around non-paragraph blocks, unwraps alignment edges, and exports inline code as plain text', () => {
  const mixed = [
    'Para A',
    '',
    'Para B',
    '',
    '# H1',
    '',
    '> Quote',
    '',
    '- Bullet',
    '',
    '1. Ordered',
    '',
    '- [ ] Task',
    '',
    '| K | V |',
    '| - | - |',
    '| a | b |',
    '',
    '---',
    '',
    '```',
    'code',
    '```',
    '',
    '<details>',
    '<summary>Toggle</summary>',
    '',
    'Inside',
    '',
    '</details>',
    '',
    '||',
    '',
    'Spoiler',
    '',
    '||',
    '',
    '> [!note] Note',
    '> Body',
    '',
    'Para C',
  ].join('\n');
  assert.equal(
    markdownToBBCode(mixed, 'steam'),
    [
      'Para A',
      '',
      'Para B',
      '[h1]H1[/h1]',
      '[quote]Quote[/quote]',
      '[list][*]Bullet[/list]',
      '[olist][*]Ordered[/olist]',
      '[list][*][ ] Task[/list]',
      '[table][tr][th]K[/th][th]V[/th][/tr][tr][td]a[/td][td]b[/td][/tr][/table]',
      '[hr][/hr]',
      '[code]code[/code]',
      '[spoiler][b]Toggle[/b]\nInside[/spoiler]',
      '[spoiler]Spoiler[/spoiler]',
      '[quote][b]Note[/b]\nBody[/quote]',
      'Para C',
    ].join('\n'),
  );

  // Stripped center/right wrappers inspect their unwrapped inner edge block.
  const wrappedParas = 'Before\n\n<div style="text-align: center">\n\nCentered\n\n</div>\n\nAfter';
  assert.equal(markdownToBBCode(wrappedParas, 'steam'), 'Before\n\nCentered\n\nAfter');
  const wrappedHeadingThenPara = 'Before\n\n<div style="text-align: right">\n\n## Title\n\nBody\n\n</div>\n\nAfter';
  assert.equal(markdownToBBCode(wrappedHeadingThenPara, 'steam'), 'Before\n[h2]Title[/h2]\nBody\n\nAfter');
  const wrappedQuote = 'Before\n\n<div style="text-align: center">\n\n> Quoted\n\n</div>\n\nAfter';
  assert.equal(markdownToBBCode(wrappedQuote, 'steam'), 'Before\n[quote]Quoted[/quote]\nAfter');

  // Inline code exports as plain text, escapes [, keeps sibling marks, and avoids false math/footnote warnings.
  const inlineCode = markdownToBBCodeWithWarnings('Keep **`[x]`** and `$PATH` and `[^1]` spaced.', 'steam');
  assert.equal(inlineCode.bbcode, 'Keep [b][noparse][[/noparse]x][/b] and $PATH and [noparse][[/noparse]^1] spaced.');
  assert.deepEqual(inlineCode.warnings, [INLINE_CODE_WARNING]);

  // Fenced code inside a list item is followed by a newline rather than glued with zero newlines.
  const listWithCode = '- Item\n\n  ```\n  x\n  ```\n\n  After code';
  assert.equal(markdownToBBCode(listWithCode, 'steam'), '[list][*]Item\n[code]x[/code]\nAfter code[/list]');
});

test('importBBCode parses Steam [table ...] flags safely while keeping bracketed prose literal', () => {
  const withFlags = importBBCode('[table noborder=1 equalcells=1][tr][th]A[/th][th]B[/th][/tr][tr][td]1[/td][td]2[/td][/tr][/table]');
  assert.match(withFlags.markdown, /\| A\s*\| B\s*\|\n\| -+\s*\| -+\s*\|\n\| 1\s*\| 2\s*\|/);
  assert.deepEqual(withFlags.warnings, ['Steam table style flags (noborder, equalcells, etc.) are not representable in Markdown and were removed.']);

  const prose = importBBCode('Well [i think so] and [b hello] and [/b extra] and [table not-a-flag] stay literal.');
  assert.deepEqual(prose.warnings, []);
  assert.equal(prose.markdown, 'Well \\[i think so\\] and \\[b hello\\] and \\[/b extra\\] and \\[table not-a-flag\\] stay literal.');
});

test('importBBCode imports Steam BBCode headings, strike, tables, olist, hr, noparse and glued inline code', () => {
  const steamSource = [
    '[h1]Title[/h1]',
    '',
    'A [b]bold[/b] [strike]struck[/strike] [noparse][[/noparse]b]literal.',
    '',
    '[list][*]One[*]› Nested[*]› › Deeper[/list]',
    '',
    '[olist][*]First[*]› Inner[*]Second[/olist]',
    '',
    '[list][*][b]Custom[/b] — place a file in [code]Documents/ClearTypeTerraria/[/code]If several files are present.[/list]',
    '',
    '[table][tr][th]Name[/th][th]Age[/th][/tr][tr][td]John[/td][td]65[/td][/tr][/table]',
    '',
    '[hr][/hr]',
  ].join('\n');
  const imported = importBBCode(steamSource);
  assert.deepEqual(imported.warnings, []);
  assert.doesNotMatch(imported.markdown, /&nbsp;/);
  assert.match(imported.markdown, /^# Title/m);
  assert.match(imported.markdown, /\*\*bold\*\* ~~struck~~/);
  assert.match(imported.markdown, /\\\[b\\\]literal\./);
  assert.match(imported.markdown, /- One\n {2}- Nested\n {4}- Deeper/);
  assert.match(imported.markdown, /1\. First\n {3}1\. Inner\n2\. Second/);
  assert.match(imported.markdown, /`Documents\/ClearTypeTerraria\/` If several files are present\./);
  assert.match(imported.markdown, /\| Name \| Age \|\n\| ---- \| --- \|\n\| John \| 65 {2}\|/);
  assert.match(imported.markdown, /^---$/m);
  assert.match(markdownToBBCode(imported.markdown, 'steam'), /\[noparse\]\[\[\/noparse\]b\]literal\./);
});

test('parsePastedMarkdown recognizes explicit Markdown while keeping plain text, URLs, rich HTML, and unsafe HTML literal', () => {
  const richSources = [
    '# Heading\r\n\r\n**Bold** and *italic*',
    '- Bullet one\n- Bullet two',
    '- [x] Done\n- [ ] Pending',
    '> [!warning] Watch\n> Details',
    '| A | B |\n| --- | --- |\n| 1 | 2 |',
    '```js\nconst x = 1;\n```',
    '---\n\nParagraph',
    '~~struck~~ and `code` and ||spoiler||',
    '[Nexus](https://nexusmods.com) and ![Pic](https://example.com/a.png)',
    '<span style="color: #e6a050">Amber</span>',
    '<div style="text-align: center">\n\nCentered\n\n</div>',
    'Literal \\*stars\\* and \\|\\|pipes\\|\\|',
  ];
  for (const sample of richSources) {
    assert.ok(parsePastedMarkdown(sample), `Expected Markdown detection for: ${sample}`);
  }

  // VS Code / syntax-highlighted wrapper HTML still parses text/plain Markdown cleanly.
  assert.ok(parsePastedMarkdown('# Title\n\n**Bold**', '<div style="color:#d4d4d4"><span style="color:#569cd6"># Title</span></div>'));

  const literalCases = [
    ['Plain text only', ''],
    ['Line 1\nLine 2', ''],
    ['2 * 3 * 4', ''],
    ['foo_bar_baz', ''],
    ['C:\\Users\\Fuzen\\notes.md', ''],
    ['https://example.com', ''],
    ['Check https://example.com out', ''],
    ['user@example.com', ''],
    ['# Title', '<h1>Title</h1>'],
    ['**Bold**', '<strong>Bold</strong>'],
    ['# Copy', '<div data-pm-slice="1 1 []"><h1>Copy</h1></div>'],
    ['<script>alert(1)</script>', ''],
    ['   \r\n  ', ''],
  ];
  for (const [text, html] of literalCases) {
    assert.equal(parsePastedMarkdown(text, html), null, `Expected literal fallback for: ${text} / ${html}`);
  }
});

test('variable-length fenced code blocks preserve inner backtick runs across parsing, pasting, containers, and BBCode round-trips', () => {
  const b3 = '\x60'.repeat(3);
  const b4 = '\x60'.repeat(4);
  const b5 = '\x60'.repeat(5);

  const fourTick = `${b4}\nCode\n${b3}Code inside code${b3}\nMore Code\n${b4}`;
  const segments = segmentMarkdown(fourTick);
  assert.equal(segments.length, 1);
  assert.equal(segments[0].type, 'code');
  assert.equal(segments[0].raw, fourTick);

  const parsedFour = parseMarkdown(fourTick);
  assert.equal(parsedFour.content[0].type, 'codeBlock');
  assert.equal(parsedFour.content[0].content[0].text, `Code\n${b3}Code inside code${b3}\nMore Code`);
  const serFour = serializeMarkdown(parsedFour);
  assert.equal(serFour, fourTick);
  assert.deepEqual(parseMarkdown(serFour), parsedFour);
  assert.ok(parsePastedMarkdown(fourTick));

  const fiveTickNested = `${b5}markdown\nOuter\n${b4}\n${b3}js\nconst x = 1;\n${b3}\n${b4}\n${b5}`;
  const parsedFive = parseMarkdown(fiveTickNested);
  const serFive = serializeMarkdown(parsedFive);
  assert.ok(serFive.startsWith(`${b5}markdown\n`));
  assert.ok(serFive.endsWith(`\n${b5}`));
  assert.deepEqual(parseMarkdown(serFive), parsedFive);

  const tildeAndIndented = [
    `~~~~markdown`,
    `Code`,
    `${b3}Code inside code${b3}`,
    `~~~~`,
    ``,
    `  ${b4}js`,
    `  ${b3}nested`,
    `  ${b3}`,
    `  ${b4}`,
  ].join('\n');
  const parsedMulti = parseMarkdown(tildeAndIndented);
  assert.equal(parsedMulti.content.length, 2);
  assert.deepEqual(parseMarkdown(serializeMarkdown(parsedMulti)), parsedMulti);

  const containerDoc = [
    `||`,
    ``,
    b4,
    `${b3}Code inside code${b3}`,
    `||`,
    `</div>`,
    `${b3}`,
    `mid ${b4} inline`,
    b4,
    ``,
    `||`,
    ``,
    `<div style="text-align: center">`,
    ``,
    b4,
    `# Not heading`,
    `</div>`,
    `${b3}`,
    b4,
    ``,
    `</div>`,
  ].join('\n');
  const parsedContainers = parseMarkdown(containerDoc);
  assert.equal(parsedContainers.content[0].type, 'spoilerBlock');
  assert.equal(parsedContainers.content[1].type, 'centerBlock');
  assert.deepEqual(parseMarkdown(serializeMarkdown(parsedContainers)), parsedContainers);

  const nexusOut = markdownToBBCode(fourTick, 'nexus');
  assert.equal(nexusOut, `[code]Code\n${b3}Code inside code${b3}\nMore Code[/code]`);
  const steamOut = markdownToBBCode(fourTick, 'steam');
  assert.equal(steamOut, `[code]Code\n${b3}Code inside code${b3}\nMore Code[/code]`);
  const imported = importBBCode(nexusOut);
  assert.equal(imported.markdown, fourTick);
});

test('wiki backlinks round-trip verbatim in Markdown and warn with plain display text on BBCode export', () => {
  const samples = [
    'See [[Page]] now.',
    'See [[Page|Custom Alias]] now.',
    '**[[Bold_Page|Bold_Alias]]** and *[[Folder/Sub_Page#Heading]]*',
    'Literal `[[Code_Not_Link]]` beside [[Real_Link]]',
    '- [[List_Page]]\n- [[Second_Page|Alias]]',
    '- [ ] [[Task_Page|Do Task]]\n- [x] [[Done_Page]]',
  ];
  for (const sample of samples) {
    const parsed = parseMarkdown(sample);
    assert.equal(serializeMarkdown(parsed), sample, sample);
  }
  assert.ok(parsePastedMarkdown('See [[Page|Alias]]'));

  for (const target of ['nexus', 'steam']) {
    const plain = markdownToBBCodeWithWarnings('See **[[Folder/Page|Alias Text]]** and [[Direct_Page]].', target);
    assert.equal(plain.bbcode, 'See [b]Alias Text[/b] and Direct_Page.');
    assert.ok(plain.warnings.includes(WIKI_LINK_WARNING));
    const report = bbcodeProblems('See [[Page|Alias]]\n', null, target);
    assert.equal(report.problems[0]?.code, target === 'steam' ? 'BB-STEAM-WIKILINK' : 'BB-NEXUS-WIKILINK');
    assert.equal(report.problems[0]?.line, 1);
  }
});

test('stripMarkdownFormatting removes block and inline syntax while preserving plain strings and paths', () => {
  assert.equal(stripMarkdownFormatting('## Heading Title'), 'Heading Title');
  assert.equal(stripMarkdownFormatting('- [x] **Urgent** ~~old~~ `code` ||hidden|| [[Page|Alias]] [Link](https://example.com)'), 'Urgent old code hidden Alias Link');
  assert.equal(stripMarkdownFormatting('> [!warning] Watch Out\n> Line one'), 'Watch Out\nLine one');
  assert.equal(stripMarkdownFormatting('> [!note] **Callout Title**'), 'Callout Title');
  assert.equal(stripMarkdownFormatting('C:\\Users\\Fuzen\\Mod\\_notes.txt'), 'C:\\Users\\Fuzen\\Mod\\_notes.txt');
  assert.equal(stripMarkdownFormatting('https://example.com/guide'), 'https://example.com/guide');
});

test('toggleBlock (<details><summary>) round-trips nested toggles, fenced code and Nexus/Steam BBCode', () => {
  const source = [
    '<details>',
    '<summary>Outer Title</summary>',
    '',
    'First line',
    '',
    '<details open>',
    '<summary>Inner Toggle</summary>',
    '',
    '```html',
    '</details>',
    '```',
    '',
    '</details>',
    '',
    '</details>',
  ].join('\n');
  const doc = parseMarkdown(source);
  assert.equal(doc.content[0].type, 'toggleBlock');
  assert.equal(doc.content[0].content[0].type, 'toggleSummary');
  assert.equal(doc.content[0].content[2].type, 'toggleBlock');
  assert.equal(doc.content[0].content[2].attrs.open, true);
  assert.equal(serializeMarkdown(doc), source);
  assert.deepEqual(segmentMarkdown(source).map(b => b.type), ['toggleBlock']);

  assert.equal(
    markdownToBBCode('<details>\n<summary>Spoiler Title</summary>\n\nHidden details\n\n</details>', 'nexus'),
    '[spoiler][b]Spoiler Title[/b]\nHidden details[/spoiler]',
  );
  assert.equal(
    markdownToBBCode('<details>\n<summary></summary>\n\nOnly body\n\n</details>', 'steam'),
    '[spoiler]Only body[/spoiler]',
  );
  // An unclosed toggle is not a toggle: its HTML stays raw and the text after it stays a paragraph.
  assert.deepEqual(parseMarkdown('<details>\n<summary>Unclosed</summary>\n\nText').content.map(node => node.type), ['htmlBlock', 'paragraph']);
});

test('tight heading spacing preserves single newline in Markdown and Nexus BBCode', () => {
  const mixed = '# Tight\nFollow up paragraph\n\n# Spaced\n\nSeparated paragraph';
  const doc = parseMarkdown(mixed);
  assert.equal(doc.content[0].type, 'heading');
  assert.equal(doc.content[0].attrs.tightAfter, true);
  assert.equal(doc.content[2].type, 'heading');
  assert.equal(doc.content[2].attrs.tightAfter, false);
  assert.equal(serializeMarkdown(doc), mixed);
  assert.equal(
    markdownToBBCode(mixed, 'nexus'),
    '[size=6][b]Tight[/b][/size]\nFollow up paragraph\n\n[size=6][b]Spaced[/b][/size]\nSeparated paragraph',
  );
});

test('isImageUrl identifies direct HTTP(S) image links and Image sets no-referrer', () => {
  assert.equal(isImageUrl('https://cdn.example.com/pic.png'), true);
  assert.equal(isImageUrl('https://cdn.example.com/photo.WEBP?size=large'), true);
  assert.equal(isImageUrl('https://pbs.twimg.com/media/abc?format=jpg'), true);
  assert.equal(isImageUrl('https://example.com/mod-page'), false);
  assert.equal(isImageUrl('C:\\Images\\local.png'), false);

  const imageExt = editorExtensions.find(ext => ext.name === 'image');
  assert.equal(imageExt.options.HTMLAttributes.referrerpolicy, 'no-referrer');
});

test('heading followed by task list preserves blank line while tight heading preserves single newline', () => {
  const spaced = '## H\n\n- [ ] Task\n';
  const spacedDoc = parseMarkdown(spaced);
  assert.equal(spacedDoc.content[0].type, 'heading');
  assert.equal(spacedDoc.content[0].attrs.tightAfter, false);
  assert.equal(serializeMarkdown(spacedDoc), '## H\n\n- [ ] Task');

  const tight = '## H\n- [ ] Task\n';
  const tightDoc = parseMarkdown(tight);
  assert.equal(tightDoc.content[0].attrs.tightAfter, true);
  assert.equal(serializeMarkdown(tightDoc), '## H\n- [ ] Task');
});

test('heading toggle combines <details><summary><hN>...</hN></summary> across Markdown, Nexus, and Steam', () => {
  const source = '<details>\n<summary><h2>Section Title</h2></summary>\n\nBody paragraph\n\n</details>';
  const doc = parseMarkdown(source);
  assert.equal(doc.content[0].type, 'toggleBlock');
  assert.equal(doc.content[0].content[0].attrs.headingLevel, 2);
  assert.equal(serializeMarkdown(doc), source);
  assert.equal(markdownToBBCode(source, 'nexus'), '[spoiler][size=5][b]Section Title[/b][/size]\nBody paragraph[/spoiler]');
  assert.equal(markdownToBBCode(source, 'steam'), '[spoiler][h2]Section Title[/h2]\nBody paragraph[/spoiler]');
});

test('underline (<u>text</u>) round-trips, exports to Nexus/Steam [u], and keeps unclosed <u> literal', () => {
  const md = 'Plain <u>underlined</u> text.';
  const doc = parseMarkdown(md);
  const uText = doc.content[0].content.find(n => n.text === 'underlined');
  assert.deepEqual(uText.marks.map(m => m.type), ['underline']);
  assert.equal(serializeMarkdown(doc), md);
  assert.equal(stripMarkdownFormatting(md), 'Plain underlined text.');
  assert.equal(markdownToBBCode(md, 'nexus'), 'Plain [u]underlined[/u] text.');
  assert.equal(markdownToBBCode(md, 'steam'), 'Plain [u]underlined[/u] text.');

  const unclosed = 'Start <u> literal';
  const rawDoc = parseMarkdown(unclosed);
  const rawNode = rawDoc.content[0].content.find(n => n.text === '<u>');
  assert.deepEqual(rawNode.marks.map(m => m.type), ['rawInlineHtml']);
  assert.equal(serializeMarkdown(rawDoc), unclosed);
});

test('tight headings preserve single-newline spacing in centered blocks, blockquotes, before tables, and BBCode exports', () => {
  const centeredToPara = '<div style="text-align: center">\n\n## Header 2\n\n</div>\nFirst paragraph.\n\nSecond paragraph.';
  assert.equal(serializeMarkdown(parseMarkdown(centeredToPara)), centeredToPara);
  assert.equal(
    markdownToBBCode(centeredToPara, 'nexus'),
    '[center][size=5][b]Header 2[/b][/size][/center]\nFirst paragraph.\n\nSecond paragraph.',
  );
  assert.equal(
    markdownToBBCode(centeredToPara, 'steam'),
    '[h2]Header 2[/h2]\nFirst paragraph.\n\nSecond paragraph.',
  );

  const centeredToCentered = '<div style="text-align: center">\n\n## Header 3\n\n</div>\n<div style="text-align: center">\n\nCentered tight.\n\n</div>\n\nNormal.';
  assert.equal(serializeMarkdown(parseMarkdown(centeredToCentered)), centeredToCentered);

  const sharedCenter = '<div style="text-align: center">\n\n## Header\nTight\n\n</div>';
  assert.equal(serializeMarkdown(parseMarkdown(sharedCenter)), sharedCenter);

  const spacedCentered = '<div style="text-align: center">\n\n## Header 2\n\n</div>\n\nSpaced.';
  assert.equal(serializeMarkdown(parseMarkdown(spacedCentered)), spacedCentered);
  assert.equal(markdownToBBCode(spacedCentered, 'nexus'), '[center][size=5][b]Header 2[/b][/size][/center]\nSpaced.');

  const quoteTight = '> # Quote Heading\n> Tight line';
  assert.equal(serializeMarkdown(parseMarkdown(quoteTight)), quoteTight);
  const quoteSpaced = '> # Quote Heading\n>\n> Spaced line';
  assert.equal(serializeMarkdown(parseMarkdown(quoteSpaced)), quoteSpaced);

  const tableTight = '# Table Heading\n| A   | B   |\n| --- | --- |\n| 1   | 2   |';
  assert.equal(serializeMarkdown(parseMarkdown(tableTight)), tableTight);
});

test('tables keep single blank lines around them in every position (MDBB-050)', () => {
  const table = '| A   | B   |\n| --- | --- |\n| 1   | 2   |';
  const positions = {
    alone: table,
    start: `${table}\n\nAfter`,
    middle: `Before\n\n${table}\n\nAfter`,
    end: `Before\n\n${table}`,
    adjacent: `${table}\n\n${table}`,
    headings: `## One\n\n${table}\n\n## Two`,
    divider: `${table}\n\n---\n\nAfter`,
    htmlComment: `<!-- note -->\n\n${table}\n\nAfter`,
    quote: `Before\n\n${table}\n\nAfter`.replace(/^/gm, '> ').replace(/^> $/gm, '>'),
  };
  for (const [position, source] of Object.entries(positions)) {
    const once = serializeMarkdown(parseMarkdown(source));
    assert.equal(once, source, position);
    assert.equal(serializeMarkdown(parseMarkdown(once)), source, `${position}, second pass`);
  }
  // Gaps doubled by earlier versions shrink back to one blank line.
  assert.equal(serializeMarkdown(parseMarkdown(`Before\n\n\n${table}\n\n\nAfter`)), positions.middle);
});

test('Link and WikiLink marks emit data-local-link attributes for local files/folders and omit them for external URLs', () => {
  const schema = getSchema(editorExtensions);
  const linkSpec = schema.marks.link.spec;
  const wikiSpec = schema.marks.wikiLink.spec;

  const fileLinkDom = linkSpec.toDOM(schema.marks.link.create({ href: 'Sub/Guide.md' }), true);
  assert.equal(fileLinkDom[1]['data-local-link'], 'file');

  const folderLinkDom = linkSpec.toDOM(schema.marks.link.create({ href: 'Sub/' }), true);
  assert.equal(folderLinkDom[1]['data-local-link'], 'folder');

  const extLinkDom = linkSpec.toDOM(schema.marks.link.create({ href: 'https://example.com' }), true);
  assert.equal(extLinkDom[1]['data-local-link'], undefined);

  const wikiFileDom = wikiSpec.toDOM(schema.marks.wikiLink.create({ target: 'Guide', hasAlias: false }), true);
  assert.equal(wikiFileDom[1]['data-local-link'], 'file');

  const wikiFolderDom = wikiSpec.toDOM(schema.marks.wikiLink.create({ target: 'Assets/', hasAlias: false }), true);
  assert.equal(wikiFolderDom[1]['data-local-link'], 'folder');
});

test('parsePastedMarkdown ignores single-line Windows paths containing backslash sequences like \\--', () => {
  assert.equal(parsePastedMarkdown('C:\\Users\\Fuzen\\Coding\\Apps\\Markdown BBCode\\-- Test Docs\\Sample.md'), null);
  assert.equal(parsePastedMarkdown('D:\\Games\\Mod_v1\\_notes\\guide.txt'), null);
  assert.ok(parsePastedMarkdown('**Bold** after C:\\Temp\\a.txt'));
});

test('Nexus keeps single-newline spacing around quotes, callouts, code and dividers inside centered blocks', () => {
  const center = inner => `<div style="text-align: center">\n\n${inner}\n\n</div>`;
  const source = [center('*Tagline*'), center('> *Source* [GitHub](https://a.b)'), '---', 'Text', center('## Title'), 'After'].join('\n\n') + '\n';
  assert.equal(markdownToBBCode(source), '[center][i]Tagline[/i][/center]\n[center][quote][i]Source[/i] [url=https://a.b]GitHub[/url][/quote][/center]\n[line]\nText\n\n[center][size=5][b]Title[/b][/size][/center]\nAfter');
});

test('Nexus BBCode never puts a blank line after a heading, whatever block follows', () => {
  const source = ['# Title', '', 'Intro', '', '## Steps', '', '- One', '', '### Shot', '', '![a](https://a.b/c.png)', '', '#### Table', '', '| A | B |', '| - | - |', '| 1 | 2 |', '', '##### Quote', '', '> Q'].join('\n');
  assert.equal(markdownToBBCode(source), [
    '[size=6][b]Title[/b][/size]',
    'Intro',
    '',
    '[size=5][b]Steps[/b][/size][list][*]One',
    '[/list]',
    '[size=4][b]Shot[/b][/size]',
    '[img]https://a.b/c.png[/img]',
    '',
    '[size=3][b]Table[/b][/size]',
    '[table]',
    '[tr][th]A[/th][th]B[/th][/tr]',
    '[tr][td]1[/td][td]2[/td][/tr]',
    '[/table]',
    '[size=2][b]Quote[/b][/size]',
    '[quote]Q[/quote]',
  ].join('\n'));
  assert.equal(markdownToBBCode('# Title\n\nIntro', 'steam'), '[h1]Title[/h1]\nIntro');
});

test('Nexus BBCode gives [table] single-newline surrounding spacing, glued lists, intentional blanks, and centered spacing', () => {
  const tbl = '| A | B |\n| - | - |\n| 1 | 2 |';
  const tblOut = '[table]\n[tr][th]A[/th][th]B[/th][/tr]\n[tr][td]1[/td][td]2[/td][/tr]\n[/table]';
  assert.equal(
    markdownToBBCode(['Before', '', tbl, '', 'After', '', '## H2', '', tbl, '', '> Quote', '', tbl, '', '---', '', tbl, '', '- Item'].join('\n')),
    [
      'Before',
      tblOut,
      'After',
      '',
      '[size=5][b]H2[/b][/size]',
      tblOut,
      '[quote]Quote[/quote]',
      tblOut,
      '[line]',
      `${tblOut}[list][*]Item`,
      '[/list]',
    ].join('\n'),
  );
  assert.equal(markdownToBBCode(['Before', '', '', tbl, '', '', 'After'].join('\n')), ['Before', '', tblOut, '', 'After'].join('\n'));
  const centered = `<div style="text-align: center">\n\n${tbl}\n\n</div>`;
  assert.equal(markdownToBBCode(['Before', '', centered, '', 'After'].join('\n')), ['Before', `[center]${tblOut}[/center]`, 'After'].join('\n'));
});

test('Nexus BBCode handles table column alignments, empty aligned cells, nested center blocks, and headerless tables', () => {
  const aligned = [
    '| Def | Left | Center | Right |',
    '| --- | :--- | :---: | ---: |',
    '| d | l | c | r |',
    '| | | | |',
  ].join('\n');
  assert.equal(markdownToBBCode(aligned), [
    '[table]',
    '[tr][th]Def[/th][th]Left[/th][th][center]Center[/center][/th][th][right]Right[/right][/th][/tr]',
    '[tr][td]d[/td][td]l[/td][td][center]c[/center][/td][td][right]r[/right][/td][/tr]',
    '[tr][td][/td][td][/td][td][/td][td][/td][/tr]',
    '[/table]',
  ].join('\n'));

  const nestedCenterAndHeaderless = {
    type: 'table',
    content: [
      {
        type: 'tableRow',
        content: [
          { type: 'tableCell', attrs: { align: 'center' }, content: [{ type: 'centerBlock', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Centered' }] }] }] },
          { type: 'tableCell', attrs: { align: 'right' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Right' }] }] },
        ],
      },
      {
        type: 'tableRow',
        content: [
          { type: 'tableCell', attrs: { align: 'center' }, content: [{ type: 'paragraph' }] },
          { type: 'tableCell', attrs: { align: 'right' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Val' }] }] },
        ],
      },
    ],
  };
  assert.equal(bbcodeNode(nestedCenterAndHeaderless), [
    '[table]',
    '[tr][td][center]Centered[/center][/td][td][right]Right[/right][/td][/tr]',
    '[tr][td][/td][td][right]Val[/right][/td][/tr]',
    '[/table]',
  ].join('\n'));
});

test('importBBCode preserves Nexus aligned [table] columns including empty cells and unaligned headers', () => {
  const fullAligned = [
    '[table]',
    '[tr][th]Def[/th][th][center]Center[/center][/th][th][right]Right[/right][/th][/tr]',
    '[tr][td]A[/td][td][center]B[/center][/td][td][right][font=Courier New]a|b[/font][/right][/td][/tr]',
    '[tr][td]C[/td][td][/td][td][/td][/tr]',
    '[/table]',
  ].join('\n');
  const importedFull = importBBCode(fullAligned);
  assert.deepEqual(importedFull.warnings, []);
  const modelFull = parseMarkdown(importedFull.markdown);
  assert.deepEqual(modelFull.content[0].content[0].content.map(c => c.attrs.align), [null, 'center', 'right']);
  assert.match(importedFull.markdown, /\| ---+\s*\| :---+:\s*\| ---+:\s*\|/);
  assert.equal(markdownToBBCode(importedFull.markdown), fullAligned);

  const unalignedHeader = [
    '[table]',
    '[tr][th]Key[/th][th]Count[/th][/tr]',
    '[tr][td][center]One[/center][/td][td][right]10[/right][/td][/tr]',
    '[tr][td][center]Two[/center][/td][td][right]20[/right][/td][/tr]',
    '[/table]',
  ].join('\n');
  const importedHeaderlessAlign = importBBCode(unalignedHeader);
  assert.deepEqual(importedHeaderlessAlign.warnings, []);
  const modelUnaligned = parseMarkdown(importedHeaderlessAlign.markdown);
  assert.deepEqual(modelUnaligned.content[0].content[0].content.map(c => c.attrs.align), ['center', 'right']);
  assert.match(importedHeaderlessAlign.markdown, /\| :---+:\s*\| ---+:\s*\|/);
});

test('rightBlock round-trips Markdown, exports [right], preserves tight/container spacing, warns on Steam, and imports cleanly', () => {
  const source = 'Before\n\n<div style="text-align: right">\n\n## Heading\nTight\n\n</div>\n\nAfter';
  const doc = parseMarkdown(source);
  assert.equal(doc.content[1].type, 'rightBlock');
  assert.equal(serializeMarkdown(doc), source);
  assert.equal(markdownToBBCode(source), 'Before\n\n[right][size=5][b]Heading[/b][/size]\nTight[/right]\n\nAfter');
  assert.equal(markdownToBBCode('<div style="text-align: right">\n\n## Heading\n\n</div>\n\nAfter'), '[right][size=5][b]Heading[/b][/size][/right]\nAfter');

  const wrapped = 'Before\n\n<div style="text-align: right">\n\n> Quoted\n\n</div>\n\nAfter';
  assert.equal(markdownToBBCode(wrapped), 'Before\n[right][quote]Quoted[/quote][/right]\nAfter');

  const tableRight = '<div style="text-align: right">\n\n| A | B |\n| - | - |\n| 1 | 2 |\n\n</div>\n\nAfter';
  assert.equal(markdownToBBCode(tableRight), '[right][table]\n[tr][th]A[/th][th]B[/th][/tr]\n[tr][td]1[/td][td]2[/td][/tr]\n[/table][/right]\nAfter');

  const steam = markdownToBBCodeWithWarnings('<div style="text-align: right">\n\nRight text\n\n</div>', 'steam');
  assert.equal(steam.bbcode, 'Right text');
  assert.ok(steam.warnings.includes('Right alignment has no Steam BBCode tag; alignment was removed.'));
  assert.deepEqual(bbcodeProblems('<div style="text-align: right">\n\nRight text\n\n</div>', null, 'steam').problems.map(p => p.code), ['BB-STEAM-RIGHT']);

  const imported = importBBCode('Before\n[right][code]block[/code][/right]\nAfter');
  assert.deepEqual(imported.warnings, []);
  assert.match(imported.markdown, /<div style="text-align: right">\n\n```\nblock\n```\n\n<\/div>/);
  assert.equal(markdownToBBCode(imported.markdown), 'Before\n[right][code]block[/code][/right]\nAfter');
});

test('Nexus inline code exports as [font=Courier New] while fenced code blocks stay [code], without font double-wrapping', () => {
  assert.equal(markdownToBBCode('Use `hp` and `[/code]` inline.'), 'Use [font=Courier New]hp[/font] and [font=Courier New][/code][/font] inline.');
  assert.equal(markdownToBBCode('<span style="font-family: Georgia">Keep `mono` clean</span>'), '[font=Georgia]Keep [/font][font=Courier New]mono[/font][font=Georgia] clean[/font]');
  assert.equal(markdownToBBCode('```js\nconst a = 1;\n```'), '[code]const a = 1;[/code]');
  const importedInline = importBBCode('Use [code]inline_val[/code] in [table][tr][th]H[/th][/tr][tr][td][code]a|b[/code][/td][/tr][/table]');
  assert.deepEqual(importedInline.warnings, []);
  assert.match(importedInline.markdown, /Use `inline_val` in/);
  assert.match(importedInline.markdown, /`a\\\|b`/);
});

test('Nexus exports standalone YouTube URLs as [youtube]ID[/youtube], keeps inline/labeled links as [url], and imports [youtube]', () => {
  const urls = [
    'https://www.youtube.com/watch?v=NpEaa2P7qZI',
    'https://www.youtube.com/watch?v=NpEaa2P7qZI&t=30s',
    'https://m.youtube.com/watch?v=NpEaa2P7qZI',
    'https://youtu.be/NpEaa2P7qZI?t=12',
    'https://www.youtube.com/embed/NpEaa2P7qZI',
    'https://www.youtube.com/live/NpEaa2P7qZI',
    'https://www.youtube.com/shorts/NpEaa2P7qZI',
    'https://www.youtube-nocookie.com/embed/NpEaa2P7qZI',
    '<https://youtu.be/NpEaa2P7qZI>',
    '[https://youtu.be/NpEaa2P7qZI](https://youtu.be/NpEaa2P7qZI)',
    '![Video](https://youtu.be/NpEaa2P7qZI)',
  ];
  for (const url of urls) {
    assert.equal(markdownToBBCode(url), '[youtube]NpEaa2P7qZI[/youtube]', url);
  }
  assert.equal(markdownToBBCode('<div style="text-align: center">\n\nhttps://youtu.be/abc_def-123\n\n</div>'), '[center][youtube]abc_def-123[/youtube][/center]');
  assert.equal(markdownToBBCode('<div style="text-align: right">\n\nhttps://youtu.be/abc_def-123\n\n</div>'), '[right][youtube]abc_def-123[/youtube][/right]');
  assert.equal(markdownToBBCode('> https://youtu.be/abc_def-123'), '[quote][youtube]abc_def-123[/youtube][/quote]');
  assert.equal(markdownToBBCode('||\n\nhttps://youtu.be/abc_def-123\n\n||'), '[spoiler][youtube]abc_def-123[/youtube][/spoiler]');

  assert.equal(markdownToBBCode('[Watch](https://youtu.be/NpEaa2P7qZI)'), '[url=https://youtu.be/NpEaa2P7qZI]Watch[/url]');
  assert.equal(markdownToBBCode('See https://youtu.be/NpEaa2P7qZI here'), 'See [url=https://youtu.be/NpEaa2P7qZI]https://youtu.be/NpEaa2P7qZI[/url] here');
  assert.equal(markdownToBBCode('https://www.youtube.com/@Channel'), '[url=https://www.youtube.com/@Channel]https://www.youtube.com/@Channel[/url]');
  assert.equal(markdownToBBCode('https://www.youtube.com/playlist?list=PL123'), '[url=https://www.youtube.com/playlist?list=PL123]https://www.youtube.com/playlist?list=PL123[/url]');
  assert.equal(markdownToBBCode('- https://youtu.be/NpEaa2P7qZI'), '[list][*][url=https://youtu.be/NpEaa2P7qZI]https://youtu.be/NpEaa2P7qZI[/url]\n[/list]');
  assert.equal(markdownToBBCode('| V |\n| - |\n| https://youtu.be/NpEaa2P7qZI |'), '[table]\n[tr][th]V[/th][/tr]\n[tr][td][url=https://youtu.be/NpEaa2P7qZI]https://youtu.be/NpEaa2P7qZI[/url][/td][/tr]\n[/table]');

  const importedId = importBBCode('Before\n[youtube]abc_def-123[/youtube]\nAfter');
  assert.deepEqual(importedId.warnings, []);
  assert.equal(importedId.markdown.trim(), 'Before\n\n[https://www.youtube.com/watch?v=abc\\_def-123](https://www.youtube.com/watch?v=abc_def-123)\n\nAfter');
  assert.equal(markdownToBBCode(importedId.markdown), 'Before\n\n[youtube]abc_def-123[/youtube]\n\nAfter');

  const importedUrl = importBBCode('[youtube]https://youtu.be/NpEaa2P7qZI[/youtube]');
  assert.deepEqual(importedUrl.warnings, []);
  assert.equal(importedUrl.markdown.trim(), '[https://www.youtube.com/watch?v=NpEaa2P7qZI](https://www.youtube.com/watch?v=NpEaa2P7qZI)');

  const badYt = importBBCode('[youtube]bad_id[/youtube]');
  assert.ok(badYt.warnings.some(w => w.includes('YouTube')));
  assert.equal(badYt.markdown.trim(), 'bad\\_id');
});
test('Nexus BBCode gives a heading one blank line for each blank line Visual shows under it', () => {
  const title = { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Title' }] };
  const body = { type: 'paragraph', content: [{ type: 'text', text: 'Body' }] };
  const blank = { type: 'paragraph' };
  const expected = ['[size=4][b]Title[/b][/size]\nBody', '[size=4][b]Title[/b][/size]\n\nBody', '[size=4][b]Title[/b][/size]\n\n\nBody', '[size=4][b]Title[/b][/size]\n\n\n\nBody'];
  for (let blanks = 0; blanks < expected.length; blanks++) {
    const source = serializeMarkdown({ type: 'doc', content: [title, ...Array(blanks).fill(blank), body] });
    assert.equal(markdownToBBCode(source), expected[blanks], `${blanks} blank lines: ${JSON.stringify(source)}`);
  }
  assert.equal(markdownToBBCode('### Title\n\n\n\n&nbsp;\n\nBody'), '[size=4][b]Title[/b][/size]\n\n\nBody');
  assert.equal(markdownToBBCode('> ### Title\n>\n> &nbsp;\n>\n> Body'), '[quote][size=4][b]Title[/b][/size]\n\nBody[/quote]');
  const offsets = markdownToBBCodeWithWarnings('### Title\n\n\n\n&nbsp;\n\nBody');
  assert.deepEqual(offsets.blockOffsets.at(-1), { startLine: 3, endLine: 4 });
  assert.equal(offsets.totalLines, 4);
});

test('Visual schema marks links, wikilinks, inline code, code blocks, and raw inline HTML with spellcheck="false"', () => {
  const schema = getSchema(editorExtensions);

  const externalLink = schema.marks.link.spec.toDOM(schema.marks.link.create({ href: 'https://example.com' }), true);
  assert.equal(externalLink[1].spellcheck, 'false');

  const localLink = schema.marks.link.spec.toDOM(schema.marks.link.create({ href: 'Sub/Guide.md' }), true);
  assert.equal(localLink[1].spellcheck, 'false');
  assert.equal(localLink[1]['data-local-link'], 'file');

  const wikiLink = schema.marks.wikiLink.spec.toDOM(schema.marks.wikiLink.create({ target: 'Guide', hasAlias: false }), true);
  assert.equal(wikiLink[1].spellcheck, 'false');

  const inlineCode = schema.marks.code.spec.toDOM(schema.marks.code.create(), true);
  assert.equal(inlineCode[1].spellcheck, 'false');

  const rawHtml = schema.marks.rawInlineHtml.spec.toDOM(schema.marks.rawInlineHtml.create(), true);
  assert.equal(rawHtml[1].spellcheck, 'false');

  const codeBlock = schema.nodes.codeBlock.spec.toDOM(schema.nodes.codeBlock.create({ language: 'js' }));
  assert.equal(codeBlock[1].spellcheck, 'false');
  assert.equal(codeBlock[2][1].spellcheck, 'false');
});

test('MDBB-017: empty nested list items round-trip without inserting literal &nbsp; text while preserving escaped \\&nbsp;', () => {
  const cases = [
    '- Parent\n  - Child 1\n  - ',
    '- Parent\n  - Child 1\n  -',
    '- Parent\n  - &nbsp;\n  - Child 2',
    '- Parent\n  1. Child 1\n  2. &nbsp;',
    '- A\n  - B\n    - C\n    - ',
  ];
  for (const sample of cases) {
    const parsed = parseMarkdown(sample);
    assert.ok(!JSON.stringify(parsed).includes('&nbsp;'), `unexpected &nbsp; text in AST for ${JSON.stringify(sample)}`);
    const serialized = serializeMarkdown(parsed);
    const reparsed = parseMarkdown(serialized);
    assert.deepEqual(reparsed, parsed, `round-trip mismatch for ${JSON.stringify(sample)} -> ${JSON.stringify(serialized)}`);
  }

  // Serializing an empty second nested bullet omits &nbsp;.
  const nestedSecondEmpty = parseMarkdown('- Parent\n  - Child 1\n  - ');
  assert.equal(serializeMarkdown(nestedSecondEmpty), '- Parent\n  - Child 1\n  - ');

  // Explicitly escaped or HTML-entity &nbsp; in a list stays literal text.
  for (const literalSample of ['- Parent\n  - \\&nbsp;', '- Parent\n  - &amp;nbsp;']) {
    const doc = parseMarkdown(literalSample);
    const childParagraph = doc.content[0].content[0].content[1].content[0].content[0];
    assert.equal(childParagraph.content[0].text, '&nbsp;');
  }
});
