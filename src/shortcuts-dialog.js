// ==> Section 1 - Keyboard Shortcuts Help Modal (lazy chunk) <==
import { setButtonIcon } from './icons.js';

export const SHORTCUT_SECTIONS = [
  {
    title: 'Files & Tabs',
    items: [
      { label: 'New Document', keys: ['Ctrl', 'N'] },
      { label: 'Open Document…', keys: ['Ctrl', 'O'] },
      { label: 'Save Document', keys: ['Ctrl', 'S'] },
      { label: 'Save As…', keys: ['Ctrl', 'Shift', 'S'] },
      { label: 'Close Active Tab', keys: ['Ctrl', 'W'] },
      { label: 'Reopen Last Closed Tab', keys: ['Ctrl', 'Shift', 'T'] },
      { label: 'Previous / Next Tab', keys: ['Ctrl', 'Page Up / Page Down'] },
      { label: 'Move Tab Left / Right', keys: ['Shift', 'Page Up / Page Down'] },
      { label: 'Move Tab Left / Right (Alt)', keys: ['Ctrl', 'Shift', '↑ / ↓'] },
    ],
  },
  {
    title: 'Editing & Formatting',
    items: [
      { label: 'Undo / Redo', keys: ['Ctrl', 'Z', '/', 'Ctrl', 'Y'] },
      { label: 'Paste Without Formatting (Plain Text)', keys: ['Ctrl', 'Shift', 'V'] },
      { label: 'Paste Without Formatting (Insert)', keys: ['Ctrl', 'Shift', 'Insert'] },
      { label: 'Bold / Italic / Underline', keys: ['Ctrl', 'B', '/', 'Ctrl', 'I', '/', 'Ctrl', 'U'] },
      { label: 'Strikethrough / Inline Code', keys: ['Ctrl', 'Shift', 'X', '/', 'Ctrl', 'E'] },
      { label: 'Highlight', keys: ['Ctrl', 'Shift', 'H'] },
      { label: 'Insert Emoji (Visual & Hybrid)', keys: [':', 'or', '/emoji'] },
      { label: 'Insert Or Edit Link', keys: ['Ctrl', 'K'] },
      { label: 'Hard Line Break (Or Tight Heading Split)', keys: ['Shift', 'Enter'] },
      { label: 'Delete Next Word', keys: ['Ctrl', 'Delete'] },
      { label: 'Paragraph / Headings 1–3', keys: ['Ctrl', 'Alt', '0–3'] },
      { label: 'Task / Bullet / Numbered List', keys: ['Ctrl', 'Alt', '4–6'] },
      { label: 'Add Cursor (Source)', keys: ['Alt', 'Click', 'or', 'Ctrl', 'Alt', '↑ / ↓'] },
      { label: 'Fold / Unfold Section (Source)', keys: ['Ctrl', 'Shift', '[', '/', 'Ctrl', 'Shift', ']'] },
    ],
  },
  {
    title: 'Blocks & Lists',
    items: [
      { label: 'Turn Into Menu (Visual & Hybrid)', keys: ['Ctrl', '/'] },
      { label: 'Insert Slash Command', keys: ['/'] },
      { label: 'File Link Suggestions', keys: ['@', 'or', '[['] },
      { label: 'Toggle Checkbox Or Collapsible Block', keys: ['Ctrl', 'Enter'] },
      { label: 'Add Table Row Below (Visual)', keys: ['Ctrl', 'Enter'] },
      { label: 'Move Block Or Line Up / Down', keys: ['Alt', '↑ / ↓'] },
      { label: 'Move Block Past Container Up / Down', keys: ['Shift', 'Alt', '↑ / ↓'] },
      { label: 'Duplicate Block Or Selection', keys: ['Ctrl', 'D'] },
      { label: 'Delete Active Block Or Line', keys: ['Shift', 'Delete'] },
      { label: 'Indent / Outdent List Item', keys: ['Tab', '/', 'Shift', 'Tab'] },
      { label: 'Enter Block Selection Navigation', keys: ['Esc'] },
      { label: 'Extend / Step Block Selection', keys: ['Shift', '↑ / ↓'] },
      { label: 'Edit Selected Block', keys: ['Enter'] },
    ],
  },
  {
    title: 'Find & Replace',
    items: [
      { label: 'Open Find / Replace', keys: ['Ctrl', 'F', '/', 'Ctrl', 'H'] },
      { label: 'Show & Switch Replace Field', keys: ['Tab', '/', 'Shift', 'Tab'] },
      { label: 'Previous / Next Match', keys: ['↑ / ↓', 'or', 'Shift', 'Enter / Enter'] },
      { label: 'Replace Current / Replace All', keys: ['Enter', '/', 'Ctrl', 'Enter'] },
      { label: 'Toggle Match Case', keys: ['Alt', 'C'] },
      { label: 'Toggle Regular Expression', keys: ['Alt', 'R'] },
      { label: 'Close Find & Replace', keys: ['Esc'] },
    ],
  },
  {
    title: 'Navigation, BBCode & Views',
    items: [
      { label: 'Quick Command Palette', keys: ['F1'] },
      { label: 'Add YAML Property (Visual & Hybrid)', keys: ['Ctrl', ';'] },
      { label: 'Copy BBCode', keys: ['Ctrl', 'Shift', 'C'] },
      { label: 'Toggle BBCode Preview Pane', keys: ['Ctrl', 'Shift', 'P'] },
      { label: 'Toggle Split Editor', keys: ['Ctrl', '\\'] },
      { label: 'Focus Other Split Pane', keys: ['Ctrl', 'Shift', '\\'] },
      { label: 'Toggle Folder Browser', keys: ['Ctrl', 'Shift', 'E'] },
      { label: 'Rename Hovered or Selected Item in Folder Browser', keys: ['F2'] },
      { label: 'Open Settings', keys: ['Ctrl', ','] },
    ],
  },
];

