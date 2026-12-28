// ==> Section 1 - Dual-Mode Right-Side Document Outline <==
import { setButtonIcon } from './icons.js';
import { matchOpeningFence, isClosingFence } from './code-fence.js';
import { cleanHeadingLabel, slugifyHeading, extractMarkdownHeadings, enrichOutlineHeadings } from './heading-links.js';

// Equations have no text of their own.
const headingText = node => node.textBetween(0, node.content.size, '', leaf => (leaf.type.name === 'mathInline' ? leaf.attrs.raw : '')).trim();

export function extractOutlineHeadings(editor, { includeLineIndices = false } = {}) {
  if (!editor) return [];
  if (editor.mode === 'visual' && editor.editor) {
    const headings = [];
    editor.editor.state.doc.descendants((node, pos) => {
      if (node.type.name === 'heading') {
        headings.push({
          level: node.attrs.level || 1,
          text: headingText(node) || `Heading ${node.attrs.level || 1}`,
          pos,
        });
      } else if (node.type.name === 'toggleSummary' && Number(node.attrs.headingLevel) > 0) {
        const level = Number(node.attrs.headingLevel);
        headings.push({
          level,
          text: headingText(node) || `Heading ${level}`,
          pos,
        });
      }
    });
    const sourceHeadings = includeLineIndices ? extractMarkdownHeadings(editor.val()) : null;
    return enrichOutlineHeadings(headings.map((item, idx) => ({
      ...item,
      lineIndex: sourceHeadings?.[idx]?.lineIndex,
      slug: slugifyHeading(item.text),
    })));
  }

  if (editor.mode === 'hybrid' && editor.hybridView) {
    const headings = [];
    const body = editor.hybridView.body || '';
    editor.hybridView.blocks.forEach((block, blockIndex) => {
      if (block.type === 'space' || block.type === 'code') return;
      let inCode = false;
      let fenceChar = '';
      let fenceLength = 0;
      const baseLine = (body.slice(0, block.start).match(/\n/g) || []).length;
      const lines = block.raw.split(/\r?\n/);
      let blockOffset = 0;
      for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
        const rawLine = lines[lineIdx];
        const stripped = rawLine.replace(/^(?: {0,3}>[ \t]?)+/, '');
        if (!inCode) {
          const openFence = matchOpeningFence(stripped);
          if (openFence) {
            inCode = true;
            fenceChar = openFence.char;
            fenceLength = openFence.length;
            blockOffset += rawLine.length + 1;
            continue;
          }
        } else {
          if (isClosingFence(stripped, fenceChar, fenceLength)) {
            inCode = false;
            fenceChar = '';
            fenceLength = 0;
          }
          blockOffset += rawLine.length + 1;
          continue;
        }
        const match = stripped.trim().match(/^(#{1,6})(?:[ \t]+(.*?))?[ \t]*#*$/);
        const toggleHeading = !match ? stripped.trim().match(/^<summary>\s*<h([1-6])>([\s\S]*?)<\/h\1>\s*<\/summary>$/i) : null;
        if (match) {
          headings.push({
            level: match[1].length,
            text: cleanHeadingLabel(match[2] || '') || `Heading ${match[1].length}`,
            blockIndex,
            lineIndex: baseLine + lineIdx,
            rawOffsetInBlock: blockOffset,
          });
        } else if (toggleHeading) {
          const level = Number(toggleHeading[1]);
          headings.push({
            level,
            text: cleanHeadingLabel(toggleHeading[2] || '') || `Heading ${level}`,
            blockIndex,
            lineIndex: baseLine + lineIdx,
            rawOffsetInBlock: blockOffset,
          });
        }
        blockOffset += rawLine.length + 1;
      }
    });
    return enrichOutlineHeadings(headings);
  }

  if (editor.sourceMode()) {
    return extractMarkdownHeadings(editor.sourceElement.value || '');
  }
  return [];
}

export function jumpToHeadingAndExpand(elements, editor, heading) {
  if (!heading || !editor) return;
  if (editor.mode === 'visual' && editor.editor && !editor.editor.isDestroyed) {
    const dom = editor.editor.view.nodeDOM(heading.pos);
    if (dom instanceof Element) {
      let current = dom;
      while (current) {
        const closedToggle = current.closest('.toggle-block[data-open="false"]');
        if (closedToggle) {
          closedToggle.querySelector(':scope > .toggle-chevron')?.click();
          current = closedToggle.parentElement;
          continue;
        }
        const collapsedBody = current.closest('[data-callout-body][hidden]');
        const collapsedCallout = collapsedBody?.closest('.callout');
        if (collapsedCallout) {
          collapsedCallout.querySelector(':scope > .callout-title > button[aria-label="Toggle Callout"]:not([hidden])')?.click();
          current = collapsedCallout.parentElement;
          continue;
        }
        break;
      }
    }
  } else if (editor.mode === 'hybrid' && editor.hybridView) {
    const hybridBlocks = editor.hybridBlocks || elements['hybrid-blocks'];
    const shell = hybridBlocks?.children[heading.blockIndex];
    if (shell) {
      for (const details of shell.querySelectorAll('details:not([open])')) details.open = true;
    }
  }
  jumpToOutlineHeading(elements, editor, heading);
}

export function jumpToOutlineHeading(elements, editor, heading) {
  if (!heading || !editor) return;
  if (editor.mode === 'visual' && editor.editor && !editor.editor.isDestroyed) {
    const dom = editor.editor.view.nodeDOM(heading.pos);
    dom?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    const targetPos = Math.min(heading.pos + 1, editor.editor.state.doc.content.size);
    editor.editor.chain().focus().setTextSelection(targetPos).run();
  } else if (editor.mode === 'hybrid' && editor.hybridView) {
    const hybridBlocks = editor.hybridBlocks || elements['hybrid-blocks'];
    const shell = hybridBlocks?.children[heading.blockIndex];
    shell?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    editor.hybridView.activate(heading.blockIndex, true, heading.rawOffsetInBlock ?? null);
  } else if (editor.sourceMode()) {
    const field = editor.sourceElement;
    field.focus();
    field.setSelectionRange(heading.charStart, heading.charStart);
    field.scrollTo(heading.charStart, 'start');
  }
}

export class DocumentOutline {
  constructor(elements, getEditor, onModeChange = () => {}) {
    this.elements = elements;
    this.getEditor = getEditor;
    this.onModeChange = onModeChange;
    this.mode = 'off';
    this.headings = [];
    this.headingsSignature = '';
    this.activeIndex = -1;
    this.hidePopoverTimer = null;
    this.rafPending = false;

    setButtonIcon(elements['outline-pin-dock'], 'push_pin', 'Pin To Dock', 'Pin To Dock');
    setButtonIcon(elements['outline-unpin-float'], 'push_pin', 'Switch To Floating Outline', 'Switch To Floating Outline');
    setButtonIcon(elements['outline-docked-close'], 'close', 'Hide Document Outline', 'Hide Document Outline');

    elements['outline-off'].onclick = () => this.setMode('off', true);
    elements['outline-floating'].onclick = () => this.setMode('floating', true);
    elements['outline-docked'].onclick = () => this.setMode('docked', true);
    elements['outline-pin-dock'].onclick = () => this.setMode('docked', true);
    elements['outline-unpin-float'].onclick = () => this.setMode('floating', true);
    elements['outline-docked-close'].onclick = () => this.setMode('off', true);

    const rail = elements['outline-floating-rail'];
    const ticks = elements['outline-floating-ticks'];
    const popover = elements['outline-floating-popover'];
    const openPopover = () => {
      clearTimeout(this.hidePopoverTimer);
      if (this.mode === 'floating') popover.hidden = false;
    };
    const scheduleClosePopover = () => {
      clearTimeout(this.hidePopoverTimer);
      this.hidePopoverTimer = setTimeout(() => {
        if (!rail.contains(document.activeElement) && !ticks.matches(':hover') && !popover.matches(':hover')) {
          popover.hidden = true;
        }
      }, 160);
    };
    ticks.addEventListener('pointerenter', openPopover);
    popover.addEventListener('pointerenter', openPopover);
    ticks.addEventListener('pointerleave', scheduleClosePopover);
    popover.addEventListener('pointerleave', scheduleClosePopover);
    rail.addEventListener('focusin', openPopover);
    rail.addEventListener('focusout', event => {
      if (!rail.contains(event.relatedTarget)) popover.hidden = true;
    });

    const scrollers = [
      elements['visual-editor'], elements['hybrid-editor'], elements['source-editor-wrap'],
      elements['visual-editor-right'], elements['hybrid-editor-right'], elements['source-editor-wrap-right'],
    ].filter(Boolean);
    for (const scroller of scrollers) {
      scroller.addEventListener('scroll', () => this.scheduleScrollSync(), true); // Source scrolls inside its wrapper.
    }
    this.setMode('off', false);
  }

  setMode(mode, notify = false) {
    const next = mode === 'floating' || mode === 'docked' ? mode : 'off';
    const changed = this.mode !== next;
    this.mode = next;
    this.elements['outline-off'].setAttribute('aria-pressed', String(next === 'off'));
    this.elements['outline-floating'].setAttribute('aria-pressed', String(next === 'floating'));
    this.elements['outline-docked'].setAttribute('aria-pressed', String(next === 'docked'));
    this.elements['outline-floating-rail'].hidden = next !== 'floating';
    this.elements['outline-floating-popover'].hidden = true;
    this.elements['outline-docked-pane'].hidden = next !== 'docked';
    this.refresh();
    if (notify && changed) this.onModeChange(next);
  }

  scheduleScrollSync() {
    if (this.mode === 'off' || this.rafPending) return;
    this.rafPending = true;
    requestAnimationFrame(() => {
      this.rafPending = false;
      this.updateActiveHeading();
    });
  }

  refresh() {
    if (this.mode === 'off') return;
    const editor = this.getEditor();
    this.headings = extractOutlineHeadings(editor);
    const sig = this.headings.map(h => `${h.level}:${h.text}`).join('\u0000');
    if (sig !== this.headingsSignature) {
      this.headingsSignature = sig;
      this.renderLists();
    }
    this.updateActiveHeading();
  }

  renderLists() {
    const ticks = this.elements['outline-floating-ticks'];
    const floatingList = this.elements['outline-floating-list'];
    const dockedList = this.elements['outline-docked-list'];
    ticks.replaceChildren();
    floatingList.replaceChildren();
    dockedList.replaceChildren();

    if (!this.headings.length) {
      const emptyTick = document.createElement('span');
      emptyTick.className = 'outline-tick outline-tick-empty';
      ticks.append(emptyTick);
      for (const container of [floatingList, dockedList]) {
        const empty = document.createElement('div');
        empty.className = 'outline-empty';
        empty.textContent = 'No Headings';
        container.append(empty);
      }
      return;
    }

    this.headings.forEach((heading, index) => {
      const tick = document.createElement('span');
      tick.className = `outline-tick level-${heading.level}`;
      ticks.append(tick);

      for (const container of [floatingList, dockedList]) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = `outline-item level-${heading.level}`;
        item.dataset.headingIndex = String(index);
        item.textContent = heading.text;
        item.title = heading.text;
        item.onclick = () => this.jumpTo(index);
        container.append(item);
      }
    });
  }

  updateActiveHeading() {
    if (!this.headings.length) { this.activeIndex = -1; return; }
    const editor = this.getEditor();
    let nextActive = 0;

    if (editor?.mode === 'visual' && editor.editor && !editor.editor.isDestroyed) {
      const visualEl = editor.visualElement || this.elements['visual-editor'];
      const scrollerRect = visualEl.getBoundingClientRect();
      const threshold = scrollerRect.top + 36;
      for (let i = 0; i < this.headings.length; i++) {
        const dom = editor.editor.view.nodeDOM(this.headings[i].pos);
        if (dom instanceof Element && dom.getBoundingClientRect().top <= threshold) nextActive = i;
      }
    } else if (editor?.mode === 'hybrid' && editor.hybridView) {
      const hybridEl = editor.hybridElement || this.elements['hybrid-editor'];
      const hybridBlocks = editor.hybridBlocks || this.elements['hybrid-blocks'];
      const scrollerRect = hybridEl.getBoundingClientRect();
      const threshold = scrollerRect.top + 36;
      for (let i = 0; i < this.headings.length; i++) {
        const shell = hybridBlocks.children[this.headings[i].blockIndex];
        if (shell && shell.getBoundingClientRect().top <= threshold) nextActive = i;
      }
    } else if (editor?.sourceMode()) {
      const top = editor.sourceElement.topOffset(36);
      for (let i = 0; i < this.headings.length; i++) {
        if (this.headings[i].charStart <= top) nextActive = i;
      }
    }

    this.activeIndex = nextActive;
    for (const tick of this.elements['outline-floating-ticks'].children) tick.classList.remove('active');
    this.elements['outline-floating-ticks'].children[nextActive]?.classList.add('active');
    for (const container of [this.elements['outline-floating-list'], this.elements['outline-docked-list']]) {
      for (const button of container.querySelectorAll('.outline-item')) {
        button.classList.toggle('active', Number(button.dataset.headingIndex) === nextActive);
      }
    }
  }

  jumpTo(index) {
    const heading = this.headings[index];
    const editor = this.getEditor();
    if (!heading || !editor) return;
    jumpToOutlineHeading(this.elements, editor, heading);
    this.activeIndex = index;
    this.elements['outline-floating-popover'].hidden = true;
    this.updateActiveHeading();
  }
}
