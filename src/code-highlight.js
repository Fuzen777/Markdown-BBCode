// ==> Section 1 - Lazy-Loaded Curated Code Syntax Highlighter (Node-safe, Zero Dependencies) <==
export const MAX_HIGHLIGHT_BYTES = 50_000;

const LANGUAGE_ALIASES = Object.freeze({
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  javascript: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  typescript: 'typescript',
  py: 'python',
  python: 'python',
  sh: 'bash',
  zsh: 'bash',
  shell: 'bash',
  bash: 'bash',
  ps1: 'powershell',
  psm1: 'powershell',
  pwsh: 'powershell',
  powershell: 'powershell',
  bat: 'batch',
  cmd: 'batch',
  batch: 'batch',
  ini: 'ini',
  cfg: 'ini',
  conf: 'ini',
  properties: 'ini',
  lua: 'lua',
  papyrus: 'papyrus',
  psc: 'papyrus',
  xml: 'xml',
  plist: 'xml',
  xaml: 'xml',
  html: 'html',
  htm: 'html',
  xhtml: 'html',
  svg: 'html',
  css: 'css',
  scss: 'css',
  json: 'json',
  jsonc: 'json',
  yaml: 'yaml',
  yml: 'yaml',
  toml: 'toml',
  md: 'markdown',
  markdown: 'markdown',
  sql: 'sql',
  c: 'c',
  h: 'c',
  cpp: 'cpp',
  'c++': 'cpp',
  cxx: 'cpp',
  cc: 'cpp',
  hpp: 'cpp',
  hxx: 'cpp',
  hh: 'cpp',
  cs: 'csharp',
  csharp: 'csharp',
  'c#': 'csharp',
  rs: 'rust',
  rust: 'rust',
  bbcode: 'bbcode',
  bb: 'bbcode',
  diff: 'diff',
  patch: 'diff',
});

export function normalizeCodeLanguage(lang) {
  const key = String(lang || '').trim().toLowerCase();
  if (!key) return null;
  return LANGUAGE_ALIASES[key] || null;
}

const C_LIKE_KEYWORDS = 'if else for while do switch case default break continue return throw try catch finally new typeof instanceof delete void in of class extends super import export from as default function async await yield const let var this true false null undefined';
const C_TYPES = 'void int long short char float double signed unsigned bool size_t struct union enum wchar_t char8_t uint8_t uint16_t uint32_t uint64_t int32_t int64_t NULL true false';

