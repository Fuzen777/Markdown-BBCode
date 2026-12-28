// ==> Section 1 - Source Mode's Editor: One CodeMirror View Over The Whole File <==
// SourceField offers the text and selection the way a text field does (offsets count a line break as
// one character), so the rest of the app never depends on CodeMirror. The view exists only while
// Source is shown. Undo lives in src/tab-history.js, not here.
import { Annotation, Compartment, EditorSelection, EditorState, Prec, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration, EditorView, ViewPlugin, crosshairCursor, drawSelection, highlightActiveLine, highlightActiveLineGutter, keymap, lineNumbers, rectangularSelection,
} from '@codemirror/view';
import { addCursorAbove, addCursorBelow, insertNewline, selectAll, simplifySelection, standardKeymap } from '@codemirror/commands';
import { bracketMatching, codeFolding, foldCode, foldGutter, HighlightStyle, syntaxHighlighting, unfoldCode } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { tags } from '@lezer/highlight';
import { createIcon } from './icons.js';
import { searchSliceClasses, splitMatchRanges } from './find-replace.js';
import { frontMatterSyntax, hangingIndentWidth } from './source-syntax.js';

const fromApp = Annotation.define();
const setSearch = StateEffect.define();

const searchField = StateField.define({
  create: () => Decoration.none,
  update(decorations, transaction) {
    for (const effect of transaction.effects) if (effect.is(setSearch)) return effect.value;
    return transaction.docChanged ? decorations.map(transaction.changes) : decorations;
  },
  provide: field => EditorView.decorations.from(field),
});

const highlightStyle = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--signature-text)', fontWeight: '600' },
  { tag: tags.strong, fontWeight: '700' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through' },
  { tag: tags.monospace, color: 'var(--tok-string)' },
  { tag: tags.link, color: 'var(--tok-attr)' },
  { tag: tags.url, color: 'var(--muted)' },
  { tag: tags.quote, color: 'var(--text-secondary, var(--muted))' },
  { tag: [tags.processingInstruction, tags.contentSeparator, tags.labelName, tags.comment], color: 'var(--muted)' },
  { tag: [tags.tagName, tags.angleBracket], color: 'var(--tok-tag)' },
  { tag: tags.attributeName, color: 'var(--tok-attr)' },
  { tag: tags.attributeValue, color: 'var(--tok-string)' },
  { tag: tags.propertyName, color: 'var(--tok-property)' },
  { tag: tags.atom, color: 'var(--tok-number)' },
]);

// Wrapped rows of list items, quotes and tables line up with the text after their marker.
const hangingIndents = ViewPlugin.fromClass(class {
  constructor(view) { this.decorations = this.build(view); }
  update(update) { if (update.docChanged || update.viewportChanged) this.decorations = this.build(update.view); }
  build(view) {
    const ranges = [];
    for (const { from, to } of view.visibleRanges) {
      for (let at = from; at <= to;) {
        const line = view.state.doc.lineAt(at);
        const width = line.length > 1000 ? 0 : hangingIndentWidth(line.text);
        if (width) ranges.push(Decoration.line({ class: 'source-hanging', attributes: { style: `--hang: ${width}ch` } }).range(line.from));
        at = line.to + 1;
      }
    }
    return Decoration.set(ranges, true);
  }
}, { decorations: plugin => plugin.decorations });

function foldMarker(open) {
  const marker = document.createElement('span');
  marker.className = `source-fold${open ? '' : ' closed'}`;
  marker.append(createIcon('expand_more'));
  marker.dataset.tooltip = open ? 'Fold' : 'Unfold';
  return marker;
}

function foldPlaceholder(view, onclick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'source-fold-placeholder';
  button.textContent = '…';
  button.setAttribute('aria-label', 'Unfold');
  button.dataset.tooltip = 'Unfold';
  button.onclick = onclick;
  return button;
}

// Ctrl+letter shortcuts belong to the app (src/shortcuts.js), which reads them by virtual key.
const movementKeymap = standardKeymap.filter(binding => !/-[a-z]$/i.test(binding.key || '') && binding.key !== 'Enter');

export class SourceField {
  // handlers: onInput(typedCharacter | null), onSelection(), and DOM handlers by event name, which
  // return true once they handled the event.
  constructor(host, { onInput, onSelection, events }) {
    this.host = host;
    this.onInput = onInput;
    this.onSelection = onSelection;
    this.events = events;
    this.view = null;
    this.text = '';
    this.lineNumbers = false;
    this.locked = false;
    this.numbersSlot = new Compartment();
    this.lockSlot = new Compartment();
  }

