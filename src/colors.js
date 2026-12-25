import {
  hexToRgb as coreHexToRgb,
  parseHexColor,
  rgbToHex as coreRgbToHex,
} from '@fuzen/ui/core';

// ==> Section 1 - Color Values & Swatches <==
export const MAX_SAVED_COLORS = 12;

// 12 mid-value named swatches tuned for contrast on both Dark (#171717) and Light (#ffffff) surfaces.
export const COLOR_SWATCHES = Object.freeze([
  { name: 'Red', hex: '#dc4c4c' },
  { name: 'Orange', hex: '#d96926' },
  { name: 'Amber', hex: '#c27e13' },
  { name: 'Yellow', hex: '#a38a0c' },
  { name: 'Lime', hex: '#63991e' },
  { name: 'Green', hex: '#2c9655' },
  { name: 'Teal', hex: '#1a9486' },
  { name: 'Cyan', hex: '#1c8bb3' },
  { name: 'Blue', hex: '#3d7be6' },
  { name: 'Purple', hex: '#8b5ce6' },
  { name: 'Pink', hex: '#d64c93' },
  { name: 'Gray', hex: '#7c828d' },
]);

export const defaultColorPreferences = { lastColor: '#e6a050', colorMode: 'hex', savedColors: [] };
export function normalizeHex(value) {
  const stripped = String(value).trim().replace(/^#/, '').toLowerCase();
  const expanded = /^[\da-f]{3}$/.test(stripped)
    ? [...stripped].map(character => character.repeat(2)).join('')
    : stripped;
  const parsed = parseHexColor(expanded);
  if (parsed) return parsed;
  throw new Error('Enter 3 or 6 hexadecimal digits. The # is optional.');
}
export function normalizeSavedColorName(name) {
  return String(name ?? '').trim().slice(0, 40);
}
export function savedColorLabel(entry) {
  const hex = String(entry?.hex || '').toUpperCase();
  const name = normalizeSavedColorName(entry?.name);
  return name ? `${name} (${hex})` : hex;
}
export function normalizeSavedColors(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const result = [];
  for (const item of value) {
    const rawHex = typeof item === 'string' ? item : item?.hex;
    const hex = parseCssColor(rawHex);
    if (!hex || seen.has(hex)) continue;
    seen.add(hex);
    const name = typeof item === 'object' && item ? normalizeSavedColorName(item.name) : '';
    result.push(name ? { hex, name } : { hex });
    if (result.length >= MAX_SAVED_COLORS) break;
  }
  return result;
}
export function upsertSavedColor(list, rawColor, rawName = '') {
  const colors = normalizeSavedColors(list);
  const hex = parseCssColor(rawColor);
  if (!hex) return { colors, status: 'invalid' };
  const name = normalizeSavedColorName(rawName);
  const entry = name ? { hex, name } : { hex };
  const index = colors.findIndex(item => item.hex === hex);
  if (index >= 0) {
    const next = colors.map((item, idx) => (idx === index ? entry : { ...item }));
    return { colors: next, status: 'updated', entry };
  }
  if (colors.length >= MAX_SAVED_COLORS) {
    return { colors, status: 'full' };
  }
  return { colors: [...colors, entry], status: 'added', entry };
}
export function removeSavedColor(list, rawColor) {
  const hex = parseCssColor(rawColor);
  const colors = normalizeSavedColors(list);
  if (!hex) return colors;
  return colors.filter(item => item.hex !== hex);
}
export function colorPreferences(value) {
  let lastColor = defaultColorPreferences.lastColor;
  try { lastColor = normalizeHex(value?.lastColor); } catch { /* Keep the default if recovery settings are invalid. */ }
  return {
    lastColor,
    colorMode: ['hex', 'rgb', 'hsl'].includes(value?.colorMode) ? value.colorMode : 'hex',
    savedColors: normalizeSavedColors(value?.savedColors),
  };
}
function channel(value, maximum, label, integer = false) {
  if (String(value).trim() === '' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > maximum || (integer && !Number.isInteger(Number(value)))) throw new Error(`${label} must be ${integer ? 'a whole number ' : ''}between 0 and ${maximum}.`);
  return Number(value);
}
export function rgbToHex(values) {
  return coreRgbToHex({
    r: channel(values[0], 255, 'Red', true),
    g: channel(values[1], 255, 'Green', true),
    b: channel(values[2], 255, 'Blue', true),
  });
}
export function parseCssColor(value) {
  const clean = String(value ?? '').trim().replace(/\s*!important\s*$/i, '').trim().toLowerCase();
  if (!clean) return null;
  if (clean.startsWith('#')) {
    try { return normalizeHex(clean); } catch { return null; }
  }
  const match = clean.match(/^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})(?:\s*[,/]\s*([0-9.]+%?))?\s*\)$/);
  if (!match) return null;
  if (match[4] !== undefined) {
    const rawAlpha = match[4].endsWith('%') ? Number(match[4].slice(0, -1)) / 100 : Number(match[4]);
    if (!Number.isFinite(rawAlpha) || rawAlpha <= 0) return null;
  }
  try {
    return rgbToHex([Number(match[1]), Number(match[2]), Number(match[3])]);
  } catch {
    return null;
  }
}
export function hexToRgb(value) {
  const { r, g, b } = coreHexToRgb(normalizeHex(value));
  return [r, g, b];
}
export function hslToHex(values) {
  const hue = channel(values[0], 360, 'Hue') % 360 / 60;
  const saturation = channel(values[1], 100, 'Saturation') / 100;
  const lightness = channel(values[2], 100, 'Lightness') / 100;
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const secondary = chroma * (1 - Math.abs(hue % 2 - 1));
  const offset = lightness - chroma / 2;
  const sectors = [[chroma, secondary, 0], [secondary, chroma, 0], [0, chroma, secondary], [0, secondary, chroma], [secondary, 0, chroma], [chroma, 0, secondary]];
  return rgbToHex(sectors[Math.floor(hue)].map(value => Math.round((value + offset) * 255)));
}
export function hexToHsl(value) {
  const [red, green, blue] = hexToRgb(value).map(channelValue => channelValue / 255);
  const maximum = Math.max(red, green, blue);
  const minimum = Math.min(red, green, blue);
  const difference = maximum - minimum;
  const lightness = (maximum + minimum) / 2;
  const saturation = difference === 0 ? 0 : difference / (1 - Math.abs(2 * lightness - 1));
  const hue = difference === 0 ? 0 : maximum === red ? ((green - blue) / difference + 6) % 6 : maximum === green ? (blue - red) / difference + 2 : (red - green) / difference + 4;
  return [hue * 60, saturation * 100, lightness * 100].map(channelValue => Math.round(channelValue * 100) / 100);
}
