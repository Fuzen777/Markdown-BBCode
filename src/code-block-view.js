// ==> Section 1 - Smart Bar Code Block NodeView & Hybrid Preview Enhancer (Node-safe) <==
import {
  DEFAULT_CODE_BLOCK_MAX_LINES,
  filterCodeLanguages,
  languageDisplayLabel,
  normalizeCodeBlockMaxLines,
  normalizeCodeBlockWrap,
  parseCodeFenceInfo,
} from './code-block-meta.js';

let hostCallbacks = {
  getPrefs: () => ({ wrap: true, maxLines: DEFAULT_CODE_BLOCK_MAX_LINES }),
  onToggleWrap: () => {},
  createIcon: null,
};

const liveViews = new Set();
let openLangPopover = null;

export function setCodeBlockViewHost(callbacks = {}) {
  hostCallbacks = {
    getPrefs: typeof callbacks.getPrefs === 'function' ? callbacks.getPrefs : hostCallbacks.getPrefs,
    onToggleWrap: typeof callbacks.onToggleWrap === 'function' ? callbacks.onToggleWrap : hostCallbacks.onToggleWrap,
    createIcon: typeof callbacks.createIcon === 'function' ? callbacks.createIcon : hostCallbacks.createIcon,
  };
  refreshAllCodeBlockViews();
}

export function refreshAllCodeBlockViews() {
  for (const view of liveViews) {
    view.syncPrefs();
  }
}

function makeIcon(name, fallbackText = '') {
  if (typeof hostCallbacks.createIcon === 'function') {
    return hostCallbacks.createIcon(name);
  }
  const span = document.createElement('span');
  span.className = 'material-icon';
  span.setAttribute('aria-hidden', 'true');
  span.textContent = fallbackText;
  return span;
}

function closeOpenLanguagePopover() {
  if (!openLangPopover) return;
  openLangPopover.close();
  openLangPopover = null;
}

function openLanguageCombobox(trigger, currentLang, onPick) {
  if (openLangPopover?.trigger === trigger) {
    closeOpenLanguagePopover();
    return;
  }
  closeOpenLanguagePopover();

  const popover = document.createElement('div');
  popover.className = 'code-lang-popover';
  popover.setAttribute('role', 'dialog');
  popover.setAttribute('aria-label', 'Select Code Language');

  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'code-lang-search';
  search.placeholder = 'Filter Languages…';
  search.setAttribute('aria-label', 'Filter Languages');
  search.spellcheck = false;

  const list = document.createElement('div');
  list.className = 'code-lang-list';
  list.setAttribute('role', 'listbox');

  let filtered = [];
  let activeIdx = 0;

  const selectEntry = value => {
    closeOpenLanguagePopover();
    onPick(value || null);
  };

  const renderOptions = () => {
    filtered = filterCodeLanguages(search.value, currentLang);
    if (activeIdx >= filtered.length) activeIdx = Math.max(0, filtered.length - 1);
    list.replaceChildren();
    if (!filtered.length) {
      const empty = document.createElement('div');
      empty.className = 'code-lang-empty';
      empty.textContent = 'No Matching Language';
      list.append(empty);
      return;
    }
    filtered.forEach(([value, label], idx) => {
      const option = document.createElement('button');
      option.type = 'button';
      option.className = 'code-lang-option';
      option.setAttribute('role', 'option');
      const isCurrent = (value || '').toLowerCase() === String(currentLang || '').toLowerCase();
      option.setAttribute('aria-selected', String(idx === activeIdx));
      if (isCurrent) option.classList.add('current');
      option.textContent = label;
      option.onmousedown = event => event.preventDefault();
      option.onclick = event => {
        event.stopPropagation();
        selectEntry(value);
      };
      list.append(option);
    });
    list.children[activeIdx]?.scrollIntoView?.({ block: 'nearest' });
  };

  search.oninput = () => {
    activeIdx = 0;
    renderOptions();
  };
  search.onkeydown = event => {
    event.stopPropagation();
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filtered.length) activeIdx = (activeIdx + 1) % filtered.length;
      renderOptions();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filtered.length) activeIdx = (activeIdx + filtered.length - 1) % filtered.length;
      renderOptions();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (filtered[activeIdx]) selectEntry(filtered[activeIdx][0]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      closeOpenLanguagePopover();
      trigger.focus();
    }
  };

  popover.append(search, list);
  popover.onmousedown = event => event.stopPropagation();
  popover.onclick = event => event.stopPropagation();
  document.body.append(popover);
  renderOptions();

  const rect = trigger.getBoundingClientRect();
  const popWidth = popover.offsetWidth || 190;
  const popHeight = popover.offsetHeight || 260;
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - popWidth - 8));
  const top = rect.bottom + 4 + popHeight <= window.innerHeight - 8
    ? rect.bottom + 4
    : Math.max(8, rect.top - popHeight - 4);
  popover.style.left = `${Math.round(left)}px`;
  popover.style.top = `${Math.round(top)}px`;
  trigger.setAttribute('aria-expanded', 'true');

  const onOutside = event => {
    if (!popover.contains(event.target) && !trigger.contains(event.target)) {
      closeOpenLanguagePopover();
    }
  };
  const onScroll = event => {
    if (!popover.contains(event.target)) closeOpenLanguagePopover();
  };
  document.addEventListener('pointerdown', onOutside, true);
  window.addEventListener('scroll', onScroll, true);

  const close = () => {
    document.removeEventListener('pointerdown', onOutside, true);
    window.removeEventListener('scroll', onScroll, true);
    trigger.setAttribute('aria-expanded', 'false');
    popover.remove();
  };

  openLangPopover = { trigger, close };
  queueMicrotask(() => search.focus());
}

