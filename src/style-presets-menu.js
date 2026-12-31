// ==> Section 1 - Style Preset Storage <==
// Lazy chunk: imported the first time a Style Presets menu or the Settings page opens.
// style-presets.json is read once per run and cached here.
import { openPopupMenu } from './popup-menu.js';
import { showToast } from './toasts.js';
import { isMdbbcode, readDocumentSource } from './document-format.js';
import { isFormatFeatureVisible, readExplicitBBCodeFormat } from './format-capabilities.js';
import {
  applyStylePreset, blockTypeLabel, createPreset, flavorLabel, normalizeStylePresets, presetBlock, presetBlockAt, presetBlocksIn,
  presetBlockType, presetsFor, sameStyle, styleIsEmpty, styleSummary,
} from './style-presets.js';

let cached = null;

export async function loadStylePresets(backend) {
  cached ??= normalizeStylePresets(await backend.loadStylePresets());
  return cached;
}

export async function saveStylePresets(backend, next) {
  const normalized = normalizeStylePresets(next);
  await backend.saveStylePresets(normalized);
  cached = normalized;
  return normalized;
}

// ==> Section 2 - Finding The Target Block <==
// The open document split into front matter and body, and the BBCode flavor the file is written
// for ('nexus', 'steam', or null for a file without a BBCode format).
function documentContext(host) {
  const text = host.editor.val();
  const path = host.path();
  const parsed = readDocumentSource(text, isMdbbcode(path));
  const flavor = readExplicitBBCodeFormat(text, path);
  return { text, body: parsed.body, prefixLength: text.length - parsed.body.length, flavor };
}

const visualBlockType = (node, parent) => presetBlockType(node.type.name, node.attrs, parent?.type.name, node.childCount > 0);

// In Visual, each styleable block as its type and ordinal among blocks of that type, counted
// like listPresetBlocks. `ranges` are selected blocks ({ from, to } positions); `position` is one
// block handle's unit; neither means the block holding the selection.
function visualTargets(editor, { position = null, ranges = null }) {
  const doc = editor.state.doc;
  if (!ranges && position === null) {
    const { $from } = editor.state.selection;
    for (let depth = $from.depth; depth > 0; depth--) {
      if (visualBlockType($from.node(depth), $from.node(depth - 1))) { ranges = [{ from: $from.before(depth), to: $from.after(depth) }]; break; }
    }
    if (!ranges) return [];
  }
  const single = !ranges;
  if (single) {
    const node = doc.nodeAt(position);
    if (!node) return [];
    ranges = [{ from: position, to: position + node.nodeSize }];
  }
  const counters = {};
  const targets = [];
  doc.descendants((node, pos, parent) => {
    const blockType = visualBlockType(node, parent);
    if (!blockType) return;
    counters[blockType] = (counters[blockType] ?? -1) + 1;
    if (ranges.some(range => pos >= range.from && pos < range.to)) targets.push({ blockType, ordinal: counters[blockType] });
  });
  return single ? targets.slice(0, 1) : targets;
}

function resolveTargets(host, context, locator) {
  if (!locator) return [];
  if (locator.kind === 'visual') {
    if (!host.editor.editor) return [];
    return visualTargets(host.editor.editor, locator).map(target => presetBlock(context.body, target.blockType, target.ordinal)).filter(Boolean);
  }
  if (locator.kind === 'ranges') return presetBlocksIn(context.body, locator.ranges);
  const bodyOffset = locator.kind === 'textOffset' ? locator.offset - context.prefixLength : locator.bodyOffset;
  const target = bodyOffset >= 0 ? presetBlockAt(context.body, bodyOffset) : null;
  return target ? [target] : [];
}

// ==> Section 3 - Menu And Actions <==
/**
 * host: { backend, editor, path(), choose(title, message, choices, inputValue), dialogInput(),
 *   applyText(next, expected), openSettings(), runAction(fn) }
 * request: { position?, ranges?, bodyOffset?, bodyRanges?, x?, y?, above? } from a block menu or
 * the block selection bar, or {} for the caret.
 */