export class ShortcutsDialog {
  constructor(dialog, { onClose = () => {} } = {}) {
    this.dialog = dialog;
    this.onClose = onClose;
    this.query = '';
    this.build();
  }

  build() {
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'settings-close';
    setButtonIcon(close, 'close', 'Close Keyboard Shortcuts');
    close.onclick = () => this.close();

    const title = document.createElement('h2');
    title.id = 'shortcuts-title';
    title.textContent = 'Keyboard Shortcuts';

    const header = document.createElement('div');
    header.className = 'settings-header';
    header.append(title, close);

    this.searchInput = document.createElement('input');
    this.searchInput.type = 'search';
    this.searchInput.className = 'shortcuts-search';
    this.searchInput.placeholder = 'Filter Shortcuts…';
    this.searchInput.setAttribute('aria-label', 'Filter Keyboard Shortcuts');
    this.searchInput.spellcheck = false;
    this.searchInput.oninput = () => {
      this.query = this.searchInput.value;
      this.renderSections();
    };

    const toolbar = document.createElement('div');
    toolbar.className = 'shortcuts-toolbar';
    toolbar.append(this.searchInput);

    this.body = document.createElement('div');
    this.body.className = 'shortcuts-body';

    const shell = document.createElement('div');
    shell.className = 'shortcuts-shell';
    shell.append(header, toolbar, this.body);
    this.dialog.replaceChildren(shell);

    this.dialog.addEventListener('close', () => this.onClose());
  }

  renderSections() {
    const needle = this.query.trim().toLowerCase();
    const fragments = [];
    for (const section of SHORTCUT_SECTIONS) {
      const items = section.items.filter(item => {
        if (!needle) return true;
        return item.label.toLowerCase().includes(needle)
          || section.title.toLowerCase().includes(needle)
          || item.keys.some(k => k.toLowerCase().includes(needle));
      });
      if (!items.length) continue;
      const card = document.createElement('section');
      card.className = 'shortcuts-section';
      const heading = document.createElement('h3');
      heading.textContent = section.title;
      const list = document.createElement('div');
      list.className = 'shortcuts-list';
      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'shortcuts-row';
        const label = document.createElement('span');
        label.className = 'shortcuts-label';
        label.textContent = item.label;
        const keys = document.createElement('span');
        keys.className = 'shortcuts-keys';
        for (const key of item.keys) {
          if (key === '/' || key === 'or') {
            const sep = document.createElement('span');
            sep.className = 'shortcuts-sep';
            sep.textContent = key;
            keys.append(sep);
          } else {
            const kbd = document.createElement('kbd');
            kbd.textContent = key;
            keys.append(kbd);
          }
        }
        row.append(label, keys);
        list.append(row);
      }
      card.append(heading, list);
      fragments.push(card);
    }
    if (!fragments.length) {
      const empty = document.createElement('p');
      empty.className = 'shortcuts-empty';
      empty.textContent = 'No matching shortcuts.';
      fragments.push(empty);
    }
    this.body.replaceChildren(...fragments);
  }

  open() {
    this.query = '';
    this.searchInput.value = '';
    this.renderSections();
    if (!this.dialog.open) this.dialog.showModal();
    this.searchInput.focus();
  }

  close() {
    if (this.dialog.open) this.dialog.close();
  }
}
