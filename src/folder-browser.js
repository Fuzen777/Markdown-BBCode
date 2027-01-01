// ==> Section 1 - Left Folder Browser Controller <==
import { isDialogOpen } from './open-dialogs.js';
import { setButtonIcon, createIcon } from './icons.js';
import { openPopupMenu } from './popup-menu.js';
import { installReorderDrag } from './reorder-drag.js';
import {
  normalizeFolderPath,
  folderPathKey,
  relocatedPath,
  parentDirectory,
  folderLabel,
  pathBreadcrumbs,
  isPathInsideRoot,
  joinPath,
  fileTypeForEntry,
  fileIconName,
  displayFileName,
  validateFileName,
  validateFolderName,
  addRecentFolder,
  togglePinnedFolder,
  reorderPinnedFolders,
  pruneExpandedSiblings,
  pruneDeletedNavigatorState,
} from './folder-browser-model.js';

export class FolderBrowser {
  constructor(elements, backend, callbacks) {
    this.elements = elements;
    this.backend = backend;
    this.callbacks = callbacks;
    this.sidebar = elements['folder-sidebar'];
    this.resizer = elements['folder-resizer'];
    this.toggleButton = elements['files-toggle'];
    this.rootName = elements['folder-root-name'];
    this.switcherButton = elements['folder-root-switcher'];
    this.switcherMenu = elements['folder-switcher-menu'];
    this.breadcrumbsRow = elements['folder-breadcrumbs-row'];
    this.breadcrumbsNav = elements['folder-breadcrumbs'];
    this.upButton = elements['folder-up-btn'];
    this.filterInput = elements['folder-filter'];
    this.filterClearButton = elements['folder-filter-clear'];
    this.showAllButton = elements['folder-show-all'];
    this.noticeBanner = elements['folder-notice'];
    this.treeContainer = elements['folder-tree'];
    this.pinButton = elements['folder-pin-btn'];
    this.revealButton = elements['folder-reveal-btn'];
    this.collapseSiblingsButton = elements['folder-collapse-siblings-btn'];
    this.newFileButton = elements['folder-new-file'];
    this.openFolderButton = elements['folder-open-btn'];
    this.refreshButton = elements['folder-refresh-btn'];
    this.closeButton = elements['folder-close-btn'];

    this.listingCache = new Map();
    this.expandedPaths = new Set();
    this.selectedPath = null;
    this.hoveredPath = null;
    // Folders created this run stay listed while empty, since the tree otherwise hides folders without readable files.
    this.createdFolders = new Set();
    this.filterQuery = '';
    this.searchResults = [];
    this.searchTimer = null;
    this.searchSeq = 0;
    this.loadSeq = 0;
    this.inlineAction = null;
    this.contextMenu = null;
    this.resizeDrag = null;
    this.refreshInFlight = null;
    this.refreshQueued = false;
    this.dirtyWhileHidden = false;
    this.lastFocusRefreshAt = 0;

    this.setupIcons();
    this.bindEvents();
    installReorderDrag(this.treeContainer, '.folder-tree-row[data-is-dir]', (source, row, event, rect = row.getBoundingClientRect()) => {
      const fraction = (event.clientY - rect.top) / rect.height;
      const inside = row.dataset.isDir === 'true' && fraction >= 0.25 && fraction <= 0.75;
      const parent = inside ? row.dataset.path : parentDirectory(row.dataset.path);
      if (!parent || (source.dataset.isDir === 'true' && isPathInsideRoot(parent, source.dataset.path))) return null;
      return { row, parent, position: inside ? 'inside' : fraction < 0.5 ? 'before' : 'after' };
    }, (source, target) => {
      if (this.moving) return;
      this.moving = true;
      this.moveEntry(source.dataset.path, source.dataset.isDir === 'true', target)
        .catch(error => this.showNotice(error?.message || 'Move failed.')).finally(() => { this.moving = false; });
    }, {
      axis: 'y',
      sameGroup: (source, row) => folderPathKey(parentDirectory(source.dataset.path)) === folderPathKey(parentDirectory(row.dataset.path)),
      isChildRow: (parent, row) => parent.dataset.isDir === 'true' && isPathInsideRoot(row.dataset.path, parent.dataset.path),
    });

    const locatePinned = (_source, row, event, rect = row.getBoundingClientRect()) => ({
      row,
      position: event.clientY < rect.top + rect.height / 2 ? 'before' : 'after',
    });
    installReorderDrag(this.switcherMenu, '.folder-switcher-pinned-row[data-pinned-path]', locatePinned, (source, target) => {
      this.reorderPinned(source.dataset.pinnedPath, target.row.dataset.pinnedPath, target.position);
    }, {
      axis: 'y',
      ignoreSelector: '.folder-unpin-mini',
    });
    installReorderDrag(this.treeContainer, '.folder-launch-pinned[data-pinned-path]', locatePinned, (source, target) => {
      this.reorderPinned(source.dataset.pinnedPath, target.row.dataset.pinnedPath, target.position);
    }, {
      axis: 'y',
    });
  }

  state() {
    return this.callbacks.getState();
  }

  setupIcons() {
    const iconButtons = [
      [this.newFileButton, 'add'],
      [this.openFolderButton, 'folder_open'],
      [this.pinButton, 'push_pin'],
      [this.revealButton, 'my_location'],
      [this.collapseSiblingsButton, 'unfold_less'],
      [this.refreshButton, 'refresh'],
      [this.closeButton, 'close'],
      [this.upButton, 'arrow_upward'],
      [this.filterClearButton, 'close'],
    ];
    for (const [button, iconName] of iconButtons) {
      setButtonIcon(button, iconName, undefined, button.title || button.getAttribute('aria-label'));
    }
  }

  bindEvents() {
    this.toggleButton.onclick = () => this.toggle();
    this.closeButton.onclick = () => this.setOpen(false);
    this.openFolderButton.onclick = () => void this.pickAndOpenFolder();
    this.pinButton.onclick = () => this.togglePinCurrent();
    this.revealButton.onclick = () => void this.revealActiveFile();
    if (this.collapseSiblingsButton) {
      this.collapseSiblingsButton.onclick = () => this.callbacks.onSetCollapseSiblings?.(!this.state().collapseSiblings);
    }
    this.refreshButton.onclick = () => void this.refresh();
    this.upButton.onclick = () => void this.climbToParent();
    this.newFileButton.onclick = () => this.beginNewFile();

    this.showAllButton.onclick = async () => {
      const state = this.state();
      state.showAllFolders = !state.showAllFolders;
      this.showAllButton.setAttribute('aria-pressed', String(state.showAllFolders));
      void this.saveState();
      await this.refresh();
    };

    this.switcherButton.onclick = () => this.toggleSwitcherMenu();

    this.filterInput.addEventListener('input', () => {
      this.filterQuery = this.filterInput.value;
      this.filterClearButton.hidden = !this.filterQuery;
      this.scheduleSearch();
    });
    this.filterInput.addEventListener('keydown', event => {
      if (event.key === 'Escape' && this.filterQuery) {
        event.preventDefault();
        event.stopPropagation();
        this.clearFilter();
      }
    });
    this.filterClearButton.onclick = () => {
      this.clearFilter();
      this.filterInput.focus();
    };

    this.treeContainer.addEventListener('keydown', event => this.handleTreeKeydown(event));
    this.treeContainer.addEventListener('pointerover', event => {
      this.hoveredPath = event.target?.closest?.('.folder-tree-row[data-path]')?.dataset.path || null;
    });
    this.treeContainer.addEventListener('pointerleave', () => { this.hoveredPath = null; });

    this.bindResizer();

    this.boundOutside = event => {
      if (this.switcherMenu.classList.contains('reorder-dragging')) return;
      if (!this.switcherMenu.hidden && !this.switcherMenu.contains(event.target) && !this.switcherButton.contains(event.target)) {
        this.closeSwitcherMenu();
      }
    };
    this.boundWindowKey = event => {
      if (event.key === 'Escape' && !this.switcherMenu.hidden && !this.switcherMenu.classList.contains('reorder-dragging')) this.closeSwitcherMenu();
    };
    this.boundHoverRename = event => this.handleHoverRename(event);
    document.addEventListener('pointerdown', this.boundOutside);
    document.addEventListener('keydown', this.boundWindowKey);
    document.addEventListener('keydown', this.boundHoverRename, true);
  }

