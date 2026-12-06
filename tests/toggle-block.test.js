import test from 'node:test';
import assert from 'node:assert/strict';
import { sourceToggleTarget } from '../src/toggle-block.js';

test('Ctrl+Enter resolves parent continuations, the innermost callout, and quoted checkboxes', () => {
  for (const [source, caret, marker, replacement] of [
    ['- [ ] Parent\r\n  - [x] Child\r\n\r\n  parent continuation', 'continuation', ' ]', 'x'],
    ['> [!note]+ Title\n> - [ ] Task\n>   continuation', 'continuation', ' ]', 'x'],
    ['> [!note]+ Outer\n> > [!tip]- Inner\n> > Body', 'Body', '- Inner', '+'],
  ]) {
    const edit = sourceToggleTarget(source, source.indexOf(caret));
    assert.equal(edit.from, source.indexOf(marker));
    assert.equal(edit.insert, replacement);
  }
  assert.equal(sourceToggleTarget('~~~md\n- [ ] literal\n~~~', 13), null);
});
