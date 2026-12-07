// ==> Section 1 - Custom Title Bar <==
// The app header is the window's title bar (decorations are off in main.rs). Its empty space drags the
// window and a double-click toggles maximize; the caption buttons call the window plugin directly, so
// Close goes through the usual CloseRequested → `request-close` flush and unsaved-changes guard.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

const WINDOW_LABEL = 'main';
const INTERACTIVE_TARGET = 'button, input, select, textarea, a, [contenteditable="true"], [role="tab"]';
const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

const windowCommand = command => invoke(`plugin:window|${command}`, { label: WINDOW_LABEL });
const ignore = () => {};

function setControlLabel(button, label) {
  button.setAttribute('aria-label', label);
  button.dataset.tooltip = label;
}

export function installTitleBar(elements) {
  const bar = elements['title-bar'];
  const maximizeButton = elements['window-maximize'];

  bar.addEventListener('mousedown', event => {
    if (event.button !== 0 || event.target.closest(INTERACTIVE_TARGET)) return;
    event.preventDefault();
    void (event.detail === 2 ? windowCommand('toggle_maximize') : windowCommand('start_dragging')).catch(ignore);
  });
  elements['window-minimize'].onclick = () => void windowCommand('minimize').catch(ignore);
  maximizeButton.onclick = () => void windowCommand('toggle_maximize').catch(ignore);
  elements['window-close'].onclick = () => void windowCommand('close').catch(ignore);

  const syncMaximized = async () => {
    try {
      const maximized = Boolean(await windowCommand('is_maximized'));
      maximizeButton.textContent = maximized ? '' : '';
      setControlLabel(maximizeButton, maximized ? 'Restore Down' : 'Maximize');
    } catch { /* Not running in the desktop shell. */ }
  };
  void listen('tauri://resize', () => void syncMaximized()).catch(ignore);
  void syncMaximized();

  window.addEventListener('blur', () => bar.classList.add('window-inactive'));
  window.addEventListener('focus', () => bar.classList.remove('window-inactive'));
}

// ==> Section 2 - Theme Switch <==
// Left click alternates Dark and Light from what is on screen; right click returns to Auto (follow
// Windows). The icon morphs between sun, crescent and half-filled ring, and the window crossfades.
const THEME_LABELS = {
  auto: 'Auto Theme (Click for Dark or Light)',
  dark: 'Dark Theme (Right-Click for Auto)',
  light: 'Light Theme (Right-Click for Auto)',
};

export function onScreenTheme() {
  return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
}

export function renderThemeSwitch(button, preference) {
  const choice = THEME_LABELS[preference] ? preference : 'auto';
  button.dataset.themeChoice = choice;
  setControlLabel(button, THEME_LABELS[choice]);
  // Skip the morph on the first render so startup does not animate from the placeholder icon.
  if (!button.dataset.animate) requestAnimationFrame(() => { button.dataset.animate = 'true'; });
}

export function installThemeSwitch(button, { getPreference, setPreference }) {
  button.onclick = () => void setPreference(onScreenTheme() === 'dark' ? 'light' : 'dark');
  button.oncontextmenu = event => {
    event.preventDefault();
    if (getPreference() !== 'auto') void setPreference('auto');
  };
}

// Waits until the page's color scheme follows the native window theme, at most `timeout` ms.
function waitForScheme(expected, timeout = 300) {
  const query = window.matchMedia(DARK_SCHEME_QUERY);
  if (expected && (query.matches ? 'dark' : 'light') === expected) return Promise.resolve();
  return new Promise(resolve => {
    const done = () => { query.removeEventListener('change', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, timeout);
    query.addEventListener('change', done);
  });
}

// Applies a theme through `apply` (which persists it and sets the native window theme), crossfading
// the window unless motion is reduced or nothing on screen would change.
export async function switchTheme(preference, apply) {
  const expected = preference === 'auto' ? null : preference;
  const unchanged = expected === onScreenTheme();
  if (unchanged || window.matchMedia(REDUCED_MOTION_QUERY).matches || !document.startViewTransition) {
    return apply(preference);
  }
  let result;
  const transition = document.startViewTransition(async () => {
    result = await apply(preference);
    await waitForScheme(expected);
  });
  await transition.updateCallbackDone;
  return result;
}
