// ==> Section 1 - Properties Panel Model <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { readDocumentSource, readLintDisableProperty, withLintDisableProperty } from '../src/document-format.js';
import { FrontMatter, canConvert, convertValue, splitFrontMatter } from '../src/properties/properties-model.js';
import { normalizePropertiesPanel, propertiesPanelCollapsed } from '../src/documents.js';

const SOURCE = [
  '---',
  '# Leading comment',
  'title: "Hello"  # inline',
  'tags: [alpha, beta]',
  'draft: false',
  'rating: 4.5',
  'created: 2024-01-05',
  'updated: 2024-01-05 10:30',
  'author:',
  '  name: Ana',
  '  links: [a, b]',
  'anchored: &ref value',
  'blocks:',
  '  - { a: 1 }',
  'empty:',
  '---',
  '',
  '# Body',
  '',
].join('\n');

function model(source = SOURCE) {
  const parsed = readDocumentSource(source);
  return { parsed, frontMatter: new FrontMatter(parsed.prefix, { body: parsed.body }) };
}

test('untouched front matter is returned byte for byte', () => {
  const { parsed, frontMatter } = model();
  assert.equal(frontMatter.toPrefix(), parsed.prefix);
  const crlf = SOURCE.replace(/\n/g, '\r\n');
  const crlfModel = model(crlf);
  assert.equal(crlfModel.frontMatter.toPrefix(), crlfModel.parsed.prefix);
});

test('types are inferred from values', () => {
  const types = Object.fromEntries(model().frontMatter.entries().map(entry => [entry.key, entry.type]));
  assert.deepEqual(types, {
    title: 'text', tags: 'list', draft: 'checkbox', rating: 'number', created: 'date', updated: 'datetime',
    author: 'object', anchored: 'yaml', blocks: 'yaml', empty: 'text',
  });
  assert.deepEqual(model().frontMatter.entries(['author']).map(entry => [entry.key, entry.type]), [['name', 'text'], ['links', 'list']]);
});

