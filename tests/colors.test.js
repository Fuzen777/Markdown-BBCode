// ==> Section 1 - Color Conversion And Preferences <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeHex,
  hexToRgb,
  rgbToHex,
  hexToHsl,
  hslToHex,
  colorPreferences,
  parseCssColor,
  COLOR_SWATCHES,
  MAX_SAVED_COLORS,
  normalizeSavedColors,
  upsertSavedColor,
  removeSavedColor,
  savedColorLabel,
} from '../src/colors.js';
import { buildInlineCommands } from '../src/inline-commands.js';
import { DocumentStore } from '../src/documents.js';
import { backendFixture } from './backend.js';

test('hex accepts an optional hash, short form, case and whitespace', () => {
  assert.equal(normalizeHex(' fF0 '), '#ffff00');
  assert.equal(normalizeHex('#E6A050'), '#e6a050');
  for (const value of ['', '#', '1234', '12345678', 'red', '##fff', '<script>']) assert.throws(() => normalizeHex(value));
});

test('RGB and HSL convert known colors and preserve exact RGB on round trips', () => {
  assert.equal(hslToHex([120, 100, 50]), '#00ff00');
  assert.equal(hslToHex([360, 100, 50]), '#ff0000');
  assert.equal(rgbToHex([230, 160, 80]), '#e6a050');
  for (const color of ['#000000', '#ffffff', '#808080', '#ff0000', '#00ff00', '#0000ff', '#e6a050', '#123456', '#010203']) {
    assert.equal(rgbToHex(hexToRgb(color)), color);
    assert.equal(hslToHex(hexToHsl(color)), color);
  }
});

test('invalid or incomplete numeric color values are rejected', () => {
  for (const values of [[-1, 0, 0], [256, 0, 0], ['', 0, 0], [0.5, 0, 0], [NaN, 0, 0]]) assert.throws(() => rgbToHex(values));
  for (const values of [[361, 0, 50], [0, 101, 50], [0, 0, -1], ['', 0, 50]]) assert.throws(() => hslToHex(values));
});

test('parseCssColor accepts hex, rgb(), rgba(), and CSS4 slash alpha while rejecting invalid or zero-alpha colors', () => {
  assert.equal(parseCssColor('#d9534f'), '#d9534f');
  assert.equal(parseCssColor('#abc !important'), '#aabbcc');
  assert.equal(parseCssColor('rgb(217, 83, 79)'), '#d9534f');
  assert.equal(parseCssColor('rgba(217, 83, 79, 1)'), '#d9534f');
  assert.equal(parseCssColor('rgb(217 83 79 / 0.8)'), '#d9534f');
  assert.equal(parseCssColor('rgb(217 83 79 / 50%)'), '#d9534f');
  assert.equal(parseCssColor('rgba(217, 83, 79, 0)'), null);
  assert.equal(parseCssColor('rgb(256, 0, 0)'), null);
  assert.equal(parseCssColor('transparent'), null);
  assert.equal(parseCssColor(''), null);
});

test('color and mode survive session restoration independently of documents', async () => {
  const backend = backendFixture();
  const original = new DocumentStore(backend);
  original.preferences = { lastColor: '#123456', colorMode: 'hsl', savedColors: [{ hex: '#2a6f97', name: 'Ocean' }] };
  await original.persist();
  const restored = new DocumentStore(backend);
  await restored.restore();
  assert.deepEqual(restored.preferences, { ...original.preferences, proseFont: '', sourceFont: '', dismissedPrompts: {}, findRegexSheet: false, linkSearch: { maxDepth: 5, maxUp: 1 }, linkHoverPreviews: true, codeBlockWrap: true, codeBlockMaxLines: 40, tabCloseButton: 'hover', previewTabs: true, fileAssociations: [], ligatures: 'aesthetic', whatsNew: { lastSeenVersion: null, showAfterUpdate: true }, updateMode: 'notify' });
  assert.deepEqual(colorPreferences({ lastColor: 'bad value', colorMode: 'invalid', savedColors: [{ hex: 'bad' }] }), { lastColor: '#e6a050', colorMode: 'hex', savedColors: [] });
  await backend.saveSession({ version: 2, documents: [] });
  const legacy = new DocumentStore(backend);
  await legacy.restore();
  assert.deepEqual(legacy.preferences, { ...colorPreferences(), proseFont: '', sourceFont: '', dismissedPrompts: {}, findRegexSheet: false, linkSearch: { maxDepth: 5, maxUp: 1 }, linkHoverPreviews: true, codeBlockWrap: true, codeBlockMaxLines: 40, tabCloseButton: 'hover', previewTabs: true, fileAssociations: [], ligatures: 'aesthetic', whatsNew: { lastSeenVersion: null, showAfterUpdate: true }, updateMode: 'notify' });
});

