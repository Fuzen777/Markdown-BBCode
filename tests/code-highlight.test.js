// ==> Section 1 - Lazy Code Syntax Highlighting Grammar & Guardrail Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_HIGHLIGHT_BYTES,
  normalizeCodeLanguage,
  tokenizeCode,
} from '../src/code-highlight.js';

function assertValidTokens(code, tokens) {
  let lastEnd = 0;
  for (const tok of tokens) {
    assert.ok(Number.isInteger(tok.from) && tok.from >= lastEnd, `non-overlapping start: ${tok.from} >= ${lastEnd}`);
    assert.ok(Number.isInteger(tok.to) && tok.to > tok.from && tok.to <= code.length, `in-bounds token end: ${tok.to}`);
    assert.ok(tok.type && typeof tok.type === 'string');
    lastEnd = tok.to;
  }
}

test('normalizeCodeLanguage maps supported aliases and rejects unknown or empty labels', () => {
  assert.equal(normalizeCodeLanguage('js'), 'javascript');
  assert.equal(normalizeCodeLanguage('TSX'), 'typescript');
  assert.equal(normalizeCodeLanguage('py'), 'python');
  assert.equal(normalizeCodeLanguage('ps1'), 'powershell');
  assert.equal(normalizeCodeLanguage('psc'), 'papyrus');
  assert.equal(normalizeCodeLanguage('c++'), 'cpp');
  assert.equal(normalizeCodeLanguage('rs'), 'rust');
  assert.equal(normalizeCodeLanguage('yml'), 'yaml');
  assert.equal(normalizeCodeLanguage('bbcode'), 'bbcode');
  assert.equal(normalizeCodeLanguage('bb'), 'bbcode');
  assert.equal(normalizeCodeLanguage('bat'), 'batch');
  assert.equal(normalizeCodeLanguage(''), null);
  assert.equal(normalizeCodeLanguage('plaintext'), null);
  assert.equal(normalizeCodeLanguage('unknownlang'), null);
});

test('tokenizeCode highlights all codeLanguages families plus bbcode, diff, and batch safely', () => {
  const samples = [
    ['javascript', 'const greet = name => `hi ${name}`; // note\nif (greet) return 42;', ['keyword', 'string', 'comment', 'number']],
    ['typescript', 'interface User { id: number; }\nconst active: boolean = true;', ['keyword', 'type']],
    ['python', '@cache\ndef load(path: str):\n    # read\n    return "ok"', ['meta', 'keyword', 'function', 'comment', 'string']],
    ['rust', 'fn main() -> Result<i32, String> {\n    let count = 10;\n    Ok(count)\n}', ['keyword', 'function', 'type', 'number']],
    ['papyrus', 'Scriptname TestMod extends Quest\n; comment\nEvent OnInit()\nEndEvent', ['keyword', 'type', 'comment']],
    ['lua', 'local t = { 1, 2 } -- hi\nfunction run() return true end', ['keyword', 'number', 'comment', 'function']],
    ['bbcode', '[b]Bold[/b] [color=#ff0000]Red[/color] [url=https://a.b]Link[/url]\n[*] Item', ['tag', 'attr', 'keyword']],
    ['json', '{\n  "enabled": true,\n  "count": 3,\n  "name": "mod"\n}', ['property', 'keyword', 'number', 'string']],
    ['yaml', '---\ntitle: Guide\ncount: 2 # items', ['meta', 'property', 'string', 'number', 'comment']],
    ['ini', '[General]\nbEnabled=1 ; flag', ['tag', 'property', 'number', 'comment']],
    ['toml', '[package]\nname = "app"\nversion = 1', ['tag', 'property', 'string', 'number']],
    ['html', '<!-- tip --><div class="card">Hi</div>', ['comment', 'tag', 'attr', 'string']],
    ['css', '/* card */\n.box { color: #b45309 !important; }', ['comment', 'property', 'number', 'keyword']],
    ['sql', 'SELECT id, name FROM mods WHERE active = 1 -- check', ['keyword', 'number', 'comment']],
    ['bash', 'if [ -n "$HOME" ]; then echo "ok"; fi # done', ['keyword', 'string', 'comment']],
    ['powershell', 'param($Name)\nif ($true) { "hi" }', ['keyword', 'variable', 'string']],
    ['batch', '@echo off\nREM startup\nset FOO=%BAR%\n:loop', ['comment', 'keyword', 'variable', 'meta']],
    ['diff', '--- a/file.js\n+++ b/file.js\n@@ -1,2 +1,2 @@\n-old\n+new', ['meta', 'diff-hunk', 'diff-del', 'diff-add']],
    ['c', '#include <stdio.h>\nint main(void) { return 0; }', ['meta', 'type', 'function', 'keyword', 'number']],
    ['cpp', 'const std::vector<int> nums = { 1 }; // cpp', ['type', 'keyword', 'number', 'comment']],
    ['csharp', 'public class Mod { public string Name { get; set; } }', ['keyword', 'type']],
    ['markdown', '# Title\n\nSee [Guide](guide.md) and **bold**', ['keyword', 'tag']],
    ['xml', '<config version="1.0"><item /></config>', ['tag', 'attr', 'string']],
  ];

  for (const [lang, snippet, expectedTypes] of samples) {
    const tokens = tokenizeCode(snippet, lang);
    assertValidTokens(snippet, tokens);
    const found = new Set(tokens.map(t => t.type));
    for (const type of expectedTypes) {
      assert.ok(found.has(type), `${lang} should emit ${type}, got [${[...found].join(', ')}]`);
    }
  }
});

test('tokenizeCode skips unlabeled, unsupported, and oversized >50 KB blocks', () => {
  assert.deepEqual(tokenizeCode('const x = 1;', ''), []);
  assert.deepEqual(tokenizeCode('const x = 1;', null), []);
  assert.deepEqual(tokenizeCode('const x = 1;', 'unsupported-lang'), []);
  const huge = 'const x = 1;\n'.repeat(Math.ceil((MAX_HIGHLIGHT_BYTES + 100) / 13));
  assert.ok(huge.length > MAX_HIGHLIGHT_BYTES);
  assert.deepEqual(tokenizeCode(huge, 'javascript'), []);
});
