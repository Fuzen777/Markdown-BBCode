// ==> Section 1 - Settings Dialog Shell <==
// Dynamically imported the first time Settings opens, so none of this costs startup time.
import { createFileAssociationsPicker } from '@fuzen/ui/vanilla';
import { setButtonIcon } from '../icons.js';
import { DISMISSABLE_PROMPTS } from '../prompts.js';
import { createCustomWidthStepper } from '../custom-width-stepper.js';
import { LINT_PRESETS, LINT_DEBOUNCE_RANGE, LINT_LARGE_FILE_RANGE, BBCODE_SCOPES, FILE_TYPE_RULE_NOTES, clampInteger, resolveBaseLintConfig } from '../lint/lint-config.js';
import { LINK_DEPTH_RANGE, LINK_UP_RANGE } from '../file-link-index.js';
import { CODE_BLOCK_MAX_LINES_RANGE, DEFAULT_CODE_BLOCK_MAX_LINES } from '../code-block-meta.js';
import {
  LINT_CATEGORIES, buildRuleCatalog, ruleMatchesSearch, resolveRuleState, overrideForState, withOverride,
  optionInputValue, parseOptionInput, withOption,
} from './lint-rule-catalog.js';

const PAGES = [['general', 'General'], ['presets', 'Style Presets'], ['linting', 'Linting'], ['prompts', 'Prompts'], ['about', 'About']];

const CHOICE_LABELS = { fix: 'Fix Anyway', source: 'Switch to Source', continue: 'Continue Export', import: 'Import' };
function choiceLabel(choice) { return CHOICE_LABELS[choice] || choice; }

function element(tag, properties = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (key === 'className') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key.startsWith('aria-') || key.startsWith('data-') || key === 'role' || key === 'for') node.setAttribute(key, value);
    else node[key] = value;
  }
  node.append(...children.filter(Boolean));
  return node;
}

function segmented(label, choices, current, onChoose) {
  const group = element('div', { className: 'mode-switch outline-switch', role: 'group', 'aria-label': label });
  for (const [value, text] of choices) {
    const button = element('button', { type: 'button', text, 'aria-pressed': String(value === current) });
    button.onclick = () => onChoose(value);
    group.append(button);
  }
  return group;
}

function settingRow(label, control, hint = '') {
  return element('div', { className: 'settings-row' }, [
    element('div', { className: 'settings-row-label' }, [element('span', { className: 'settings-label', text: label }), hint && element('span', { className: 'settings-hint', text: hint })]),
    element('div', { className: 'settings-row-control' }, [control]),
  ]);
}

export class SettingsDialog {
  constructor(dialog, host) {
    this.dialog = dialog;
    this.host = host;
    this.page = 'general';
    this.catalog = null;
    this.presetConfig = null;
    this.presetId = null;
    this.query = '';
    this.category = '';
    this.onlyModified = false;
    this.expanded = new Set();
    this.aboutSection = null;
    this.fileAssociationsPicker = null;
    this.customWidthStepper = null;
    this.build();
    this.dialog.addEventListener('close', () => {
      this.cleanupAbout();
      this.cleanupFileAssociations();
      this.cleanupCustomWidth();
    });
  }

  cleanupCustomWidth() {
    this.customWidthStepper?.destroy();
    this.customWidthStepper = null;
  }

  cleanupAbout() {
    this.aboutSection?.destroy();
    this.aboutSection = null;
  }

  cleanupFileAssociations() {
    this.fileAssociationsPicker?.destroy();
    this.fileAssociationsPicker = null;
  }