function buildSmartHeader({ getAttrs, isEditable, onChangeLanguage, onChangeTitle, getCodeText, getPrefs, onToggleWrap }) {
  const header = document.createElement('div');
  header.className = 'code-block-header';
  header.contentEditable = 'false';

  const left = document.createElement('div');
  left.className = 'code-block-header-left';

  const langBtn = document.createElement('button');
  langBtn.type = 'button';
  langBtn.className = 'code-lang-trigger';
  langBtn.setAttribute('aria-label', 'Code Block Language');
  langBtn.setAttribute('aria-haspopup', 'listbox');
  langBtn.setAttribute('aria-expanded', 'false');
  langBtn.dataset.tooltip = 'Change Language';

  const langLabel = document.createElement('span');
  langLabel.className = 'code-lang-label';
  const langCaret = makeIcon('arrow_drop_down', '▾');
  langCaret.classList.add('code-lang-caret');
  langBtn.append(langLabel, langCaret);
  langBtn.onmousedown = event => event.preventDefault();
  langBtn.onclick = event => {
    event.stopPropagation();
    if (!isEditable()) return;
    openLanguageCombobox(langBtn, getAttrs().language || '', nextLang => onChangeLanguage(nextLang));
  };

  const titleBtn = document.createElement('button');
  titleBtn.type = 'button';
  titleBtn.className = 'code-title-button';
  titleBtn.setAttribute('aria-label', 'Code Block Title');
  titleBtn.onmousedown = event => event.preventDefault();

  let titleInput = null;
  const startTitleEdit = () => {
    if (!isEditable() || titleInput) return;
    const initial = getAttrs().title || '';
    titleInput = document.createElement('input');
    titleInput.type = 'text';
    titleInput.className = 'code-title-input';
    titleInput.value = initial;
    titleInput.placeholder = 'filename.ext';
    titleInput.setAttribute('aria-label', 'Code Block Title');
    titleInput.spellcheck = false;

    let done = false;
    const finish = commit => {
      if (done) return;
      done = true;
      const value = titleInput.value.trim();
      const inputRef = titleInput;
      titleInput = null;
      inputRef.replaceWith(titleBtn);
      if (commit) onChangeTitle(value || null);
    };

    titleInput.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Enter') { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    };
    titleInput.onblur = () => finish(true);
    titleInput.onmousedown = event => event.stopPropagation();
    titleInput.onclick = event => event.stopPropagation();

    titleBtn.replaceWith(titleInput);
    titleInput.focus();
    titleInput.select();
  };

  titleBtn.onclick = event => {
    event.stopPropagation();
    startTitleEdit();
  };

  left.append(langBtn, titleBtn);

  const right = document.createElement('div');
  right.className = 'code-block-header-right';

  const wrapBtn = document.createElement('button');
  wrapBtn.type = 'button';
  wrapBtn.className = 'code-wrap-button icon-button';
  wrapBtn.setAttribute('aria-label', 'Toggle Code Block Word Wrap');
  wrapBtn.dataset.tooltip = 'Toggle Word Wrap';
  wrapBtn.append(makeIcon('wrap_text', 'Wrap'));
  wrapBtn.onmousedown = event => event.preventDefault();
  wrapBtn.onclick = event => {
    event.stopPropagation();
    onToggleWrap?.();
  };

  const copyBtn = document.createElement('button');
  copyBtn.type = 'button';
  copyBtn.className = 'code-copy-button';
  copyBtn.setAttribute('aria-label', 'Copy Code Block');
  const copyLabel = document.createElement('span');
  copyLabel.textContent = 'Copy';
  copyBtn.append(makeIcon('content_copy', ''), copyLabel);
  copyBtn.onmousedown = event => event.preventDefault();
  let copiedTimer = null;
  copyBtn.onclick = event => {
    event.stopPropagation();
    navigator.clipboard?.writeText(getCodeText() || '').catch(() => {});
    copyLabel.textContent = 'Copied';
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => { copyLabel.textContent = 'Copy'; }, 1200);
  };

  right.append(wrapBtn, copyBtn);
  header.append(left, right);

  const sync = () => {
    const { language, title } = getAttrs();
    const prefs = getPrefs() || {};
    const wrap = normalizeCodeBlockWrap(prefs.wrap);
    langBtn.dataset.language = language || '';
    langBtn.disabled = !isEditable();
    langLabel.textContent = languageDisplayLabel(language);
    if (title) {
      titleBtn.textContent = title;
      titleBtn.classList.remove('empty');
      titleBtn.dataset.tooltip = `${title} — click to rename`;
    } else {
      titleBtn.textContent = '+ Add Title';
      titleBtn.classList.add('empty');
      titleBtn.dataset.tooltip = 'Add Title';
    }
    titleBtn.disabled = !isEditable();
    wrapBtn.setAttribute('aria-pressed', String(wrap));
  };

  const destroy = () => {
    clearTimeout(copiedTimer);
    if (openLangPopover?.trigger === langBtn) closeOpenLanguagePopover();
  };

  sync();
  return { header, sync, destroy };
}

