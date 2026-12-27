import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FILE_ASSOCIATION_IDS, normalizeFileAssociations } from '../src/documents.js';

test('normalizeFileAssociations enforces opt-in empty default, deduplicates, lowercases, and filters', () => {
  assert.deepEqual(FILE_ASSOCIATION_IDS, ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt']);
  assert.deepEqual(normalizeFileAssociations(undefined), []);
  assert.deepEqual(normalizeFileAssociations(null), []);
  assert.deepEqual(normalizeFileAssociations('not-array'), []);
  assert.deepEqual(normalizeFileAssociations(['.MD', '.txt', '.md', '.exe', '  .mdbbcode  ', 42]), ['.md', '.mdbbcode', '.txt']);
});
