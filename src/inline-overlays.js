// ==> Section 1 - Inline Link And Image Overlays <==
import { setButtonIcon } from './icons.js';
import { loadImageViaProxy, reloadImageSafely } from './image-loader.js';
import { createLinkExcerptController, LINK_HIDE_DELAY_MS } from './link-preview-card.js';
import { parseImageWidth } from './image-resize-model.js';
import { createImageResizeHandles } from './image-resize-ui.js';
import { isFormatFeatureVisible } from './format-capabilities.js';

const isLocalHref = href => Boolean(href) && !/^(?:https?:\/\/|mailto:|#)/i.test(href);
const isFolderHref = href => isLocalHref(href) && href.split(/[?#]/)[0].endsWith('/');

export class InlineOverlays {
  constructor(editor, host, callbacks = {}) {
    this.editor = editor;
    this.host = host;
    this.callbacks = callbacks;
    this.hoveredLink = null;
    this.activeLinkData = null;
    this.lastLinkAnchorRect = null;
    this.hoveredImage = null;
    this.activeImagePos = null;
    this.linkHideTimer = null;
    this.imageHideTimer = null;

    this.linkPopover = this.createLinkPopover();
    this.imageOverlay = this.createImageOverlay();
    document.body.append(this.linkPopover, this.imageOverlay);

    this.boundMove = event => this.pointerMove(event);
    this.boundScroll = () => this.update();
    this.boundTransaction = ({ transaction } = {}) => {
      if (transaction?.docChanged) this.scanImages();
      this.update();
    };
    this.boundKey = event => {
      if (event.key === 'Escape') {
        this.hoveredImage = null;
        this.hoveredLink = null;
        this.hideAll();
      }
    };
    this.boundMediaError = event => {
      const target = event.target;
      if (target?.tagName === 'IMG' && !target.classList.contains('ProseMirror-separator')) {
        this.handleBrokenImage(target);
      }
    };
    this.boundMediaLoad = event => {
      const target = event.target;
      if (target?.tagName === 'IMG' && !target.classList.contains('ProseMirror-separator')) {
        delete target.dataset.broken;
        if (this.hoveredImage === target) this.updateImageOverlay();
      }
    };
    this.boundDblClick = event => {
      const rawImg = event.target?.closest?.('.tiptap img');
      if (!rawImg || rawImg.classList.contains('ProseMirror-separator')) return;
      const pos = this.findImagePos(rawImg);
      if (typeof pos !== 'number') return;
      event.preventDefault();
      event.stopPropagation();
      const idx = this.imageDocumentIndex(pos);
      if (idx >= 0) this.callbacks.onOpenImageLightbox?.(idx);
    };

    document.addEventListener('pointermove', this.boundMove);
    host.addEventListener('scroll', this.boundScroll);
    window.addEventListener('resize', this.boundScroll);
    document.addEventListener('keydown', this.boundKey, true);
    host.addEventListener('error', this.boundMediaError, true);
    host.addEventListener('load', this.boundMediaLoad, true);
    host.addEventListener('dblclick', this.boundDblClick);
    this.resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.update()) : null;
    this.resizeObserver?.observe(host);
    editor.on('transaction', this.boundTransaction);
    this.scanImages();
  }

  createLinkPopover() {
    const popover = document.createElement('div');
    popover.className = 'link-popover';
    popover.setAttribute('role', 'toolbar');
    popover.setAttribute('aria-label', 'Link Actions');
    popover.hidden = true;

    const actionsRow = document.createElement('div');
    actionsRow.className = 'link-popover-actions';

    this.linkUrlLabel = document.createElement('span');
    this.linkUrlLabel.className = 'link-popover-url';

    const makeBtn = (icon, label, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      setButtonIcon(button, icon, label);
      button.onmousedown = event => event.preventDefault();
      button.onclick = action;
      return button;
    };

    const openActiveLink = (rect) => {
      const data = this.activeLinkData;
      if (!data?.href) return;
      const coords = rect ? { x: rect.left, y: rect.bottom + 4 } : {};
      if (data.isWiki) this.callbacks.onOpenLocalLink?.(data.href, { ...coords, isWiki: true });
      else this.callbacks.onOpenUrl?.(data.href, coords);
    };

    this.linkOpenBtn = makeBtn('open_in_new', 'Open Link', () => {
      openActiveLink(this.linkOpenBtn.getBoundingClientRect());
    });
    this.linkRevealBtn = makeBtn('folder_open', 'Reveal In Explorer', () => {
      const data = this.activeLinkData;
      if (data?.href) this.callbacks.onRevealLocalLink?.(data.href, { isWiki: Boolean(data.isWiki) });
    });
    this.linkCopyBtn = makeBtn('content_copy', 'Copy Link URL', () => {
      if (this.activeLinkData?.href) navigator.clipboard?.writeText(this.activeLinkData.href).catch(() => {});
    });
    this.linkEditBtn = makeBtn('edit', 'Edit Link', () => {
      const data = this.activeLinkData;
      if (!data || data.isWiki) return;
      this.selectLinkData(data);
      this.callbacks.onEditLink?.(data.href);
    });
    this.linkUnlinkBtn = makeBtn('link_off', 'Unlink', () => {
      const data = this.activeLinkData;
      if (!data || data.isWiki) return;
      this.selectLinkData(data);
      this.editor.chain().focus().extendMarkRange('link').unsetLink().run();
      this.hideLink();
    });

    actionsRow.append(this.linkUrlLabel, this.linkOpenBtn, this.linkRevealBtn, this.linkCopyBtn, this.linkEditBtn, this.linkUnlinkBtn);
    popover.append(actionsRow);
    this.linkExcerpt = createLinkExcerptController(popover, {
      loadPreview: (target, options) => this.callbacks.loadLocalLinkPreview?.(target, options),
      onReposition: () => {
        if (this.lastLinkAnchorRect && !this.linkPopover.hidden) {
          this.positionLinkPopover(this.lastLinkAnchorRect, this.host.getBoundingClientRect());
        }
      },
      onOpenTarget: () => openActiveLink(this.linkOpenBtn.getBoundingClientRect()),
    });
    popover.addEventListener('pointerenter', () => clearTimeout(this.linkHideTimer));
    popover.addEventListener('pointerleave', () => this.scheduleHideLink());
    return popover;
  }

  createImageOverlay() {
    const pill = document.createElement('div');
    pill.className = 'image-pill';
    pill.setAttribute('role', 'toolbar');
    pill.setAttribute('aria-label', 'Image Actions');
    pill.hidden = true;

    this.imageStatus = document.createElement('span');
    this.imageStatus.className = 'image-pill-status';

    const makeBtn = (icon, label, action) => {
      const button = document.createElement('button');
      button.type = 'button';
      setButtonIcon(button, icon, label);
      button.onmousedown = event => event.preventDefault();
      button.onclick = action;
      return button;
    };

    this.imageRetryBtn = makeBtn('refresh', 'Retry Image', () => {
      if (typeof this.activeImagePos !== 'number') return;
      const node = this.editor.state.doc.nodeAt(this.activeImagePos);
      if (!node || node.type.name !== 'image') return;
      const dom = this.editor.view.nodeDOM(this.activeImagePos);
      const img = this.hoveredImage?.isConnected ? this.hoveredImage : (dom instanceof Element ? (dom.tagName === 'IMG' ? dom : dom.querySelector('img')) : null);
      if (!img || !node.attrs.src) return;
      void reloadImageSafely(img, node.attrs.src, {
        fetchRemoteImage: this.callbacks.fetchRemoteImage,
        onDone: () => this.updateImageOverlay(),
      });
      this.updateImageOverlay();
    });
    this.imageRetryBtn.hidden = true;
    this.imageAlignLeftBtn = makeBtn('format_align_left', 'Align Left', () => this.setImageAlignment('left'));
    this.imageAlignCenterBtn = makeBtn('format_align_center', 'Align Center', () => this.setImageAlignment('center'));
    this.imageAlignRightBtn = makeBtn('format_align_right', 'Align Right', () => this.setImageAlignment('right'));
    this.imageZoomBtn = makeBtn('zoom_in', 'Zoom Image', () => {
      if (typeof this.activeImagePos !== 'number') return;
      const idx = this.imageDocumentIndex(this.activeImagePos);
      if (idx >= 0) this.callbacks.onOpenImageLightbox?.(idx);
    });
    this.imageResetSizeBtn = makeBtn('restart_alt', 'Reset Image Size', () => {
      if (typeof this.activeImagePos !== 'number' || !this.editor.isEditable) return;
      const pos = this.activeImagePos;
      const node = this.editor.state.doc.nodeAt(pos);
      if (!node || node.type.name !== 'image') return;
      this.editor.view.dispatch(
        this.editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width: null }),
      );
      this.refreshHoveredImageAt(pos);
      this.updateImageOverlay();
    });
    this.imageResetSizeBtn.hidden = true;
    this.imageEditBtn = makeBtn('edit', 'Edit Image', () => {
      if (typeof this.activeImagePos !== 'number') return;
      const node = this.editor.state.doc.nodeAt(this.activeImagePos);
      if (!node || node.type.name !== 'image') return;
      this.callbacks.onEditImage?.({
        pos: this.activeImagePos,
        src: node.attrs.src || '',
        alt: node.attrs.alt || '',
      });
    });
    this.imageCopyBtn = makeBtn('content_copy', 'Copy Image URL', () => {
      if (typeof this.activeImagePos !== 'number') return;
      const node = this.editor.state.doc.nodeAt(this.activeImagePos);
      if (node?.attrs.src) navigator.clipboard?.writeText(node.attrs.src).catch(() => {});
    });
    this.imageDeleteBtn = makeBtn('delete', 'Delete Image', () => {
      if (typeof this.activeImagePos !== 'number' || !this.editor.isEditable) return;
      const node = this.editor.state.doc.nodeAt(this.activeImagePos);
      if (!node || node.type.name !== 'image') return;
      this.editor.view.dispatch(this.editor.state.tr.delete(this.activeImagePos, this.activeImagePos + node.nodeSize));
      this.hideImage();
      this.editor.commands.focus();
    });

    const alignDivider = document.createElement('span');
    alignDivider.className = 'image-pill-divider';
    pill.append(
      this.imageStatus,
      this.imageRetryBtn,
      alignDivider,
      this.imageAlignLeftBtn,
      this.imageAlignCenterBtn,
      this.imageAlignRightBtn,
      this.imageZoomBtn,
      this.imageResetSizeBtn,
      this.imageEditBtn,
      this.imageCopyBtn,
      this.imageDeleteBtn,
    );
    pill.addEventListener('pointerenter', () => clearTimeout(this.imageHideTimer));
    pill.addEventListener('pointerleave', () => this.scheduleHideImage());
    this.imageResize = createImageResizeHandles({
      onHoverEnter: () => clearTimeout(this.imageHideTimer),
      onHoverLeave: () => this.scheduleHideImage(),
      getTarget: () => {
        if (typeof this.activeImagePos !== 'number' || !this.editor.isEditable) return null;
        const dom = this.editor.view.nodeDOM(this.activeImagePos);
        const img = this.hoveredImage?.isConnected ? this.hoveredImage : (dom instanceof Element ? (dom.tagName === 'IMG' ? dom : dom.querySelector('img')) : null);
        if (!img) return null;
        const tiptap = this.host.querySelector('.tiptap');
        const colStyle = tiptap ? window.getComputedStyle(tiptap) : null;
        const padLeft = colStyle ? Number.parseFloat(colStyle.paddingLeft) || 0 : 0;
        const padRight = colStyle ? Number.parseFloat(colStyle.paddingRight) || 0 : 0;
        const columnWidth = tiptap ? Math.max(120, tiptap.clientWidth - padLeft - padRight) : this.host.clientWidth;
        return {
          img,
          editable: this.editor.isEditable,
          columnWidth,
          centered: this.imageAlignmentAt(this.activeImagePos) === 'center',
          meta: this.activeImagePos,
        };
      },
      onCommit: (pos, width) => {
        if (!this.editor.isEditable || typeof pos !== 'number') return;
        const node = this.editor.state.doc.nodeAt(pos);
        if (!node || node.type.name !== 'image') return;
        this.editor.view.dispatch(
          this.editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width }),
        );
        this.refreshHoveredImageAt(pos);
        this.updateImageOverlay();
      },
    });
    return pill;
  }

  refreshHoveredImageAt(pos) {
    if (typeof pos !== 'number') return;
    clearTimeout(this.imageHideTimer);
    try {
      const dom = this.editor.view.nodeDOM(pos);
      const nextImg = dom instanceof Element ? (dom.tagName === 'IMG' ? dom : dom.querySelector('img')) : null;
      if (nextImg?.isConnected) {
        this.hoveredImage = nextImg;
        this.activeImagePos = pos;
      }
    } catch { /* ignore detached pos */ }
  }

  imageDocumentIndex(pos) {
    let index = -1;
    let current = 0;
    this.editor.state.doc.descendants((node, nodePos) => {
      if (node.type.name === 'image') {
        if (nodePos === pos) index = current;
        current += 1;
      }
      return true;
    });
    return index;
  }

  imageAlignmentAt(pos) {
    try {
      const $pos = this.editor.state.doc.resolve(pos);
      for (let depth = $pos.depth; depth > 0; depth--) {
        const name = $pos.node(depth).type.name;
        if (name === 'centerBlock') return 'center';
        if (name === 'rightBlock') return 'right';
      }
    } catch { /* ignore */ }
    return 'left';
  }

  setImageAlignment(align) {
    if (!this.editor.isEditable || typeof this.activeImagePos !== 'number') return;
    const { state } = this.editor;
    const pos = this.activeImagePos;
    const node = state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'image') return;
    const $pos = state.doc.resolve(pos);
    let paraDepth = -1;
    for (let depth = $pos.depth; depth > 0; depth--) {
      if ($pos.node(depth).type.name === 'paragraph') { paraDepth = depth; break; }
    }
    if (paraDepth < 1) return;
    const paraPos = $pos.before(paraDepth);
    const paraNode = $pos.node(paraDepth);
    const wrapperDepth = paraDepth - 1;
    const wrapperNode = wrapperDepth > 0 ? $pos.node(wrapperDepth) : null;
    const isAlignWrapper = wrapperNode && (wrapperNode.type.name === 'centerBlock' || wrapperNode.type.name === 'rightBlock');
    const targetType = align === 'center' ? state.schema.nodes.centerBlock : align === 'right' ? state.schema.nodes.rightBlock : null;

    if (isAlignWrapper && wrapperNode.childCount === 1) {
      const wrapPos = $pos.before(wrapperDepth);
      const wrapEnd = $pos.after(wrapperDepth);
      let nextPos = pos;
      if (!targetType) {
        this.editor.view.dispatch(state.tr.replaceWith(wrapPos, wrapEnd, paraNode));
        nextPos = Math.max(0, pos - 1);
      } else if (wrapperNode.type !== targetType) {
        this.editor.view.dispatch(state.tr.replaceWith(wrapPos, wrapEnd, targetType.create(null, paraNode)));
      }
      this.refreshHoveredImageAt(nextPos);
      this.updateImageOverlay();
      return;
    }
    if (targetType) {
      this.editor.view.dispatch(state.tr.replaceWith(paraPos, paraPos + paraNode.nodeSize, targetType.create(null, paraNode)));
      this.refreshHoveredImageAt(pos + 1);
      this.updateImageOverlay();
    }
  }

  handleBrokenImage(img) {
    if (!img?.isConnected) return;
    const rawSrc = img.dataset.originalSrc || img.getAttribute('src') || '';
    if (rawSrc && !img.dataset.originalSrc && !/^blob:|^data:/i.test(rawSrc)) {
      img.dataset.originalSrc = rawSrc;
    }
    img.dataset.broken = 'true';
    if (this.hoveredImage === img) this.updateImageOverlay();
    if (
      /^https?:\/\//i.test(rawSrc)
      && img.dataset.proxyAttempted !== rawSrc
      && typeof this.callbacks.fetchRemoteImage === 'function'
    ) {
      img.dataset.proxyAttempted = rawSrc;
      void loadImageViaProxy(img, rawSrc, this.callbacks.fetchRemoteImage).then(ok => {
        if (ok && this.hoveredImage === img) this.updateImageOverlay();
      });
    }
  }

  scanImages() {
    if (!this.host?.isConnected) return;
    for (const img of this.host.querySelectorAll('.tiptap img:not(.ProseMirror-separator)')) {
      if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) {
        this.handleBrokenImage(img);
      }
    }
  }

  selectLinkData(data) {
    if (typeof data.from === 'number') {
      this.editor.chain().focus().setTextSelection(Math.min(data.from + 1, this.editor.state.doc.content.size)).extendMarkRange('link').run();
    } else {
      this.editor.chain().focus().extendMarkRange('link').run();
    }
  }

  scheduleHideLink() {
    clearTimeout(this.linkHideTimer);
    this.linkHideTimer = setTimeout(() => {
      if (!this.linkPopover.matches(':hover')) {
        this.hoveredLink = null;
        this.updateLinkPopover();
      }
    }, LINK_HIDE_DELAY_MS);
  }

  scheduleHideImage() {
    if (this.imageResize?.isDragging()) return;
    clearTimeout(this.imageHideTimer);
    this.imageHideTimer = setTimeout(() => {
      if (!this.imageOverlay.matches(':hover') && !this.imageResize?.isDragging()) {
        this.hoveredImage = null;
        this.updateImageOverlay();
      }
    }, 150);
  }

  pointerMove(event) {
    if (this.editor.isDestroyed) { this.hideAll(); return; }
    const hostRect = this.host.getBoundingClientRect();
    const inHost = event.clientX >= hostRect.left && event.clientX <= hostRect.right && event.clientY >= hostRect.top && event.clientY <= hostRect.bottom;

    const anchor = inHost ? event.target.closest?.('.tiptap a, .tiptap span.wiki-link[data-wiki-target]') : null;
    const rawImg = inHost ? event.target.closest?.('.tiptap img') : null;
    const img = rawImg && !rawImg.classList.contains('ProseMirror-separator') ? rawImg : null;
    const inTable = inHost && Boolean(event.target.closest?.('.tiptap table'));

    if (anchor) {
      clearTimeout(this.linkHideTimer);
      if (this.hoveredLink !== anchor) {
        this.hoveredLink = anchor;
        this.updateLinkPopover();
      }
    } else if (this.hoveredLink && !this.linkPopover.contains(event.target)) {
      if (img || inTable || !inHost) {
        this.hoveredLink = null;
        this.updateLinkPopover();
      } else this.scheduleHideLink();
    }

    if (img) {
      clearTimeout(this.imageHideTimer);
      if (this.hoveredImage !== img) {
        this.hoveredImage = img;
        this.updateImageOverlay();
      }
    } else if (this.hoveredImage && !this.imageOverlay.contains(event.target) && !this.imageResize?.contains(event.target)) {
      if (anchor || inTable || !inHost) {
        this.hoveredImage = null;
        this.updateImageOverlay();
      } else this.scheduleHideImage();
    }
  }

  update() {
    if (this.editor.isDestroyed) { this.hideAll(); return; }
    this.updateLinkPopover();
    this.updateImageOverlay();
  }

  findImagePos(img) {
    try {
      const pos = this.editor.view.posAtDOM(img, 0);
      for (const candidate of [pos, pos - 1, pos + 1]) {
        if (candidate >= 0 && this.editor.state.doc.nodeAt(candidate)?.type.name === 'image') return candidate;
      }
    } catch { /* detached img */ }
    return null;
  }

  findSelectedLinkAnchor(selection) {
    try {
      for (const pos of [selection.from, Math.min(selection.from + 1, selection.to)]) {
        const info = this.editor.view.domAtPos(pos);
        const raw = info.node instanceof Element ? (info.node.childNodes[info.offset] || info.node) : info.node;
        const element = raw instanceof Element ? raw : raw?.parentElement;
        const anchor = element?.closest?.('a');
        if (anchor && this.host.contains(anchor)) return anchor;
      }
    } catch { /* ignore detached selection */ }
    return null;
  }

  positionLinkPopover(anchorRect, hostRect) {
    const width = this.linkPopover.offsetWidth || 260;
    const height = this.linkPopover.offsetHeight || 34;
    const maxRight = Math.min(window.innerWidth - 8, hostRect.right - 6);
    const left = Math.max(hostRect.left + 6, Math.min(anchorRect.left, maxRight - width));
    const belowTop = anchorRect.bottom + 8;
    let top = belowTop + height <= Math.min(window.innerHeight - 8, hostRect.bottom) ? belowTop : Math.max(hostRect.top + 4, anchorRect.top - height - 8);
    const bubble = document.querySelector('.bubble-menu:not([hidden])');
    if (bubble) {
      const bRect = bubble.getBoundingClientRect();
      if (left < bRect.right && left + width > bRect.left && top < bRect.bottom && top + height > bRect.top) {
        const belowBubble = bRect.bottom + 6;
        top = belowBubble + height <= window.innerHeight - 8 ? belowBubble : Math.max(8, bRect.top - height - 6);
      }
    }
    this.linkPopover.style.left = `${Math.round(left)}px`;
    this.linkPopover.style.top = `${Math.round(top)}px`;
  }

  updateLinkPopover() {
    const openBlockMenu = document.querySelector('.block-menu:not([hidden])');
    if (openBlockMenu) { this.hideLink(); return; }
    let anchorRect = null;
    let href = '';
    let isWiki = false;
    let from = null;
    let fromHover = false;

    if (this.hoveredLink?.isConnected) {
      isWiki = this.hoveredLink.matches('span.wiki-link[data-wiki-target]');
      href = isWiki ? (this.hoveredLink.getAttribute('data-wiki-target') || '') : (this.hoveredLink.getAttribute('href') || '');
      anchorRect = this.hoveredLink.getBoundingClientRect();
      fromHover = true;
      try { from = this.editor.view.posAtDOM(this.hoveredLink, 0); } catch { from = null; }
    } else if (this.editor.isActive('link') && (this.editor.view.hasFocus() || this.linkPopover.contains(document.activeElement))) {
      href = this.editor.getAttributes('link').href || '';
      const selection = this.editor.state.selection;
      const anchor = this.findSelectedLinkAnchor(selection);
      if (anchor) {
        anchorRect = anchor.getBoundingClientRect();
      } else {
        const coords = this.editor.view.coordsAtPos(selection.from);
        anchorRect = { left: coords.left, right: coords.right + 40, top: coords.top, bottom: coords.bottom };
      }
    }

    if (!href || !anchorRect) { this.hideLink(); return; }
    const hostRect = this.host.getBoundingClientRect();
    if (hostRect.height < 24 || hostRect.width < 100 || anchorRect.bottom < hostRect.top || anchorRect.top > hostRect.bottom) { this.hideLink(); return; }

    this.activeLinkData = { href, isWiki, from };
    this.lastLinkAnchorRect = anchorRect;
    const folderTarget = isFolderHref(href);
    setButtonIcon(this.linkOpenBtn, folderTarget ? 'folder' : 'open_in_new', folderTarget ? 'Open Folder' : 'Open Link');
    this.linkRevealBtn.hidden = !isWiki && !isLocalHref(href);
    this.linkUrlLabel.textContent = isWiki ? `[[${href}]]` : href;
    this.linkUrlLabel.title = href;
    this.linkEditBtn.hidden = isWiki;
    this.linkUnlinkBtn.hidden = isWiki;
    this.linkEditBtn.disabled = !this.editor.isEditable;
    this.linkUnlinkBtn.disabled = !this.editor.isEditable;
    this.linkPopover.hidden = false;
    this.positionLinkPopover(anchorRect, hostRect);
    if (fromHover) {
      this.linkExcerpt?.schedule(href, { isWiki });
    } else {
      this.linkExcerpt?.clear();
    }
  }

  updateImageOverlay() {
    let img = null;
    let pos = null;
    const selection = this.editor.state.selection;
    if (this.hoveredImage?.isConnected) {
      img = this.hoveredImage;
      pos = this.findImagePos(img);
    } else if (selection.node?.type.name === 'image') {
      pos = selection.from;
      const dom = this.editor.view.nodeDOM(pos);
      img = dom instanceof Element ? (dom.tagName === 'IMG' ? dom : dom.querySelector('img')) : null;
    }
    if (!img || typeof pos !== 'number') { this.hideImage(); return; }
    const node = this.editor.state.doc.nodeAt(pos);
    if (!node || node.type.name !== 'image') { this.hideImage(); return; }

    const rect = img.getBoundingClientRect();
    const hostRect = this.host.getBoundingClientRect();
    if (hostRect.height < 24 || hostRect.width < 100 || rect.bottom < hostRect.top || rect.top > hostRect.bottom) { this.hideImage(); return; }

    this.activeImagePos = pos;
    const broken = img.dataset.broken === 'true' || (img.complete && img.naturalWidth === 0 && Boolean(node.attrs.src));
    this.imageStatus.textContent = broken ? 'Broken Image' : (node.attrs.alt || 'No Alt Text');
    this.imageStatus.classList.toggle('broken', broken);
    this.imageRetryBtn.hidden = !broken;
    const currentAlign = this.imageAlignmentAt(pos);
    const format = this.callbacks.getFormatFilter?.() ?? null;
    this.imageAlignCenterBtn.hidden = !isFormatFeatureVisible(format, 'center');
    this.imageAlignRightBtn.hidden = !isFormatFeatureVisible(format, 'right');
    this.imageAlignLeftBtn.setAttribute('aria-pressed', String(currentAlign === 'left'));
    this.imageAlignCenterBtn.setAttribute('aria-pressed', String(currentAlign === 'center'));
    this.imageAlignRightBtn.setAttribute('aria-pressed', String(currentAlign === 'right'));
    this.imageAlignLeftBtn.disabled = !this.editor.isEditable;
    this.imageAlignCenterBtn.disabled = !this.editor.isEditable;
    this.imageAlignRightBtn.disabled = !this.editor.isEditable;
    this.imageResetSizeBtn.hidden = !parseImageWidth(node.attrs.width);
    this.imageResetSizeBtn.disabled = !this.editor.isEditable;
    this.imageEditBtn.disabled = !this.editor.isEditable;
    this.imageDeleteBtn.disabled = !this.editor.isEditable;
    this.imageOverlay.hidden = false;
    const width = this.imageOverlay.offsetWidth || 200;
    const height = this.imageOverlay.offsetHeight || 34;
    const maxRight = Math.min(window.innerWidth - 8, hostRect.right - 6);
    const left = Math.max(hostRect.left + 6, Math.min(rect.left, maxRight - width));
    const aboveTop = rect.top - height - 6;
    const belowTop = rect.bottom + 6;
    const top = aboveTop >= hostRect.top + 4 ? aboveTop : Math.min(hostRect.bottom - height - 6, belowTop);
    this.imageOverlay.style.left = `${Math.round(left)}px`;
    this.imageOverlay.style.top = `${Math.round(top)}px`;
    this.imageResize?.show(rect, this.editor.isEditable && !broken);
  }

  hideLink() {
    clearTimeout(this.linkHideTimer);
    this.activeLinkData = null;
    this.lastLinkAnchorRect = null;
    this.linkExcerpt?.clear();
    this.linkPopover.hidden = true;
  }
  hideImage() {
    if (this.imageResize?.isDragging()) return;
    this.activeImagePos = null;
    this.imageOverlay.hidden = true;
    this.imageResize?.hide();
  }
  hideAll() { this.hideLink(); this.hideImage(); }

  destroy() {
    this.resizeObserver?.disconnect();
    clearTimeout(this.linkHideTimer);
    clearTimeout(this.imageHideTimer);
    clearTimeout(this.copiedTimer);
    this.linkExcerpt?.clear();
    this.imageResize?.destroy();
    this.editor.off('transaction', this.boundTransaction);
    document.removeEventListener('pointermove', this.boundMove);
    this.host.removeEventListener('scroll', this.boundScroll);
    window.removeEventListener('resize', this.boundScroll);
    document.removeEventListener('keydown', this.boundKey, true);
    this.host.removeEventListener('error', this.boundMediaError, true);
    this.host.removeEventListener('load', this.boundMediaLoad, true);
    this.host.removeEventListener('dblclick', this.boundDblClick);
    this.linkPopover.remove();
    this.imageOverlay.remove();
  }
}