function buildCollapseFooter(onToggle) {
  const footer = document.createElement('div');
  footer.className = 'code-block-collapse-footer';
  footer.contentEditable = 'false';
  footer.hidden = true;

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'code-collapse-toggle';
  button.textContent = 'Show More';
  button.onmousedown = event => event.preventDefault();
  button.onclick = event => {
    event.stopPropagation();
    onToggle();
  };
  footer.append(button);
  return { footer, button };
}

function measureCodeOverflow(pre, maxLines) {
  if (!pre?.isConnected || maxLines <= 0) return { overflows: false, maxHeightPx: 0 };
  const styles = window.getComputedStyle(pre);
  const lineHeight = Number.parseFloat(styles.lineHeight) || (Number.parseFloat(styles.fontSize) || 14) * 1.55;
  const padTop = Number.parseFloat(styles.paddingTop) || 0;
  const padBottom = Number.parseFloat(styles.paddingBottom) || 0;
  const maxHeightPx = Math.ceil(lineHeight * maxLines + padTop + padBottom);
  const naturalHeight = pre.scrollHeight;
  return {
    overflows: naturalHeight > maxHeightPx + 6,
    maxHeightPx,
  };
}

function smartBarMode({ language, title }) {
  return (language || title) ? 'attached' : 'floating';
}