  bindResizer() {
    const applyWidth = nextWidth => {
      const state = this.state();
      state.width = Math.max(210, Math.min(420, Math.round(nextWidth)));
      if (window.innerWidth > 840 && state.open) {
        this.sidebar.style.width = `${state.width}px`;
      }
    };
    this.resizer.addEventListener('pointerdown', event => {
      if (event.button !== 0 || window.innerWidth <= 840) return;
      event.preventDefault();
      this.resizer.setPointerCapture(event.pointerId);
      this.resizer.classList.add('dragging');
      this.resizeDrag = { pointerId: event.pointerId, startX: event.clientX, startWidth: this.sidebar.getBoundingClientRect().width };
    });
    this.resizer.addEventListener('pointermove', event => {
      if (!this.resizeDrag || event.pointerId !== this.resizeDrag.pointerId) return;
      applyWidth(this.resizeDrag.startWidth + (event.clientX - this.resizeDrag.startX));
    });
    const finishDrag = event => {
      if (!this.resizeDrag || event.pointerId !== this.resizeDrag.pointerId) return;
      if (this.resizer.hasPointerCapture(event.pointerId)) this.resizer.releasePointerCapture(event.pointerId);
      this.resizer.classList.remove('dragging');
      this.resizeDrag = null;
      void this.saveState();
    };
    this.resizer.addEventListener('pointerup', finishDrag);
    this.resizer.addEventListener('pointercancel', finishDrag);
    this.resizer.addEventListener('dblclick', () => {
      applyWidth(236);
      void this.saveState();
    });
    this.resizer.addEventListener('keydown', event => {
      if (window.innerWidth <= 840) return;
      const delta = event.key === 'ArrowRight' ? 16 : event.key === 'ArrowLeft' ? -16 : 0;
      if (!delta) return;
      event.preventDefault();
      applyWidth(this.state().width + delta);
      void this.saveState();
    });
  }

  async saveState() {
    await this.callbacks.persistState?.();
  }

  syncCollapseSiblings() {
    if (!this.collapseSiblingsButton) return;
    this.collapseSiblingsButton.setAttribute('aria-pressed', String(Boolean(this.state().collapseSiblings)));
  }

  applyCollapseSiblings(dirPath) {
    const state = this.state();
    if (!state.collapseSiblings) return;
    if (state.rootPath && folderPathKey(dirPath) === folderPathKey(state.rootPath)) return;
    this.expandedPaths = pruneExpandedSiblings(this.expandedPaths, dirPath);
  }

  async initialize(activePath) {
    this.applyVisibility();
    this.syncCollapseSiblings();
    const state = this.state();
    this.showAllButton.setAttribute('aria-pressed', String(state.showAllFolders));
    if (state.rootPath) {
      await this.openFolder(state.rootPath, { lock: state.rootLocked, persist: false, openSidebar: false });
      if (activePath) await this.onActiveFileChanged(activePath, { persist: false });
    } else if (activePath) {
      await this.onActiveFileChanged(activePath, { persist: false });
    } else {
      this.render();
    }
  }

  applyVisibility() {
    const state = this.state();
    this.sidebar.hidden = !state.open;
    this.resizer.hidden = !state.open;
    this.toggleButton.setAttribute('aria-pressed', String(state.open));
    this.sidebar.style.width = state.open && window.innerWidth > 840 ? `${state.width}px` : '';
  }

  setOpen(open, persist = true) {
    const state = this.state();
    state.open = Boolean(open);
    this.applyVisibility();
    this.closeSwitcherMenu();
    this.closeContextMenu();
    if (persist) void this.saveState();
    if (state.open && this.dirtyWhileHidden && state.rootPath) {
      this.dirtyWhileHidden = false;
      void this.refresh({ background: true });
    }
  }

  toggle() {
    this.setOpen(!this.state().open);
  }

  isPinned(dirPath) {
    const key = folderPathKey(dirPath);
    return Boolean(key) && this.state().pinnedFolders.some(item => folderPathKey(item) === key);
  }

  async openFolder(dirPath, { lock = true, persist = true, openSidebar = false } = {}) {
    const clean = normalizeFolderPath(dirPath);
    if (!clean) return;
    const state = this.state();
    state.rootPath = clean;
    state.rootLocked = Boolean(lock);
    state.recentFolders = addRecentFolder(state.recentFolders, clean);
    this.expandedPaths.clear();
    this.expandedPaths.add(folderPathKey(clean));
    this.inlineAction = null;
    this.dirtyWhileHidden = false;
    this.clearNotice();
    if (openSidebar && !state.open) this.setOpen(true, false);
    this.updateHeaderControls();
    if (persist) void this.saveState();
    await this.loadDirectory(clean, true);
    const { activePath } = this.callbacks.getOpenDocuments();
    if (activePath && isPathInsideRoot(activePath, this.state().rootPath)) {
      await this.expandAncestors(activePath);
      this.selectedPath = activePath;
    }
    if (this.filterQuery.trim()) await this.runSearch();
    else this.render();
  }

  async pickAndOpenFolder() {
    const picked = await this.callbacks.onBrowseFolder?.();
    if (picked) await this.openFolder(picked, { lock: true, openSidebar: true });
  }

  reorderPinned(sourcePath, targetPath, position) {
    const state = this.state();
    state.pinnedFolders = reorderPinnedFolders(state.pinnedFolders, sourcePath, targetPath, position);
    if (!this.switcherMenu.hidden) this.renderSwitcherMenu();
    if (!state.rootPath) this.render();
    void this.saveState();
  }

  togglePinCurrent() {
    const state = this.state();
    if (!state.rootPath) return;
    state.pinnedFolders = togglePinnedFolder(state.pinnedFolders, state.rootPath);
    this.updateHeaderControls();
    if (!this.switcherMenu.hidden) this.renderSwitcherMenu();
    if (!state.rootPath || !this.listingCache.has(folderPathKey(state.rootPath))) this.render();
    void this.saveState();
  }

  async climbToParent() {
    const state = this.state();
    if (!state.rootPath) return;
    const parent = parentDirectory(state.rootPath);
    if (!parent) return;
    await this.openFolder(parent, { lock: true });
  }

