// ==> Section 1 - Nexus Fonts <==
// The fonts Nexus Mods offers in its [font=…] tag. Markdown stores them as
// <span style="font-family: Georgia">…</span>; any other font stays literal HTML text.
// Node-safe: no DOM or Vite imports.
export const NEXUS_FONTS = Object.freeze([
  'Arial', 'Arial Black', 'Comic Sans MS', 'Courier New', 'Georgia', 'Impact',
  'Sans-serif', 'Serif', 'Times New Roman', 'Trebuchet MS', 'Verdana',
]);

const fontsByKey = new Map(NEXUS_FONTS.map(font => [font.toLowerCase(), font]));

// Returns the canonical spelling of an allowed font, or null. Accepts surrounding quotes and any casing.
export function normalizeFontName(raw) {
  const clean = String(raw ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim().replace(/\s+/g, ' ').toLowerCase();
  return fontsByKey.get(clean) || null;
}

// The opening tag of a font span; group 2 is the raw font name, still to be checked with normalizeFontName.
export const FONT_SPAN_OPENING = /^<span\s+style=(['"])\s*font-family:\s*([^'";<>]+?)\s*;?\s*\1\s*>/i;

export function fontSpanOpening(font) {
  return `<span style="font-family: ${font}">`;
}
