// ==> Section 1 - Math <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, serializeMarkdown, segmentMarkdown, stripMarkdownFormatting, parsePastedMarkdown } from '../src/markdown.js';
import { documentToBBCodeWithWarnings } from '../src/document-format.js';
import { bbcodeProblems } from '../src/lint/bbcode-lint.js';

const equations = source => {
  const found = [];
  const walk = node => { if (/^math/.test(node.type)) found.push([node.type, node.attrs.raw]); node.content?.forEach(walk); };
  walk(parseMarkdown(source));
  return found;
};
const roundTrips = source => assert.equal(serializeMarkdown(parseMarkdown(source)).trim(), source.trim(), source);

test('$…$ and $$…$$ are equations that round-trip exactly', () => {
  assert.deepEqual(equations('The $n$th of $a_1 * b_2 * c$ and $\\$5$.'), [['mathInline', '$n$'], ['mathInline', '$a_1 * b_2 * c$'], ['mathInline', '$\\$5$']]);
  assert.deepEqual(equations('$2x+1$ is $$y$$ here'), [['mathInline', '$2x+1$'], ['mathInline', '$$y$$']]);
  assert.deepEqual(equations('$$E = mc^2$$'), [['mathBlock', '$$E = mc^2$$']]);
  for (const source of [
    'The $n$th of $a_1 * b_2 * c$', '**bold $x$ text**', '# Title $x^2$', '| A   | B   |\n| --- | --- |\n| $x$ | y   |',
    '$$\n\\begin{aligned}\n a &= b \\\\\n c &= d\n\\end{aligned}\n$$', 'Text\n$$\nx\n$$\nmore', 'Text\n\n$$x$$\n\nmore', '- item\n  $$\n  x\n  $$', '> $$\n> x\n> $$',
  ]) roundTrips(source);
  assert.deepEqual(segmentMarkdown('Text\n$$\nx\n$$\nmore\n').map(block => block.raw).join(''), 'Text\n$$\nx\n$$\nmore\n');
});

test('prices, variables, code and escapes are not equations', () => {
  for (const source of ['$5 and $10', 'It costs $5, or 10$ there', 'from $5/$10 to US$5', '5$, 10$', '$HOME/bin:$PATH', '`$x$`', 'a $ b $ c', '$$$ great $$$', '$x', '$$\n\nx\n\n$$']) {
    assert.deepEqual(equations(source), [], source);
    roundTrips(source);
  }
  const literal = parseMarkdown('\\$x\\$ stays');
  assert.equal(literal.content[0].content[0].text, '$x$ stays');
  assert.deepEqual(equations(serializeMarkdown(literal)), []);
});

test('exports and plain text keep the expression, with a warning', () => {
  for (const [target, name] of [['nexus', 'Nexus'], ['steam', 'Steam']]) {
    const result = documentToBBCodeWithWarnings('Let $x$ be\n\n$$\ny\n$$\n', false, target);
    assert.equal(result.bbcode.trim(), 'Let $x$ be\n\n$$\ny\n$$');
    assert.deepEqual([...result.warnings], [`Math has no ${name} tag; the expression was kept as text.`]);
  }
  assert.equal(bbcodeProblems('Let $x$ be\n', null, 'nexus').problems[0].code, 'BB-NEXUS-MATH');
  assert.equal(stripMarkdownFormatting('**Let** $x$ be'), 'Let $x$ be');
  assert.ok(parsePastedMarkdown('The value $x^2$ is'));
  assert.equal(parsePastedMarkdown('Pay $5 and $10'), null);
});
