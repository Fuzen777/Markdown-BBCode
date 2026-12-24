// ==> Section 1 - Custom Title Bar <==
// The app header is the window's title bar (decorations are off in main.rs), drawn by @fuzen/ui: its empty space drags
// the window, a double-click there toggles maximize, and Close goes through the usual CloseRequested → `request-close`
// flush and unsaved-changes guard. The theme button is an ordinary header icon button after Settings.
import { mountThemeButton, mountTitleBar } from '@fuzen/ui/tauri/vanilla';

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// Returns the theme button: `setTheme` shows a theme picked elsewhere, such as in Settings.
export function installTitleBar(bar, { onThemeChange }) {
  mountTitleBar(bar, { height: 'auto' });
  const themeButton = mountThemeButton(bar.querySelector('.header-content'), { theme: 'auto', onChange: onThemeChange });
  themeButton.element.classList.add('icon-button');
  return themeButton;
}

// ==> Section 2 - Theme Crossfade <==
function onScreenTheme() {
  return window.matchMedia(DARK_SCHEME_QUERY).matches ? 'dark' : 'light';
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