const CLANG_SPECS = {
  javascript: {
    keywords: C_LIKE_KEYWORDS,
    types: 'Array Object String Number Boolean Map Set Promise Error RegExp Date Math JSON Symbol BigInt console window document',
    template: true,
    decorators: true,
  },
  typescript: {
    keywords: `${C_LIKE_KEYWORDS} interface type implements namespace module declare abstract readonly private protected public override satisfies keyof infer`,
    types: 'string number boolean unknown never any object void Array Record Partial Required Readonly Pick Omit Promise',
    template: true,
    decorators: true,
  },
  python: {
    keywords: 'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case',
    types: 'int float str bool list dict set tuple bytes object Exception ValueError TypeError KeyError len range print isinstance',
    hashComment: true,
    tripleQuote: true,
    decorators: true,
  },
  rust: {
    keywords: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while',
    types: 'bool char str i8 i16 i32 i64 i128 isize u8 u16 u32 u64 u128 usize f32 f64 String Vec Option Result Box Arc Rc Some None Ok Err',
    attributes: true,
  },
  csharp: {
    keywords: 'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile while async await record',
    types: 'String Int32 Boolean List Dictionary Task Exception Console Math Enumerable',
    attributes: true,
    preprocessor: true,
  },
  c: {
    keywords: 'auto break case const continue default do else extern for goto if inline register restrict return sizeof static typedef switch volatile while',
    types: C_TYPES,
    preprocessor: true,
  },
  cpp: {
    keywords: 'alignas alignof and asm auto break case catch class concept const constexpr consteval continue co_await co_return co_yield decltype default delete do else explicit export extern false for friend goto if inline mutable namespace new noexcept nullptr operator private protected public register reinterpret_cast requires return static static_assert switch template this throw true try typedef typeid typename using virtual volatile while',
    types: `${C_TYPES} std string vector map unordered_map unique_ptr shared_ptr optional variant span`,
    preprocessor: true,
  },
  lua: {
    keywords: 'and break do else elseif end false for function goto if in local nil not or repeat return then true until while',
    types: 'string table math io os coroutine debug self pairs ipairs tonumber tostring type print pcall require',
    luaComments: true,
  },
  papyrus: {
    keywords: 'as auto autoReadOnly bool conditional debugOnly else elseif endEvent endFunction endGroup endIf endProperty endState endStruct endWhile event extends false float function global group hidden if import int is native new none parent property return scriptName self state struct true while',
    types: 'Actor ObjectReference Form Quest Spell MagicEffect GlobalVariable Perk MiscObject Weapon Armor Potion Keyword Alias ReferenceAlias Debug Game Utility String Int Float Bool',
    caseInsensitive: true,
    papyrusComments: true,
  },
  sql: {
    keywords: 'add all alter and any as asc backup between by case check column constraint create database default delete desc distinct drop exec exists foreign from full group having in index inner insert into is join key left like limit not null on or order outer primary procedure replace right rownum select set table top truncate union unique update values view where with',
    types: 'int integer bigint smallint varchar char text boolean date datetime timestamp decimal numeric float blob',
    caseInsensitive: true,
    sqlComments: true,
  },
};

function makeWordSet(text, caseInsensitive = false) {
  const words = text.split(/\s+/).filter(Boolean);
  return new Set(caseInsensitive ? words.map(w => w.toLowerCase()) : words);
}

function scanQuoted(code, start, quote, allowMultiline = false) {
  let i = start + 1;
  while (i < code.length) {
    const ch = code[i];
    if (ch === '\\') { i += 2; continue; }
    if (!allowMultiline && (ch === '\n' || ch === '\r')) return i;
    if (ch === quote) return i + 1;
    i++;
  }
  return code.length;
}

