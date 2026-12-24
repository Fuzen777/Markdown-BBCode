// ==> Section 1 - Custom Title Bar <==
// The app header is the window's title bar (decorations are off in main.rs), drawn by @fuzen/ui: its empty space drags
// the window, a double-click there toggles maximize, and Close goes through the usual CloseRequested → `request-close`
// flush and unsaved-changes guard. The theme button is an ordinary header icon button after Settings.
import { mountThemeButton, mountTitleBar } from '@fuzen/ui/tauri/vanilla';
import { openPopupMenu } from './popup-menu.js';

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

// ==> Section 2 - One Row At Every Width <==
// The buttons that move into the More menu when space runs out, first to last.
const MORE_MENU_BUTTONS = ['shortcuts-help', 'import', 'save-as', 'export', 'recovered', 'drafts'];
const MORE_MENU_GROUPS = [['save-as', 'import', 'drafts', 'recovered'], ['export'], ['shortcuts-help']];
// The buttons that come and go, or change width, while the app runs.
const CHANGING_BUTTONS = ['drafts', 'recovered', 'update-app'];
const IN_MORE_MENU = 'in-more-menu';

// Keeps the header on one row: each step gives up some space, and they apply in order until everything fits.
// `fit` runs on every resize and render, so it measures only when something that changes the width did.
function keepOneRow(content) {
  const buttonOf = id => content.querySelector(`#${id}`);
  const moreButton = buttonOf('more-actions');
  const isInMenu = button => button.classList.contains(IN_MORE_MENU);
  const steps = [
    ...['hide-subtitle', 'tight', 'update-as-icon', 'hide-name'].map(className => [content, className]),
    ...MORE_MENU_BUTTONS.map(id => [buttonOf(id), IN_MORE_MENU]),
    [content, 'tightest'],
  ];
  let fitted = null;

  function fit() {
    const current = [window.innerWidth, ...CHANGING_BUTTONS.map(buttonOf).map(button => (button.hidden ? null : button.textContent))].join('|');
    if (current === fitted) return;
    fitted = current;
    for (const [element, className] of steps) element.classList.remove(className);
    moreButton.hidden = true;
    for (const [element, className] of steps) {
      if (content.scrollWidth <= content.clientWidth) break;
      element.classList.add(className);
      if (className === IN_MORE_MENU) moreButton.hidden = false;
    }
  }

  moreButton.onclick = event => {
    const groups = MORE_MENU_GROUPS
      .map(ids => ids.map(buttonOf).filter(button => !button.hidden && isInMenu(button)))
      .filter(buttons => buttons.length);
    const items = groups.flatMap((buttons, index) => [
      ...(index ? ['divider'] : []),
      ...buttons.map(button => ({ icon: button.dataset.icon, label: button.getAttribute('aria-label'), action: () => button.click() })),
    ]);
    const { left, bottom } = moreButton.getBoundingClientRect();
    const menu = openPopupMenu(left, bottom + 6, items);
    // Opened from the keyboard, the menu takes the focus: it sits at the end of the page, far from the button.
    if (event.detail === 0) menu.element.querySelector('button').focus();
  };
  window.addEventListener('resize', fit);
  fit();
  // Where to anchor something that belongs to `button`: More stands in for a button inside its menu.
  return { fit, visibleButton: button => (isInMenu(button) ? moreButton : button) };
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
