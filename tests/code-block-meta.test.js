import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CODE_LANGUAGES,
  DEFAULT_CODE_BLOCK_MAX_LINES,
  normalizeCodeBlockWrap,
  normalizeCodeBlockMaxLines,
  parseCodeFenceInfo,
  serializeCodeFenceInfo,
  languageDisplayLabel,
  filterCodeLanguages,
  updateRawCodeFenceInfo,
} from '../src/code-block-meta.js';
import { parseMarkdown, serializeMarkdown, bbcodeNode } from '../src/markdown.js';
import { steamDocumentToBBCodeParts } from '../src/steam-bbcode.js';

test('code block prefs normalize with Wrap On and Max Lines 40 defaults', () => {
  assert.equal(DEFAULT_CODE_BLOCK_MAX_LINES, 40);
  assert.equal(normalizeCodeBlockWrap(undefined), true);
  assert.equal(normalizeCodeBlockWrap(false), false);
  assert.equal(normalizeCodeBlockMaxLines(undefined), 40);
  assert.equal(normalizeCodeBlockMaxLines(0), 0);
  assert.equal(normalizeCodeBlockMaxLines('25'), 25);
  assert.equal(normalizeCodeBlockMaxLines(9999), 500);
  assert.equal(normalizeCodeBlockMaxLines(-10), 0);
  assert.equal(CODE_LANGUAGES.length, 25);
});

test('parseCodeFenceInfo and serializeCodeFenceInfo round-trip language, title, and trailing meta', () => {
  assert.deepEqual(parseCodeFenceInfo(''), { language: null, title: null, meta: null });
  assert.deepEqual(parseCodeFenceInfo('ts'), { language: 'ts', title: null, meta: null });
  assert.deepEqual(parseCodeFenceInfo('ts title="foo.ts"'), { language: 'ts', title: 'foo.ts', meta: null });
  assert.deepEqual(parseCodeFenceInfo('lua title=\'my script.lua\' linenums highlight={1,3}'), {
    language: 'lua',
    title: 'my script.lua',
    meta: 'linenums highlight={1,3}',
  });
  assert.deepEqual(parseCodeFenceInfo('title="notes.txt"'), { language: null, title: 'notes.txt', meta: null });
  assert.equal(
    serializeCodeFenceInfo({ language: 'ts', title: 'foo "bar".ts', meta: 'linenums' }),
    'ts title="foo \\"bar\\".ts" linenums',
  );
  assert.equal(languageDisplayLabel('lua'), 'Lua');
  assert.equal(languageDisplayLabel('customlang'), 'customlang');
  assert.equal(filterCodeLanguages('custom', 'customlang')[0][0], 'customlang');
});

test('codeBlock fence title and meta round-trip in Markdown and are omitted from Nexus/Steam BBCode', () => {
  const md = '```typescript title="init.ts" linenums\nconst x = 1;\n```';
  const doc = parseMarkdown(md);
  assert.equal(doc.content[0].type, 'codeBlock');
  assert.equal(doc.content[0].attrs.language, 'typescript');
  assert.equal(doc.content[0].attrs.title, 'init.ts');
  assert.equal(doc.content[0].attrs.meta, 'linenums');
  assert.equal(serializeMarkdown(doc), md);

  assert.equal(bbcodeNode(doc), '[code]const x = 1;[/code]');
  assert.equal(steamDocumentToBBCodeParts(doc).chunks.join('\n'), '[code]const x = 1;[/code]');

  const updated = updateRawCodeFenceInfo(md, { language: 'lua', title: 'boot.lua' });
  assert.equal(updated, '```lua title="boot.lua" linenums\nconst x = 1;\n```');
});
