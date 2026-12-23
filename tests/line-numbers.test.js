// ==> Section 1 - Line Numbers Model And Persistence Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  countPrefixLines,
  computeBlockStartLines,
  computeVisualBlockStartLines,
  gutterDigits,
} from '../src/line-numbers.js';
import { segmentMarkdown } from '../src/markdown.js';
import { DocumentStore, normalizeLineNumbers } from '../src/documents.js';
import { backendFixture } from './backend.js';

test('countPrefixLines and gutterDigits handle empty, multi-line, and wide values', () => {
  assert.equal(countPrefixLines(''), 0);
  assert.equal(countPrefixLines(null), 0);
  assert.equal(countPrefixLines('---\ntitle: Test\n---\n\n'), 4);
  assert.equal(countPrefixLines('---\r\ntitle: Test\r\n---\r\n\r\n'), 4);
  assert.equal(gutterDigits(0), 2);
  assert.equal(gutterDigits(9), 2);
  assert.equal(gutterDigits(99), 2);
  assert.equal(gutterDigits(100), 3);
  assert.equal(gutterDigits(1234), 4);
});

test('computeBlockStartLines and computeVisualBlockStartLines track exact 1-based physical offsets including front matter and mixed lists', () => {
  const body = '# Heading\n\nParagraph line 1\nParagraph line 2\n\n- Bullet\n- [ ] Task\n\nClosing';
  const blocks = segmentMarkdown(body);
  assert.deepEqual(computeBlockStartLines(blocks, 0), [1, 2, 3, 5, 6, 8, 9]);
  assert.deepEqual(computeBlockStartLines(blocks, 4), [5, 6, 7, 9, 10, 12, 13]);

  // Visual splits mixed bullet + task list items into separate top-level nodes.
  assert.deepEqual(computeVisualBlockStartLines(body, 0), [1, 3, 6, 7, 9]);
  assert.deepEqual(computeVisualBlockStartLines(body, 4), [5, 7, 10, 11, 13]);

  // Empty documents still report line prefixLines + 1.
  assert.deepEqual(computeVisualBlockStartLines('', 0), [1]);
  assert.deepEqual(computeVisualBlockStartLines('', 3), [4]);
});

test('lineNumbers defaults to false, persists globally, and rejects invalid values without altering preferences', async () => {
  assert.equal(normalizeLineNumbers(undefined), false);
  assert.equal(normalizeLineNumbers('on'), false);
  assert.equal(normalizeLineNumbers(1), false);
  assert.equal(normalizeLineNumbers(true), true);

  const backend = backendFixture();
  const store = new DocumentStore(backend);
  assert.equal(store.lineNumbers, false);
  const initialPrefs = { ...store.preferences };

  store.lineNumbers = normalizeLineNumbers(true);
  await store.persist();
  const saved = await backend.loadSession();
  assert.equal(saved.lineNumbers, true);
  assert.deepEqual(saved.preferences, initialPrefs);

  const restored = new DocumentStore(backend);
  await restored.restore();
  assert.equal(restored.lineNumbers, true);
  assert.deepEqual(restored.preferences, initialPrefs);

  await backend.saveSession({ ...saved, lineNumbers: 'yes' });
  const fallbackStore = new DocumentStore(backend);
  await fallbackStore.restore();
  assert.equal(fallbackStore.lineNumbers, false);
});
