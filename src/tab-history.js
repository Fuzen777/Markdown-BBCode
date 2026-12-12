// ==> Section 1 - Per-Tab Bounded In-Memory Undo/Redo History (Node-safe) <==
export const MAX_HISTORY_STEPS = 100;
export const COALESCE_WINDOW_MS = 500;

function trimStack(stack, maxSteps) {
  while (stack.length > maxSteps) stack.shift();
}

function cloneSnapshot(snapshot) {
  if (!snapshot || typeof snapshot.content !== 'string') return null;
  return {
    content: snapshot.content,
    selectionStart: Number.isInteger(snapshot.selectionStart) ? snapshot.selectionStart : 0,
    selectionEnd: Number.isInteger(snapshot.selectionEnd) ? snapshot.selectionEnd : 0,
    scrollTop: Number.isFinite(snapshot.scrollTop) ? snapshot.scrollTop : 0,
  };
}

/**
 * Bounded per-tab snapshot undo/redo stack with typing-burst coalescing and native stack sync.
 */
export class TextUndoStack {
  constructor({ maxSteps = MAX_HISTORY_STEPS, coalesceMs = COALESCE_WINDOW_MS } = {}) {
    this.maxSteps = maxSteps;
    this.coalesceMs = coalesceMs;
    this.undoStack = [];
    this.redoStack = [];
    this.lastRecordedAt = 0;
    this.lastCoalescable = false;
  }

  canUndo() { return this.undoStack.length > 0; }
  canRedo() { return this.redoStack.length > 0; }

  breakCoalescing() {
    this.lastCoalescable = false;
  }

  clear() {
    this.undoStack = [];
    this.redoStack = [];
    this.lastRecordedAt = 0;
    this.lastCoalescable = false;
  }

  record(beforeSnapshot, afterContent, { force = false, now = Date.now() } = {}) {
    const cleanBefore = cloneSnapshot(beforeSnapshot);
    if (!cleanBefore || cleanBefore.content === afterContent) return false;
    this.redoStack = [];
    if (!force && this.lastCoalescable && this.undoStack.length && (now - this.lastRecordedAt) <= this.coalesceMs) {
      this.lastRecordedAt = now;
      return true;
    }
    this.undoStack.push(cleanBefore);
    trimStack(this.undoStack, this.maxSteps);
    this.lastRecordedAt = now;
    this.lastCoalescable = !force;
    return true;
  }

  undo(currentSnapshot) {
    if (!this.undoStack.length) return null;
    const target = this.undoStack.pop();
    const cleanCurrent = cloneSnapshot(currentSnapshot);
    if (cleanCurrent) {
      this.redoStack.push(cleanCurrent);
      trimStack(this.redoStack, this.maxSteps);
    }
    this.lastCoalescable = false;
    return target;
  }

  redo(currentSnapshot) {
    if (!this.redoStack.length) return null;
    const target = this.redoStack.pop();
    const cleanCurrent = cloneSnapshot(currentSnapshot);
    if (cleanCurrent) {
      this.undoStack.push(cleanCurrent);
      trimStack(this.undoStack, this.maxSteps);
    }
    this.lastCoalescable = false;
    return target;
  }

  syncNativeUndo(afterContent, beforeSnapshot) {
    this.lastCoalescable = false;
    const cleanBefore = cloneSnapshot(beforeSnapshot);
    if (cleanBefore) {
      this.redoStack.push(cleanBefore);
      trimStack(this.redoStack, this.maxSteps);
    }
    if (this.undoStack.length && this.undoStack.at(-1).content === afterContent) {
      this.undoStack.pop();
    }
  }

  syncNativeRedo(afterContent, beforeSnapshot) {
    this.lastCoalescable = false;
    const cleanBefore = cloneSnapshot(beforeSnapshot);
    if (cleanBefore) {
      this.undoStack.push(cleanBefore);
      trimStack(this.undoStack, this.maxSteps);
    }
    if (this.redoStack.length && this.redoStack.at(-1).content === afterContent) {
      this.redoStack.pop();
    }
  }
}

/**
 * In-memory per-document undo store keyed by document ID. Never serialized to session.json.
 */
export class TabHistoryStore {
  constructor() {
    this.entries = new Map();
  }

  get(docId) {
    if (!docId) return null;
    if (!this.entries.has(docId)) {
      this.entries.set(docId, {
        stack: new TextUndoStack(),
        hybrid: null,
        scrollByMode: {},
      });
    }
    return this.entries.get(docId);
  }

  delete(docId) {
    if (docId) this.entries.delete(docId);
  }

  clearHybridIfStale(docId, body) {
    const entry = docId ? this.entries.get(docId) : null;
    if (entry?.hybrid && entry.hybrid.body !== body) entry.hybrid = null;
  }
}