function scanCLike(code, spec) {
  const tokens = [];
  const keywords = makeWordSet(spec.keywords || '', spec.caseInsensitive);
  const types = makeWordSet(spec.types || '', spec.caseInsensitive);
  const identRe = /[A-Za-z_][A-Za-z0-9_]*/y;
  const numRe = /(?:0[xXbBoO][0-9A-Fa-f_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)[uUlLfFdD]?/y;
  let i = 0;

  while (i < code.length) {
    const ch = code[i];
    const next = code[i + 1];

    // Comments
    if (spec.hashComment && ch === '#') {
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      tokens.push({ from: i, to, type: 'comment' });
      i = to;
      continue;
    }
    if (spec.luaComments && ch === '-' && next === '-') {
      if (code.startsWith('--[[', i)) {
        const close = code.indexOf(']]', i + 4);
        const to = close < 0 ? code.length : close + 2;
        tokens.push({ from: i, to, type: 'comment' });
        i = to;
        continue;
      }
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      tokens.push({ from: i, to, type: 'comment' });
      i = to;
      continue;
    }
    if (spec.sqlComments && ch === '-' && next === '-') {
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      tokens.push({ from: i, to, type: 'comment' });
      i = to;
      continue;
    }
    if (spec.papyrusComments && ch === ';') {
      if (next === '{') {
        const close = code.indexOf(';}', i + 2);
        const to = close < 0 ? code.length : close + 2;
        tokens.push({ from: i, to, type: 'comment' });
        i = to;
        continue;
      }
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      tokens.push({ from: i, to, type: 'comment' });
      i = to;
      continue;
    }
    if (!spec.hashComment && !spec.luaComments && !spec.papyrusComments && ch === '/' && next === '/') {
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      tokens.push({ from: i, to, type: 'comment' });
      i = to;
      continue;
    }
    if (!spec.hashComment && !spec.luaComments && ch === '/' && next === '*') {
      const close = code.indexOf('*/', i + 2);
      const to = close < 0 ? code.length : close + 2;
      tokens.push({ from: i, to, type: 'comment' });
      i = to;
      continue;
    }

    // Preprocessor / attributes / decorators
    if (spec.preprocessor && ch === '#' && (i === 0 || /\n[ \t]*$/.test(code.slice(Math.max(0, i - 24), i)))) {
      const end = code.indexOf('\n', i);
      const to = end < 0 ? code.length : end;
      tokens.push({ from: i, to, type: 'meta' });
      i = to;
      continue;
    }
    if (spec.attributes && ch === '#' && next === '[') {
      const close = code.indexOf(']', i + 2);
      const to = close < 0 ? code.length : close + 1;
      tokens.push({ from: i, to, type: 'meta' });
      i = to;
      continue;
    }
    if (spec.decorators && ch === '@') {
      identRe.lastIndex = i + 1;
      const m = identRe.exec(code);
      if (m) {
        tokens.push({ from: i, to: identRe.lastIndex, type: 'meta' });
        i = identRe.lastIndex;
        continue;
      }
    }

    // Python triple-quoted strings
    if (spec.tripleQuote && (code.startsWith('"""', i) || code.startsWith("'''", i))) {
      const delim = code.slice(i, i + 3);
      const close = code.indexOf(delim, i + 3);
      const to = close < 0 ? code.length : close + 3;
      tokens.push({ from: i, to, type: 'string' });
      i = to;
      continue;
    }

    // Strings
    if (ch === '"' || ch === "'" || (spec.template && ch === '`')) {
      const to = scanQuoted(code, i, ch, spec.template && ch === '`');
      tokens.push({ from: i, to, type: 'string' });
      i = to;
      continue;
    }

    // Numbers
    if (ch >= '0' && ch <= '9') {
      numRe.lastIndex = i;
      const m = numRe.exec(code);
      if (m) {
        tokens.push({ from: i, to: numRe.lastIndex, type: 'number' });
        i = numRe.lastIndex;
        continue;
      }
    }

    // Identifiers
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_') {
      identRe.lastIndex = i;
      const m = identRe.exec(code);
      if (m) {
        const word = m[0];
        const lookup = spec.caseInsensitive ? word.toLowerCase() : word;
        const end = identRe.lastIndex;
        if (keywords.has(lookup)) {
          tokens.push({ from: i, to: end, type: 'keyword' });
        } else if (types.has(lookup) || (word[0] >= 'A' && word[0] <= 'Z' && /[a-z]/.test(word))) {
          tokens.push({ from: i, to: end, type: 'type' });
        } else {
          let afterWs = end;
          while (afterWs < code.length && (code[afterWs] === ' ' || code[afterWs] === '\t')) afterWs++;
          if (code[afterWs] === '(') tokens.push({ from: i, to: end, type: 'function' });
        }
        i = end;
        continue;
      }
    }

    i++;
  }
  return tokens;
}

function scanBBCode(code) {
  const tokens = [];
  const tagRe = /\[(\/)?([A-Za-z*][A-Za-z0-9_-]*)(?:=([^\]]*))?\]/g;
  for (const match of code.matchAll(tagRe)) {
    const fullStart = match.index;
    const isClose = Boolean(match[1]);
    const name = match[2];
    const nameStart = fullStart + 1 + (isClose ? 1 : 0);
    const nameEnd = nameStart + name.length;
    tokens.push({ from: nameStart, to: nameEnd, type: name === '*' ? 'keyword' : 'tag' });
    if (match[3] !== undefined && match[3].length > 0) {
      const valStart = nameEnd + 1;
      const valEnd = fullStart + match[0].length - 1;
      if (valEnd > valStart) tokens.push({ from: valStart, to: valEnd, type: 'attr' });
    }
  }
  return tokens;
}