  build() {
    const close = element('button', { type: 'button', className: 'settings-close' });
    setButtonIcon(close, 'close', 'Close Settings');
    close.onclick = () => this.dialog.close();
    this.nav = element('nav', { className: 'settings-nav', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Settings Pages' });
    for (const [id, label] of PAGES) {
      const tab = element('button', { type: 'button', role: 'tab', text: label, id: `settings-tab-${id}`, 'aria-controls': 'settings-page' });
      tab.onclick = () => this.show(id);
      tab.onkeydown = event => {
        if (!['ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const index = PAGES.findIndex(([page]) => page === this.page);
        const next = PAGES[(index + (event.key === 'ArrowDown' ? 1 : PAGES.length - 1)) % PAGES.length][0];
        this.show(next);
        this.nav.querySelector(`#settings-tab-${next}`).focus();
      };
      this.nav.append(tab);
    }
    this.content = element('section', { className: 'settings-page', id: 'settings-page', role: 'tabpanel' });
    this.dialog.replaceChildren(element('div', { className: 'settings-shell' }, [
      element('div', { className: 'settings-header' }, [element('h2', { id: 'settings-title', text: 'Settings' }), close]),
      element('div', { className: 'settings-body' }, [this.nav, this.content]),
    ]));
  }

  isOpen() { return this.dialog.open; }

  async open(page = this.page) {
    if (!this.dialog.open) this.dialog.showModal();
    await this.show(page);
    this.nav.querySelector(`#settings-tab-${this.page}`)?.focus();
  }

  async show(page) {
    this.page = PAGES.some(([id]) => id === page) ? page : 'general';
    if (this.page !== 'about') this.cleanupAbout();
    if (this.page !== 'general') { this.cleanupFileAssociations(); this.cleanupCustomWidth(); }
    for (const tab of this.nav.children) {
      const selected = tab.id === `settings-tab-${this.page}`;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
    }
    this.content.setAttribute('aria-labelledby', `settings-tab-${this.page}`);
    if (this.page === 'general') this.renderGeneral();
    else if (this.page === 'prompts') this.renderPrompts();
    else if (this.page === 'about') this.renderAbout();
    else if (this.page === 'presets') await this.renderPresets();
    else await this.renderLinting();
  }

  // Called by the app whenever settings change elsewhere (header controls, Lint tab, window focus).
  sync() {
    if (!this.dialog.open) return;
    if (this.page === 'general') this.renderGeneral({ refreshAssociations: false });
    else if (this.page === 'prompts') this.renderPrompts();
    else if (this.page === 'about') {
      if (this.aboutSection) {
        this.aboutSection.updateUpdater();
        this.aboutSection.updateDataLocation();
      } else {
        this.renderAbout();
      }
    }
    else if (this.page === 'presets') void this.renderPresets();
    else void this.syncLinting();
  }

  renderAbout() {
    this.cleanupAbout();
    this.content.replaceChildren(element('h3', { text: 'About' }));
    this.aboutSection = this.host.mountAboutSection?.(this.content) ?? null;
  }

  // ==> Section 2B - Prompts Page <==
  // Lists every prompt that offers Don't Show This Again; ticking Show brings a dismissed one back.
  renderPrompts() {
    const dismissed = this.host.getState().dismissedPrompts || {};
    const rows = DISMISSABLE_PROMPTS.map(prompt => {
      const input = element('input', { type: 'checkbox', checked: !dismissed[prompt.id], 'aria-label': `Show ${prompt.label}`, 'data-prompt': prompt.id });
      input.onchange = () => this.host.setPromptShown(prompt.id, input.checked);
      const status = dismissed[prompt.id] ? `Skipped: answers ${choiceLabel(dismissed[prompt.id])} automatically.` : 'Shown when needed.';
      return element('label', { className: 'settings-check' }, [input, element('span', {}, [
        element('span', { className: 'settings-label', text: prompt.label }),
        element('span', { className: 'settings-hint', text: `${prompt.description} ${status}` }),
      ])]);
    });
    const reset = element('button', { type: 'button', text: 'Reset All', disabled: !Object.keys(dismissed).length });
    reset.onclick = () => this.host.resetPrompts();
    this.content.replaceChildren(
      element('div', { className: 'settings-section-header' }, [element('h3', { text: 'Prompts' }), reset]),
      element('p', { className: 'settings-hint', text: 'Confirmations you chose not to see again. Data-loss and conflict prompts always show.' }),
      ...rows,
    );
  }

  // ==> Section 2C - Style Presets Page <==
  // Rename, re-flavor or delete presets. Styles come from blocks (Style Presets… in a block menu).
  async renderPresets() {
    const { STYLE_PRESET_FLAVORS, blockTypeLabel, styleSummary, normalizePresetName } = await import('../style-presets.js');
    const store = await this.host.loadStylePresets();
    if (this.page !== 'presets') return;
    const save = presets => this.host.saveStylePresets({ ...store, presets }).then(() => this.renderPresets());
    const rows = store.presets.map(preset => {
      const name = element('input', { type: 'text', value: preset.name, className: 'settings-preset-name', 'aria-label': `${preset.name} Preset Name`, spellcheck: false });
      name.onchange = () => save(store.presets.map(entry => entry.id === preset.id ? { ...entry, name: normalizePresetName(name.value, entry.name) } : entry));
      name.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); name.blur(); } };
      const sample = element('span', { className: 'settings-preset-sample', text: blockTypeLabel(preset.blockType) });
      if (preset.style.bold) sample.style.fontWeight = '600';
      if (preset.style.italic) sample.style.fontStyle = 'italic';
      if (preset.style.underline) sample.style.textDecoration = 'underline';
      if (preset.style.color) sample.style.color = preset.style.color;
      if (preset.style.font) sample.style.fontFamily = preset.style.font;
      sample.classList.toggle('quoted', preset.style.quoted);
      sample.classList.toggle('centered', preset.style.centered);
      const remove = element('button', { type: 'button', className: 'settings-preset-delete' });
      setButtonIcon(remove, 'delete', `Delete ${preset.name}`);
      remove.onclick = () => {
        if (remove.dataset.confirm !== 'true') {
          remove.dataset.confirm = 'true';
          remove.classList.add('danger');
          remove.replaceChildren(document.createTextNode('Confirm'));
          remove.addEventListener('blur', () => this.renderPresets(), { once: true });
          return;
        }
        void save(store.presets.filter(entry => entry.id !== preset.id));
      };
      return element('div', { className: 'settings-row settings-preset-row', 'data-preset': preset.id }, [
        element('div', { className: 'settings-row-label' }, [
          element('div', { className: 'settings-preset-title' }, [sample, name]),
          element('span', { className: 'settings-hint', text: styleSummary(preset.style) }),
        ]),
        element('div', { className: 'settings-row-control' }, [
          segmented(`${preset.name} Files`, STYLE_PRESET_FLAVORS, preset.flavor, flavor => save(store.presets.map(entry => entry.id === preset.id ? { ...entry, flavor } : entry))),
          remove,
        ]),
      ]);
    });
    const empty = element('div', { className: 'settings-empty' }, [
      element('span', { className: 'settings-label', text: 'No Style Presets' }),
      element('span', { className: 'settings-hint', text: 'Style a heading or paragraph, then choose Style Presets… in its block menu to save it.' }),
    ]);
    this.content.replaceChildren(
      element('h3', { text: 'Style Presets' }),
      element('p', { className: 'settings-hint', text: 'Apply them from a block menu or the command palette (F1). Nexus and Steam presets only show in files of that format.' }),
      ...(rows.length ? rows : [empty]),
    );
  }

  // ==> Section 2 - General Page <==
  syncFileAssociations() {
    if (!this.fileAssociationsPicker) return;
    const state = this.host.getState();
    this.fileAssociationsPicker.update({
      selectedIds: state.fileAssociations || [],
      status: state.fileAssociationsStatus || this.emptyFileAssociationsStatus(),
    });
  }

  emptyFileAssociationsStatus() {
    return {
      registered: false,
      ownedByThisCopy: false,
      defaultAppsUri: 'ms-settings:defaultapps',
      effectiveIds: [],
      entries: [
        { id: '.md', kind: 'fileExtension', target: '.md', label: '.md', ownerKind: 'unclaimed', canDirectClaim: true },
        { id: '.markdown', kind: 'fileExtension', target: '.markdown', label: '.markdown', ownerKind: 'unclaimed', canDirectClaim: true },
        { id: '.mdbbcode', kind: 'fileExtension', target: '.mdbbcode', label: '.mdbbcode', ownerKind: 'unclaimed', canDirectClaim: true },
        { id: '.bbcode', kind: 'fileExtension', target: '.bbcode', label: '.bbcode', ownerKind: 'unclaimed', canDirectClaim: true },
        { id: '.txt', kind: 'fileExtension', target: '.txt', label: '.txt', ownerKind: 'unclaimed', canDirectClaim: true },
      ],
    };
  }

  fontPicker(key, label, fallback, current) {
    const input = element('input', { type: 'search', 'aria-label': label, placeholder: fallback, value: current || '', disabled: true });
    const list = element('datalist', { id: key + '-families' });
    input.setAttribute('list', list.id);
    this.fontFamilies ??= this.host.listEditorFonts().catch(() => []);
    this.fontFamilies.then(families => {
      if (!input.isConnected) return;
      const choices = [fallback, ...families];
      for (const value of choices) list.append(element('option', { value }));
      input.disabled = false;
      input.onchange = () => {
        const match = choices.find(name => name.toLowerCase() === input.value.trim().toLowerCase());
        if (!match && input.value.trim()) {
          input.value = current || '';
          return;
        }
        current = match && match !== fallback ? match : '';
        input.value = current;
        this.host.setEditorFont(key, current);
      };
    });
    return element('div', {}, [input, list]);
  }

  renderGeneral({ refreshAssociations = true } = {}) {
    this.cleanupFileAssociations();
    const state = this.host.getState();
    const linkSearch = state.linkSearch || { maxDepth: 5, maxUp: 1 };
    const depthField = this.numberField('Subfolder Depth', 'levels', linkSearch.maxDepth, LINK_DEPTH_RANGE, maxDepth => this.host.setLinkSearch({ maxDepth }), 1);
    const upField = this.numberField('Parent Folders Up', 'folders', linkSearch.maxUp, LINK_UP_RANGE, maxUp => this.host.setLinkSearch({ maxUp }), 1);
    const codeMaxLinesField = this.numberField('Code Block Max Lines', 'lines', state.codeBlockMaxLines ?? DEFAULT_CODE_BLOCK_MAX_LINES, CODE_BLOCK_MAX_LINES_RANGE, maxLines => this.host.setCodeBlockMaxLines(maxLines), 5);
    const assocHost = element('div', { className: 'settings-file-associations' });
    if (!state.isDev) this.fileAssociationsPicker = createFileAssociationsPicker({
      appName: 'Markdown BBCode',
      selectedIds: state.fileAssociations || [],
      status: state.fileAssociationsStatus || this.emptyFileAssociationsStatus(),
      presets: [
        { id: 'markdown', label: 'Markdown', ids: ['.md', '.markdown', '.mdbbcode'], tooltip: 'Select .md, .markdown, and .mdbbcode' },
        { id: 'all', label: 'All', ids: ['.md', '.markdown', '.mdbbcode', '.bbcode', '.txt'], tooltip: 'Select all supported extensions' },
        { id: 'none', label: 'None', ids: [], tooltip: 'Unregister all file associations' },
      ],
      onChangeSelected: nextIds => {
        void this.host.setFileAssociations?.(nextIds);
      },
      onRefreshStatus: () => {
        void this.host.refreshFileAssociationsStatus?.();
      },
      onOpenDefaultApps: () => {
        void this.host.openDefaultApps?.();
      },
    });
    if (this.fileAssociationsPicker) assocHost.append(this.fileAssociationsPicker.element);
    this.cleanupCustomWidth();
    if (state.viewportWidth === 'custom') this.customWidthStepper = createCustomWidthStepper(state.customWidth, width => this.host.setViewportWidth('custom', width));
    this.content.replaceChildren(
      element('h3', { text: 'General' }),
      settingRow('Theme', segmented('Theme', [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']], state.theme, value => this.host.setTheme(value)), 'Auto follows Windows.'),
      settingRow('BBCode Dialect', segmented('BBCode Dialect', [['nexus', 'Nexus'], ['steam', 'Steam']], state.bbcodeTarget, value => this.host.setBBCodeTarget(value)), 'Used for the preview, Copy BBCode and Export.'),
      settingRow('Auto-Sync .mdbbcode To .txt', segmented('Auto-Sync .mdbbcode To .txt', [['off', 'Off'], ['on', 'On']], state.autoSyncMdbbcodeTxt ? 'on' : 'off', value => this.host.setAutoSyncMdbbcodeTxt(value === 'on')), 'Automatically create and update a same-name .txt BBCode file whenever a .mdbbcode document saves.'),
      settingRow('Prose Font', this.fontPicker('proseFont', 'Prose Font', 'Default', state.proseFont), 'Visual and Hybrid text. Files set to Nexus keep default fonts in every mode.'),
      settingRow('Source Font', this.fontPicker('sourceFont', 'Source Font', 'Follow Prose', state.sourceFont), 'Clear to follow your prose choice. Without a custom font, Source stays fixed-width.'),
      settingRow('Editor Width', segmented('Editor Width', [['page', 'Page'], ['custom', 'Custom'], ['full', 'Full']], state.viewportWidth, value => this.host.setViewportWidth(value)), 'Page caps content at 800 px.'),
      ...(this.customWidthStepper ? [settingRow('Custom Width', this.customWidthStepper.element)] : []),
      settingRow('Document Outline', segmented('Document Outline', [['off', 'Off'], ['floating', 'Float'], ['docked', 'Dock']], state.outlineMode, value => this.host.setOutlineMode(value))),
      settingRow('Line Numbers', segmented('Line Numbers', [['off', 'Off'], ['on', 'On']], state.lineNumbers ? 'on' : 'off', value => this.host.setLineNumbers(value === 'on')), 'Show source line numbers in Visual, Hybrid, and Source modes.'),
      settingRow('Properties Panel', segmented('Properties Panel', [['remember', 'Remember'], ['expanded', 'Expanded'], ['collapsed', 'Collapsed']], state.propertiesPanel, value => this.host.setPropertiesPanel(value)), 'How the front matter panel opens in Visual and Hybrid.'),
      settingRow('Tab Close Button', segmented('Tab Close Button', [['hover', 'On Hover'], ['off', 'Off']], state.tabCloseButton || 'hover', value => this.host.setTabCloseButton(value)), 'Close tabs with the X button on hover, middle-click, Ctrl+W, or right-click.'),
      settingRow('Preview Tabs', segmented('Preview Tabs', [['on', 'On'], ['off', 'Off']], state.previewTabs === false ? 'off' : 'on', value => this.host.setPreviewTabs(value === 'on')), 'Single-clicking in Files reuses one italic Preview Tab until edited, double-clicked, dragged, or pinned.'),
      settingRow('Collapse Sibling Folders', segmented('Collapse Sibling Folders', [['off', 'Off'], ['on', 'On']], state.collapseSiblings ? 'on' : 'off', value => this.host.setCollapseSiblings(value === 'on')), 'Collapse open sibling folders in the Files sidebar when expanding another folder.'),
      settingRow('Ligatures', segmented('Ligatures', [['off', 'Off'], ['replace', 'Replace'], ['aesthetic', 'Aesthetic']], state.ligatures || 'aesthetic', value => this.host.setLigatures(value)), 'Render or replace sequences like ->, ---, and != (Aesthetic keeps raw Markdown; Replace converts as you type with Backspace revert).'),
      settingRow('Code Block Word Wrap', segmented('Code Block Word Wrap', [['on', 'On'], ['off', 'Off']], state.codeBlockWrap === false ? 'off' : 'on', value => this.host.setCodeBlockWrap(value === 'on')), 'Wrap long lines inside code blocks instead of scrolling horizontally.'),
      settingRow('Code Block Max Lines', codeMaxLinesField, 'Collapse taller code blocks with a Show More button (0 turns collapse off).'),
      element('div', { className: 'settings-section-header' }, [element('h3', { text: 'File Linking (@ / [[)' })]),
      settingRow('Subfolder Depth', depthField, 'Maximum subfolders below the workspace root to index (0–12).'),
      settingRow('Parent Folders Up', upField, 'Parent folders above the current file or unlocked root to include (0–6). Ignored when locked.'),
      settingRow('Link Hover Previews', segmented('Link Hover Previews', [['on', 'On'], ['off', 'Off']], state.linkHoverPreviews === false ? 'off' : 'on', value => this.host.setLinkHoverPreviews(value === 'on')), 'Show a 3-line excerpt underneath the link action bar when hovering local Markdown links.'),
      element('div', { className: 'settings-section-header' }, [element('h3', { text: 'Windows File Associations' })]),
      element('p', { className: 'settings-hint', text: state.isDev ? 'Markdown BBCode Dev never opens files from Windows. File types stay with Markdown BBCode.' : 'Opt-in per-user Open With and Windows Default Apps registration (no admin rights or Explorer context menu entries). Nothing is registered until you select an extension.' }),
      assocHost,
    );
    if (refreshAssociations && !state.isDev) void this.host.refreshFileAssociationsStatus?.();
  }

  // ==> Section 3 - Linting Page <==
  async ensureCatalog() {
    if (!this.catalog) {
      const schema = await import('markdownlint-config-schema').then(module => module.default);
      this.catalog = buildRuleCatalog(schema);
    }
    const preset = this.host.getState().lint.preset;
    if (this.presetId !== preset || !this.presetConfig) {
      this.presetConfig = await this.host.loadPresetConfig(preset);
      this.presetId = preset;
    }
  }

  numberField(label, unit, value, range, onCommit, step = 50) {
    const input = element('input', { type: 'number', min: range.min, max: range.max, step, value: String(value), 'aria-label': label, className: 'settings-number' });
    input.onchange = () => {
      const next = clampInteger(input.value, range, value);
      input.value = String(next);
      onCommit(next);
    };
    input.onkeydown = event => { if (event.key === 'Enter') { event.preventDefault(); input.dispatchEvent(new Event('change')); } };
    return element('span', { className: 'settings-number-field' }, [input, element('span', { className: 'settings-unit', text: unit })]);
  }

  async renderLinting() {
    const state = this.host.getState();
    const lint = state.lint;
    this.enabledInput = element('input', { type: 'checkbox', checked: lint.enabled, id: 'settings-lint-enabled' });
    this.enabledInput.onchange = () => this.host.setLintEnabled(this.enabledInput.checked);
    this.debounceField = this.numberField('Lint Delay', 'ms', lint.debounceMs, LINT_DEBOUNCE_RANGE, value => this.host.updateLint({ debounceMs: value }));
    this.largeFileField = this.numberField('Large File Threshold', 'KB', lint.largeFileKB, LINT_LARGE_FILE_RANGE, value => this.host.updateLint({ largeFileKB: value }));
    this.presetSelect = element('select', { 'aria-label': 'Preset', className: 'settings-preset' }, LINT_PRESETS.map(preset => element('option', { value: preset.id, text: preset.label })));
    this.presetSelect.value = lint.preset;
    this.presetSelect.onchange = async () => {
      await this.host.updateLint({ preset: this.presetSelect.value });
      await this.ensureCatalog();
      this.renderRules();
    };
    this.useProjectConfigInput = element('input', { type: 'checkbox', checked: lint.useProjectConfig !== false, id: 'settings-lint-use-project' });
    this.useProjectConfigInput.onchange = () => {
      void this.host.updateLint({ useProjectConfig: this.useProjectConfigInput.checked }).then(() => {
        this.applyProjectState();
        this.renderRules();
      });
    };
    this.projectNotice = element('div', { className: 'settings-notice', role: 'status', hidden: true });
    this.search = element('input', { type: 'search', placeholder: 'Search Rules', 'aria-label': 'Search Rules', value: this.query, className: 'settings-search' });
    this.search.oninput = () => { this.query = this.search.value; this.renderRules(); };
    this.categorySelect = element('select', { 'aria-label': 'Category' }, [element('option', { value: '', text: 'All Categories' }), ...LINT_CATEGORIES.map(category => element('option', { value: category, text: category }))]);
    this.categorySelect.value = this.category;
    this.categorySelect.onchange = () => { this.category = this.categorySelect.value; this.renderRules(); };
    this.modifiedInput = element('input', { type: 'checkbox', checked: this.onlyModified });
    this.modifiedInput.onchange = () => { this.onlyModified = this.modifiedInput.checked; this.renderRules(); };
    this.ruleCount = element('span', { className: 'settings-rule-count', 'aria-live': 'polite' });
    this.ruleList = element('div', { className: 'rule-list', role: 'list', 'aria-label': 'Lint Rules' });
    this.rulesFieldset = element('fieldset', { className: 'settings-rules' }, [
      element('div', { className: 'rule-toolbar' }, [
        this.search, this.categorySelect,
        element('label', { className: 'settings-check inline' }, [this.modifiedInput, document.createTextNode('Only Modified')]),
        this.ruleCount,
      ]),
      this.ruleList,
    ]);
    this.content.replaceChildren(
      element('h3', { text: 'Linting' }),
      element('label', { className: 'settings-check' }, [this.enabledInput, element('span', {}, [
        element('span', { className: 'settings-label', text: 'Enable Markdown Linting' }),
        element('span', { className: 'settings-hint', text: 'Checks the open document with markdownlint in the background.' }),
      ])]),
      this.markersCheck(lint),
      this.trailingSpacesCheck(lint),
      this.bbcodeCheck(lint),
      settingRow('Lint Delay', this.debounceField, 'Wait after the last keystroke, 150 to 2000 ms.'),
      settingRow('Large File Threshold', this.largeFileField, 'Larger documents lint only on demand, 50 to 5000 KB.'),
      element('label', { className: 'settings-check' }, [this.useProjectConfigInput, element('span', {}, [
        element('span', { className: 'settings-label', text: 'Use Project Config' }),
        element('span', { className: 'settings-hint', text: 'Use ancestor .markdownlint.json(c) files as the base config; rule changes below save as portable overrides.' }),
      ])]),
      element('div', { className: 'settings-section-header' }, [element('h3', { text: 'Rules' }), element('label', { className: 'settings-inline-field' }, [document.createTextNode('Preset'), this.presetSelect])]),
      this.projectNotice,
      this.rulesFieldset,
    );
    this.ruleList.append(element('p', { className: 'settings-hint', text: 'Loading rules…' }));
    await this.ensureCatalog();
    this.applyProjectState();
    this.renderRules();
  }

  markersCheck(lint) {
    this.markersInput = element('input', { type: 'checkbox', checked: lint.markers, id: 'settings-lint-markers' });
    this.markersInput.onchange = () => this.host.updateLint({ markers: this.markersInput.checked });
    return element('label', { className: 'settings-check' }, [this.markersInput, element('span', {}, [
      element('span', { className: 'settings-label', text: 'Show Inline Markers' }),
      element('span', { className: 'settings-hint', text: 'Marks problem blocks in Visual and Hybrid, underlines them in the active Hybrid block and adds ticks to the floating outline.' }),
    ])]);
  }

  trailingSpacesCheck(lint) {
    this.trailingSpacesInput = element('input', { type: 'checkbox', checked: lint.autoFixMD009 });
    this.trailingSpacesInput.onchange = () => this.host.updateLint({ autoFixMD009: this.trailingSpacesInput.checked });
    return element('label', { className: 'settings-check' }, [this.trailingSpacesInput,
      element('span', { className: 'settings-label', text: 'Fix Trailing Spaces When Leaving a Block (MD009)' })]);
  }

  bbcodeCheck(lint) {
    this.bbcodeInput = element('select', { 'aria-label': 'BBCode Export Warnings', id: 'settings-lint-bbcode' }, BBCODE_SCOPES.map(scope => element('option', { value: scope.id, text: scope.label })));
    this.bbcodeInput.value = lint.bbcodeScope;
    this.bbcodeInput.onchange = () => this.host.updateLint({ bbcodeScope: this.bbcodeInput.value });
    return settingRow('BBCode Export Warnings', this.bbcodeInput, 'What the Nexus or Steam export would drop or change, up to 100 KB. A file’s bbcodeLint front matter overrides this.');
  }

  async syncLinting() {
    if (!this.enabledInput) return;
    const state = this.host.getState();
    const lint = state.lint;
    this.enabledInput.checked = lint.enabled;
    this.markersInput.checked = lint.markers;
    this.trailingSpacesInput.checked = lint.autoFixMD009;
    this.bbcodeInput.value = lint.bbcodeScope;
    const projectChanged = this.renderedProjectKey !== this.projectStateKey(state);
    if (this.useProjectConfigInput) this.useProjectConfigInput.checked = lint.useProjectConfig !== false;
    const presetChanged = this.presetSelect.value !== lint.preset;
    this.presetSelect.value = lint.preset;
    this.applyProjectState();
    if (presetChanged || projectChanged) { await this.ensureCatalog(); this.renderRules(); }
  }

  projectStateKey(state = this.host.getState()) {
    const project = state.project;
    return JSON.stringify([Boolean(state.lint?.useProjectConfig !== false), project?.path || '', Boolean(project?.config), project?.config || null]);
  }

  applyProjectState() {
    const state = this.host.getState();
    const project = state.project;
    const useProject = state.lint?.useProjectConfig !== false;
    const projectActive = Boolean(useProject && project?.config);
    this.renderedProjectKey = this.projectStateKey(state);
    this.rulesFieldset.disabled = false;
    this.presetSelect.disabled = projectActive;
    this.projectNotice.hidden = !project;
    this.projectNotice.classList.toggle('warning', Boolean(project && (!project.config || !useProject)));
    if (!project) { this.projectNotice.textContent = ''; return; }
    if (project.error) {
      this.projectNotice.textContent = `Could not read ${project.path}: ${project.error} These settings apply instead.`;
      return;
    }
    if (project.unsupported) {
      this.projectNotice.textContent = `Found ${project.path}. Only .markdownlint.jsonc and .markdownlint.json are supported, so these settings apply.`;
      return;
    }
    this.projectNotice.textContent = useProject
      ? `Using ${project.path} as base (read-only). Rule changes save as portable overrides.`
      : `Ignoring ${project.path} while Use Project Config is off.`;
  }

  // ==> Section 4 - Rule Browser <==
  activeBaseConfig() {
    const state = this.host.getState();
    if (state.lint?.useProjectConfig !== false && state.project?.config) return state.project.config;
    return this.presetConfig;
  }

  effectiveConfig() {
    const state = this.host.getState();
    return resolveBaseLintConfig({
      presetConfig: this.presetConfig,
      projectConfig: state.project?.config,
      useProjectConfig: state.lint?.useProjectConfig !== false,
      rules: state.lint.rules,
    });
  }

  renderRules() {
    if (!this.catalog || !this.ruleList) return;
    this.renderedProjectKey = this.projectStateKey();
    const rules = this.host.getState().lint.rules;
    const visible = this.catalog.filter(rule => ruleMatchesSearch(rule, this.query)
      && (!this.category || rule.category === this.category)
      && (!this.onlyModified || rule.id in rules));
    this.ruleCount.textContent = `${visible.length} ${visible.length === 1 ? 'Rule' : 'Rules'}`;
    const config = this.effectiveConfig();
    this.ruleList.replaceChildren(...visible.map(rule => this.ruleCard(rule, config, rules)));
    if (!visible.length) this.ruleList.append(element('p', { className: 'settings-hint rule-empty', text: 'No rules match these filters.' }));
  }

  async commitRule(rule, nextState) {
    const lint = this.host.getState().lint;
    const override = overrideForState(this.activeBaseConfig(), rule, nextState);
    await this.host.updateLint({ rules: withOverride(lint.rules, rule.id, override) });
    this.refreshCard(rule);
  }

  async resetRule(rule) {
    const lint = this.host.getState().lint;
    await this.host.updateLint({ rules: withOverride(lint.rules, rule.id, undefined) });
    this.refreshCard(rule);
  }

  refreshCard(rule) {
    const card = this.ruleList.querySelector(`[data-rule="${rule.id}"]`);
    if (!card) return;
    const focusKey = document.activeElement?.dataset?.focusKey;
    const next = this.ruleCard(rule, this.effectiveConfig(), this.host.getState().lint.rules);
    card.replaceWith(next);
    if (focusKey) next.querySelector(`[data-focus-key="${focusKey}"]`)?.focus();
  }

  ruleCard(rule, config, overrides) {
    const state = resolveRuleState(config, rule);
    const modified = rule.id in overrides;
    const card = element('div', { className: `rule-card${state.enabled ? '' : ' disabled'}${modified ? ' modified' : ''}`, role: 'listitem', 'data-rule': rule.id });
    const toggle = element('input', { type: 'checkbox', checked: state.enabled, 'aria-label': `Enable ${rule.id}`, 'data-focus-key': 'enabled' });
    toggle.onchange = () => this.commitRule(rule, { ...state, enabled: toggle.checked });
    const severity = element('select', { 'aria-label': `${rule.id} Severity`, disabled: !state.enabled, 'data-focus-key': 'severity' }, [
      element('option', { value: 'warning', text: 'Warning' }),
      element('option', { value: 'error', text: 'Error' }),
    ]);
    severity.value = state.severity;
    severity.onchange = () => this.commitRule(rule, { ...state, severity: severity.value });
    const reset = element('button', { type: 'button', className: 'rule-reset', text: 'Reset', disabled: !modified, 'aria-label': `Reset ${rule.id}`, title: `Reset ${rule.id} To Preset`, 'data-focus-key': 'reset' });
    reset.onclick = () => this.resetRule(rule);
    const head = element('div', { className: 'rule-head' }, [
      element('label', { className: 'rule-toggle' }, [toggle, element('span', { className: 'rule-id', text: rule.id }), element('span', { className: 'rule-alias', text: rule.aliases.join(' / ') })]),
      element('span', { className: 'rule-description', text: rule.description, title: rule.description }),
      severity,
      reset,
    ]);
    if (rule.docs) {
      const docs = element('button', { type: 'button', className: 'rule-docs' });
      setButtonIcon(docs, 'open_in_new', `Open ${rule.id} Documentation`);
      docs.onclick = () => this.host.openUrl(rule.docs);
      head.append(docs);
    }
    card.append(head);
    if (FILE_TYPE_RULE_NOTES[rule.id]) card.append(element('p', { className: 'settings-hint rule-note', text: FILE_TYPE_RULE_NOTES[rule.id] }));
    if (rule.options.length) {
      const details = element('details', { className: 'rule-options', open: this.expanded.has(rule.id) });
      details.ontoggle = () => { if (details.open) this.expanded.add(rule.id); else this.expanded.delete(rule.id); };
      details.append(element('summary', { text: `Options (${rule.options.length})` }));
      for (const option of rule.options) details.append(this.optionField(rule, state, option));
      card.append(details);
    }
    return card;
  }

  optionField(rule, state, option) {
    const value = optionInputValue(option, state.options[option.name]);
    const label = `${rule.id} ${option.name}`;
    let input;
    if (option.editor === 'checkbox') {
      input = element('input', { type: 'checkbox', checked: value });
    } else if (option.editor === 'select') {
      input = element('select', {}, option.choices.map(choice => element('option', { value: choice, text: String(choice) })));
      input.value = value;
    } else if (option.editor === 'number') {
      input = element('input', { type: 'number', value: String(value), step: String(option.step ?? 1) });
      if (typeof option.min === 'number') input.min = String(option.min);
    } else {
      input = element('input', { type: 'text', value: String(value), placeholder: option.editor === 'list' || option.editor === 'numbers' ? 'Comma-Separated' : '' });
    }
    input.setAttribute('aria-label', label);
    input.dataset.focusKey = `option-${option.name}`;
    input.disabled = !state.enabled;
    input.onchange = () => {
      const parsed = parseOptionInput(option, option.editor === 'checkbox' ? input.checked : input.value);
      if (parsed === undefined) { input.setCustomValidity('Invalid value'); input.reportValidity(); return; }
      input.setCustomValidity('');
      void this.commitRule(rule, withOption(state, option, parsed));
    };
    return element('label', { className: `rule-option editor-${option.editor}` }, [
      element('span', { className: 'rule-option-name', text: option.name }),
      input,
      element('span', { className: 'settings-hint', text: option.description }),
    ]);
  }
}
