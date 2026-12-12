// ==> Section 1 - Per-Tab Bounded Cross-Mode Undo/Redo History Tests <==
import test from 'node:test';
import assert from 'node:assert/strict';
import { TextUndoStack, TabHistoryStore, MAX_HISTORY_STEPS } from '../src/tab-history.js';

test('TextUndoStack coalesces rapid edits, honors forced boundaries, and caps depth at 100 steps', () => {
  const stack = new TextUndoStack({ maxSteps: 100, coalesceMs: 500 });

  assert.equal(stack.record({ content: 'a', selectionStart: 1, selectionEnd: 1 }, 'a'), false);
  assert.equal(stack.record({ content: 'a', selectionStart: 1, selectionEnd: 1 }, 'ab', { now: 1000 }), true);
  assert.equal(stack.record({ content: 'ab', selectionStart: 2, selectionEnd: 2 }, 'abc', { now: 1150 }), true);
  assert.equal(stack.undoStack.length, 1, 'rapid edits within 500ms coalesce onto original snapshot');
  assert.equal(stack.undoStack[0].content, 'a');

  assert.equal(stack.record({ content: 'abc', selectionStart: 3, selectionEnd: 3 }, '**abc**', { force: true, now: 1200 }), true);
  assert.equal(stack.undoStack.length, 2, 'forced programmatic change starts a new undo step');

  assert.equal(stack.record({ content: '**abc**', selectionStart: 7, selectionEnd: 7 }, '**abc**!', { now: 1250 }), true);
  assert.equal(stack.undoStack.length, 3, 'edits after a forced change never coalesce into the forced step');

  const firstUndo = stack.undo({ content: '**abc**!', selectionStart: 8, selectionEnd: 8 });
  assert.equal(firstUndo.content, '**abc**');
  const secondUndo = stack.undo({ content: '**abc**', selectionStart: 7, selectionEnd: 7 });
  assert.equal(secondUndo.content, 'abc');
  assert.equal(stack.redoStack.length, 2);

  // Recording a new edit clears redoStack.
  stack.record({ content: 'abc', selectionStart: 3, selectionEnd: 3 }, 'xyz', { force: true, now: 2000 });
  assert.equal(stack.redoStack.length, 0);

  // Capping at MAX_HISTORY_STEPS (100).
  const capped = new TextUndoStack();
  for (let i = 0; i < MAX_HISTORY_STEPS + 25; i++) {
    capped.record({ content: `s${i}`, selectionStart: 0, selectionEnd: 0 }, `s${i + 1}`, { force: true, now: i * 1000 });
  }
  assert.equal(capped.undoStack.length, MAX_HISTORY_STEPS);
  assert.equal(capped.undoStack[0].content, 's25');
});

test('TextUndoStack syncNativeUndo and syncNativeRedo stay aligned with native editor steps', () => {
  const stack = new TextUndoStack();
  stack.record({ content: 'v0', selectionStart: 0, selectionEnd: 0 }, 'v1', { force: true, now: 100 });
  stack.record({ content: 'v1', selectionStart: 0, selectionEnd: 0 }, 'v2', { force: true, now: 1000 });

  stack.syncNativeUndo('v1', { content: 'v2', selectionStart: 0, selectionEnd: 0 });
  assert.equal(stack.undoStack.length, 1);
  assert.equal(stack.undoStack[0].content, 'v0');
  assert.equal(stack.redoStack.length, 1);
  assert.equal(stack.redoStack[0].content, 'v2');

  const crossModeUndo = stack.undo({ content: 'v1', selectionStart: 0, selectionEnd: 0 });
  assert.equal(crossModeUndo.content, 'v0');
  assert.equal(stack.redoStack.length, 2);
  assert.equal(stack.redo({ content: 'v0', selectionStart: 0, selectionEnd: 0 }).content, 'v1');
  stack.syncNativeRedo('v2', { content: 'v1', selectionStart: 0, selectionEnd: 0 });
  assert.equal(stack.undoStack.length, 2);
  assert.equal(stack.redoStack.length, 0);
});

test('TabHistoryStore isolates per-tab state, invalidates stale Hybrid caches, and frees closed tabs', () => {
  const store = new TabHistoryStore();
  const a = store.get('tab-a');
  const b = store.get('tab-b');
  a.stack.record({ content: 'A0', selectionStart: 0, selectionEnd: 0 }, 'A1', { force: true });
  b.stack.record({ content: 'B0', selectionStart: 0, selectionEnd: 0 }, 'B1', { force: true });
  a.hybrid = { body: 'A1', undoStack: [], redoStack: [], scrollTop: 12 };

  assert.equal(a.stack.undo({ content: 'A1' }).content, 'A0');
  assert.equal(b.stack.undo({ content: 'B1' }).content, 'B0');

  store.clearHybridIfStale('tab-a', 'A1-external');
  assert.equal(a.hybrid, null);

  store.delete('tab-a');
  assert.notEqual(store.get('tab-a'), a);
});