  // ==> Section 2 - Showing <==
  // Takes a new document. The view follows on show(), so other modes never pay for it.
  load(text) {
    this.text = text.replace(/\r\n?/g, '\n');
    this.stale = true;
  }

  show() {
    if (!this.stale && this.view) return;
    this.stale = false;
    const state = this.createState(this.text);
    if (this.view) this.view.setState(state);
    else {
      this.view = new EditorView({ state, parent: this.host });
      this.view.contentDOM.sourceField = this;
    }
    this.measure();
    this.scrollTop = 0;
  }

  hide() {
    if (!this.view) return;
    if (!this.stale) this.text = this.view.state.doc.toString();
    this.view.destroy();
    this.view = null;
  }

  // Applies pending layout now, so scrolling right after a change lands where it should.
  measure() {
    this.view.requestMeasure();
    this.view.coordsAtPos(this.view.state.selection.main.head);
  }

  createState(doc) {
    const handlers = Object.fromEntries(Object.entries(this.events).map(([name, handler]) => [name, event => Boolean(handler(event))]));
    // Without a selection, copying does nothing, as in any text field.
    const copyNothing = (event, view) => view.state.selection.ranges.every(range => range.empty);
    return EditorState.create({
      doc,
      extensions: [
        Prec.highest(EditorView.domEventHandlers(handlers)),
        EditorView.domEventHandlers({ copy: copyNothing, cut: copyNothing }),
        EditorView.contentAttributes.of(
          this.host?.id === 'source-editor-wrap'
            ? { id: 'markdown-source', 'aria-label': 'Markdown Source' }
            : { 'aria-label': 'Markdown Source' },
        ),
        this.lockSlot.of(this.lockExtension()),
        markdown({ base: markdownLanguage, addKeymap: false, extensions: [frontMatterSyntax] }),
        syntaxHighlighting(highlightStyle),
        Prec.highest(EditorState.languageData.of(() => [{ closeBrackets: { brackets: ['(', '[', '{'] } }])),
        closeBrackets(),
        bracketMatching(),
        this.numbersSlot.of(this.lineNumbers ? lineNumbers() : []),
        codeFolding({ placeholderDOM: foldPlaceholder }),
        foldGutter({ markerDOM: foldMarker }),
        highlightActiveLine(),
        highlightActiveLineGutter(),
        hangingIndents,
        searchField,
        drawSelection(),
        EditorState.allowMultipleSelections.of(true),
        EditorState.tabSize.of(4),
        EditorView.clickAddsSelectionRange.of(event => event.altKey),
        rectangularSelection(),
        crosshairCursor(),
        EditorView.lineWrapping,
        keymap.of([
          ...closeBracketsKeymap,
          { key: 'Enter', run: insertNewline, shift: insertNewline },
          { key: 'Escape', run: simplifySelection },
          { key: 'Ctrl-Alt-ArrowUp', run: addCursorAbove },
          { key: 'Ctrl-Alt-ArrowDown', run: addCursorBelow },
          { key: 'Ctrl-Shift-[', run: foldCode },
          { key: 'Ctrl-Shift-]', run: unfoldCode },
          ...movementKeymap,
        ]),
        EditorView.updateListener.of(update => this.updated(update)),
      ],
    });
  }

  updated(update) {
    if (!update.docChanged && !update.selectionSet) return;
    if (update.transactions.some(transaction => transaction.annotation(fromApp))) {
      // The app is mid-command; tell it about the selection once it is done.
      if (this.notifying) return;
      this.notifying = true;
      queueMicrotask(() => { this.notifying = false; if (this.view) this.onSelection(); });
      return;
    }
    if (update.docChanged) {
      const typed = [];
      if (update.transactions.every(transaction => transaction.isUserEvent('input.type'))) {
        update.changes.iterChanges((fromA, toA, fromB, toB, inserted) => typed.push(inserted.toString()));
      }
      this.onInput(typed.length === 1 && typed[0].length === 1 ? typed[0] : null);
    }
    this.onSelection();
  }

  // ==> Section 3 - Text And Selection <==
  get live() { return Boolean(this.view) && !this.stale; }
  get length() { return this.live ? this.view.state.doc.length : this.text.length; }
  get value() {
    if (!this.live) return this.text;
    const { doc } = this.view.state;
    if (this.textOf !== doc) { this.textOf = doc; this.textCache = doc.toString(); }
    return this.textCache;
  }
  // Changes only what differs, so folds, highlights and scrolling elsewhere stay as they are.
  set value(next) {
    const text = next.replace(/\r\n?/g, '\n');
    if (!this.live) { this.text = text; return; }
    const current = this.value;
    if (current === text) return;
    const shortest = Math.min(current.length, text.length);
    let start = 0;
    while (start < shortest && current.charCodeAt(start) === text.charCodeAt(start)) start++;
    let end = 0;
    while (end < shortest - start && current.charCodeAt(current.length - 1 - end) === text.charCodeAt(text.length - 1 - end)) end++;
    this.view.dispatch({ changes: { from: start, to: current.length - end, insert: text.slice(start, text.length - end) }, annotations: fromApp.of(true) });
  }

