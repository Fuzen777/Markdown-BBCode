// ==> Section 1 - Style Preset Storage <==
// Lazy chunk: imported the first time a Style Presets menu or the Settings page opens.
// style-presets.json is read once per run and cached here.
import { openPopupMenu } from './popup-menu.js';
import { showToast } from './toasts.js';
import { isMdbbcode, readDocumentSource } from './document-format.js';
import {
  applyStylePreset, blockTypeLabel, createPreset, flavorLabel, normalizeStylePresets, presetBlock, presetBlockAt,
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
  const mdbbcode = isMdbbcode(host.path());
  const parsed = readDocumentSource(text, mdbbcode);
  const flavor = parsed.explicitTarget || mdbbcode ? (['nexus', 'steam'].includes(parsed.target) ? parsed.target : 'nexus') : null;
  return { text, body: parsed.body, prefixLength: text.length - parsed.body.length, flavor };
}

const visualBlockType = (node, parent) => presetBlockType(node.type.name, node.attrs, parent?.type.name, node.childCount > 0);

// In Visual, the block type and its ordinal among blocks of that type, counted like listPresetBlocks.
function visualTarget(editor, position) {
  const doc = editor.state.doc;
  let targetPos = null;
  let blockType = null;
  if (position !== null && position !== undefined) {
    const node = doc.nodeAt(position);
    if (!node) return null;
    blockType = visualBlockType(node, doc.resolve(position).parent);
    if (blockType) targetPos = position;
    else {
      node.descendants((child, offset, parent) => {
        if (targetPos !== null) return false;
        const type = visualBlockType(child, parent);
        if (type) { targetPos = position + 1 + offset; blockType = type; }
        return true;
      });
    }
  } else {
    const { $from } = editor.state.selection;
    for (let depth = $from.depth; depth > 0; depth--) {
      const type = visualBlockType($from.node(depth), $from.node(depth - 1));
      if (type) { targetPos = $from.before(depth); blockType = type; break; }
    }
  }
  if (targetPos === null) return null;
  let ordinal = -1;
  doc.descendants((node, pos, parent) => {
    if (pos <= targetPos && visualBlockType(node, parent) === blockType) ordinal++;
  });
  return { blockType, ordinal };
}

function resolveTarget(host, context, locator) {
  if (!locator) return null;
  if (locator.kind === 'visual') {
    const target = host.editor.editor ? visualTarget(host.editor.editor, locator.position) : null;
    return target ? presetBlock(context.body, target.blockType, target.ordinal) : null;
  }
  const bodyOffset = locator.kind === 'textOffset' ? locator.offset - context.prefixLength : locator.bodyOffset;
  return bodyOffset >= 0 ? presetBlockAt(context.body, bodyOffset) : null;
}

// ==> Section 3 - Menu And Actions <==
/**
 * host: { backend, editor, path(), choose(title, message, choices, inputValue), dialogInput(),
 *   applyText(next, expected), openSettings(), runAction(fn) }
 * request: { position?, bodyOffset?, x?, y? } from a block menu, or {} for the caret.
 */
export async function openStylePresetsMenu(host, request = {}) {
  const context = documentContext(host);
  const target = resolveTarget(host, context, host.editor.stylePresetLocator(request));
  if (!target) {
    showToast({ title: 'No Block to Style', body: 'Style presets apply to headings and paragraphs.', tone: 'warning' });
    return;
  }
  const store = await loadStylePresets(host.backend);
  const label = blockTypeLabel(target.blockType);
  const offered = presetsFor(store.presets, target.blockType, context.flavor);
  const items = [];
  for (const preset of offered) {
    items.push({ icon: 'format_color_text', label: `Apply ${preset.name}`, fontFamily: preset.style.font || undefined, action: () => host.runAction(() => applyPreset(host, preset, target, false)) });
    items.push({ icon: 'format_color_text', label: `Apply ${preset.name} to All ${label}`, action: () => host.runAction(() => applyPreset(host, preset, target, true)) });
  }
  if (items.length) items.push('divider');
  if (target.style && !styleIsEmpty(target.style)) {
    items.push({ icon: 'save', label: 'Save Style as Preset…', action: () => host.runAction(() => saveAsPreset(host, target, context.flavor)) });
    for (const preset of offered) {
      if (!sameStyle(preset.style, target.style)) items.push({ icon: 'refresh', label: `Update ${preset.name} From Block`, action: () => host.runAction(() => updatePreset(host, preset, target.style)) });
    }
  }
  items.push({ icon: 'settings', label: 'Manage Style Presets…', action: () => host.runAction(() => host.openSettings()) });
  const rect = host.anchorRect?.() || { left: window.innerWidth / 2 - 120, top: window.innerHeight / 3 };
  openPopupMenu(request.x ?? rect.left, request.y ?? rect.top, items, { className: 'style-presets-menu' });
}

async function applyPreset(host, preset, target, all) {
  const context = documentContext(host);
  const result = applyStylePreset(context.body, preset, all ? { all: true } : { ordinal: target.ordinal });
  const label = blockTypeLabel(preset.blockType);
  if (!result.changed) {
    showToast({ title: 'Already Styled', body: all ? `Every ${label} already uses ${preset.name}.` : `This ${label} already uses ${preset.name}.` });
    return;
  }
  await host.applyText(context.text.slice(0, context.prefixLength) + result.body, context.text);
  if (all) showToast({ title: `${preset.name} Applied`, body: `${result.changed} ${label} ${result.changed === 1 ? 'block' : 'blocks'} restyled. Ctrl+Z undoes it.`, tone: 'success' });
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
