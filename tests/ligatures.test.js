// ==> Section 1 - Typographic Ligatures Engine Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LIGATURE_RULES,
  normalizeLigaturesMode,
  matchLigatureAtEnd,
  findLigatureMatchesInPlainText,
  isMarkdownLigatureExcludedAt,
  findLigatureMatchesInMarkdown,
} from '../src/ligatures.js';

test('normalizeLigaturesMode defaults to aesthetic and validates supported modes', () => {
  assert.equal(normalizeLigaturesMode(undefined), 'aesthetic');
  assert.equal(normalizeLigaturesMode('invalid'), 'aesthetic');
  assert.equal(normalizeLigaturesMode('off'), 'off');
  assert.equal(normalizeLigaturesMode('replace'), 'replace');
  assert.equal(normalizeLigaturesMode('aesthetic'), 'aesthetic');
});

test('all 19 default typographic ligature rules and chained extensions match as expected', () => {
  assert.equal(DEFAULT_LIGATURE_RULES.length, 19);
  for (const { match, out } of DEFAULT_LIGATURE_RULES) {
    const res = matchLigatureAtEnd(`text ${match}`);
    assert.ok(res, `expected match for ${match}`);
    assert.equal(res.out, out);
  }

  // Chained typing matches and preserves original ASCII sequence for Backspace undo:
  // -- -> – , then typing > gives –> -> → (orig -->)
  assert.deepEqual(matchLigatureAtEnd('a –>'), { match: '–>', out: '→', orig: '-->' });
  // <- -> ← , then typing > gives ←> -> ↔ (orig <->)
  assert.deepEqual(matchLigatureAtEnd('a ←>'), { match: '←>', out: '↔', orig: '<->' });
  // <= -> ≤ , then typing > gives ≤> -> ⇔ (orig <=>)
  assert.deepEqual(matchLigatureAtEnd('a ≤>'), { match: '≤>', out: '⇔', orig: '<=>' });
  // -- -> – , then typing - gives –- -> — (orig ---)
  assert.deepEqual(matchLigatureAtEnd('a –-'), { match: '–-', out: '—', orig: '---' });

  // Escaped sequences and line-start horizontal rule candidates stay raw
  assert.equal(matchLigatureAtEnd('\\->'), null);
  assert.equal(matchLigatureAtEnd('--'), null);
  assert.equal(matchLigatureAtEnd('---'), null);
  assert.equal(matchLigatureAtEnd('  –-'), null);
  assert.equal(matchLigatureAtEnd('foo --')?.out, '–');
});

test('findLigatureMatchesInPlainText picks longest non-overlapping matches and skips URLs and escapes', () => {
  const sample = 'A --> B <-> C <=> D --- E ... F != G <= H >= I +- J ~= K |x L |/ M (c) (r) (tm)';
  const hits = findLigatureMatchesInPlainText(sample);
  assert.deepEqual(hits.map(h => h.out), ['→', '↔', '⇔', '—', '…', '≠', '≤', '≥', '±', '≈', '×', '÷', '©', '®', '™']);

  assert.deepEqual(findLigatureMatchesInPlainText('See https://example.com/a--b->c and \\-> literal'), []);
  assert.deepEqual(findLigatureMatchesInPlainText('---', { excludeLineStartDivider: true }), []);
});

test('findLigatureMatchesInMarkdown excludes frontmatter, code blocks, inline code, HTML comments/tags, URLs, HR, and GFM table structures', () => {
  const md = [
    '---',
    'title: a -> b',
    '---',
    '',
    '<!-- html comment with -> and -- -->',
    '',
    'Prose -> works and != matches.',
    '',
    '`inline -> code` outside => ok',
    '',
    '```js',
    'const x = a !== b && c => d;',
    '```',
    '',
    'See [label](https://example.com/a--b->c) and [[Folder/Page--1]].',
    '',
    '| Col 1 | Col 2 |',
    '| --- | --- |',
    '|x|/|',
    '',
    '---',
  ].join('\n');

  const hits = findLigatureMatchesInMarkdown(md);
  assert.deepEqual(hits.map(h => h.match), ['->', '!=', '=>']);
  assert.equal(isMarkdownLigatureExcludedAt(md, md.indexOf('html comment')), true);
  assert.equal(isMarkdownLigatureExcludedAt(md, md.indexOf('const x')), true);
});
