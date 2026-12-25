// ==> Section 1 - Numeric And Version-Aware Table Sorting <==
const naturalOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

const VERSION_SIGNAL_PATTERN = /^(?:v\d+(?:\.\d+)+|\d+(?:\.\d+){2,})(?:[-+][\w.-]+)?$/i;
const BARE_UNSIGNED_VERSION_NUMBER = /^\d+(?:\.\d+)?$/;
const LEADING_PREFIX_PATTERN = /^([+\-\u2212])?[ \u00A0\u202F]?([$€£¥₹₩₽])?[ \u00A0\u202F]?([+\-\u2212])?[ \u00A0\u202F]?/;
const NUMERIC_CORE_CANDIDATE = /^(?:\d{1,3}(?:[ \u00A0\u202F_]\d{3})+(?:[.,]\d+)?|\d[\d.,]*|\.\d+)/;
const CURRENCY_SYMBOL = /^[$€£¥₹₩₽]$/;
const ATTACHED_UNIT_SUFFIX = /^(?:[%‰×$€£¥₹₩₽]|°[CFK]?|[a-zA-ZµμΩ°%$€£¥][a-zA-ZµμΩ°²³/%]{0,5})$/;
const SPACED_UNIT_SUFFIX = /^(?:[%‰×$€£¥₹₩₽]|°[CFK]?|[a-zA-ZµμΩ°%$€£¥][a-zA-ZµμΩ°²³/%]{0,3}|[a-zA-ZµμΩ°]+\/[a-zA-ZµμΩ°²³]+)$/;

const GROUPED_SPACE_PATTERN = /^\d{1,3}(?:[ \u00A0\u202F_]\d{3})+(?:([.,])(\d+))?$/;
const ENGLISH_MIXED_PATTERN = /^\d{1,3}(?:,\d{3})+\.\d+$/;
const EUROPEAN_MIXED_PATTERN = /^\d{1,3}(?:\.\d{3})+,\d+$/;
const SINGLE_COMMA_THOUSANDS_PATTERN = /^[1-9]\d{0,2},\d{3}$/;
const SINGLE_COMMA_PATTERN = /^\d+,\d+$/;
const MULTI_COMMA_THOUSANDS_PATTERN = /^\d{1,3}(?:,\d{3})+$/;
const SINGLE_DOT_PATTERN = /^(?:\d+\.\d+|\.\d+)$/;
const PLAIN_DIGITS_PATTERN = /^\d+$/;

export function isVersionToken(text) {
  return VERSION_SIGNAL_PATTERN.test(String(text || '').trim());
}

export function columnHasVersionTokens(texts) {
  return (texts || []).some(isVersionToken);
}

function parseNumericCore(raw) {
  let normalized = null;
  if (GROUPED_SPACE_PATTERN.test(raw)) {
    normalized = raw.replace(/[ \u00A0\u202F_]/g, '').replace(',', '.');
  } else if (raw.includes(',') && raw.includes('.')) {
    if (ENGLISH_MIXED_PATTERN.test(raw)) normalized = raw.replace(/,/g, '');
    else if (EUROPEAN_MIXED_PATTERN.test(raw)) normalized = raw.replace(/\./g, '').replace(',', '.');
    else return null;
  } else if (raw.includes(',')) {
    if (SINGLE_COMMA_PATTERN.test(raw)) {
      normalized = SINGLE_COMMA_THOUSANDS_PATTERN.test(raw) ? raw.replace(',', '') : raw.replace(',', '.');
    } else if (MULTI_COMMA_THOUSANDS_PATTERN.test(raw)) {
      normalized = raw.replace(/,/g, '');
    } else {
      return null;
    }
  } else if (raw.includes('.')) {
    if (SINGLE_DOT_PATTERN.test(raw)) normalized = raw;
    else return null;
  } else if (PLAIN_DIGITS_PATTERN.test(raw)) {
    normalized = raw;
  } else {
    return null;
  }
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

export function parseNumericCell(rawText, { versionColumn = false } = {}) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return null;
  if (versionColumn && BARE_UNSIGNED_VERSION_NUMBER.test(trimmed)) return null;

  const prefixMatch = trimmed.match(LEADING_PREFIX_PATTERN);
  const sign1 = prefixMatch?.[1] || '';
  const prefixCurrency = prefixMatch?.[2] || '';
  const sign2 = prefixMatch?.[3] || '';
  if (sign1 && sign2) return null;
  if (sign2 && !prefixCurrency) return null;

  const sign = sign1 || sign2;
  const negative = sign === '-' || sign === '\u2212';
  const rest = trimmed.slice(prefixMatch ? prefixMatch[0].length : 0);
  if (!rest) return null;

  const coreMatch = rest.match(NUMERIC_CORE_CANDIDATE);
  if (!coreMatch) return null;

  const core = coreMatch[0];
  const tail = rest.slice(core.length);
  let unit = '';
  if (tail) {
    const suffixMatch = tail.match(/^([ \u00A0\u202F]?)(\S+)$/);
    if (!suffixMatch) return null;
    const spaced = Boolean(suffixMatch[1]);
    const candidateUnit = suffixMatch[2];
    const unitPattern = spaced ? SPACED_UNIT_SUFFIX : ATTACHED_UNIT_SUFFIX;
    if (!unitPattern.test(candidateUnit)) return null;
    if (prefixCurrency && CURRENCY_SYMBOL.test(candidateUnit)) return null;
    unit = candidateUnit;
  }

  const magnitude = parseNumericCore(core);
  if (magnitude === null) return null;
  const signed = negative ? -magnitude : magnitude;
  const value = Object.is(signed, -0) ? 0 : signed;
  return { value, affix: prefixCurrency || unit };
}

export function createColumnComparator(texts, { descending = false } = {}) {
  const versionColumn = columnHasVersionTokens(texts);
  const direction = descending ? -1 : 1;
  const cache = new Map();
  const parsed = text => {
    if (!cache.has(text)) cache.set(text, parseNumericCell(text, { versionColumn }));
    return cache.get(text);
  };

  return (leftText, rightText) => {
    if (!leftText || !rightText) return Number(!leftText) - Number(!rightText);
    const leftNum = parsed(leftText);
    const rightNum = parsed(rightText);
    if (leftNum && rightNum) {
      if (leftNum.value !== rightNum.value) return (leftNum.value < rightNum.value ? -1 : 1) * direction;
      if (leftNum.affix !== rightNum.affix) return naturalOrder.compare(leftNum.affix, rightNum.affix) * direction;
      return 0;
    }
    if (leftNum || rightNum) return (leftNum ? -1 : 1) * direction;
    return naturalOrder.compare(leftText, rightText) * direction;
  };
}
