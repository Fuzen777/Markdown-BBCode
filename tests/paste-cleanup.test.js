// ==> Section 1 - Paste Source Detection <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPasteSource, vscodeCodeLanguage } from '../src/paste-cleanup.js';

test('the app that rich text came from is recognized', () => {
  const samples = {
    'google-docs': '<b style="font-weight:normal;" id="docs-internal-guid-1a2b"><p>x</p></b>',
    'google-sheets': '<google-sheets-html-origin><table></table></google-sheets-html-origin>',
    word: '<html xmlns:o="urn:schemas-microsoft-com:office:office"><p class=MsoNormal>x</p></html>',
    notion: '<!-- notionvc: 12 --><p>x</p>',
    slack: '<b data-stringify-type="bold">x</b>',
    github: '<div class="markdown-heading"><h2>x</h2></div>',
    gmail: '<div class="gmail_default">x</div>',
    'apple-notes': '<meta name="Generator" content="Cocoa HTML Writer"><p class="p1">x</p>',
    vscode: '<div style="color: #ccc;font-family: Consolas, monospace;font-size: 14px;white-space: pre;"><div>x</div></div>',
  };
  for (const [source, html] of Object.entries(samples)) assert.equal(detectPasteSource(html), source);
  assert.equal(detectPasteSource('<p>Any page</p>'), null);
  assert.equal(detectPasteSource('<p data-pm-slice="1 1 []" class="MsoNormal">x</p>'), null);
});

test('VS Code names the language of copied code, not of prose', () => {
  const clipboard = mode => ({ getData: type => (type === 'vscode-editor-data' ? JSON.stringify({ mode }) : '') });
  assert.equal(vscodeCodeLanguage(clipboard('rust')), 'rust');
  assert.equal(vscodeCodeLanguage(clipboard('markdown')), null);
  assert.equal(vscodeCodeLanguage({ getData: () => '' }), null);
});
