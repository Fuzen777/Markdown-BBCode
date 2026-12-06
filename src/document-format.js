// ==> Section 1 - Preserved Markdown Frontmatter <==
import { isMap, parseDocument } from 'yaml';
import { markdownToBBCodeWithWarnings } from './markdown.js';

export const BBCODE_FORMAT_KEY = 'bbcodeFormat';
export const LINT_DISABLE_KEY = 'lintDisable';
export const NEXUS_QUOTE_HEADINGS_KEY = 'nexusQuoteHeadings';
export const HEADING_LEVELS = [1, 2, 3, 4, 5, 6];

// `nexusQuoteHeadings: all` or a list such as `[h1, h2]` (numbers and `h1`..`h6` both accepted).
export function normalizeQuoteHeadingLevels(value) {
  const source = typeof value?.toJSON === 'function' ? value.toJSON() : value;
  if (source === true || (typeof source === 'string' && source.trim().toLowerCase() === 'all')) return [...HEADING_LEVELS];
  const rawItems = Array.isArray(source) ? source : typeof source === 'string' || typeof source === 'number' ? String(source).split(/[\s,]+/) : [];
  const levels = new Set();
  for (const item of rawItems) {
    const text = String(item ?? '').trim().toLowerCase();
    if (text === 'all') return [...HEADING_LEVELS];
    const level = Number(text.replace(/^h/, ''));
    if (HEADING_LEVELS.includes(level)) levels.add(level);
  }
  return HEADING_LEVELS.filter(level => levels.has(level));
}
const LINT_RULE_ID = /^MD\d{3}$/;

export function normalizeLintDisableList(value) {
  const source = typeof value?.toJSON === 'function' ? value.toJSON() : value;
  const rawItems = Array.isArray(source)
    ? source
    : typeof source === 'string'
      ? source.split(/[\s,]+/)
      : [];
  const normalized = [];
  const seen = new Set();
  for (const item of rawItems) {
    const code = typeof item === 'string' || typeof item === 'number' ? String(item).trim().toUpperCase() : '';
    if (!LINT_RULE_ID.test(code) || seen.has(code)) continue;
    seen.add(code);
    normalized.push(code);
  }
  return normalized;
}

