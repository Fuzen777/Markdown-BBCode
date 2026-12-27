// ==> Section 1 - Floating @ And [[ Workspace File Link Picker <==
import { createIcon } from './icons.js';
import { fileIconName, fileTypeForEntry } from './folder-browser-model.js';
import { detectEmojiTrigger, detectFileLinkTrigger, linkTitleFromFile } from './file-link-index.js';
export { detectFileLinkTrigger };

export function getTextareaCaretRect(textarea, position) {
  const rect = textarea.getBoundingClientRect();
  const style = window.getComputedStyle(textarea);
  const mirror = document.createElement('div');
  for (const prop of [
    'boxSizing', 'width', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
    'borderTopWidth', 'borderLeftWidth', 'fontFamily', 'fontSize', 'fontWeight',
    'lineHeight', 'letterSpacing', 'whiteSpace', 'wordBreak', 'overflowWrap',
  ]) {
    mirror.style[prop] = style[prop];
  }
  mirror.style.position = 'fixed';
  mirror.style.visibility = 'hidden';
  mirror.style.left = `${rect.left}px`;
  mirror.style.top = `${rect.top}px`;
  mirror.style.height = 'auto';
  mirror.style.whiteSpace = 'pre-wrap';
  mirror.textContent = textarea.value.slice(0, position);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.append(marker);
  document.body.append(mirror);
  const markerRect = marker.getBoundingClientRect();
  mirror.remove();
  const lineH = parseFloat(style.lineHeight) || 20;
  return {
    left: Math.max(rect.left, Math.min(rect.right - 20, markerRect.left)),
    top: markerRect.top - textarea.scrollTop,
    bottom: markerRect.top - textarea.scrollTop + lineH,
  };
}

export class FileLinkPicker {
  constructor() {
    this.menu = document.createElement('div');
    this.menu.className = 'file-link-picker block-dropdown-menu';
    this.menu.setAttribute('role', 'listbox');
    this.menu.setAttribute('aria-label', 'Link File');
    this.menu.hidden = true;
    this.menu.onmousedown = event => event.preventDefault();
    document.body.append(this.menu);

    this.results = [];
    this.activeIndex = 0;
    this.requestToken = 0;
    this.currentTrigger = null;
    this.onChoose = null;
    // Set by /emoji: the picker then lists common emoji for a bare colon, until it closes.
    this.browseEmoji = false;

    this.boundOutside = event => {
      if (!this.menu.hidden && !this.menu.contains(event.target)) this.close();
    };
    document.addEventListener('pointerdown', this.boundOutside);
  }

  // The trigger before the caret: a file or heading link, or an emoji.
  detectTrigger(before, after) {
    return detectFileLinkTrigger(before, after) || detectEmojiTrigger(before, { browse: this.browseEmoji });
  }

  isOpen() {
    return !this.menu.hidden;
  }

  close() {
    this.requestToken++;
    this.browseEmoji = false;
    this.menu.hidden = true;
    this.results = [];
    this.activeIndex = 0;
    this.currentTrigger = null;
    this.onChoose = null;
  }

  async openOrUpdate({ trigger, anchorRect, searchFiles, searchHeadings, onChoose }) {
    const isHeading = trigger?.kind === 'wiki-heading' || trigger?.kind === 'at-heading' || trigger?.kind === 'hash-heading';
    const isEmoji = trigger?.kind === 'emoji';
    if (!trigger || (!isEmoji && (isHeading ? typeof searchHeadings !== 'function' : typeof searchFiles !== 'function'))) {
      this.close();
      return;
    }
    const token = ++this.requestToken;
    this.currentTrigger = trigger;
    this.onChoose = onChoose;
    let matches = [];
    try {
      if (isEmoji) {
        // Loaded once, then searched without waiting, so a fast Enter picks from the current results.
        this.searchEmoji ??= (await import('./emoji-data.js')).searchEmoji;
        matches = this.searchEmoji(trigger.query);
      }
      else matches = isHeading
        ? await searchHeadings(trigger)
        : await searchFiles(trigger.query, { filterKind: trigger.filterKind || 'all' });
    } catch {
      matches = [];
    }
    if (token !== this.requestToken) return;
    if (!matches.length && (isEmoji || trigger.kind === 'hash-heading' || trigger.hasQuerySpace)) {
      this.close();
      return;
    }
    this.results = matches;
    this.activeIndex = 0;
    this.menu.setAttribute('aria-label', isEmoji ? 'Insert Emoji' : isHeading ? 'Link Heading' : 'Link File');
    this.render(anchorRect);
  }

