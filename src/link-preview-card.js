// ==> Section 1 - Shared Local Link Hover Excerpt Card <==

export const LINK_EXCERPT_DELAY_MS = 250;
export const LINK_HIDE_DELAY_MS = 150;

/**
 * Attaches a compact 3-line local Markdown excerpt section underneath an existing `.link-popover` action bar.
 */
export function createLinkExcerptController(popover, { loadPreview, onReposition, onOpenTarget } = {}) {
  const card = document.createElement('div');
  card.className = 'link-popover-excerpt';
  card.hidden = true;

  const header = document.createElement('div');
  header.className = 'link-popover-excerpt-header';

  const titleButton = document.createElement('button');
  titleButton.type = 'button';
  titleButton.className = 'link-popover-excerpt-title';
  titleButton.onmousedown = event => event.preventDefault();
  titleButton.onclick = () => onOpenTarget?.();

  const sectionSpan = document.createElement('span');
  sectionSpan.className = 'link-popover-excerpt-section';
  sectionSpan.hidden = true;
  header.append(titleButton, sectionSpan);

  const pathEl = document.createElement('div');
  pathEl.className = 'link-popover-excerpt-path';

  const bodyEl = document.createElement('p');
  bodyEl.className = 'link-popover-excerpt-body';

  card.append(header, pathEl, bodyEl);
  popover.append(card);

  let delayTimer = null;
  let seq = 0;
  let currentKey = '';

  function hideCard() {
    card.hidden = true;
    popover.classList.remove('has-excerpt');
  }

  function clear() {
    clearTimeout(delayTimer);
    delayTimer = null;
    seq += 1;
    currentKey = '';
    hideCard();
  }

  function renderPreview(preview) {
    titleButton.textContent = preview.title || 'Document';
    if (preview.sectionTitle) {
      sectionSpan.textContent = `#${preview.sectionTitle}`;
      sectionSpan.hidden = false;
    } else {
      sectionSpan.textContent = '';
      sectionSpan.hidden = true;
    }
    if (preview.folderPath) {
      pathEl.textContent = preview.folderPath;
      pathEl.hidden = false;
    } else {
      pathEl.textContent = '';
      pathEl.hidden = true;
    }
    if (preview.excerpt) {
      bodyEl.textContent = preview.excerpt;
      bodyEl.classList.remove('empty');
    } else {
      bodyEl.textContent = 'No preview text.';
      bodyEl.classList.add('empty');
    }
    card.hidden = false;
    popover.classList.add('has-excerpt');
    onReposition?.();
  }

  function schedule(target, { isWiki = false } = {}) {
    if (typeof loadPreview !== 'function' || !target) {
      clear();
      return;
    }
    const key = `${isWiki ? 'wiki' : 'link'}:${target}`;
    if (key === currentKey) return;
    clear();
    currentKey = key;
    const token = seq;
    delayTimer = setTimeout(() => {
      delayTimer = null;
      void Promise.resolve(loadPreview(target, { isWiki })).then(preview => {
        if (token !== seq || currentKey !== key || popover.hidden) return;
        if (!preview) {
          hideCard();
          return;
        }
        renderPreview(preview);
      }).catch(() => {
        if (token === seq) hideCard();
      });
    }, LINK_EXCERPT_DELAY_MS);
  }

  return { schedule, clear, element: card };
}
