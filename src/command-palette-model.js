// ==> Section 1 - Command Palette Model And Ranking <==
function parentFolderLabel(filePath) {
  if (!filePath) return 'Draft';
  const clean = String(filePath).replace(/^\\\\\?\\/, '');
  const index = Math.max(clean.lastIndexOf('\\'), clean.lastIndexOf('/'));
  return index > 0 ? clean.slice(0, index) : clean;
}

export function buildPaletteItems({ headings = [], tabs = [], activeTabId = null, mode = 'visual', previewOpen = false, lineNumbers = false, bbcodeTarget = 'nexus', splitOpen = false, sameFileSplit = false, syncScroll = true } = {}) {
  const targetLabel = bbcodeTarget === 'steam' ? 'Steam' : 'Nexus';
  const commands = [
    {
      id: 'command:mode-visual',
      group: 'Commands',
      kind: 'command',
      action: 'mode',
      value: 'visual',
      label: 'Switch to Visual Mode',
      detail: '',
      badge: mode === 'visual' ? 'Active' : '',
      shortcut: '',
      icon: 'edit',
      keywords: ['visual', 'mode', 'editor', 'wysiwyg'],
    },
    {
      id: 'command:mode-hybrid',
      group: 'Commands',
      kind: 'command',
      action: 'mode',
      value: 'hybrid',
      label: 'Switch to Hybrid Mode',
      detail: '',
      badge: mode === 'hybrid' ? 'Active' : '',
      shortcut: '',
      icon: 'notes',
      keywords: ['hybrid', 'mode', 'live', 'preview'],
    },
    {
      id: 'command:mode-source',
      group: 'Commands',
      kind: 'command',
      action: 'mode',
      value: 'source',
      label: 'Switch to Source Mode',
      detail: '',
      badge: mode === 'source' ? 'Active' : '',
      shortcut: '',
      icon: 'code',
      keywords: ['source', 'mode', 'raw', 'markdown'],
    },
    {
      id: 'command:toggle-preview',
      group: 'Commands',
      kind: 'command',
      action: 'preview',
      label: 'Toggle BBCode Preview',
      detail: previewOpen ? 'Open' : 'Hidden',
      badge: '',
      shortcut: 'Ctrl+Shift+P',
      icon: 'preview',
      keywords: ['preview', 'bbcode', 'split', 'pane', 'toggle'],
    },
    {
      id: 'command:toggle-split',
      group: 'Commands',
      kind: 'command',
      action: 'toggle-split',
      label: splitOpen ? 'Close Split Editor' : 'Split Editor Right',
      detail: splitOpen ? 'Single Pane' : 'Side By Side',
      badge: '',
      shortcut: 'Ctrl+\\',
      icon: 'split_right',
      keywords: ['split', 'pane', 'side', 'right', 'dual', 'two', 'columns', 'editor'],
    },
    ...(splitOpen ? [
      {
        id: 'command:swap-panes',
        group: 'Commands',
        kind: 'command',
        action: 'swap-panes',
        label: 'Swap Split Panes',
        detail: 'Left ↔ Right',
        badge: '',
        shortcut: '',
        icon: 'swap_horiz',
        keywords: ['swap', 'panes', 'split', 'flip', 'left', 'right'],
      },
      {
        id: 'command:focus-other-pane',
        group: 'Commands',
        kind: 'command',
        action: 'focus-other-pane',
        label: 'Focus Other Pane',
        detail: 'Switch Active Pane',
        badge: '',
        shortcut: 'Ctrl+Shift+\\',
        icon: 'split_right',
        keywords: ['focus', 'other', 'pane', 'split', 'switch'],
      },
    ] : []),
    ...(splitOpen && sameFileSplit ? [
      {
        id: 'command:toggle-sync-scroll',
        group: 'Commands',
        kind: 'command',
        action: 'toggle-sync-scroll',
        label: 'Toggle Split Scroll Sync',
        detail: syncScroll ? 'On' : 'Off',
        badge: '',
        shortcut: '',
        icon: syncScroll ? 'link' : 'link_off',
        keywords: ['sync', 'scroll', 'lock', 'split', 'pane', 'linked'],
      },
    ] : []),
    {
      id: 'command:toggle-line-numbers',
      group: 'Commands',
      kind: 'command',
      action: 'line-numbers',
      label: 'Toggle Line Numbers',
      detail: lineNumbers ? 'On' : 'Off',
      badge: '',
      shortcut: '',
      icon: 'format_list_numbered',
      keywords: ['line', 'numbers', 'gutter', 'lines', 'toggle', 'ln'],
    },
    {
      id: 'command:copy-bbcode',
      group: 'Commands',
      kind: 'command',
      action: 'copy',
      label: 'Copy BBCode',
      detail: targetLabel,
      badge: '',
      shortcut: 'Ctrl+Shift+C',
      icon: 'content_copy',
      keywords: ['copy', 'bbcode', 'clipboard', 'nexus', 'steam'],
    },
    {
      id: 'command:export-bbcode',
      group: 'Commands',
      kind: 'command',
      action: 'export',
      label: 'Export BBCode…',
      detail: targetLabel,
      badge: '',
      shortcut: '',
      icon: 'file_export',
      keywords: ['export', 'bbcode', 'save', 'file', 'nexus', 'steam'],
    },
    {
      id: 'command:style-presets',
      group: 'Commands',
      kind: 'command',
      action: 'style-presets',
      label: 'Style Presets…',
      detail: 'Current Block',
      badge: '',
      shortcut: '',
      icon: 'format_color_text',
      keywords: ['style', 'preset', 'presets', 'heading', 'font', 'color', 'apply', 'restyle'],
    },
    {
      id: 'command:shortcuts',
      group: 'Commands',
      kind: 'command',
      action: 'shortcuts',
      label: 'Keyboard Shortcuts',
      detail: '',
      badge: '',
      shortcut: '',
      icon: 'help',
      keywords: ['keyboard', 'shortcuts', 'help', 'keys', 'hotkeys'],
    },
    {
      id: 'command:whats-new',
      group: 'Commands',
      kind: 'command',
      action: 'whats-new',
      label: "What's New / Changelog",
      detail: 'Release Notes',
      badge: '',
      shortcut: '',
      icon: 'history',
      keywords: ['whats', 'new', 'changelog', 'release', 'notes', 'version', 'updates'],
    },
  ];

  const tabItems = tabs.map(tab => ({
    id: `tab:${tab.id}`,
    group: 'Open Tabs',
    kind: 'tab',
    tabId: tab.id,
    label: `${tab.name}${tab.dirty ? ' •' : ''}`,
    detail: parentFolderLabel(tab.path),
    badge: tab.id === activeTabId ? 'Active' : '',
    shortcut: '',
    icon: 'description',
    keywords: [tab.name, tab.path || 'draft', 'tab', 'switch'],
  }));

  const headingItems = headings.map((heading, index) => {
    const level = heading.level || 1;
    return {
      id: `heading:${index}`,
      group: 'Headings',
      kind: 'heading',
      heading,
      level,
      label: heading.text || `Heading ${level}`,
      detail: `H${level}`,
      badge: '',
      shortcut: '',
      icon: level <= 3 ? `format_h${level}` : 'tag',
      keywords: [`h${level}`, `heading ${level}`],
    };
  });

  return [...commands, ...tabItems, ...headingItems];
}

