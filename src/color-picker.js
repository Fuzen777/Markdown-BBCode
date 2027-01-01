// ==> Section 1 - Text Color Picker <==
// Asks for a color. The window itself is React (color-window.tsx), loaded the first time it opens.
import { normalizeSavedColors } from './colors.js';

const COLOR_MODES = ['hex', 'rgb', 'hsl'];

export class ColorPicker {
  constructor(host, { onModeChange, onSaveColor = null, onRemoveSavedColor = null, onClosed = () => {}, onError = () => {} }) {
    this.host = host;
    this.callbacks = { onModeChange, onSaveColor, onRemoveSavedColor };
    this.onClosed = onClosed;
    this.onError = onError;
    this.opened = false;
  }

  isOpen() { return this.opened; }

  /** Resolves to the applied color, or null when cancelled. */
  async open(preferences) {
    if (this.opened) return null;
    this.opened = true;
    try {
      const { openColorWindow } = await import('./color-window.tsx');
      return await openColorWindow(this.host, {
        ...this.callbacks,
        color: preferences.lastColor,
        mode: COLOR_MODES.includes(preferences.colorMode) ? preferences.colorMode : 'hex',
        savedColors: normalizeSavedColors(preferences.savedColors),
      }, this.onError);
    } finally {
      this.opened = false;
      this.onClosed();
    }
  }
}
