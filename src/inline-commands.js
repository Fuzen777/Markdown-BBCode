// ==> Section 1 - Selection Inline Command Catalog <==
import { COLOR_SWATCHES, normalizeSavedColorName, parseCssColor } from './colors.js';
import { NEXUS_FONTS } from './fonts.js';
import { isFormatFeatureVisible } from './format-capabilities.js';

/**
 * Builds grouped inline formatting commands for the Ctrl+/ text-selection menu
 * in Visual and Hybrid modes, respecting active BBCode format filters.
 */
export function buildInlineCommands({ format = null, savedColors = [] } = {}) {
  const formattingItems = [
    { label: 'Bold', command: 'bold', icon: 'bold', aliases: ['strong', 'b'] },
    { label: 'Italic', command: 'italic', icon: 'italic', aliases: ['emphasis', 'em', 'i'] },
    ...(isFormatFeatureVisible(format, 'underline')
      ? [{ label: 'Underline', command: 'underline', icon: 'underline', aliases: ['u'] }]
      : []),
    { label: 'Strikethrough', command: 'strike', icon: 'strike', aliases: ['strike', 'del', 's'] },
    ...(isFormatFeatureVisible(format, 'highlight')
      ? [{ label: 'Highlight', command: 'highlight', icon: 'highlight', aliases: ['mark', 'marker'] }]
      : []),
    ...(isFormatFeatureVisible(format, 'inlineCode')
      ? [{ label: 'Inline Code', command: 'inlineCode', icon: 'inlineCode', aliases: ['code', 'monospace', 'backtick'] }]
      : []),
    ...(isFormatFeatureVisible(format, 'spoiler')
      ? [{ label: 'Spoiler', command: 'spoiler', icon: 'spoiler', aliases: ['hidden', 'mask'] }]
      : []),
    { label: 'Link', command: 'link', icon: 'link', aliases: ['url', 'href'] },
    ...(isFormatFeatureVisible(format, 'footnote')
      ? [{ label: 'Footnote', command: 'footnote', icon: 'footnote', aliases: ['note', 'reference', 'citation'] }]
      : []),
    { label: 'Clear Formatting', command: 'clear', icon: 'clear', aliases: ['remove', 'reset', 'plain', 'unformat'] },
  ];

  const groups = [{ section: 'Formatting', items: formattingItems }];

  if (isFormatFeatureVisible(format, 'color')) {
    const colorItems = COLOR_SWATCHES.map(swatch => ({
      label: swatch.name,
      command: 'setColor',
      value: swatch.hex,
      swatch: swatch.hex,
      aliases: ['color', swatch.hex, swatch.hex.slice(1)],
    }));

    if (Array.isArray(savedColors)) {
      for (const entry of savedColors) {
        const hex = parseCssColor(entry?.hex);
        if (!hex) continue;
        const name = normalizeSavedColorName(entry?.name);
        colorItems.push({
          label: name || hex.toUpperCase(),
          command: 'setColor',
          value: hex,
          swatch: hex,
          aliases: ['color', 'saved', hex, hex.slice(1), name].filter(Boolean),
        });
      }
    }

    colorItems.push(
      { label: 'Choose Color…', command: 'chooseColor', icon: 'color', aliases: ['color', 'custom', 'picker'] },
      { label: 'Clear Color', command: 'clearColor', icon: 'clear', aliases: ['color', 'remove', 'reset', 'default'] },
    );
    groups.push({ section: 'Colors', items: colorItems });
  }

  if (isFormatFeatureVisible(format, 'font')) {
    groups.push({
      section: 'Fonts',
      items: [
        ...NEXUS_FONTS.map(font => ({
          label: font,
          command: 'font',
          value: font,
          fontFamily: font,
          aliases: ['font', 'typeface'],
        })),
        { label: 'Default Font', command: 'clearFont', icon: 'clear', aliases: ['font', 'clear', 'reset', 'remove'] },
      ],
    });
  }

  return groups;
}