  render(anchorRect) {
    this.menu.replaceChildren();
    const isHeading = this.currentTrigger?.kind === 'wiki-heading' || this.currentTrigger?.kind === 'at-heading' || this.currentTrigger?.kind === 'hash-heading';
    if (!this.results.length) {
      const empty = document.createElement('div');
      empty.className = 'file-link-empty';
      empty.textContent = isHeading
        ? 'No matching headings'
        : (this.currentTrigger?.filterKind === 'dir' ? 'No matching workspace folders' : 'No matching workspace files');
      this.menu.append(empty);
    } else {
      this.results.forEach((entry, index) => {
        const option = document.createElement('button');
        option.type = 'button';
        option.className = 'file-link-item';
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(index === this.activeIndex));
        if (index === this.activeIndex) option.classList.add('selected');

        const meta = document.createElement('span');
        meta.className = 'file-link-meta';

        const title = document.createElement('span');
        title.className = 'file-link-title';

        const pathLabel = document.createElement('span');
        pathLabel.className = 'file-link-path';

        if (this.currentTrigger?.kind === 'emoji') {
          const glyph = document.createElement('span');
          glyph.className = 'emoji-glyph';
          glyph.textContent = entry.emoji;
          title.textContent = entry.name.replace(/(^|[\s-])\p{L}/gu, letter => letter.toUpperCase());
          option.append(glyph, title);
        } else if (isHeading) {
          const badge = document.createElement('span');
          badge.className = 'file-link-heading-badge';
          badge.textContent = `H${entry.level || 1}`;
          title.textContent = entry.text;
          const lineSuffix = Number.isInteger(entry.lineIndex) ? `Line ${entry.lineIndex + 1}` : '';
          pathLabel.textContent = [entry.filePrefix || '', entry.parentPath || '', lineSuffix].filter(Boolean).join(' · ') || `#${entry.slug}`;
          meta.append(title, pathLabel);
          option.append(badge, meta);
        } else {
          const icon = createIcon(fileIconName(entry));
          icon.classList.add('folder-type-icon', `folder-type-${fileTypeForEntry(entry)}`);
          title.textContent = entry.isDir ? `${linkTitleFromFile(entry)}/` : linkTitleFromFile(entry);
          const rawRel = (entry.relPath || entry.name || '').replace(/\/+$/, '');
          pathLabel.textContent = entry.isDir ? `${rawRel}/` : rawRel;
          meta.append(title, pathLabel);
          option.append(icon, meta);
        }

        option.onclick = event => {
          event.preventDefault();
          event.stopPropagation();
          this.choose(index);
        };
        this.menu.append(option);
      });
    }

    this.menu.hidden = false;
    const width = Math.max(240, Math.min(360, this.menu.offsetWidth || 280));
    const height = this.menu.offsetHeight || 220;
    const left = Math.max(8, Math.min(anchorRect?.left ?? 40, window.innerWidth - width - 8));
    const belowTop = (anchorRect?.bottom ?? 100) + 4;
    const fitsBelow = belowTop + height <= window.innerHeight - 8;
    const top = fitsBelow ? belowTop : Math.max(8, (anchorRect?.top ?? 100) - height - 4);
    this.menu.style.left = `${Math.round(left)}px`;
    this.menu.style.top = `${Math.round(top)}px`;
  }

  highlight(index) {
    if (!this.results.length) return;
    this.activeIndex = ((index % this.results.length) + this.results.length) % this.results.length;
    const items = [...this.menu.querySelectorAll('.file-link-item')];
    items.forEach((item, idx) => {
      const selected = idx === this.activeIndex;
      item.classList.toggle('selected', selected);
      item.setAttribute('aria-selected', String(selected));
      if (selected) item.scrollIntoView({ block: 'nearest' });
    });
  }

  choose(index) {
    const entry = this.results[index];
    const trigger = this.currentTrigger;
    const callback = this.onChoose;
    const snapshot = [...this.results];
    this.close();
    if (entry && trigger && callback) callback(entry, trigger, snapshot);
  }

  handleKeyDown(event) {
    if (this.menu.hidden) return false;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close();
      return true;
    }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (this.results.length) {
        event.preventDefault();
        event.stopPropagation();
        this.highlight(this.activeIndex + (event.key === 'ArrowDown' ? 1 : -1));
      }
      return true;
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && !event.isComposing) {
      if (this.results.length) {
        event.preventDefault();
        event.stopPropagation();
        this.choose(this.activeIndex);
        return true;
      }
      this.close();
    }
    return false;
  }

  destroy() {
    this.close();
    document.removeEventListener('pointerdown', this.boundOutside);
    this.menu.remove();
  }
}
