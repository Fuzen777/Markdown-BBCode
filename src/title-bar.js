// ==> Section 1 - Custom Title Bar <==
// The app header is the window's title bar (decorations are off in main.rs), drawn by @fuzen/ui: its empty space drags
// the window, a double-click there toggles maximize, and Close goes through the usual CloseRequested → `request-close`
// flush and unsaved-changes guard. Fuzen-Kit owns the theme button and its reveal.
import { mountThemeButton, mountTitleBar, runThemeTransition } from '@fuzen/ui/tauri/vanilla';

const DARK_SCHEME_QUERY = '(prefers-color-scheme: dark)';

// `setTheme` shows a theme picked elsewhere, such as in Settings; `fit` and `visibleButton` are Section 2's.
export function installTitleBar(bar, { onThemeChange }) {
  const content = bar.querySelector('.header-content');
  mountTitleBar(bar, { height: 'auto' });
  const themeButton = mountThemeButton(content, { theme: 'auto', onChange: onThemeChange });
  return {
    setTheme: themeButton.setTheme,
    // Settings uses the same origin as the title button, which already animates its own clicks.
    chooseTheme(theme) {
      runThemeTransition(themeButton.element, () => onThemeChange(theme), {
        toDark: theme === 'auto' ? undefined : theme === 'dark',
        targetKey: theme,
      });
    },
    ...keepOneRow(content),
  };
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

// WebView2 can report the new scheme after the native command resolves.
// Let the shared reveal capture the new colors. Fuzen-Kit handles Auto itself.
export function waitForNativeTheme(theme) {
  if (theme === 'auto') return;
  const query = window.matchMedia(DARK_SCHEME_QUERY);
  if (query.matches === (theme === 'dark')) return;
  return new Promise(resolve => {
    const done = () => { query.removeEventListener('change', done); clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, 300);
    query.addEventListener('change', done);
  });
}