  async revealActiveFile() {
    const { activePath } = this.callbacks.getOpenDocuments();
    if (!activePath) return;
    const parent = parentDirectory(activePath);
    if (!parent) return;
    await this.openFolder(parent, { lock: false, openSidebar: true });
    this.selectedPath = activePath;
    this.render();
  }

  async focusFolder(dirPath) {
    const clean = normalizeFolderPath(dirPath);
    if (!clean) return;
    const state = this.state();
    if (!state.open) this.setOpen(true, true);
    if (!state.rootPath) {
      await this.openFolder(parentDirectory(clean) || clean, { lock: false, openSidebar: true });
    } else if (!isPathInsideRoot(clean, state.rootPath)) {
      const nextRoot = state.rootLocked ? clean : (parentDirectory(clean) || clean);
      await this.openFolder(nextRoot, { lock: Boolean(state.rootLocked), openSidebar: true });
    }
    if (isPathInsideRoot(clean, this.state().rootPath)) {
      await this.expandAncestors(clean);
      const key = folderPathKey(clean);
      this.applyCollapseSiblings(clean);
      this.expandedPaths.add(key);
      if (!this.listingCache.has(key)) await this.loadDirectory(clean, false);
      this.selectedPath = clean;
      this.render();
      const row = [...this.treeContainer.querySelectorAll('.folder-tree-row[data-path]')]
        .find(element => folderPathKey(element.dataset.path) === key);
      row?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  async focusFile(filePath) {
    const clean = normalizeFolderPath(filePath);
    if (!clean) return;
    const parent = parentDirectory(clean);
    const state = this.state();
    if (!state.open) this.setOpen(true, true);
    if (!state.rootPath || !isPathInsideRoot(clean, state.rootPath)) {
      if (parent) await this.openFolder(parent, { lock: false, openSidebar: true });
    }
    if (isPathInsideRoot(clean, this.state().rootPath)) {
      if (parent) await this.expandAncestors(clean);
      const key = folderPathKey(clean);
      this.selectedPath = clean;
      this.render();
      const row = [...this.treeContainer.querySelectorAll('.folder-tree-row[data-path]')]
        .find(element => folderPathKey(element.dataset.path) === key);
      row?.scrollIntoView?.({ block: 'nearest' });
    }
  }

  async onActiveFileChanged(filePath, { persist = true } = {}) {
    if (!filePath) {
      this.updateHeaderControls();
      this.render();
      return;
    }
    const cleanFile = normalizeFolderPath(filePath);
    const parent = parentDirectory(cleanFile);
    const state = this.state();
    if (parent) {
      state.recentFolders = addRecentFolder(state.recentFolders, parent);
    }

    if (!state.rootPath || (!state.rootLocked && !isPathInsideRoot(cleanFile, state.rootPath))) {
      if (parent) {
        await this.openFolder(parent, { lock: false, persist, openSidebar: false });
        this.selectedPath = cleanFile;
        this.render();
        return;
      }
    } else if (isPathInsideRoot(cleanFile, state.rootPath) && parent) {
      await this.expandAncestors(cleanFile);
      this.selectedPath = cleanFile;
      if (persist) void this.saveState();
      this.render();
      return;
    }

    this.updateHeaderControls();
    if (persist) void this.saveState();
    this.render();
  }

  async expandAncestors(filePath) {
    const root = this.state().rootPath;
    if (!root || !isPathInsideRoot(filePath, root)) return;
    const chain = [];
    let cursor = parentDirectory(filePath);
    const rootKey = folderPathKey(root);
    while (cursor && isPathInsideRoot(cursor, root)) {
      chain.unshift(cursor);
      if (folderPathKey(cursor) === rootKey) break;
      cursor = parentDirectory(cursor);
    }
    for (const folder of chain) {
      const key = folderPathKey(folder);
      this.applyCollapseSiblings(folder);
      this.expandedPaths.add(key);
      if (!this.listingCache.has(key)) {
        await this.loadDirectory(folder, false);
      }
    }
  }

  listDirectory(dirPath, showAll) {
    return this.backend.listDirectory(dirPath, showAll, [...this.createdFolders]);
  }

  async loadDirectory(dirPath, isRoot = false) {
    const key = folderPathKey(dirPath);
    const seq = ++this.loadSeq;
    try {
      const listing = await this.listDirectory(dirPath, this.state().showAllFolders);
      if (isRoot && seq !== this.loadSeq && folderPathKey(this.state().rootPath) !== key) return null;
      const normalizedRoot = normalizeFolderPath(listing.root || dirPath);
      this.listingCache.set(key, listing);
      const normalizedKey = folderPathKey(normalizedRoot);
      if (normalizedKey !== key) this.listingCache.set(normalizedKey, listing);
      if (isRoot) {
        this.state().rootPath = normalizedRoot;
        this.clearNotice();
      }
      return listing;
    } catch (error) {
      this.listingCache.delete(key);
      if (isRoot) {
        this.showNotice(error?.message || 'Folder could not be loaded.');
      }
      return null;
    }
  }

  async refresh({ background = false } = {}) {
    const root = this.state().rootPath;
    if (!root) {
      if (!background) this.render();
      return;
    }
    if (background && this.inlineAction) return;
    if (this.refreshInFlight) {
      this.refreshQueued = true;
      return this.refreshInFlight;
    }

    const task = (async () => {
      const currentRoot = this.state().rootPath;
      if (!currentRoot) {
        if (!background) this.render();
        return;
      }
      const currentRootKey = folderPathKey(currentRoot);
      const showAll = this.state().showAllFolders;
      const startExpanded = new Set(this.expandedPaths);
      const nextCache = new Map();

      let rootListing;
      try {
        rootListing = await this.listDirectory(currentRoot, showAll);
      } catch (error) {
        if (folderPathKey(this.state().rootPath) !== currentRootKey) return;
        if (background && this.inlineAction) return;
        this.listingCache.delete(currentRootKey);
        this.showNotice(error?.message || 'Folder could not be loaded.');
        this.render();
        return;
      }

      if (folderPathKey(this.state().rootPath) !== currentRootKey) return;
      if (background && this.inlineAction) return;

      const normalizedRoot = normalizeFolderPath(rootListing.root || currentRoot);
      const normalizedRootKey = folderPathKey(normalizedRoot);
      nextCache.set(currentRootKey, rootListing);
      if (normalizedRootKey !== currentRootKey) nextCache.set(normalizedRootKey, rootListing);

      const validExpanded = new Set([currentRootKey, normalizedRootKey]);
      const visitedKeys = new Set([currentRootKey, normalizedRootKey]);
      const queue = [];
      for (const entry of rootListing.entries) {
        if (!entry.isDir) continue;
        const entryKey = folderPathKey(entry.path);
        if (this.expandedPaths.has(entryKey) && !visitedKeys.has(entryKey)) {
          visitedKeys.add(entryKey);
          queue.push({ path: entry.path, key: entryKey });
        }
      }

      while (queue.length) {
        if (folderPathKey(this.state().rootPath) !== currentRootKey) return;
        const { path: dirPath, key: dirKey } = queue.shift();
        let subListing;
        try {
          subListing = await this.listDirectory(dirPath, showAll);
        } catch {
          continue;
        }
        const normalizedSub = normalizeFolderPath(subListing.root || dirPath);
        const normalizedSubKey = folderPathKey(normalizedSub);
        nextCache.set(dirKey, subListing);
        if (normalizedSubKey !== dirKey) nextCache.set(normalizedSubKey, subListing);
        validExpanded.add(dirKey);
        validExpanded.add(normalizedSubKey);
        for (const child of subListing.entries) {
          if (!child.isDir) continue;
          const childKey = folderPathKey(child.path);
          if (this.expandedPaths.has(childKey) && !visitedKeys.has(childKey)) {
            visitedKeys.add(childKey);
            queue.push({ path: child.path, key: childKey });
          }
        }
      }

      if (folderPathKey(this.state().rootPath) !== currentRootKey) return;
      if (background && this.inlineAction) return;

      for (const key of startExpanded) {
        if (!validExpanded.has(key)) this.expandedPaths.delete(key);
      }
      for (const key of this.expandedPaths) {
        if (!startExpanded.has(key) && !nextCache.has(key) && this.listingCache.has(key)) {
          nextCache.set(key, this.listingCache.get(key));
        }
      }

      this.listingCache = nextCache;
      this.state().rootPath = normalizedRoot;
      this.clearNotice();
      if (this.filterQuery.trim()) await this.runSearch();
      else this.render();
    })().finally(() => {
      this.refreshInFlight = null;
      if (this.refreshQueued) {
        this.refreshQueued = false;
        void this.refresh({ background: true });
      }
    });

    this.refreshInFlight = task;
    return task;
  }

  refreshOnWindowFocus() {
    const state = this.state();
    if (!state.rootPath) return;
    if (!state.open) {
      this.dirtyWhileHidden = true;
      return;
    }
    if (this.inlineAction) return;
    const now = Date.now();
    if (now - this.lastFocusRefreshAt < 100) return;
    this.lastFocusRefreshAt = now;
    this.dirtyWhileHidden = false;
    void this.refresh({ background: true });
  }

  clearFilter() {
    this.filterQuery = '';
    this.filterInput.value = '';
    this.filterClearButton.hidden = true;
    this.searchResults = [];
    this.render();
  }

  scheduleSearch() {
    clearTimeout(this.searchTimer);
    if (!this.filterQuery.trim()) {
      this.searchResults = [];
      this.render();
      return;
    }
    this.searchTimer = setTimeout(() => { void this.runSearch(); }, 75);
  }

  async runSearch() {
    const root = this.state().rootPath;
    const query = this.filterQuery.trim();
    if (!root || !query) {
      this.searchResults = [];
      this.render();
      return;
    }
    const seq = ++this.searchSeq;
    try {
      const results = await this.backend.searchDirectory(root, query, 100);
      if (seq !== this.searchSeq) return;
      this.searchResults = Array.isArray(results) ? results : [];
      this.clearNotice();
    } catch (error) {
      if (seq !== this.searchSeq) return;
      this.searchResults = [];
      this.showNotice(error?.message || 'Search could not complete.');
    }
    this.render();
  }

  showNotice(message) {
    this.noticeBanner.textContent = message;
    this.noticeBanner.hidden = false;
  }

  clearNotice() {
    this.noticeBanner.textContent = '';
    this.noticeBanner.hidden = true;
  }

  updateHeaderControls() {
    this.callbacks.onRootShown?.();
    const state = this.state();
    const { activePath } = this.callbacks.getOpenDocuments();
    const hasRoot = Boolean(state.rootPath);
    this.rootName.textContent = hasRoot ? folderLabel(state.rootPath) : 'No Folder Open';
    this.rootName.title = state.rootPath || '';
    const pinned = this.isPinned(state.rootPath);
    this.pinButton.disabled = !hasRoot;
    this.pinButton.setAttribute('aria-pressed', String(pinned));
    this.pinButton.title = pinned ? 'Unpin Folder' : 'Pin Current Folder';
    this.newFileButton.disabled = !hasRoot;
    this.refreshButton.disabled = !hasRoot;
    this.upButton.disabled = !hasRoot || !parentDirectory(state.rootPath);
    this.revealButton.disabled = !activePath;
    this.syncCollapseSiblings();
    this.renderBreadcrumbs();
  }

  renderBreadcrumbs() {
    const root = this.state().rootPath;
    if (!root) {
      this.breadcrumbsRow.hidden = true;
      this.breadcrumbsNav.replaceChildren();
      return;
    }
    this.breadcrumbsRow.hidden = false;
    const crumbs = pathBreadcrumbs(root);
    this.breadcrumbsNav.replaceChildren();
    crumbs.forEach((crumb, index) => {
      if (index > 0) {
        const sep = document.createElement('span');
        sep.className = 'folder-crumb-sep';
        sep.setAttribute('aria-hidden', 'true');
        sep.textContent = '/';
        this.breadcrumbsNav.append(sep);
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'folder-crumb';
      button.textContent = crumb.name;
      button.title = crumb.path;
      if (index === crumbs.length - 1) {
        button.disabled = true;
        button.setAttribute('aria-current', 'page');
      } else {
        button.onclick = () => void this.openFolder(crumb.path, { lock: true });
      }
      this.breadcrumbsNav.append(button);
    });
  }

  toggleSwitcherMenu() {
    if (!this.switcherMenu.hidden) { this.closeSwitcherMenu(); return; }
    this.renderSwitcherMenu();
    this.switcherMenu.hidden = false;
    this.switcherButton.setAttribute('aria-expanded', 'true');
  }

  closeSwitcherMenu() {
    this.switcherMenu.hidden = true;
    this.switcherButton.setAttribute('aria-expanded', 'false');
  }

  renderSwitcherMenu() {
    const state = this.state();
    this.switcherMenu.replaceChildren();
    const pinnedKeys = new Set(state.pinnedFolders.map(folderPathKey));

    const appendHeading = title => {
      const heading = document.createElement('div');
      heading.className = 'block-menu-title';
      heading.textContent = title;
      this.switcherMenu.append(heading);
    };

    const appendFolderChoice = (dirPath, isPinnedItem) => {
      const row = document.createElement('div');
      row.className = isPinnedItem ? 'folder-switcher-item-row folder-switcher-pinned-row' : 'folder-switcher-item-row';
      if (isPinnedItem) row.dataset.pinnedPath = dirPath;
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'block-menu-item block-type-item';
      item.setAttribute('role', 'menuitem');
      item.title = dirPath;
      item.append(createIcon(isPinnedItem ? 'push_pin' : 'folder'), document.createTextNode(folderLabel(dirPath)));
      item.onclick = () => {
        this.closeSwitcherMenu();
        void this.openFolder(dirPath, { lock: true });
      };
      row.append(item);
      if (isPinnedItem) {
        const unpin = document.createElement('button');
        unpin.type = 'button';
        unpin.className = 'folder-unpin-mini';
        unpin.setAttribute('aria-label', `Unpin ${folderLabel(dirPath)}`);
        unpin.title = 'Unpin Folder';
        unpin.textContent = '×';
        unpin.onclick = event => {
          event.stopPropagation();
          state.pinnedFolders = togglePinnedFolder(state.pinnedFolders, dirPath);
          this.updateHeaderControls();
          this.renderSwitcherMenu();
          void this.saveState();
        };
        row.append(unpin);
      }
      this.switcherMenu.append(row);
    };

    if (state.pinnedFolders.length) {
      appendHeading('Pinned Folders');
      for (const pinned of state.pinnedFolders) appendFolderChoice(pinned, true);
    }

    const recentOnly = state.recentFolders.filter(item => !pinnedKeys.has(folderPathKey(item)));
    if (recentOnly.length) {
      appendHeading('Recent Folders');
      for (const recent of recentOnly) appendFolderChoice(recent, false);
    }

    const browse = document.createElement('button');
    browse.type = 'button';
    browse.className = 'block-menu-item block-type-item';
    browse.setAttribute('role', 'menuitem');
    browse.append(createIcon('folder_open'), document.createTextNode('Open Folder…'));
    browse.onclick = () => {
      this.closeSwitcherMenu();
      void this.pickAndOpenFolder();
    };
    this.switcherMenu.append(browse);
  }

  render() {
    this.updateHeaderControls();
    const state = this.state();
    const prevScrollTop = this.treeContainer.scrollTop;
    this.treeContainer.replaceChildren();

    if (!state.rootPath) {
      this.renderEmptyState();
      return;
    }

    if (this.filterQuery.trim()) {
      this.renderSearchResults();
      this.treeContainer.scrollTop = prevScrollTop;
      return;
    }

    const rootKey = folderPathKey(state.rootPath);
    const rootListing = this.listingCache.get(rootKey);
    if (!rootListing) {
      const hint = document.createElement('div');
      hint.className = 'folder-empty-hint';
      hint.textContent = 'Select a folder above or refresh.';
      this.treeContainer.append(hint);
      return;
    }

    this.renderDirectoryChildren(state.rootPath, 0);
    if (!this.treeContainer.children.length) {
      const empty = document.createElement('div');
      empty.className = 'folder-empty-hint';
      empty.textContent = 'No readable .md, .txt, or .bbcode files here.';
      this.treeContainer.append(empty);
    }
    this.treeContainer.scrollTop = prevScrollTop;
  }

  syncOpenDocuments() {
    const { activePath, openPaths } = this.callbacks.getOpenDocuments();
    this.revealButton.disabled = !activePath;
    const activeKey = folderPathKey(activePath);
    const openKeySet = new Set([...openPaths].map(folderPathKey));
    for (const row of this.treeContainer.querySelectorAll('.folder-tree-row[data-path]')) {
      if (row.dataset.isDir === 'true') continue;
      const rowKey = folderPathKey(row.dataset.path);
      const isActive = Boolean(activeKey && rowKey === activeKey);
      const isOpen = openKeySet.has(rowKey);
      row.classList.toggle('active', isActive);
      row.classList.toggle('open', isOpen);
      const slot = row.querySelector('.folder-chevron, .folder-open-slot');
      if (!slot) continue;
      const existingDot = slot.querySelector('.folder-open-dot');
      if (isOpen && !existingDot) {
        const dot = document.createElement('span');
        dot.className = 'folder-open-dot';
        dot.setAttribute('aria-hidden', 'true');
        slot.replaceChildren(dot);
      } else if (!isOpen && existingDot) {
        existingDot.remove();
      }
    }
  }

  renderEmptyState() {
    const state = this.state();
    const wrap = document.createElement('div');
    wrap.className = 'folder-empty-launch';

    const note = document.createElement('p');
    note.className = 'folder-empty-hint';
    note.textContent = 'Open a file or choose a workspace folder to browse mod notes quickly.';
    wrap.append(note);

    const openBtn = document.createElement('button');
    openBtn.type = 'button';
    openBtn.className = 'folder-launch-primary';
    openBtn.textContent = 'Open Folder…';
    openBtn.onclick = () => void this.pickAndOpenFolder();
    wrap.append(openBtn);

    const addGroup = (title, items, pinned = false) => {
      if (!items.length) return;
      const heading = document.createElement('div');
      heading.className = 'folder-launch-heading';
      heading.textContent = title;
      wrap.append(heading);
      for (const dirPath of items) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = pinned ? 'folder-launch-item folder-launch-pinned' : 'folder-launch-item';
        if (pinned) btn.dataset.pinnedPath = dirPath;
        btn.title = dirPath;
        btn.append(createIcon(pinned ? 'push_pin' : 'folder'), document.createTextNode(folderLabel(dirPath)));
        btn.onclick = () => void this.openFolder(dirPath, { lock: true });
        wrap.append(btn);
      }
    };

    addGroup('Pinned Folders', state.pinnedFolders, true);
    const pinnedKeys = new Set(state.pinnedFolders.map(folderPathKey));
    addGroup('Recent Folders', state.recentFolders.filter(item => !pinnedKeys.has(folderPathKey(item))), false);

    this.treeContainer.append(wrap);
  }

  renderSearchResults() {
    const root = this.state().rootPath;
    if (!this.searchResults.length) {
      const empty = document.createElement('div');
      empty.className = 'folder-empty-hint';
      empty.textContent = `No matches for "${this.filterQuery.trim()}".`;
      this.treeContainer.append(empty);
      return;
    }
    const { activePath, openPaths } = this.callbacks.getOpenDocuments();
    const activeKey = folderPathKey(activePath);
    const openKeySet = new Set([...openPaths].map(folderPathKey));
    const rootPrefixLength = root ? normalizeFolderPath(root).length + (normalizeFolderPath(root).endsWith('\\') ? 0 : 1) : 0;

    for (const entry of this.searchResults) {
      const entryKey = folderPathKey(entry.path);
      if (this.inlineAction?.mode === 'rename' && folderPathKey(this.inlineAction.path) === entryKey) {
        this.treeContainer.append(this.buildInlineRenameRow(entry, 0));
        continue;
      }
      const isOpen = openKeySet.has(entryKey);
      const fileType = fileTypeForEntry(entry);
      const row = document.createElement('div');
      row.className = 'folder-tree-row folder-search-row';
      row.setAttribute('role', 'treeitem');
      row.dataset.path = entry.path;
      row.dataset.fileType = fileType;
      row.classList.toggle('active', activeKey === entryKey);
      row.classList.toggle('selected', folderPathKey(this.selectedPath) === entryKey);
      row.classList.toggle('open', isOpen);

      const slot = document.createElement('span');
      slot.className = 'folder-open-slot';
      slot.setAttribute('aria-hidden', 'true');
      if (isOpen) {
        const dot = document.createElement('span');
        dot.className = 'folder-open-dot';
        dot.setAttribute('aria-hidden', 'true');
        slot.append(dot);
      }
      row.append(slot);

      const icon = createIcon(fileIconName(entry));
      icon.classList.add('folder-type-icon', `folder-type-${fileType}`);
      row.append(icon);

      const meta = document.createElement('div');
      meta.className = 'folder-search-meta';
      const title = document.createElement('span');
      title.className = 'folder-entry-name';
      title.textContent = displayFileName(entry.name, { isDir: false });
      title.title = entry.path;
      const rel = document.createElement('span');
      rel.className = 'folder-search-rel';
      rel.textContent = normalizeFolderPath(entry.path).slice(rootPrefixLength);
      meta.append(title, rel);
      row.append(meta);
      if (entry.kind === 'bbcode') {
        const badge = document.createElement('span');
        badge.className = 'folder-badge-import';
        badge.textContent = 'Import';
        row.append(badge);
      }
      this.bindRowOpen(row, entry);
      row.oncontextmenu = event => {
        event.preventDefault();
        this.selectedPath = entry.path;
        this.openItemContextMenu(event.clientX, event.clientY, entry);
      };
      this.treeContainer.append(row);
    }
  }

  renderDirectoryChildren(dirPath, depth) {
    const dirKey = folderPathKey(dirPath);
    const listing = this.listingCache.get(dirKey);
    if (!listing) return;
    const { activePath, openPaths } = this.callbacks.getOpenDocuments();
    const activeKey = folderPathKey(activePath);
    const openKeySet = new Set([...openPaths].map(folderPathKey));

    if (this.inlineAction?.mode === 'new-file' && folderPathKey(this.inlineAction.parentDir) === dirKey) {
      this.treeContainer.append(this.buildInlineNewFileRow(dirPath, depth));
    }
    if (this.inlineAction?.mode === 'new-folder' && folderPathKey(this.inlineAction.parentDir) === dirKey) {
      this.treeContainer.append(this.buildInlineNewFolderRow(dirPath, depth));
    }

    for (const entry of this.orderedEntries(dirPath, listing.entries)) {
      const entryKey = folderPathKey(entry.path);
      if (this.inlineAction?.mode === 'rename' && folderPathKey(this.inlineAction.path) === entryKey) {
        this.treeContainer.append(this.buildInlineRenameRow(entry, depth));
        continue;
      }

      const fileType = fileTypeForEntry(entry);
      const isOpen = !entry.isDir && openKeySet.has(entryKey);
      const row = document.createElement('div');
      row.className = 'folder-tree-row';
      row.setAttribute('role', 'treeitem');
      row.dataset.path = entry.path;
      row.dataset.isDir = String(Boolean(entry.isDir));
      row.dataset.fileType = fileType;
      row.style.paddingLeft = `${8 + depth * 14}px`;

      const isExpanded = Boolean(entry.isDir && this.expandedPaths.has(entryKey));
      if (entry.isDir) row.setAttribute('aria-expanded', String(isExpanded));
      row.classList.toggle('active', !entry.isDir && activeKey === entryKey);
      row.classList.toggle('selected', folderPathKey(this.selectedPath) === entryKey);
      row.classList.toggle('open', isOpen);

      const chevron = document.createElement('span');
      chevron.className = 'folder-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      if (entry.isDir) {
        chevron.textContent = isExpanded ? '▾' : '▸';
      } else if (isOpen) {
        const dot = document.createElement('span');
        dot.className = 'folder-open-dot';
        dot.setAttribute('aria-hidden', 'true');
        chevron.append(dot);
      }
      row.append(chevron);

      const icon = createIcon(fileIconName(entry, { expanded: isExpanded }));
      icon.classList.add('folder-type-icon', `folder-type-${fileType}`);
      row.append(icon);

      const label = document.createElement('span');
      label.className = 'folder-entry-name';
      label.textContent = displayFileName(entry.name, { isDir: Boolean(entry.isDir) });
      label.title = entry.path;
      row.append(label);

      if (!entry.isDir && entry.kind === 'bbcode') {
        const badge = document.createElement('span');
        badge.className = 'folder-badge-import';
        badge.textContent = 'Import';
        row.append(badge);
      }

      this.bindRowOpen(row, entry);
      row.oncontextmenu = event => {
        event.preventDefault();
        this.selectedPath = entry.path;
        this.render();
        this.openItemContextMenu(event.clientX, event.clientY, entry);
      };

      this.treeContainer.append(row);
      if (entry.isDir && isExpanded) {
        this.renderDirectoryChildren(entry.path, depth + 1);
      }
    }
  }

  bindRowOpen(row, entry) {
    const open = ({ replaceCurrent = false, preview = false, promote = false } = {}) => {
      this.selectedPath = entry.path;
      if (entry.isDir) void this.toggleDirectory(entry.path);
      else void this.callbacks.onOpenFile?.(entry.path, { forceImport: entry.kind === 'bbcode', knownKind: entry.kind, replaceCurrent, preview, promote });
    };
    row.onclick = () => open({ replaceCurrent: true, preview: true });
    if (!entry.isDir) {
      row.ondblclick = () => open({ replaceCurrent: false, preview: false, promote: true });
      row.onmousedown = event => { if (event.button === 1) event.preventDefault(); };
      row.onauxclick = event => { if (event.button === 1) { event.preventDefault(); open({ replaceCurrent: false, preview: false }); } };
    }
  }

  orderedEntries(parent, entries) {
    const order = this.state().manualOrder?.[folderPathKey(parent)];
    if (!order) return entries;
    const ranks = new Map(order.map((name, index) => [name, index]));
    return [...entries].sort((a, b) => (ranks.get(a.name.toLowerCase()) ?? Infinity) - (ranks.get(b.name.toLowerCase()) ?? Infinity));
  }

  async moveEntry(path, isDir, { parent, position, row }) {
    const state = this.state();
    const parentKey = folderPathKey(parent);
    const oldParent = folderPathKey(parentDirectory(path));
    const name = folderLabel(path).toLowerCase();
    const targetName = folderLabel(row.dataset.path).toLowerCase();
    const orders = state.manualOrder ??= {};
    const listing = this.listingCache.get(parentKey) || await this.listDirectory(parent, state.showAllFolders);
    const order = [...new Set([...(orders[parentKey] || []), ...listing.entries.map(entry => entry.name.toLowerCase())])].filter(item => item !== name);
    const index = position === 'inside' ? order.length : order.indexOf(targetName);
    if (index < 0) return;
    order.splice(index + Number(position === 'after'), 0, name);
    if (parentKey !== oldParent) {
      if (isDir && isPathInsideRoot(parent, path)) return;
      await this.callbacks.beforeMove?.(path, isDir);
      const moved = await this.backend.renamePath(path, joinPath(parent, folderLabel(path)));
      this.remapNavigatorPath(path, moved);
      this.callbacks.onRenamed?.(path, moved, isDir);
      this.selectedPath = moved;
      this.expandedPaths.add(parentKey);
    }
    orders[parentKey] = order;
    await this.saveState();
    await this.refresh();
  }

  remapNavigatorPath(oldPath, newPath) {
    const state = this.state();
    const orders = state.manualOrder ??= {};
    const remap = path => relocatedPath(path, oldPath, newPath, true);
    for (const key of Object.keys(orders)) {
      if (!isPathInsideRoot(key, oldPath)) continue;
      const order = orders[key];
      delete orders[key];
      orders[folderPathKey(remap(key))] = order;
    }
    const parent = folderPathKey(parentDirectory(oldPath));
    if (orders[parent]) {
      const oldName = folderLabel(oldPath).toLowerCase();
      orders[parent] = parent === folderPathKey(parentDirectory(newPath))
        ? orders[parent].map(name => name === oldName ? folderLabel(newPath).toLowerCase() : name)
        : orders[parent].filter(name => name !== oldName);
    }
    this.createdFolders = new Set([...this.createdFolders].map(remap));
    state.pinnedFolders = state.pinnedFolders.map(remap);
    state.recentFolders = state.recentFolders.map(remap);
    this.expandedPaths = new Set([...this.expandedPaths].map(path => folderPathKey(remap(path))));
  }

  async toggleDirectory(dirPath) {
    const key = folderPathKey(dirPath);
    if (this.expandedPaths.has(key)) {
      this.expandedPaths.delete(key);
      this.render();
      return;
    }
    this.applyCollapseSiblings(dirPath);
    this.expandedPaths.add(key);
    if (!this.listingCache.has(key)) {
      await this.loadDirectory(dirPath, false);
    }
    this.render();
  }

  resolveNewFileDirectory() {
    const state = this.state();
    if (!state.rootPath) return null;
    if (this.selectedPath) {
      const selectedKey = folderPathKey(this.selectedPath);
      const selectedRow = [...this.treeContainer.querySelectorAll('.folder-tree-row')].find(el => folderPathKey(el.dataset.path) === selectedKey);
      if (selectedRow?.dataset.isDir === 'true') return normalizeFolderPath(this.selectedPath);
      const parent = parentDirectory(this.selectedPath);
      if (parent && isPathInsideRoot(parent, state.rootPath)) return parent;
    }
    return state.rootPath;
  }

  async beginNewFile(targetDir = null) {
    const parentDir = normalizeFolderPath(targetDir || this.resolveNewFileDirectory());
    if (!parentDir) return;
    if (this.filterQuery) this.clearFilter();
    this.expandedPaths.add(folderPathKey(parentDir));
    if (!this.listingCache.has(folderPathKey(parentDir))) {
      await this.loadDirectory(parentDir, false);
    }
    this.inlineAction = { mode: 'new-file', parentDir };
    this.render();
  }

  buildInlineNewFileRow(parentDir, depth) {
    return this.buildInlineInputRow({
      iconName: 'file_markdown',
      initialValue: '',
      placeholder: 'notes.md',
      ariaLabel: 'New File Name',
      depth,
      selectStem: false,
      onCommit: async rawName => {
        const filename = validateFileName(rawName, '.md');
        const targetPath = joinPath(parentDir, filename);
        const snapshot = await this.backend.createFile(targetPath, '');
        this.inlineAction = null;
        this.clearNotice();
        await this.loadDirectory(parentDir, folderPathKey(parentDir) === folderPathKey(this.state().rootPath));
        this.selectedPath = snapshot.path;
        await this.callbacks.onOpenFile?.(snapshot.path, { forceImport: false });
      },
    });
  }

  async beginNewFolder(parentDir) {
    const targetDir = normalizeFolderPath(parentDir);
    if (!targetDir) return;
    if (this.filterQuery) this.clearFilter();
    this.expandedPaths.add(folderPathKey(targetDir));
    if (!this.listingCache.has(folderPathKey(targetDir))) {
      await this.loadDirectory(targetDir, false);
    }
    this.inlineAction = { mode: 'new-folder', parentDir: targetDir };
    this.render();
  }

  buildInlineNewFolderRow(parentDir, depth) {
    return this.buildInlineInputRow({
      iconName: 'folder',
      initialValue: '',
      placeholder: 'New Folder',
      ariaLabel: 'New Folder Name',
      depth,
      selectStem: false,
      onCommit: async rawName => {
        const folderName = validateFolderName(rawName);
        const createdPath = await this.backend.createDirectory(joinPath(parentDir, folderName));
        this.createdFolders.add(normalizeFolderPath(createdPath));
        this.inlineAction = null;
        this.clearNotice();
        this.expandedPaths.add(folderPathKey(parentDir));
        this.selectedPath = createdPath;
        await this.refresh();
      },
    });
  }

  beginRename(entry) {
    if (!entry?.path) return;
    this.inlineAction = { mode: 'rename', path: entry.path, isDir: Boolean(entry.isDir) };
    this.render();
  }

  buildInlineRenameRow(entry, depth) {
    const defaultExtension = entry.name.match(/\.(md|markdown|mdbbcode|txt)$/i)?.[0] || '.md';
    return this.buildInlineInputRow({
      iconName: fileIconName(entry),
      initialValue: entry.name,
      placeholder: entry.name,
      ariaLabel: `Rename ${entry.name}`,
      depth,
      selectStem: !entry.isDir,
      onCommit: async rawName => {
        const trimmed = String(rawName ?? '').trim();
        if (!trimmed || trimmed === entry.name) { this.inlineAction = null; this.render(); return; }
        let nextName = trimmed;
        if (entry.isDir) {
          nextName = validateFolderName(trimmed);
        } else {
          nextName = validateFileName(trimmed, defaultExtension);
        }
        const parentDir = parentDirectory(entry.path);
        const targetPath = joinPath(parentDir, nextName);
        const actualNewPath = await this.backend.renamePath(entry.path, targetPath);
        this.remapNavigatorPath(entry.path, actualNewPath);
        this.inlineAction = null;
        this.clearNotice();
        this.callbacks.onRenamed?.(entry.path, actualNewPath, Boolean(entry.isDir));
        await this.refresh();
      },
    });
  }

  buildInlineInputRow({ iconName, initialValue, placeholder, ariaLabel, depth, selectStem, onCommit }) {
    const row = document.createElement('div');
    row.className = 'folder-tree-row folder-inline-row';
    row.style.paddingLeft = `${8 + depth * 14}px`;
    row.append(createIcon(iconName));
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'folder-inline-input';
    input.value = initialValue;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', ariaLabel);
    input.spellcheck = false;

    let settled = false;
    const cancel = () => {
      if (settled) return;
      settled = true;
      this.inlineAction = null;
      this.clearNotice();
      this.render();
    };
    const commit = async () => {
      if (settled) return;
      if (!input.value.trim()) { cancel(); return; }
      try {
        settled = true;
        await onCommit(input.value);
      } catch (error) {
        settled = false;
        this.showNotice(error?.message || 'Action failed.');
        input.focus();
        input.select();
      }
    };

    input.onkeydown = event => {
      if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void commit(); }
      else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
    };
    input.onblur = () => { setTimeout(() => { if (!settled) cancel(); }, 80); };

    row.append(input);
    queueMicrotask(() => {
      if (!input.isConnected) return;
      input.focus();
      if (selectStem && initialValue.includes('.')) {
        input.setSelectionRange(0, initialValue.lastIndexOf('.'));
      } else {
        input.select();
      }
    });
    return row;
  }

