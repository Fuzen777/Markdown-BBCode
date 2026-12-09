import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyStylePreset, createPreset, listPresetBlocks, normalizeStylePresets, presetBlock, presetBlockAt, presetBlocksIn, presetsFor, restyleContent, styleOfContent, styleSummary,
} from '../src/style-presets.js';

const H3 = text => `### **<span style="color: #e6a050"><span style="font-family: Comic Sans MS">${text}</span></span>**`;
const body = [
  '> ## <span style="font-family: Comic Sans MS">Features</span>',
  '',
  H3('Door Modes'),
  '',
  'Look at a door and press **Shift + MMB**.',
  '',
  '- a list paragraph',
  '',
  H3('Secret Doors'),
  '',
  '### Plain `code` [link](https://example.com)',
  '',
].join('\n');
const enshrouded = { bold: true, color: '#e6a050', font: 'Comic Sans MS' };

test('lists styleable blocks with their shared style, skipping list paragraphs', () => {
  const blocks = listPresetBlocks(body);
  assert.deepEqual(blocks.map(block => `${block.blockType}#${block.ordinal}`), ['h2#0', 'h3#0', 'paragraph#0', 'h3#1', 'h3#2']);
  assert.deepEqual(blocks[1].style, { bold: true, italic: false, underline: false, color: '#e6a050', font: 'Comic Sans MS', quoted: false, centered: false });
  assert.equal(styleSummary(blocks[1].style), 'Bold · #e6a050 · Comic Sans MS');
  assert.equal(blocks[0].style.font, 'Comic Sans MS');
  assert.equal(blocks[0].style.quoted, true);
  assert.equal(styleSummary(blocks[0].style), 'Quoted · Comic Sans MS');
  assert.ok(blocks.every(block => block.from !== null));
});

test('finds the block at a caret and by ordinal', () => {
  assert.deepEqual(presetBlockAt(body, body.indexOf('Secret')), { blockType: 'h3', ordinal: 1, style: presetBlock(body, 'h3', 1).style });
  assert.equal(presetBlockAt(body, body.indexOf('Features')).blockType, 'h2');
  assert.equal(presetBlockAt(body, body.indexOf('list paragraph')), null);
});

test('applies a preset to every block of its type and leaves the rest byte-identical', () => {
  const preset = createPreset({ name: 'Enshrouded H3', blockType: 'h3', style: enshrouded });
  const result = applyStylePreset(body, preset, { all: true });
  assert.equal(result.changed, 1);
  assert.equal(result.body, body.replace('### Plain `code` [link](https://example.com)', `${H3('Plain')} \`code\` **<span style="color: #e6a050"><span style="font-family: Comic Sans MS">[link](https://example.com)</span></span>**`));
  assert.deepEqual(presetBlock(result.body, 'h3', 2).style, presetBlock(body, 'h3', 0).style);
});

test('applies to one block only and round-trips back to the original bytes', () => {
  const other = createPreset({ name: 'Other Game', blockType: 'h3', style: { italic: true, color: '#3366ff', font: 'Georgia' } });
  const one = applyStylePreset(body, other, { ordinal: 1 });
  assert.equal(one.changed, 1);
  assert.ok(one.body.includes('### *<span style="color: #3366ff"><span style="font-family: Georgia">Secret Doors</span></span>*'));
  assert.ok(one.body.includes(H3('Door Modes')));
  const back = applyStylePreset(one.body, { ...other, style: enshrouded }, { ordinal: 1 });
  assert.equal(back.body, body);
});

test('restyles headings inside quotes and keeps CRLF line endings', () => {
  const preset = createPreset({ name: 'Quoted', blockType: 'h2', style: { bold: true, font: 'Georgia', quoted: true } });
  const crlf = body.replace(/\n/g, '\r\n');
  const result = applyStylePreset(crlf, preset, { all: true });
  assert.ok(result.body.includes('> ## **<span style="font-family: Georgia">Features</span>**\r\n'));
  assert.equal(result.body.replace(/\r\n/g, '\n').split('\n').length, body.split('\n').length);
});

test('reports no change when blocks already use the preset', () => {
  const preset = createPreset({ name: 'Enshrouded H3', blockType: 'h3', style: enshrouded });
  const result = applyStylePreset(body, preset, { ordinal: 0 });
  assert.equal(result.changed, 0);
  assert.equal(result.body, body);
});