export function isMdbbcode(path) { return /\.mdbbcode$/i.test(path || ''); }
export function readDocumentSource(source, legacy = false) {
  const plainDocument = { prefix: '', body: source, target: 'nexus', yaml: null, legacyMetadata: false, explicitTarget: false, hasBBCodeFormat: false };
  const opening = source.match(/^\uFEFF?---[ \t]*\r?\n/);
  if (!opening) return plainDocument;
  const remaining = source.slice(opening[0].length);
  const closing = /^---[ \t]*(?:\r?\n|$)(?:\r?\n)?/m.exec(remaining);
  const hasYamlFields = /^[\w"'][^\r\n]*:[ \t]*(?:\S|$)/m.test(closing ? remaining.slice(0, closing.index) : remaining);
  if (!closing) {
    if (!hasYamlFields) return plainDocument;
    throw new Error('Invalid YAML header: missing closing --- line. Correct it in Source.');
  }
  const yaml = parseDocument(remaining.slice(0, closing.index), { uniqueKeys: true, stringKeys: true });
  if (!isMap(yaml.contents) && !hasYamlFields) return plainDocument;
  if (yaml.errors.length || yaml.warnings.length) throw new Error(`Invalid YAML: ${(yaml.errors[0] || yaml.warnings[0]).message}`);
  if (!isMap(yaml.contents)) throw new Error('Document properties must be a YAML mapping. Correct the header in Source.');
  const legacyMetadata = legacy || yaml.get('format') === 'mdbbcode';
  const hasBBCodeFormat = yaml.has(BBCODE_FORMAT_KEY);
  const explicitTarget = Boolean(hasBBCodeFormat || (legacyMetadata && yaml.has('target')));
  const storedTarget = hasBBCodeFormat ? yaml.get(BBCODE_FORMAT_KEY) : (legacyMetadata ? yaml.get('target') : undefined);
  const target = typeof storedTarget === 'string' && storedTarget.trim() ? storedTarget.trim().toLowerCase() : 'nexus';
  const end = opening[0].length + closing.index + closing[0].length;
  return { prefix: source.slice(0, end), body: source.slice(end), target, yaml, legacyMetadata, explicitTarget, hasBBCodeFormat };
}

export function withDocumentMetadata(source, target) {
  const documentSource = readDocumentSource(source);
  if (documentSource.yaml) {
    documentSource.yaml.set('format', 'mdbbcode');
    documentSource.yaml.set('version', 1);
    documentSource.yaml.set('target', target ?? documentSource.target);
    return `---\n${documentSource.yaml.toString()}---\n\n${documentSource.body}`;
  }
  return `---\nformat: mdbbcode\nversion: 1\ntarget: ${target || 'nexus'}\n---\n\n${source.replace(/^\uFEFF/, '')}`;
}

function withReservedYamlKey(source, key, value, validator) {
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = source.slice(bom.length);
  const documentSource = readDocumentSource(source);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  if (!documentSource.yaml) {
    if (value === null) return source;
    return `${bom}---${newline}${key}: ${value}${newline}---${newline}${text}`;
  }
  const opening = text.match(/^---[ \t]*\r?\n/)[0];
  const remaining = text.slice(opening.length);
  const closing = /^---[ \t]*(?:\r?\n|$)(?:\r?\n)?/m.exec(remaining);
  let yamlText = remaining.slice(0, closing.index);
  const after = remaining.slice(closing.index);
  const yamlNewline = yamlText.includes('\r\n') ? '\r\n' : newline;
  const keyLine = new RegExp(`^${key}[ \\t]*:[^\\r\\n]*(?:\\r?\\n|$)`, 'm');
  if (value === null) yamlText = yamlText.replace(keyLine, '');
  else if (keyLine.test(yamlText)) yamlText = yamlText.replace(keyLine, match => `${key}: ${value}${match.match(/\r?\n$/)?.[0] ?? ''}`);
  else yamlText = `${yamlText}${yamlText && !/\n$/.test(yamlText) ? yamlNewline : ''}${key}: ${value}${yamlNewline}`;
  if (!yamlText.trim()) return `${bom}${after.replace(/^---[ \t]*(?:\r?\n|$)/, '')}`;
  const updated = `${bom}${opening}${yamlText}${after}`;
  if (validator(updated) === value || (value === null && readDocumentSource(updated).yaml?.has(key) === false)) return updated;
  const yaml = documentSource.yaml;
  if (value === null) yaml.delete(key); else yaml.set(key, value);
  return `${bom}${opening}${yaml.toString().replace(/\n/g, yamlNewline)}${after}`;
}

// ==> Section 1B - App-Reserved bbcodeLint And bbcodeFormat Properties <==
// `bbcodeLint: true | false` in ordinary front matter overrides the global BBCode warning scope
// for that file. `bbcodeFormat: nexus | steam` selects the BBCode dialect for that document.
export function readBBCodeLintProperty(source) {
  if (!/bbcodeLint/.test(source.slice(0, 8192))) return null;
  try {
    const value = readDocumentSource(source).yaml?.get('bbcodeLint');
    return typeof value === 'boolean' ? value : null;
  } catch { return null; }
}

export function readBBCodeFormatProperty(source) {
  if (!/bbcodeFormat/.test(source.slice(0, 8192))) return null;
  try {
    const value = readDocumentSource(source).yaml?.get(BBCODE_FORMAT_KEY);
    if (typeof value !== 'string') return null;
    const normalized = value.trim().toLowerCase();
    return normalized === 'nexus' || normalized === 'steam' ? normalized : null;
  } catch { return null; }
}

// Sets (true/false) or removes (null) bbcodeLint, touching only its own line.
export function withBBCodeLintProperty(source, value) {
  return withReservedYamlKey(source, 'bbcodeLint', value, readBBCodeLintProperty);
}

// Sets ('nexus' | 'steam') or removes (null) bbcodeFormat, touching only its own line.
export function withBBCodeFormatProperty(source, value) {
  const next = value === 'nexus' || value === 'steam' ? value : null;
  return withReservedYamlKey(source, BBCODE_FORMAT_KEY, next, readBBCodeFormatProperty);
}

export function readLintDisableProperty(source) {
  if (!source || !/lintDisable/.test(source.slice(0, 8192))) return [];
  try {
    return normalizeLintDisableList(readDocumentSource(source).yaml?.get(LINT_DISABLE_KEY));
  } catch { return []; }
}

// Updates or removes `lintDisable` list in front matter while keeping unrelated YAML fields/comments.
export function withLintDisableProperty(source, codes) {
  const next = normalizeLintDisableList(codes);
  const bom = source.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = source.slice(bom.length);
  const documentSource = readDocumentSource(source);
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  if (!documentSource.yaml) {
    if (!next.length) return source;
    const doc = parseDocument('');
    const listNode = doc.createNode(next);
    listNode.flow = true;
    doc.contents = doc.createNode({});
    doc.set(LINT_DISABLE_KEY, listNode);
    const yamlText = doc.toString({ lineWidth: 0 }).replace(/\r?\n/g, newline);
    return `${bom}---${newline}${yamlText}---${newline}${text}`;
  }
  const opening = text.match(/^---[ \t]*\r?\n/)[0];
  const remaining = text.slice(opening.length);
  const closing = /^---[ \t]*(?:\r?\n|$)(?:\r?\n)?/m.exec(remaining);
  const yamlText = remaining.slice(0, closing.index);
  const after = remaining.slice(closing.index);
  const yamlNewline = yamlText.includes('\r\n') ? '\r\n' : newline;
  const yaml = documentSource.yaml;
  if (!next.length) {
    yaml.delete(LINT_DISABLE_KEY);
    if (!yaml.contents?.items?.length) return `${bom}${after.replace(/^---[ \t]*(?:\r?\n|$)/, '')}`;
  } else {
    const listNode = yaml.createNode(next);
    listNode.flow = true;
    yaml.set(LINT_DISABLE_KEY, listNode);
  }
  return `${bom}${opening}${yaml.toString({ lineWidth: 0 }).replace(/\r?\n/g, yamlNewline)}${after}`;
}

export function hasDocumentContent(source) {
  try { return Boolean(readDocumentSource(source).body.trim()); }
  catch { return Boolean(source); }
}

// ==> Section 2 - On-Demand BBCode Export <==
export function documentToBBCodeWithWarnings(source, path, defaultTarget = 'nexus') {
  const documentSource = readDocumentSource(source, isMdbbcode(path));
  if (documentSource.hasBBCodeFormat && documentSource.yaml) {
    const bbcodeFormat = documentSource.yaml.get(BBCODE_FORMAT_KEY);
    if (typeof bbcodeFormat !== 'string' || !bbcodeFormat.trim()) {
      throw new Error('Invalid BBCode Format. Set bbcodeFormat: nexus or bbcodeFormat: steam in Source.');
    }
  } else if (documentSource.legacyMetadata && documentSource.yaml) {
    const format = documentSource.yaml.get('format');
    const version = documentSource.yaml.get('version');
    const target = documentSource.yaml.get('target');
    if (format !== undefined && format !== 'mdbbcode') throw new Error('Unsupported document format for BBCode export. Expected format: mdbbcode.');
    if (version !== undefined && version !== 1) throw new Error('Unsupported document version for BBCode export. Expected version: 1.');
    if (target !== undefined && (typeof target !== 'string' || !target.trim())) throw new Error('Invalid BBCode target. Set target: nexus or target: steam in Source.');
  }
  const effectiveTarget = documentSource.explicitTarget ? documentSource.target : defaultTarget;
  if (!['nexus', 'steam'].includes(effectiveTarget)) throw new Error(`Unsupported Target: ${effectiveTarget}. Supported targets are nexus and steam.`);
  const quoteHeadingLevels = documentSource.yaml && /nexusQuoteHeadings/.test(documentSource.prefix)
    ? normalizeQuoteHeadingLevels(documentSource.yaml.get(NEXUS_QUOTE_HEADINGS_KEY))
    : [];
  return markdownToBBCodeWithWarnings(documentSource.body, effectiveTarget, { quoteHeadingLevels });
}

export function documentToBBCode(source, path, defaultTarget = 'nexus') {
  return documentToBBCodeWithWarnings(source, path, defaultTarget).bbcode;
}
