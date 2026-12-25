// ==> Section 1 - Quick Command Palette (F1, lazy chunk) <==
import { createIcon } from './icons.js';
import { buildPaletteItems, filterPaletteItems, parsePaletteQuery } from './command-palette-model.js';

export class CommandPalette {
  constructor(dialog) {
    this.dialog = dialog;
    this.allItems = [];
    this.filtered = [];
    this.selectedIndex = 0;
    this.executing = false;
    this.onExecute = null;
    this.onCancel = null;
    this.build();
  }

  build() {
    const shell = document.createElement('div');
    shell.className = 'command-palette-shell';

    const searchRow = document.createElement('div');
    searchRow.className = 'command-palette-search-row';

    this.input = document.createElement('input');
    this.input.id = 'command-palette-input';
    this.input.type = 'search';
    this.input.className = 'command-palette-input';
    this.input.placeholder = 'Jump to heading, switch tab, or run command… (# headings, > commands)';
    this.input.spellcheck = false;
    this.input.autocomplete = 'off';
    this.input.setAttribute('role', 'combobox');
    this.input.setAttribute('aria-autocomplete', 'list');
    this.input.setAttribute('aria-expanded', 'true');
    this.input.setAttribute('aria-controls', 'command-palette-list');
    this.input.setAttribute('aria-label', 'Filter Commands, Open Tabs, Or Headings');

    searchRow.append(createIcon('search'), this.input);

    this.list = document.createElement('div');
    this.list.id = 'command-palette-list';
    this.list.className = 'command-palette-list';
    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', 'Palette Results');

    const footer = document.createElement('div');
    footer.className = 'command-palette-footer';
    footer.textContent = '↑↓ Navigate · Enter Select · # Headings · > Commands · Esc Close';

    shell.append(searchRow, this.list, footer);
    this.dialog.replaceChildren(shell);

    this.input.addEventListener('input', () => {
      this.selectedIndex = 0;
      this.renderResults();
    });

    this.input.addEventListener('keydown', event => {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        this.moveHighlight(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        this.moveHighlight(-1);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        const item = this.filtered[this.selectedIndex];
        if (item) this.executeItem(item);
      }
    });

    this.dialog.addEventListener('click', event => {
      if (event.target === this.dialog) this.close();
    });

    this.dialog.addEventListener('close', () => {
      if (!this.executing) this.onCancel?.();
    });
  }

  open(state, { onExecute, onCancel } = {}) {
    this.allItems = buildPaletteItems(state);
    this.onExecute = onExecute || null;
    this.onCancel = onCancel || null;
    this.input.value = '';
    this.selectedIndex = 0;
    this.renderResults();
    if (!this.dialog.open) this.dialog.showModal();
    this.input.focus();
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }

  executeItem(item) {
    this.executing = true;
    this.onCancel = null;
    try {
      if (this.dialog.open) this.dialog.close();
    } finally {
      this.executing = false;
    }
    void this.onExecute?.(item);
  }

  moveHighlight(delta) {
    if (!this.filtered.length) return;
    this.selectedIndex = (this.selectedIndex + delta + this.filtered.length) % this.filtered.length;
    this.syncSelection();
  }

  syncSelection() {
    const buttons = [...this.list.querySelectorAll('[role="option"]')];
    let activeId = '';
    buttons.forEach((button, index) => {
      const selected = index === this.selectedIndex;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-selected', String(selected));
      if (selected) {
        activeId = button.id;
        button.scrollIntoView({ block: 'nearest' });
      }
    });
    if (activeId) this.input.setAttribute('aria-activedescendant', activeId);
    else this.input.removeAttribute('aria-activedescendant');
  }

  renderResults() {
    const rawQuery = this.input.value;
    const { query } = parsePaletteQuery(rawQuery);
    this.filtered = filterPaletteItems(this.allItems, rawQuery);
    this.selectedIndex = Math.max(0, Math.min(this.selectedIndex, Math.max(0, this.filtered.length - 1)));
    this.list.replaceChildren();

    if (!this.filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'command-palette-empty';
      empty.textContent = 'No Matching Commands, Tabs Or Headings';
      this.list.append(empty);
      this.input.removeAttribute('aria-activedescendant');
      return;
    }

    let lastGroup = null;
    this.filtered.forEach((item, index) => {
      if (!query && item.group !== lastGroup) {
        lastGroup = item.group;
        const header = document.createElement('div');
        header.className = 'command-palette-group';
        header.textContent = item.group;
        this.list.append(header);
      }

      const row = document.createElement('button');
      row.type = 'button';
      row.id = `command-palette-option-${index}`;
      row.className = 'command-palette-item';
      if (item.kind === 'heading' && !query) row.classList.add(`level-${Math.min(6, item.level || 1)}`);
      row.setAttribute('role', 'option');

      const label = document.createElement('span');
      label.className = 'command-palette-label';
      label.textContent = item.label;

      row.append(createIcon(item.icon), label);

      if (item.detail) {
        const detail = document.createElement('span');
        detail.className = 'command-palette-detail';
        detail.textContent = item.detail;
        row.append(detail);
      } else if (query) {
        const groupTag = document.createElement('span');
        groupTag.className = 'command-palette-detail';
        groupTag.textContent = item.group;
        row.append(groupTag);
      }

      if (item.badge) {
        const badge = document.createElement('span');
        badge.className = 'command-palette-badge';
        badge.textContent = item.badge;
        row.append(badge);
      }

      if (item.shortcut) {
        const shortcut = document.createElement('kbd');
        shortcut.className = 'command-palette-shortcut';
        shortcut.textContent = item.shortcut;
        row.append(shortcut);
      }

      row.onpointerenter = () => {
        if (this.selectedIndex === index) return;
        this.selectedIndex = index;
        this.syncSelection();
      };
      row.onclick = () => this.executeItem(item);
      this.list.append(row);
    });

    this.syncSelection();
  }
}
