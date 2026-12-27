// ==> Section 1 - Mermaid Blocks <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMarkdown, serializeMarkdown } from '../src/markdown.js';
import { documentToBBCodeWithWarnings } from '../src/document-format.js';
import { bbcodeProblems } from '../src/lint/bbcode-lint.js';
import { MERMAID_WARNING, isMermaidBlock } from '../src/mermaid.js';

const source = '```mermaid\nflowchart LR\n  A[One] --> B\n\n  %% note\n```\n';

test('mermaid blocks keep their source and export as code with a warning', () => {
  const model = parseMarkdown(source);
  assert.equal(isMermaidBlock(model.content[0]), true);
  assert.equal(serializeMarkdown(model).trim(), source.trim());
  for (const target of ['nexus', 'steam']) {
    const result = documentToBBCodeWithWarnings(source, false, target);
    assert.match(result.bbcode, /^\[code\]flowchart LR\n[^]*\[\/code\]\s*$/);
    assert.deepEqual([...result.warnings], [MERMAID_WARNING]);
  }
  assert.equal(bbcodeProblems(source, null, 'nexus').problems[0].code, 'BB-NEXUS-MERMAID');
  assert.deepEqual([...documentToBBCodeWithWarnings('```js\n1\n```\n', false, 'nexus').warnings], []);
});
