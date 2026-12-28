// ==> Section 1 - Virtual Key Shortcut Resolution <==

function hasCtrlOrMetaWithoutAlt(event) {
  return Boolean((event.ctrlKey || event.metaKey) && !event.altKey && !event.getModifierState?.('AltGraph'));
}

function isLetterOrDigitKeyCode(keyCode) {
  return (keyCode >= 65 && keyCode <= 90) || (keyCode >= 48 && keyCode <= 57);
}

/**
 * Resolves a shortcut letter strictly from Windows virtual-key codes (VK_A-VK_Z) when
 * a native keyCode is present, falling back to event.key only when keyCode is absent/0.
 */
export function shortcutKey(event) {
  const keyCode = typeof event.keyCode === 'number' ? event.keyCode : 0;
  if (keyCode >= 65 && keyCode <= 90) {
    return String.fromCharCode(keyCode + 32);
  }
  if (keyCode > 0) return '';
  return typeof event.key === 'string' ? event.key.toLowerCase() : '';
}

/**
 * Returns true when a Ctrl/Meta chord without Alt reports an ASCII letter from a
 * mismatched VK_A-VK_Z key or a non-letter Windows virtual key (preventing editor leaks).
 */
export function isMismatchedCtrlLetter(event) {
  if (!hasCtrlOrMetaWithoutAlt(event)) return false;
  const keyCode = typeof event.keyCode === 'number' ? event.keyCode : 0;
  const lowerKey = typeof event.key === 'string' ? event.key.toLowerCase() : '';
  if (keyCode >= 65 && keyCode <= 90) {
    return lowerKey !== String.fromCharCode(keyCode + 32);
  }
  return keyCode > 0 && /^[a-z]$/.test(lowerKey);
}

/**
 * Returns true for Ctrl+/ (or Cmd+/) via VK_OEM_2 (191), NumpadDivide (111), or a
 * non-letter '/' key across US QWERTY, French AZERTY, BÉPO, and BÉPO azerty-ctrl.
 */
export function isTurnIntoShortcut(event) {
  if (!hasCtrlOrMetaWithoutAlt(event)) return false;
  const keyCode = typeof event.keyCode === 'number' ? event.keyCode : 0;
  if (keyCode === 191 || keyCode === 111 || event.code === 'NumpadDivide') return true;
  if (event.key === '/') {
    return !isLetterOrDigitKeyCode(keyCode) || (Boolean(event.shiftKey) && keyCode >= 48 && keyCode <= 57);
  }
  return false;
}

/**
 * Returns true for Ctrl+, (or Cmd+,) via VK_OEM_COMMA (188) or a non-letter/digit ','.
 */
export function isSettingsShortcut(event) {
  if (!hasCtrlOrMetaWithoutAlt(event) || event.shiftKey) return false;
  const keyCode = typeof event.keyCode === 'number' ? event.keyCode : 0;
  if (keyCode === 188) return true;
  if (event.key === ',') return !isLetterOrDigitKeyCode(keyCode);
  return false;
}

/**
 * Returns true for Ctrl+; (or Cmd+;) across US QWERTY (Semicolon + VK_OEM_1),
 * AZERTY / BÉPO azerty-ctrl (Comma + VK_OEM_PERIOD), and non-letter/digit ';'.
 */
export function isAddPropertyShortcut(event) {
  if (!hasCtrlOrMetaWithoutAlt(event) || event.shiftKey) return false;
  const keyCode = typeof event.keyCode === 'number' ? event.keyCode : 0;
  if (keyCode === 186 && (!event.code || event.code === 'Semicolon')) return true;
  if (keyCode === 190 && event.code === 'Comma') return true;
  if (event.key === ';') return !isLetterOrDigitKeyCode(keyCode);
  return false;
}

/**
 * Returns true for plain-text paste without formatting: Ctrl+Shift+V or Ctrl+Shift+Insert.
 */
export function isPlainPasteShortcut(event) {
  if (!hasCtrlOrMetaWithoutAlt(event) || !event.shiftKey) return false;
  return shortcutKey(event) === 'v' || event.key === 'Insert';
}

function isBackslashKey(event) {
  const keyCode = typeof event.keyCode === 'number' ? event.keyCode : 0;
  if (keyCode === 220 || event.code === 'Backslash') return true;
  return event.key === '\\' && !isLetterOrDigitKeyCode(keyCode);
}

/**
 * Returns true for Ctrl+\ (or Cmd+\) to toggle the 2-pane split editor view.
 */
export function isSplitEditorShortcut(event) {
  if (!hasCtrlOrMetaWithoutAlt(event) || event.shiftKey) return false;
  return isBackslashKey(event);
}

/**
 * Returns true for Ctrl+Shift+\ (or Cmd+Shift+\) to focus the other split pane.
 */
export function isFocusOtherPaneShortcut(event) {
  if (!hasCtrlOrMetaWithoutAlt(event) || !event.shiftKey) return false;
  return isBackslashKey(event);
}
