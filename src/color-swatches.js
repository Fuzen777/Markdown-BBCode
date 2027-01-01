// ==> Section 1 - Shared Color Swatches & Saved Row <==
import { COLOR_SWATCHES, normalizeSavedColorName, parseCssColor } from './colors.js';
import { openPopupMenu } from './popup-menu.js';

/**
 * Renders the 12 built-in named swatches and an optional user-saved colors row
 * into `container`. Reused by the Bubble Bar, top toolbar Color menu, and the Text Color window (color-window.tsx).
 */
export function renderColorSwatches(container, {
  savedColors = [],
  activeColor = null,
  onSelect = () => {},
  onRemoveSaved = null,
  preserveFocus = false,
} = {}) {
  const normalizedActive = parseCssColor(activeColor);
  container.replaceChildren();

  const builtInGrid = document.createElement('div');
  builtInGrid.className = 'color-swatch-grid';
  for (const swatch of COLOR_SWATCHES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'color-swatch';
    button.dataset.color = swatch.hex;
    button.dataset.tooltip = swatch.name;
    button.setAttribute('aria-label', swatch.name);
    button.style.backgroundColor = swatch.hex;
    if (normalizedActive === swatch.hex) button.classList.add('active');
    if (preserveFocus) button.onmousedown = event => event.preventDefault();
    button.onclick = () => onSelect(swatch.hex, { name: swatch.name, saved: false });
    builtInGrid.append(button);
  }
  container.append(builtInGrid);

  if (!Array.isArray(savedColors) || !savedColors.length) return;

  const savedSection = document.createElement('div');
  savedSection.className = 'color-saved-section';

  const heading = document.createElement('div');
  heading.className = 'color-saved-heading';
  heading.textContent = 'Saved';
  savedSection.append(heading);

  const savedGrid = document.createElement('div');
  savedGrid.className = 'color-swatch-grid color-saved-grid';

  for (const entry of savedColors) {
    const hex = parseCssColor(entry?.hex);
    if (!hex) continue;
    const customName = normalizeSavedColorName(entry?.name);
    const label = customName || hex.toUpperCase();
    const item = document.createElement('div');
    item.className = 'color-saved-item';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'color-swatch';
    button.dataset.color = hex;
    button.dataset.saved = 'true';
    button.dataset.tooltip = label;
    button.setAttribute('aria-label', label);
    button.style.backgroundColor = hex;
    if (normalizedActive === hex) button.classList.add('active');
    if (preserveFocus) button.onmousedown = event => event.preventDefault();
    button.onclick = () => onSelect(hex, { name: customName, saved: true });
    button.oncontextmenu = event => {
      if (typeof onRemoveSaved !== 'function') return;
      event.preventDefault();
      event.stopPropagation();
      openPopupMenu(
        event.clientX,
        event.clientY,
        [{ label: 'Remove Saved Color', danger: true, action: () => onRemoveSaved(hex) }],
        { container: container.closest('dialog[open]') || (container.closest('.color-window') ? document.getElementById('color-dialog') : document.body) },
      );
    };

    item.append(button);
    if (typeof onRemoveSaved === 'function') {
      const removeButton = document.createElement('button');
      removeButton.type = 'button';
      removeButton.className = 'color-swatch-remove';
      removeButton.setAttribute('aria-label', 'Remove Saved Color');
      removeButton.dataset.tooltip = 'Remove Saved Color';
      removeButton.textContent = '×';
      if (preserveFocus) removeButton.onmousedown = event => event.preventDefault();
      removeButton.onclick = event => {
        event.preventDefault();
        event.stopPropagation();
        onRemoveSaved(hex);
      };
      item.append(removeButton);
    }

    savedGrid.append(item);
  }

  savedSection.append(savedGrid);
  container.append(savedSection);
}
