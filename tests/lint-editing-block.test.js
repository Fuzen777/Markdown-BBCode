import test from 'node:test';
import assert from 'node:assert/strict';
import { editingBlocks, ownsOffset } from '../src/lint/lint-editing-block.js';

test('parent continuation lines, nested checkboxes, and quoted siblings belong to distinct editing items', () => {
  for (const quote of ['', '> ']) {
    const lines = ['- [ ] Parent', '  - [x] Child', '', '  Parent continues', '- Sibling'];
    const text = lines.map(line => quote + line).join('\r\n');
    const units = editingBlocks(text, 0);
    const owner = word => units.find(unit => ownsOffset(unit, text.indexOf(word)));
    assert.equal(owner('Parent').item, 0);
    assert.equal(owner('Child').item, 1);
    assert.equal(owner('Parent continues'), owner('Parent'));
    assert.ok(owner('Sibling'));
    assert.notEqual(owner('Sibling'), owner('Parent'));
    assert.notEqual(owner('Sibling'), owner('Child'));
  }
});