export function createCodeBlockNodeView({ node, editor, getPos }) {
  let current = node;
  let expanded = false;

  const shell = document.createElement('div');
  shell.className = 'code-block-shell';
  shell.dataset.smartBar = smartBarMode(current.attrs || {});
  shell.dataset.collapsed = 'false';

  const bodyWrap = document.createElement('div');
  bodyWrap.className = 'code-block-body';

  const pre = document.createElement('pre');
  pre.spellcheck = false;
  const contentDOM = document.createElement('code');
  contentDOM.spellcheck = false;
  if (current.attrs?.language) contentDOM.className = `language-${current.attrs.language}`;
  pre.append(contentDOM);
  bodyWrap.append(pre);

  const updateAttrs = patch => {
    if (!editor.isEditable) return;
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number') return;
    const live = editor.state.doc.nodeAt(pos);
    if (!live || live.type.name !== 'codeBlock') return;
    const nextAttrs = { ...live.attrs, ...patch };
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, nextAttrs);
    editor.view.dispatch(tr);
  };

  const isSelectionInside = () => {
    const pos = typeof getPos === 'function' ? getPos() : null;
    if (typeof pos !== 'number' || editor.isDestroyed) return false;
    const { from, to } = editor.state.selection;
    return from >= pos && to <= pos + current.nodeSize;
  };

  const applyCollapse = () => {
    const prefs = hostCallbacks.getPrefs() || {};
    const maxLines = normalizeCodeBlockMaxLines(prefs.maxLines);
    const { overflows, maxHeightPx } = measureCodeOverflow(pre, maxLines);
    if (editor.view?.hasFocus?.() && isSelectionInside()) expanded = true;
    const shouldCollapse = overflows && !expanded;
    if (!overflows) {
      shell.dataset.collapsed = 'false';
      bodyWrap.style.maxHeight = '';
      collapse.footer.hidden = true;
      return;
    }
    shell.dataset.collapsed = String(shouldCollapse);
    bodyWrap.style.maxHeight = shouldCollapse ? `${maxHeightPx}px` : '';
    collapse.footer.hidden = false;
    collapse.button.textContent = shouldCollapse ? 'Show More' : 'Show Less';
  };

  const collapse = buildCollapseFooter(() => {
    expanded = !expanded;
    applyCollapse();
  });

  const smartHeader = buildSmartHeader({
    getAttrs: () => current.attrs || {},
    isEditable: () => editor.isEditable,
    onChangeLanguage: nextLang => updateAttrs({ language: nextLang }),
    onChangeTitle: nextTitle => updateAttrs({ title: nextTitle }),
    getCodeText: () => current.textContent || '',
    getPrefs: () => hostCallbacks.getPrefs(),
    onToggleWrap: () => hostCallbacks.onToggleWrap?.(),
  });

  shell.append(smartHeader.header, bodyWrap, collapse.footer);

  const syncPrefs = () => {
    smartHeader.sync();
    applyCollapse();
  };

  const onSelection = () => {
    if (isSelectionInside() && shell.dataset.collapsed === 'true') {
      expanded = true;
      applyCollapse();
    }
  };
  editor.on('selectionUpdate', onSelection);

  const resizeObserver = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => applyCollapse())
    : null;
  resizeObserver?.observe(pre);

  const viewRecord = { syncPrefs };
  liveViews.add(viewRecord);
  requestAnimationFrame(applyCollapse);

  return {
    dom: shell,
    contentDOM,
    update(next) {
      if (next.type !== current.type) return false;
      const wasMermaid = /^mermaid\b/i.test(current.attrs?.language || '');
      const isMermaid = /^mermaid\b/i.test(next.attrs?.language || '');
      if (wasMermaid !== isMermaid) return false;
      current = next;
      contentDOM.className = current.attrs?.language ? `language-${current.attrs.language}` : '';
      shell.dataset.smartBar = smartBarMode(current.attrs || {});
      smartHeader.sync();
      requestAnimationFrame(applyCollapse);
      return true;
    },
    selectNode() {
      shell.classList.add('ProseMirror-selectednode');
    },
    deselectNode() {
      shell.classList.remove('ProseMirror-selectednode');
    },
    stopEvent: event => smartHeader.header.contains(event.target) || collapse.footer.contains(event.target),
    ignoreMutation: mutation => mutation.type !== 'selection' && !contentDOM.contains(mutation.target),
    destroy() {
      liveViews.delete(viewRecord);
      editor.off('selectionUpdate', onSelection);
      resizeObserver?.disconnect();
      smartHeader.destroy();
    },
  };
}