function subsequenceScore(text, needle) {
  let pos = 0;
  let first = -1;
  let last = -1;
  let contiguous = 0;
  let prev = -2;
  for (const ch of needle) {
    const found = text.indexOf(ch, pos);
    if (found < 0) return 0;
    if (first < 0) first = found;
    if (found === prev + 1) contiguous++;
    prev = found;
    last = found;
    pos = found + 1;
  }
  const span = Math.max(1, last - first + 1);
  return 200 + contiguous * 12 - span * 0.5 - first * 0.2;
}

function scorePaletteItem(item, normalizedQuery) {
  const label = String(item.label || '').toLowerCase();
  const detail = String(item.detail || '').toLowerCase();
  const keywords = (item.keywords || []).map(k => String(k).toLowerCase());
  const haystack = [label, detail, ...keywords].filter(Boolean).join(' ');

  if (label === normalizedQuery) return 1000;
  if (label.startsWith(normalizedQuery)) return 850 - label.length * 0.01;

  const escaped = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const boundaryMatch = label.match(new RegExp(`(?:^|[\\s/\\-_.:])${escaped}`));
  if (boundaryMatch) return 750 - (boundaryMatch.index ?? 0) * 0.1;

  const labelPos = label.indexOf(normalizedQuery);
  if (labelPos >= 0) return 650 - labelPos * 0.1;

  if (detail.includes(normalizedQuery) || keywords.some(keyword => keyword.includes(normalizedQuery))) return 500;

  const tokens = normalizedQuery.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every(token => haystack.includes(token))) {
    return tokens.every(token => label.includes(token)) ? 480 : 420;
  }

  const compact = normalizedQuery.replace(/\s+/g, '');
  if (!compact) return 0;
  return subsequenceScore(label, compact);
}

export function parsePaletteQuery(rawQuery) {
  const trimmed = String(rawQuery || '').trimStart();
  if (trimmed.startsWith('#')) return { scopeGroup: 'Headings', query: trimmed.slice(1).trim().toLowerCase() };
  if (trimmed.startsWith('>')) return { scopeGroup: 'Commands', query: trimmed.slice(1).trim().toLowerCase() };
  return { scopeGroup: null, query: trimmed.trim().toLowerCase() };
}

export function filterPaletteItems(items, rawQuery = '') {
  const { scopeGroup, query } = parsePaletteQuery(rawQuery);
  const scoped = scopeGroup ? items.filter(item => item.group === scopeGroup) : items;
  if (!query) return scoped;
  return scoped
    .map((item, index) => ({ item, index, score: scorePaletteItem(item, query) }))
    .filter(entry => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(entry => entry.item);
}
