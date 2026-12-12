// ==> Section 1 - Nexus Font Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEXUS_FONTS, normalizeFontName, normalizeFontStack } from '../src/fonts.js';
import { parseMarkdown, serializeMarkdown, markdownToBBCode, markdownToBBCodeWithWarnings } from '../src/markdown.js';
import { importBBCode } from '../src/bbcode-import.js';
import { formatMarkdownSelection, inspectMarkdownFormatting } from '../src/source-formatting.js';

const markText = document => document.content[0].content;

test('normalizeFontName accepts only the Nexus fonts, in any casing or quoting', () => {
  assert.equal(NEXUS_FONTS.length, 11);
  assert.equal(normalizeFontName('georgia'), 'Georgia');
  assert.equal(normalizeFontName(' "Times  New Roman" '), 'Times New Roman');
  assert.equal(normalizeFontName("'comic sans ms'"), 'Comic Sans MS');
  assert.equal(normalizeFontName('SANS-SERIF'), 'Sans-serif');
  assert.equal(normalizeFontName('Papyrus'), null);
  assert.equal(normalizeFontName(''), null);
  assert.equal(normalizeFontName(undefined), null);
});

test('normalizeFontStack picks the first specific Nexus font and ignores trailing generic UI fallbacks', () => {
  assert.equal(normalizeFontStack('Sans-serif'), 'Sans-serif');
  assert.equal(normalizeFontStack('Serif'), 'Serif');
  assert.equal(normalizeFontStack("'Courier New', Consolas, monospace"), 'Courier New');
  assert.equal(normalizeFontStack("UnknownFont, 'Georgia', serif"), 'Georgia');
  assert.equal(normalizeFontStack("'Segoe UI Variable Text', 'Segoe UI', system-ui, sans-serif"), null);
  assert.equal(normalizeFontStack(''), null);
});

test('font spans round-trip as a mark and export to Nexus [font]', () => {
  const source = 'Plain <span style="font-family: Georgia">serif **bold**</span> end';
  const document = parseMarkdown(source);
  assert.ok(markText(document).some(node => node.marks?.some(mark => mark.type === 'fontFamily' && mark.attrs.font === 'Georgia')));
  assert.equal(serializeMarkdown(document), source);
  assert.equal(markdownToBBCode('<span style="font-family: Times New Roman">Old</span>'), '[font=Times New Roman]Old[/font]');
  assert.equal(markdownToBBCode('<span style="color: #ff0000"><span style="font-family: Impact">Loud</span></span>'), '[color=#ff0000][font=Impact]Loud[/font][/color]');
  // Lowercase names are canonicalized when the document is written back.
  assert.equal(serializeMarkdown(parseMarkdown('<span style="font-family: verdana">v</span>')), '<span style="font-family: Verdana">v</span>');
});

test('fonts outside the Nexus list stay literal HTML text', () => {
  const source = 'X <span style="font-family: Papyrus">no</span>';
  const document = parseMarkdown(source);
  assert.ok(!markText(document).some(node => node.marks?.some(mark => mark.type === 'fontFamily')));
  assert.equal(serializeMarkdown(document), source);
  const exported = markdownToBBCodeWithWarnings(source);
  assert.equal(exported.bbcode, source);
  assert.ok(exported.warnings.some(warning => /Raw HTML/.test(warning)));
});

test('Steam export drops fonts with a warning', () => {
  const result = markdownToBBCodeWithWarnings('A <span style="font-family: Georgia">**styled**</span> word', 'steam');
  assert.equal(result.bbcode, 'A [b]styled[/b] word');
  assert.ok(result.warnings.includes('Fonts have no Steam BBCode tag; font formatting was removed.'));
});

test('BBCode import reads [font=…] back and removes unknown fonts with a warning', () => {
  const imported = importBBCode('[font=Georgia]Serif [b]bold[/b][/font] and [font="courier new"]mono[/font]');
  assert.match(imported.markdown, /<span style="font-family: Georgia">Serif \*\*bold\*\*<\/span>/);
  assert.match(imported.markdown, /<span style="font-family: Courier New">mono<\/span>/);
  assert.equal(markdownToBBCode(imported.markdown), '[font=Georgia]Serif [/font][b][font=Georgia]bold[/font][/b] and [font=Courier New]mono[/font]');
  assert.deepEqual(imported.warnings, []);

  const unknown = importBBCode('[font=Papyrus]Kept text[/font]');
  assert.equal(unknown.markdown.trim(), 'Kept text');
  assert.ok(unknown.warnings.some(warning => warning.includes('Font Papyrus was removed')));
});

test('Source formatting wraps, inspects and clears font spans', () => {
  const wrapped = formatMarkdownSelection('Make this fancy', 10, 15, 'font', 'Georgia');
  assert.equal(wrapped.insert, '<span style="font-family: Georgia">fancy</span>');
  const source = 'Make this <span style="font-family: Georgia">fancy</span>';
  const inner = source.indexOf('fancy') + 2;
  assert.equal(inspectMarkdownFormatting(source, inner, inner).font, 'Georgia');
  assert.equal(inspectMarkdownFormatting('<span style="font-family: Papyrus">x</span>', 36, 36).font, null);
  const cleared = formatMarkdownSelection(source, inner, inner, 'clearFont');
  assert.equal(source.slice(0, cleared.from) + cleared.insert + source.slice(cleared.to), 'Make this fancy');
  const cleanedAll = formatMarkdownSelection('<span style="font-family: Impact">**big**</span>', 0, 49, 'clear');
  assert.equal(cleanedAll.insert, 'big');
});
