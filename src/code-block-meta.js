// ==> Section 1 - Pure Code Block Metadata & Prefs Helpers (Node-safe) <==

export const CODE_LANGUAGES = Object.freeze([
  ['', 'Plain Text'],
  ['ini', 'INI'],
  ['lua', 'Lua'],
  ['papyrus', 'Papyrus'],
  ['xml', 'XML'],
  ['json', 'JSON'],
  ['yaml', 'YAML'],
  ['toml', 'TOML'],
  ['javascript', 'JavaScript'],
  ['typescript', 'TypeScript'],
  ['python', 'Python'],
  ['bash', 'Bash'],
  ['mermaid', 'Mermaid'],
  ['powershell', 'PowerShell'],
  ['css', 'CSS'],
  ['html', 'HTML'],
  ['markdown', 'Markdown'],
  ['sql', 'SQL'],
  ['c', 'C'],
  ['cpp', 'C++'],
  ['csharp', 'C#'],
  ['rust', 'Rust'],
  ['bbcode', 'BBCode'],
  ['diff', 'Diff'],
  ['batch', 'Batch'],
]);

export const DEFAULT_CODE_BLOCK_MAX_LINES = 40;
export const CODE_BLOCK_MAX_LINES_RANGE = Object.freeze({ min: 0, max: 500 });

export function normalizeCodeBlockWrap(value) {
  return value !== false;
}

export function normalizeCodeBlockMaxLines(value) {
  if (value === undefined || value === null || value === '') return DEFAULT_CODE_BLOCK_MAX_LINES;
  const parsed = Number.parseInt(String(value), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_CODE_BLOCK_MAX_LINES;
  return Math.max(CODE_BLOCK_MAX_LINES_RANGE.min, Math.min(CODE_BLOCK_MAX_LINES_RANGE.max, parsed));
}

function unescapeQuoted(value, quote) {
  if (!quote) return value;
  return value.replace(new RegExp(`\\\\(${quote}|\\\\)`, 'g'), '$1');
}

function escapeTitleAttr(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

/**
 * Parses a Markdown fenced code block info string such as `ts title="foo.ts" linenums`.
 * Keeps `language` clean for syntax highlighting while preserving `title` and unknown trailing `meta`.
 */
export function parseCodeFenceInfo(rawInfo) {
  const input = String(rawInfo ?? '').trim();
  if (!input) return { language: null, title: null, meta: null };

  let cursor = 0;
  let language = null;
  let title = null;
  const metaTokens = [];

  const titleMatchAt = (str, pos) => {
    const slice = str.slice(pos);
    const dq = slice.match(/^title="((?:\\.|[^"\\])*)"/i);
    if (dq) return { length: dq[0].length, value: unescapeQuoted(dq[1], '"') };
    const sq = slice.match(/^title='((?:\\.|[^'\\])*)'/i);
    if (sq) return { length: sq[0].length, value: unescapeQuoted(sq[1], '\'') };
    const bare = slice.match(/^title=([^\s]+)/i);
    if (bare) return { length: bare[0].length, value: bare[1] };
    return null;
  };

  while (cursor < input.length) {
    while (cursor < input.length && /\s/.test(input[cursor])) cursor++;
    if (cursor >= input.length) break;

    const titleHit = titleMatchAt(input, cursor);
    if (titleHit) {
      if (title === null) title = titleHit.value.trim() || null;
      cursor += titleHit.length;
      continue;
    }

    const tokenStart = cursor;
    let inQuote = '';
    while (cursor < input.length) {
      const ch = input[cursor];
      if (inQuote) {
        if (ch === '\\' && cursor + 1 < input.length) { cursor += 2; continue; }
        if (ch === inQuote) inQuote = '';
      } else if (ch === '"' || ch === '\'') {
        inQuote = ch;
      } else if (/\s/.test(ch)) {
        break;
      }
      cursor++;
    }
    const token = input.slice(tokenStart, cursor);
    if (!language && !metaTokens.length && tokenStart === 0 && !token.includes('=')) {
      language = token || null;
    } else if (token) {
      metaTokens.push(token);
    }
  }

  return {
    language,
    title,
    meta: metaTokens.length ? metaTokens.join(' ') : null,
  };
}

/**
 * Serializes `{ language, title, meta }` back into a Markdown fence info string.
 */
export function serializeCodeFenceInfo({ language = null, title = null, meta = null } = {}) {
  const parts = [];
  const cleanLang = String(language ?? '').trim();
  const cleanTitle = String(title ?? '').trim();
  const cleanMeta = String(meta ?? '').trim();
  if (cleanLang) parts.push(cleanLang);
  if (cleanTitle) parts.push(`title="${escapeTitleAttr(cleanTitle)}"`);
  if (cleanMeta) parts.push(cleanMeta);
  return parts.join(' ');
}

export function languageDisplayLabel(lang) {
  const clean = String(lang ?? '').trim();
  if (!clean) return 'Plain Text';
  const match = CODE_LANGUAGES.find(([value]) => value.toLowerCase() === clean.toLowerCase());
  return match ? match[1] : clean;
}

export function filterCodeLanguages(query, currentLang = '') {
  const needle = String(query ?? '').trim().toLowerCase();
  const current = String(currentLang ?? '').trim();
  const entries = [...CODE_LANGUAGES];
  if (current && !entries.some(([value]) => value.toLowerCase() === current.toLowerCase())) {
    entries.push([current, current]);
  }
  if (!needle) return entries;
  return entries.filter(([value, label]) => (
    value.toLowerCase().includes(needle) || label.toLowerCase().includes(needle)
  ));
}

/**
 * Rewrites only the opening fence info string of a raw Markdown fenced code block.
 */
export function updateRawCodeFenceInfo(rawBlock, patch) {
  const source = String(rawBlock ?? '');
  const lineEnd = source.indexOf('\n');
  const firstLine = lineEnd < 0 ? source : source.slice(0, lineEnd);
  const rest = lineEnd < 0 ? '' : source.slice(lineEnd);
  const cr = firstLine.endsWith('\r') ? '\r' : '';
  const cleanFirst = cr ? firstLine.slice(0, -1) : firstLine;
  const match = cleanFirst.match(/^([ \t]{0,3}(?:`{3,}|~{3,}))([\s\S]*)$/);
  if (!match) return null;
  const current = parseCodeFenceInfo(match[2]);
  const nextInfo = serializeCodeFenceInfo({
    language: patch && 'language' in patch ? patch.language : current.language,
    title: patch && 'title' in patch ? patch.title : current.title,
    meta: patch && 'meta' in patch ? patch.meta : current.meta,
  });
  return `${match[1]}${nextInfo}${cr}${rest}`;
}