function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(channel => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [l1, l2] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

test('MDBB-013: 12 named swatches have unique names/hexes and legible contrast in Dark and Light modes', () => {
  assert.equal(COLOR_SWATCHES.length, 12);
  const names = new Set(COLOR_SWATCHES.map(swatch => swatch.name));
  const hexes = new Set(COLOR_SWATCHES.map(swatch => swatch.hex));
  assert.equal(names.size, 12);
  assert.equal(hexes.size, 12);
  for (const swatch of COLOR_SWATCHES) {
    assert.ok(contrastRatio(swatch.hex, '#171717') >= 4.0, `${swatch.name} dark contrast too low`);
    assert.ok(contrastRatio(swatch.hex, '#ffffff') >= 3.3, `${swatch.name} light contrast too low`);
  }
});

test('MDBB-014: saved colors normalize, deduplicate, enforce 12-color cap, and remove cleanly', () => {
  assert.deepEqual(
    normalizeSavedColors([{ hex: '  #ABC ', name: ' Soft Blue ' }, '#aabbcc', { hex: 'bad' }, { hex: 'rgb(18, 52, 86)' }]),
    [{ hex: '#aabbcc', name: 'Soft Blue' }, { hex: '#123456' }],
  );
  assert.equal(savedColorLabel({ hex: '#aabbcc', name: 'Sky' }), 'Sky (#AABBCC)');
  assert.equal(savedColorLabel({ hex: '#aabbcc' }), '#AABBCC');

  let list = [];
  for (let i = 0; i < MAX_SAVED_COLORS; i++) {
    const hex = `#${(i + 1).toString(16).padStart(2, '0')}5599`;
    const added = upsertSavedColor(list, hex, `Color ${i + 1}`);
    assert.equal(added.status, 'added');
    list = added.colors;
  }
  assert.equal(list.length, MAX_SAVED_COLORS);

  // Deduplicates existing hex and updates name in place even at cap.
  const updated = upsertSavedColor(list, '#015599', 'Updated Name');
  assert.equal(updated.status, 'updated');
  assert.equal(updated.colors[0].name, 'Updated Name');
  assert.equal(updated.colors.length, MAX_SAVED_COLORS);

  // Rejects new distinct colors above cap without evicting existing entries.
  const full = upsertSavedColor(updated.colors, '#994411', 'Overflow');
  assert.equal(full.status, 'full');
  assert.deepEqual(full.colors, updated.colors);

  const afterRemove = removeSavedColor(full.colors, '#015599');
  assert.equal(afterRemove.length, MAX_SAVED_COLORS - 1);
  assert.ok(!afterRemove.some(entry => entry.hex === '#015599'));
});

test('MDBB-012: buildInlineCommands includes formatting, swatches, saved colors, fonts, and filters for Steam', () => {
  const nexusGroups = buildInlineCommands({ format: 'nexus', savedColors: [{ hex: '#2a6f97', name: 'Ocean' }] });
  assert.deepEqual(nexusGroups.map(g => g.section), ['Formatting', 'Colors', 'Fonts']);
  const colorItems = nexusGroups[1].items;
  assert.ok(colorItems.some(item => item.label === 'Blue' && item.value === '#3d7be6'));
  assert.ok(colorItems.some(item => item.label === 'Ocean' && item.value === '#2a6f97'));
  assert.ok(nexusGroups[2].items.some(item => item.label === 'Georgia' && item.command === 'font'));
  assert.ok(nexusGroups[0].items.some(item => item.command === 'underline'));
  assert.ok(nexusGroups[0].items.some(item => item.command === 'inlineCode'));

  const steamGroups = buildInlineCommands({ format: 'steam', savedColors: [{ hex: '#2a6f97', name: 'Ocean' }] });
  assert.deepEqual(steamGroups.map(g => g.section), ['Formatting']);
  assert.ok(steamGroups[0].items.some(item => item.command === 'underline'));
  assert.equal(steamGroups[0].items.some(item => item.command === 'inlineCode'), false);
});
