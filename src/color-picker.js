// ==> Section 1 - Picker State And Events (@fuzen/ui/vanilla ColorPickerPopover) <==
import { mountColorPickerPopover } from '@fuzen/ui/vanilla';
import { normalizeHex, normalizeSavedColors } from './colors.js';
import { renderColorSwatches } from './color-swatches.js';

export class ColorPicker {
  constructor(elements, onModeChange, { onSaveColor = null, onRemoveSavedColor = null } = {}) {
    this.elements = elements;
    this.onModeChange = onModeChange;
    this.onSaveColor = onSaveColor;
    this.onRemoveSavedColor = onRemoveSavedColor;
    this.savedColors = [];
    this.color = '#e6a050';
    this.mode = 'hex';
    this.pendingHexInput = null;
    this.popover = null;
    this.dialog = elements['color-dialog'];
    this.host = elements['color-picker-host'];
    this.errorEl = elements['color-error'];
    this.previewValueEl = elements['color-preview-value'];

    elements['color-form'].onsubmit = event => {
      event.preventDefault();
      if (this.validateBeforeApply()) this.dialog.close('apply');
    };
    elements['color-cancel'].onclick = () => this.dialog.close('cancel');
    this.dialog.onclose = () => {
      this.destroyPopover();
      this.resolve?.(this.dialog.returnValue === 'apply' ? this.color : null);
      this.resolve = null;
    };
  }

  destroyPopover() {
    this.popover?.destroy();
    this.popover = null;
    this.swatchesContainer = null;
    this.saveNameInput = null;
  }

  buildFooter() {
    const footer = document.createElement('div');
    footer.className = 'mdbb-color-dialog-footer';

    const swatches = document.createElement('div');
    swatches.id = 'color-dialog-swatches';
    swatches.className = 'color-dialog-swatches';

    const saveRow = document.createElement('div');
    saveRow.className = 'color-save-row';
    const saveName = document.createElement('input');
    saveName.id = 'color-save-name';
    saveName.type = 'text';
    saveName.maxLength = 40;
    saveName.placeholder = 'Optional Name';
    saveName.setAttribute('aria-label', 'Swatch Name');
    saveName.autocomplete = 'off';

    const saveBtn = document.createElement('button');
    saveBtn.id = 'color-save-swatch';
    saveBtn.type = 'button';
    saveBtn.textContent = 'Save Swatch';
    saveBtn.onclick = () => void this.saveCurrentSwatch();

    saveRow.append(saveName, saveBtn);
    footer.append(swatches, saveRow);

    this.swatchesContainer = swatches;
    this.saveNameInput = saveName;
    return footer;
  }

  open(preferences) {
    this.destroyPopover();
    this.color = preferences.lastColor;
    this.mode = ['hex', 'rgb', 'hsl'].includes(preferences.colorMode) ? preferences.colorMode : 'hex';
    this.pendingHexInput = null;
    this.savedColors = normalizeSavedColors(preferences.savedColors);
    this.errorEl.textContent = '';

    const footer = this.buildFooter();
    this.popover = mountColorPickerPopover({
      anchor: this.dialog,
      container: this.host,
      value: this.color,
      defaultFormat: this.mode,
      footer,
      className: 'mdbb-color-dialog-picker',
      manageTooltips: true,
      onPreview: hex => {
        this.color = hex;
        this.pendingHexInput = null;
        this.errorEl.textContent = '';
        this.syncPreviewText();
        this.renderSwatches();
      },
      onCommit: hex => {
        this.color = hex;
        this.pendingHexInput = null;
        this.errorEl.textContent = '';
        this.syncPreviewText();
        this.renderSwatches();
      },
      onClose: () => {
        if (this.dialog.open) this.dialog.close('cancel');
      },
    });

    const hexInputEl = this.popover.element.querySelector('.fui-cp-field--hex input');
    hexInputEl?.addEventListener('input', () => {
      this.pendingHexInput = hexInputEl.value;
    });

    // Track segmented format clicks immediately so mode persists even when the user cancels.
    this.popover.element.querySelectorAll('.fui-cp-seg-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.textContent?.trim().toLowerCase();
        if (nextMode && ['hex', 'rgb', 'hsl'].includes(nextMode) && nextMode !== this.mode) {
          this.mode = nextMode;
          this.pendingHexInput = null;
          this.errorEl.textContent = '';
          this.onModeChange(nextMode);
        }
      });
    });

    this.syncPreviewText();
    this.renderSwatches();
    this.dialog.returnValue = '';
    this.dialog.showModal();
    const firstInput = this.popover.element.querySelector('.fui-cp-field:not([hidden]) input, .fui-cp-channels:not([hidden]) input');
    firstInput?.focus();
    return new Promise(resolve => { this.resolve = resolve; });
  }

  syncPreviewText() {
    if (this.previewValueEl) this.previewValueEl.textContent = this.color;
  }

  renderSwatches() {
    if (!this.swatchesContainer) return;
    renderColorSwatches(this.swatchesContainer, {
      savedColors: this.savedColors,
      activeColor: this.color,
      onSelect: (hex, meta) => {
        this.color = hex;
        this.pendingHexInput = null;
        if (this.saveNameInput) {
          this.saveNameInput.value = meta?.saved ? (meta.name || '') : '';
        }
        this.errorEl.textContent = '';
        this.syncPreviewText();
        this.popover?.update({ value: hex });
        this.renderSwatches();
      },
      onRemoveSaved: this.onRemoveSavedColor
        ? async hex => {
            const next = await this.onRemoveSavedColor(hex);
            if (Array.isArray(next)) this.savedColors = normalizeSavedColors(next);
            else this.savedColors = this.savedColors.filter(entry => entry.hex !== hex);
            if (this.errorEl.textContent.startsWith('Maximum ')) {
              this.errorEl.textContent = '';
            }
            this.renderSwatches();
          }
        : null,
    });
  }

  // ==> Section 2 - Input Validation And Saved Swatches <==
  validateBeforeApply() {
    if (!this.popover) return true;
    const root = this.popover.element;
    if (this.mode === 'hex') {
      const hexInput = root.querySelector('.fui-cp-field--hex input');
      const raw = this.pendingHexInput !== null ? this.pendingHexInput : (hexInput?.value ?? '');
      try {
        this.color = normalizeHex(raw);
        this.pendingHexInput = null;
        this.errorEl.textContent = '';
        this.syncPreviewText();
        return true;
      } catch (error) {
        this.errorEl.textContent = error.message;
        return false;
      }
    }
    const invalidField = root.querySelector('.fui-cp-channels:not([hidden]) .fui-cp-field[data-invalid="true"]');
    if (invalidField) {
      this.errorEl.textContent = this.mode === 'rgb'
        ? 'RGB values must be whole numbers between 0 and 255.'
        : 'HSL values are out of range.';
      return false;
    }
    this.errorEl.textContent = '';
    return true;
  }

  async saveCurrentSwatch() {
    if (!this.validateBeforeApply() || !this.onSaveColor) return;
    const rawName = this.saveNameInput?.value || '';
    const result = await this.onSaveColor(this.color, rawName);
    if (result?.status === 'full') {
      this.errorEl.textContent = 'Maximum 12 saved colors. Remove one to save a new color.';
      return;
    }
    this.errorEl.textContent = '';
    if (Array.isArray(result?.colors)) this.savedColors = normalizeSavedColors(result.colors);
    this.renderSwatches();
  }
}
