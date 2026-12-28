// ==> Section 1 - Custom Title Bar <==
// The app header is the window's title bar (decorations are off in main.rs), drawn by @fuzen/ui: its empty space drags
// the window, a double-click there toggles maximize, and Close goes through the usual CloseRequested → `request-close`
// flush and unsaved-changes guard. The theme button is an ordinary header icon button after Settings.
import { mountThemeButton, mountTitleBar } from '@fuzen/ui/tauri/vanilla';

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

// `setTheme` shows a theme picked elsewhere, such as in Settings; `fit` and `visibleButton` are Section 2's.
export function installTitleBar(bar, { onThemeChange }) {
  const content = bar.querySelector('.header-content');
  mountTitleBar(bar, { height: 'auto' });
  const themeButton = mountThemeButton(content, { theme: 'auto', onChange: onThemeChange });
  themeButton.element.classList.add('icon-button');
  return { setTheme: theme => themeButton.setTheme(theme), ...keepOneRow(content) };
}

// ==> Section 2 - Slim Tabs-In-Title-Bar Crowding <==
// Steps applied in order only when `#tabs` (or `#tabs-right`) overflows or the row runs out of room.
function keepOneRow(content) {
  const tabs = content.querySelector('#tabs');
  const tabsRight = content.querySelector('#tabs-right');
  const updateButton = content.querySelector('#update-app');
  const steps = ['tabs-stacked-hints', 'update-as-icon', 'hide-name'];
  let fitted = null;

  const isSplit = () => content.classList.contains('is-split');
  const isCrowded = () => (
    content.scrollWidth > content.clientWidth
    || Boolean(tabs && tabs.scrollWidth > tabs.clientWidth + 1)
    || Boolean(isSplit() && tabsRight && tabsRight.scrollWidth > tabsRight.clientWidth + 1)
  );

  function fit() {
    const tabCount = tabs ? tabs.children.length : 0;
    const rightTabCount = isSplit() && tabsRight ? tabsRight.children.length : 0;
    const hintCount = (tabs ? tabs.querySelectorAll('.tab-folder-hint').length : 0)
      + (isSplit() && tabsRight ? tabsRight.querySelectorAll('.tab-folder-hint').length : 0);
    const updateLabel = updateButton && !updateButton.hidden ? updateButton.textContent : '';
    const current = `${window.innerWidth}|${isSplit()}|${tabCount}|${rightTabCount}|${hintCount}|${updateLabel}`;
    if (current === fitted) return;
    fitted = current;
    for (const className of steps) content.classList.remove(className);
    for (const className of steps) {
      if (!isCrowded()) break;
      if (className === 'tabs-stacked-hints' && hintCount === 0) continue;
      if (className === 'update-as-icon' && (!updateButton || updateButton.hidden)) continue;
      content.classList.add(className);
    }
  }

  window.addEventListener('resize', fit);
  fit();
  return {
    fit: () => { fitted = null; fit(); },
    visibleButton: button => button,
  };
}

// ==> Section 3 - Theme Crossfade <==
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
