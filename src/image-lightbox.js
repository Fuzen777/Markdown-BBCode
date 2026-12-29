// ==> Section 1 - Lazy-Loaded Image Lightbox Gallery (3B: Top Header + Bottom Filmstrip) <==
import { setButtonIcon } from './icons.js';
import { loadImageViaProxy } from './image-loader.js';
import { clampZoom, stepLightboxZoom } from './image-resize-model.js';

/**
 * Opens a top-layer modal Lightbox gallery over all document images.
 * Dynamically imported on first double-click / Zoom click so startup stays unaffected.
 */
export function openImageLightbox({ images = [], startIndex = 0, fetchRemoteImage = null } = {}) {
  const list = (images || []).filter(entry => entry?.src);
  if (!list.length) return null;

  const dialog = document.createElement('dialog');
  dialog.className = 'image-lightbox';
  dialog.setAttribute('aria-label', 'Image Viewer');

  // Top header bar (3B).
  const header = document.createElement('div');
  header.className = 'image-lightbox-header';

  const meta = document.createElement('div');
  meta.className = 'image-lightbox-meta';
  const counterEl = document.createElement('span');
  counterEl.className = 'image-lightbox-counter';
  const captionEl = document.createElement('span');
  captionEl.className = 'image-lightbox-caption';
  meta.append(counterEl, captionEl);

  const controls = document.createElement('div');
  controls.className = 'image-lightbox-controls';
  const zoomOutBtn = document.createElement('button');
  zoomOutBtn.type = 'button';
  setButtonIcon(zoomOutBtn, 'zoom_out', 'Zoom Out');
  const zoomReadout = document.createElement('span');
  zoomReadout.className = 'image-lightbox-zoom';
  const zoomInBtn = document.createElement('button');
  zoomInBtn.type = 'button';
  setButtonIcon(zoomInBtn, 'zoom_in', 'Zoom In');
  const fitBtn = document.createElement('button');
  fitBtn.type = 'button';
  setButtonIcon(fitBtn, 'fit_screen', 'Fit To Window');
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  setButtonIcon(closeBtn, 'close', 'Close Viewer');
  controls.append(zoomOutBtn, zoomReadout, zoomInBtn, fitBtn, closeBtn);
  header.append(meta, controls);

  // Stage with edge prev/next arrows.
  const stage = document.createElement('div');
  stage.className = 'image-lightbox-stage';

  const img = document.createElement('img');
  img.className = 'image-lightbox-img';
  img.referrerPolicy = 'no-referrer';
  img.draggable = false;

  const prevBtn = document.createElement('button');
  prevBtn.type = 'button';
  prevBtn.className = 'image-lightbox-nav image-lightbox-prev';
  setButtonIcon(prevBtn, 'chevron_left', 'Previous Image');
  prevBtn.hidden = list.length <= 1;

  const nextBtn = document.createElement('button');
  nextBtn.type = 'button';
  nextBtn.className = 'image-lightbox-nav image-lightbox-next';
  setButtonIcon(nextBtn, 'chevron_right', 'Next Image');
  nextBtn.hidden = list.length <= 1;

  stage.append(img, prevBtn, nextBtn);

  // Bottom thumbnail filmstrip (3B).
  const filmstrip = document.createElement('div');
  filmstrip.className = 'image-lightbox-filmstrip';
  filmstrip.setAttribute('role', 'tablist');
  filmstrip.setAttribute('aria-label', 'Document Images');
  filmstrip.hidden = list.length <= 1;

  let index = Math.max(0, Math.min(startIndex, list.length - 1));
  let zoom = 1;
  let panX = 0;
  let panY = 0;
  let drag = null;

  const thumbButtons = list.map((entry, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'image-lightbox-thumb';
    btn.setAttribute('role', 'tab');
    btn.setAttribute('aria-label', entry.alt ? `Image ${idx + 1}: ${entry.alt}` : `Image ${idx + 1}`);
    const thumb = document.createElement('img');
    btn.classList.add('loading');
    const finishLoading = () => btn.classList.remove('loading');
    thumb.onload = finishLoading;
    thumb.onerror = finishLoading;
    thumb.alt = '';
    thumb.referrerPolicy = 'no-referrer';
    thumb.loading = 'lazy';
    thumb.src = entry.src;
    btn.append(thumb);
    btn.onclick = () => showAt(idx);
    filmstrip.append(btn);
    return btn;
  });

  function applyTransform() {
    if (zoom <= 1) {
      panX = 0;
      panY = 0;
    }
    img.style.transform = `translate3d(${Math.round(panX)}px, ${Math.round(panY)}px, 0) scale(${zoom})`;
    stage.classList.toggle('is-zoomed', zoom > 1);
    zoomReadout.textContent = `${Math.round(zoom * 100)}%`;
  }

  function resetView() {
    zoom = 1;
    panX = 0;
    panY = 0;
    applyTransform();
  }

  function showAt(nextIdx) {
    index = ((nextIdx % list.length) + list.length) % list.length;
    const entry = list[index];
    counterEl.textContent = `${index + 1} / ${list.length}`;
    captionEl.textContent = entry.alt || 'Untitled Image';
    captionEl.title = entry.src;
    delete img.dataset.proxyAttempted;
    delete img.dataset.originalSrc;
    img.alt = entry.alt || '';
    img.src = entry.src;
    thumbButtons.forEach((btn, idx) => {
      const selected = idx === index;
      btn.setAttribute('aria-selected', String(selected));
      btn.classList.toggle('active', selected);
      if (selected) btn.scrollIntoView?.({ block: 'nearest', inline: 'center' });
    });
    resetView();
  }

  img.addEventListener('error', () => {
    const entry = list[index];
    if (entry?.src && /^https?:\/\//i.test(entry.src) && typeof fetchRemoteImage === 'function' && img.dataset.proxyAttempted !== entry.src) {
      img.dataset.proxyAttempted = entry.src;
      void loadImageViaProxy(img, entry.src, fetchRemoteImage);
    }
  });

  zoomInBtn.onclick = () => { zoom = stepLightboxZoom(zoom, 1); applyTransform(); };
  zoomOutBtn.onclick = () => { zoom = stepLightboxZoom(zoom, -1); applyTransform(); };
  fitBtn.onclick = resetView;
  const close = () => {
    if (!dialog.open || dialog.classList.contains('closing')) return;
    dialog.classList.add('closing');
    const exit = dialog.getAnimations().find(animation => animation.animationName === 'lightbox-exit');
    if (exit) exit.finished.then(() => dialog.close(), () => dialog.close());
    else dialog.close();
  };
  dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
  closeBtn.onclick = close;
  prevBtn.onclick = event => { event.stopPropagation(); showAt(index - 1); };
  nextBtn.onclick = event => { event.stopPropagation(); showAt(index + 1); };

  stage.addEventListener('wheel', event => {
    event.preventDefault();
    zoom = clampZoom(zoom * (event.deltaY < 0 ? 1.15 : 0.87));
    applyTransform();
  }, { passive: false });

  img.addEventListener('dblclick', event => {
    event.stopPropagation();
    if (zoom > 1) resetView();
    else { zoom = 2; applyTransform(); }
  });

  img.addEventListener('pointerdown', event => {
    if (event.button !== 0 || zoom <= 1) return;
    event.preventDefault();
    drag = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, originX: panX, originY: panY };
    img.setPointerCapture?.(event.pointerId);
    stage.classList.add('is-panning');
  });
  img.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    panX = drag.originX + (event.clientX - drag.startX);
    panY = drag.originY + (event.clientY - drag.startY);
    applyTransform();
  });
  const endPan = event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    try { if (img.hasPointerCapture?.(event.pointerId)) img.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
    drag = null;
    stage.classList.remove('is-panning');
  };
  img.addEventListener('pointerup', endPan);
  img.addEventListener('pointercancel', endPan);

  // Clicking empty stage backdrop closes the lightbox.
  stage.addEventListener('click', event => {
    if (event.target === stage) close();
  });

  const onKey = event => {
    if (event.key === 'ArrowLeft' && list.length > 1) { event.preventDefault(); showAt(index - 1); }
    else if (event.key === 'ArrowRight' && list.length > 1) { event.preventDefault(); showAt(index + 1); }
    else if (event.key === '+' || event.key === '=') { event.preventDefault(); zoom = stepLightboxZoom(zoom, 1); applyTransform(); }
    else if (event.key === '-') { event.preventDefault(); zoom = stepLightboxZoom(zoom, -1); applyTransform(); }
    else if (event.key === '0') { event.preventDefault(); resetView(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  };
  dialog.addEventListener('keydown', onKey);
  dialog.addEventListener('close', () => {
    dialog.removeEventListener('keydown', onKey);
    dialog.remove();
  });

  dialog.append(header, stage, filmstrip);
  document.body.append(dialog);
  showAt(index);
  dialog.showModal();
  return { close, showAt };
}