function scanJson(code) {
  const tokens = [];
  const pattern = /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g;
  for (const m of code.matchAll(pattern)) {
    const from = m.index;
    if (m[1]) tokens.push({ from, to: from + m[1].length, type: 'comment' });
    else if (m[2]) tokens.push({ from, to: from + m[2].length, type: m[3] ? 'property' : 'string' });
    else if (m[4]) tokens.push({ from, to: from + m[4].length, type: 'keyword' });
    else if (m[5]) tokens.push({ from, to: from + m[5].length, type: 'number' });
  }
  return tokens;
}

function scanLineConfig(code, mode) {
  const tokens = [];
  let offset = 0;
  for (const line of code.split('\n')) {
    const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
    const trimmed = clean.trimStart();
    const lead = clean.length - trimmed.length;
    if (mode === 'yaml' && trimmed === '---') {
      tokens.push({ from: offset + lead, to: offset + lead + 3, type: 'meta' });
    } else if ((mode === 'ini' && (trimmed.startsWith(';') || trimmed.startsWith('#'))) || ((mode === 'yaml' || mode === 'toml') && trimmed.startsWith('#'))) {
      tokens.push({ from: offset + lead, to: offset + clean.length, type: 'comment' });
    } else if ((mode === 'ini' || mode === 'toml') && /^\[{1,2}[^\]]+\]{1,2}/.test(trimmed)) {
      const bracketMatch = trimmed.match(/^\[{1,2}[^\]]+\]{1,2}/);
      tokens.push({ from: offset + lead, to: offset + lead + bracketMatch[0].length, type: 'tag' });
    } else {
      const kv = mode === 'yaml'
        ? clean.match(/^([ \t]*(?:-[ \t]+)?)([^:\s#][^:#]*?)(:[ \t]*)(.*)$/)
        : clean.match(/^([ \t]*)([^=\s;#][^=#]*?)([ \t]*=[ \t]*)(.*)$/);
      if (kv) {
        const keyStart = offset + kv[1].length;
        tokens.push({ from: keyStart, to: keyStart + kv[2].trimEnd().length, type: 'property' });
        const valStart = keyStart + kv[2].length + kv[3].length;
        const val = kv[4];
        const commentIdx = val.search(/[ \t]+(?:#|;)/);
        const valuePart = commentIdx >= 0 ? val.slice(0, commentIdx) : val;
        if (valuePart.trim()) {
          const valTrim = valuePart.trim();
          const type = /^["']/.test(valTrim) ? 'string'
            : /^(?:true|false|null|~|yes|no)$/i.test(valTrim) ? 'keyword'
            : /^-?\d+(?:\.\d+)?$/.test(valTrim) ? 'number'
            : 'string';
          tokens.push({ from: valStart, to: valStart + valuePart.trimEnd().length, type });
        }
        if (commentIdx >= 0) {
          const cStart = valStart + commentIdx + val.slice(commentIdx).search(/[#;]/);
          tokens.push({ from: cStart, to: offset + clean.length, type: 'comment' });
        }
      }
    }
    offset += line.length + 1;
  }
  return tokens;
}

function scanMarkup(code) {
  const tokens = [];
  const pattern = /(<!--[\s\S]*?-->)|(<!DOCTYPE[^>]*>)|(<\/?)([A-Za-z][A-Za-z0-9:_-]*)|(\s+)([A-Za-z_:][A-Za-z0-9:._-]*)(?=\s*=)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')/g;
  for (const m of code.matchAll(pattern)) {
    const idx = m.index;
    if (m[1]) tokens.push({ from: idx, to: idx + m[1].length, type: 'comment' });
    else if (m[2]) tokens.push({ from: idx, to: idx + m[2].length, type: 'meta' });
    else if (m[3] && m[4]) {
      tokens.push({ from: idx + m[3].length, to: idx + m[3].length + m[4].length, type: 'tag' });
    } else if (m[6]) {
      const attrStart = idx + m[5].length;
      tokens.push({ from: attrStart, to: attrStart + m[6].length, type: 'attr' });
    } else if (m[7]) {
      tokens.push({ from: idx, to: idx + m[7].length, type: 'string' });
    }
  }
  return tokens;
}

function scanCss(code) {
  const tokens = [];
  const pattern = /(\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*')|(@[A-Za-z-]+|!important)|([A-Za-z-]+)(?=\s*:)|(#[0-9A-Fa-f]{3,8}\b|-?\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|s|ms|deg)?\b)/g;
  for (const m of code.matchAll(pattern)) {
    const idx = m.index;
    if (m[1]) tokens.push({ from: idx, to: idx + m[1].length, type: 'comment' });
    else if (m[2]) tokens.push({ from: idx, to: idx + m[2].length, type: 'string' });
    else if (m[3]) tokens.push({ from: idx, to: idx + m[3].length, type: 'keyword' });
    else if (m[4]) tokens.push({ from: idx, to: idx + m[4].length, type: 'property' });
    else if (m[5]) tokens.push({ from: idx, to: idx + m[5].length, type: 'number' });
  }
  return tokens;
}

function scanShell(code, mode) {
  const tokens = [];
  let offset = 0;
  for (const line of code.split('\n')) {
    const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (mode === 'batch') {
      const comment = clean.match(/^([ \t]*)(?:rem\b|::)(.*)$/i);
      if (comment) {
        tokens.push({ from: offset + comment[1].length, to: offset + clean.length, type: 'comment' });
        offset += line.length + 1;
        continue;
      }
      const pattern = /("(?:[^"]*)"|'(?:[^']*)')|(%[^%\s]+%)|(^:[A-Za-z0-9_-]+)|(\b(?:echo|set|setlocal|endlocal|if|else|for|in|do|goto|call|exit|rem|not|exist|defined|errorlevel)\b)/gi;
      for (const m of clean.matchAll(pattern)) {
        const idx = offset + m.index;
        const type = m[1] ? 'string' : m[2] ? 'variable' : m[3] ? 'meta' : 'keyword';
        tokens.push({ from: idx, to: idx + m[0].length, type });
      }
    } else {
      const pattern = /(#[^\n]*)|("(?:\\.|[^"\\])*"|'(?:[^']*)')|(\$true\b|\$false\b|\$null\b|\b(?:if|then|elif|else|fi|for|while|until|do|done|case|esac|in|function|return|local|export|unset|param|begin|process|end|foreach|switch|try|catch|finally|throw|true|false|null)\b)|(\$[A-Za-z_][A-Za-z0-9_:]*|\$\{[^}]+\})/gi;
      for (const m of clean.matchAll(pattern)) {
        const idx = offset + m.index;
        const type = m[1] ? 'comment' : m[2] ? 'string' : m[3] ? 'keyword' : 'variable';
        tokens.push({ from: idx, to: idx + m[0].length, type });
      }
    }
    offset += line.length + 1;
  }
  return tokens;
}

function scanDiff(code) {
  const tokens = [];
  let offset = 0;
  for (const line of code.split('\n')) {
    const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (clean.length) {
      if (clean.startsWith('@@')) tokens.push({ from: offset, to: offset + clean.length, type: 'diff-hunk' });
      else if (/^(?:diff |index |--- |\+\+\+ )/.test(clean)) tokens.push({ from: offset, to: offset + clean.length, type: 'meta' });
      else if (clean.startsWith('+')) tokens.push({ from: offset, to: offset + clean.length, type: 'diff-add' });
      else if (clean.startsWith('-')) tokens.push({ from: offset, to: offset + clean.length, type: 'diff-del' });
    }
    offset += line.length + 1;
  }
  return tokens;
}

function scanMarkdown(code) {
  const tokens = [];
  let offset = 0;
  for (const line of code.split('\n')) {
    const clean = line.endsWith('\r') ? line.slice(0, -1) : line;
    if (/^ {0,3}#{1,6}[ \t]/.test(clean)) {
      tokens.push({ from: offset, to: offset + clean.length, type: 'keyword' });
    } else if (/^ {0,3}(?:`{3,}|~{3,})/.test(clean)) {
      tokens.push({ from: offset, to: offset + clean.length, type: 'meta' });
    } else {
      const pattern = /(`[^`]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\[[^\]]+\]\([^)]+\))/g;
      for (const m of clean.matchAll(pattern)) {
        const idx = offset + m.index;
        const type = m[1] ? 'string' : m[2] ? 'keyword' : 'tag';
        tokens.push({ from: idx, to: idx + m[0].length, type });
      }
    }
    offset += line.length + 1;
  }
  return tokens;
}

function normalizeTokenList(rawTokens, maxLength) {
  const sorted = (rawTokens || [])
    .filter(tok => tok && Number.isInteger(tok.from) && Number.isInteger(tok.to) && tok.from >= 0 && tok.to <= maxLength && tok.to > tok.from && tok.type)
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const nonOverlapping = [];
  let cursor = 0;
  for (const tok of sorted) {
    if (tok.from < cursor) continue;
    nonOverlapping.push(tok);
    cursor = tok.to;
  }
  return nonOverlapping;
}

/**
 * Tokenizes labeled code blocks into flat, non-overlapping spans up to 50 KB.
 * Returns `[]` for empty, unlabeled, unsupported, or oversized blocks.
 */
export function tokenizeCode(code, lang) {
  const source = String(code ?? '');
  if (!source || source.length > MAX_HIGHLIGHT_BYTES) return [];
  const normalized = normalizeCodeLanguage(lang);
  if (!normalized) return [];

  let raw = [];
  if (normalized in CLANG_SPECS) raw = scanCLike(source, CLANG_SPECS[normalized]);
  else if (normalized === 'bbcode') raw = scanBBCode(source);
  else if (normalized === 'json') raw = scanJson(source);
  else if (normalized === 'ini' || normalized === 'yaml' || normalized === 'toml') raw = scanLineConfig(source, normalized);
  else if (normalized === 'xml' || normalized === 'html') raw = scanMarkup(source);
  else if (normalized === 'css') raw = scanCss(source);
  else if (normalized === 'bash' || normalized === 'powershell' || normalized === 'batch') raw = scanShell(source, normalized);
  else if (normalized === 'diff') raw = scanDiff(source);
  else if (normalized === 'markdown') raw = scanMarkdown(source);

  return normalizeTokenList(raw, source.length);
}

/**
 * Applies token spans into a DOM `<code>` element without mutating its plain `textContent`.
 */
export function highlightCodeElement(codeElement, lang) {
  if (!codeElement) return false;
  const source = codeElement.textContent || '';
  const tokens = tokenizeCode(source, lang);
  if (!tokens.length) return false;
  const doc = codeElement.ownerDocument || document;
  const fragment = doc.createDocumentFragment();
  let cursor = 0;
  for (const tok of tokens) {
    if (tok.from > cursor) fragment.append(doc.createTextNode(source.slice(cursor, tok.from)));
    const span = doc.createElement('span');
    span.className = `tok-${tok.type}`;
    span.textContent = source.slice(tok.from, tok.to);
    fragment.append(span);
    cursor = tok.to;
  }
  if (cursor < source.length) fragment.append(doc.createTextNode(source.slice(cursor)));
  codeElement.replaceChildren(fragment);
  codeElement.dataset.highlighted = normalizeCodeLanguage(lang) || '';
  return true;
}