test('edits keep comments, order and untouched styles', () => {
  const { parsed, frontMatter } = model();
  frontMatter.setValue(['title'], 'Hello: World');
  frontMatter.setValue(['tags'], ['alpha', 'beta', 'gamma']);
  frontMatter.setValue(['author', 'name'], 'Bea');
  const prefix = frontMatter.toPrefix();
  assert.match(prefix, /^---\n# Leading comment\ntitle: "Hello: World" # inline\ntags:\n {2}- alpha\n {2}- beta\n {2}- gamma\n/);
  assert.match(prefix, /author:\n {2}name: Bea\n {2}links: \[a, b\]\n/);
  assert.match(prefix, /anchored: &ref value\n/);
  assert.match(prefix, /empty:\n---\n\n$/);
  // The new prefix still reads back with the same body.
  assert.equal(readDocumentSource(prefix + parsed.body).body, parsed.body);
});

test('rename, add, move and remove keep keys unique and in place', () => {
  const { frontMatter } = model();
  frontMatter.rename(['title'], 'name');
  assert.equal(frontMatter.entries()[0].key, 'name');
  assert.throws(() => frontMatter.rename(['name'], 'tags'), /already exists/);
  assert.throws(() => frontMatter.add([], '  '), /cannot be empty/);
  frontMatter.add([], 'status', null);
  frontMatter.add(['author'], 'email');
  frontMatter.move([], frontMatter.count() - 1, 0);
  assert.deepEqual(frontMatter.entries().slice(0, 2).map(entry => entry.key), ['status', 'name']);
  assert.deepEqual(frontMatter.entries(['author']).map(entry => entry.key), ['name', 'links', 'email']);
  frontMatter.remove(['author', 'links']);
  assert.match(frontMatter.toPrefix(), /^---\nstatus:\n# Leading comment\nname: "Hello" # inline\n/);
  assert.match(frontMatter.toPrefix(), /author:\n {2}name: Ana\n {2}email:\n/);
});

test('removing every property drops the block and a new block is created cleanly', () => {
  const { frontMatter } = model('---\nonly: one\n---\n\nText\n');
  frontMatter.remove(['only']);
  assert.equal(frontMatter.toPrefix(), '');

  const fresh = new FrontMatter('', { body: '# Title\n' });
  fresh.add([], 'tags', ['a']);
  assert.equal(fresh.toPrefix(), '---\ntags:\n  - a\n---\n');
  assert.equal(readDocumentSource(`${fresh.toPrefix()}# Title\n`).body, '# Title\n');

  // A body starting with a blank line keeps it: the closing line absorbs one newline.
  const spaced = new FrontMatter('', { body: '\nText\r\n', newline: '\r\n' });
  spaced.add([], 'a', 1);
  assert.equal(spaced.toPrefix(), '---\r\na: 1\r\n---\r\n\r\n');
  assert.equal(readDocumentSource(`${spaced.toPrefix()}\nText\r\n`).body, '\nText\r\n');
});

test('raw YAML values and BOM documents round-trip', () => {
  const { frontMatter } = model();
  assert.equal(frontMatter.entries().find(entry => entry.key === 'blocks').yaml, '- {a: 1}');
  frontMatter.setYaml(['blocks'], '- a: 1\n- b: 2');
  assert.match(frontMatter.toPrefix(), /blocks:\n {2}- a: 1\n {2}- b: 2\n/);
  assert.throws(() => frontMatter.setYaml(['blocks'], 'a: [1'), /./);

  const bomSource = '﻿---\r\na: 1\r\n---\r\nBody';
  const parsed = readDocumentSource(bomSource);
  assert.equal(splitFrontMatter(parsed.prefix).bom, '﻿');
  const withBom = new FrontMatter(parsed.prefix, { body: parsed.body });
  withBom.setValue(['a'], 2);
  assert.equal(withBom.toPrefix(), '﻿---\r\na: 2\r\n---\r\n');
});

test('type conversions keep meaning or refuse to lose data', () => {
  assert.equal(convertValue('12', 'text', 'number'), 12);
  assert.equal(convertValue('abc', 'text', 'number'), null);
  assert.equal(convertValue('yes', 'text', 'checkbox'), true);
  assert.equal(convertValue('2024-01-05', 'text', 'datetime'), '2024-01-05T00:00');
  assert.equal(convertValue('2024-01-05 10:30', 'datetime', 'date'), '2024-01-05');
  assert.deepEqual(convertValue('solo', 'text', 'list'), ['solo']);
  assert.equal(convertValue(['a', 'b'], 'list', 'text'), 'a, b');
  assert.equal(canConvert(['a', 'b'], 'list', 'number'), false);
  assert.equal(canConvert({ a: 1 }, 'object', 'text'), false);
  assert.equal(canConvert({}, 'object', 'text'), true);
  assert.equal(canConvert('x', 'text', 'object'), false);
  assert.equal(canConvert(null, 'text', 'object'), true);
});

test('panel behaviour settings normalize and resolve the collapsed state', () => {
  assert.deepEqual(normalizePropertiesPanel(undefined), { behavior: 'remember', collapsed: false });
  assert.deepEqual(normalizePropertiesPanel({ behavior: 'bogus', collapsed: 'yes' }), { behavior: 'remember', collapsed: false });
  assert.equal(propertiesPanelCollapsed({ behavior: 'remember', collapsed: true }), true);
  assert.equal(propertiesPanelCollapsed({ behavior: 'expanded', collapsed: true }), false);
  assert.equal(propertiesPanelCollapsed({ behavior: 'collapsed', collapsed: false }), true);
});

test('bbcodeFormatState and setBBCodeFormat handle Nexus, Steam, Off and legacy headers cleanly', () => {
  const fresh = new FrontMatter('', { body: '# Guide\n' });
  assert.deepEqual(fresh.bbcodeFormatState(true), { value: null, unsupported: null, sourceKey: null });
  fresh.setBBCodeFormat('steam', { isMdbbcode: true });
  assert.equal(fresh.toPrefix(), '---\nbbcodeFormat: steam\n---\n');
  assert.deepEqual(fresh.bbcodeFormatState(true), { value: 'steam', unsupported: null, sourceKey: 'bbcodeFormat' });
  fresh.setBBCodeFormat('nexus', { isMdbbcode: true });
  assert.equal(fresh.toPrefix(), '---\nbbcodeFormat: nexus\n---\n');
  fresh.setBBCodeFormat(null, { isMdbbcode: true });
  assert.equal(fresh.toPrefix(), '');

  const legacy = model('---\nformat: mdbbcode\nversion: 1\ntarget: steam\nauthor: Alex\n---\n\nBody\n').frontMatter;
  assert.deepEqual(legacy.bbcodeFormatState(true), { value: 'steam', unsupported: null, sourceKey: 'target' });
  legacy.setBBCodeFormat('nexus', { isMdbbcode: true });
  assert.match(legacy.toPrefix(), /bbcodeFormat: nexus/);
  assert.doesNotMatch(legacy.toPrefix(), /^target:/m);
  assert.match(legacy.toPrefix(), /author: Alex/);
  legacy.setBBCodeFormat(null, { isMdbbcode: true });
  assert.doesNotMatch(legacy.toPrefix(), /bbcodeFormat|target/);
  assert.match(legacy.toPrefix(), /author: Alex/);
});

test('lintDisable property helpers and FrontMatter add, deduplicate, and remove disabled rule lists', () => {
  const plain = '# Title\n\nBody\n';
  assert.deepEqual(readLintDisableProperty(plain), []);
  const added = withLintDisableProperty(plain, ['md009', 'MD013', 'md009']);
  assert.deepEqual(readLintDisableProperty(added), ['MD009', 'MD013']);
  assert.equal(withLintDisableProperty(added, []), plain);

  const { frontMatter } = model('---\ntitle: Test\nlintDisable: [MD009]\n---\n\nBody\n');
  assert.deepEqual(frontMatter.lintDisableRules(), ['MD009']);
  frontMatter.setLintDisableRules(['MD009', 'md033']);
  assert.deepEqual(frontMatter.lintDisableRules(), ['MD009', 'MD033']);
  frontMatter.setLintDisableRules([]);
  assert.deepEqual(frontMatter.lintDisableRules(), []);
  assert.doesNotMatch(frontMatter.toPrefix(), /lintDisable/);
  assert.match(frontMatter.toPrefix(), /title: Test/);
});

test('FrontMatter syncToTargets and setSyncToTargets round-trip string, list, objects, and removal', () => {
  const fresh = new FrontMatter('', { body: '# Mod\n' });
  assert.deepEqual(fresh.syncToTargets(), []);
  fresh.setSyncToTargets([{ path: '.txt', format: 'bbcode' }]);
  assert.equal(fresh.toPrefix(), '---\nsyncTo: .txt\n---\n');
  assert.deepEqual(fresh.syncToTargets(), [{ path: '.txt', format: 'bbcode', invalidFormat: null }]);

  fresh.setSyncToTargets([
    { path: '.txt', format: 'bbcode' },
    { path: 'other.bbcode', format: 'bbcode' },
  ]);
  assert.equal(fresh.toPrefix(), '---\nsyncTo:\n  - .txt\n  - other.bbcode\n---\n');

  fresh.setSyncToTargets([
    { path: '.txt', format: 'bbcode' },
    { path: 'plain.txt', format: 'plain' },
  ]);
  assert.deepEqual(fresh.syncToTargets(), [
    { path: '.txt', format: 'bbcode', invalidFormat: null },
    { path: 'plain.txt', format: 'plain', invalidFormat: null },
  ]);

  const { frontMatter } = model('---\n# Keep comment\ntitle: Guide\nsyncTo: .txt\n---\n\nBody\n');
  frontMatter.setSyncToTargets([]);
  assert.match(frontMatter.toPrefix(), /# Keep comment/);
  assert.match(frontMatter.toPrefix(), /title: Guide/);
  assert.doesNotMatch(frontMatter.toPrefix(), /syncTo/);
});

