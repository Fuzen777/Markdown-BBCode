// ==> Section 1 - Per-Format Feature Capabilities <==
import { isMdbbcode, readDocumentSource } from './document-format.js';

const FEATURE_ALIASES = {
  toggleBlock: 'toggle',
  spoilerBlock: 'spoiler',
  taskList: 'task',
  centerBlock: 'center',
  rightBlock: 'right',
  '4': 'heading4',
  '5': 'heading5',
  '6': 'heading6',
  setColor: 'color',
  chooseColor: 'color',
  clearColor: 'color',
  clearFont: 'font',
  mathBlock: 'math',
};

const markdownHidden = ['color', 'font', 'center', 'right', 'spoiler'];
export const HIDDEN_FEATURES_BY_FORMAT = Object.freeze({
  classic: new Set([...markdownHidden, 'callout', 'mermaid', 'math', 'highlight', 'wikiLink', 'underline', 'toggle']),
  extended: new Set(markdownHidden),
  steam: new Set(['heading4', 'heading5', 'heading6', 'color', 'font', 'center', 'right', 'task', 'callout', 'inlineCode', 'highlight', 'mermaid', 'math', 'footnote']),
  nexus: new Set(['task', 'callout', 'highlight', 'mermaid', 'math', 'footnote']),
});

export function readExplicitBBCodeFormat(source, path = '') {
  try {
    const parsed = readDocumentSource(source || '', isMdbbcode(path));
    if (!parsed.explicitTarget) return null;
    return parsed.target === 'nexus' || parsed.target === 'steam' ? parsed.target : null;
  } catch {
    return null;
  }
}

export function normalizeFeatureKey(feature) {
  const raw = String(feature || '');
  if (raw.startsWith('callout:')) return 'callout';
  return FEATURE_ALIASES[raw] || raw;
}

export function isFormatFeatureVisible(format, feature, { showAll = false } = {}) {
  if (showAll || !Object.hasOwn(HIDDEN_FEATURES_BY_FORMAT, format)) return true;
  return !HIDDEN_FEATURES_BY_FORMAT[format].has(normalizeFeatureKey(feature));
}

export function syncToolbarDividers(toolbar, { excludeSelector = '#format-show-all' } = {}) {
  if (!toolbar) return;
  const children = [...toolbar.children].filter(child => !excludeSelector || !child.matches?.(excludeSelector));
  let seenVisibleControl = false;
  let pendingDivider = null;

  for (const child of children) {
    if (child.classList?.contains('toolbar-divider')) {
      child.hidden = true;
      if (seenVisibleControl && !pendingDivider) pendingDivider = child;
      continue;
    }
    if (child.hidden) continue;
    if (pendingDivider) {
      pendingDivider.hidden = false;
      pendingDivider = null;
    }
    seenVisibleControl = true;
  }
}