/**
 * Enhances code blocks inside Hybrid inactive `.hybrid-preview` containers with the same Smart Bar chrome
 * and tall code block collapse while keeping clicks on the code body activating CodeMirror editing.
 */
export function enhancePreviewCodeBlocks(preview, { rawBlock = '', getPrefs, onToggleWrap, onUpdateFence, createIcon, isEditable = () => true } = {}) {
  if (!preview) return;
  const effectiveGetPrefs = typeof getPrefs === 'function' ? getPrefs : () => hostCallbacks.getPrefs();
  const effectiveCreateIcon = typeof createIcon === 'function' ? createIcon : hostCallbacks.createIcon;
  const prevCreate = hostCallbacks.createIcon;
  if (effectiveCreateIcon && !prevCreate) hostCallbacks.createIcon = effectiveCreateIcon;

  const pres = [...preview.querySelectorAll('pre')];
  if (!pres.length) return;

  // Extract fence info from the raw block's opening fence line when this preview represents a single fenced code block.
  const firstLine = String(rawBlock || '').split(/\r?\n/)[0] || '';
  const fenceMatch = firstLine.match(/^[ \t]{0,3}(?:`{3,}|~{3,})([\s\S]*)$/);
  const blockFenceAttrs = fenceMatch ? parseCodeFenceInfo(fenceMatch[1]) : null;

  pres.forEach((pre, idx) => {
    if (pre.closest('.mermaid-block') || pre.parentElement?.classList.contains('code-block-body') || pre.classList.contains('raw-block')) return;
    const codeEl = pre.querySelector('code');
    const langFromClass = codeEl?.className.match(/\blanguage-([^\s]+)/)?.[1] || null;
    const attrs = (idx === 0 && blockFenceAttrs)
      ? { ...blockFenceAttrs, language: blockFenceAttrs.language || langFromClass }
      : { language: langFromClass, title: null, meta: null };

    const shell = document.createElement('div');
    shell.className = 'code-block-shell';
    shell.dataset.smartBar = smartBarMode(attrs);
    shell.dataset.collapsed = 'false';

    const bodyWrap = document.createElement('div');
    bodyWrap.className = 'code-block-body';

    let expanded = false;
    const applyCollapse = () => {
      const maxLines = normalizeCodeBlockMaxLines(effectiveGetPrefs()?.maxLines);
      const { overflows, maxHeightPx } = measureCodeOverflow(pre, maxLines);
      if (!overflows) {
        shell.dataset.collapsed = 'false';
        bodyWrap.style.maxHeight = '';
        collapse.footer.hidden = true;
        return;
      }
      const shouldCollapse = !expanded;
      shell.dataset.collapsed = String(shouldCollapse);
      bodyWrap.style.maxHeight = shouldCollapse ? `${maxHeightPx}px` : '';
      collapse.footer.hidden = false;
      collapse.button.textContent = shouldCollapse ? 'Show More' : 'Show Less';
    };

    const collapse = buildCollapseFooter(() => {
      expanded = !expanded;
      applyCollapse();
    });

    const smartHeader = buildSmartHeader({
      getAttrs: () => attrs,
      isEditable: () => Boolean(isEditable() && typeof onUpdateFence === 'function' && idx === 0 && fenceMatch),
      onChangeLanguage: nextLang => onUpdateFence?.({ language: nextLang }),
      onChangeTitle: nextTitle => onUpdateFence?.({ title: nextTitle }),
      getCodeText: () => codeEl?.textContent || pre.textContent || '',
      getPrefs: effectiveGetPrefs,
      onToggleWrap,
    });

    pre.replaceWith(shell);
    bodyWrap.append(pre);
    shell.append(smartHeader.header, bodyWrap, collapse.footer);
    shell.dataset.previewEnhanced = 'true';
    shell._syncCodePrefs = () => {
      smartHeader.sync();
      applyCollapse();
    };
    requestAnimationFrame(applyCollapse);
  });
}

export function refreshPreviewCodeBlocks(root) {
  if (!root) return;
  for (const shell of root.querySelectorAll('.code-block-shell[data-preview-enhanced="true"]')) {
    shell._syncCodePrefs?.();
  }
}
