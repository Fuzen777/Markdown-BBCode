// ==> Section 1 - Open Dialogs <==
// Native dialogs, and the React windows that stand in for them.
export function isDialogOpen() {
  return Boolean(document.querySelector('dialog[open], .fui-backdrop:not([data-closing])'));
}

const windowsHoldingApp = new Set();

/**
 * Keeps clicks, typing and focus out of the app while a React window is open, as a native dialog does by itself.
 * Let go of the app before giving the focus back to it.
 */
export function holdApp(windowName, isOpen) {
  if (isOpen) windowsHoldingApp.add(windowName);
  else windowsHoldingApp.delete(windowName);
  for (const part of document.querySelectorAll('#title-bar, #workspace-shell, body > footer')) part.inert = windowsHoldingApp.size > 0;
}
