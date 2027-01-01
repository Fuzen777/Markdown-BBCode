// ==> Section 1 - Local Material Symbols <==
const symbols = import.meta.glob('./assets/icons/*.svg', { query: '?raw', import: 'default', eager: true });

export function setButtonIcon(button, name, label, tooltip = label) {
  const accessibleLabel = label || button.getAttribute('aria-label') || button.textContent.trim();
  const symbol = createIcon(name);
  button.replaceChildren(symbol);
  button.classList.add('icon-button');
  button.dataset.icon = name;
  button.setAttribute('aria-label', accessibleLabel);
  // The custom tooltip replaces the native one, so the text lives in data-tooltip rather than title.
  button.dataset.tooltip = tooltip || accessibleLabel;
  button.removeAttribute('title');
}

/** The icon's SVG, without the title that would show as a native tooltip. */
export function iconMarkup(name) {
  return symbols[`./assets/icons/${name}.svg`].replace(/<title>.*?<\/title>/s, '');
}

export function createIcon(name) {
  const symbol = document.createElement('span');
  symbol.className = 'material-icon';
  symbol.setAttribute('aria-hidden', 'true');
  symbol.innerHTML = iconMarkup(name);
  return symbol;
}

const menuIcons = {
  paragraph: 'format_paragraph', heading1: 'format_h1', heading2: 'format_h2', heading3: 'format_h3',
  bullet: 'format_list_bulleted', numbered: 'format_list_numbered', task: 'checklist', quote: 'format_quote',
  code: 'code', callout: 'info', table: 'table', duplicate: 'content_copy', up: 'arrow_upward', down: 'arrow_downward',
  delete: 'delete', add: 'add', divider: 'horizontal_rule', spoiler: 'visibility_off', center: 'format_align_center', right: 'format_align_right',
  image: 'image', toggle: 'arrow_drop_down', wrap: 'info', properties: 'list_alt', comment: 'notes',
  presets: 'format_color_text', viewSource: 'view_source', emoji: 'mood', mermaid: 'account_tree', math: 'function', footnote: 'footnote', highlight: 'ink_highlighter',
  bold: 'format_bold', italic: 'format_italic', underline: 'format_underlined', strike: 'format_strikethrough',
  inlineCode: 'code', link: 'link', clear: 'format_clear', color: 'format_color_text',
};
const menuIconAliases = { toggleBlock: 'toggle', bulletList: 'bullet', orderedList: 'numbered', taskList: 'task', blockquote: 'quote', codeBlock: 'code', horizontalRule: 'divider', spoilerBlock: 'spoiler', centerBlock: 'center', rightBlock: 'right', htmlComment: 'comment', mathBlock: 'math' };

export function setMenuItemLabel(button, key, label) {
  button.replaceChildren(createIcon(menuIcons[menuIconAliases[key] || key]), document.createTextNode(label));
  button.classList.add('block-type-item');
}

export function initializeIcons() {
  const actions = {
    new: 'add', 'new-right': 'add', open: 'folder_open', import: 'file_open', save: 'save', 'save-as': 'save_as',
    export: 'file_export', copy: 'content_copy', 'choose-color': 'arrow_drop_down',
    'files-toggle': 'dock_to_left', 'shortcuts-help': 'help', 'settings-open': 'settings',
    'target-classic': 'markdown_mode', 'target-extended': 'markdown_mode',
    'target-nexus': 'NexusMods', 'target-steam': 'Steam',
    'split-swap': 'swap_horiz', 'split-close': 'close', 'split-right-btn': 'split_right',
    'split-sync-scroll-left': 'link', 'split-sync-scroll-right': 'link',
    visual: 'preview', hybrid: 'edit_note', source: 'data_object',
    'visual-right': 'preview', 'hybrid-right': 'edit_note', 'source-right': 'data_object',
    'find-toggle': 'search', 'preview-bbcode': 'preview', 'preview-close': 'close',
    'find-prev': 'arrow_upward', 'find-next': 'arrow_downward', 'find-close': 'close',
  };
  const modeTooltips = {
    visual: 'Visual Mode', hybrid: 'Hybrid Mode', source: 'Source Mode',
    'visual-right': 'Visual Mode', 'hybrid-right': 'Hybrid Mode', 'source-right': 'Source Mode',
  };
  const formats = { bold: 'format_bold', italic: 'format_italic', underline: 'format_underlined', strike: 'format_strikethrough', highlight: 'ink_highlighter', bullet: 'format_list_bulleted', numbered: 'format_list_numbered', task: 'checklist', table: 'table', callout: 'info', quote: 'format_quote', code: 'code', link: 'link', image: 'image', spoiler: 'visibility_off', center: 'format_align_center', right: 'format_align_right', clear: 'format_clear' };
  for (const [id, name] of Object.entries(actions)) {
    const button = document.getElementById(id);
    if (!button) continue;
    setButtonIcon(button, name, undefined, modeTooltips[id] || button.title || button.textContent.trim());
  }
  for (const button of document.querySelectorAll('[data-format]')) setButtonIcon(button, formats[button.dataset.format], undefined, button.title || button.textContent.trim());
  document.getElementById('update-app').prepend(createIcon('download'));
  const color = document.getElementById('apply-color');
  const swatch = document.getElementById('last-color-swatch');
  setButtonIcon(color, 'format_color_text', 'Apply Last Color');
  color.append(swatch);
  installTooltips();
}

// ==> Section 2 - Hover And Keyboard Tooltips <==
// A title set on an element that has a custom tooltip (in markup or by later code) moves into data-tooltip, so the native tooltip never shows beside the custom one. Elements without data-tooltip keep their native title.
function claimNativeTitle(element) {
  if (!element.hasAttribute('title')) return;
  element.dataset.tooltip = element.getAttribute('title');
  element.removeAttribute('title');
}

function installTooltips() {
  for (const element of document.querySelectorAll('[data-tooltip][title]')) claimNativeTitle(element);
  new MutationObserver(records => {
    for (const { target } of records) if (target.dataset?.tooltip !== undefined) claimNativeTitle(target);
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['title'] });
  const tooltip = document.createElement('div');
  tooltip.id = 'button-tooltip';
  tooltip.role = 'tooltip';
  tooltip.hidden = true;
  document.body.append(tooltip);
  let current;
  const hide = () => { current?.removeAttribute('aria-describedby'); current = null; tooltip.hidden = true; };
  const show = event => {
    const button = event.target.closest?.('[data-tooltip]');
    if (!button || button.disabled) return;
    claimNativeTitle(button);
    hide();
    current = button;
    const host = button.closest('dialog[open]') || document.body;
    if (tooltip.parentElement !== host) host.append(tooltip);
    tooltip.textContent = button.dataset.tooltip;
    tooltip.hidden = false;
    button.setAttribute('aria-describedby', tooltip.id);
    const bounds = button.getBoundingClientRect();
    tooltip.style.left = Math.max(8, Math.min(bounds.left + bounds.width / 2 - tooltip.offsetWidth / 2, innerWidth - tooltip.offsetWidth - 8)) + 'px';
    tooltip.style.top = (bounds.bottom + tooltip.offsetHeight + 12 < innerHeight ? bounds.bottom + 6 : bounds.top - tooltip.offsetHeight - 6) + 'px';
  };
  document.addEventListener('pointerover', show);
  document.addEventListener('focusin', show);
  document.addEventListener('pointerout', hide);
  document.addEventListener('focusout', hide);
  document.addEventListener('click', hide);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') hide(); });
  document.addEventListener('scroll', hide, true);
}