  handleTreeKeydown(event) {
    if (event.target?.matches?.('input')) return;
    const rows = [...this.treeContainer.querySelectorAll('.folder-tree-row[data-path]')];
    if (!rows.length) return;
    const selectedKey = folderPathKey(this.selectedPath);
    let idx = rows.findIndex(el => folderPathKey(el.dataset.path) === selectedKey);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      idx = Math.min(rows.length - 1, idx + 1);
      this.selectedPath = rows[idx].dataset.path;
      this.render();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      idx = Math.max(0, idx < 0 ? 0 : idx - 1);
      this.selectedPath = rows[idx].dataset.path;
      this.render();
    } else if (event.key === 'Enter' && idx >= 0) {
      event.preventDefault();
      rows[idx].click();
    } else if (event.key === 'ArrowRight' && idx >= 0 && rows[idx].dataset.isDir === 'true') {
      event.preventDefault();
      const path = rows[idx].dataset.path;
      if (!this.expandedPaths.has(folderPathKey(path))) void this.toggleDirectory(path);
    } else if (event.key === 'ArrowLeft' && idx >= 0 && rows[idx].dataset.isDir === 'true') {
      event.preventDefault();
      const path = rows[idx].dataset.path;
      if (this.expandedPaths.has(folderPathKey(path))) void this.toggleDirectory(path);
    } else if (event.key === 'F2' && idx >= 0) {
      event.preventDefault();
      const targetPath = rows[idx].dataset.path;
      const entry = this.findEntryByPath(targetPath);
      if (entry) this.beginRename(entry);
    } else if (event.key === 'Delete' && !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey && idx >= 0) {
      event.preventDefault();
      event.stopPropagation();
      const targetPath = rows[idx].dataset.path;
      const entry = this.findEntryByPath(targetPath);
      if (entry) void this.deleteEntry(entry);
    }
  }

  // F2 renames the hovered navigator row from anywhere in the app. Text fields other than the Source editor and the navigator filter, and open dialogs, keep their own F2.
  handleHoverRename(event) {
    if (event.key !== 'F2' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || !this.hoveredPath) return;
    const target = event.target instanceof Element ? event.target : null;
    const ownField = target === this.filterInput;
    if ((!ownField && target?.matches('input, select, textarea')) || isDialogOpen()) return;
    const hoveredKey = folderPathKey(this.hoveredPath);
    const rowStillShown = [...this.treeContainer.querySelectorAll('.folder-tree-row[data-path]')]
      .some(row => folderPathKey(row.dataset.path) === hoveredKey);
    const entry = rowStillShown ? this.findEntryByPath(this.hoveredPath) : null;
    if (!entry) return;
    event.preventDefault();
    event.stopPropagation();
    this.selectedPath = entry.path;
    this.beginRename(entry);
  }

  findEntryByPath(targetPath) {
    const targetKey = folderPathKey(targetPath);
    for (const listing of this.listingCache.values()) {
      const hit = listing.entries.find(item => folderPathKey(item.path) === targetKey);
      if (hit) return hit;
    }
    return this.searchResults.find(item => folderPathKey(item.path) === targetKey) || null;
  }

  async deleteEntry(entry) {
    if (!entry?.path || this.deleting) return;
    const isDir = Boolean(entry.isDir);
    if (isDir) {
      const confirmed = await this.callbacks.confirmDeleteFolder?.(entry.path);
      if (!confirmed) return;
    }
    this.deleting = true;
    try {
      const deletedPath = await this.backend.deletePath(entry.path);
      const target = deletedPath || entry.path;
      const targetKey = folderPathKey(target);
      const matchesDeleted = candidate => {
        const key = folderPathKey(candidate);
        return Boolean(key) && (key === targetKey || (isDir && isPathInsideRoot(key, targetKey)));
      };
      const state = this.state();
      pruneDeletedNavigatorState(state, target, isDir);
      this.createdFolders = new Set([...this.createdFolders].filter(path => !matchesDeleted(path)));
      this.expandedPaths = new Set([...this.expandedPaths].filter(key => !matchesDeleted(key)));
      for (const cacheKey of [...this.listingCache.keys()]) {
        if (matchesDeleted(cacheKey)) this.listingCache.delete(cacheKey);
      }
      if (this.selectedPath && matchesDeleted(this.selectedPath)) this.selectedPath = null;
      if (state.rootPath && matchesDeleted(state.rootPath)) {
        const nextRoot = parentDirectory(target);
        state.rootPath = nextRoot || null;
        state.rootLocked = false;
        if (state.rootPath) this.expandedPaths.add(folderPathKey(state.rootPath));
      }
      await this.callbacks.onDeleted?.(target, isDir);
      await this.saveState();
      if (state.rootPath) await this.refresh();
      else this.render();
    } catch (error) {
      this.showNotice(error?.message || 'Could not delete item.');
    } finally {
      this.deleting = false;
    }
  }

  closeContextMenu() {
    this.contextMenu?.close();
    this.contextMenu = null;
  }

  openItemContextMenu(clientX, clientY, entry) {
    const items = [];
    const addOption = (icon, label, action) => items.push({ icon, label, action });

    if (entry.isDir) {
      const expanded = this.expandedPaths.has(folderPathKey(entry.path));
      addOption('folder', expanded ? 'Collapse' : 'Expand', () => this.toggleDirectory(entry.path));
      addOption('folder_open', 'Open As Root', () => this.openFolder(entry.path, { lock: true }));
      addOption('push_pin', this.isPinned(entry.path) ? 'Unpin Folder' : 'Pin Folder', () => {
        const state = this.state();
        state.pinnedFolders = togglePinnedFolder(state.pinnedFolders, entry.path);
        this.updateHeaderControls();
        void this.saveState();
      });
      addOption('add', 'New File Here', () => this.beginNewFile(entry.path));
      addOption('create_new_folder', 'New Folder Here', () => this.beginNewFolder(entry.path));
      addOption('edit', 'Rename', () => this.beginRename(entry));
    } else {
      addOption(
        entry.kind === 'bbcode' ? 'file_open' : fileIconName(entry),
        entry.kind === 'bbcode' ? 'Import BBCode' : 'Open',
        () => this.callbacks.onOpenFile?.(entry.path, { forceImport: entry.kind === 'bbcode', knownKind: entry.kind, preview: false, promote: true }),
      );
      if (this.callbacks.onOpenInOtherPane) {
        addOption(
          'split_right',
          this.callbacks.isSplitOpen?.() ? 'Open In Other Pane' : 'Open In Right Pane',
          () => this.callbacks.onOpenInOtherPane?.(entry.path, { forceImport: entry.kind === 'bbcode', knownKind: entry.kind }),
        );
      }
      if (entry.kind === 'txt') {
        addOption('file_open', 'Import As BBCode', () => this.callbacks.onOpenFile?.(entry.path, { forceImport: true, knownKind: entry.kind, explicitReimport: true }));
      }
      addOption('add', 'New File In Folder', () => this.beginNewFile(parentDirectory(entry.path)));
      addOption('create_new_folder', 'New Folder In Folder', () => this.beginNewFolder(parentDirectory(entry.path)));
      addOption('edit', 'Rename', () => this.beginRename(entry));
    }

    addOption('open_in_new', 'Reveal In Explorer', async () => {
      try { await this.backend.revealInExplorer(entry.path); }
      catch (error) { this.showNotice(error?.message || 'Could not reveal item.'); }
    });
    addOption('content_copy', 'Copy Path', () => navigator.clipboard?.writeText(normalizeFolderPath(entry.path)).catch(() => {}));
    items.push('divider', { icon: 'delete', label: 'Delete', danger: true, action: () => this.deleteEntry(entry) });

    this.contextMenu = openPopupMenu(clientX, clientY, items, { className: 'folder-context-menu' });
  }
}