  // Replaces a range and leaves the caret after it. With `notify`, the app hears of it as if it was typed.
  replaceRange(from, to, text, { notify = false } = {}) {
    const insert = text.replace(/\r\n?/g, '\n');
    this.view.dispatch({
      changes: { from, to, insert },
      selection: { anchor: from + insert.length },
      annotations: fromApp.of(true),
    });
    if (notify) this.onInput(null);
  }

  get selection() { return this.live ? this.view.state.selection.main : EditorSelection.cursor(0); }
  get selectionStart() { return this.selection.from; }
  get selectionEnd() { return this.selection.to; }
  get selectionDirection() { return this.selection.anchor > this.selection.head ? 'backward' : 'forward'; }
  setSelectionRange(start, end, direction = 'forward') {
    if (!this.live) return;
    const from = Math.max(0, Math.min(start, end, this.length));
    const to = Math.max(from, Math.min(end, this.length));
    this.view.dispatch({ selection: direction === 'backward' ? { anchor: to, head: from } : { anchor: from, head: to }, annotations: fromApp.of(true) });
  }
  // Every selected range, one per line.
  selectedText() {
    if (!this.live) return '';
    const { doc, selection } = this.view.state;
    return selection.ranges.filter(range => !range.empty).map(range => doc.sliceString(range.from, range.to)).join('\n');
  }
  selectAll() { return Boolean(this.view) && selectAll(this.view); }

  focus() { this.view?.focus(); }
  hasFocus() { return Boolean(this.view?.hasFocus); }
  contains(element) { return Boolean(this.view?.dom.contains(element)); }

  lockExtension() { return [EditorState.readOnly.of(this.locked), EditorView.contentAttributes.of({ 'aria-readonly': String(this.locked) })]; }
  set readOnly(value) {
    if (this.locked === Boolean(value)) return;
    this.locked = Boolean(value);
    this.view?.dispatch({ effects: this.lockSlot.reconfigure(this.lockExtension()) });
  }

  setLineNumbers(shown) {
    if (this.lineNumbers === shown) return;
    this.lineNumbers = shown;
    this.view?.dispatch({ effects: this.numbersSlot.reconfigure(shown ? lineNumbers() : []) });
  }

  // ==> Section 4 - Position On Screen <==
  // The element that scrolls; the empty host while Source is not shown.
  get scroller() { return this.view?.scrollDOM ?? this.host; }
  get scrollTop() { return this.scroller.scrollTop; }
  set scrollTop(value) { this.scroller.scrollTop = value; }

  // Where an offset is on screen. Text far out of view is not drawn, so its place is an estimate.
  caretRect(offset = this.selectionStart) {
    if (!this.live) return null;
    const at = Math.min(offset, this.length);
    const rect = this.view.coordsAtPos(at);
    if (rect) return rect;
    const block = this.view.lineBlockAt(at);
    const top = this.view.documentTop + block.top;
    return { left: this.view.contentDOM.getBoundingClientRect().left, top, bottom: top + this.view.defaultLineHeight };
  }

  scrollTo(offset, y = 'center') {
    this.view?.dispatch({ effects: EditorView.scrollIntoView(Math.min(offset, this.length), { y }) });
  }

  // The offset of the line this far below the top of the view.
  topOffset(margin = 0) {
    if (!this.live) return 0;
    return this.view.lineBlockAtHeight(this.scroller.getBoundingClientRect().top + margin - this.view.documentTop).from;
  }

  // ==> Section 5 - Search Highlights <==
  setSearchMatches(matches, activeIndex) {
    if (!this.live) return;
    const ranges = [];
    const length = this.length;
    matches.forEach((match, index) => {
      if (match.to <= match.from || match.to > length) return;
      const active = index === activeIndex;
      const slices = splitMatchRanges(match.from, match.to, match.groupRanges);
      const hasGroups = slices.some(slice => slice.group > 0);
      for (const slice of slices) ranges.push(Decoration.mark({ class: searchSliceClasses(slice, { active, hasGroups, sliced: slices.length > 1 }) }).range(slice.from, slice.to));
    });
    if (!ranges.length && !this.view.state.field(searchField).size) return;
    this.view.dispatch({ effects: setSearch.of(Decoration.set(ranges, true)) });
  }
}