test('merges text that ends up with the same marks and keeps inline code literal', () => {
  const content = [
    { type: 'text', text: 'A', marks: [{ type: 'bold' }] },
    { type: 'text', text: 'B', marks: [{ type: 'italic' }] },
    { type: 'text', text: 'c', marks: [{ type: 'code' }] },
  ];
  const restyled = restyleContent(content, { underline: true });
  assert.deepEqual(restyled.map(node => node.text), ['AB', 'c']);
  assert.deepEqual(restyled[0].marks, [{ type: 'underline' }]);
  assert.deepEqual(restyled[1].marks, [{ type: 'code' }]);
  assert.equal(styleOfContent([{ type: 'text', text: 'x', marks: [{ type: 'code' }] }]), null);
});

test('normalizes stored presets and filters them by block type and flavor', () => {
  const store = normalizeStylePresets({ presets: [
    { id: 'a', name: '  Enshrouded  H3 ', blockType: 'h3', flavor: 'nexus', style: { bold: 1, color: '#E6A050', font: 'comic sans ms' } },
    { id: 'a', name: '', blockType: 'h3', flavor: 'odd', style: { color: 'red', font: 'Papyrus' } },
    { id: 'b', name: 'Broken', blockType: 'h9' },
    'nope',
  ] });
  assert.equal(store.presets.length, 2);
  assert.deepEqual(store.presets[0], { id: 'a', name: 'Enshrouded H3', blockType: 'h3', flavor: 'nexus', style: { bold: true, italic: false, underline: false, color: '#e6a050', font: 'Comic Sans MS', quoted: false, centered: false } });
  assert.notEqual(store.presets[1].id, 'a');
  assert.deepEqual(store.presets[1], { ...store.presets[1], name: 'Preset', flavor: 'any', style: { bold: false, italic: false, underline: false, color: null, font: null, quoted: false, centered: false } });
  assert.deepEqual(presetsFor(store.presets, 'h3', 'nexus').map(preset => preset.name), ['Enshrouded H3', 'Preset']);
  assert.deepEqual(presetsFor(store.presets, 'h3', 'steam').map(preset => preset.name), ['Preset']);
  assert.deepEqual(presetsFor(store.presets, 'h3', null).map(preset => preset.name), ['Preset']);
  assert.deepEqual(presetsFor(store.presets, 'h2', 'nexus'), []);
});

test('targets every styleable block inside selected ranges and applies to several ordinals', () => {
  const quoteStart = 0;
  const secondH3 = body.indexOf('### **<span style="color: #e6a050"><span style="font-family: Comic Sans MS">Secret');
  const ranges = [{ from: quoteStart, to: body.indexOf('\n') }, { from: secondH3, to: body.indexOf('\n', secondH3) }];
  assert.deepEqual(presetBlocksIn(body, ranges).map(block => `${block.blockType}#${block.ordinal}`), ['h2#0', 'h3#1']);
  const other = createPreset({ name: 'Other', blockType: 'h3', style: { italic: true } });
  const result = applyStylePreset(body, other, { ordinals: [1, 2] });
  assert.equal(result.changed, 2);
  assert.ok(result.body.includes('### *Secret Doors*'));
  assert.ok(result.body.includes(H3('Door Modes')));
});

test('applying clears all formatting first, quote and centering included, then applies the preset', () => {
  const source = [
    '> ## <span style="font-family: Comic Sans MS">Features</span>',
    '> Quoted text stays quoted.',
    '',
    '<div style="text-align: center">',
    '',
    '### ~~Old~~ *<span style="color: #7a8291">Title</span>* [link](https://example.com)',
    '',
    '</div>',
    '',
  ].join('\n');
  const plain = applyStylePreset(source, createPreset({ name: 'Plain H2', blockType: 'h2', style: { bold: true } }), { all: true });
  assert.equal(plain.changed, 1);
  assert.equal(plain.body, `## **Features**\n\n> Quoted text stays quoted.\n\n${source.split('\n').slice(3).join('\n')}`);
  const framed = applyStylePreset(source, createPreset({ name: 'Framed H3', blockType: 'h3', style: { font: 'Georgia', quoted: true, centered: true } }), { all: true });
  assert.ok(framed.body.endsWith('> <div style="text-align: center">\n>\n> ### <span style="font-family: Georgia">Old Title [link](https://example.com)</span>\n>\n> </div>\n'), framed.body);
  assert.equal(listPresetBlocks(framed.body).find(block => block.blockType === 'h3').style.quoted, true);
  const bare = applyStylePreset(source, createPreset({ name: 'Bare H3', blockType: 'h3', style: {} }), { all: true });
  assert.ok(bare.body.endsWith('\n### Old Title [link](https://example.com)\n'), bare.body);
});