export async function openStylePresetsMenu(host, request = {}) {
  const context = documentContext(host);
  const targets = resolveTargets(host, context, host.editor.stylePresetLocator(request));
  if (!targets.length) {
    showToast({ title: 'No Block to Style', body: 'Style presets apply to headings and paragraphs.', tone: 'warning' });
    return;
  }
  const store = await loadStylePresets(host.backend);
  const filter = host.formatFilter;
  const markdown = filter === 'classic' || filter === 'extended';
  const visibleStyle = style => !markdown || ['color', 'font', 'underline', 'centered'].every(key =>
    !style[key] || isFormatFeatureVisible(filter, key === 'centered' ? 'center' : key));
  const types = [...new Set(targets.map(target => target.blockType))];
  const items = [];
  for (const blockType of types) {
    const label = blockTypeLabel(blockType);
    const ordinals = targets.filter(target => target.blockType === blockType).map(target => target.ordinal);
    const scope = targets.length > 1 ? (ordinals.length > 1 ? ` to ${ordinals.length} Selected ${label}` : ` to Selected ${label}`) : '';
    for (const preset of presetsFor(store.presets, blockType, context.flavor)) {
      if (!visibleStyle(preset.style)) continue;
      items.push({ icon: 'format_color_text', label: `Apply ${preset.name}${scope}`, fontFamily: preset.style.font || undefined, action: () => host.runAction(() => applyPreset(host, preset, ordinals, false)) });
      items.push({ icon: 'format_color_text', label: `Apply ${preset.name} to All ${label}`, action: () => host.runAction(() => applyPreset(host, preset, ordinals, true)) });
    }
  }
  if (items.length) items.push('divider');
  // Saving and updating read the first selected block that has a style.
  const source = targets.find(target => target.style && !styleIsEmpty(target.style));
  if (source && visibleStyle(source.style)) {
    items.push({ icon: 'save', label: 'Save Style as Preset…', action: () => host.runAction(() => saveAsPreset(host, source, context.flavor)) });
    for (const preset of presetsFor(store.presets, source.blockType, context.flavor)) {
      if (visibleStyle(preset.style) && !sameStyle(preset.style, source.style)) items.push({ icon: 'refresh', label: `Update ${preset.name} From Block`, action: () => host.runAction(() => updatePreset(host, preset, source.style)) });
    }
  }
  items.push({ icon: 'settings', label: 'Manage Style Presets…', action: () => host.runAction(() => host.openSettings()) });
  openPopupMenu(request.x ?? window.innerWidth / 2 - 120, request.y ?? window.innerHeight / 3, items, { className: 'style-presets-menu', above: Boolean(request.above) });
}

async function applyPreset(host, preset, ordinals, all) {
  const context = documentContext(host);
  const result = applyStylePreset(context.body, preset, all ? { all: true } : { ordinals });
  const label = blockTypeLabel(preset.blockType);
  if (!result.changed) {
    showToast({ title: 'Already Styled', body: all || ordinals.length > 1 ? `These ${label} blocks already use ${preset.name}.` : `This ${label} already uses ${preset.name}.` });
    return;
  }
  await host.applyText(context.text.slice(0, context.prefixLength) + result.body, context.text);
  if (result.changed > 1) showToast({ title: `${preset.name} Applied`, body: `${result.changed} ${label} blocks restyled. Ctrl+Z undoes it.`, tone: 'success' });
}

async function saveAsPreset(host, target, flavor) {
  const label = blockTypeLabel(target.blockType);
  const flavors = [['nexus', 'Save for Nexus'], ['steam', 'Save for Steam'], ['any', 'Save for Any']];
  const ordered = flavor ? [flavors.find(([value]) => value === flavor), ...flavors.filter(([value]) => value !== flavor)] : [flavors[2], flavors[0], flavors[1]];
  const suggested = `${target.style.font ? `${target.style.font} ` : ''}${label}`;
  const choice = await host.choose('Save Style as Preset', `${label}: ${styleSummary(target.style)}. Name it, then choose which files it is offered in.`, [...ordered, ['cancel', 'Cancel']], suggested);
  if (choice === 'cancel') return;
  const preset = createPreset({ name: host.dialogInput() || suggested, blockType: target.blockType, flavor: choice, style: target.style });
  const store = await loadStylePresets(host.backend);
  await saveStylePresets(host.backend, { ...store, presets: [...store.presets, preset] });
  showToast({ title: 'Preset Saved', body: `${preset.name} (${label}, ${flavorLabel(preset.flavor)})`, tone: 'success' });
}

async function updatePreset(host, preset, style) {
  const store = await loadStylePresets(host.backend);
  const previous = store.presets.find(entry => entry.id === preset.id);
  if (!previous) return;
  const replaceStyle = nextStyle => ({ ...store, presets: (cached || store).presets.map(entry => entry.id === preset.id ? { ...entry, style: nextStyle } : entry) });
  await saveStylePresets(host.backend, replaceStyle(style));
  showToast({
    title: 'Preset Updated',
    body: `${preset.name}: ${styleSummary(style)}`,
    tone: 'success',
    action: { label: 'Undo', run: () => host.runAction(() => saveStylePresets(host.backend, replaceStyle(previous.style))) },
  });
}
